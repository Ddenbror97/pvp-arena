import * as THREE from "three";
import { registerFirstPersonArms } from "../first-person-skin";
import { ConvexGeometry } from "three/addons/geometries/ConvexGeometry.js";
import { cloneAuthoredModel, retainAuthoredAsset } from "../authored-assets";
import {
  createGloveMaterial,
  sharpenViewmodelTextures,
  type ViewmodelVariant,
} from "../authored-viewmodel";
import { fitContinuousForearms } from "../fitted-rifle-hands";
import { basisQuaternion, bone, handFrame, type Side } from "../hand-rig";
import { createSkinMaterial } from "../forearm-detail";
import { sleeveMesh, sleeveParts } from "../karambit-viewmodel";

/**
 * The hands that take the Painkillers in first person (owner, 2026-11-29: "rebuild from scratch
 * ... anatomical accuracy, realistic hand-to-object interaction").
 *
 * The same arms as every gun, the knife and the grenades (the team's gloves, forearm builder,
 * sleeves and watch), with one difference: the gloves stay SKINNED. The rifle, knife and grenade
 * hands bake a few finger poses into meshes and blend them as morphs, which is right for a grip
 * that never changes; here every finger joint turns on its own bone each frame (15 joints a
 * hand), so the fingers close round the bottle, pinch the lid and cup the tablets by rotation,
 * never by sliding vertices between two shapes.
 *
 * Each hand is a wrist group (metres, in the parent's space: the view camera) holding the rig's
 * `Hand_*` bone and its finger chains, and a forearm group swung about the wrist to the elbow
 * the arm solver gives (painkiller-arm.ts). Nothing here decides a pose: `setHand` is given the
 * wrist, the elbow direction and the fifteen joint rotations of a baked clip (painkiller-clip.ts).
 */
/** Finger joints a hand, in clip order: index, middle, ring, little (knuckle, middle, end), thumb. */
export const HAND_JOINTS = [5, 6, 7, 9, 10, 11, 13, 14, 15, 17, 18, 19, 20, 21, 22] as const;
/** Wrist to elbow (metres): the characters' own forearms (police-swat 0.282, terrorist 0.281). */
export const FOREARM_M = 0.28;

