import * as THREE from "three";
import { retainAuthoredAsset } from "./authored-assets";
import type { SkinRig } from "./character-skins";

/**
 * A skin's outfit on a loaded character (authored-character.ts): the outfit GLB's
 * "<rig>-outfit" skinned mesh bound to the character's own bones, by name.
 *
 * The outfit was built on exactly the base character's skeleton (art/blender/skins), but the
 * glTF round trip may re-orient bones in the file, so the binding uses the base character's own
 * inverse bind matrices for those bones: the outfit's vertices are in the base mesh's space (both
 * files put the rig and its meshes at the origin), so this is exact.
 *
 * Shared per loaded file (never per character): the geometry, and a copy of it without the vest
 * (its triangles are last; `vestStart` from the file) for the battle royale, where vests are loot
 * and a cosmetic one would read as armour. Per character: the material copy and the skeleton.
 *
 * Levels of detail (art/blender/skins/skin_lods.mjs; Mad Joker first): lighter copies of the
 * outfit, "<rig>-lod<N>-outfit", each its own triangle list over the outfit's own vertex buffers
 * (the loader shares them), with the distance to switch at in its extras (`lodDistance`). Bound
 * to the same skeleton and material and drawn by an OutfitLod; a file without them binds
 * exactly as before.
 */
const vestless = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

export function outfitSource(scene: THREE.Object3D, rig: SkinRig): THREE.SkinnedMesh | null {
  let found: THREE.SkinnedMesh | null = null;
  scene.getObjectByName(`${rig}-rig`)?.traverse((o) => {
    if (!found && (o as THREE.SkinnedMesh).isSkinnedMesh && o.name.startsWith(`${rig}-outfit`))
      found = o as THREE.SkinnedMesh;
  });
  return found;
}

/** A level of detail of a skin's outfit: its mesh and the distance (m) it takes over at. */
export type OutfitLevel = { mesh: THREE.SkinnedMesh; distance: number };

/** The outfit's lighter levels of detail for `rig`, nearest first (none for most skins). */
export function outfitLods(scene: THREE.Object3D, rig: SkinRig): OutfitLevel[] {
  const found: (OutfitLevel & { level: number })[] = [];
  const name = new RegExp(`^${rig}-lod(\\d+)-outfit`);
  scene.getObjectByName(`${rig}-rig`)?.traverse((o) => {
    const m = name.exec(o.name);
    const distance = Number(o.userData["lodDistance"]);
    if (m && (o as THREE.SkinnedMesh).isSkinnedMesh && distance > 0)
      found.push({ mesh: o as THREE.SkinnedMesh, distance, level: Number(m[1]) });
  });
  found.sort((a, b) => a.level - b.level);
  // Each further level further out (a file that broke that would leave a level unseen).
  return found
    .filter((l, i) => i === 0 || l.distance > found[i - 1]!.distance)
    .map(({ mesh, distance }) => ({ mesh, distance }));
}

/**
 * The field of view the levels' distances are measured at (skin_lods.mjs: 70° vertical). Through
 * a narrower view (a scope zooms by narrowing the camera's field of view, br-arena.ts) a figure
 * is drawn larger, so its level is chosen as if it stood that much nearer.
 */
const LOD_FOV = 70;

/**
 * three.js's LOD, but by the size on screen: the camera's distance scaled by its field of view
 * against LOD_FOV, so a scoped look at a far player gets the detailed outfit.
 */
export class OutfitLod extends THREE.LOD {
  private shown = 0;
  override getCurrentLevel() {
    return this.shown;
  }
  override update(camera: THREE.Camera) {
    const levels = this.levels;
    if (levels.length < 2) return;
    const perspective = camera as THREE.PerspectiveCamera;
    const zoom = perspective.isPerspectiveCamera
      ? Math.tan(THREE.MathUtils.degToRad(perspective.fov) / 2) /
        Math.tan(THREE.MathUtils.degToRad(LOD_FOV) / 2) /
        perspective.zoom
      : 1 / ((camera as THREE.OrthographicCamera).zoom || 1);
    const distance =
      _camera
        .setFromMatrixPosition(camera.matrixWorld)
        .distanceTo(_self.setFromMatrixPosition(this.matrixWorld)) * zoom;
    // As three.js's own: the first level whose (hysteresis-held) distance is not yet reached.
    let shown = 0;
    for (let i = 1; i < levels.length; i++) {
      const level = levels[i]!;
      const at = level.distance * (level.object.visible ? 1 - level.hysteresis : 1);
      if (distance >= at) shown = i;
      else break;
    }
    levels.forEach((level, i) => (level.object.visible = i === shown));
    this.shown = shown;
  }
}
const _camera = new THREE.Vector3(),
  _self = new THREE.Vector3();

