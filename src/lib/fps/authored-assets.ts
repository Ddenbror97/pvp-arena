import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";
import { meshoptDecoder } from "./meshopt-workers";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { drawGlassOnce } from "./blended-once";
import { glazeScopes, isScopeGlass } from "./scope-glass";
import { fetchFpsAsset, fpsAssetHashesBuilt } from "./asset-cache";
import { sizedPictures } from "./sized-pictures";
import { installSkinWeightNormalizer } from "./skin-weights";
import { typedSkeleton } from "./matrix-floats";

type AssetEntry = {
  refs: number;
  ready: Promise<GLTF>;
  source?: GLTF;
  shared?: { release(): void };
};
const entries = new Map<string, AssetEntry>();

/**
 * Textures the weapon viewmodels share (art/blender/dedupe_viewmodel_textures.mjs): the arm,
 * glove, sleeve and watch textures are shipped once in viewmodel-shared.glb, and each weapon
 * GLB carries 1×1 placeholders in their slots. viewmodel-shared.json says, per weapon file,
 * material and slot, which shared texture goes there. Fetched once, with the first weapon.
 */
const SHARED_PACK = "/fps/models/viewmodel-shared.glb";
/**
 * The same pictures by the same keys, those over 512 px at half size but for six normal maps
 * whose halving showed on the gun (art/blender/viewmodel_low_textures.mjs): what a tier that
 * halves its world textures takes in the pack's place. 9.3 MB to download where the pack is
 * 12.2, and 151 MB of decoded pictures where the pack's are 445 (final optimisation pass,
 * 2026-12-08).
 */
const SHARED_PACK_LOW = "/fps/models/viewmodel-shared-low.glb";
const SHARED_MAP = "/fps/models/viewmodel-shared.json";
const isSharedPack = (url: string) => url === SHARED_PACK || url === SHARED_PACK_LOW;
let lowPack = false;
/**
 * Which pack the viewmodels loaded from now on take their shared pictures from: the half-size
 * one for the battle royale's Low tier (br-arena.ts, set before its first viewmodel is asked
 * for and put back when the arena goes), the full one for every other tier and mode. A
 * viewmodel already loaded keeps what it has: only one of the two is fetched and decoded for
 * a match.
 */
export function setLowViewmodelPack(low: boolean) {
  lowPack = low;
}
type SharedMap = Record<string, Record<string, Record<string, string>>>;
let sharedMap: Promise<SharedMap> | null = null;
const sharedTextures = new WeakSet<THREE.Texture>();
const packMaterials = new WeakMap<GLTF, THREE.MeshStandardMaterial[]>();
const loadSharedMap = () =>
  (sharedMap ??= fetchFpsAsset(SHARED_MAP)
    .then((r): Promise<SharedMap> => (r.ok ? r.json() : Promise.resolve({})))
    .catch((): SharedMap => ({})));
