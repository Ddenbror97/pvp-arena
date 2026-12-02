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

/** Bind a copy of `source` to the character under `root`; null if a bone is missing. */
export function bindOutfit(
  source: THREE.SkinnedMesh,
  root: THREE.Object3D,
  options: { noVest: boolean },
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
    // A cosmetic bone of the outfit's own (Azrael's cloak: cloak_*): hung from its parent in the
    // character's skeleton at its bind place, posed by the game (character-cloak.ts). Never a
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
  mesh.bind(skeleton, bindMatrix.clone());
  // Posed every frame like the base meshes (cloneAuthoredModel): never culled by a rest bound.
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return {
    mesh,
    cosmetic,
    dispose() {
      mesh.removeFromParent();
      for (const c of cosmetic) c.removeFromParent();
      material.dispose();
      skeleton.dispose();
    },
  };
}

/** The outfit's own cosmetic bones (never the game's skeleton): Azrael's cloak chains. */
export const COSMETIC_BONE = /^cloak_[A-Z]\d$/;

/** Load (shared, ref-counted) a skin file; the caller releases it with the outfit. */
export function retainSkinAsset(url: string) {
  return retainAuthoredAsset(url);
}
