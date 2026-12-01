import * as THREE from "three";
import { createCharacter } from "@/lib/fps/authored-character";
import { createWeaponKit } from "@/lib/fps/weapon";
import { loadLocomotion } from "@/lib/fps/locomotion";
import { deathPose } from "@/lib/fps/death-presentation";
import { loadDeathClip } from "@/lib/fps/death-clip";
import { loadProneClip } from "@/lib/fps/prone-clip";

/**
 * Ghillie check: both characters (their model files swapped for the fitted suit by the
 * server) driven by the game's own update, seen from a ring of cameras.
 */
const W = 640,
  H = 720;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xb7c6d4);
scene.add(new THREE.HemisphereLight(0xe4eaff, 0x40382c, 2));
const sun = new THREE.DirectionalLight(0xfff0d8, 1.8);
sun.position.set(3, 5, 2);
scene.add(sun);
const grid = new THREE.GridHelper(400, 400, 0x556644, 0x6a7a55);
scene.add(grid);
const kit = createWeaponKit();
const chars = {
  A: createCharacter("A", null, kit, { worldRifle: true }),
  B: createCharacter("B", null, kit, { worldRifle: true }),
};
const GAITS: Record<
  string,
  { speed: number; x: number; z: number; crouch?: boolean; prone?: boolean }
> = {
  idle: { speed: 0, x: 0, z: -1 },
  walk: { speed: 1.4, x: 0, z: -1 },
  run: { speed: 5.6, x: 0, z: -1 },
  sprint: { speed: 7.0, x: 0, z: -1 },
  back: { speed: 1.4, x: 0, z: 1 },
  strafe: { speed: 1.6, x: 1, z: 0 },
  crouch: { speed: 0, x: 0, z: -1, crouch: true },
  crouchwalk: { speed: 1.2, x: 0, z: -1, crouch: true },
  prone: { speed: 0, x: 0, z: -1, prone: true },
  crawl: { speed: 1.1, x: 0, z: -1, prone: true },
};
const cam = new THREE.PerspectiveCamera(30, W / H, 0.05, 500);
const RING: Record<string, [number, number, number]> = {
  front: [0, 1.0, -5],
  back: [0, 1.0, 5],
  left: [-5, 1.0, 0],
  right: [5, 1.0, 0],
  f45: [-3.5, 1.4, -3.5],
  b45: [3.5, 1.4, 3.5],
  top: [0.01, 6, 0.3],
  below: [0.6, -1.6, -3.2],
  ground: [0.4, 0.15, -3.2],
  close: [-1.0, 1.7, -1.4],
};
declare global {
  interface Window {
    ready: Promise<unknown>;
    show: (o: { seat: "A" | "B"; gait: string; t: number; view: string; lod?: number }) => void;
    stats: (seat: "A" | "B") => unknown;
  }
}
window.ready = Promise.all([
  chars.A.ready,
  chars.B.ready,
  loadLocomotion(),
  loadDeathClip(),
  loadProneClip(),
]);
window.show = ({ seat, gait, t, view, lod = 0 }) => {
  for (const c of Object.values(chars)) c.root.removeFromParent();
  const actor = chars[seat];
  actor.root.traverse((o) => {
    const m = /ghillie-lod(\d)/.exec(o.name);
    if (m) o.visible = Number(m[1]) === lod;
  });
  scene.add(actor.root);
  actor.root.position.set(0, 0, 0);
  actor.root.rotation.set(0, 0, 0);
  let look = new THREE.Vector3(0, 0.9, 0);
  if (gait === "death") {
    actor.resetMotion(0, 0, -1);
    for (let i = 0; i < 10; i++) actor.update(16, i * 16, 0, true, false);
    const steps = Math.round(t * 60);
    for (let i = 0; i <= steps; i++) {
      const c = deathPose((i * 1000) / 60, 0, 0, actor.deathClipMs);
      actor.root.position.y = c.height;
      actor.update(1000 / 60, 200 + i * (1000 / 60), 0, false, false, { death: c.progress });
    }
    look = new THREE.Vector3(0, 0.4, -0.6);
  } else {
    const g = GAITS[gait]!;
    actor.resetMotion(g.speed, g.x, g.z);
    const steps = Math.round(t * 60);
    for (let i = 0; i <= steps; i++) {
      actor.root.position.x += (g.x * g.speed) / 60;
      actor.root.position.z += (g.z * g.speed) / 60;
      const pt = g.prone ? Math.min(1, i / 60) : 0;
      actor.update(
        1000 / 60,
        i * (1000 / 60),
        0,
        true,
        !!g.crouch,
        g.prone ? { prone: { t: pt } } : {},
      );
    }
    if (g.prone) look = new THREE.Vector3(0, 0.25, 0);
  }
  const p = actor.root.position;
  const e = RING[view] ?? RING.front!;
  const near = gait === "prone" || gait === "crawl" || gait === "death";
  const k = view === "close" ? 1 : near ? 0.75 : 1;
  cam.position.set(
    p.x + e[0] * k,
    near && view !== "top" && view !== "below" ? e[1] * 0.5 : e[1],
    p.z + e[2] * k,
  );
  const target = new THREE.Vector3(p.x + look.x, view === "close" ? 1.45 : look.y, p.z + look.z);
  cam.lookAt(target);
  grid.position.set(Math.round(p.x), 0, Math.round(p.z));
  grid.visible = view !== "below";
  renderer.render(scene, cam);
};
window.stats = (seat) => {
  let tris = 0,
    meshes = 0;
  const mats = new Set<string>();
  chars[seat].root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.isSkinnedMesh && m.visible) {
      meshes++;
      tris += (m.geometry.index?.count ?? 0) / 3;
      for (const x of [m.material].flat()) mats.add((x as THREE.Material).name);
    }
  });
  return { tris, meshes, mats: [...mats] };
};
