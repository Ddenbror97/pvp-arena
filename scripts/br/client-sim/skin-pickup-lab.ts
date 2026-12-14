/**
 * First pickup of a skinned gun (owner, 2026-12-14: "when picking up first weapon with skin in
 * battle royale the game freezes for a millisecond"): the battle royale's own first-person guns
 * (br-viewmodel.ts) and skin pipeline (skin-pipeline.ts), prepared as br-arena.ts prepares them
 * behind the loading screen, then a skinned gun put in the hand. Every frame is timed to the end
 * of its GPU work (gl.finish), so a frame that uploads pictures or finishes a shader shows.
 * Driven by skin-pickup-lab.mjs.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { createBrViewmodel } from "../../../src/lib/fps/br/br-viewmodel";
import { startSkinPipeline } from "../../../src/lib/fps/skin-pipeline";
import { warmPrograms } from "../../../src/lib/fps/program-warmup";
import { weaponSkinCode, type WeaponSkinId } from "../../../src/lib/fps/weapon-skins";
import type { Gun } from "../../../src/lib/fps/br/inventory";

type Frame = {
  at: number;
  ms: number;
  programs: number;
  label: string;
  /** Pictures uploaded in the frame, their megapixels, programs linked (the driver's meter). */
  tex: number;
  px: number;
  link: number;
  buf: number;
};
type GlMeter = { tex: number; px: number; texMs: number; link: number; buf: number };
declare global {
  interface Window {
    lab: {
      ready: Promise<void>;
      frames: Frame[];
      pick(
        item: string,
        skin: WeaponSkinId | null,
        optic?: string | null,
        muzzle?: string | null,
      ): void;
      approach(
        item: string,
        skin: WeaponSkinId | null,
        optic: string | null,
        muzzle: string | null,
        ms: number,
      ): Promise<unknown>;
      programs(): number;
      skinned(): number;
    };
  }
}

const q = new URLSearchParams(location.search);
const base = new URL(".", location.href).href;
const W = 960,
  H = 540;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);
const gl = renderer.getContext();
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87a8d8);
scene.add(new THREE.HemisphereLight(0xffffff, 0x404040, 1));
const camera = new THREE.PerspectiveCamera(70, W / H, 0.1, 100);
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const vm = createBrViewmodel(renderer, loader, base);
const skins = startSkinPipeline({
  renderer,
  camera,
  scene,
  views: () => ({ scene: vm.viewScene, camera: vm.viewCamera }),
});
const frames: Frame[] = [];
let gun: Gun | null = null;
let label = "idle";
let last = performance.now();
const loop = () => {
  const meter = (globalThis as { __gl?: GlMeter }).__gl;
  if (meter) meter.tex = meter.px = meter.link = meter.buf = 0;
  const t0 = performance.now();
  const dt = t0 - last;
  last = t0;
  skins.step();
  vm.setGun(gun);
  vm.update(dt, t0, {
    gun,
    aiming: false,
    reload: 0,
    empty: false,
    moving: false,
    sprinting: false,
    airborne: false,
    lookX: 0,
    lookY: 0,
    silenced: gun?.muzzle === "silencer",
    flash: false,
    knife: !gun,
    walking: false,
    backward: false,
    strafe: 0,
  });
  renderer.render(scene, camera);
  vm.render(camera, false);
  gl.finish();
  frames.push({
    at: t0,
    ms: performance.now() - t0,
    programs: renderer.info.programs?.length ?? 0,
    label,
    tex: meter?.tex ?? 0,
    px: meter?.px ?? 0,
    link: meter?.link ?? 0,
    buf: meter?.buf ?? 0,
  });
  requestAnimationFrame(loop);
};
requestAnimationFrame(loop);

const ready = (async () => {
  await vm.ready;
  // As br-arena.ts before Ready: the knife hands and casings shown for the compile, the view
  // scene compiled, the optics fitted one by one and compiled, then every program's tables read.
  vm.prepareCompile(true);
  await renderer.compileAsync(vm.viewScene, vm.viewCamera);
  vm.prepareCompile(false);
  await vm.prepareAttachments();
  warmPrograms(renderer);
  await skins.settled(4000);
  // The flight: the hands' pictures sent one a frame (viewmodel.warmTextures).
  while (!vm.warmTextures([], 1)) await new Promise((r) => setTimeout(r, 16));
})();

