/**
 * Project Island explorer (Phase 1): the real terrain renderer over the real heightfield, with
 * the same renderer settings as the game (ACES, sRGB, RENDER_CAP and the adaptive RenderBudget).
 * Used headless by capture.mjs (fixed viewpoints, screenshots, draw statistics) and as a static
 * page for real-GPU checks: WASD + mouse to fly, F toggles walking on the ground.
 */
import { orderOpaqueByProgram } from "../../../src/lib/fps/br/draw-order";
import { provokeByFirstVertex } from "../../../src/lib/fps/br/provoking-vertex";
import { GRASS_RANGE } from "@/lib/fps/br/grass";
import * as THREE from "three";
import { stepBody, type BrBody } from "../../../src/lib/fps/br/movement";
import type { StaticWorld } from "../../../src/lib/fps/br/static-world";
import { loadIslandScene, type IslandScene } from "../../../src/lib/fps/br/island-scene";
import { TREE_SNAP } from "../../../src/lib/fps/br/vegetation-renderer";
import { createDoorRenderer } from "../../../src/lib/fps/br/door-renderer";
import { createPaneRenderer } from "../../../src/lib/fps/br/pane-renderer";
import { paneOwners } from "../../../src/lib/fps/br/panes";
import { createTorchFlames } from "../../../src/lib/fps/br/torch-flames";
import { doorOwners, initialDoors } from "../../../src/lib/fps/br/doors";
import { TICK_MS } from "../../../src/lib/fps/simulation";
import { WORLD_HALF, type WorldMeta } from "../../../src/lib/fps/br/world";
import { CELL_SIZE, CELLS, cellTrees, TREE_STRIDE } from "../../../src/lib/fps/br/vegetation";
import { createSharpen } from "../../../src/lib/fps/br/sharpen";
import { RenderBudget, RENDER_CAP } from "../../../src/lib/fps/presentation";
import { DevOverlay, GpuTimer } from "../../../src/lib/fps/br/dev-overlay";
import { watchContextLoss } from "../../../src/lib/fps/br/context-loss";
import { createAtmosphere } from "../../../src/lib/fps/br/atmosphere";
import { setTextureQuality } from "../../../src/lib/fps/br/texture-quality";
import {
  createSceneTarget,
  STEADY,
  STEADY_LAB,
  type SteadyArgs,
  type SteadyVariant,
  wantReversedDepth,
} from "../../../src/lib/fps/br/scene-target";
import { detectBrTier, tierPixelRatio, type BrTier } from "../../../src/lib/fps/br/quality-tier";
import { createMoverMask, PLAYER_BOX, type MoverMask } from "../../../src/lib/fps/br/mover-mask";
import { viewParams } from "../../../src/lib/fps/br/br-settings";

declare global {
  interface Window {
    explorer: {
      scene: THREE.Scene;
      camera: THREE.PerspectiveCamera;
      ready: Promise<void>;
      view: (
        pos: number[],
        look: number[],
        opts?: { up?: number[]; fov?: number; near?: number },
      ) => Promise<Record<string, number>>;
      meta: () => WorldMeta;
      /** Placements (model, position, POI) for aiming capture views at real buildings. */
      layout: () => Array<{ model: string; x: number; y: number; z: number; poi: string }>;
      trees: (x: number, z: number, r: number) => number[][];
      groundAt: (x: number, z: number) => number;
      setGroundRange: (m: number) => Promise<void>;
      /** The budget's lite ground shading (br-arena applyGroundRange), for comparing views. */
      setGroundLite: (on: boolean) => Promise<void>;
      /** Compiled shader programs (name and cache key), for the ≤ 40 programs budget. */
      programs: () => Array<{ name: string; key: string }>;
      /** Force a WebGL context loss and restore; resolves with the stats of a redraw after it. */
      loseContext: () => Promise<{ recovered: boolean; stats: Record<string, number> }>;
      /** Render scale override (fairness check: what is drawn must not depend on it). */
      setPixelRatio: (ratio: number) => void;
      /** Buildings and props cut to the view (view-guard.ts), or all round the camera (off). */
      setViewCut: (on: boolean) => void;
      /** The island's collision world and panes (for probes: a grenade's arc drawn over it). */
      island: () => IslandScene["island"];
      /**
       * One frame as the match draws it (br-arena.ts's order: the panes, then the LOD pass a
       * slice at a time, then the textures ahead), for frame-by-frame checks of what changes
       * while the camera moves (scripts/br/explorer/lod-walk.mjs). `watch`: layout placements
       * whose LOD to report (0 near, 1 middle, 2 far or hidden).
       */
      frame: (
        pos: number[],
        look: number[],
        dtMs: number,
        watch?: number[],
      ) => Promise<Record<string, number> & { levels: number[] }>;
      /**
       * `frame`, and what its updates changed on screen (scripts/br/explorer/lod-pop.mjs): the
       * view drawn first as the last frame left everything (its LODs, panes, doors), from
       * this frame's eye, then drawn as the match draws the frame. The difference is what the
       * frame's own changes put on screen, apart from the camera's motion: a LOD that pops is
       * a patch of changed pixels; a crossfade spreads it over frames. `pop`: pixels whose
       * luma moved more than 6 and more than 20 (of 255), its sum, and the box round the
       * second (x0, y0, x1, y1; none: -1). `keep`: also the two pictures, as PNG data URLs.
       */
      popFrame: (
        pos: number[],
        look: number[],
        dtMs: number,
        watch?: number[],
        keep?: boolean,
      ) => Promise<
        Record<string, number> & {
          levels: number[];
          pop: { faint: number; clear: number; sum: number; box: number[] };
          before?: string;
          after?: string;
        }
      >;
      /**
       * How far the last frame's surfaces are from the camera's plane (m), a half float a pixel,
       * top row first, as base64 (scripts/br/explorer/edge-walk.mjs: with it a frame can be put
       * back onto another, point by point, and what then differs is not the camera's motion).
       */
      distances: () => string;
      /**
       * A stand-in for a player (a box 0.6 × 1.8 × 0.4 m, its feet at x, y, z; `tone`: its
       * grey, 0–1), for what the steadying pass does to something that moves on its own
       * (scripts/br/explorer/edge-walk.mjs "each"). `mask`: marked as the match marks its
       * players (mover-mask.ts). `null`: gone.
       */
      figure: (
        at: { x: number; y: number; z: number; tone?: number; mask?: boolean } | null,
      ) => void;
      /** The last frame's LOD fades checked pixel by pixel (see fadeViews below). */
      fadeViews: (keep?: boolean) => Promise<{
        differing: number;
        incoming: number;
        outgoing: number;
        neither: number;
        picture?: string;
      }>;
    };
  }
}

