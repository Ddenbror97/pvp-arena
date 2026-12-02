/**
 * Weapon skins (2026-12-01): render a skinned gun in a real browser with the game's material
 * code (weapon-skin-material.ts), from several angles and times, for inspection.
 * Bundled and driven by render_check.mjs; reads its job from the page URL.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import {
  applyWeaponSkin,
  setWeaponSkinDebugView,
  type AttachmentSkinPart,
  type SkinTier,
} from "../../../src/lib/fps/weapon-skin-material";
import { WEAPON_SKINS, type WeaponSkinId } from "../../../src/lib/fps/weapon-skins";

const q = new URLSearchParams(location.search);
const id = q.get("skin") as WeaponSkinId | null;
const file = q.get("file")!;
const tier = (q.get("tier") ?? "high") as SkinTier;
const W = +(q.get("w") ?? 1200),
  H = +(q.get("h") ?? 700);

const transparent = q.get("bg") === "none";
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  preserveDrawingBuffer: true,
  alpha: transparent,
});
renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = +(q.get("exposure") ?? 1);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
if (!transparent) scene.background = new THREE.Color(0x1d1c26);
const pmrem = new THREE.PMREMGenerator(renderer);
// An outdoor-like sky (blue overhead, bright haze at the horizon, dark ground) unless ?env=room.
function skyScene() {
  const sky = new THREE.Scene();
  const geo = new THREE.SphereGeometry(10, 64, 32);
  const colors: number[] = [];
  const pos = geo.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 10;
    const c =
      y > 0
        ? new THREE.Color(1.6, 1.7, 1.9).lerp(
            new THREE.Color(0.35, 0.55, 1.1),
            Math.min(1, y * 1.6),
          )
        : new THREE.Color(0.18, 0.16, 0.14).lerp(
            new THREE.Color(1.2, 1.2, 1.25),
            Math.max(0, 1 + y * 8),
          );
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  sky.add(
    new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })),
  );
  return sky;
}
scene.environment = pmrem.fromScene(
  q.get("envmap") === "room" ? new RoomEnvironment() : skyScene(),
  0.04,
).texture;
scene.environmentIntensity = +(q.get("env") ?? 0.35);
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(-2, 3, 2);
scene.add(sun);
const camera = new THREE.PerspectiveCamera(30, W / H, 0.01, 20);

// "att-<part>": a battle royale attachment (silencer, scope-4x, ...) at the fitter's scale.
const ATT_NODES: Record<string, string> = {
  silencer: "Silencer_1",
  "scope-4x": "Scope_1",
  "scope-6x": "Scope_3001",
  "scope-15x": "Scope_15x",
};
const part = file.startsWith("att-") ? (file.slice(4) as AttachmentSkinPart) : undefined;
const gltf = await new GLTFLoader()
  .setMeshoptDecoder(MeshoptDecoder)
  .loadAsync(part ? "/fps/br/models/attachments.glb" : `/fps/models/${file}.glb`);
let gun: THREE.Object3D = gltf.scene;
if (part) {
  gun = gltf.scene.getObjectByName(ATT_NODES[part]!)!;
  gun.removeFromParent();
  gun.position.set(0, 0, 0);
  gun.scale.setScalar(2);
}
gun.traverse((o) => {
  const m = o as THREE.Mesh;
  if (!m.isMesh) return;
  const name = (Array.isArray(m.material) ? m.material[0] : m.material)?.name ?? "";
  if (
    /^(arms|arm_sleeve|watch_|police_sleeve|jacket_sleeve)/.test(name) ||
    (m as THREE.SkinnedMesh).isSkinnedMesh
  )
    m.visible = false;
});
scene.add(gun);
if (q.get("debug")) setWeaponSkinDebugView(q.get("debug")!);
let ok = true;
if (id) {
  const skin = WEAPON_SKINS[id];
  ok = await applyWeaponSkin(gun, skin.gun, id, {
    model: file.endsWith("world") ? "world" : "firstPerson",
    tier,
    ...(part ? { part, attachments: true } : {}),
  });
}
// Meshes the skin did not reach (inspection: a gun part left in its standard finish).
gun.traverse((o) => {
  const m = o as THREE.Mesh;
  if (!m.isMesh || !m.visible || !id) return;
  const name = (Array.isArray(m.material) ? m.material[0] : m.material)?.name ?? "";
  if (!name.startsWith("WeaponSkin:")) console.log(`unskinned: ${m.name} (${name})`);
});
const box = new THREE.Box3();
gun.updateMatrixWorld(true);
gun.traverse((o) => {
  const m = o as THREE.Mesh;
  if (!m.isMesh || !m.visible || (m as THREE.SkinnedMesh).isSkinnedMesh) return;
  const name = (Array.isArray(m.material) ? m.material[0] : m.material)?.name ?? "";
  // frame the gun only (skinned parts, or every gun part without a skin)
  if (id ? name.startsWith("WeaponSkin:") : true) box.expandByObject(m, true);
});
const centre = box.getCenter(new THREE.Vector3());
const size = box.getSize(new THREE.Vector3()).length();

(
  window as unknown as {
    shot: (yaw: number, pitch: number, dist: number) => string;
    ready: boolean;
    ok: boolean;
  }
).shot = (yaw, pitch, dist) => {
  const y = THREE.MathUtils.degToRad(yaw),
    p = THREE.MathUtils.degToRad(pitch);
  camera.position
    .set(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p))
    .multiplyScalar(size * dist)
    .add(centre);
  camera.lookAt(centre);
  renderer.render(scene, camera);
  return renderer.domElement.toDataURL("image/png");
};
(window as unknown as { ok: boolean }).ok = ok;
(window as unknown as { ready: boolean }).ready = true;