export type PainkillerHands = ReturnType<typeof createPainkillerHands>;
export function createPainkillerHands(
  parent: THREE.Object3D,
  variant: ViewmodelVariant,
  /** The camera the hands are drawn with (the forearms' cut ends are kept out of its picture). */
  camera?: THREE.PerspectiveCamera,
) {
  const asset = retainAuthoredAsset(variant.asset);
  const S = variant.forearms.scale;
  const root = new THREE.Group();
  root.name = `painkiller-hands-${variant.arms}`;
  root.visible = false;
  parent.add(root);
  const armsRoot = new THREE.Group();
  armsRoot.scale.setScalar(S);
  root.add(armsRoot);
  const owned = {
    geometry: [] as THREE.BufferGeometry[],
    materials: [] as THREE.Material[],
    textures: [] as THREE.Texture[],
  };
  const makeHand = (side: Side) => {
    const wrist = new THREE.Group(),
      forearm = new THREE.Group(),
      align = new THREE.Group(),
      unalign = new THREE.Group();
    wrist.name = `painkiller-wrist-${side}`;
    forearm.name = `painkiller-forearm-${side}`;
    forearm.add(align);
    align.add(unalign);
    armsRoot.add(wrist, forearm);
    return {
      wrist,
      forearm,
      align,
      unalign,
      /** The forearm's direction (wrist to elbow) in the hand's own frame, wrist straight. */
      neutral: new THREE.Vector3(-1, 0, 0),
      bones: [] as THREE.Object3D[],
      gloves: null as THREE.SkinnedMesh | null,
      /** +1 when little → index runs along the hand frame's +Z, −1 otherwise. */
      acrossSign: 1,
      length: FOREARM_M / S,
    };
  };
  const hands = { R: makeHand("R"), L: makeHand("L") };
  let unregisterArms: (() => void) | null = null;
  let stopped = false,
    loaded = false,
    instance: ReturnType<typeof cloneAuthoredModel> | undefined;

  const ready = asset.ready
    .then((gltf) => {
      if (stopped) return;
      instance = cloneAuthoredModel(gltf.scene);
      const holder = new THREE.Group();
      armsRoot.add(holder);
      holder.add(instance.root);
      root.updateWorldMatrix(true, true);
      const arm = instance.root.getObjectByName("FPArms") as THREE.SkinnedMesh;
      const toArms = new THREE.Matrix4()
        .copy(armsRoot.matrixWorld)
        .invert()
        .multiply(instance.root.matrixWorld);
      const armsInverse = armsRoot.matrixWorld.clone().invert();
      // Forearms straight out of each wrist (along the hand bone's −Y): the wrist's bend is then
      // exactly the angle between this and the solved elbow, measured from a straight wrist.
      const elbow = {} as Record<Side, THREE.Vector3>;
      for (const side of ["L", "R"] as const) {
        const hand = instance.root.getObjectByName(`Hand_${side}`)!;
        elbow[side] = new THREE.Vector3(0, -1, 0)
          .transformDirection(hand.matrixWorld)
          .transformDirection(armsInverse)
          .multiplyScalar(FOREARM_M / S);
      }
      const built = fitContinuousForearms(arm, armsRoot, new THREE.Matrix4(), {
        ...variant.forearms,
        elbow,
      });
      const sleeves = sleeveParts(instance.root, variant.arms, owned.geometry);
      const skin = sleeves.duty ? null : createSkinMaterial(owned);
      const gloveMaterial = createGloveMaterial(
        (Array.isArray(arm.material)
          ? arm.material[0]!
          : arm.material) as THREE.MeshStandardMaterial,
      );
      owned.materials.push(gloveMaterial);
      // Your character skin on these arms too (first-person-skin.ts): gloves and sleeves.
      const skinSleeves: THREE.Mesh[] = [];
      const skinForearms: THREE.Mesh[] = [];
      const bareStandIn = skin ? null : new THREE.MeshStandardMaterial();
      if (bareStandIn) owned.materials.push(bareStandIn);
      const sideOfBone = arm.skeleton.bones.map((b) => (/L(?:$|\d)|\.L/.test(b.name) ? 1 : -1));
      const digitBone = arm.skeleton.bones.map((b) =>
        /^Bone_[LR]0(?:0[5-7]|09|1[01]|1[3-5]|1[7-9]|2[0-2])$/.test(b.name),
      );
      for (const side of ["L", "R"] as const) {
        const hand = hands[side];
        const b = built[side];
        b.gloves.dispose();
        // The hand's frame at rest: wrist, fingers' axis (X), palm normal (Y).
        const frame = handFrame(instance.root, side);
        const rest = frame.wrist.clone().applyMatrix4(toArms);
        const along = frame.hand.clone().transformDirection(toArms),
          palm = frame.palm.clone().transformDirection(toArms),
          across = frame.across.clone().transformDirection(toArms);
        const basis = basisQuaternion(along, palm);
        hand.acrossSign = Math.sign(across.dot(new THREE.Vector3(0, 0, 1).applyQuaternion(basis)));
        const restFrame = new THREE.Matrix4().compose(rest, basis, new THREE.Vector3(1, 1, 1));
        const restInverse = restFrame.clone().invert();
        // Everything authored in the arms' rest space goes under a child holding the inverse
        // of the rest frame, so the wrist group's own transform IS the hand's frame.
        const content = new THREE.Group();
        content.applyMatrix4(restInverse);
        hand.wrist.add(content);
        hand.wrist.position.copy(rest);
        hand.wrist.quaternion.copy(basis);
        hand.wrist.updateWorldMatrix(true, true);
        const handBone = instance.root.getObjectByName(`Hand_${side}`)!;
        content.attach(handBone);
        hand.bones = HAND_JOINTS.map((n) => handBone.getObjectByName(bone(side, n))!);
        // The glove: this hand's triangles of the authored mesh with their skin weights.
        hand.gloves = skinnedGlove(
          arm,
          side === "L" ? 1 : -1,
          sideOfBone,
          digitBone,
          gloveMaterial,
        );
        hand.gloves.name = `painkiller-gloves-${side}`;
        owned.geometry.push(hand.gloves.geometry);
        root.add(hand.gloves);
        // The forearm (skin, or the team's sleeve and watch wrapped on the same surface).
        const elbowAt = b.path.point(0, 0, -b.path.length, new THREE.Vector3());
        hand.neutral.copy(elbowAt.sub(rest).normalize()).applyQuaternion(basis.clone().invert());
        hand.align.quaternion.setFromUnitVectors(Z_AXIS, hand.neutral);
        hand.unalign.quaternion.copy(hand.align.quaternion).invert();
        const armContent = new THREE.Group();
        armContent.applyMatrix4(restInverse);
        hand.unalign.add(armContent);
        // (Under a full-length sleeve the bare forearm is kept hidden, for a character skin with
        // bare arms: first-person-skin.ts, as on the rifles in authored-viewmodel.ts.)
        owned.geometry.push(b.skin);
        const forearm = new THREE.Mesh(b.skin, skin ?? bareStandIn!);
        forearm.visible = !!skin;
        armContent.add(forearm);
        skinForearms.push(forearm);
        for (const part of sleeves.parts) {
          const sleeve = sleeveMesh(part, b.path, variant, owned.geometry);
          skinSleeves.push(sleeve);
          armContent.add(sleeve);
        }
        hand.forearm.position.copy(rest);
        hand.forearm.quaternion.copy(basis);
      }
      unregisterArms = registerFirstPersonArms(gloveMaterial, skinSleeves, skinForearms);
      // A thumb of a thumb's size (owner, 2026-11-29): the authored one is as long as the index
      // finger beyond its root and a third thicker. Its two free joints are shortened and all
      // three slimmed, in the skin itself (each bone's own scale, about its own joint) with the
      // joints beyond moved in to match; the bones stay rigid.
      for (const side of ["L", "R"] as const)
        THUMB_SIZE.forEach(({ length, girth }, j) => {
          const b = hands[side].bones[12 + j]!;
          const at = arm.skeleton.bones.indexOf(b as THREE.Bone);
          if (at < 0) return;
          arm.skeleton.boneInverses[at]!.premultiply(
            new THREE.Matrix4().makeScale(girth, length, girth),
          );
          b.children[0]?.position.multiplyScalar(length);
        });
      holder.removeFromParent();
      root.updateWorldMatrix(true, true);
      // One hand of the authored pair is a mirror image (inside out): wound the right way round.
      for (const side of ["L", "R"] as const) outsideOutSkinned(hands[side].gloves!);
      root.traverse((object) => {
        object.layers.set(1);
        if (object instanceof THREE.Mesh) {
          object.castShadow = false;
          object.receiveShadow = false;
          object.frustumCulled = false;
        }
      });
      sharpenViewmodelTextures(root);
      loaded = true;
    })
    .catch((error) => console.warn("Painkiller hands unavailable.", error));

  const q = new THREE.Quaternion(),
    swing = new THREE.Quaternion(),
    v = new THREE.Vector3(),
    dir = new THREE.Vector3();
  /** Keep the forearm's cut end out of the picture (as the grenade arms do); off for the lab. */
  let hideEnds = true;

  function stretch(hand: (typeof hands)["R"]) {
    let k = 1;
    if (hideEnds && camera) {
      const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.04,
        tanH = tanV * camera.aspect;
      // (The parent may be moved in front of the camera: the walk's sway, a cancelled use.)
      dir
        .copy(hand.neutral)
        .applyQuaternion(hand.forearm.quaternion)
        .applyQuaternion(parent.quaternion);
      const length = hand.length * S;
      v.copy(hand.forearm.position)
        .multiplyScalar(S)
        .applyQuaternion(parent.quaternion)
        .add(parent.position);
      const wx = v.x,
        wy = v.y,
        wz = v.z;
      for (; k < 4; k += 0.1) {
        const x = wx + dir.x * length * k,
          y = wy + dir.y * length * k,
          z = wz + dir.z * length * k;
        if (z > -camera.near || Math.abs(x) > -z * tanH || Math.abs(y) > -z * tanV) break;
      }
    }
    const widen = Math.min(1.45, 1 + 0.22 * (k - 1));
    hand.align.scale.set(widen, widen, k);
  }

  return {
    root,
    ready,
    hands,
    scale: S,
    get loaded() {
      return loaded;
    },
    set hideEnds(on: boolean) {
      hideEnds = on;
    },
    /**
     * One hand this frame: the wrist (metres, the parent's space), the hand's frame there (X
     * along the fingers, Y out of the palm), the unit direction from the wrist to the elbow,
     * and the fifteen joint rotations (x, y, z, w each) from `at` in `joints`.
     */
    setHand(
      side: Side,
      px: number,
      py: number,
      pz: number,
      frame: THREE.Quaternion,
      elbow: THREE.Vector3,
      joints: ArrayLike<number>,
      at = 0,
    ) {
      const hand = hands[side];
      hand.wrist.position.set(px / S, py / S, pz / S);
      hand.wrist.quaternion.copy(frame);
      hand.forearm.position.copy(hand.wrist.position);
      v.copy(hand.neutral).applyQuaternion(frame);
      swing.setFromUnitVectors(v, elbow);
      hand.forearm.quaternion.copy(swing).multiply(frame);
      stretch(hand);
      for (let i = 0; i < hand.bones.length; i++) {
        const o = at + i * 4;
        q.set(joints[o]!, joints[o + 1]!, joints[o + 2]!, joints[o + 3]!);
        hand.bones[i]!.quaternion.copy(q).normalize();
      }
    },
    /**
     * The glove's web between the thumb and the palm (owner, 2026-11-29: "re-design the glove so
     * this angle is connected"; then, of a patch laid over it: "glued on the glove and not part
     * of the glove"). The authored glove is two lobes there, the thumb's root and the heel of
     * the palm, with a cleft between them; with the thumb brought round a bottle the cleft opens
     * and what is held shows through it.
     *
     * So the glove itself is re-shaped there, for the hand as it is posed now: its own vertices
     * in the cleft are drawn out to the skin a glove would stretch across it (the convex hull of
     * the thumb's root and the palm beside it), each along the line from the middle of that
     * region, which unfolds the cleft without one side crossing the other. Nothing is added: it
     * is the same mesh, texture and seams, and the change is written back through each vertex's
     * own skinning, so it holds as the hand moves. For a grip whose fingers do not change (the
     * right hand on the bottle). `keepOut` moves a point (the glove's own space, metres) out
     * of what the hand holds. Returns how many vertices were drawn out.
     */
    addWeb(side: Side, keepOut?: (point: THREE.Vector3) => void, reach = 0.03) {
      const hand = hands[side],
        mesh = hand.gloves;
      if (!mesh || mesh.userData["webbed"]) return 0;
      mesh.userData["webbed"] = true;
      root.updateWorldMatrix(true, true);
      mesh.updateMatrixWorld(true);
      mesh.skeleton.update();
      const geometry = mesh.geometry,
        position = geometry.getAttribute("position"),
        normal = geometry.getAttribute("normal"),
        si = geometry.getAttribute("skinIndex"),
        sw = geometry.getAttribute("skinWeight");
      const boneOf = mesh.skeleton.bones.map((b) => hand.bones.indexOf(b));
      const matrices = mesh.skeleton.boneMatrices!;
      // Each vertex's own skinning as one matrix (posed = M · bind), and the posed glove.
      const count = position.count;
      const skin: THREE.Matrix4[] = [],
        posed: THREE.Vector3[] = [];
      const bone = new THREE.Matrix4(),
        sum = new Float32Array(16);
      for (let i = 0; i < count; i++) {
        sum.fill(0);
        for (let k = 0; k < 4; k++) {
          const w = sw.getComponent(i, k);
          if (!w) continue;
          const o = si.getComponent(i, k) * 16;
          for (let j = 0; j < 16; j++) sum[j] = sum[j]! + matrices[o + j]! * w;
        }
        const m = bone
          .fromArray(sum)
          .clone()
          .premultiply(mesh.bindMatrixInverse)
          .multiply(mesh.bindMatrix);
        skin.push(m);
        posed.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(m));
      }
      // The region: the thumb's root, the start of its next joint, the hand's skin beside them.
      const local = (o: THREE.Object3D) =>
        mesh.worldToLocal(o.getWorldPosition(new THREE.Vector3()));
      const base = local(hand.bones[12]!),
        next = local(hand.bones[13]!);
      const chosen: number[] = [];
      for (let i = 0; i < count; i++) {
        let heavy = 0;
        for (let k = 1; k < 4; k++)
          if (sw.getComponent(i, k) > sw.getComponent(i, heavy)) heavy = k;
        const joint = boneOf[si.getComponent(i, heavy)]!;
        if (joint >= 0 && joint !== 12 && joint !== 13) continue;
        const p = posed[i]!;
        if (joint === 13 && p.distanceTo(next) > reach * 0.55) continue;
        if (joint < 0 && p.distanceTo(base) > reach && p.distanceTo(next) > reach * 0.8) continue;
        chosen.push(i);
      }
      if (chosen.length < 8) return 0;
      const hull = new ConvexGeometry(chosen.map((i) => posed[i]!));
      const hp = hull.getAttribute("position");
      const middle = new THREE.Vector3();
      for (const i of chosen) middle.add(posed[i]!);
      middle.multiplyScalar(1 / chosen.length);
      // The hull's faces as planes (outward normal, a point on each).
      const faces: { n: THREE.Vector3; d: number }[] = [];
      const a = new THREE.Vector3(),
        b = new THREE.Vector3(),
        c = new THREE.Vector3();
      for (let f = 0; f < hp.count; f += 3) {
        a.fromBufferAttribute(hp, f);
        b.fromBufferAttribute(hp, f + 1);
        c.fromBufferAttribute(hp, f + 2);
        const n = b.clone().sub(a).cross(c.clone().sub(a));
        if (n.lengthSq() < 1e-16) continue;
        n.normalize();
        if (n.dot(a.clone().sub(middle)) < 0) n.negate();
        faces.push({ n, d: n.dot(a.clone().sub(middle)) });
      }
      hull.dispose();
      const dir = new THREE.Vector3(),
        moved: number[] = [];
      for (const i of chosen) {
        dir.copy(posed[i]!).sub(middle);
        // How far along this line the hull is (1 = the vertex is on it already).
        let t = Infinity;
        for (const face of faces) {
          const along = face.n.dot(dir);
          if (along > 1e-9) t = Math.min(t, face.d / along);
        }
        if (!(t > 1.001) || t > 6) continue;
        posed[i]!.copy(middle).addScaledVector(dir, t);
        // (Onto what the hand holds, never into it: the web lies on the glass.)
        keepOut?.(posed[i]!);
        moved.push(i);
      }
      if (!moved.length) return 0;
      // Back through each vertex's skinning into the mesh as it is stored.
      const inverse = new THREE.Matrix4();
      for (const i of moved) {
        a.copy(posed[i]!).applyMatrix4(inverse.copy(skin[i]!).invert());
        position.setXYZ(i, a.x, a.y, a.z);
      }
      position.needsUpdate = true;
      // Its shading from the new shape: smooth normals of the posed glove, taken back likewise
      // (for every vertex of the region, so there is no edge where the old ones meet the new).
      const sums = posed.map(() => new THREE.Vector3());
      const index = geometry.index!;
      for (let f = 0; f < index.count; f += 3) {
        const i0 = index.getX(f),
          i1 = index.getX(f + 1),
          i2 = index.getX(f + 2);
        a.copy(posed[i1]!).sub(posed[i0]!);
        b.copy(posed[i2]!).sub(posed[i0]!);
        c.crossVectors(a, b);
        sums[i0]!.add(c);
        sums[i1]!.add(c);
        sums[i2]!.add(c);
      }
      // (Vertices doubled along the texture's seams share one normal: by place.)
      const byPlace = new Map<string, THREE.Vector3>();
      const key = (v: THREE.Vector3) => `${v.x.toFixed(5)},${v.y.toFixed(5)},${v.z.toFixed(5)}`;
      for (const i of chosen) {
        const k = key(posed[i]!);
        const at = byPlace.get(k);
        if (at) at.add(sums[i]!);
        else byPlace.set(k, sums[i]!.clone());
      }
      const facing = new THREE.Vector3(),
        m3 = new THREE.Matrix3();
      // (The stored normals may point the other way round on a mirrored hand: keep their side.)
      for (const i of chosen) {
        c.copy(byPlace.get(key(posed[i]!))!).normalize();
        facing.fromBufferAttribute(normal, i).transformDirection(skin[i]!);
        if (facing.dot(sums[i]!) < 0 && !moved.includes(i)) continue;
        if (facing.dot(c) < 0 && !moved.includes(i)) c.negate();
        // n(bind) = Mᵀ · n(posed).
        c.applyMatrix3(m3.setFromMatrix4(skin[i]!).transpose()).normalize();
        normal.setXYZ(i, c.x, c.y, c.z);
      }
      normal.needsUpdate = true;
      const tangent = geometry.getAttribute("tangent");
      if (tangent) {
        // Tangents square to the new normals (Gram-Schmidt), their handedness kept.
        for (const i of chosen) {
          a.fromBufferAttribute(normal, i);
          b.set(tangent.getX(i), tangent.getY(i), tangent.getZ(i));
          b.addScaledVector(a, -a.dot(b));
          if (b.lengthSq() < 1e-10) continue;
          b.normalize();
          tangent.setXYZ(i, b.x, b.y, b.z);
        }
        tangent.needsUpdate = true;
      }
      return moved.length;
    },
    dispose() {
      stopped = true;
      unregisterArms?.();
      root.removeFromParent();
      for (const g of owned.geometry) g.dispose();
      for (const m of owned.materials) m.dispose();
      for (const t of owned.textures) t.dispose();
      instance?.dispose();
      asset.release();
    },
  };
}
const Z_AXIS = new THREE.Vector3(0, 0, 1);
/**
 * The gloved thumb: its root in the palm, then its two free joints (the audit's 31 and 32 mm
 * become 27 and 26, as a man's thumb in a glove; 33–24 mm thick becomes 30–21).
 */