const base = new URL(".", location.href).href;

// Depth as in the arena: reversed-Z where supported, ?depth=log for logarithmic (scene-target.ts).
const reversedDepth = wantReversedDepth(
  new URLSearchParams(location.search).get("depth") !== "log",
);
// Hardware tier (quality-tier.ts): standard here unless ?tier=low (or ?tier=auto to detect).
const tierParam = new URLSearchParams(location.search).get("tier");
const tier: BrTier =
  tierParam === "low" || tierParam === "balanced"
    ? tierParam
    : tierParam === "auto"
      ? detectBrTier().tier
      : "standard";
const renderer = new THREE.WebGLRenderer({
  antialias: !reversedDepth && tier !== "low",
  powerPreference: "high-performance",
  reversedDepthBuffer: reversedDepth,
  logarithmicDepthBuffer: !reversedDepth,
  // The foliage's mark for the sharpening (sharpen.ts markFoliage).
  stencil: true,
});
setTextureQuality(renderer, tier);
// Opaque draws by program, as the game orders them (draw-order.ts); ?order=material: three's
// own order, to compare pictures and draw statistics against.
if (new URLSearchParams(location.search).get("order") !== "material")
  orderOpaqueByProgram(renderer);
// Flat varyings from a triangle's first vertex, as the game asks (provoking-vertex.ts);
// ?provoke=last: WebGL's own rule, to measure the two against each other.
if (new URLSearchParams(location.search).get("provoke") !== "last") provokeByFirstVertex(renderer);
// The low tier's anti-aliasing as the game picks it (br-arena.ts lowTierAa): FXAA in the
// present pass, or ?aa=msaa2 / msaa4 / off for comparisons.
const aaParam = new URLSearchParams(location.search).get("aa");
const lowAa =
  aaParam === "msaa2" || aaParam === "msaa4" || aaParam === "off" ? aaParam : ("fxaa" as const);
// (Other tiers: 4× MSAA, or ?aa=msaa2 / fxaa / off for comparisons.)
const otherAa =
  aaParam === "msaa2" || aaParam === "fxaa" || aaParam === "off" ? aaParam : ("msaa4" as const);
const sceneTarget = renderer.capabilities.reversedDepthBuffer
  ? tier === "low"
    ? createSceneTarget(renderer, lowAa === "msaa2" ? 2 : lowAa === "msaa4" ? 4 : 0, {
        fxaa: lowAa === "fxaa",
      })
    : createSceneTarget(renderer, otherAa === "msaa2" ? 2 : otherAa === "msaa4" ? 4 : 0, {
        fxaa: otherAa === "fxaa",
      })
  : null;
// As the game (br-arena): sharpened unless ?sharpen=off, on the low tier, or with a scene target.
const sharpen =
  !sceneTarget && tier !== "low" && new URLSearchParams(location.search).get("sharpen") !== "off"
    ? createSharpen(renderer)
    : null;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.body.appendChild(renderer.domElement);
const budget = new RenderBudget();
const gpu = new GpuTimer(renderer.getContext() as WebGL2RenderingContext);
// Dev overlay: on in the interactive page (?fly=1), F3 toggles it.
const overlay = new DevOverlay(
  document.body,
  new URLSearchParams(location.search).get("fly") === "1",
);
let pixelRatioOverride: number | null = null;
const scene = new THREE.Scene();
(window as unknown as { brScene: THREE.Scene }).brScene = scene;
// ?fov=75: the match's field of view (br-arena.ts BASE_FOV); 70 here unless asked.
const baseFov = Number(new URLSearchParams(location.search).get("fov")) || 70;
// ?snap=1: the trees as a scope draws them, each form whole up to one distance (the game sets
// it while scoped: vegetation-renderer.ts TREE_SNAP).
if (new URLSearchParams(location.search).get("snap") === "1") TREE_SNAP.value = 1;
const camera = new THREE.PerspectiveCamera(baseFov, 1, 0.5, 14000);
const hemisphere = new THREE.HemisphereLight(0xc9dcf0, 0x5a5040, 1.15);
scene.add(hemisphere);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.4);
sun.position.set(-0.55, 0.62, 0.45).multiplyScalar(1000);
scene.add(sun);
// The game's sky (br-arena.ts): gradient, distant ranges, fog in the horizon haze.
const atmosphere = createAtmosphere();
scene.add(atmosphere.root);
scene.background = atmosphere.haze;
scene.fog = new THREE.Fog(atmosphere.haze, 1800, 9500);

const stats = document.createElement("pre");
stats.style.cssText =
  "position:fixed;left:8px;top:8px;margin:0;padding:6px 8px;background:#0009;color:#e6efe8;font:12px/1.4 ui-monospace,monospace;pointer-events:none";
document.body.appendChild(stats);