/**
 * Whether a skinned mesh of a character is its drawn body for measuring (the gear's fit, the gun
 * mounts, the swim view's arms): any visible one, but of an outfit with levels of detail only the
 * full one, whichever level the distance shows at the moment.
 */
export function measuredBody(o: THREE.Object3D): o is THREE.SkinnedMesh {
  const m = o as THREE.SkinnedMesh;
  if (!m.isSkinnedMesh) return false;
  const level = m.userData["skinLod"];
  return typeof level === "number" ? level === 0 : m.visible;
}

/**
 * The vertices that are corners of a geometry's drawn triangles (its draw range), flagged; null
 * where everything is drawn (no index or no range). Worked out once per geometry and range: a
 * body is measured each time someone puts its outfit on (authored-character.ts measureBack),
 * and a Set of every corner (an outfit's 40–170 thousand) was built each time.
 */
const corners = new WeakMap<
  THREE.BufferGeometry,
  { start: number; count: number; version: number; flags: Uint8Array }
>();
export function drawnCorners(geometry: THREE.BufferGeometry): Uint8Array | null {
  const index = geometry.index,
    range = geometry.drawRange;
  if (!index || range.count === Infinity) return null;
  const had = corners.get(geometry);
  if (
    had &&
    had.start === range.start &&
    had.count === range.count &&
    had.version === index.version
  )
    return had.flags;
  const flags = new Uint8Array(geometry.getAttribute("position").count);
  for (let k = range.start; k < Math.min(index.count, range.start + range.count); k++)
    flags[index.getX(k)] = 1;
  corners.set(geometry, { start: range.start, count: range.count, version: index.version, flags });
  return flags;
}

function withoutVest(source: THREE.SkinnedMesh) {
  const geometry = source.geometry;
  let g = vestless.get(geometry);
  if (g) return g;
  const start = Number(source.userData["vestStart"]);
  const index = geometry.getIndex();
  if (!index || !Number.isFinite(start) || start <= 0 || start >= index.count) return geometry;
  g = new THREE.BufferGeometry();
  for (const name in geometry.attributes) g.setAttribute(name, geometry.getAttribute(name));
  g.setIndex(index);
  g.setDrawRange(0, start);
  g.boundingSphere = geometry.boundingSphere;
  g.boundingBox = geometry.boundingBox;
  // Same buffers: released with the source (disposing this one too would be harmless).
  geometry.addEventListener("dispose", () => g!.dispose());
  vestless.set(geometry, g);
  return g;
}

/** The base character's bones and inverse bind matrices by bone name. */
export function baseJoints(root: THREE.Object3D) {
  const joints = new Map<string, { bone: THREE.Bone; inverse: THREE.Matrix4 }>();
  let bindMatrix: THREE.Matrix4 | null = null;
  let parent: THREE.Object3D | null = null;
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh || m.userData["skinOutfit"]) return;
    bindMatrix ??= m.bindMatrix;
    parent ??= m.parent;
    m.skeleton.bones.forEach((bone, i) => {
      if (!joints.has(bone.name))
        joints.set(bone.name, { bone, inverse: m.skeleton.boneInverses[i]! });
    });
  });
  return {
    joints,
    bindMatrix: bindMatrix as THREE.Matrix4 | null,
    parent: parent as THREE.Object3D | null,
  };
}

/**
 * Bind a copy of `source` to the character under `root`; null if a bone is missing. With
 * `lods` (outfitLods), the levels share the skeleton and the material, under an OutfitLod.
 */
/** An outfit's bounds in its wearer's own space, by its vertices (bindOutfit). */
const OUTFIT_BOUNDS = new WeakMap<object, THREE.Sphere>();

