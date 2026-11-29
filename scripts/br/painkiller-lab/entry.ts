import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { createPainkillerView, type PainkillerDress } from "@/lib/fps/br/painkiller-view";
import {
  decodeClip,
  encodeClip,
  FRAME_FLOATS,
  OFF,
  PK_FPS,
  sampleClip,
  type ClipHeader,
} from "@/lib/fps/br/painkiller-clip";
import { createAuthor, FOREARM, FRAMES, SECONDS, SHOULDER, UPPER_ARM, type Bottle } from "./author";
import { createValidator, TOLERANCE } from "./validate";

/**
 * Painkiller lab: the inspection room. The same view the game draws (painkiller-view.ts, the
 * baked clip through the game's own sampler), looked at from any camera: the player's eye, 24
 * fixed viewpoints round the arms, close-ups that follow the grip, the thumbs, the lid, the
 * palm, the wrists and the elbows, and an orbit. Outside the eye's view the forearms are shown
 * at their true length with the solved upper arms and shoulders drawn in, so an elbow can be
 * judged as a joint.
 */
const W = 960,
  H = 540;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fa7bd);
scene.add(new THREE.HemisphereLight(0xe4eaff, 0x40382c, 1.9));
const key = new THREE.DirectionalLight(0xfff0d8, 1.6);
key.position.set(-1, 2, 1);
scene.add(key);
// The player's eye: at the origin, looking down −Z (the clip's own space).
const eye = new THREE.PerspectiveCamera(60, W / H, 0.01, 8);
eye.layers.enable(1);
scene.add(eye);
const inspect = new THREE.PerspectiveCamera(40, W / H, 0.01, 20);
inspect.layers.enable(1);
scene.add(inspect);
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
// (The glove's web is made after the bake, from the grip the bake solves: never before it, so
// the grip is solved and checked on the glove as authored.)
const view = createPainkillerView(eye, loader, (p) => p, { web: false });
// The solved upper arms, shoulders and the head's place (inspection only).
const body = new THREE.Group();
scene.add(body);
const flesh = new THREE.MeshStandardMaterial({ color: 0x55606c, roughness: 0.9 });
const upper = {
  R: new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 1, 16), flesh),
  L: new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 1, 16), flesh),
};
const ball = () => new THREE.Mesh(new THREE.SphereGeometry(0.048, 16, 12), flesh);
const joints = { R: [ball(), ball()], L: [ball(), ball()] };
const head = new THREE.Mesh(
  new THREE.SphereGeometry(0.1, 24, 16),
  new THREE.MeshStandardMaterial({
    color: 0x8a9099,
    roughness: 0.9,
    transparent: true,
    opacity: 0.55,
  }),
);
head.position.set(0, -0.02, 0.09);
const mouth = new THREE.Mesh(
  new THREE.SphereGeometry(0.012, 12, 8),
  new THREE.MeshStandardMaterial({ color: 0xb03030 }),
);
mouth.position.set(0, -0.072, -0.03);
body.add(upper.R, upper.L, ...joints.R, ...joints.L, head, mouth);

const w = window as unknown as Record<string, unknown>;
let bottle: Bottle;
let header: ClipHeader;
const frame = new Float32Array(FRAME_FLOATS);
w.ready = view.ready.then(async () => {
  const g = await loader.loadAsync("/fps/br/models/painkillers.glb");
  const x = g.scene.getObjectByName("Painkillers")!.userData as Record<string, unknown>;
  const v3 = (a: unknown) => new THREE.Vector3(...(a as [number, number, number]));
  const tab = x.tab as { at: number[]; width: number; thick: number; out: number };
  bottle = {
    hinge: v3(x.hinge),
    capRadius: x.capRadius as number,
    capHeight: x.capHeight as number,
    cap: v3(x.cap),
    tab: { at: v3(tab.at), width: tab.width, thick: tab.thick, depth: tab.out + 0.0024 },
    mouth: v3(x.mouth),
    pill: { length: 0.0228, radius: 0.00405 },
  };
  return true;
});

