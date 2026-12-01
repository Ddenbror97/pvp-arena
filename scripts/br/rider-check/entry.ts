import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { createCharacter } from "@/lib/fps/authored-character";
import { createWeaponKit } from "@/lib/fps/weapon";
import { riderPose, RIDERS } from "@/lib/fps/br/vehicle-renderer";
import { spec, type VehicleKind } from "@/lib/fps/br/vehicles";

/**
 * Rider check (owner, 2026-12-01: "hands not grippen motorbike"): the game's character sat on a
 * drivable vehicle (public/fps/br/models/vehicles.glb) in the pose vehicle-renderer.ts gives it,
 * from the side, the front, above and close on the hands. Driven by capture.mjs.
 */
const W = 960,
  H = 540;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa3b8c9);
scene.add(new THREE.HemisphereLight(0xe4eaff, 0x40382c, 2));
const sun = new THREE.DirectionalLight(0xfff0d8, 1.8);
sun.position.set(-2, 4, 3);
scene.add(sun);
scene.add(
  new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x6f6a5e, roughness: 1 }),
  ),
);
const kit = createWeaponKit();
const plain = new THREE.MeshStandardMaterial({ color: 0x3a3833, roughness: 0.8 });
const char = createCharacter("A", plain, kit, { worldRifle: true, bareHead: true });
scene.add(char.root);
const vehicles = new Map<string, THREE.Object3D>();
const w = window as unknown as Record<string, unknown>;
w.ready = Promise.all([
  char.ready,
  loader.loadAsync(location.origin + "/fps/br/models/vehicles.glb").then((g) => {
    for (const k of ["sedan", "suv", "pickup", "bike"]) {
      const o = g.scene.getObjectByName(k);
      if (o) vehicles.set(k, o);
    }
  }),
]).then(() => true);
type Show = {
  kind?: VehicleKind;
  view:
    "left" | "right" | "front" | "top" | "hands" | "hands-left" | "grip" | "hands-side" | "chase";
  steer?: number;
  /**
   * As before 2026-12-01: the wrists at the grips, turned with the steering about the head tube
   * (at 3 m/s) though the drawn bars do not turn.
   */
  old?: boolean;
};
w.show = (o: Show) => {
  const kind = o.kind ?? "bike";
  for (const [k, v] of vehicles) {
    if (k === kind) scene.add(v);
    else v.removeFromParent();
    v.position.set(0, 0, 0);
  }
  const { at, pose } = riderPose(kind, o.steer ?? 0);
  if (o.old && "grips" in RIDERS[kind]) {
    delete pose.grip;
    const lock = (spec(kind).steer / (1 + 3 / 9)) * (o.steer ?? 0);
    const turn = (h: [number, number, number], sign: number): [number, number, number] => {
      const half = Math.abs(h[0]);
      return [sign * half * Math.cos(lock), h[1], h[2] + sign * half * Math.sin(lock)];
    };
    pose.handR = turn(pose.handR, 1);
    pose.handL = turn(pose.handL, -1);
  }
  char.root.position.fromArray(at);
  char.root.quaternion.identity();
  for (let i = 0; i < 30; i++)
    char.update(16, 10_000 + i * 16, 0, true, false, {
      seated: pose,
      primary: "none",
      weapon: "rifle",
    });
  const cam = new THREE.PerspectiveCamera(
    o.view.startsWith("hands") || o.view === "grip" ? 30 : 35,
    W / H,
    0.05,
    100,
  );
  const views: Record<Show["view"], [[number, number, number], [number, number, number]]> = {
    left: [
      [-3.2, 1.3, -0.1],
      [0, 1.05, -0.1],
    ],
    right: [
      [3.2, 1.3, -0.1],
      [0, 1.05, -0.1],
    ],
    front: [
      [0.9, 1.6, -3.2],
      [0, 1.1, -0.1],
    ],
    top: [
      [0.01, 4, 0],
      [0, 1, -0.1],
    ],
    hands: [
      [0.55, 1.55, -1.25],
      [0, 1.15, -0.32],
    ],
    "hands-left": [
      [-0.9, 1.35, -0.6],
      [-0.3, 1.18, -0.32],
    ],
    grip: [
      [-0.75, 1.55, -0.95],
      [-0.38, 1.2, -0.31],
    ],
    "hands-side": [
      [-1.4, 1.3, -0.25],
      [-0.38, 1.2, -0.31],
    ],
    chase: [
      [0, 2.4, 4.2],
      [0, 1.2, -0.5],
    ],
  };
  const [p, t] = views[o.view];
  cam.position.fromArray(p);
  cam.lookAt(new THREE.Vector3().fromArray(t));
  renderer.render(scene, cam);
  return renderer.domElement.toDataURL("image/png");
};
w.probe = (o: Show) => {
  (w.show as (o: Show) => string)(o);
  const out: Record<string, number[]> = {};
  char.root.updateWorldMatrix(true, true);
  char.root.traverse((b) => {
    if (/^(mixamorig:?)?(Left|Right)(Arm|ForeArm|Hand|HandMiddle1|Shoulder)$/.test(b.name))
      out[b.name] = b
        .getWorldPosition(new THREE.Vector3())
        .toArray()
        .map((v) => +v.toFixed(3));
  });
  const { at, pose } = riderPose(o.kind ?? "bike", o.steer ?? 0);
  out["targetL"] = pose.handL.map((v, i) => +(v + at[i]!).toFixed(3));
  out["targetR"] = pose.handR.map((v, i) => +(v + at[i]!).toFixed(3));
  return out;
};