let islandScene: IslandScene;
let solid: StaticWorld;
let placed: Array<{ model: string; x: number; y: number; z: number; poi: string }> = [];
let meta: WorldMeta;
let groundAt = (_x: number, _z: number) => 0;
let doorsFx: ReturnType<typeof createDoorRenderer> | null = null;
let panesFx: ReturnType<typeof createPaneRenderer> | null = null;
let torchFx: ReturnType<typeof createTorchFlames> | null = null;
const ready = (async () => {
  const t0 = performance.now();
  // The same island the match draws and the server collides against (island-scene.ts).
  // (?fade=0: the buildings change LOD at once, as before 2026-12-03: lod-fade.ts. ?lead=0:
  // their textures warmed from where the camera is only, as before: WARM_LEAD. ?pin=0: the
  // fades' pattern fixed to the screen, not pinned to the buildings: lod-fade.ts pinFade.)
  const lead = new URLSearchParams(location.search).get("lead");
  islandScene = await loadIslandScene(base, undefined, undefined, {
    fades: new URLSearchParams(location.search).get("fade") !== "0",
    pinned: new URLSearchParams(location.search).get("pin") !== "0",
    // As the game (br-arena.ts): the trim's thin bars a pixel wide on the tiers without MSAA
    // (thin-bars.ts); ?bars=0: as they were, to compare.
    thinBars: tier !== "standard" && new URLSearchParams(location.search).get("bars") !== "0",
    ...(lead === null ? {} : { warmLead: Number(lead) }),
  });
  // Buildings and props all round the camera, as before the view cut (view-guard.ts): ?cut=off,
  // to compare pictures and draw statistics against.
  if (new URLSearchParams(location.search).get("cut") === "off") islandScene.setViewCut(false);
  // Captures show the ground textures (?flat=1: the zone colours only).
  await islandScene.groundReady;
  if (new URLSearchParams(location.search).has("flat")) islandScene.setGroundRange(0);
  if (tier === "low") islandScene.setGroundLite(true);
  // Ground grass as the match draws it for this tier (?grass=0 turns it off for comparisons).
  islandScene.setGrassRange(
    new URLSearchParams(location.search).get("grass") === "0" ? 0 : GRASS_RANGE[tier],
  );
  // EXPERIMENTAL: as the arena, the early-depth draw order with ?depth=reversed (?order=0: off).
  if (sceneTarget && new URLSearchParams(location.search).get("order") !== "0") {
    islandScene.setEarlyDepthOrder(true);
    atmosphere.root.renderOrder = 1000;
  }
  // ?view=1300: the match's view distance (br-settings.ts; the low and balanced tiers start
  // at 1300): its fog, and how far the buildings keep their detailed models (a house's near
  // LOD to 70 m there, not 100).
  const viewParam = Number(new URLSearchParams(location.search).get("view"));
  if (viewParam) {
    const v = viewParams(viewParam);
    islandScene.setViewDistance(v.trees, v.detail);
    (scene.fog as THREE.Fog).near = v.fog[0];
    (scene.fog as THREE.Fog).far = v.fog[1];
    camera.far = v.far;
    camera.updateProjectionMatrix();
  }
  scene.add(islandScene.root);
  meta = islandScene.meta;
  const hf = islandScene.hf;
  groundAt = (x, z) => hf.heightAt(x, z);
  placed = islandScene.island.layout;
  solid = islandScene.island.solid;
  // The breakable panorama glass, whole, as a match starts it (?panes=0: without, to compare).
  if (new URLSearchParams(location.search).get("panes") !== "0")
    // (?panefollow=0: matched every fourth frame, as before 2026-11-30, to compare.)
    panesFx = createPaneRenderer(
      scene,
      islandScene.island.panes,
      (i) => islandScene.nearDrawn(i),
      { owner: paneOwners(islandScene.island.layout), drawn: (i) => islandScene.closeDrawn(i) },
      new URLSearchParams(location.search).get("panefollow") === "0"
        ? null
        : () => islandScene.lodChanges(),
      // (?fade=0: the LODs change at once, as before 2026-12-03.)
      new URLSearchParams(location.search).get("fade") === "0"
        ? null
        : {
            clock: islandScene.fadeClock,
            code: (i, close) => islandScene.paneFade(i, close),
            pin: (i, out, at) => islandScene.fadePin(i, out, at),
          },
    );
  // Doors as a match starts them (seed 1).
  const doorSet = islandScene.island.doors;
  // A door's lining goes with its building's near LOD (door-renderer.ts). ?doorlods=0, or
  // `window.brDoorLinings.all = true` without a reload: every lining within reach, as before
  // 2026-12-06, to compare.
  const doorLinings = { all: new URLSearchParams(location.search).get("doorlods") === "0" };
  (window as unknown as { brDoorLinings: unknown }).brDoorLinings = doorLinings;
  doorsFx = createDoorRenderer(scene, doorSet, islandScene.doorLook, {
    owner: doorOwners(islandScene.island.layout, doorSet),
    near: (i) => doorLinings.all || islandScene.nearDrawn(i),
    // (A flip of the switch moves the count too: the linings are matched again.)
    changes: () => islandScene.lodChanges() + (doorLinings.all ? 0.5 : 0),
  });
  const start = initialDoors(1, doorSet.doors.length);
  doorsFx.apply(
    { open: [...start.keys()].filter((i) => start[i]) },
    new Uint8Array(doorSet.doors.length),
  );
  // The torches' fire, as in the game (its light where the tier has room for it).
  torchFx = createTorchFlames(scene, islandScene.island.layout, { light: tier !== "low" });
  // As in 1v1/5v5: every shader compiled before Ready, so nothing compiles mid-match.
  islandScene.update(camera, true);
  await renderer.compileAsync(scene, camera);
  // (The LOD fades' shaders, which the game compiles behind its loading screen: lod-fade.ts.)
  const t1 = performance.now();
  await islandScene.compileFades(renderer, camera, scene);
  const timing = window as unknown as { loadMs: number; fadeCompileMs: number };
  timing.fadeCompileMs = performance.now() - t1;
  timing.loadMs = performance.now() - t0;
})();