export function bindOutfit(
  source: THREE.SkinnedMesh,
  root: THREE.Object3D,
  options: { noVest: boolean },
  lods: readonly OutfitLevel[] = [],
): { mesh: THREE.SkinnedMesh; cosmetic: THREE.Bone[]; dispose(): void } | null {
  const { joints, bindMatrix, parent } = baseJoints(root);
  if (!bindMatrix || !parent) return null;
  const bones: THREE.Bone[] = [],
    inverses: THREE.Matrix4[] = [],
    cosmetic: THREE.Bone[] = [];
  const bindOf = new Map<string, THREE.Matrix4>(); // bone name → its bind (world-at-rest) matrix
  source.skeleton.bones.forEach((b, i) => {
    const name = b.name.replace(/_\d+$/, "");
    const j = joints.get(b.name) ?? joints.get(name);
    bindOf.set(name, (j ? j.inverse : source.skeleton.boneInverses[i]!).clone().invert());
  });
  for (let i = 0; i < source.skeleton.bones.length; i++) {
    const b = source.skeleton.bones[i]!;
    // Both rigs' skeletons are in one file: GLTFLoader suffixes the second's repeated names
    // ("Hips" → "Hips_1"), as the game's own bone lookup strips them.
    const name = b.name.replace(/_\d+$/, "");
    const j = joints.get(b.name) ?? joints.get(name);
    if (j) {
      bones.push(j.bone);
      inverses.push(j.inverse.clone());
      continue;
    }
    // A cosmetic bone of the outfit's own (Azrael's cloak: cloak_*; the Undertaker's coat tails:
    // coat_*; The Champion's robe skirt: robe_*): hung from its parent in the character's skeleton
    // at its bind place, posed by the game (character-cloak.ts, character-coat.ts). Never a
    // gameplay bone: hitboxes, IK and animation do not see it.
    if (!COSMETIC_BONE.test(name)) return null;
    const parentName = (b.parent?.name ?? "").replace(/_\d+$/, "");
    const parent =
      cosmetic.find((c) => c.name === parentName) ?? joints.get(parentName)?.bone ?? null;
    const parentBind = bindOf.get(parentName);
    if (!parent || !parentBind) return null;
    const bone = new THREE.Bone();
    bone.name = name;
    // At rest: parent's bind × local = this bone's bind.
    parentBind
      .clone()
      .invert()
      .multiply(bindOf.get(name)!)
      .decompose(bone.position, bone.quaternion, bone.scale);
    bone.userData["cosmetic"] = true;
    parent.add(bone);
    cosmetic.push(bone);
    bones.push(bone);
    inverses.push(source.skeleton.boneInverses[i]!.clone());
  }
  const material = (source.material as THREE.Material).clone();
  const mesh = new THREE.SkinnedMesh(
    options.noVest ? withoutVest(source) : source.geometry,
    material,
  );
  mesh.name = "skin-outfit";
  mesh.userData["skinOutfit"] = true;
  const skeleton = new THREE.Skeleton(bones, inverses);
  const dress = (m: THREE.SkinnedMesh) => {
    m.bind(skeleton, bindMatrix.clone());
    // Posed every frame like the base meshes (cloneAuthoredModel): never culled by a rest bound.
    m.frustumCulled = false;
    m.castShadow = m.receiveShadow = true;
  };
  dress(mesh);
  // The levels of detail: on the same joints in the same order (one glTF skin), else none.
  const levels = lods.filter(
    (l) =>
      l.mesh.skeleton.bones.length === source.skeleton.bones.length &&
      l.mesh.skeleton.bones.every((b, i) => b.name === source.skeleton.bones[i]!.name),
  );
  let drawn: THREE.Object3D = mesh;
  const levelMeshes: THREE.SkinnedMesh[] = [];
  // An outfit with a vest range: each level carries its own (skin_lods.mjs), and the battle
  // royale draws each without it, as the full one. A level without one (a file made before
  // the levels kept the vest apart) would show the vest: then the outfit is drawn whole.
  const vest = options.noVest && source.userData["vestStart"] !== undefined;
  const levelsFit = !vest || levels.every((l) => l.mesh.userData["vestStart"] !== undefined);
  if (levels.length && levelsFit) {
    const lod = new OutfitLod();
    lod.name = "skin-outfit-lod";
    mesh.userData["skinLod"] = 0;
    lod.addLevel(mesh, 0);
    levels.forEach((l, i) => {
      const m = new THREE.SkinnedMesh(vest ? withoutVest(l.mesh) : l.mesh.geometry, material);
      m.name = `skin-outfit-lod${i + 1}`;
      m.userData["skinOutfit"] = true;
      m.userData["skinLod"] = i + 1;
      dress(m);
      levelMeshes.push(m);
      m.visible = false; // (until the first frame chooses; the full one stands meanwhile)
      lod.addLevel(m, l.distance, 0.1);
    });
    drawn = lod;
  }
  parent.add(drawn);
  // Its bounds, which three reads for the draw order: the outfit's own as its file gives them,
  // once per outfit file and rig. Left to three, every outfit mesh skinned each of its vertices
  // in script the frame it was first drawn (4 to 6 ms each, 58 ms of one profile: sixteen
  // players coming into view paid it in the same frame, and each paid it again at every level of
  // detail first shown). Skinned here instead, once per file and rig in the wearer's pose, it
  // was still 5–19 ms in the frame the first wearer put it on (2026-12-07). The geometry's own
  // sphere (from its accessors' extents: GLTFLoader reads it without a loop) is the outfit at
  // its bind pose in the same space: a little larger (arms out), as good for the draw order,
  // and never culled by (frustumCulled is off). A copy: three skins into a mesh's sphere in place
  // when asked to compute it. The levels share the full outfit's vertices, so its bounds.
  const position = mesh.geometry.getAttribute("position");
  let bounds = OUTFIT_BOUNDS.get(position);
  if (!bounds) {
    const geometry = source.geometry;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    const found = geometry.boundingSphere;
    // A body is under 3 m across and stands at its own origin: anything else is left to three.
    if (found && found.radius > 0.3 && found.radius < 3 && found.center.length() < 3) {
      bounds = found.clone();
      OUTFIT_BOUNDS.set(position, bounds);
    }
  }
  if (bounds) for (const m of [mesh, ...levelMeshes]) m.boundingSphere = bounds;
  return {
    mesh,
    cosmetic,
    dispose() {
      drawn.removeFromParent();
      for (const c of cosmetic) c.removeFromParent();
      material.dispose();
      skeleton.dispose();
    },
  };
}