const SLOTS = ["map", "normalMap", "metalnessMap", "roughnessMap", "aoMap", "emissiveMap"] as const;
/** glTF slot names (the map file's keys) → the three.js material properties they load into. */
const GLTF_SLOTS: Record<string, readonly (typeof SLOTS)[number][]> = {
  baseColorTexture: ["map"],
  normalTexture: ["normalMap"],
  metallicRoughnessTexture: ["metalnessMap", "roughnessMap"],
  occlusionTexture: ["aoMap"],
  emissiveTexture: ["emissiveMap"],
};
async function attachShared(url: string, gltf: GLTF, entry: AssetEntry) {
  const map = await loadSharedMap();
  const file = url
    .split("/")
    .pop()!
    .replace(/\.glb$/, "");
  const wanted = map[file];
  if (!wanted) return;
  const pack = retainAuthoredAsset(lowPack ? SHARED_PACK_LOW : SHARED_PACK);
  entry.shared = pack;
  const shared = await pack.ready;
  const byKey = new Map<string, THREE.Texture>();
  // The pack's textures hang off dummy materials named by key (not placed in its scene).
  const materials = packMaterials.get(shared)!;
  for (const m of materials) if (m.map) byKey.set(m.name, m.map);
  gltf.scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(o.material) ? o.material : [o.material]) {
      const slots = wanted[(material as THREE.Material).name];
      if (!slots) continue;
      const standard = material as THREE.MeshStandardMaterial;
      for (const [gltfSlot, key] of Object.entries(slots)) {
        const texture = byKey.get(key);
        if (!texture) continue;
        sharedTextures.add(texture);
        // Its key (viewmodel-shared.json): a character skin's first-person glove maps are
        // painted for one shared glove texture's UV layout (first-person-skin.ts).
        texture.userData["sharedKey"] = key;
        for (const prop of GLTF_SLOTS[gltfSlot] ?? []) {
          const placeholder = standard[prop];
          // The placeholder's sampling settings (set by the glTF) are the ones the real
          // texture should have, so a shared texture reused by several weapons agrees.
          if (placeholder && placeholder !== texture) {
            texture.colorSpace = placeholder.colorSpace;
            texture.flipY = placeholder.flipY;
            texture.wrapS = placeholder.wrapS;
            texture.wrapT = placeholder.wrapT;
            texture.needsUpdate = true;
            placeholder.dispose();
          }
          standard[prop] = texture;
        }
      }
      standard.needsUpdate = true;
    }
  });
}
/** The shared pack's textures live on materials outside its scene: dispose those directly. */
function disposePack(gltf: GLTF) {
  // attachShared resolved these before any weapon became ready. Dispose synchronously:
  // after renderer.dispose() the texture listeners no longer have their GL handles.
  for (const m of packMaterials.get(gltf) ?? []) {
    m.map?.dispose();
    m.dispose();
  }
  packMaterials.delete(gltf);
}
function disposeSource(root: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>(),
    materials = new Set<THREE.Material>(),
    textures = new Set<THREE.Texture>();
  root.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      geometries.add(object.geometry);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        materials.add(material);
        for (const value of Object.values(material))
          if (value instanceof THREE.Texture && !sharedTextures.has(value)) textures.add(value);
      }
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
  for (const texture of textures) texture.dispose();
}
/** One decoded mesh/texture source per arena asset; rigs and materials are instance-owned. */
export function retainAuthoredAsset(
  url: string,
  /**
   * For a file loaded now (not one already held): `textureMax`, its own pictures decoded at
   * most that many pixels across (sized-pictures.ts); `gate`, awaited before it is fetched and
   * parsed (a match hands these out a frame apart, skin-pipeline.ts).
   */
  options: { textureMax?: number; gate?: () => Promise<void> } = {},
) {
  let entry = entries.get(url);
  if (!entry) {
    // (Skin weights normalized once per buffer, where they need it: skin-weights.ts.)
    installSkinWeightNormalizer();
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(meshoptDecoder());
    const max = options.textureMax;
    if (max !== undefined && Number.isFinite(max) && typeof createImageBitmap !== "undefined")
      loader.register((parser) => {
        const pictures = parser.textureLoader as unknown as Parameters<typeof sizedPictures>[0];
        if (pictures.isImageBitmapLoader)
          (parser as unknown as { textureLoader: unknown }).textureLoader = sizedPictures(
            pictures,
            max,
          );
        return { name: "PVP_sized_pictures" };
      });
    // Built with the deploy's file list: the file's bytes through the game's file cache
    // (asset-cache.ts), parsed by this loader. Otherwise (development, tests) as before.
    const load = () =>
      fpsAssetHashesBuilt()
        ? fetchFpsAsset(url)
            .then((r) => {
              if (!r.ok) throw new Error(`Arena asset HTTP ${r.status}`);
              return r.arrayBuffer();
            })
            .then((data) => loader.parseAsync(data, THREE.LoaderUtils.extractUrlBase(url)))
        : loader.loadAsync(url);
    const created: AssetEntry = {
      refs: 0,
      // (At once without a gate, as before: nothing waits a turn it does not need.)
      ready: options.gate ? options.gate().then(load) : load(),
    };
    created.ready = created.ready.then(async (source) => {
      if (isSharedPack(url)) {
        const materials = (await Promise.all(
          (source.parser.json.materials ?? []).map((_: unknown, i: number) =>
            source.parser.getDependency("material", i),
          ),
        )) as THREE.MeshStandardMaterial[];
        packMaterials.set(source, materials);
      } else await attachShared(url, source, created);
      drawGlassOnce(source.scene);
      // The snipers' own scopes: coated glass, not a black hole (scope-glass.ts).
      glazeScopes(source.scene);
      created.source = source;
      return source;
    });
    entry = created;
    entries.set(url, entry);
  }
  entry.refs++;
  let released = false;
  return {
    ready: entry.ready,
    release() {
      if (released) return;
      released = true;
      if (--entry.refs === 0) {
        entries.delete(url);
        // Loaded textures must be released before WebGLRenderer.dispose clears
        // its texture properties. Deferring this to a microtask loses those GL
        // handles and leaks allocations when the arena is remounted in an SPA.
        const dispose = (g: GLTF) => {
          if (isSharedPack(url)) disposePack(g);
          else disposeSource(g.scene);
          // attachShared can acquire this after an owner has left during loading.
          // Release it after readiness, not only at the earlier release() call.
          entry.shared?.release();
        };
        if (entry.source) dispose(entry.source);
        else void entry.ready.then(dispose, () => entry.shared?.release());
      }
    },
  };
}
/** Diagnostics (scripts/br/leak-check): the assets still retained, with their holder counts. */
export function retainedAuthoredAssets() {
  return [...entries].map(([url, e]) => `${url.split("/").pop()} x${e.refs}`);
}
export function cloneAuthoredModel(source: THREE.Object3D) {
  const root = clone(source),
    materials = new Map<THREE.Material, THREE.Material>(),
    skeletons = new Set<THREE.Skeleton>();
  // Preserve source sharing within this instance, while keeping different rigs
  // independently tintable. Cloning per mesh multiplies program/material work.
  const copy = (m: THREE.Material) => {
    // (The scope glass is one material for every gun: nothing tints it per instance.)
    if (isScopeGlass(m)) return m;
    let instance = materials.get(m);
    if (!instance) {
      instance = m.clone();
      materials.set(m, instance);
    }
    return instance;
  };
  root.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      if (object instanceof THREE.SkinnedMesh) {
        skeletons.add(object.skeleton);
        // Its bones copied to the GPU's array without garbage, every frame it is drawn
        // (matrix-floats.ts).
        typedSkeleton(object.skeleton);
      }
      object.frustumCulled = false;
      object.castShadow = object.receiveShadow = true;
      object.material = Array.isArray(object.material)
        ? object.material.map(copy)
        : copy(object.material);
    }
  });
  return {
    root,
    dispose() {
      for (const material of materials.values()) material.dispose();
      for (const skeleton of skeletons) skeleton.dispose();
    },
  };
}
