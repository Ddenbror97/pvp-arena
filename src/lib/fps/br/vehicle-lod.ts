import * as THREE from "three";

/**
 * Fewer draw calls for vehicles (GPU audit 2026-11-28, RTX 2050: the parked vehicles were 38 %
 * of Downtown's draw calls, 273 of 725, and hiding them took the same view from 96 to 120–130
 * frames a second; the client is CPU-bound in towns and three's cost is per draw call).
 *
 * A vehicle was drawn as every primitive of its model: the sedan 40 (13 materials), the 4x4 and
 * the pickup 26 (8), the bike 17 (9), each a mesh of its own, for every vehicle the room sends
 * (all within 1,100 m, up to 40 at once in a town). Two things here, neither changing the
 * model:
 *
 *  - `mergeParts`: the parts of a body that share a material become one mesh (the same
 *    triangles, materials and textures: 40 draws → 17 for the sedan). The wheels stay nodes of
 *    their own: they roll, steer and ride the springs.
 *  - `buildFarGeometry` + `farVehicleMaterial`: past FAR_M a vehicle is one instance of its
 *    kind's whole model as a single mesh, so every far vehicle of a kind is one draw call.
 *    Colour, metalness, roughness and glow are carried per vertex (the textures' colour sampled
 *    at the vertices), which is what a vehicle 50 pixels wide shows of them.
 */

/** A parked vehicle is its far model from this distance (m, at the game's standard field of view). */
export const FAR_M = 120;
/** A driven one (wheels turning, a police car's lights flashing) keeps its full model to here. */
export const FAR_DRIVEN_M = 300;
/** Back to the full model only this much nearer than it left it: no flipping at the ring. */
export const FAR_HYSTERESIS = 1.08;

/**
 * Whether a vehicle `distance` m away is drawn as its far model, given how it was drawn last
 * frame. `distance` is the apparent one: the real distance scaled by the zoom (a scope brings a
 * vehicle 400 m away as near as it looks).
 */
export function drawnFar(wasFar: boolean, distance: number, driven: boolean): boolean {
  const ring = driven ? FAR_DRIVEN_M : FAR_M;
  return wasFar ? distance > ring : distance > ring * FAR_HYSTERESIS;
}

type Attr = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
/** An attribute's values as the shader sees them (quantised and normalised ones made floats). */
function floats(attr: Attr, size: number): Float32Array {
  const out = new Float32Array(attr.count * size);
  for (let i = 0, o = 0; i < attr.count; i++) {
    out[o++] = attr.getX(i);
    if (size > 1) out[o++] = attr.getY(i);
    if (size > 2) out[o++] = attr.getZ(i);
    if (size > 3) out[o++] = attr.getW(i);
  }
  return out;
}
/** Triangle corners of a geometry (its index, or 0, 1, 2, … without one). */
function corners(g: THREE.BufferGeometry): ArrayLike<number> {
  if (g.index) return g.index.array;
  const n = g.attributes["position"]!.count;
  const out = new Uint32Array(n);
  for (let i = 0; i < n; i++) out[i] = i;
  return out;
}
const mergeable = (o: THREE.Object3D): o is THREE.Mesh => {
  const m = o as THREE.Mesh;
  return (
    m.isMesh === true &&
    !(m as unknown as THREE.SkinnedMesh).isSkinnedMesh &&
    !(m as unknown as THREE.InstancedMesh).isInstancedMesh &&
    !(m as unknown as THREE.BatchedMesh).isBatchedMesh &&
    !Array.isArray(m.material) &&
    !!m.geometry.attributes["position"] &&
    Object.keys(m.geometry.morphAttributes).length === 0
  );
};
/** The attributes a merged mesh carries over (what three's materials read), and their sizes. */
const CARRIED: Record<string, number> = {
  normal: 3,
  tangent: 4,
  uv: 2,
  uv1: 2,
  uv2: 2,
  uv3: 2,
  color: 0, // its own size (3 or 4)
};

const _m = new THREE.Matrix4();
const _n = new THREE.Matrix3();
const _v = new THREE.Vector3();

/**
 * Merge the meshes under `parent` that draw alike into one mesh each, in `parent`'s frame.
 * Meshes are merged only when nothing the renderer reads differs between them: the same
 * material, the same set of attributes, the same render order and shadow flags; so the picture
 * is the same triangles drawn in fewer calls. Direct children for which `keep` is true are left
 * alone with everything under them (the wheels), as is anything hidden or not a plain mesh.
 * Returns how many meshes went into how many.
 */