/**
 * The outfit's own cosmetic bones (never the game's skeleton): Azrael's cloak chains, the
 * Undertaker's coat tails (character-coat.ts), The Champion's robe skirt chains (character-cloak.ts),
 * Battle Bunny's ear chains (character-ears.ts).
 */
export const COSMETIC_BONE = /^(cloak|coat|robe|ear)_[A-Z]\d$/;

/**
 * Skin files kept for the match (cosmetics audit, 2026-12-05). A skin's file is shared and
 * counted: the last outfit to let go of it disposed it at once, file, geometry and its 2048
 * texture. In the battle royale the 16 full bodies are a pool handed from player to player as
 * they come near and go, so a skin went and came back many times a match: each time parsed and
 * uploaded again (Intel UHD: up to half a second frozen; uploads ~100 MB a second while it
 * happened). While a match keeps them (keepSkinAssets), the `limit` skins most recently put on
 * stay loaded when nobody wears them (about 29 MB of textures each, so not every skin on a low
 * machine); an older one is let go as before.
 */
const kept = new Map<string, { release(): void }>();
let keepers = 0,
  keepLimit = 0;
/**
 * Keep up to `limit` skin files loaded from now until the returned function is called (match
 * end), the most recently put on first.
 */
export function keepSkinAssets(limit: number) {
  keepers++;
  keepLimit = Math.max(keepLimit, limit);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--keepers > 0) return;
    keepLimit = 0;
    for (const k of kept.values()) k.release();
    kept.clear();
  };
}
function keep(url: string) {
  const had = kept.get(url);
  // Most recent last (a Map keeps insertion order).
  kept.delete(url);
  kept.set(url, had ?? retainAuthoredAsset(url, skinLoading()));
  for (const [oldest, k] of kept) {
    if (kept.size <= keepLimit) break;
    kept.delete(oldest);
    k.release();
  }
}
/** Diagnostics (perf lab): the skin files kept now, oldest first. */
export function keptSkinAssets() {
  return [...kept.keys()];
}

/**
 * Readies a skin file before its outfit is first drawn (br-arena.ts sets it for a match): its
 * textures are uploaded a frame at a time and its shader compiled, instead of all on the frame
 * the outfit appears (a 2048 texture alone took 30–70 ms to upload; cosmetics audit 2026-12-05).
 */
