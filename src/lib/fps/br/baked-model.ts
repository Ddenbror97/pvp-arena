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

/** Reads a texture's colour at a point (u, v as the mesh has them): r, g, b, a in 0–1. */
export type TextureSampler = (
  texture: THREE.Texture,
  u: number,
  v: number,
  out: [number, number, number, number],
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
  return (texture, u, v, out) => {
    const data = read(texture);
    if (!data) return false;
    if (texture.matrixAutoUpdate) texture.updateMatrix();
    uv.set(u, v).applyMatrix3(texture.matrix);
    const x = wrap(uv.x, texture.wrapS),
      y = wrap(texture.flipY ? 1 - uv.y : uv.y, texture.wrapT);
    const px = Math.min(SAMPLE - 1, Math.floor(x * SAMPLE)),
      py = Math.min(SAMPLE - 1, Math.floor(y * SAMPLE));
    const i = (py * SAMPLE + px) * 4;
    out[0] = data[i]! / 255;
    out[1] = data[i + 1]! / 255;
    out[2] = data[i + 2]! / 255;
    out[3] = data[i + 3]! / 255;
    return true;
  };
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/** What is behind a window at a distance: the cabin, dark. */
const BEHIND_GLASS = 0.02;
/** A triangle less opaque than this is not there (the empty part of a decal's picture). */
const FAR_ALPHA_MIN = 0.08;
/** A triangle at least this opaque is solid; in between it is glass over the dark cabin. */
const FAR_ALPHA_SOLID = 0.85;
/**
 * A model as one geometry, in `template`'s own frame, for `bakedMaterial`: position, normal,
 * and per vertex the colour (`color`, the material's times its texture's there), metalness and
 * roughness (`brMR`) and glow (`brEmissive`). Left out: materials whose name matches `skip`,
 * and what a transparent picture leaves empty. Glass is solid, over the dark behind it.
 */
export function bakeGeometry(
  template: THREE.Object3D,
  sample: TextureSampler | null = canvasSampler(),
  skip: RegExp | null = null,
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
    const see = material.transparent || material.alphaTest > 0;
    const base = position.length / 3;
    const alpha = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      _v.fromArray(pos, i * 3).applyMatrix4(_m);
      position.push(_v.x, _v.y, _v.z);
      _v.fromArray(nrm, i * 3)
        .applyMatrix3(_n)
        .normalize();
      normal.push(_v.x, _v.y, _v.z);
      const u = uvs ? uvs[i * 2]! : 0,
        v = uvs ? uvs[i * 2 + 1]! : 0;
      tint.copy(material.color ?? tint.setRGB(1, 1, 1));
      let a = material.opacity;
      if (material.map && sample?.(material.map, u, v, texel)) {
        const srgb = material.map.colorSpace === THREE.SRGBColorSpace;
        tint.r *= srgb ? toLinear(texel[0]) : texel[0];
        tint.g *= srgb ? toLinear(texel[1]) : texel[1];
        tint.b *= srgb ? toLinear(texel[2]) : texel[2];
        if (see) a *= texel[3];
      }
      if (cols) {
        tint.r *= cols[i * colSize]!;
        tint.g *= cols[i * colSize + 1]!;
        tint.b *= cols[i * colSize + 2]!;
      }
      if (!see) a = 1;
      alpha[i] = a;
      if (a < FAR_ALPHA_SOLID) {
        // Glass: its own colour over the dark behind it.
        tint.r = tint.r * a + BEHIND_GLASS * (1 - a);
        tint.g = tint.g * a + BEHIND_GLASS * (1 - a);
        tint.b = tint.b * a + BEHIND_GLASS * (1 - a);
      }
      // An unlit material shows its colour whatever the light: all of it is glow.
      const unlit = (material as unknown as THREE.MeshBasicMaterial).isMeshBasicMaterial === true;
      if (unlit) color.push(0, 0, 0);
      else color.push(tint.r, tint.g, tint.b);
      let metal = standard ? material.metalness : 0,
        rough = standard ? material.roughness : 1;
      // (glTF: roughness in the green channel, metalness in the blue.)
      if (standard && material.roughnessMap && sample?.(material.roughnessMap, u, v, texel))
        rough *= texel[1];
      if (standard && material.metalnessMap && sample?.(material.metalnessMap, u, v, texel))
        metal *= texel[2];
      mr.push(metal, rough);
      if (standard && material.emissive) {
        const k = material.emissiveIntensity;
        let er = material.emissive.r * k,
          eg = material.emissive.g * k,
          eb = material.emissive.b * k;
        if (material.emissiveMap && sample?.(material.emissiveMap, u, v, texel)) {
          const srgb = material.emissiveMap.colorSpace === THREE.SRGBColorSpace;
          er *= srgb ? toLinear(texel[0]) : texel[0];
          eg *= srgb ? toLinear(texel[1]) : texel[1];
          eb *= srgb ? toLinear(texel[2]) : texel[2];
        }
        emissive.push(er, eg, eb);
      } else if (unlit) emissive.push(tint.r, tint.g, tint.b);
      else emissive.push(0, 0, 0);
    }
    const tri = corners(g);
    const floor = material.alphaTest > 0 ? material.alphaTest : FAR_ALPHA_MIN;
    for (let i = 0; i < tri.length; i += 3) {
      const a = tri[i]!,
        b = tri[i + (mirrored ? 2 : 1)]!,
        c = tri[i + (mirrored ? 1 : 2)]!;
      if (see && (alpha[a]! + alpha[b]! + alpha[c]!) / 3 < floor) continue;
      index.push(base + a, base + b, base + c);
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