export function mergeParts(
  parent: THREE.Object3D,
  keep: (child: THREE.Object3D) => boolean = () => false,
): { from: number; to: number } {
  parent.updateWorldMatrix(true, true);
  const inverse = new THREE.Matrix4().copy(parent.matrixWorld).invert();
  const groups = new Map<string, THREE.Mesh[]>();
  const order: string[] = [];
  const ids = new Map<THREE.Material, number>();
  const visit = (o: THREE.Object3D, top: boolean) => {
    for (const c of o.children) {
      if (!c.visible || (top && keep(c))) continue;
      if (mergeable(c)) {
        const material = c.material as THREE.Material;
        if (!ids.has(material)) ids.set(material, ids.size);
        const names = Object.keys(c.geometry.attributes)
          .filter((n) => n in CARRIED)
          .sort()
          .map((n) => `${n}${c.geometry.attributes[n]!.itemSize}`);
        const key = [
          ids.get(material),
          names.join("+"),
          c.renderOrder,
          c.castShadow,
          c.receiveShadow,
          c.layers.mask,
          c.frustumCulled,
        ].join("|");
        let list = groups.get(key);
        if (!list) {
          groups.set(key, (list = []));
          order.push(key);
        }
        list.push(c);
      }
      visit(c, false);
    }
  };
  visit(parent, true);
  let from = 0;
  for (const key of order) {
    const parts = groups.get(key)!;
    from += parts.length;
    // Merged meshes keep nothing of a part's own state (userData, callbacks): a part that has
    // some stays as it is.
    const first = parts[0]!;
    const names = Object.keys(first.geometry.attributes).filter((n) => n in CARRIED);
    let vertices = 0,
      indices = 0;
    for (const p of parts) {
      vertices += p.geometry.attributes["position"]!.count;
      indices += corners(p.geometry).length;
    }
    const position = new Float32Array(vertices * 3);
    const extra = new Map<string, { array: Float32Array; size: number }>();
    for (const n of names) {
      const size = first.geometry.attributes[n]!.itemSize;
      extra.set(n, { array: new Float32Array(vertices * size), size });
    }
    const index = new Uint32Array(indices);
    let v0 = 0,
      i0 = 0;
    for (const p of parts) {
      const g = p.geometry;
      _m.multiplyMatrices(inverse, p.matrixWorld);
      _n.getNormalMatrix(_m);
      const mirrored = _m.determinant() < 0;
      const count = g.attributes["position"]!.count;
      const pos = floats(g.attributes["position"] as Attr, 3);
      for (let i = 0; i < count; i++) {
        _v.fromArray(pos, i * 3)
          .applyMatrix4(_m)
          .toArray(position, (v0 + i) * 3);
      }
      for (const n of names) {
        const { array, size } = extra.get(n)!;
        const src = floats(g.attributes[n] as Attr, size);
        if (n === "normal") {
          for (let i = 0; i < count; i++)
            _v.fromArray(src, i * 3)
              .applyMatrix3(_n)
              .normalize()
              .toArray(array, (v0 + i) * 3);
        } else if (n === "tangent") {
          for (let i = 0; i < count; i++) {
            _v.fromArray(src, i * 4)
              .transformDirection(_m)
              .toArray(array, (v0 + i) * 4);
            // (A mirrored part's bitangent turns over with it.)
            array[(v0 + i) * 4 + 3] = mirrored ? -src[i * 4 + 3]! : src[i * 4 + 3]!;
          }
        } else array.set(src, v0 * size);
      }
      const tri = corners(g);
      for (let i = 0; i < tri.length; i += 3) {
        // A mirrored part's triangles wind the other way once its transform is baked in.
        index[i0 + i] = v0 + tri[i]!;
        index[i0 + i + 1] = v0 + tri[i + (mirrored ? 2 : 1)]!;
        index[i0 + i + 2] = v0 + tri[i + (mirrored ? 1 : 2)]!;
      }
      v0 += count;
      i0 += tri.length;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
    for (const [n, { array, size }] of extra)
      geometry.setAttribute(n, new THREE.BufferAttribute(array, size));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    const mesh = new THREE.Mesh(geometry, first.material);
    // One part: its own name (the light bar's lenses are found by theirs); several: the
    // material's, which is what they have in common.
    mesh.name =
      parts.length === 1 ? first.name : (first.material as THREE.Material).name || first.name;
    mesh.renderOrder = first.renderOrder;
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    mesh.layers.mask = first.layers.mask;
    mesh.frustumCulled = first.frustumCulled;
    for (const p of parts) {
      // (A part with children of its own keeps them: they hang from the parent now, where
      // they were.)
      for (const child of [...p.children]) parent.attach(child);
      p.removeFromParent();
      p.geometry.dispose();
    }
    parent.add(mesh);
  }
  // The nodes the parts hung from, now empty (a lens's node would be found by its name before
  // the lens itself).
  const prune = (o: THREE.Object3D) => {
    for (const c of [...o.children]) {
      if (o === parent && keep(c)) continue;
      prune(c);
      if (c.children.length === 0 && (c.type === "Object3D" || c.type === "Group") && c.visible)
        c.removeFromParent();
    }
  };
  prune(parent);
  return { from, to: order.length };
}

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
/** Parts a far model does without: the cabin (its windows are solid at that distance). */
const FAR_SKIP = /interior/i;

/**
 * A vehicle's whole model as one geometry, in the model's own frame, for the far model's
 * material (`farVehicleMaterial`): position, normal, and per vertex the colour (`color`, the
 * material's times its texture's there), metalness and roughness (`brMR`) and glow
 * (`brEmissive`). The wheels are in it as they stand. Left out: the cabin, and what a
 * transparent picture leaves empty.
 */
export function buildFarGeometry(
  template: THREE.Object3D,
  sample: TextureSampler | null = canvasSampler(),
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
    if (FAR_SKIP.test(material.name)) return;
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
      color.push(tint.r, tint.g, tint.b);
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
      } else emissive.push(0, 0, 0);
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
 * The far model's material: three's standard material, with the colour, metalness, roughness
 * and glow read per vertex (`buildFarGeometry`), so one mesh stands for all a model's materials.
 */
export function farVehicleMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    metalness: 1,
  });
  material.name = "br-vehicle-far";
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
  material.customProgramCacheKey = () => "br-vehicle-far";
  return material;
}
