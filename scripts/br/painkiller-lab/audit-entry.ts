import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

/** Painkiller lab, step 1: measure the first-person arm rigs, the characters and the bottle (metres). */
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const w = window as unknown as Record<string, unknown>;
const r4 = (n: number) => +n.toFixed(4);
const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
const FINGERS = { index: 5, middle: 9, ring: 13, little: 17, thumb: 20 } as const;

async function hands(url: string, scale: number) {
  const g = await loader.loadAsync(url);
  const root = g.scene;
  root.updateWorldMatrix(true, true);
  const arm = root.getObjectByName("FPArms") as THREE.SkinnedMesh;
  const out: Record<string, unknown> = { vertices: arm.geometry.getAttribute("position").count };
  // Bind-pose skinned positions (the node rest pose), per vertex, with its heaviest bone.
  const pos = arm.geometry.getAttribute("position"),
    si = arm.geometry.getAttribute("skinIndex"),
    sw = arm.geometry.getAttribute("skinWeight");
  arm.skeleton.update();
  const P: THREE.Vector3[] = [],
    B: string[] = [];
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    arm.applyBoneTransform(i, v);
    P.push(v.clone().applyMatrix4(arm.matrixWorld));
    let best = 0;
    for (let j = 1; j < 4; j++) if (sw.getComponent(i, j) > sw.getComponent(i, best)) best = j;
    B.push(arm.skeleton.bones[si.getComponent(i, best)]!.name);
  }
  for (const side of ["L", "R"] as const) {
    const bn = (n: number, end = false) =>
      root.getObjectByName(`Bone_${side}${String(n).padStart(3, "0")}${end ? "_end" : ""}`)!;
    const hand = root.getObjectByName(`Hand_${side}`)!;
    const wrist = at(hand);
    const fingers: Record<string, unknown> = {};
    for (const [name, base] of Object.entries(FINGERS)) {
      const pts = [bn(base), bn(base + 1), bn(base + 2), bn(base + 2, true)].map(at);
      const seg = [0, 1, 2].map((i) => pts[i]!.distanceTo(pts[i + 1]!) * scale);
      // Thickness: glove vertices riding each phalanx bone, their largest distance from the bone line ×2.
      const thick = [0, 1, 2].map((i) => {
        const a = pts[i]!,
          d = pts[i + 1]!.clone().sub(a),
          len = d.length();
        d.normalize();
        const name_ = `Bone_${side}${String(base + i).padStart(3, "0")}`;
        const radii: number[] = [];
        P.forEach((p, k) => {
          if (B[k] !== name_) return;
          const rel = p.clone().sub(a),
            t = rel.dot(d);
          if (t < len * 0.25 || t > len * 0.75) return;
          radii.push(rel.addScaledVector(d, -t).length());
        });
        radii.sort((x, y) => x - y);
        return radii.length ? r4(radii[Math.floor(radii.length * 0.9)]! * 2 * scale) : null;
      });
      fingers[name] = {
        segments: seg.map(r4),
        length: r4(seg.reduce((s, x) => s + x, 0)),
        thickness: thick,
        knuckleFromWrist: r4(pts[0]!.distanceTo(wrist) * scale),
      };
    }
    const idx = at(bn(5)),
      lit = at(bn(17)),
      mid = at(bn(9));
    const across = idx.clone().sub(lit).normalize();
    const along = mid.clone().sub(wrist);
    along.addScaledVector(across, -along.dot(across)).normalize();
    const normal = new THREE.Vector3().crossVectors(across, along).normalize();
    // Palm slab: vertices riding the hand bone, between the wrist and the knuckles.
    let nMin = Infinity,
      nMax = -Infinity,
      aMin = Infinity,
      aMax = -Infinity;
    const palmLen = mid.clone().sub(wrist).dot(along);
    P.forEach((p, k) => {
      if (B[k] !== `Hand_${side}`) return;
      const rel = p.clone().sub(wrist),
        t = rel.dot(along);
      if (t < palmLen * 0.35 || t > palmLen * 0.85) return;
      nMin = Math.min(nMin, rel.dot(normal));
      nMax = Math.max(nMax, rel.dot(normal));
      aMin = Math.min(aMin, rel.dot(across));
      aMax = Math.max(aMax, rel.dot(across));
    });
    const up = root.getObjectByName(`UpArm_${side}`)!,
      fore = root.getObjectByName(`Forearm_${side}`)!,
      shoulder = root.getObjectByName(`Arm_${side}`)!;
    // Cuff: vertices behind the wrist.
    let cuff = 0;
    P.forEach((p, k) => {
      if (!B[k]!.includes(side)) return;
      cuff = Math.max(cuff, -p.clone().sub(wrist).dot(along));
    });
    out[side] = {
      handScale: hand.scale.toArray().map(r4),
      palmLength_wristToMiddleKnuckle: r4(palmLen * scale),
      knuckleSpan_indexToLittle: r4(idx.distanceTo(lit) * scale),
      palmWidth_glove: r4((aMax - aMin) * scale),
      palmThickness_glove: r4((nMax - nMin) * scale),
      cuffBehindWrist: r4(cuff * scale),
      rigUpperArm: r4(at(up).distanceTo(at(fore)) * scale),
      rigForearm: r4(at(fore).distanceTo(wrist) * scale),
      rigShoulderToUpArm: r4(at(shoulder).distanceTo(at(up)) * scale),
      fingers,
    };
  }
  const names = new Set(B);
  out.gloveBones = [...names].sort().join(" ");
  return out;
}

