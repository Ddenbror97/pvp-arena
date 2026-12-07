import * as THREE from "three";

/**
 * Far-LOD batching for the props (2026-11-09, real-GPU benchmark): about 200 instanced draws a
 * frame cost 55–60 % of the world's CPU submission time on the owner's laptop. The far LODs
 * (1 and 2) of most models share one untextured, vertex-coloured material, so all of them can
 * be one BatchedMesh, drawn with WebGL multi-draw in a single call per material.
 *
 * Only LODs that are a single mesh with an opaque, untextured MeshStandardMaterial are batched,
 * plus those textured by the shared facade atlas (art/blender/br/build_facades.mjs), which are
 * one more batch; everything else (the textured near LODs, emissive far LODs) stays instanced.
 * Geometry is normalised so every member shares one vertex layout: float positions with the
 * node transform (the KHR_mesh_quantization dequantisation) baked in, float normals and colours
 * where the group has them, 32-bit indices.
 */
export type BatchMember = {
  /** The LOD's single instanced mesh (its geometry and node transform are copied). */
  mesh: THREE.InstancedMesh;
  /** The mesh's node transform in the GLTF (dequantisation and placement within the model). */
  local: THREE.Matrix4;
  /** Placements that may use this LOD (the batch's instance capacity). */
  placements: number;
  /** The model this LOD belongs to (several LODs of one model share their instances' room). */
  model: string;
};

export type Batch = {
  mesh: THREE.BatchedMesh;
  /** Per member, in input order: its geometry id in `mesh`, or -1 when it was not batched. */
  geometry: number[];
};

/** The atlases a batch may be textured by: none, one, or several (each its own batch). */
type Shared = THREE.Texture | null | ReadonlyArray<THREE.Texture | null>;
const isShared = (shared: Shared, t: THREE.Texture) =>
  Array.isArray(shared) ? shared.includes(t) : t === shared;

/**
 * Whether a material can be shared by a batch: opaque, standard, and untextured or textured
 * only by `shared` (a facade atlas, one texture for every model that uses it).
 */