function resize() {
  const w = innerWidth,
    h = innerHeight;
  renderer.setPixelRatio(
    pixelRatioOverride ?? tierPixelRatio(tier, w, h, devicePixelRatio, budget.scale),
  );
  renderer.setSize(w, h);
  sceneTarget?.resize();
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

/** Render and present the scene as it stands (nothing updated). */
function present(steady = true) {
  renderer.render(scene, camera);
  const calls = renderer.info.render.calls,
    triangles = renderer.info.render.triangles;
  sharpen?.apply();
  sceneTarget?.present(
    // (?sharpen=off, or ?sharpen=0.2 for another strength.)
    tier !== "low" && sharpenParam !== "off"
      ? Number.isFinite(Number(sharpenParam)) && sharpenParam
        ? Number(sharpenParam)
        : 0.4
      : 0,
    // ?steady=1: the air's steadying pass (scene-target.ts STEADY), as the game runs it aloft;
    // ?steady=foot: as it runs on foot (STEADY.foot).
    steady && steadyMode.on
      ? steadyMode.foot
        ? {
            camera,
            strength: STEADY.strength,
            ...STEADY.foot,
            lite: steadyMode.lite,
            ...steadyMode.extra,
          }
        : { camera, strength: STEADY.strength, lite: steadyMode.lite, ...steadyMode.extra }
      : null,
  );
  return { calls, triangles };
}

/** The presented picture's pixels (RGBA, bottom row first). */
function readPicture(out?: Uint8Array) {
  const gl = renderer.getContext();
  const w = gl.drawingBufferWidth,
    h = gl.drawingBufferHeight;
  const buf = out && out.length === w * h * 4 ? out : new Uint8Array(w * h * 4);
  // (The scene target stands bound for the next frame's scene pass: put back after.)
  const bound = renderer.getRenderTarget();
  renderer.setRenderTarget(null);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  renderer.setRenderTarget(bound);
  return { buf, w, h };
}

/** A picture as a PNG data URL (top row first). */
function pictureUrl(buf: Uint8Array, w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++)
    img.data.set(buf.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/png");
}

function draw(match = 0) {
  // (As the match: the panes before the LOD pass, and the textures ahead uploaded.)
  if (match) panesFx?.update(match);
  const { selectMs } = islandScene.update(camera);
  panesFx?.follow();
  doorsFx?.follow();
  if (match) islandScene.warm(renderer);
  else panesFx?.update(16);
  torchFx?.update(performance.now(), camera);
  gpu.begin();
  // (Textures first uploaded by this frame's draw, not ahead of it by the warm-up: a stall.)
  const uploaded = renderer.info.memory.textures;
  const { calls, triangles } = present();
  const late = renderer.info.memory.textures - uploaded;
  gpu.end();
  return {
    late,
    ...(islandScene.stats() as Record<string, number>),
    calls,
    triangles,
    depth: sceneTarget ? "reversed" : "log",
    selectMs: +selectMs.toFixed(3),
    programs: renderer.info.programs?.length ?? 0,
    textures: renderer.info.memory.textures,
  };
}

// Interactive flying (static page use).
const keys = new Set<string>();
let yaw = 0,
  pitch = -0.2,
  walking = false,
  last = performance.now();
addEventListener("keydown", (e) => {
  keys.add(e.code);
  if (e.code === "KeyF") walking = !walking;
  if (e.code === "F3") {
    e.preventDefault();
    overlay.toggle();
  }
});
addEventListener("keyup", (e) => keys.delete(e.code));
renderer.domElement.addEventListener("click", () => renderer.domElement.requestPointerLock?.());
addEventListener("mousemove", (e) => {
  if (document.pointerLockElement !== renderer.domElement) return;
  yaw -= e.movementX * 0.002;
  pitch = Math.max(-1.5, Math.min(1.5, pitch - e.movementY * 0.002));
});
let interactive = new URLSearchParams(location.search).get("fly") === "1";
const steadyParam = new URLSearchParams(location.search).get("steady");
const sharpenParam = new URLSearchParams(location.search).get("sharpen");
// ?lite=1: the cheaper pass (STEADY_LITE); ?sv=depth1,cross,…: any SteadyVariant, for measuring.
// (`window.brSteadyMode` changes all three without a reload.)
const steadyMode = {
  on: steadyParam === "1" || steadyParam === "foot",
  foot: steadyParam === "foot",
  lite: new URLSearchParams(location.search).get("lite") === "1",
  // Any of the pass's settings, over the game's (measuring: `brSteadyMode.extra = { … }`).
  extra: {} as Partial<SteadyArgs>,
};
(window as unknown as { brSteadyMode: unknown }).brSteadyMode = steadyMode;
const steadyVariant = new URLSearchParams(location.search).get("sv");
if (steadyVariant !== null)
  STEADY_LAB.variant = Object.fromEntries(
    steadyVariant
      .split(",")
      .filter(Boolean)
      .map((k) => [k, true]),
  ) as SteadyVariant;
(window as unknown as { brSteadyLab: unknown }).brSteadyLab = STEADY_LAB;
// ?buddy=1: a chequered box that rides with the camera, as the aircraft and your canopy do in
// the game: what the steadying pass must leave alone (it has no motion vectors).
if (new URLSearchParams(location.search).get("buddy") === "1") {
  const px = new Uint8Array(8 * 8 * 4);
  for (let i = 0; i < 64; i++)
    px.set(((i >> 3) + i) & 1 ? [235, 235, 225, 255] : [40, 60, 90, 255], i * 4);
  const chequer = new THREE.DataTexture(px, 8, 8);
  chequer.colorSpace = THREE.SRGBColorSpace;
  chequer.needsUpdate = true;
  const buddy = new THREE.Mesh(
    new THREE.BoxGeometry(7, 2.2, 5),
    new THREE.MeshStandardMaterial({ map: chequer, roughness: 0.8 }),
  );
  buddy.position.set(0, -3.5, -14);
  buddy.rotation.y = 0.5;
  camera.add(buddy);
  scene.add(camera);
}
let body: BrBody | null = null;
let accumulator = 0;
function loop(now: number) {
  requestAnimationFrame(loop);
  if (!interactive || !islandScene) return;
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  // Lost GPU context: keep simulating, skip rendering until it is restored.
  if (context.lost) return;
  if (budget.update(dt * 1000)) resize();
  const f = Number(keys.has("KeyW")) - Number(keys.has("KeyS")),
    r = Number(keys.has("KeyD")) - Number(keys.has("KeyA"));
  if (walking) {
    // The shared BR movement at the fixed 30 Hz step, exactly as the server will run it.
    if (!body) {
      const y = solid.supportAt(camera.position.x, camera.position.z, 0.35, camera.position.y);
      body = {
        x: camera.position.x,
        y,
        z: camera.position.z,
        velocityY: 0,
        crouched: false,
        grounded: false,
      };
    }
    accumulator += dt * 1000;
    while (accumulator >= TICK_MS) {
      accumulator -= TICK_MS;
      stepBody(
        solid,
        body,
        {
          forward: f,
          strafe: r,
          yaw,
          jump: keys.has("Space"),
          crouch: keys.has("KeyC"),
          sprint: keys.has("ShiftLeft"),
        },
        TICK_MS,
      );
    }
    camera.position.set(body.x, body.y + (body.crouched ? 0.95 : 1.6), body.z);
  } else {
    body = null;
    const speed = (keys.has("ShiftLeft") ? 400 : 80) * dt;
    camera.position.x += (-Math.sin(yaw) * f + Math.cos(yaw) * r) * speed;
    camera.position.z += (-Math.cos(yaw) * f - Math.sin(yaw) * r) * speed;
    camera.position.y += (Number(keys.has("Space")) - Number(keys.has("KeyC"))) * speed;
    camera.position.y = Math.max(
      groundAt(camera.position.x, camera.position.z) + 1.62,
      camera.position.y,
    );
  }
  const ground = groundAt(camera.position.x, camera.position.z);
  camera.rotation.set(pitch, yaw, 0, "YXZ");
  const s = draw();
  overlay.frame({
    frameMs: dt * 1000,
    simMs: s.selectMs,
    gpuMs: gpu.last,
    calls: s.calls,
    triangles: s.triangles,
    instances: s.props + s.trees,
    entities: body ? 1 : 0,
    pixelRatio: renderer.getPixelRatio(),
    note: context.recoveries ? `context restored ${context.recoveries}x` : undefined,
  });
  stats.textContent = `${(1000 * dt).toFixed(1)} ms  ${s.calls} calls  ${(s.triangles / 1e6).toFixed(2)} M tris  ${s.patches} patches  pixel ratio ${renderer.getPixelRatio().toFixed(2)}\n${walking ? "walking" : "flying"} (F)  x ${camera.position.x.toFixed(0)} z ${camera.position.z.toFixed(0)}  ground ${ground.toFixed(1)} m`;
}
const context = watchContextLoss(renderer, { scene, camera, onRestored: () => gpu.reset() });
requestAnimationFrame(loop);
void ready.then(() => {
  if (interactive) {
    camera.position.set(0, 600, 4500);
    camera.rotation.set(pitch, yaw, 0, "YXZ");
  }
});

window.explorer = {
  // For probes: the live scene and camera (find a mesh, change a material, project a point).
  scene,
  camera,
  ready,
  meta: () => meta,
  layout: () => placed,
  island: () => islandScene.island,
  /** Trees within r m of (x, z): [x, y, z, species index] (vegetation.ts SPECIES), nearest first. */
  trees(x: number, z: number, r: number) {
    const v = islandScene.island.vegetation;
    const out: number[][] = [];
    const cell = (c: number) => Math.floor((c + WORLD_HALF) / CELL_SIZE);
    for (let cj = cell(z - r); cj <= cell(z + r); cj++)
      for (let ci = cell(x - r); ci <= cell(x + r); ci++) {
        if (ci < 0 || cj < 0 || ci >= CELLS || cj >= CELLS) continue;
        const t = cellTrees(v, ci, cj);
        for (let k = 0; k < t.length; k += TREE_STRIDE)
          if (Math.hypot(t[k]! - x, t[k + 2]! - z) < r)
            out.push([t[k]!, t[k + 1]!, t[k + 2]!, t[k + 5]!]);
      }
    return out.sort((a, b) => Math.hypot(a[0]! - x, a[2]! - z) - Math.hypot(b[0]! - x, b[2]! - z));
  },
  setPixelRatio(ratio) {
    pixelRatioOverride = ratio;
    resize();
  },
  setViewCut(on) {
    islandScene.setViewCut(on);
  },
  async loseContext() {
    await ready;
    const ext = renderer.getContext().getExtension("WEBGL_lose_context");
    if (!ext) return { recovered: false, stats: {} };
    const canvas = renderer.domElement;
    // Each step times out (a browser that never restores must not hang the caller).
    const event = (name: string) =>
      new Promise<boolean>((r) => {
        const t = setTimeout(() => r(false), 5000);
        canvas.addEventListener(name, () => (clearTimeout(t), r(true)), { once: true });
      });
    const lost = event("webglcontextlost");
    ext.loseContext();
    if (!(await lost)) return { recovered: false, stats: { step: 1 } };
    // Restoring is allowed only once the lost event has finished dispatching (its default
    // prevented): wait a task, as a browser-initiated restore would.
    await new Promise((r) => setTimeout(r, 100));
    const restored = event("webglcontextrestored");
    ext.restoreContext();
    if (!(await restored)) return { recovered: false, stats: { step: 2 } };
    // watchContextLoss recompiles before resuming.
    for (let i = 0; i < 100 && context.lost; i++) await new Promise((r) => setTimeout(r, 50));
    if (context.lost) return { recovered: false, stats: { step: 3 } };
    return { recovered: context.recoveries > 0, stats: draw() };
  },
  programs: () =>
    (renderer.info.programs ?? []).map((p) => ({
      name: p.name,
      key: (p as unknown as { cacheKey: string }).cacheKey,
    })),
  groundAt: (x, z) => groundAt(x, z),
  /** The ground textures' near range (m), as the match sets it from the view distance. */
  async setGroundRange(m: number) {
    await ready;
    islandScene.setGroundRange(m);
  },
  async setGroundLite(on: boolean) {
    await ready;
    islandScene.setGroundLite(on);
  },
  async view(pos, look, opts = {}) {
    await ready;
    interactive = false;
    // Optional: a straight-down view needs another "up" (north at the top), and a field of view.
    camera.up.set(...((opts.up ?? [0, 1, 0]) as [number, number, number]));
    if (camera.fov !== (opts.fov ?? baseFov) || camera.near !== (opts.near ?? 0.5)) {
      camera.fov = opts.fov ?? baseFov;
      // The game's camera near plane can be passed in (depth-precision checks).
      camera.near = opts.near ?? 0.5;
      camera.updateProjectionMatrix();
    }
    camera.position.set(pos[0]!, pos[1]!, pos[2]!);
    camera.lookAt(look[0]!, look[1]!, look[2]!);
    camera.updateMatrixWorld();
    // Every LOD is preloaded behind the loading screen (island-scene.ts): select and draw.
    // The mine's rock is streamed in the game: all of it here.
    await islandScene.prepareMine();
    islandScene.update(camera, true);
    // As the arena does (br-arena.ts applyMineView): the sky and the daylight underground.
    const mv = islandScene.mineView();
    atmosphere.root.visible = mv.outdoor;
    // ?gaps=1: the dark underground background magenta, so a crack in the rock shows (the mine's
    // gap audit counts those pixels; a view with a far way out in it shows the sky's colour
    // there, as in the game).
    scene.background =
      mv.outdoor || mv.sky
        ? atmosphere.haze
        : new URLSearchParams(location.search).get("gaps")
          ? new THREE.Color(1, 0, 1)
          : new THREE.Color(0.012, 0.013, 0.016);
    hemisphere.intensity = 1.15 * (0.32 + 0.68 * mv.daylight);
    sun.intensity = 2.4 * mv.daylight;
    // (The panes follow their buildings' LODs every few frames: enough of them for this view.)
    for (let i = 0; i < 4; i++) panesFx?.update(4);
    doorsFx?.update(16, performance.now() + 1e6, camera.position);
    return draw();
  },
  async frame(pos, look, dtMs, watch = []) {
    await ready;
    interactive = false;
    camera.position.set(pos[0]!, pos[1]!, pos[2]!);
    camera.lookAt(look[0]!, look[1]!, look[2]!);
    camera.updateMatrixWorld();
    doorsFx?.update(dtMs, performance.now() + 1e6, camera.position);
    const stats = draw(dtMs);
    return {
      ...stats,
      levels: watch.map((i) => (islandScene.nearDrawn(i) ? 0 : islandScene.closeDrawn(i) ? 1 : 2)),
    };
  },
  async popFrame(pos, look, dtMs, watch = [], keep = false) {
    await ready;
    interactive = false;
    camera.position.set(pos[0]!, pos[1]!, pos[2]!);
    camera.lookAt(look[0]!, look[1]!, look[2]!);
    camera.updateMatrixWorld();
    // As the last frame left everything, from this frame's eye (no steadying: its history
    // is the match's frames only).
    present(false);
    const before = readPicture(popBefore);
    popBefore = before.buf;
    doorsFx?.update(dtMs, performance.now() + 1e6, camera.position);
    const stats = draw(dtMs);
    const after = readPicture(popAfter);
    popAfter = after.buf;
    const { w, h } = after;
    let faint = 0,
      clear = 0,
      sum = 0,
      x0 = w,
      y0 = h,
      x1 = -1,
      y1 = -1;
    const a = before.buf,
      b = after.buf;
    for (let i = 0, n = w * h; i < n; i++) {
      const k = i * 4;
      const d = Math.abs(
        0.2126 * (b[k]! - a[k]!) +
          0.7152 * (b[k + 1]! - a[k + 1]!) +
          0.0722 * (b[k + 2]! - a[k + 2]!),
      );
      if (d <= 6) continue;
      faint++;
      sum += d;
      if (d <= 20) continue;
      clear++;
      const x = i % w,
        y = h - 1 - Math.floor(i / w);
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    return {
      ...stats,
      levels: watch.map((i) => (islandScene.nearDrawn(i) ? 0 : islandScene.closeDrawn(i) ? 1 : 2)),
      pop: { faint, clear, sum: Math.round(sum), box: clear ? [x0, y0, x1, y1] : [-1, -1, -1, -1] },
      ...(keep ? { before: pictureUrl(a, w, h), after: pictureUrl(b, w, h) } : {}),
    };
  },
  /**
   * What each pixel of the last view shows, by model and material (the world's flicker audit,
   * 2026-12-07): the view drawn again, `scale` times the size each way, with every opaque
   * material replaced by one flat colour per object and material name. See-through ones (glass)
   * are drawn over what is behind them, named "(see-through)": a pixel there shows the glass and
   * what is behind it at once, which a measure that holds each point of the view still cannot
   * follow (world-survey.py counts them apart); shader materials draw into depth only (id 0, as
   * the sky). The far buildings and the water are drawn as themselves, only their colour
   * replaced, last: their shaders move or drop what they draw (a proxy folds away while its
   * model is drawn, the water is cut where the banks stand over it), and a flat colour in their
   * place would draw what is not seen. Bars are drawn at their own width here (no thin-bar
   * rule), so a thin thing still has its id at three times the size. The names and the
   * materials are kept from one call to the next (one page walks many places: a material and
   * its program made once). Returns the ids (base64 RGBA, top row first, 24-bit ids) and the
   * names.
   */
  ids(scale = 3) {
    const gl = renderer.getContext();
    const w = gl.drawingBufferWidth * scale,
      h = gl.drawingBufferHeight * scale;
    const target = new THREE.WebGLRenderTarget(w, h, { depthBuffer: true });
    const { names, byName, made } = idPass;
    const swapped: Array<[THREE.Object3D, THREE.Material | THREE.Material[], boolean]> = [];
    const idOf = (o: THREE.Object3D, m: THREE.Material, tag = "") => {
      const key = `${o.name || o.type}|${m.name || m.type}${tag}`;
      let id = byName.get(key);
      if (id === undefined) byName.set(key, (id = names.push(key) - 1));
      return id;
    };
    const colourOf = (id: number) =>
      new THREE.Vector3((id & 255) / 255, ((id >> 8) & 255) / 255, (id >> 16) / 255);
    const kept = (key: string, make: () => THREE.Material) => {
      let m = made.get(key);
      if (!m) made.set(key, (m = make()));
      return m;
    };
    const flatId = (id: number, params: THREE.MeshBasicMaterialParameters) =>
      kept(
        `flat|${id}|${params.map?.uuid ?? ""}|${params.alphaTest}|${params.side}|${params.transparent}|${params.polygonOffset}|${params.polygonOffsetFactor}|${params.polygonOffsetUnits}`,
        () => {
          const f = new THREE.MeshBasicMaterial({ ...params, fog: false, toneMapped: false });
          const colour = colourOf(id);
          f.onBeforeCompile = (shader) => {
            shader.uniforms["uBrId"] = { value: colour };
            shader.fragmentShader = shader.fragmentShader
              .replace("#include <common>", "#include <common>\nuniform vec3 uBrId;")
              .replace("#include <opaque_fragment>", "gl_FragColor = vec4( uBrId, 1.0 );");
          };
          f.customProgramCacheKey = () => `br-id-${f.map ? 1 : 0}-${f.alphaTest}-${f.side}`;
          return f;
        },
      );
    // (Drawn after the opaque ones and over them where nearer; a picture keeps its cut-out.)
    const seeThrough = (o: THREE.Object3D, m: THREE.Material): THREE.Material => {
      if ((m as THREE.ShaderMaterial).isShaderMaterial) return flatHidden(m);
      const src = m as THREE.MeshStandardMaterial;
      return flatId(idOf(o, m, " (see-through)"), {
        map: src.map ?? null,
        alphaTest: src.map ? 0.5 : 0,
        side: src.side,
        transparent: true,
        depthWrite: false,
      });
    };
    const flat = (o: THREE.Object3D, m: THREE.Material): THREE.Material => {
      if ((m as THREE.ShaderMaterial).isShaderMaterial)
        return kept(`depth|${m.uuid}`, () => {
          const depth = m.clone();
          depth.colorWrite = false;
          return depth;
        });
      const id = idOf(o, m);
      if (m.name === "far-buildings" || o.name === "br-water")
        return kept(`own|${m.uuid}|${id}`, () => {
          const own = m.clone();
          const base = m.onBeforeCompile.bind(m);
          const colour = colourOf(id);
          own.onBeforeCompile = (shader, r) => {
            base(shader, r);
            shader.uniforms["uBrId"] = { value: colour };
            shader.fragmentShader = shader.fragmentShader
              .replace("#include <common>", "#include <common>\nuniform vec3 uBrId;")
              .replace(/\}\s*$/, "  gl_FragColor = vec4( uBrId, 1.0 );\n}");
          };
          const key = m.customProgramCacheKey();
          own.customProgramCacheKey = () => `${key}|br-id`;
          return own;
        });
      const src = m as THREE.MeshStandardMaterial;
      return flatId(id, {
        map: src.alphaTest > 0 ? (src.map ?? null) : null,
        alphaTest: src.alphaTest,
        side: src.side,
        polygonOffset: src.polygonOffset,
        polygonOffsetFactor: src.polygonOffsetFactor,
        polygonOffsetUnits: src.polygonOffsetUnits,
      });
    };
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !o.visible) return;
      swapped.push([o, mesh.material, o.visible]);
      const swap = (m: THREE.Material) => (m.transparent ? seeThrough(o, m) : flat(o, m));
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
    });
    function flatHidden(m: THREE.Material) {
      return kept(`none|${m.uuid}`, () => {
        const none = m.clone();
        none.visible = false;
        return none;
      });
    }
    // (The fog stays: a shader of its own may read it, and its colour is replaced after.)
    const background = scene.background;
    scene.background = null;
    const bound = renderer.getRenderTarget();
    const clear = renderer.getClearColor(new THREE.Color()),
      clearAlpha = renderer.getClearAlpha();
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(scene, camera);
    const px = new Uint8Array(w * h * 4);
    renderer.readRenderTargetPixels(target, 0, 0, w, h, px);
    renderer.setRenderTarget(bound);
    renderer.setClearColor(clear, clearAlpha);
    scene.background = background;
    for (const [o, m, v] of swapped) {
      (o as THREE.Mesh).material = m;
      o.visible = v;
    }
    target.dispose();
    // Top row first, flipped in place; then base64 a few rows at a time (no copy of it all as a
    // string: a 3x picture is 33 MB).
    const row = w * 4,
      line = new Uint8Array(row);
    for (let y = 0; y < h >> 1; y++) {
      const a = y * row,
        b = (h - 1 - y) * row;
      line.set(px.subarray(a, a + row));
      px.copyWithin(a, b, b + row);
      px.set(line, b);
    }
    const parts: string[] = [];
    const step = 3 * 0x4000;
    for (let i = 0; i < px.length; i += step)
      parts.push(btoa(String.fromCharCode(...px.subarray(i, Math.min(px.length, i + step)))));
    return { width: w, height: h, names, ids: parts.join("") };
  },
  distances() {
    if (!sceneTarget) return "";
    const gl = renderer.getContext();
    const w = gl.drawingBufferWidth,
      h = gl.drawingBufferHeight;
    distanceTarget ??= new THREE.WebGLRenderTarget(w, h, {
      type: THREE.FloatType,
      depthBuffer: false,
    });
    distanceTarget.setSize(w, h);
    distancePass ??= new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: {
          tDepth: { value: sceneTarget.depthTexture },
          uLens: { value: new THREE.Vector2() },
        },
        vertexShader:
          "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
        // (Reversed depth, as scene-target.ts's steadying pass reads it.)
        fragmentShader:
          "uniform sampler2D tDepth; uniform vec2 uLens; varying vec2 vUv; void main() { float d = texture2D(tDepth, vUv).r; gl_FragColor = vec4(uLens.x * uLens.y / (d * (uLens.y - uLens.x) + uLens.x)); }",
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    (distancePass.material as THREE.ShaderMaterial).uniforms["uLens"]!.value.set(
      camera.near,
      camera.far,
    );
    const bound = renderer.getRenderTarget();
    renderer.setRenderTarget(distanceTarget);
    renderer.render(distancePass, distanceCamera);
    const px = new Float32Array(w * h * 4);
    renderer.readRenderTargetPixels(distanceTarget, 0, 0, w, h, px);
    renderer.setRenderTarget(bound);
    // Half floats, top row first.
    const out = new Uint16Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        out[y * w + x] = THREE.DataUtils.toHalfFloat(
          Math.min(65000, px[((h - 1 - y) * w + x) * 4]!),
        );
    const bytes = new Uint8Array(out.buffer);
    let text = "";
    for (let i = 0; i < bytes.length; i += 0x8000)
      text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(text);
  },
  figure(at) {
    if (!at) {
      if (figure) figure.visible = false;
      movers?.begin();
      movers?.end();
      return;
    }
    if (!figure) {
      figure = new THREE.Mesh(
        new THREE.BoxGeometry(0.6, 1.8, 0.4),
        new THREE.MeshStandardMaterial({ roughness: 0.9 }),
      );
      scene.add(figure);
    }
    figure.visible = true;
    (figure.material as THREE.MeshStandardMaterial).color.setScalar(at.tone ?? 0.2);
    figure.position.set(at.x, at.y + 0.9, at.z);
    figure.updateMatrixWorld();
    movers ??= createMoverMask(scene);
    movers.begin();
    if (at.mask)
      movers.add(at.x, at.y + PLAYER_BOX.h / 2, at.z, PLAYER_BOX.w, PLAYER_BOX.h, PLAYER_BOX.w);
    movers.end();
  },
  /**
   * The last frame drawn again three ways (lod-fade.ts): as it was, with every fade at its end
   * (the incoming LODs whole) and at its start (the outgoing ones whole). Where those two
   * differ, each pixel drawn should be one of them: `incoming`, `outgoing`, or `neither` (a
   * hole in the fade, or both drawn over each other). `keep`: and a picture of it (the frame
   * in grey, incoming magenta, outgoing green, neither red). Best with ?sharpen=off: the
   * sharpening mixes each pixel with its neighbours.
   */
  async fadeViews(keep = false) {
    await ready;
    const clock = islandScene.fadeClock,
      now = clock.value;
    present(false);
    const { buf: drawn, w, h } = readPicture();
    clock.value = now + 1e4;
    present(false);
    const ends = readPicture().buf;
    clock.value = now - 1e4;
    present(false);
    const starts = readPicture().buf;
    clock.value = now;
    const luma = (b: Uint8Array, k: number) =>
      0.2126 * b[k]! + 0.7152 * b[k + 1]! + 0.0722 * b[k + 2]!;
    let differing = 0,
      incoming = 0,
      outgoing = 0,
      neither = 0;
    const show = keep ? new Uint8Array(w * h * 4) : null;
    for (let i = 0, n = w * h; i < n; i++) {
      const k = i * 4;
      const a = luma(drawn, k),
        e = luma(ends, k),
        s = luma(starts, k);
      let colour: [number, number, number] | null = null;
      if (Math.abs(e - s) > 20) {
        differing++;
        if (Math.abs(a - e) <= 6) {
          incoming++;
          colour = [255, 0, 255];
        } else if (Math.abs(a - s) <= 6) {
          outgoing++;
          colour = [0, 200, 0];
        } else {
          neither++;
          colour = [255, 0, 0];
        }
      }
      if (show) {
        const g = a * 0.6;
        show.set(colour ?? [g, g, g], k);
        show[k + 3] = 255;
      }
    }
    return {
      differing,
      incoming,
      outgoing,
      neither,
      ...(show ? { picture: pictureUrl(show, w, h) } : {}),
    };
  },
};
/** `figure`: the stand-in and its mark. */
let figure: THREE.Mesh | undefined, movers: MoverMask | undefined;
/** `ids`: the names and the materials, kept from one call to the next. */
const idPass = {
  names: ["(sky, ground, water, other)"],
  byName: new Map<string, number>(),
  made: new Map<string, THREE.Material>(),
};
/** `distances`: its target and pass (made when first asked for). */
let distanceTarget: THREE.WebGLRenderTarget | undefined, distancePass: THREE.Mesh | undefined;
const distanceCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
/** popFrame's two pictures (kept between frames: 2 MB each at 960 × 540). */
let popBefore: Uint8Array | undefined, popAfter: Uint8Array | undefined;
void RENDER_CAP;