const THUMB_SIZE = [
  { length: 1, girth: 0.92 },
  { length: 0.86, girth: 0.9 },
  { length: 0.82, girth: 0.88 },
] as const;

/** One hand of the authored glove mesh as its own skinned mesh on the same skeleton. */
function skinnedGlove(
  arm: THREE.SkinnedMesh,
  sign: number,
  sideOfBone: number[],
  digitBone: boolean[],
  material: THREE.Material,
) {
  const source = arm.geometry,
    weights = source.getAttribute("skinWeight"),
    joints = source.getAttribute("skinIndex");
  const count = source.getAttribute("position").count;
  const sides = new Float32Array(count),
    digits = new Float32Array(count);
  for (let i = 0; i < count; i++)
    for (let j = 0; j < 4; j++) {
      const weight = weights.getComponent(i, j);
      if (!weight) continue;
      const index = joints.getComponent(i, j);
      sides[i] = sides[i]! + sideOfBone[index]! * weight;
      if (digitBone[index]) digits[i] = digits[i]! + weight;
    }
  const remap = new Map<number, number>(),
    index: number[] = [];
  const triangles = source.index?.count ?? count;
  for (let i = 0; i < triangles; i += 3) {
    const ids = [0, 1, 2].map((j) => source.index?.getX(i + j) ?? i + j);
    if (ids.reduce((s, id) => s + sides[id]!, 0) * sign < 0) continue;
    for (const id of ids) {
      if (!remap.has(id)) remap.set(id, remap.size);
      index.push(remap.get(id)!);
    }
  }
  const geometry = new THREE.BufferGeometry();
  const take = (name: string, size: number, out: Float32Array | Uint16Array) => {
    const from = source.getAttribute(name);
    if (!from) return;
    for (const [a, b] of remap)
      for (let k = 0; k < size; k++) out[b * size + k] = from.getComponent(a, k);
    geometry.setAttribute(name, new THREE.BufferAttribute(out, size));
  };
  take("position", 3, new Float32Array(remap.size * 3));
  take("normal", 3, new Float32Array(remap.size * 3));
  take("tangent", 4, new Float32Array(remap.size * 4));
  take("uv", 2, new Float32Array(remap.size * 2));
  take("skinWeight", 4, new Float32Array(remap.size * 4));
  take("skinIndex", 4, new Uint16Array(remap.size * 4));
  const digit = new Float32Array(remap.size);
  for (const [a, b] of remap) digit[b] = digits[a]!;
  geometry.setAttribute("digit", new THREE.BufferAttribute(digit, 1));
  geometry.setIndex(index);
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.bind(arm.skeleton, arm.bindMatrix.clone());
  return mesh;
}