export function batchable(
  material: THREE.Material | THREE.Material[],
  shared: Shared = null,
): boolean {
  if (Array.isArray(material)) return false;
  const m = material as THREE.MeshStandardMaterial;
  if (!m.isMeshStandardMaterial || (m as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial)
    return false;
  if (m.transparent || m.alphaTest > 0 || m.opacity < 1 || m.alphaToCoverage) return false;
  if (m.emissive.getHex() !== 0) return false;
  for (const v of Object.values(m))
    if (v instanceof THREE.Texture && !isShared(shared, v)) return false;
  return true;
}

/**
 * Plain glass: see-through, untextured, with no shader of its own (2026-12-07, the audit's
 * identical tower materials). The towers' and the mall's panes arrive as a material each, alike
 * in everything: 12 of them Downtown, near LODs and middle ones, each set up again whenever a
 * draw of it followed another. They draw with one.
 */
export function plainGlass(material: THREE.Material | THREE.Material[]): boolean {
  if (Array.isArray(material)) return false;
  const m = material as THREE.MeshStandardMaterial;
  if (!m.isMeshStandardMaterial || (m as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial)
    return false;
  if (!m.transparent || m.alphaTest > 0 || m.alphaToCoverage || m.vertexColors) return false;
  if (m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return false;
  if (m.emissive.getHex() !== 0) return false;
  for (const v of Object.values(m)) if (v instanceof THREE.Texture) return false;
  return true;
}

function materialKey(m: THREE.MeshStandardMaterial, g: THREE.BufferGeometry) {
  return [
    m.side,
    m.flatShading,
    m.vertexColors,
    m.color.getHexString(),
    m.roughness.toFixed(3),
    m.metalness.toFixed(3),
    m.wireframe,
    !!g.attributes["normal"],
    !!g.attributes["color"] && m.vertexColors,
    !!m.map && !!g.attributes["uv"],
    // (Colours with an alpha, a share of plain wall for the paint, keep it: one layout a batch.)
    (g.attributes["color"] && m.vertexColors && g.attributes["color"].itemSize) || 0,
    // (After the fields buildBatches reads back.) Which atlas, and which shader of its own.
    m.map?.uuid ?? "",
    Object.hasOwn(m, "onBeforeCompile") ? m.customProgramCacheKey() : "",
  ].join("|");
}

/**
 * One material for every instanced LOD that draws alike (performance audit 2026-12-01).
 *
 * Every model's every LOD and part arrives with a material of its own, and three sets a
 * material's uniforms up again whenever the next draw's material is another object, whatever
 * it holds: in a town's frame the buildings and props were 320 draws with 320 materials, 81 of
 * them the same plain vertex-coloured far LOD. Draws that share the object skip that work, and
 * three's order (by material) puts them side by side.
 *
 * Shared when a batch could hold them (`batchable`: opaque, standard, untextured or on a shared
 * atlas) and they agree on the batches' key and on the render state a batch never has to tell
 * apart. A patched shader is shared only under a key the patch states itself: three's default
 * key is the patch's source text, which is the same for two closures over different values.
 * Returns the material to draw with: `material` itself the first time, else the one kept.
 */
export function createMaterialShare(shared: Shared = null) {
  const kept = new Map<string, THREE.Material>();
  const users = new Map<THREE.Material, number>();
  return {
    share(material: THREE.Material | THREE.Material[], geometry: THREE.BufferGeometry) {
      if (Array.isArray(material) || !(batchable(material, shared) || plainGlass(material)))
        return material;
      const m = material as THREE.MeshStandardMaterial;
      if (Object.hasOwn(m, "onBeforeCompile") && !Object.hasOwn(m, "customProgramCacheKey"))
        return material;
      const key = [
        materialKey(m, geometry),
        m.depthWrite,
        m.depthTest,
        m.depthFunc,
        m.colorWrite,
        m.polygonOffset && `${m.polygonOffsetFactor}/${m.polygonOffsetUnits}`,
        m.stencilWrite,
        m.fog,
        m.toneMapped,
        m.dithering,
        m.envMapIntensity,
        m.shadowSide,
        m.forceSinglePass,
        m.premultipliedAlpha,
        m.alphaHash,
        m.precision,
        m.visible,
        JSON.stringify(m.defines ?? null),
        // (What only glass sets: always the same for the opaque ones above.)
        m.transparent,
        m.opacity.toFixed(3),
        m.blending,
        m.blendSrc,
        m.blendDst,
        m.blendEquation,
      ].join("|");
      const first = kept.get(key) ?? material;
      if (first === material) kept.set(key, material);
      // (The copy was never drawn: nothing of it is on the GPU.)
      else material.dispose();
      users.set(first, (users.get(first) ?? 0) + 1);
      return first;
    },
    /** A mesh that drew with `material` is gone: disposed with its last user. */
    release(material: THREE.Material) {
      const n = users.get(material);
      if (n === undefined) return material.dispose();
      if (n > 1) return void users.set(material, n - 1);
      users.delete(material);
      for (const [key, m] of kept) if (m === material) kept.delete(key);
      material.dispose();
    },
    /** Materials kept, and meshes drawing with them (diagnostics, tests). */
    get counts() {
      let meshes = 0;
      for (const n of users.values()) meshes += n;
      return { materials: users.size, meshes };
    },
  };
}

/** A copy in the shared layout: float position (node transform applied), normal, colour. */
function normalise(
  g: THREE.BufferGeometry,
  local: THREE.Matrix4,
  withNormal: boolean,
  withColor: boolean,
  withUv: boolean,
) {
  const src = g.attributes["position"] as THREE.BufferAttribute;
  const n = src.count;
  const out = new THREE.BufferGeometry();
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = src.getX(i);
    pos[i * 3 + 1] = src.getY(i);
    pos[i * 3 + 2] = src.getZ(i);
  }
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  if (withNormal) {
    const s = g.attributes["normal"] as THREE.BufferAttribute;
    const nrm = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      nrm[i * 3] = s.getX(i);
      nrm[i * 3 + 1] = s.getY(i);
      nrm[i * 3 + 2] = s.getZ(i);
    }
    out.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  }
  if (withColor) {
    const s = g.attributes["color"] as THREE.BufferAttribute;
    const size = s.itemSize === 4 ? 4 : 3;
    const col = new Float32Array(n * size);
    for (let i = 0; i < n; i++) {
      col[i * size] = s.getX(i);
      col[i * size + 1] = s.getY(i);
      col[i * size + 2] = s.getZ(i);
      if (size === 4) col[i * size + 3] = s.getW(i);
    }
    out.setAttribute("color", new THREE.BufferAttribute(col, size));
  }
  if (withUv) {
    const s = g.attributes["uv"] as THREE.BufferAttribute;
    const uv = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      uv[i * 2] = s.getX(i);
      uv[i * 2 + 1] = s.getY(i);
    }
    out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  }
  const index = g.index;
  const idx = new Uint32Array(index ? index.count : n);
  for (let i = 0; i < idx.length; i++) idx[i] = index ? index.getX(i) : i;
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.applyMatrix4(local); // positions and, through the normal matrix, normals
  return out;
}