type SkinPreparer = (gltf: { scene: THREE.Object3D }) => Promise<void>;
let preparer: SkinPreparer | null = null;
const prepared = new WeakMap<object, Promise<void>>();
/** Set it (`only`: clear it only if it is still that one, a later match's being kept). */
export function setSkinPreparer(fn: SkinPreparer | null, only?: SkinPreparer) {
  if (only && preparer !== only) return;
  preparer = fn;
}
/** The skin file, once readied (at once where nothing readies skins, or it was readied before). */
export function prepareSkin<T extends { scene: THREE.Object3D }>(gltf: T): Promise<T> {
  if (!preparer) return Promise.resolve(gltf);
  let p = prepared.get(gltf);
  if (!p) {
    p = preparer(gltf).catch((error: unknown) => console.warn("Skin preparation failed", error));
    prepared.set(gltf, p);
  }
  return p.then(() => gltf);
}
/**
 * How a match loads a skin file it does not hold yet (skin-pipeline.ts): its pictures decoded at
 * most `textureMax` pixels across, off the main thread (sized-pictures.ts), and its fetch and
 * parse begun when `gate` says (a frame or two apart: twelve files parsed in the frames they
 * happened to arrive in were frames of 110 to 200 ms on the Intel UHD). Outside a match: as
 * the file is, at once.
 */
type SkinLoading = { textureMax?: number; gate?: () => Promise<void> };
let loading: SkinLoading | null = null;
export function setSkinLoading(options: SkinLoading | null, only?: SkinLoading) {
  if (only && loading !== only) return;
  loading = options;
}
const skinLoading = (): SkinLoading => loading ?? {};

/** Character skins being put on now (asked for, not yet worn or given up): see skinsBusy. */
let skinsInFlight = 0;
/** One more skin being put on; call the returned function once when it is worn or given up. */
export function skinWorkStarted() {
  skinsInFlight++;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    skinsInFlight--;
  };
}
export const skinsBusy = () => skinsInFlight > 0;

/**
 * When an outfit may be put on (br-arena.ts sets it for a match): one a frame. Putting one on
 * (binding it, measuring the back for the worn gear) is ~7 ms; the pool's 16 bodies all changing
 * skin at once took one frame of 100–160 ms (cosmetics audit 2026-12-05).
 */
let bindGate: (() => Promise<void>) | null = null;
export function setSkinBindGate(fn: (() => Promise<void>) | null, only?: () => Promise<void>) {
  if (only && bindGate !== only) return;
  bindGate = fn;
}
export function skinBindSlot(): Promise<void> {
  return bindGate ? bindGate() : Promise.resolve();
}
/**
 * A texture made at most `max` pixels across (resized off the main thread), before it is first
 * uploaded. Only an ImageBitmap (as GLTFLoader gives where it can); anything else is left.
 */
export async function shrinkTexture(texture: THREE.Texture, max: number) {
  const image = texture.image as unknown;
  if (typeof ImageBitmap === "undefined" || !(image instanceof ImageBitmap)) return;
  const k = max / Math.max(image.width, image.height);
  if (!(k < 1)) return;
  const small = await createImageBitmap(image, {
    resizeWidth: Math.max(1, Math.round(image.width * k)),
    resizeHeight: Math.max(1, Math.round(image.height * k)),
    resizeQuality: "high",
    // As GLTFLoader's own bitmaps: the colours and normals untouched.
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
  });
  texture.image = small;
  texture.needsUpdate = true;
  image.close();
}

/** Load (shared, ref-counted) a skin file; the caller releases it with the outfit. */
export function retainSkinAsset(url: string) {
  const asset = retainAuthoredAsset(url, skinLoading());
  if (keepers > 0 && keepLimit > 0) keep(url);
  return asset;
}

/**
 * Load and ready skin files before anyone near wears them (the battle royale's flight: the
 * skins the players aboard have on). Only while a match keeps skins (keepSkinAssets), and at
 * most as many as it keeps, first ones first: each is held as a kept skin, so it costs no more
 * memory than wearing it would, and the outfit goes on without a download after landing.
 */
export function prefetchSkinAssets(urls: readonly string[]) {
  if (keepers <= 0 || keepLimit <= 0) return;
  for (const url of urls.slice(0, keepLimit).reverse()) {
    const fresh = !kept.has(url);
    keep(url);
    if (!fresh) continue;
    const asset = retainAuthoredAsset(url, skinLoading());
    void asset.ready
      .then((gltf) => prepareSkin(gltf))
      .catch(() => {})
      .finally(() => asset.release());
  }
}