/** fitted-rifle-hands.ts `outsideOut` for a skinned glove: judged in its posed shape. */
function outsideOutSkinned(mesh: THREE.SkinnedMesh) {
  const geometry = mesh.geometry,
    index = geometry.index!,
    position = geometry.getAttribute("position");
  mesh.updateMatrixWorld(true);
  mesh.skeleton.update();
  const posed: THREE.Vector3[] = [];
  const centre = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const p = mesh.applyBoneTransform(i, new THREE.Vector3().fromBufferAttribute(position, i));
    posed.push(p);
    centre.add(p);
  }
  centre.multiplyScalar(1 / Math.max(1, posed.length));
  let volume = 0;
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3();
  for (let t = 0; t < index.count; t += 3) {
    a.copy(posed[index.getX(t)]!).sub(centre);
    b.copy(posed[index.getX(t + 1)]!).sub(centre);
    c.copy(posed[index.getX(t + 2)]!).sub(centre);
    volume += a.dot(b.cross(c));
  }
  if (volume >= 0) return false;
  const ids = index.array;
  for (let t = 0; t < ids.length; t += 3) {
    const swap = ids[t + 1]!;
    ids[t + 1] = ids[t + 2]!;
    ids[t + 2] = swap;
  }
  index.needsUpdate = true;
  const normal = geometry.getAttribute("normal");
  for (let i = 0; i < normal.count; i++)
    normal.setXYZ(i, -normal.getX(i), -normal.getY(i), -normal.getZ(i));
  const tangent = geometry.getAttribute("tangent");
  if (tangent) for (let i = 0; i < tangent.count; i++) tangent.setW(i, -tangent.getW(i));
  return true;
}
