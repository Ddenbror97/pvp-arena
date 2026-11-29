import * as THREE from "three";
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
        if (skin) {
          owned.geometry.push(b.skin);
          armContent.add(new THREE.Mesh(b.skin, skin));
        } else b.skin.dispose();
        for (const part of sleeves.parts)
          armContent.add(sleeveMesh(part, b.path, variant, owned.geometry));
        hand.forearm.position.copy(rest);
        hand.forearm.quaternion.copy(basis);
      }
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
     * this angle is connected"). The authored glove is two lobes there, the thumb's root and the
     * heel of the palm, with a cleft between them; with the thumb brought round a bottle the
     * cleft opens and what is held shows through it, so the thumb reads as stuck on. This closes
     * it as a glove's own gusset does: a skin stretched over the thumb's root, the start of its
     * next joint and the palm beside it (their convex hull, taking each point's own place in the
     * glove's texture), made once from the hand as it is posed now and fixed to the hand. For a
     * grip that does not change (the right hand on the bottle).
     */
    addWeb(side: Side, reach = 0.03) {
      const hand = hands[side],
        mesh = hand.gloves;
      if (!mesh) return;
      root.updateWorldMatrix(true, true);
      mesh.skeleton.update();
      const position = mesh.geometry.getAttribute("position"),
        uv = mesh.geometry.getAttribute("uv"),
        si = mesh.geometry.getAttribute("skinIndex"),
        sw = mesh.geometry.getAttribute("skinWeight");
      const boneOf = mesh.skeleton.bones.map((b) => hand.bones.indexOf(b));
      const toHand = hand.wrist.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
      const base = hand.wrist.worldToLocal(hand.bones[12]!.getWorldPosition(new THREE.Vector3())),
        next = hand.wrist.worldToLocal(hand.bones[13]!.getWorldPosition(new THREE.Vector3()));
      const points: THREE.Vector3[] = [],
        uvs: number[] = [],
        palm: boolean[] = [];
      const p = new THREE.Vector3();
      const r = reach / S;
      for (let i = 0; i < position.count; i++) {
        let heavy = 0;
        for (let k = 1; k < 4; k++)
          if (sw.getComponent(i, k) > sw.getComponent(i, heavy)) heavy = k;
        const joint = boneOf[si.getComponent(i, heavy)]!;
        // The thumb's root, the first third of its next joint, and the hand's own skin near them.
        if (joint >= 0 && joint !== 12 && joint !== 13) continue;
        mesh.applyBoneTransform(i, p.fromBufferAttribute(position, i)).applyMatrix4(toHand);
        if (joint === 13 && p.distanceTo(next) > r * 0.55) continue;
        if (joint < 0 && p.distanceTo(base) > r && p.distanceTo(next) > r * 0.8) continue;
        points.push(p.clone());
        uvs.push(uv.getX(i), uv.getY(i));
        palm.push(joint < 0);
      }
      if (points.length < 8) return;
      // Drawn a hair inside the hull (3% towards its middle, under a millimetre): where the
      // web lies on the glove's own surface the glove is the one seen, with no flicker between.
      const middle = new THREE.Vector3();
      for (const v of points) middle.add(v);
      middle.multiplyScalar(1 / points.length);
      for (const v of points) v.lerp(middle, 0.03);
      // Its place in the glove's texture: the palm panel beside the thumb carried on across it
      // (the palm's own position-to-texture mapping there, fitted and continued), so its ribs
      // and stitching run over the web instead of two far-apart pieces of the texture being
      // smeared into each other.
      const fit = panelMapping(points, uvs, palm);
      const hull = new ConvexGeometry(points);
      // Welded, so it shades as one smooth skin.
      const hp = hull.getAttribute("position");
      const key = (v: THREE.Vector3) => `${v.x.toFixed(5)},${v.y.toFixed(5)},${v.z.toFixed(5)}`;
      const source = new Map<string, number>();
      points.forEach((v, i) => source.set(key(v), i));
      const index: number[] = [],
        pos: number[] = [],
        tex: number[] = [];
      const seen = new Map<string, number>();
      for (let i = 0; i < hp.count; i++) {
        p.fromBufferAttribute(hp, i);
        const k = key(p);
        let id = seen.get(k);
        if (id === undefined) {
          id = pos.length / 3;
          seen.set(k, id);
          pos.push(p.x, p.y, p.z);
          const from = source.get(k) ?? 0;
          if (fit) tex.push(fit(p, 0), fit(p, 1));
          else tex.push(uvs[from * 2]!, uvs[from * 2 + 1]!);
        }
        index.push(id);
      }
      hull.dispose();
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geometry.setAttribute("uv", new THREE.Float32BufferAttribute(tex, 2));
      geometry.setIndex(index);
      geometry.computeVertexNormals();
      owned.geometry.push(geometry);
      // In the glove's own cloth: each corner keeps its place in the glove's texture, so the
      // weave and stitching carry across it (owner, 2026-11-29: "the texture should be there").
      geometry.setAttribute(
        "digit",
        new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3), 1),
      );
      const material = Array.isArray(mesh.material) ? mesh.material[0]! : mesh.material;
      const web = new THREE.Mesh(geometry, material);
      web.name = `painkiller-web-${side}`;
      web.layers.set(1);
      web.frustumCulled = false;
      hand.wrist.getObjectByName(web.name)?.removeFromParent();
      hand.wrist.add(web);
    },
    dispose() {
      stopped = true;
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

/**
 * A position's place in the texture, as the marked points have it: u and v each fitted as a
 * plane over position (least squares, lightly damped). Null with too few points to fit.
 */
function panelMapping(points: THREE.Vector3[], uvs: number[], use: boolean[]) {
  const middle = new THREE.Vector3();
  let n = 0;
  points.forEach((p, i) => {
    if (!use[i]) return;
    middle.add(p);
    n++;
  });
  if (n < 12) return null;
  middle.multiplyScalar(1 / n);
  // Normal equations for [x, y, z, 1] against u and v.
  const A = Array.from({ length: 4 }, () => new Array<number>(4).fill(0));
  const b = [new Array<number>(4).fill(0), new Array<number>(4).fill(0)];
  points.forEach((p, i) => {
    if (!use[i]) return;
    const row = [p.x - middle.x, p.y - middle.y, p.z - middle.z, 1];
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) A[r]![c] = A[r]![c]! + row[r]! * row[c]!;
      b[0]![r] = b[0]![r]! + row[r]! * uvs[i * 2]!;
      b[1]![r] = b[1]![r]! + row[r]! * uvs[i * 2 + 1]!;
    }
  });
  for (let r = 0; r < 3; r++) A[r]![r] = A[r]![r]! + 1e-7 * n;
  const solve = (rhs: number[]) => {
    const M = A.map((row, i) => [...row, rhs[i]!]);
    for (let c = 0; c < 4; c++) {
      let pivot = c;
      for (let r = c + 1; r < 4; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[pivot]![c]!)) pivot = r;
      [M[c], M[pivot]] = [M[pivot]!, M[c]!];
      const d = M[c]![c]! || 1e-12;
      for (let r = 0; r < 4; r++) {
        if (r === c) continue;
        const k = M[r]![c]! / d;
        for (let j = c; j <= 4; j++) M[r]![j] = M[r]![j]! - k * M[c]![j]!;
      }
    }
    return M.map((row, i) => row[4]! / (row[i]! || 1e-12));
  };
  const k = [solve(b[0]!), solve(b[1]!)];
  return (p: THREE.Vector3, channel: 0 | 1) => {
    const c = k[channel]!;
    return c[0]! * (p.x - middle.x) + c[1]! * (p.y - middle.y) + c[2]! * (p.z - middle.z) + c[3]!;
  };
}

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