/**
 * Group the members by material and layout and build one BatchedMesh per group of two or more.
 * Members left out (a group of one, or not batchable) get geometry id -1 in every batch.
 */
export function buildBatches(
  members: BatchMember[],
  shared: Shared = null,
): Array<Batch & { members: number[] }> {
  const groups = new Map<string, number[]>();
  members.forEach((m, i) => {
    if (!batchable(m.mesh.material, shared)) return;
    const key = materialKey(m.mesh.material as THREE.MeshStandardMaterial, m.mesh.geometry);
    let list = groups.get(key);
    if (!list) groups.set(key, (list = []));
    list.push(i);
  });
  const batches: Array<Batch & { members: number[] }> = [];
  for (const [key, list] of groups) {
    if (list.length < 2) continue;
    const [, , , , , , , normal, color, uv] = key.split("|");
    const withNormal = normal === "true",
      withColor = color === "true",
      withUv = uv === "true";
    const geometries = list.map((i) =>
      normalise(members[i]!.mesh.geometry, members[i]!.local, withNormal, withColor, withUv),
    );
    let vertices = 0,
      indices = 0;
    for (const g of geometries) {
      vertices += g.attributes["position"]!.count;
      indices += g.index!.count;
    }
    // Each placement draws at most one LOD of its model: room for every placement once.
    const capacity = new Map<string, number>();
    for (const i of list) capacity.set(members[i]!.model, members[i]!.placements);
    let instances = 0;
    for (const c of capacity.values()) instances += c;
    const source = members[list[0]!]!.mesh.material as THREE.MeshStandardMaterial;
    const material = source.clone();
    material.name = "props-batch";
    // (A clone does not take a shader patch along: the far facades' fade, props-renderer.ts.)
    if (Object.hasOwn(source, "onBeforeCompile")) {
      material.onBeforeCompile = source.onBeforeCompile;
      material.customProgramCacheKey = source.customProgramCacheKey;
    }
    const mesh = new THREE.BatchedMesh(instances, vertices, indices, material);
    mesh.name = `br-props-batch-${batches.length}`;
    // Placements are static and the whole set was drawn before (no culling): the draw list is
    // rebuilt only when visibility changes, at the props' reselect.
    mesh.perObjectFrustumCulled = false;
    mesh.sortObjects = false;
    mesh.frustumCulled = false;
    const geometry = members.map(() => -1);
    list.forEach((i, k) => {
      geometry[i] = mesh.addGeometry(geometries[k]!);
      geometries[k]!.dispose();
    });
    batches.push({ mesh, geometry, members: list });
  }
  return batches;
}