/**
 * Walking up to `item` lying on the ground (`ms`): what br-arena.ts does each frame for a gun
 * within reach (gunsToReady), where this build has it: its pictures sent one a frame and its
 * skin (yours for its kind) readied. Nothing in a build without viewmodel.prepareSkin.
 */
async function approach(
  item: string,
  skin: WeaponSkinId | null,
  optic: string | null,
  muzzle: string | null,
  ms: number,
) {
  const v = vm as { prepareSkin?: (g: unknown, own: WeaponSkinId | null) => Promise<boolean> };
  if (!v.prepareSkin || q.has("noprep")) return new Promise((r) => setTimeout(r, ms));
  label = `near ${item}`;
  let prepared: boolean | null = null;
  void v.prepareSkin({ item, optic, muzzle }, skin).then((ok) => (prepared = ok));
  const t0 = performance.now();
  const until = t0 + ms;
  let sent = false,
    frames = 0;
  while (performance.now() < until) {
    sent = vm.warmTextures([item, ...(optic ? [optic] : []), ...(muzzle ? [muzzle] : [])], 1);
    frames++;
    await new Promise((r) => requestAnimationFrame(r));
  }
  return { prepared, sent, frames, programs: renderer.info.programs?.length };
}

let sentAt = new Map<THREE.Texture, string>();
let seen = new Set<string>(),
  programsSeen = new Set<string>();