/** Solve, bake and check on both arm dresses; the clip as base64 for the driver to save. */
w.bake = () => {
  const started = performance.now();
  const reports = [];
  let data: Float32Array | null = null;
  let T: Record<string, number | number[]> = {};
  let described: unknown;
  for (const dress of ["police", "jacket"] as const) {
    const rig = view.rigs[dress];
    view.root.visible = true;
    view.root.position.set(0, 0, 0);
    view.root.rotation.set(0, 0, 0);
    const author = createAuthor(rig, bottle);
    const checks = createValidator(author, rig, bottle, dress);
    const out = new Float32Array(FRAMES * FRAME_FLOATS);
    const errors: number[] = [];
    for (let i = 0; i < FRAMES; i++) {
      author.frame(i / PK_FPS, out, i * FRAME_FLOATS);
      errors.push(author.info.pinchError);
      checks.frame(i, out);
    }
    reports.push(checks.finish(errors));
    if (!data) {
      data = out;
      T = author.T;
      described = author.describe();
    } else {
      // One clip for both dresses only if the two rigs solve to the same numbers.
      let d = 0;
      for (let i = 0; i < out.length; i++) d = Math.max(d, Math.abs(out[i]! - data[i]!));
      (reports[1] as Record<string, unknown>).differsFromPolice = d;
    }
  }
  const t = T as Record<string, number> & { drop: number[] };
  header = {
    frames: FRAMES,
    seconds: SECONDS,
    // (The game's own list is painkiller-anim.ts PAINKILLER_CUE_SECONDS; a test keeps the two the same.)
    cues: [
      [0.12, "out"],
      [0.36, "shake"],
      [t.open0 + 0.02, "cap"],
      [t.drop[0]! - 0.1, "rattle"],
      [t.drop[0]! + t.fall, "pour"],
      [t.drop[1]! + t.fall, "pour"],
      [t.swallow + 0.03, "swallow"],
      [t.close1 - 0.02, "cap"],
      [t.stow0 + 0.16, "away"],
    ],
    gun: { down: 0, up: t.out - 0.08 },
    marks: {
      up: t.in,
      open: t.open0,
      opened: t.open1,
      tip: t.tip0,
      tipped: t.tip1,
      upright: t.back1,
      lift: t.lift0,
      mouth: t.mouth,
      swallow: t.swallow,
      lower: t.lower0,
      close: t.close0,
      closed: t.close1,
      stow: t.stow0,
      away: t.out,
    },
  };
  const buffer = encodeClip(header, data!);
  view.setClip(decodeClip(buffer));
  const webbed = view.web();
  let s = "";
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return {
    reports,
    described,
    webVertices: webbed,
    tolerance: TOLERANCE,
    ms: Math.round(performance.now() - started),
    bytes: bytes.length,
    clip: btoa(s),
  };
};
/** What the hands cost: the pose's time a frame (CPU), and what the eye's picture draws with them. */
w.perf = () => {
  for (const rig of Object.values(view.rigs)) rig.hideEnds = true;
  body.visible = false;
  const N = 6000;
  for (let i = 0; i < 300; i++) view.update(16.7, (i % 300) / 60, "police");
  const t0 = performance.now();
  for (let i = 0; i < N; i++) view.update(16.7, (i % 300) / 60, i % 2 ? "police" : "jacket");
  const poseMs = (performance.now() - t0) / N;
  const out: Record<string, unknown> = { poseMsPerFrame: +poseMs.toFixed(4) };
  for (const dress of ["police", "jacket"] as const) {
    view.show(2.45, dress);
    renderer.info.reset();
    renderer.render(scene, eye);
    out[dress] = {
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
    };
  }
  view.root.visible = false;
  renderer.info.reset();
  renderer.render(scene, eye);
  out.without = {
    drawCalls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
  };
  out.memory = {
    geometries: renderer.info.memory.geometries,
    textures: renderer.info.memory.textures,
  };
  let bones = 0;
  view.root.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh)
      bones += (o as THREE.SkinnedMesh).skeleton.bones.length;
  });
  out.skinnedBones = bones;
  return out;
};
w.view = view;
w.eye = eye;
w.draw = () => renderer.render(scene, eye);
w.load = (b64: string) => {
  const raw = atob(b64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  view.setClip(decodeClip(bytes.buffer));
  view.web();
  return true;
};

const v = new THREE.Vector3(),
  q = new THREE.Quaternion();
const UPY = new THREE.Vector3(0, 1, 0);
/** A point that follows the action (view space), for the close-ups. */
function focus(name: string, out: THREE.Vector3) {
  const at = (o: number) => out.set(frame[o]!, frame[o + 1]!, frame[o + 2]!);
  const hand = (side: "R" | "L", x: number, y: number, z: number) => {
    q.set(
      frame[OFF[side] + 3]!,
      frame[OFF[side] + 4]!,
      frame[OFF[side] + 5]!,
      frame[OFF[side] + 6]!,
    );
    return at(OFF[side]).add(v.set(x, y, z).applyQuaternion(q));
  };
  const inBottle = (x: number, y: number, z: number) => {
    q.set(
      frame[OFF.bottle + 3]!,
      frame[OFF.bottle + 4]!,
      frame[OFF.bottle + 5]!,
      frame[OFF.bottle + 6]!,
    );
    return at(OFF.bottle).add(v.set(x, y, z).applyQuaternion(q));
  };
  switch (name) {
    case "bottle":
      return inBottle(0, 0.045, 0);
    case "lid":
      return inBottle(0, 0.09, 0.005);
    case "handR":
      return hand("R", 0.07, 0.02, 0);
    case "thumbR":
      return hand("R", 0.06, 0.05, 0.03);
    case "handL":
      return hand("L", 0.08, 0.02, 0);
    case "thumbL":
      return hand("L", 0.07, 0.03, -0.035);
    case "palmL":
      return hand("L", 0.075, 0.025, 0);
    case "wristR":
      return hand("R", -0.01, 0, 0);
    case "wristL":
      return hand("L", -0.01, 0, 0);
    case "elbowL":
      return at(OFF.L).addScaledVector(
        v.set(frame[OFF.L + 7]!, frame[OFF.L + 8]!, frame[OFF.L + 9]!),
        FOREARM * 0.8,
      );
    case "elbowR":
      return at(OFF.R).addScaledVector(
        v.set(frame[OFF.R + 7]!, frame[OFF.R + 8]!, frame[OFF.R + 9]!),
        FOREARM * 0.8,
      );
    case "both":
      return hand("L", 0.06, 0, 0)
        .add(inBottle(0, 0.05, 0))
        .multiplyScalar(0.5);
    default:
      return out.set(0, -0.2, -0.36);
  }
}
type Cam = {
  eye?: boolean;
  fov?: number;
  aspect?: number;
  focus?: string;
  from?: [number, number, number];
  fovI?: number;
};
/** Draw the clip at `t` seconds on `dress` from camera `cam`. */
w.shot = (t: number, dress: PainkillerDress, cam: Cam) => {
  const clip = view.clip!;
  sampleClip(clip, t, frame);
  const pov = !!cam.eye;
  for (const rig of Object.values(view.rigs)) rig.hideEnds = pov;
  const aspect = cam.aspect ?? W / H;
  eye.fov = cam.fov ?? 60;
  eye.aspect = aspect;
  eye.updateProjectionMatrix();
  view.show(t, dress);
  body.visible = !pov;
  if (!pov) {
    for (const side of ["R", "L"] as const) {
      const o = OFF[side];
      const wrist = new THREE.Vector3(frame[o]!, frame[o + 1]!, frame[o + 2]!);
      const elbow = wrist
        .clone()
        .addScaledVector(v.set(frame[o + 7]!, frame[o + 8]!, frame[o + 9]!), FOREARM);
      const lead = wrist.clone().sub(SHOULDER[side]);
      const shoulder = SHOULDER[side]
        .clone()
        .addScaledVector(lead.clone().normalize(), Math.min(0.05, lead.length() * 0.1));
      // (Drawn to the solved length; the solver's own is UPPER_ARM.)
      const m = upper[side];
      m.position.copy(shoulder).add(elbow).multiplyScalar(0.5);
      m.scale.set(1, shoulder.distanceTo(elbow), 1);
      m.quaternion.setFromUnitVectors(UPY, elbow.clone().sub(shoulder).normalize());
      joints[side][0]!.position.copy(shoulder);
      joints[side][1]!.position.copy(elbow);
      joints[side][1]!.scale.setScalar(0.9);
      void UPPER_ARM;
    }
    const target = focus(cam.focus ?? "centre", new THREE.Vector3());
    inspect.fov = cam.fovI ?? 40;
    inspect.aspect = aspect;
    inspect.updateProjectionMatrix();
    inspect.position.copy(target).add(v.set(...(cam.from ?? [0, 0, 0.8])));
    inspect.up.set(0, 1, 0);
    if (Math.abs(cam.from?.[0] ?? 0) < 1e-6 && Math.abs(cam.from?.[2] ?? 1) < 1e-6)
      inspect.up.set(0, 0, -1);
    inspect.lookAt(target);
  }
  renderer.setSize(Math.round(H * aspect), H);
  renderer.render(scene, pov ? eye : inspect);
  return true;
};
