import * as THREE from "three";
import { corners, floats, mergeable, type Attr } from "./merge-parts";

/**
 * A model as one mesh for where it is small on screen (GPU audit 2026-11-28): every material's
 * colour, metalness, roughness and glow carried per vertex (a texture's colour sampled at the
 * vertices), so the whole model is one geometry under one material and every copy of it is one
 * instance in one draw call. What a model 50 pixels wide shows of its textures is their colour.
 */

const _m = new THREE.Matrix4();
const _n = new THREE.Matrix3();
const _v = new THREE.Vector3();

/**
 * Reads a texture's colour at a point (u, v as the mesh has them): r, g, b, a in 0–1, as the
 * texture stores them. With `du`, `dv`: the average over that much of the picture round the
 * point (what the eye sees of it from far), not the one spot.
 */
export type TextureSampler = (
  texture: THREE.Texture,
  u: number,
  v: number,
  out: [number, number, number, number],
  du?: number,
  dv?: number,
) => boolean;

const SAMPLE = 64;
/**
 * A sampler that reads each texture once, reduced to 64 × 64 (the average colour of the area
 * round a vertex, which is what a distant mesh shows of it). False where a texture cannot be
 * read (no canvas: the tests; a compressed texture): the caller uses the material's own colour.
 */
export function canvasSampler(): TextureSampler {
  const cache = new Map<string, Uint8ClampedArray | null>();
  const read = (texture: THREE.Texture) => {
    const key = texture.source.uuid;
    if (cache.has(key)) return cache.get(key)!;
    let data: Uint8ClampedArray | null = null;
    try {
      const image = texture.image as CanvasImageSource | undefined;
      if (image && typeof document !== "undefined") {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = SAMPLE;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (context) {
          context.drawImage(image, 0, 0, SAMPLE, SAMPLE);
          data = context.getImageData(0, 0, SAMPLE, SAMPLE).data;
        }
      }
    } catch {
      data = null;
    }
    cache.set(key, data);
    return data;
  };
  const wrap = (x: number, mode: THREE.Wrapping) => {
    if (mode === THREE.RepeatWrapping) return x - Math.floor(x);
    if (mode === THREE.MirroredRepeatWrapping) {
      const t = x - 2 * Math.floor(x / 2);
      return t > 1 ? 2 - t : t;
    }
    return Math.min(1, Math.max(0, x));
  };
  const uv = new THREE.Vector2();
  const pixel = (t: number) => Math.min(SAMPLE - 1, Math.max(0, Math.floor(t * SAMPLE)));
  return (texture, u, v, out, du = 0, dv = 0) => {
    const data = read(texture);
    if (!data) return false;
    if (texture.matrixAutoUpdate) texture.updateMatrix();
    uv.set(u, v).applyMatrix3(texture.matrix);
    const x = wrap(uv.x, texture.wrapS),
      y = wrap(texture.flipY ? 1 - uv.y : uv.y, texture.wrapT);
    // (The picture's own repeat scales how much of it a stretch of the mesh covers.)
    const halfX = (Math.abs(du * texture.matrix.elements[0]!) || 0) / 2,
      halfY = (Math.abs(dv * texture.matrix.elements[4]!) || 0) / 2;
    const x0 = pixel(x - halfX),
      x1 = pixel(x + halfX),
      y0 = pixel(y - halfY),
      y1 = pixel(y + halfY);
    if (x0 === x1 && y0 === y1) {
      const i = (y0 * SAMPLE + x0) * 4;
      out[0] = data[i]! / 255;
      out[1] = data[i + 1]! / 255;
      out[2] = data[i + 2]! / 255;
      out[3] = data[i + 3]! / 255;
      return true;
    }
    // An average is of light, not of the stored (sRGB) numbers: red beside white is pink, not
    // the darker red-brown the stored numbers' mean would be.
    const srgb = texture.colorSpace === THREE.SRGBColorSpace;
    let r = 0,
      g = 0,
      b = 0,
      a = 0;
    for (let py = y0; py <= y1; py++)
      for (let px = x0; px <= x1; px++) {
        const i = (py * SAMPLE + px) * 4;
        r += srgb ? toLinear(data[i]! / 255) : data[i]! / 255;
        g += srgb ? toLinear(data[i + 1]! / 255) : data[i + 1]! / 255;
        b += srgb ? toLinear(data[i + 2]! / 255) : data[i + 2]! / 255;
        a += data[i + 3]! / 255;
      }
    const count = (x1 - x0 + 1) * (y1 - y0 + 1);
    out[0] = srgb ? toSrgb(r / count) : r / count;
    out[1] = srgb ? toSrgb(g / count) : g / count;
    out[2] = srgb ? toSrgb(b / count) : b / count;
    out[3] = a / count;
    return true;
  };
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
/** What is behind a window at a distance: the cabin, dark. */
const BEHIND_GLASS = 0.02;
/** A triangle less opaque than this is not there (the empty part of a decal's picture). */
const FAR_ALPHA_MIN = 0.08;
/** A triangle at least this opaque is solid; in between it is glass over the dark cabin. */
const FAR_ALPHA_SOLID = 0.85;
/** A triangle is cut into at most this many along an edge (`maxEdge`). */
const MAX_CUTS = 8;

/**
 * A model as one geometry, in `template`'s own frame, for `bakedMaterial`: position, normal,
 * and per vertex the colour (`color`, the material's times its texture's there), metalness and
 * roughness (`brMR`) and glow (`brEmissive`). Left out: materials whose name matches `skip`,
 * and what a transparent picture leaves empty. Glass is solid, over the dark behind it.
 *
 * `maxEdge` (m; 0: off): a textured triangle wider than this (the side of a square of its area
 * times two) is cut into smaller ones first, so the colour is read every `maxEdge` across it and
 * not only at its corners (a box with a picture on it has its corners in the picture's margin);
 * each reading is the average of the picture round it (`TextureSampler`'s `du`, `dv`).
 */
export function bakeGeometry(
  template: THREE.Object3D,
  sample: TextureSampler | null = canvasSampler(),
  skip: RegExp | null = null,
  maxEdge = 0,
): THREE.BufferGeometry {
  template.updateWorldMatrix(true, true);
  const inverse = new THREE.Matrix4().copy(template.matrixWorld).invert();
  const position: number[] = [],
    normal: number[] = [],
    color: number[] = [],
    mr: number[] = [],
    emissive: number[] = [],
    index: number[] = [];
  const texel: [number, number, number, number] = [1, 1, 1, 1];
  const tint = new THREE.Color();
  const p = new THREE.Vector3(),
    q = new THREE.Vector3();
  template.traverseVisible((o) => {
    if (!mergeable(o)) return;
    const material = o.material as THREE.MeshStandardMaterial;
    if (skip?.test(material.name)) return;
    const g = o.geometry;
    const count = g.attributes["position"]!.count;
    _m.multiplyMatrices(inverse, o.matrixWorld);
    _n.getNormalMatrix(_m);
    const mirrored = _m.determinant() < 0;
    const pos = floats(g.attributes["position"] as Attr, 3);
    let nrm: Float32Array;
    if (g.attributes["normal"]) nrm = floats(g.attributes["normal"] as Attr, 3);
    else {
      const flat = g.clone();
      flat.computeVertexNormals();
      nrm = floats(flat.attributes["normal"] as Attr, 3);
      flat.dispose();
    }
    const uvAttr = g.attributes["uv"] as Attr | undefined;
    const uvs = uvAttr ? floats(uvAttr, 2) : null;
    const own = material.vertexColors && g.attributes["color"];
    const cols = own
      ? floats(g.attributes["color"] as Attr, g.attributes["color"]!.itemSize)
      : null;
    const colSize = own ? g.attributes["color"]!.itemSize : 0;
    const standard = material.isMeshStandardMaterial === true;
    // An unlit material shows its colour whatever the light: all of it is glow.
    const unlit = (material as unknown as THREE.MeshBasicMaterial).isMeshBasicMaterial === true;
    const see = material.transparent || material.alphaTest > 0;
    const floor = material.alphaTest > 0 ? material.alphaTest : FAR_ALPHA_MIN;
    /** One vertex out (model-frame place and normal, its uv and own colour); its opacity. */
    const emit = (
      x: number,
      y: number,
      z: number,
      nx: number,
      ny: number,
      nz: number,
      u: number,
      v: number,
      cr: number,
      cg: number,
      cb: number,
      du = 0,
      dv = 0,
    ) => {
      position.push(x, y, z);
      normal.push(nx, ny, nz);
      tint.copy(material.color ?? tint.setRGB(1, 1, 1));
      let a = material.opacity;
      if (material.map && sample?.(material.map, u, v, texel, du, dv)) {
        const srgb = material.map.colorSpace === THREE.SRGBColorSpace;
        tint.r *= srgb ? toLinear(texel[0]) : texel[0];
        tint.g *= srgb ? toLinear(texel[1]) : texel[1];
        tint.b *= srgb ? toLinear(texel[2]) : texel[2];
        if (see) a *= texel[3];
      }
      tint.r *= cr;
      tint.g *= cg;
      tint.b *= cb;
      if (!see) a = 1;
      if (a < FAR_ALPHA_SOLID) {
        // Glass: its own colour over the dark behind it.
        tint.r = tint.r * a + BEHIND_GLASS * (1 - a);
        tint.g = tint.g * a + BEHIND_GLASS * (1 - a);
        tint.b = tint.b * a + BEHIND_GLASS * (1 - a);
      }
      if (unlit) color.push(0, 0, 0);
      else color.push(tint.r, tint.g, tint.b);
      let metal = standard ? material.metalness : 0,
        rough = standard ? material.roughness : 1;
      // (glTF: roughness in the green channel, metalness in the blue.)
      if (standard && material.roughnessMap && sample?.(material.roughnessMap, u, v, texel, du, dv))
        rough *= texel[1];
      if (standard && material.metalnessMap && sample?.(material.metalnessMap, u, v, texel, du, dv))
        metal *= texel[2];
      mr.push(metal, rough);
      if (standard && material.emissive) {
        const k = material.emissiveIntensity;
        let er = material.emissive.r * k,
          eg = material.emissive.g * k,
          eb = material.emissive.b * k;
        if (material.emissiveMap && sample?.(material.emissiveMap, u, v, texel, du, dv)) {
          const srgb = material.emissiveMap.colorSpace === THREE.SRGBColorSpace;
          er *= srgb ? toLinear(texel[0]) : texel[0];
          eg *= srgb ? toLinear(texel[1]) : texel[1];
          eb *= srgb ? toLinear(texel[2]) : texel[2];
        }
        emissive.push(er, eg, eb);
      } else if (unlit) emissive.push(tint.r, tint.g, tint.b);
      else emissive.push(0, 0, 0);
      return a;
    };
    // Every vertex in the model's frame.
    const place = new Float32Array(count * 3),
      facing = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      _v.fromArray(pos, i * 3)
        .applyMatrix4(_m)
        .toArray(place, i * 3);
      _v.fromArray(nrm, i * 3)
        .applyMatrix3(_n)
        .normalize()
        .toArray(facing, i * 3);
    }
    const tri = corners(g);
    const cut = maxEdge > 0 && !!uvs && !!(material.map || material.emissiveMap);
    if (!cut) {
      const base = position.length / 3;
      const alpha = new Float32Array(count);
      for (let i = 0; i < count; i++)
        alpha[i] = emit(
          place[i * 3]!,
          place[i * 3 + 1]!,
          place[i * 3 + 2]!,
          facing[i * 3]!,
          facing[i * 3 + 1]!,
          facing[i * 3 + 2]!,
          uvs ? uvs[i * 2]! : 0,
          uvs ? uvs[i * 2 + 1]! : 0,
          cols ? cols[i * colSize]! : 1,
          cols ? cols[i * colSize + 1]! : 1,
          cols ? cols[i * colSize + 2]! : 1,
        );
      for (let i = 0; i < tri.length; i += 3) {
        const a = tri[i]!,
          b = tri[i + (mirrored ? 2 : 1)]!,
          c = tri[i + (mirrored ? 1 : 2)]!;
        if (see && (alpha[a]! + alpha[b]! + alpha[c]!) / 3 < floor) continue;
        index.push(base + a, base + b, base + c);
      }
      return;
    }
    // Cut: each triangle as an n × n grid of smaller ones, a vertex at every grid point.
    const at = (
      array: ArrayLike<number>,
      size: number,
      a: number,
      b: number,
      c: number,
      k: number,
      wa: number,
      wb: number,
      wc: number,
    ) => array[a * size + k]! * wa + array[b * size + k]! * wb + array[c * size + k]! * wc;
    for (let i = 0; i < tri.length; i += 3) {
      const a = tri[i]!,
        b = tri[i + (mirrored ? 2 : 1)]!,
        c = tri[i + (mirrored ? 1 : 2)]!;
      // By the triangle's area, not its longest edge: a long thin one (a barrel's) is not cut
      // into a grid across its width.
      p.fromArray(place, b * 3).sub(q.fromArray(place, a * 3));
      q.fromArray(place, c * 3).sub(_v.fromArray(place, a * 3));
      const across = Math.sqrt(p.cross(q).length());
      const n = Math.min(MAX_CUTS, Math.max(1, Math.ceil(across / maxEdge)));
      // Each point stands for the picture a cell round it (the triangle's stretch of the
      // picture over n): read as that cell's average, the points between them blend to the
      // picture's own share of each colour. (One spot per point makes a thin mark as wide as
      // the cells: the medkit's cross came out twice its size, the box red.)
      const ua = uvs![a * 2]!,
        ub = uvs![b * 2]!,
        uc = uvs![c * 2]!,
        va = uvs![a * 2 + 1]!,
        vb = uvs![b * 2 + 1]!,
        vc = uvs![c * 2 + 1]!;
      const du = (Math.max(ua, ub, uc) - Math.min(ua, ub, uc)) / n,
        dv = (Math.max(va, vb, vc) - Math.min(va, vb, vc)) / n;
      const base = position.length / 3;
      const alpha: number[] = [];
      // Row r has n − r + 1 points; point (r, s) weighs corner a by (n − r − s) / n, b by s / n,
      // c by r / n.
      const rowStart: number[] = [];
      for (let r = 0; r <= n; r++) {
        rowStart.push(alpha.length);
        for (let s2 = 0; s2 <= n - r; s2++) {
          const wc = r / n,
            wb = s2 / n,
            wa = 1 - wb - wc;
          _v.set(
            at(facing, 3, a, b, c, 0, wa, wb, wc),
            at(facing, 3, a, b, c, 1, wa, wb, wc),
            at(facing, 3, a, b, c, 2, wa, wb, wc),
          ).normalize();
          alpha.push(
            emit(
              at(place, 3, a, b, c, 0, wa, wb, wc),
              at(place, 3, a, b, c, 1, wa, wb, wc),
              at(place, 3, a, b, c, 2, wa, wb, wc),
              _v.x,
              _v.y,
              _v.z,
              at(uvs!, 2, a, b, c, 0, wa, wb, wc),
              at(uvs!, 2, a, b, c, 1, wa, wb, wc),
              cols ? at(cols, colSize, a, b, c, 0, wa, wb, wc) : 1,
              cols ? at(cols, colSize, a, b, c, 1, wa, wb, wc) : 1,
              cols ? at(cols, colSize, a, b, c, 2, wa, wb, wc) : 1,
              du,
              dv,
            ),
          );
        }
      }
      const push = (i0: number, i1: number, i2: number) => {
        if (see && (alpha[i0]! + alpha[i1]! + alpha[i2]!) / 3 < floor) return;
        index.push(base + i0, base + i1, base + i2);
      };
      for (let r = 0; r < n; r++)
        for (let s2 = 0; s2 < n - r; s2++) {
          const i0 = rowStart[r]! + s2,
            i1 = i0 + 1,
            i2 = rowStart[r + 1]! + s2;
          push(i0, i1, i2);
          if (s2 < n - r - 1) push(i1, i2 + 1, i2);
        }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  geometry.setAttribute("brMR", new THREE.Float32BufferAttribute(mr, 2));
  geometry.setAttribute("brEmissive", new THREE.Float32BufferAttribute(emissive, 3));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(index), 1));
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return geometry;
}

/**
 * The material for `bakeGeometry`'s meshes: three's standard material, with the colour,
 * metalness, roughness and glow read per vertex, so one mesh stands for all a model's materials.
 * (One shader program, whatever the name.)
 */
export function bakedMaterial(name = "br-baked"): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    metalness: 1,
  });
  material.name = name;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec2 brMR;\nattribute vec3 brEmissive;\nvarying vec2 vBrMR;\nvarying vec3 vBrEmissive;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvBrMR = brMR;\nvBrEmissive = brEmissive;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec2 vBrMR;\nvarying vec3 vBrEmissive;",
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor *= vBrMR.y;",
      )
      .replace(
        "#include <metalnessmap_fragment>",
        "#include <metalnessmap_fragment>\nmetalnessFactor *= vBrMR.x;",
      )
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vBrEmissive;",
      );
  };
  material.customProgramCacheKey = () => "br-baked";
  return material;
}