window.lab = {
  ready,
  frames,
  approach,
  pick(item, skin, optic = null, muzzle = null) {
    label = `${item}${skin ? ` ${skin}` : ""}`;
    gun = {
      item: item as Gun["item"],
      mag: 30,
      optic: optic as Gun["optic"],
      muzzle: muzzle as Gun["muzzle"],
      ...(skin ? { skin: weaponSkinCode(skin) } : {}),
    } as Gun;
  },
  programs: () => renderer.info.programs?.length ?? 0,
  mark() {
    seen = new Set();
    vm.viewScene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) {
        seen.add(mat.uuid);
        for (const v of Object.values(mat))
          if ((v as THREE.Texture)?.isTexture) seen.add((v as THREE.Texture).uuid);
      }
    });
    programsSeen = new Set(
      (renderer.info.programs ?? []).map((p) => p.cacheKey.slice(0, 60) + p.id),
    );
    sentAt = new Map();
    vm.viewScene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m])
        for (const [k, v] of Object.entries(mat)) {
          const t = v as THREE.Texture;
          if (!t?.isTexture) continue;
          const p = renderer.properties.get(t) as { __version?: number };
          sentAt.set(t, `${o.name}|${mat.name}|${k}|v${t.version}/${p.__version}`);
        }
    });
  },
  whoBound(bound: unknown[]) {
    const names = new Map<unknown, string>();
    for (const root of [vm.viewScene, scene])
      root.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (!m) return;
        for (const mat of Array.isArray(m) ? m : [m])
          for (const [k, v] of Object.entries(mat)) {
            const t = v as THREE.Texture;
            if (!t?.isTexture) continue;
            const w = (renderer.properties.get(t) as { __webglTexture?: unknown }).__webglTexture;
            if (w)
              names.set(
                w,
                `${o.name}|${mat.name}|${mat.type}|${k}|vis:${o.visible}|parent:${o.parent?.name}`,
              );
          }
        const u =
          (
            renderer.properties.get(Array.isArray(m) ? m[0] : m) as {
              uniforms?: Record<string, { value: unknown }>;
            }
          ).uniforms ?? {};
        for (const [k, v] of Object.entries(u)) {
          const t = v?.value as THREE.Texture;
          if (!t?.isTexture) continue;
          const w = (renderer.properties.get(t) as { __webglTexture?: unknown }).__webglTexture;
          if (w)
            names.set(
              w,
              `${o.name}|uniform ${k}|${(Array.isArray(m) ? m[0] : m).name}|parent:${o.parent?.name}`,
            );
        }
      });
    return bound.map((b) => names.get(b) ?? "?");
  },
  resent() {
    const out: string[] = [];
    for (const [t, was] of sentAt) {
      const p = renderer.properties.get(t) as { __version?: number };
      const now = `v${t.version}/${p.__version}`;
      if (!was.endsWith(now)) {
        const img = t.image as { width?: number; height?: number } | null;
        out.push(`${was} -> ${now} ${img?.width}x${img?.height}`);
      }
    }
    return out;
  },
  newSince() {
    const out: string[] = [];
    vm.viewScene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) {
        if (!seen.has(mat.uuid)) out.push(`mat ${o.name}|${mat.name}|${mat.type}|vis:${o.visible}`);
        for (const [k, v] of Object.entries(mat)) {
          const t = v as THREE.Texture;
          if (t?.isTexture && !seen.has(t.uuid)) {
            const img = t.image as { width?: number; height?: number } | null;
            out.push(`tex ${o.name}|${mat.name}|${k}|${img?.width}x${img?.height}`);
          }
        }
      }
    });
    for (const p of renderer.info.programs ?? [])
      if (!programsSeen.has(p.cacheKey.slice(0, 60) + p.id))
        out.push(`program ${p.name} ${p.cacheKey.slice(0, 200)}`);
    return [...new Set(out)];
  },
  unsent() {
    // Pictures in the view scene not on the GPU yet: which mesh, material, slot, size.
    const out: string[] = [];
    vm.viewScene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m])
        for (const [k, v] of Object.entries(mat)) {
          const t = v as THREE.Texture;
          if (!t?.isTexture || !t.image) continue;
          const p = renderer.properties.get(t) as { __version?: number };
          if (p.__version === t.version) continue;
          const img = t.image as { width: number; height: number };
          out.push(`${o.name}|${mat.name}|${k}|${img.width}x${img.height}|vis:${o.visible}`);
        }
      const pr = (
        renderer.properties.get(Array.isArray(m) ? m[0] : m) as {
          currentProgram?: { name?: string };
        }
      ).currentProgram;
      if (!pr && (o as THREE.Mesh).isMesh)
        out.push(`noprog ${o.name}|${(Array.isArray(m) ? m[0] : m).name}|${o.type}`);
    });
    return out;
  },
  texInfo() {
    // Per object under the view camera: its pictures (unique sources), megapixels, how many
    // already on the GPU, and how many sources it shares with the other objects.
    const owner = new Map<string, string[]>();
    const rows: Record<string, { n: number; mp: number; sent: number; srcs: string[] }> = {};
    vm.viewCamera.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      let top: THREE.Object3D = o;
      while (top.parent && top.parent !== vm.viewCamera && top.parent.parent !== vm.viewCamera)
        top = top.parent;
      const key = `${top.parent === vm.viewCamera ? "" : "group/"}${top.name || top.type}#${top.id}`;
      const row = (rows[key] ??= { n: 0, mp: 0, sent: 0, srcs: [] });
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material])
        for (const v of Object.values(m as object)) {
          const t = v as THREE.Texture;
          if (!t?.isTexture || !t.image) continue;
          const src = t.source.uuid;
          if (row.srcs.includes(src)) continue;
          row.srcs.push(src);
          row.n++;
          const img = t.image as { width: number; height: number };
          row.mp += (img.width * img.height) / 1e6;
          const p = renderer.properties.get(t) as { __version?: number };
          if (p.__version === t.version) row.sent++;
          owner.set(src, [...(owner.get(src) ?? []), key]);
        }
    });
    return Object.fromEntries(
      Object.entries(rows).map(([k, r]) => [
        k,
        {
          n: r.n,
          mp: Math.round(r.mp * 10) / 10,
          sent: r.sent,
          shared: r.srcs.filter((s) => owner.get(s)!.length > 1).length,
        },
      ]),
    );
  },
  skinned() {
    let n = 0;
    vm.viewScene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (
        (o as THREE.Mesh).isMesh &&
        o.visible &&
        !Array.isArray(m) &&
        m?.name?.startsWith("WeaponSkin:")
      )
        n++;
    });
    return n;
  },
};