async function character(url: string) {
  const g = await loader.loadAsync(url);
  const root = g.scene;
  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(root);
  const h = box.max.y - box.min.y;
  const k = 1.8 / h; // the game stands them 1.8 m tall (checked against createCharacter below)
  const p = (n: string) => {
    const o = root.getObjectByName(n);
    return o ? at(o) : null;
  };
  const d = (a: string, b: string) => {
    const x = p(a),
      y = p(b);
    return x && y ? r4(x.distanceTo(y) * k) : null;
  };
  const out: Record<string, unknown> = { modelHeight: r4(h), scaledBy: r4(k) };
  for (const s of ["Left", "Right"]) {
    out[s] = {
      clavicle: d(`${s}Shoulder`, `${s}Arm`),
      upperArm: d(`${s}Arm`, `${s}ForeArm`),
      forearm: d(`${s}ForeArm`, `${s}Hand`),
      shoulderHeight: p(`${s}Arm`) ? r4((p(`${s}Arm`)!.y - box.min.y) * k) : null,
      shoulderOut: p(`${s}Arm`) ? r4(Math.abs(p(`${s}Arm`)!.x) * k) : null,
      handToMiddle1: d(`${s}Hand`, `${s}HandMiddle1`),
    };
  }
  out.headTop = p("HeadTop_End") ? r4((p("HeadTop_End")!.y - box.min.y) * k) : null;
  out.head = p("Head") ? r4((p("Head")!.y - box.min.y) * k) : null;
  out.jaw = p("Jaw") ? r4((p("Jaw")!.y - box.min.y) * k) : null;
  out.shoulderSpan = d("LeftArm", "RightArm");
  return out;
}

async function bottle(url: string) {
  const g = await loader.loadAsync(url);
  g.scene.updateWorldMatrix(true, true);
  const out: Record<string, unknown> = {};
  g.scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const pos = o.geometry.getAttribute("position");
    const v = new THREE.Vector3();
    const box = new THREE.Box3();
    const rings = new Map<number, number>();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      box.expandByPoint(v);
      const y = Math.round(v.y * 400) / 400; // 2.5 mm slices
      rings.set(y, Math.max(rings.get(y) ?? 0, Math.hypot(v.x, v.z)));
    }
    out[o.name || o.parent!.name] = {
      min: box.min.toArray().map(r4),
      max: box.max.toArray().map(r4),
      size: box.getSize(new THREE.Vector3()).toArray().map(r4),
      profile_y_radius: [...rings].sort((a, b) => a[0] - b[0]).map(([y, r]) => [r4(y), r4(r)]),
      triangles: (o.geometry.index?.count ?? pos.count) / 3,
    };
  });
  return out;
}

w.ready = Promise.resolve(true);
w.audit = async () => ({
  police_fp: await hands("/fps/models/m4a1-authored.glb", 0.52),
  terrorist_fp: await hands("/fps/models/ak47-authored.glb", 0.52),
  police_3p: await character("/fps/models/police-swat.glb"),
  terrorist_3p: await character("/fps/models/terrorist-fighter.glb"),
  bottle: await bottle("/fps/br/models/painkillers.glb"),
});
