import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import {
  applyBackpackSkin,
  preloadBackpackSkin,
  setBackpackSkinClock,
  setBackpackSkinDebugView,
  type PackSkinTier,
} from "@/lib/fps/br/backpack-skin-material";
import { parseBackpackSkinId } from "@/lib/fps/backpack-skins";

/**
 * Backpack check: the three worn backpacks as gear.glb has them, side by side, from the QA
 * views and lights. Driven by capture.mjs (window.show / window.bench).
 */
const params = new URLSearchParams(location.search);
const W = Number(params.get("w") ?? 960),
  H = Number(params.get("h") ?? 540);
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  preserveDrawingBuffer: true,
  alpha: true,
});
renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, W / H, 0.01, 200);
const hemi = new THREE.HemisphereLight(0xe4eaff, 0x40382c, 1.6);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.2);
sun.position.set(-2, 4, 3);
scene.add(hemi, sun);

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const gltf = await loader.loadAsync("/fps/br/models/gear.glb");
const packs = new Map<number, THREE.Object3D>();
for (const c of gltf.scene.children) {
  const m = /^backpack-(\d)$/.exec(c.name);
  if (m) packs.set(Number(m[1]), c);
}

type Show = {
  levels?: number[];
  view?: "front" | "rear" | "side" | "three-quarter" | "top";
  light?: "day" | "indoor" | "shadow" | "dark";
  /** Height of the pictures' packs (each scaled to its real height relative to level 3). */
  zoom?: number;
  /** backpack-skins.ts id ("default": as modelled). */
  skin?: string;
  tier?: PackSkinTier;
  /** The skin's clock (s): a fixed moment, for frames of a video. */
  t?: number;
  debug?: string;
  /** A transparent background (the Store's art). */
  alpha?: boolean;
  /** Turn the packs (radians) on top of the view. */
  yaw?: number;
};
const group = new THREE.Group();
scene.add(group);
const HEIGHTS: Record<number, number> = { 1: 0.38, 2: 0.44, 3: 0.48 };

declare global {
  interface Window {
    ready: boolean;
    show: (o: Show) => Promise<void>;
    bench: (o: unknown) => Promise<unknown>;
  }
}
window.show = async ({
  levels = [1, 2, 3],
  view = "three-quarter",
  light = "day",
  zoom = 1,
  skin = "default",
  tier = "high",
  t = 12,
  debug = "",
  alpha = false,
  yaw: turn = 0,
}) => {
  setBackpackSkinDebugView(debug);
  group.clear();
  const id = parseBackpackSkinId(skin);
  await preloadBackpackSkin(id, tier);
  setBackpackSkinClock(() => t);
  const gap = 0.45;
  levels.forEach((lv, i) => {
    const src = packs.get(lv);
    if (!src) return;
    const fit = src.userData["fit"] as { min: number[]; max: number[] };
    const o = src.clone(true);
    const s = HEIGHTS[lv]! / (fit.max[1]! - fit.min[1]!);
    o.scale.setScalar(s);
    o.position.set(
      (i - (levels.length - 1) / 2) * gap - ((fit.min[0]! + fit.max[0]!) / 2) * s,
      -fit.min[1]! * s,
      -((fit.min[2]! + fit.max[2]!) / 2) * s,
    );
    applyBackpackSkin(o, lv as 1 | 2 | 3, id, tier);
    group.add(o);
  });
  const yaw = {
    front: 0,
    rear: Math.PI,
    side: Math.PI / 2,
    "three-quarter": Math.PI / 4,
    top: 0.3,
  }[view];
  const dist = (0.35 + 0.42 * levels.length) / zoom;
  const elev = view === "top" ? 1.1 : 0.12;
  camera.position.set(Math.sin(yaw) * dist, 0.24 + elev * dist * 0.4, Math.cos(yaw) * dist);
  camera.lookAt(0, 0.24, 0);
  const L = {
    day: { bg: 0x9fb4c6, hemi: 1.6, sun: 2.2 },
    indoor: { bg: 0x3a3430, hemi: 0.7, sun: 0.6 },
    shadow: { bg: 0x6d7882, hemi: 0.9, sun: 0 },
    dark: { bg: 0x0b0d12, hemi: 0.12, sun: 0.05 },
  }[light];
  scene.background = alpha ? null : new THREE.Color(L.bg);
  group.rotation.y = turn;
  hemi.intensity = L.hemi;
  sun.intensity = L.sun;
  renderer.render(scene, camera);
};
/**
 * n packs (levels in turn) in one skin ("mixed": the three in turn), drawn for `seconds` at the
 * QA camera: the mean and the 99th percentile frame time (SwiftShader: relative numbers only),
 * draw calls, triangles and programs.
 */
window.bench = async (o: unknown) => {
  const { n, skin, seconds, tier, dist } = o as {
    n: number;
    skin: string;
    seconds: number;
    tier: PackSkinTier;
    /** Camera distance (m): 0 frames the packs filling the picture; 6–10 is gameplay. */
    dist?: number;
  };
  group.clear();
  setBackpackSkinClock(null);
  setBackpackSkinDebugView("");
  const ids = skin === "mixed" ? ["molten_core", "cosmic_infinity", "rgb_hyperdrive"] : [skin];
  for (const id of ids) await preloadBackpackSkin(parseBackpackSkinId(id), tier);
  const side = Math.ceil(Math.sqrt(n));
  for (let i = 0; i < n; i++) {
    const lv = ((i % 3) + 1) as 1 | 2 | 3;
    const src = packs.get(lv)!;
    const fit = src.userData["fit"] as { min: number[]; max: number[] };
    const o2 = src.clone(true);
    o2.scale.setScalar(HEIGHTS[lv]! / (fit.max[1]! - fit.min[1]!));
    o2.position.set(((i % side) - (side - 1) / 2) * 0.45, Math.floor(i / side) * 0.55, 0);
    applyBackpackSkin(o2, lv, parseBackpackSkinId(ids[i % ids.length]), tier);
    group.add(o2);
  }
  const rows = Math.ceil(n / side);
  camera.position.set(0, (rows - 1) * 0.275 + 0.2, dist || 0.9 + side * 0.42);
  camera.lookAt(0, (rows - 1) * 0.275 + 0.2, 0);
  scene.background = new THREE.Color(0x9fb4c6);
  renderer.render(scene, camera);
  const times: number[] = [];
  const end = performance.now() + seconds * 1000;
  renderer.info.autoReset = false;
  while (performance.now() < end) {
    renderer.info.reset();
    const t0 = performance.now();
    renderer.render(scene, camera);
    // Wait for the frame (readPixels flushes the software rasterizer).
    renderer
      .getContext()
      .readPixels(
        0,
        0,
        1,
        1,
        renderer.getContext().RGBA,
        renderer.getContext().UNSIGNED_BYTE,
        new Uint8Array(4),
      );
    times.push(performance.now() - t0);
    await new Promise((r) => setTimeout(r, 0));
  }
  times.sort((a, b) => a - b);
  return {
    n,
    skin,
    tier,
    frames: times.length,
    dist: dist ?? 0,
    meanMs: +(times.reduce((a, b) => a + b, 0) / times.length).toFixed(2),
    p99Ms: +times[Math.floor(times.length * 0.99)]!.toFixed(2),
    calls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    programs: renderer.info.programs?.length ?? 0,
    textures: renderer.info.memory.textures,
  };
};
window.ready = true;
