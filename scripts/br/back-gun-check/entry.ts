import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { createCharacter, type CarryGun } from "@/lib/fps/authored-character";
import { createWeaponKit } from "@/lib/fps/weapon";
import { riderPose } from "@/lib/fps/br/vehicle-renderer";
import { fitCharacterGear, loadGearModels } from "@/lib/fps/br/character-gear";
import {
  bareSnipers,
  fitCarriedGuns,
  loadAttachmentParts,
  type AttachmentParts,
  type GunAttachments,
} from "@/lib/fps/br/attachment-fit";

/**
 * Back-gun check (owner, 2026-12-05: "weapons dont sit tightly on this backpack lvl 1"): a
 * character in a skin, a worn pack and two guns on the back, standing or sat on the bike, from
 * behind and the sides. Driven by capture.mjs.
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
const opts = { worldRifle: true, bothRifles: true, bareHead: true, quietHidden: true };
const chars = {
  A: createCharacter("A", plain, kit, opts),
  B: createCharacter("B", plain, kit, opts),
};
let bike: THREE.Object3D | null = null;
let parts: AttachmentParts | null = null;
const w = window as unknown as Record<string, unknown>;
w.ready = Promise.all([
  chars.A.ready,
  chars.B.ready,
  loadGearModels(loader, location.origin + "/fps/br/models/gear.glb"),
  loader.loadAsync(location.origin + "/fps/br/models/vehicles.glb").then((g) => {
    bike = g.scene.getObjectByName("bike") ?? null;
  }),
  loadAttachmentParts(loader, location.origin + "/fps/br/models/attachments.glb").then((p) => {
    parts = p;
  }),
]).then(() => true);
type Show = {
  rig?: "A" | "B";
  skin?: string;
  pack?: number;
  back?: [CarryGun | null, CarryGun | null];
  seated?: boolean;
  view: "rear" | "left" | "right" | "rear-left" | "top" | "close-top";
  /** Attachments on the guns (fitCarriedGuns), as the game fits them; none: bare guns. */
  fits?: [CarryGun, GunAttachments][];
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let clock = 10_000;
w.show = async (o: Show) => {
  const char = chars[o.rig ?? "A"];
  for (const c of Object.values(chars)) c.root.removeFromParent();
  scene.add(char.root);
  char.setSkin(o.skin ?? "default");
  for (let i = 0; i < 300 && char.skin !== (o.skin ?? "default"); i++) {
    char.update(16, (clock += 16), 0, true, false, { primary: "none", weapon: "rifle" });
    await sleep(50);
  }
  const pack = o.pack ?? 1;
  const back = o.back ?? ["ak47", "awp"];
  if (bike) {
    if (o.seated) scene.add(bike);
    else bike.removeFromParent();
  }
  const seat = o.seated ? riderPose("bike", 0) : null;
  char.root.position.fromArray(seat ? seat.at : [0, 0, 0]);
  char.root.quaternion.identity();
  for (let i = 0; i < 40; i++) {
    char.update(16, (clock += 16), 0, true, false, {
      ...(seat ? { seated: seat.pose } : {}),
      primary: "none",
      weapon: "rifle",
      back,
      pack,
      vest: 0,
    });
    fitCharacterGear(char, pack << 4);
    // As in the battle royale: a sniper's own scope off, the attachments found fitted on.
    bareSnipers(char);
    if (o.fits) fitCarriedGuns(char, parts, o.fits);
    if (i % 10 === 0) await sleep(30);
  }
  const cam = new THREE.PerspectiveCamera(30, W / H, 0.05, 100);
  const y = seat ? 1.25 : 1.35;
  const views: Record<Show["view"], [number, number, number]> = {
    rear: [0, y + 0.3, 2.6],
    "rear-left": [-1.7, y + 0.4, 1.9],
    left: [-2.6, y, 0],
    right: [2.6, y, 0],
    top: [0.01, y + 2.6, 0.4],
    // Behind, above and close: as the driving camera looks down at you.
    "close-top": [-0.5, y + 1.3, 1.2],
  };
  const c = char.root.position;
  cam.position.fromArray(views[o.view]).add(new THREE.Vector3(c.x, 0, c.z));
  cam.lookAt(c.x, y, c.z);
  renderer.render(scene, cam);
};
w.probe = (o: Show) => {
  const char = chars[o.rig ?? "A"];
  const out: Record<string, unknown> = { backSurface: char.root.userData["backSurface"] };
  char.root.updateWorldMatrix(true, true);
  char.root.traverse((x) => {
    if (x.name === "worn-gear" && x.visible) {
      const b = new THREE.Box3().setFromObject(x);
      out["pack"] = [b.min, b.max].map((v) =>
        char.root
          .worldToLocal(v.clone())
          .toArray()
          .map((n) => +n.toFixed(3)),
      );
    }
  });
  const guns: number[][][] = [];
  for (const c of char.root.children)
    if (c.name !== "worn-gear" && c.type !== "Bone" && !(c as THREE.SkinnedMesh).isSkinnedMesh) {
      const b = new THREE.Box3().setFromObject(c);
      if (!b.isEmpty())
        guns.push(
          [b.min, b.max].map((v) =>
            char.root
              .worldToLocal(v.clone())
              .toArray()
              .map((n) => +n.toFixed(3)),
          ),
        );
    }
  out["children"] = guns;
  return out;
};
