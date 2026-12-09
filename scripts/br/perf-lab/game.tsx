/**
 * Perf lab, game bench: the real BR client (br-arena.ts with its React HUD, through
 * scripts/br/client-sim/ui.tsx) against the shared match run in the page, driven through a
 * fixed scenario list while patches.ts records every displayed frame.
 *
 * Set before importing (see lab.md): `__labTier` (low | balanced | standard; else the game
 * detects it), `__labSize` ([w, h] CSS px of the game's area), `__labPlan` (scenario names;
 * default: all). Open the page with `?loot=1&vehicles=1&immortal=1`. Results: `window.__lab`.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import "./patches";
import "../client-sim/ui";
import { BACKPACK_SKIN_IDS } from "@/lib/fps/backpack-skins";
import { CHARACTER_SKIN_IDS, type CharacterSkinId } from "@/lib/fps/character-skins";
import { PARACHUTE_SKINS, type ParachuteSkinId } from "@/lib/fps/parachute-skins";
import { WEAPON_SKINS, type WeaponSkinId } from "@/lib/fps/weapon-skins";
import { ITEMS } from "@/lib/fps/br/items";
import { pickUp } from "@/lib/fps/br/inventory";
import { MINE_PORTALS, MINE_TUNNELS, tunnelLine } from "@/lib/fps/br/mine-layout";
import { CELL_SIZE, CELLS, cellTrees, TREE_STRIDE } from "@/lib/fps/br/vegetation";
import { WORLD_ASSETS, WORLD_HALF } from "@/lib/fps/br/world";
import { aero, attitude, heightAboveGround, type Aircraft } from "@/lib/fps/br/aircraft";
import { nearDoor } from "@/lib/fps/br/aircraft-world";
import { spec, type Vehicle, type VehicleKind } from "@/lib/fps/br/vehicles";

type RecFrame = { t: number; cb: number; calls: number; tris: number };
type Rec = {
  start(): void;
  stop(): Record<string, unknown>;
  total: number;
  last: number;
  frames: RecFrame[];
  gpu: number[];
  gpuAt: number[];
};
type G = typeof globalThis & {
  __labRec: Rec;
  __labT0: number;
  __labPlan?: string[];
  __lab: Record<string, unknown>;
  labGame: unknown;
};
const L = globalThis as G;
const out: Record<string, unknown> = { status: "loading", log: [] as string[] };
L.__lab = out;
const log = (s: string) => {
  (out.log as string[]).push(`${((performance.now() - L.__labT0) / 1000).toFixed(1)}s ${s}`);
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const key = (code: string, down: boolean) =>
  dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", { code, bubbles: true }));
const hold = async (code: string, ms: number) => {
  key(code, true);
  await wait(ms);
  key(code, false);
};
const mouse = (button: number, down: boolean) =>
  dispatchEvent(new MouseEvent(down ? "mousedown" : "mouseup", { button, bubbles: true }));

const sim = () => window.sim;
const arena = () => window.sim.arena;
const hud = () => window.ui.hud();
const phase = () => hud()?.myPhase ?? "?";

const glTotals = () =>
  (
    globalThis as unknown as {
      __labGl: { totals(): { programs: number; uploads: number; uploadMB: number } };
    }
  ).__labGl.totals();
const deadNow = () => {
  try {
    const { state, me } = sim().internals!();
    return state.seats[me]!.dead;
  } catch {
    return false;
  }
};
/**
 * You cannot be hurt: your health reads full whatever is taken from it. (`?immortal=1` tops it
 * up after every step, which a single shot of 100 or more gets past: the first run of the
 * final audit was shot dead at Northstar and measured a bot's view from there on.)
 */
function invulnerable() {
  const { state, me } = sim().internals!();
  const kit = state.seats[me]!.kit as { hp: number };
  if (Object.getOwnPropertyDescriptor(kit, "hp")?.get) return;
  Object.defineProperty(kit, "hp", {
    get: () => 100,
    set: () => {},
    configurable: true,
    enumerable: true,
  });
}
/** Arena and renderer state worth keeping next to each measurement. */
function snapshot() {
  const d = arena().debug() as Record<string, unknown> & {
    renderer: { domElement: HTMLCanvasElement; info: { memory: Record<string, number> } };
  };
  const c = d.renderer.domElement;
  return {
    buffer: [c.width, c.height],
    tier: d.tier,
    sceneCalls: d.calls,
    sceneMtris: +((d.triangles as number) / 1e6).toFixed(2),
    textures: d.textures,
    geometries: d.geometries,
    programs: d.programs,
    visibleRemotes: d.visibleRemotes,
    fullActors: d.fullActors,
    standIns: d.standIns,
    phase: phase(),
    // Where the view is, and whether you are still alive (a dead player watches someone else:
    // every measurement after that is of another place).
    cam: (d.camera as number[]).map((v) => Math.round(v)),
    dead: deadNow(),
    // What the page has asked the GPU to hold so far (patches.ts ledger).
    gl: (globalThis as unknown as { __labGl: { totals(): unknown } }).__labGl.totals(),
  };
}

/**
 * Records `ms` of play while `during(progress)` steers (look, keys); `until`: stops sooner once
 * it holds (a landing).
 */
async function measure(
  name: string,
  ms: number,
  during?: (p: number) => void,
  until?: () => boolean,
) {
  log(`measure ${name} (${phase()})`);
  const rec = L.__labRec;
  const before = rec.total;
  // (The leg before's own sums ran in this task: a few frames first, so that neither they
  // nor the long task they made are counted as this leg's.)
  await wait(200);
  const gl0 = glTotals();
  rec.start();
  const t0 = performance.now();
  while (performance.now() - t0 < ms && !until?.()) {
    during?.((performance.now() - t0) / ms);
    await wait(16);
  }
  const r = rec.stop();
  ms = performance.now() - t0;
  const gl1 = glTotals();
  const result = {
    ...r,
    ...snapshot(),
    framesSeen: rec.total - before,
    // Shader programs linked while measuring (a stall in play), and what went up to the GPU:
    // [uploads, MB] a second.
    links: gl1.programs - gl0.programs,
    // The frame pacer's beat when the leg ended (refreshes a frame; 1: unpaced).
    beat: (globalThis as { __labPacer?: { n: number } }).__labPacer?.n ?? null,
    uploads: [
      Math.round(((gl1.uploads - gl0.uploads) * 1000) / ms),
      +(((gl1.uploadMB - gl0.uploadMB) * 1000) / ms).toFixed(1),
    ],
  };
  (out.results as Record<string, unknown>)[name] = result;
  return result;
}
const pan =
  (pitch = -0.04, turns = 1, from = 0) =>
  (p: number) =>
    arena().look(from + p * turns * Math.PI * 2, pitch);
const sweep =
  (yaw: number, width = 1.2, pitch = -0.04) =>
  (p: number) =>
    arena().look(yaw + Math.sin(p * Math.PI * 2) * (width / 2), pitch);

function inside() {
  return sim().internals!();
}
/** Open ground near (x, z): clear, on the terrain; `roof`: under a roof (a large interior). */
function spot(x: number, z: number, roof = false) {
  const { world, hf } = inside();
  for (let i = 0; i < 4000; i++) {
    const r = i === 0 ? 0 : 3 + i * 0.6,
      a = i * 2.39996;
    const px = x + Math.cos(a) * r,
      pz = z + Math.sin(a) * r;
    const g = hf.heightAt(px, pz);
    if (g < 1) continue;
    if (world.blocked(px, g + 0.1, pz, 1.8, 0.6)) continue;
    const top = world.supportAt(px, pz, 0.35, g + 80);
    if (!roof && Math.abs(top - g) > 0.3) continue;
    if (roof && top - g < 2.5) continue;
    if (Math.abs(world.supportAt(px, pz, 0.35, g + 1.5) - g) > 0.3) continue;
    return { x: px, z: pz, y: g };
  }
  return { x, z, y: hf.heightAt(x, z) };
}
/** The way with the longest clear run from (x, z) (for running without hitting a wall at once). */
function openYaw(x: number, z: number, y: number) {
  const { world } = inside();
  let best = 0,
    far = -1;
  for (let k = 0; k < 24; k++) {
    const yaw = (k / 24) * Math.PI * 2,
      fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    let d = 0;
    for (; d < 80; d += 2) if (world.blocked(x + fx * d, y + 0.4, z + fz * d, 1.4, 0.6)) break;
    if (d > far) [far, best] = [d, yaw];
  }
  return best;
}
/** The densest stand of trees on the island (for "forest on foot"). */
function forest() {
  const { island } = inside();
  const v = island.vegetation;
  let best = { n: 0, x: 0, z: 0 };
  for (let cj = 0; cj < CELLS; cj++)
    for (let ci = 0; ci < CELLS; ci++) {
      const t = cellTrees(v, ci, cj);
      const n = t.length / TREE_STRIDE;
      if (n > best.n)
        best = {
          n,
          x: (ci + 0.5) * CELL_SIZE - WORLD_HALF,
          z: (cj + 0.5) * CELL_SIZE - WORLD_HALF,
        };
    }
  return best;
}
/** `n` other players standing armed in rings in front of you (as profile.mjs's crowd, here). */
function crowdHere(n: number, yaw: number) {
  const { state, hf, me, other } = inside();
  const b = state.seats[me]!.body;
  const guns = ["ak47", "m4", "awp", "mp5", "deagle", "spas12"] as const;
  let placed = 0;
  for (const s of state.seats) {
    if (s.seat === me || s.seat === other) continue;
    if (placed >= n) {
      // The rest of the earlier crowd off to a quiet corner of the island.
      if (
        s.bot === false &&
        s.body.phase === "ground" &&
        Math.hypot(s.body.x - b.x, s.body.z - b.z) < 120
      ) {
        s.body.x = -4700 + (s.seat % 10) * 3;
        s.body.z = 4700;
        s.body.y = hf.heightAt(s.body.x, s.body.z);
      }
      continue;
    }
    const ring = 8 + (placed % 5) * 9,
      a = yaw + ((Math.floor(placed / 5) - 3.5) * Math.PI) / 11;
    Object.assign(s.body, {
      phase: "ground",
      grounded: true,
      x: b.x - Math.sin(a) * ring,
      z: b.z - Math.cos(a) * ring,
      vx: 0,
      vz: 0,
      velocityY: 0,
    });
    s.body.y = hf.heightAt(s.body.x, s.body.z);
    s.dead = false;
    s.kit.hp = 100;
    s.bot = false;
    if (!s.kit.guns[0]) {
      const item = guns[placed % guns.length]!;
      pickUp(s.kit, { item, qty: 1, mag: (ITEMS[item] as { magazine: number }).magazine });
      s.kitVersion++;
    }
    placed++;
  }
  return placed;
}
async function goTo(x: number, z: number, roof = false) {
  const s = spot(x, z, roof);
  sim().place!(s.x, s.z, s.y + 0.05, s.y + 1);
  const yaw = openYaw(s.x, s.z, s.y);
  arena().look(yaw, -0.04);
  // (The view's LODs and streaming settle; the island preloads every model behind the loading screen.)
  await wait(2500);
  return { ...s, yaw };
}
async function waitFor(test: () => boolean, ms: number) {
  const t0 = performance.now();
  while (!test() && performance.now() - t0 < ms) await wait(100);
  return test();
}

/**
 * The staged loading as it happens (staged-loading audit, 2026-12-08; build.mjs hands over the
 * props' state). Since #540 Ready waits for the far and middle LODs only; each model's near LOD
 * comes after, nearest the camera first. `nearAt`: when each model's near LOD was ready to draw
 * (compiled), and where the camera was then: inside the model's near ring, the change from its
 * middle LOD happened in view of a player who could tell (an upgrade seen).
 */
type PropState = { id: string; lods: unknown[]; ring: [number, number, number] };
type LabProps = {
  states: Map<string, PropState>;
  byModel: Map<string, Array<{ x: number; z: number }>>;
};
const labProps = () => (globalThis as { __labProps?: LabProps }).__labProps ?? null;
const nearAt = new Map<string, number>();
const upgradesSeen: number[] = [];
const nearestPlacement = (id: string, x: number, z: number) => {
  let d = Infinity;
  for (const q of labProps()?.byModel.get(id) ?? []) d = Math.min(d, Math.hypot(q.x - x, q.z - z));
  return d;
};
(globalThis as { __labLod?: (id: string, level: number) => void }).__labLod = (id, level) => {
  if (level !== 0) return;
  const s = labProps()?.states.get(id);
  if (!s || s.lods.length < 2) return;
  nearAt.set(id, performance.now());
  try {
    const [x, , z] = (arena().debug() as { camera: number[] }).camera as [number, number, number];
    const d = nearestPlacement(id, x, z);
    if (d <= s.ring[0]) upgradesSeen.push(Math.round(d));
  } catch {
    // (Before the arena exists: no view to see it in.)
  }
};
/** What each LOD's making cost (build.mjs LOAD_COST): the near LODs' total and the dearest. */
const loadCost = { n: 0, ms: 0, top: [] as Array<[string, number, number]> };
(globalThis as { __labLoadMs?: (id: string, level: number, ms: number) => void }).__labLoadMs = (
  id,
  level,
  ms,
) => {
  if (level !== 0) return;
  loadCost.n++;
  loadCost.ms += ms;
  if (loadCost.top.length < 10 || ms > loadCost.top.at(-1)![1]) {
    loadCost.top.push([id, +ms.toFixed(1), Math.round(performance.now() - L.__labT0)]);
    loadCost.top.sort((a, b) => b[1] - a[1]).splice(10);
  }
};
const multiLod = () => [...(labProps()?.states.values() ?? [])].filter((s) => s.lods.length > 1);
/**
 * Placements within `r` m of (x, z) drawn at their middle LOD because their near LOD has not
 * come (only those inside their own near ring, where the near LOD would be drawn): models,
 * placements, the nearest, and a few names.
 */
function missingNear(x: number, z: number, r = Infinity) {
  let models = 0,
    placements = 0,
    nearest = Infinity;
  const names: string[] = [];
  for (const s of multiLod()) {
    if (nearAt.has(s.id)) continue;
    let n = 0;
    for (const q of labProps()!.byModel.get(s.id) ?? []) {
      const d = Math.hypot(q.x - x, q.z - z);
      if (d <= Math.min(r, s.ring[0])) {
        n++;
        nearest = Math.min(nearest, d);
      }
    }
    if (!n) continue;
    models++;
    placements += n;
    if (names.length < 10) names.push(s.id);
  }
  return {
    models,
    placements,
    nearestM: Number.isFinite(nearest) ? Math.round(nearest) : null,
    names,
  };
}
/** The near LODs' files (the manifest's first LOD of each model that has more than one). */
let nearFiles: Set<string> | null = null;
const LAB_FETCH: RequestInit = {};
// (The lab's own read: round the simulated link and the cold store, as the in-page match's.)
(globalThis as { __labSimInits?: WeakSet<object> }).__labSimInits?.add(LAB_FETCH);
void fetch(WORLD_ASSETS.models, LAB_FETCH)
  .then((r) => r.json() as Promise<{ models: Record<string, { lods: Array<{ file: string }> }> }>)
  .then((m) => {
    nearFiles = new Set(
      Object.values(m.models).flatMap((x) => (x.lods.length > 1 ? [x.lods[0]!.file] : [])),
    );
  })
  .catch(() => {});
/** What a download of the page's own was, by where it is kept (and the near LODs apart). */
function kindOf(path: string) {
  if (path.startsWith("/fps/br/models/") && path.endsWith(".glb"))
    return nearFiles?.has(path) ? "nearLods" : "islandModels";
  if (path.startsWith("/fps/br/textures/")) return "islandPictures";
  if (path.startsWith("/fps/br/ground/")) return "ground";
  if (path.startsWith("/fps/br/")) return "islandOther";
  if (path.startsWith("/fps/models/")) return "gameModels";
  if (path.startsWith("/fps/audio/")) return "audio";
  return "other";
}
/**
 * The page's own downloads that ended in [t0, t1): requests, MB on the wire and decoded, and
 * MB on the wire by kind (what a cold load moved, compressed as the site sends it).
 */
function downloads(t0: number, t1: number) {
  const res = (performance.getEntriesByType("resource") as PerformanceResourceTiming[]).filter(
    (r) => r.responseEnd >= t0 && r.responseEnd < t1 && r.name.startsWith(location.origin),
  );
  const mb = (n: number) => +(n / 1048576).toFixed(1);
  const kinds: Record<string, number> = {};
  for (const r of res) {
    const k = kindOf(new URL(r.name).pathname);
    kinds[k] = (kinds[k] ?? 0) + (r.transferSize || 0);
  }
  return {
    requests: res.length,
    transferMB: mb(res.reduce((a, r) => a + (r.transferSize || 0), 0)),
    decodedMB: mb(res.reduce((a, r) => a + (r.decodedBodySize || 0), 0)),
    byKindMB: Object.fromEntries(Object.entries(kinds).map(([k, v]) => [k, mb(v)])),
  };
}
/** The camera's ground position, read at most every 250 ms (debug() builds a large object). */
let camAt = -Infinity,
  camXZ: [number, number] = [0, 0];
const camera2d = () => {
  if (performance.now() - camAt > 250) {
    const c = (arena().debug() as { camera: number[] }).camera;
    camXZ = [c[0]!, c[2]!];
    camAt = performance.now();
  }
  return camXZ;
};
const heapMB = () => {
  const m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  return m ? Math.round(m.usedJSHeapSize / 1048576) : null;
};

const PLACES: Record<string, [number, number, boolean?]> = {
  downtown: [1300, 420],
  "old-fortress": [-1080, 1810],
  "forgotten-ruins": [2420, 1790],
  "east-works": [3958, 1644],
  "military-base": [1119, 1602],
  northstar: [-3229, -3568],
  // The other three rebuilt towns and Blackwater's yard (post-development audit, 2026-11-28).
  millhaven: [-2415, -1856],
  crossroads: [17, -1280],
  riverwood: [3152, 203],
  blackwater: [-385, 290],
  "fishers-cove": [-3703, 3076],
  "iron-peaks": [-491, -4288],
  bayview: [-4152, -1652],
  stadium: [-1827, 2625],
  superstore: [441, 3848, true],
  field: [1700, -2700],
};

// ── The final GPU audit (2026-12-01): the brief's locations by camera direction, movement,
// routes between the locations, and the frame's cost part by part. ──────────────────────────

type At = { x: number; z: number; y?: number; roof?: boolean; exact?: boolean };
/** Stand at a place: on open ground near it, under a roof near it, or exactly there. */
async function stand(at: At, settle = 2500) {
  let s: { x: number; y: number; z: number };
  if (at.y !== undefined) s = sim().place!(at.x, at.z, at.y + 0.05);
  else if (at.exact)
    s = sim().place!(at.x, at.z, undefined, inside().hf.heightAt(at.x, at.z) + 1.2);
  else {
    const p = spot(at.x, at.z, at.roof);
    s = sim().place!(p.x, p.z, p.y + 0.05, p.y + 1);
  }
  await wait(settle);
  return s;
}
const DIRS4 = ["N", "E", "S", "W"],
  DIRS8 = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
/** Yaw looking along (dx, dz): the view's forward is (−sin yaw, −cos yaw); north is −z. */
const yawTo = (dx: number, dz: number) => Math.atan2(-dx, -dz);
/** A place measured in `dirs` camera directions (a small sway in each, so the view moves). */
async function probe(
  name: string,
  at: At,
  o: { ms?: number; dirs?: number; pitch?: number; settle?: number } = {},
) {
  const s = await stand(at, o.settle);
  const n = o.dirs ?? 4,
    pitch = o.pitch ?? -0.04;
  const labels = n === 4 ? DIRS4 : n === 8 ? DIRS8 : null;
  for (let k = 0; k < n; k++) {
    const yaw = -(k / n) * Math.PI * 2;
    arena().look(yaw, pitch);
    await wait(500);
    const r = await measure(`${name}@${labels?.[k] ?? k}`, o.ms ?? 2000, sweep(yaw, 0.3, pitch));
    (r as Record<string, unknown>).at = [Math.round(s.x), Math.round(s.z), Math.round(s.y)];
  }
  return s;
}
/** Movement at a place: a walk, a sprint with jumps, and a fast spin (360° a second). */
async function motion(name: string, at: At) {
  const s = await stand(at, 1500);
  const yaw = openYaw(s.x, s.z, s.y);
  arena().look(yaw, -0.04);
  key("KeyW", true);
  await measure(`${name}-walk`, 3000);
  key("ShiftLeft", true);
  const jumps = setInterval(() => void hold("Space", 80), 700);
  await measure(`${name}-sprint-jump`, 4000);
  clearInterval(jumps);
  key("ShiftLeft", false);
  key("KeyW", false);
  await measure(`${name}-spin`, 3000, pan(-0.04, 3, yaw));
}
/**
 * A route: the player carried along the ground (or the given floors) at `speed` m/s, looking
 * ahead, every second of it measured apart. For finding costly stretches between the places.
 * Rows: [seconds, x, z, fps, longest frame ms, GPU ms, script ms, draw calls, M triangles].
 */
async function travel(
  name: string,
  pts: Array<[number, number, number?]>,
  speed = 30,
  o: { pitch?: number; bucketMs?: number } = {},
) {
  const { hf } = inside();
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
    seg.push(d);
    total += d;
  }
  const put = (dist: number) => {
    let i = 0,
      d = dist;
    while (i < seg.length - 1 && d > seg[i]!) d -= seg[i++]!;
    const a = pts[i]!,
      b = pts[i + 1]!,
      f = seg[i] ? Math.min(1, d / seg[i]!) : 0;
    const x = a[0] + (b[0] - a[0]) * f,
      z = a[1] + (b[1] - a[1]) * f;
    if (a[2] !== undefined && b[2] !== undefined)
      sim().place!(x, z, a[2] + (b[2] - a[2]) * f + 0.05);
    else sim().place!(x, z, undefined, hf.heightAt(x, z) + 1.5);
    arena().look(yawTo(b[0] - a[0], b[1] - a[1]), o.pitch ?? -0.04);
    return [x, z] as const;
  };
  put(0);
  await wait(2500);
  log(`travel ${name}: ${Math.round(total)} m at ${speed} m/s`);
  const rec = L.__labRec;
  const pos: Array<[number, number, number]> = [];
  rec.start();
  const t0 = performance.now();
  let last = t0,
    dist = 0;
  while (dist < total) {
    const now = performance.now();
    dist = Math.min(total, dist + (speed * (now - last)) / 1000);
    last = now;
    const [x, z] = put(dist);
    pos.push([now, x, z]);
    await wait(16);
  }
  const summary = rec.stop();
  const frames = rec.frames.filter((f) => f.calls > 0);
  const med = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1]! : 0);
  const bucket = o.bucketMs ?? 1000;
  const rows: number[][] = [];
  for (let b0 = t0; b0 < last; b0 += bucket) {
    const fs = frames.filter((f) => f.t >= b0 && f.t < b0 + bucket);
    if (fs.length < 2) continue;
    const iv = fs.slice(1).map((f, i) => f.t - fs[i]!.t);
    const gpu = rec.gpu.filter((_, i) => rec.gpuAt[i]! >= b0 && rec.gpuAt[i]! < b0 + bucket);
    const p = pos.find((q) => q[0] >= b0 + bucket / 2) ?? pos[pos.length - 1]!;
    rows.push([
      Math.round((b0 - t0) / 1000),
      Math.round(p[1]),
      Math.round(p[2]),
      Math.round(((fs.length - 1) * 1000) / (fs[fs.length - 1]!.t - fs[0]!.t)),
      +Math.max(...iv).toFixed(1),
      +med(gpu).toFixed(1),
      +med(fs.map((f) => f.cb)).toFixed(1),
      med(fs.map((f) => f.calls)),
      +(med(fs.map((f) => f.tris)) / 1e6).toFixed(2),
    ]);
  }
  const result = { ...summary, ...snapshot(), meters: Math.round(total), speed, rows };
  (out.results as Record<string, unknown>)[name] = result;
  return result;
}

type Obj = {
  name: string;
  type: string;
  visible: boolean;
  children: Obj[];
  isMesh?: boolean;
  traverse(f: (o: Obj) => void): void;
};
const sceneRoot = () => (arena().debug() as unknown as { scene: Obj }).scene;
/** The scene's top-level parts (and their named children): [index, name, visible, meshes]. */
function parts(depth = 1) {
  const rows: Array<[string, string, number, number]> = [];
  const walk = (o: Obj, path: string, d: number) => {
    o.children.forEach((c, i) => {
      let meshes = 0;
      c.traverse((x) => {
        if (x.isMesh && x.visible) meshes++;
      });
      const id = `${path}${i}`;
      rows.push([id, c.name || c.type, c.visible ? 1 : 0, meshes]);
      if (d < depth && c.children.length && c.children.length < 40) walk(c, `${id}.`, d + 1);
    });
  };
  walk(sceneRoot(), "", 1);
  return rows;
}
/** Objects within two levels of the scene whose name matches (a part of the picture). */
function pick(match: RegExp) {
  const hit: Obj[] = [];
  for (const c of sceneRoot().children) {
    if (match.test(c.name || c.type)) hit.push(c);
    else for (const g of c.children) if (match.test(g.name || g.type)) hit.push(g);
  }
  return hit;
}
/**
 * The frame's cost part by part at one place: a full turn with everything drawn, then the same
 * turn with one part hidden at a time (the baseline again after every third), and optionally
 * each part alone. `groups`: label → name pattern.
 */
async function breakdown(
  name: string,
  at: At | null,
  groups: Record<string, string>,
  o: { ms?: number; alone?: boolean } = {},
) {
  const s = at ? await stand(at) : null;
  const yaw = s ? openYaw(s.x, s.z, s.y) : 0;
  const ms = o.ms ?? 4000;
  let k = 0;
  const base = async () => void (await measure(`${name}|all-${k++}`, ms, pan(-0.04, 1, yaw)));
  await base();
  let n = 0;
  for (const [label, pattern] of Object.entries(groups)) {
    const objs = pick(new RegExp(pattern));
    const was = objs.map((x) => x.visible);
    for (const x of objs) x.visible = false;
    await wait(300);
    const r = await measure(`${name}|no-${label}`, ms, pan(-0.04, 1, yaw));
    (r as Record<string, unknown>).hidden = objs.length;
    objs.forEach((x, i) => (x.visible = was[i]!));
    if (++n % 3 === 0) await base();
  }
  if (o.alone) {
    const top = sceneRoot().children;
    const was = top.map((x) => x.visible);
    for (const [label, pattern] of Object.entries({ ...groups, nothing: "^$" })) {
      const keep = new Set(pick(new RegExp(pattern)));
      for (const c of top) {
        const inside2 = c.children.some((g) => keep.has(g));
        c.visible = keep.has(c) || inside2;
        if (inside2) for (const g of c.children) g.visible = keep.has(g);
      }
      await wait(300);
      await measure(`${name}|only-${label}`, ms, pan(-0.04, 1, yaw));
      for (const c of top) for (const g of c.children) g.visible = true;
    }
    top.forEach((x, i) => (x.visible = was[i]!));
  }
  await base();
}

/**
 * The textures in use by size and by who uses them (the world's scene and the first-person
 * view's): [pixels across, name or the first material and object using it, uses], those at
 * least `least` pixels across, largest first. What the ledger's megabytes are made of.
 */
function texCensus(least = 1024) {
  type Tex = {
    isTexture?: boolean;
    uuid: string;
    name?: string;
    image?: { width?: number; height?: number; depth?: number };
  };
  type Node = { name?: string; material?: unknown; traverse(f: (o: Node) => void): void };
  const d = arena().debug() as unknown as { scene: Node; viewScene?: Node | null };
  const seen = new Map<
    string,
    { size: string; edge: number; name: string; uses: number; where: string }
  >();
  for (const [where, root] of [
    ["world", d.scene],
    ["view", d.viewScene],
  ] as const) {
    root?.traverse((o) => {
      const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of mats as Array<Record<string, unknown> & { name?: string }>)
        for (const [slot, v] of Object.entries(m)) {
          const t = v as Tex | null;
          if (!t?.isTexture || !t.image) continue;
          const w = t.image.width ?? 0,
            h = t.image.height ?? 0;
          if (Math.max(w, h) < least) continue;
          const e = seen.get(t.uuid);
          if (e) e.uses++;
          else
            seen.set(t.uuid, {
              size: `${w}×${h}${t.image.depth ? `×${t.image.depth}` : ""}`,
              edge: Math.max(w, h),
              name: `${t.name || "?"} (${slot} of ${m.name || "?"} on ${o.name || "?"})`,
              uses: 1,
              where,
            });
        }
    });
  }
  return [...seen.values()]
    .sort((a, b) => b.edge - a.edge)
    .map((e) => [e.size, e.where, e.name, e.uses]);
}

/** The results as rows of text (one line each), for reading out of the page. */
const COLS = [
  "fps", "low1", "low01", "medianMs", "p99Ms", "maxMs", "sdMs", "uneven", "scriptMs", "scriptP99",
  "updateMs", "renderMs", "gpuMs", "gpuP95", "drawCalls", "multiDraws", "mtris", "over33", "over50",
  "longTasks", "longTaskMax", "heapMaxMB", "serverMsPerSec",
]; // prettier-ignore
function table(match = "", cols = COLS) {
  const re = new RegExp(match);
  const rows = Object.entries(out.results as Record<string, Record<string, unknown>>)
    .filter(([n]) => re.test(n))
    .map(([n, r]) => {
      const w = Object.keys((r.widths as Record<string, number>) ?? {});
      return [n, ...cols.map((c) => r[c] ?? ""), w.join("/")].join(",");
    });
  return ["name," + cols.join(",") + ",widths", ...rows].join("\n");
}

/** The densest 80 m of a location's placements (its busiest block). */
function densest(poi: string): At | null {
  const { island } = inside();
  const cells = new Map<string, { n: number; x: number; z: number }>();
  for (const p of island.layout) {
    if (p.poi !== poi) continue;
    const k = `${Math.floor(p.x / 80)}:${Math.floor(p.z / 80)}`;
    const c = cells.get(k) ?? { n: 0, x: 0, z: 0 };
    c.n++;
    c.x += p.x;
    c.z += p.z;
    cells.set(k, c);
  }
  let best: { n: number; x: number; z: number } | null = null;
  for (const c of cells.values()) if (!best || c.n > best.n) best = c;
  return best ? { x: best.x / best.n, z: best.z / best.n } : null;
}
const model = (name: string): At | null => {
  const p = inside().island.layout.find((q) => q.model === name);
  return p ? { x: p.x, z: p.z } : null;
};
/** The mine's places: a point of a tunnel's line (0–1 along it) on its own floor. */
function mineAt(id: string, f = 0.5): At {
  const line = tunnelLine(MINE_TUNNELS.find((t) => t.id === id)!);
  const p = line[Math.min(line.length - 1, Math.floor(f * (line.length - 1)))]!;
  return { x: p[0], z: p[1], y: p[2] };
}
const mineRoute = (ids: string[]) =>
  ids.flatMap((id) =>
    tunnelLine(MINE_TUNNELS.find((t) => t.id === id)!).map(
      (p) => [p[0], p[1], p[2]] as [number, number, number],
    ),
  );

// ── The final audit's cosmetics (2026-12-07): crowds wearing what the store sells. ─────────────

/**
 * `n` players in rows across the view from `yaw`, 10 m off and further (1.8 m apart, a row
 * every 3.2 m: a hundred of them inside the view at once), each with a gun in hand. The rest of
 * an earlier crowd goes to a far corner. The nearest sixteen are full characters (br-arena.ts
 * CHARACTERS), the others the stand-ins: as in a match.
 */
function crowdRows(n: number, yaw: number) {
  const { state, hf, me, other } = inside();
  const b = state.seats[me]!.body;
  const guns = ["ak47", "m4", "awp", "mp5", "deagle", "spas12", "hunting"] as const;
  const fx = -Math.sin(yaw),
    fz = -Math.cos(yaw);
  const perRow = 14;
  let placed = 0;
  for (const s of state.seats) {
    if (s.seat === me || s.seat === other) continue;
    if (placed >= n) {
      if (
        s.bot === false &&
        s.body.phase === "ground" &&
        Math.hypot(s.body.x - b.x, s.body.z - b.z) < 200
      ) {
        s.body.x = -4700 + (s.seat % 10) * 3;
        s.body.z = 4700;
        s.body.y = hf.heightAt(s.body.x, s.body.z);
      }
      continue;
    }
    const row = Math.floor(placed / perRow),
      col = (placed % perRow) - (Math.min(n - row * perRow, perRow) - 1) / 2;
    const ahead = 10 + row * 3.2,
      side = col * 1.8;
    Object.assign(s.body, {
      phase: "ground",
      grounded: true,
      x: b.x + fx * ahead + fz * side,
      z: b.z + fz * ahead - fx * side,
      vx: 0,
      vz: 0,
      velocityY: 0,
    });
    s.body.y = hf.heightAt(s.body.x, s.body.z);
    s.dead = false;
    s.kit.hp = 100;
    s.bot = false;
    if (!s.kit.guns[0]) {
      const item = guns[placed % guns.length]!;
      pickUp(s.kit, { item, qty: 1, mag: (ITEMS[item] as { magazine: number }).magazine });
    }
    s.kitVersion++;
    placed++;
  }
  return placed;
}
/** What the crowd wears, seat by seat, as their tickets and their loot would have it. */
const WEARS = ["default", "plain-skin", "lod-skin", "mixed", "full"] as const;
type Wear = (typeof WEARS)[number];
function dress(wear: Wear) {
  const { state, me, other } = inside();
  const skins = CHARACTER_SKIN_IDS.filter((id) => id !== "default");
  const packs = BACKPACK_SKIN_IDS.filter((id) => id !== "default");
  const gunSkin: Record<string, number> = {};
  const knives: WeaponSkinId[] = [];
  for (const w of Object.values(WEAPON_SKINS))
    if (w.gun === "karambit") knives.push(w.id);
    else gunSkin[w.gun] = w.code;
  let k = 0;
  for (const s of state.seats) {
    if (s.seat === me || s.seat === other || s.bot) continue;
    const full = wear === "full";
    // "plain-skin": an outfit with one level of detail; "lod-skin": one with four.
    const skin: CharacterSkinId | undefined =
      wear === "default"
        ? undefined
        : wear === "plain-skin"
          ? "sakura_rogue"
          : wear === "lod-skin"
            ? "the_undertaker"
            : skins[k % skins.length];
    Object.assign(s, {
      skin,
      pack: full ? packs[k % packs.length] : undefined,
      wskins: full ? { karambit: knives[k % knives.length] } : undefined,
    });
    if (full) {
      // Everything a player can wear and carry: level 3 helmet, vest and pack, a second gun
      // on the back, a skin on every gun.
      for (const item of ["helmet-3", "vest-3", "backpack-3"] as const)
        pickUp(s.kit, { item, qty: 1 });
      if (!s.kit.guns[1]) {
        const item = (["m4", "ak47", "awp"] as const)[k % 3]!;
        if (s.kit.guns[0]?.item !== item)
          pickUp(s.kit, { item, qty: 1, mag: (ITEMS[item] as { magazine: number }).magazine });
      }
    }
    for (const g of s.kit.guns)
      if (g) {
        if (full && gunSkin[g.item]) g.skin = gunSkin[g.item]!;
        else delete g.skin;
      }
    s.kitVersion++;
    k++;
  }
  return k;
}

/**
 * What the scene holds in typed arrays (MB): its geometries' attributes and indices, each
 * buffer once, and the instances' matrices. The heap's other part is the page's own objects
 * and whatever is waiting to be collected.
 */
function heldBytes() {
  const scene = sceneRoot() as unknown as { traverse(f: (o: unknown) => void): void } | undefined;
  if (!scene) return null;
  const seen = new Set<ArrayBufferLike>();
  let geometry = 0,
    instances = 0,
    meshes = 0;
  const add = (a: { buffer: ArrayBufferLike } | undefined | null) => {
    if (!a?.buffer || seen.has(a.buffer)) return 0;
    seen.add(a.buffer);
    return a.buffer.byteLength;
  };
  scene.traverse((o) => {
    const m = o as {
      geometry?: {
        index: { array: { buffer: ArrayBufferLike } } | null;
        attributes: Record<
          string,
          { array?: { buffer: ArrayBufferLike }; data?: { array: { buffer: ArrayBufferLike } } }
        >;
      };
      instanceMatrix?: { array: { buffer: ArrayBufferLike } };
    };
    if (!m.geometry) return;
    meshes++;
    geometry += add(m.geometry.index?.array);
    for (const a of Object.values(m.geometry.attributes)) geometry += add(a.array ?? a.data?.array);
    instances += add(m.instanceMatrix?.array);
  });
  return {
    meshes,
    geometryMB: +(geometry / 1048576).toFixed(0),
    instancesMB: +(instances / 1048576).toFixed(0),
  };
}

/**
 * The textures the scene's materials show: distinct pictures (sources), distinct GPU textures
 * (a picture once per sampling it is shown with), their size with mipmaps, and the pictures
 * shown with more than one sampling.
 */
function textureCensus() {
  const scene = sceneRoot() as unknown as { traverse(f: (o: unknown) => void): void } | undefined;
  if (!scene) return null;
  type Tex = {
    isTexture?: boolean;
    source: { uuid: string; data?: { width?: number; height?: number } | null };
    wrapS: number; wrapT: number; magFilter: number; minFilter: number; anisotropy: number;
    format: number; type: number; colorSpace: string; flipY: boolean; generateMipmaps: boolean;
    premultiplyAlpha: boolean; unpackAlignment: number; internalFormat: string | null;
  }; // prettier-ignore
  const textures = new Set<Tex>();
  scene.traverse((o) => {
    const mat = (o as { material?: unknown }).material;
    for (const m of Array.isArray(mat) ? mat : mat ? [mat] : [])
      for (const v of Object.values(m as object)) if ((v as Tex)?.isTexture) textures.add(v as Tex);
  });
  const gpu = new Map<string, number>(),
    perSource = new Map<string, Set<string>>();
  for (const t of textures) {
    const d = t.source.data;
    const px = (d?.width ?? 0) * (d?.height ?? 0);
    const key = [t.wrapS, t.wrapT, t.magFilter, t.minFilter, t.anisotropy, t.internalFormat, t.format,
      t.type, t.generateMipmaps, t.premultiplyAlpha, t.flipY, t.unpackAlignment, t.colorSpace].join(); // prettier-ignore
    gpu.set(t.source.uuid + "|" + key, (px * 4 * 4) / 3);
    if (!perSource.has(t.source.uuid)) perSource.set(t.source.uuid, new Set());
    perSource.get(t.source.uuid)!.add(key);
  }
  let extra = 0;
  for (const keys of perSource.values()) extra += keys.size - 1;
  return {
    textures: textures.size,
    pictures: perSource.size,
    gpuTextures: gpu.size,
    gpuMB: +([...gpu.values()].reduce((a, b) => a + b, 0) / 1048576).toFixed(0),
    picturesShownTwoWays: [...perSource.values()].filter((k) => k.size > 1).length,
    extraGpuTextures: extra,
  };
}

// ── Vehicle audit (2026-12-08): the cars, the dirt bike and the aircraft, driven and flown by
// the lab with the keys a player uses, on the same lines every run. ─────────────────────────

/** The match under way (vehicles can be entered): the drop over at once, as the spectator lab. */
async function matchActive() {
  if (inside().state.phase === "active") return true;
  sim().takeOff!();
  await waitFor(() => ["plane", "active"].includes(inside().state.phase), 20000);
  if (inside().state.phase === "plane") {
    const { state, world, hf } = inside();
    const clockNow = (sim() as unknown as { clock: () => { clock: number } }).clock().clock;
    (state as unknown as { planeAt: number }).planeAt = clockNow - 3600000;
    await wait(300);
    for (const s of state.seats) {
      const b = s.body;
      Object.assign(b, { phase: "ground", grounded: true, vx: 0, vz: 0, velocityY: 0 });
      b.y = world.supportAt(b.x, b.z, 0.35, hf.heightAt(b.x, b.z) + 1);
    }
  }
  await waitFor(() => inside().state.phase === "active", 20000);
  log(`match ${inside().state.phase}`);
  return inside().state.phase === "active";
}
/**
 * The bots out of the way: stood still in a far corner (a bot that wanders on to the runway or
 * shoots a vehicle to pieces would make every run different). Players other than you as well.
 */
function clearBots() {
  const { state, hf, me } = inside();
  let k = 0;
  for (const s of state.seats) {
    if (s.seat === me) continue;
    s.bot = false;
    s.dead = false;
    Object.assign(s.body, { phase: "ground", grounded: true, vx: 0, vz: 0, velocityY: 0 });
    s.body.x = -4700 + (k % 10) * 4;
    s.body.z = 4600 + Math.floor(k / 10) * 4;
    s.body.y = hf.heightAt(s.body.x, s.body.z);
    k++;
  }
}
type Pt = [number, number];
/** The long runway (2.1 km, 60 m wide, by the military base): flat, straight and clear. */
function runway(): { a: Pt; dir: Pt; yaw: number; len: number } {
  const r = (inside().meta as { runways: Array<{ a: Pt; b: Pt; width: number }> }).runways
    .slice()
    .sort(
      (p, q) =>
        Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]) - Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]),
    )[0]!;
  const len = Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]);
  const dir: Pt = [(r.b[0] - r.a[0]) / len, (r.b[1] - r.a[1]) / len];
  return { a: r.a, dir, yaw: yawTo(dir[0], dir[1]), len };
}
const onRunway = (d: number, side = 0): Pt => {
  const r = runway();
  return [r.a[0] + r.dir[0] * d - r.dir[1] * side, r.a[1] + r.dir[1] * d + r.dir[0] * side];
};
/** Your vehicle as the match has it (the server's: the lab steers by it). */
const myVehicle = (): Vehicle | null => {
  const { state, me } = inside();
  const id = (state.seats[me] as { vehicle?: number }).vehicle;
  return id === undefined ? null : (state.vehicles.find((v) => v.id === id) ?? null);
};
/** A vehicle stood at (x, z) heading `yaw`: at rest, whole, on the ground. */
function poseVehicle(v: Vehicle, x: number, z: number, yaw: number) {
  const { world, hf } = inside();
  const y = world.supportAt(x, z, 0.3, hf.heightAt(x, z) + 1.5);
  Object.assign(v, {
    x, y, z, yaw, speed: 0, pitch: 0, roll: 0, steer: 0, slip: 0, vy: 0, air: false, sus: 0,
    flat: 0, drowned: false, destroyed: false, health: v.maxHealth,
  }); // prettier-ignore
}
/** The keys the lab holds now (each sent once when it changes). */
const held = new Set<string>();
function hold2(code: string, down: boolean) {
  if (down === held.has(code)) return;
  if (down) held.add(code);
  else held.delete(code);
  key(code, down);
}
function releaseAll() {
  for (const c of [...held]) hold2(c, false);
}
/** Into a vehicle of `kind` stood at (x, z) heading `yaw` (out of any you are in first). */
async function driveFrom(kind: VehicleKind, x: number, z: number, yaw: number) {
  releaseAll();
  const { state, me } = inside();
  let v = myVehicle();
  if (v && v.kind !== kind) {
    inside().act({ act: "exit" });
    await waitFor(() => !myVehicle(), 3000);
    v = null;
  }
  if (!v) {
    v =
      state.vehicles.find((c) => c.kind === kind && !c.destroyed && c.driver < 0 && !c.drowned) ??
      null;
    if (!v) throw new Error(`no free ${kind}`);
    poseVehicle(v, x, z, yaw);
    const s = spec(kind);
    const side = s.width / 2 + 0.8;
    sim().place!(x + Math.cos(yaw) * side, z - Math.sin(yaw) * side, undefined, v.y + 3);
    await wait(700);
    inside().act({ act: "enter", id: v.id });
    if (!(await waitFor(() => myVehicle()?.id === v!.id, 4000)))
      throw new Error(`could not enter the ${kind} (${phase()})`);
  } else poseVehicle(v, x, z, yaw);
  // (The view settles behind it; the client's prediction takes the new place.)
  arena().look(yaw, -0.04);
  freshPacer();
  await wait(1800);
  void state;
  void me;
  return v;
}
/**
 * The frame pacer back to watching (frame-pacer.ts `set`), as at a fresh start: each run of the
 * vehicle audit begins from the same pacer, not from whatever beat the place before left it on
 * (the first Intel baseline held every 3rd and 4th refresh for minutes after one town's hitch,
 * so a runway run read 40 fps in one run and 60 in the other).
 */
function freshPacer() {
  const p = (globalThis as { __labPacer?: { set(on: boolean): void; enabled: boolean } })
    .__labPacer;
  if (p) p.set(p.enabled);
}
/** Up to `speed` m/s along the vehicle's heading with W, unmeasured. */
async function runUp(speed: number, ms = 15000) {
  hold2("KeyW", true);
  await waitFor(() => Math.abs(myVehicle()?.speed ?? 0) >= speed, ms);
  hold2("KeyW", false);
}
/**
 * A driver for a line (`path`, at least two points) at `cruise` m/s: steers for a point ahead on
 * it with A and D as a player does (held while the way is off, let go when it is on) and holds
 * the speed with W and S, slower ahead of a bend. A `during` for `measure`.
 */
function autopilot(path: Pt[], cruise: number) {
  return () => {
    const v = myVehicle();
    if (!v) return;
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    // The nearest point of the path, then a point `ahead` m further along it.
    let best = 0,
      bestD = Infinity,
      bestT = 0;
    for (let i = 0; i + 1 < path.length; i++) {
      const [ax, az] = path[i]!,
        [bx, bz] = path[i + 1]!;
      const dx = bx - ax,
        dz = bz - az,
        L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((v.x - ax) * dx + (v.z - az) * dz) / L2));
      const d = Math.hypot(ax + dx * t - v.x, az + dz * t - v.z);
      if (d < bestD) [bestD, best, bestT] = [d, i, t];
    }
    let ahead = 7 + Math.abs(v.speed) * 0.55,
      i = best,
      t = bestT;
    let tx = path[i]![0],
      tz = path[i]![1];
    // The heading change over the next 60 m (a bend to slow for).
    let bend = 0,
      lastDir = Math.atan2(path[i + 1]![1] - path[i]![1], path[i + 1]![0] - path[i]![0]),
      looked = 0;
    while (i + 1 < path.length) {
      const [ax, az] = path[i]!,
        [bx, bz] = path[i + 1]!;
      const seg = Math.hypot(bx - ax, bz - az) * (1 - t);
      const dir = Math.atan2(bz - az, bx - ax);
      bend = Math.max(bend, Math.abs(Math.atan2(Math.sin(dir - lastDir), Math.cos(dir - lastDir))));
      lastDir = dir;
      if (ahead > 0) {
        if (seg >= ahead) {
          const f = t + ahead / Math.max(1e-6, Math.hypot(bx - ax, bz - az));
          tx = ax + (bx - ax) * f;
          tz = az + (bz - az) * f;
        } else [tx, tz] = [bx, bz];
        ahead -= seg;
      }
      looked += seg;
      if (looked > 60 && ahead <= 0) break;
      i++;
      t = 0;
    }
    const ox = tx - v.x,
      oz = tz - v.z;
    const err = Math.atan2(ox * Math.cos(v.yaw) - oz * Math.sin(v.yaw), ox * fx + oz * fz);
    hold2("KeyD", err > 0.025);
    hold2("KeyA", err < -0.025);
    const want = bend > 0.35 ? Math.min(cruise, 14) : cruise;
    hold2("KeyW", v.speed < want - 0.5);
    hold2("KeyS", v.speed > want + 2.5);
  };
}
/**
 * Steering back and forth at speed (`period` ms a side, full lock), turning back early if the
 * heading strays more than `stray` rad from the runway's; the speed held at `speed`.
 */
function slalom(speed: number, period: number, stray = 0.8, steerShare = 1) {
  const r = runway();
  let side = 1,
    since = performance.now();
  return () => {
    const v = myVehicle();
    if (!v) return;
    const now = performance.now();
    const off = Math.atan2(Math.sin(v.yaw - r.yaw), Math.cos(v.yaw - r.yaw));
    // (+off: turned left of the runway's line, so steer right next.)
    if (now - since > period || off * side < -stray) {
      side = off > 0 ? 1 : -1;
      since = now;
    }
    const pulse = (now - since) / period < steerShare;
    hold2("KeyD", pulse && side > 0);
    hold2("KeyA", pulse && side < 0);
    hold2("KeyW", v.speed < speed - 0.5);
    hold2("KeyS", v.speed > speed + 3);
  };
}
/** Straight lines over rough open ground for the bike (its springs): no water, trees or walls. */
function roughLine(cx: number, cz: number, len = 420): [Pt, Pt] | null {
  const { world, hf } = inside();
  let best: [Pt, Pt] | null = null,
    bestRough = -1;
  for (let k = 0; k < 48; k++) {
    const yaw = (k / 48) * Math.PI * 2;
    const ux = -Math.sin(yaw),
      uz = -Math.cos(yaw);
    const ox = cx + Math.cos(k * 2.4) * 120,
      oz = cz + Math.sin(k * 2.4) * 120;
    let ok = true,
      rough = 0,
      prev = NaN,
      prev2 = NaN;
    for (let d = 0; d <= len && ok; d += 3) {
      const x = ox + ux * d,
        z = oz + uz * d;
      const g = hf.heightAt(x, z);
      if (g < 2) ok = false;
      else if (world.blocked(x, g + 0.4, z, 1.6, 1.2)) ok = false;
      else if (Number.isFinite(prev) && Math.abs(g - prev) / 3 > 0.9) ok = false;
      if (Number.isFinite(prev2)) rough += Math.abs(g - 2 * prev + prev2);
      prev2 = prev;
      prev = g;
    }
    if (ok && rough > bestRough)
      [bestRough, best] = [
        rough,
        [
          [ox, oz],
          [ox + ux * len, oz + uz * len],
        ],
      ];
  }
  if (best)
    log(
      `rough line ${best[0].map(Math.round)} → ${best[1].map(Math.round)} (${bestRough.toFixed(1)})`,
    );
  return best;
}
/** The road (world.json's roads) with an end within 40 m of `from`, from that end. */
function roadFrom(from: Pt): Pt[] {
  const roads = (inside().meta as { roads: Array<{ points: Pt[] }> }).roads;
  for (const r of roads) {
    const a = r.points[0]!,
      b = r.points[r.points.length - 1]!;
    if (Math.hypot(a[0] - from[0], a[1] - from[1]) < 40) return r.points;
    if (Math.hypot(b[0] - from[0], b[1] - from[1]) < 40) return [...r.points].reverse();
  }
  throw new Error(`no road from ${from.join(",")}`);
}
/**
 * Roads across the island driven flat out by both kinds (owner, 2026-12-08: "run the vehicles
 * on different locations"), each from the end given: a town's street, the densest forest a road
 * crosses, the hills. scripts/br/map-audit/vehicle-routes.ts drove each at the server's tick,
 * on the clear line clearLine makes, without meeting anything. (Millhaven's main street has
 * pickups parked nose-in that stand into the lane: its south street is the one used.)
 */
const ROUTES: Array<[string, Pt]> = [
  ["millhaven", [-1510, -2176]],
  ["downtown", [1334, 104]],
  ["crossroads", [17, -1644]],
  ["riverwood", [3862, 290]],
  ["forest", [2475, 2475]],
  ["hills", [2796, -2882]],
];
/**
 * A line along `points` that a vehicle `halfWidth` m wide can drive at speed: every metre the
 * offset from the road's middle nearest the last one where nothing stands (the island's parked
 * cars stand part-way into the lane in places, and the match's vehicles too), eased over 20 m.
 */
function clearLine(points: Pt[], halfWidth: number, from = 0, to = Infinity): Pt[] {
  const { world, hf, state } = inside();
  const mine = myVehicle();
  const samples: Array<[number, number, number, number]> = [];
  let walked = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, az] = points[i]!,
      [bx, bz] = points[i + 1]!;
    const L = Math.hypot(bx - ax, bz - az);
    for (let d = 0; d < L; d += 1) {
      const at = walked + d;
      if (at >= from && at <= to)
        samples.push([
          ax + ((bx - ax) * d) / L,
          az + ((bz - az) * d) / L,
          -(bz - az) / L,
          (bx - ax) / L,
        ]);
    }
    walked += L;
  }
  const free = (x: number, z: number) => {
    const g = hf.heightAt(x, z);
    if (world.blocked(x, g + 0.45, z, 1.3, halfWidth + 0.8)) return false;
    for (const v of state.vehicles)
      if (v !== mine && !v.destroyed && Math.hypot(v.x - x, v.z - z) < halfWidth + 2.6)
        return false;
    return true;
  };
  const OFFS = [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1, 2.8, -2.8];
  let last = 0;
  const offs = samples.map(([x, z, nx, nz]) => {
    const ok = OFFS.filter((o) => free(x + nx * o, z + nz * o));
    if (!ok.length) return last;
    last = ok.reduce((a, b) => (Math.abs(b - last) < Math.abs(a - last) ? b : a));
    return last;
  });
  // Each offset held 16 m either side (the widest of them), then eased over 13 m: the line
  // moves over before an obstacle and back after it, as a driver does.
  const wide = offs.map((_, i) =>
    offs
      .slice(Math.max(0, i - 16), i + 17)
      .reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0),
  );
  return samples.map(([x, z, nx, nz], i) => {
    const near = wide.slice(Math.max(0, i - 6), i + 7);
    const o = near.reduce((a, b) => a + b, 0) / near.length;
    return [x + nx * o, z + nz * o] as Pt;
  });
}
/** A parked vehicle (not yours) `d` m ahead on the runway, across the line: to drive into. */
function obstacleAt(d: number) {
  const { state } = inside();
  const mine = myVehicle();
  const o = state.vehicles.find(
    (c) => c !== mine && c.kind === "pickup" && !c.destroyed && c.driver < 0 && !c.drowned,
  );
  if (!o) return null;
  const [x, z] = onRunway(d);
  poseVehicle(o, x, z, runway().yaw + Math.PI / 2);
  return o;
}

async function carRuns(kind: VehicleKind) {
  const tag = kind === "bike" ? "bike" : "car";
  const r = runway();
  // Standing, engine running (in a vehicle with a driver, the engine runs).
  let [x, z] = onRunway(250);
  await driveFrom(kind, x, z, r.yaw);
  if (tag === "car") await measure(`${tag}-idle`, 5000);
  // Away from a standstill, W held.
  await measure(`${tag}-accel`, 6000, () => hold2("KeyW", true));
  releaseAll();
  // Steering back and forth at speed (a bike: gentler first, then sharp).
  [x, z] = onRunway(250);
  await driveFrom(kind, x, z, r.yaw);
  await runUp(20);
  if (tag === "bike") {
    await measure("bike-steer", 8000, slalom(20, 900, 0.5, 0.45));
    releaseAll();
    [x, z] = onRunway(250);
    await driveFrom(kind, x, z, r.yaw);
    await runUp(18);
    // Leaning: a held turn.
    await measure("bike-lean", 5000, () => {
      const v = myVehicle();
      hold2("KeyD", true);
      hold2("KeyW", !!v && v.speed < 17.5);
    });
    releaseAll();
    [x, z] = onRunway(250);
    await driveFrom(kind, x, z, r.yaw);
    await runUp(20);
  }
  await measure(`${tag}-${tag === "bike" ? "sharp" : "turns"}`, 8000, slalom(20, 800));
  releaseAll();
  // Hard braking from top speed.
  [x, z] = onRunway(150);
  await driveFrom(kind, x, z, r.yaw);
  await runUp(spec(kind).maxSpeed - 2.5, 16000);
  hold2("KeyS", true);
  await measure(`${tag}-brake`, 4000, undefined, () => Math.abs(myVehicle()?.speed ?? 0) < 0.3);
  releaseAll();
  // Flat out along each route (the places stream in as they come near): a clear line past the
  // parked cars, and time after the jump there for the place to settle (a teleport is not a
  // drive: gpu-phase1's first-visit notes).
  for (const [place, from] of ROUTES) {
    const road = clearLine(roadFrom(from), spec(kind).width / 2);
    const [sx, sz] = road[0]!,
      [nx, nz] = road[3]!;
    await driveFrom(kind, sx, sz, yawTo(nx - sx, nz - sz));
    await wait(5000);
    await measure(`${tag}-route-${place}`, 20000, autopilot(road, spec(kind).maxSpeed));
    releaseAll();
  }
  // Over rough ground (the springs, the wheels leaving it), the bike off road.
  if (tag === "bike") {
    const line = roughLine(-600, -3900);
    if (line) {
      await driveFrom(
        kind,
        line[0][0],
        line[0][1],
        yawTo(line[1][0] - line[0][0], line[1][1] - line[0][1]),
      );
      await measure("bike-rough", 12000, autopilot(line, 18));
      releaseAll();
    } else log("no rough line");
  }
  // Into a parked pickup across the runway at speed (W let go once it is met).
  [x, z] = onRunway(400);
  await driveFrom(kind, x, z, r.yaw);
  const target = onRunway(560);
  if (obstacleAt(560)) {
    let met = false;
    await measure(`${tag}-crash`, 9000, () => {
      const v = myVehicle();
      if (!v) return;
      if (Math.hypot(v.x - target[0], v.z - target[1]) < 5) met = true;
      hold2("KeyW", !met);
    });
    releaseAll();
  } else log("no pickup to crash into");
}

/** Your aircraft as the match has it, and whether you fly it. */
const myAircraft = (): Aircraft | null => {
  const { state, me } = inside();
  const a = (state as unknown as { aircraft?: Aircraft | null }).aircraft ?? null;
  return a && (state.seats[me] as { cockpit?: number }).cockpit === 0 ? a : null;
};
const bank = () => {
  const p = myAircraft();
  return p ? attitude(p).bank : 0;
};
/** Wings level again (A or D in short taps until the bank is under 3°). */
async function level() {
  for (let i = 0; i < 80 && Math.abs(bank()) > 0.05; i++) {
    hold2(bank() > 0 ? "KeyA" : "KeyD", true);
    await wait(50);
    releaseAll();
  }
  releaseAll();
}
/** How far left (+) the way to (x, z) is from the aircraft's heading (rad). */
function headingError(x: number, z: number) {
  const p = myAircraft();
  if (!p) return 0;
  const want = yawTo(x - p.x, z - p.z),
    h = attitude(p).heading;
  return Math.atan2(Math.sin(want - h), Math.cos(want - h));
}
/** A gentle banked turn toward (x, z): the bank asked for grows with the heading's error. */
function steerToward(x: number, z: number) {
  const want = -Math.max(-0.45, Math.min(0.45, headingError(x, z) * 1.2));
  hold2("KeyA", bank() > want + 0.06);
  hold2("KeyD", bank() < want - 0.06);
}
/** Places flown over low, and how high (m over the ground). */
const PASSES: Array<[string, Pt, number]> = [
  ["northstar", [-3229, -3568], 120],
  ["forest", [2600, 2050], 110],
  ["mountains", [-491, -4288], 160],
  ["coast", [-3703, 3076], 90],
];
/** The aircraft (yours, flying) put `ahead` m short of `at`, `height` m up, heading for it. */
async function flyPass(place: string, at: Pt, height: number, ahead = 500) {
  const p = myAircraft();
  if (!p) return log(`no aircraft for ${place}`);
  const { hf } = inside();
  // From the side the aircraft is on, so the pass is not across the whole island.
  const d = Math.hypot(p.x - at[0], p.z - at[1]) || 1;
  const x = at[0] + ((p.x - at[0]) / d) * ahead,
    z = at[1] + ((p.z - at[1]) / d) * ahead;
  const h = yawTo(at[0] - x, at[1] - z);
  const speed = 56;
  Object.assign(p, {
    x, z, y: hf.heightAt(x, z) + height,
    qx: 0, qy: Math.sin(h / 2), qz: 0, qw: Math.cos(h / 2),
    vx: -Math.sin(h) * speed, vy: 0, vz: -Math.cos(h) * speed,
    wx: 0, wy: 0, wz: 0, throttle: 1, rpm: 1, engine: "running", grounded: false,
    flaps: 0, flap: 0, health: p.maxHealth,
  }); // prettier-ignore
  releaseAll();
  hold2("KeyW", true);
  const keep = () => {
    const now = myAircraft();
    if (!now) return;
    const g = heightAboveGround(inside().world, now);
    hold2("ArrowDown", g > height + 20);
    hold2("ArrowUp", g < height - 20);
    steerToward(at[0] + (at[0] - x), at[1] + (at[1] - z));
  };
  const settle = setInterval(keep, 50);
  freshPacer();
  await wait(3000);
  clearInterval(settle);
  await measure(`plane-pass-${place}`, 15000, keep);
  releaseAll();
}
async function flightRuns() {
  releaseAll();
  if (myVehicle()) {
    inside().act({ act: "exit" });
    await waitFor(() => !myVehicle(), 3000);
  }
  const { state, world, hf } = inside();
  const a = (state as unknown as { aircraft?: Aircraft | null }).aircraft;
  if (!a) return log("no aircraft");
  // Beside the door, and in (the engine starts by itself).
  let at: Pt | null = null;
  for (let k = 0; k < 32 && !at; k++)
    for (const r of [2.2, 2.6, 3]) {
      const x = a.x + Math.cos((k / 32) * Math.PI * 2) * r,
        z = a.z + Math.sin((k / 32) * Math.PI * 2) * r;
      const y = hf.heightAt(x, z);
      if (nearDoor(a, x, y + 0.9, z) && !world.blocked(x, y + 0.1, z, 1.8, 0.4)) {
        at = [x, z];
        break;
      }
    }
  if (!at) return log("no door spot");
  sim().place!(at[0], at[1], undefined, hf.heightAt(at[0], at[1]) + 2);
  // (The airfield streams in after the jump there: a pilot walks up to the aircraft.)
  await wait(8000);
  inside().act({ act: "board" });
  if (!(await waitFor(() => !!myAircraft(), 4000))) return log("could not board");
  await waitFor(() => myAircraft()?.engine === "running", 15000);
  freshPacer();
  await wait(2000);
  await measure("plane-idle", 4000);
  // The take-off: full power, the nose up at 30 m/s, measured to 60 m over the ground.
  const agl = () => {
    const p = myAircraft();
    return p ? heightAboveGround(inside().world, p) : 0;
  };
  await measure(
    "plane-takeoff",
    45000,
    () => {
      const p = myAircraft();
      if (!p) return;
      hold2("KeyW", p.throttle < 0.99);
      hold2("ArrowUp", aero(p).V > 30);
    },
    () => agl() > 60,
  );
  releaseAll();
  // Climb on to 220 m and turn back over the island (the runway points out to sea), unmeasured.
  const climbing = setInterval(() => {
    hold2("ArrowUp", agl() < 220);
    steerToward(0, 0);
  }, 50);
  await waitFor(() => agl() > 220 && Math.abs(headingError(0, 0)) < 0.2, 60000);
  clearInterval(climbing);
  releaseAll();
  await level();
  freshPacer();
  await wait(2500);
  await measure("plane-cruise", 10000);
  // Pitch and roll: the stick up and down, the wings rocked.
  await measure("plane-pitchroll", 10000, (p) => {
    const ph = (p * 10000) % 2400;
    hold2("ArrowUp", ph < 600);
    hold2("ArrowDown", ph >= 1200 && ph < 1800);
    const rh = (p * 10000) % 1600;
    hold2("KeyA", rh < 400);
    hold2("KeyD", rh >= 800 && rh < 1200);
  });
  releaseAll();
  await level();
  await wait(1500);
  // A held bank (the mouse's 30° is the limit the stick keeps).
  await measure("plane-bank", 10000, () => hold2("KeyD", bank() < 0.45));
  releaseAll();
  await level();
  await wait(1500);
  // A hard turn: banked and pulled.
  await measure("plane-sharp", 8000, () => {
    hold2("KeyA", bank() > -0.5);
    hold2("ArrowUp", true);
  });
  releaseAll();
  await level();
  // Fast and low toward Downtown: full power, held between 110 and 150 m over the ground.
  hold2("KeyW", true);
  await measure("plane-fast", 15000, () => {
    const h = agl();
    hold2("ArrowDown", h > 150);
    hold2("ArrowUp", h < 110);
    steerToward(1300, 420);
  });
  releaseAll();
  // Low passes over other kinds of place (owner, 2026-12-08: "different locations"): the
  // aircraft put 500 m short of each at full power, level, heading for it, then flown over it.
  for (const [place, at, height] of PASSES) await flyPass(place, at, height);
  log(`flight done: ${Math.round(agl())} m up, ${Math.round(aero(myAircraft() ?? a).V)} m/s`);
}
async function vehicleSetup() {
  if (!(await matchActive())) throw new Error("match not active");
  clearBots();
  await wait(1500);
}

const SCENARIOS: Record<string, () => Promise<void>> = {
  /**
   * The staged loading, from Ready to the last near LOD (staged-loading audit, 2026-12-08). Run
   * alone on a fresh page (`__labPlan = ["stream"]`), with `__labStream = false` for the A/B
   * (Ready with every LOD, as before #540), and patches.ts's `__labCold` / `__labNet` for a
   * first visit over a given link. `__labWarmS`: seconds on the ground before take-off (20
   * unless given; 0 is a late joiner, the plane at once). The jump is at the first moment and
   * the descent the fastest (canopy dive), so the landing is as early as a player's can be;
   * then a town is entered on foot (`__labTown`, Downtown unless given) while the rest streams.
   */
  async stream() {
    if (!labProps()) return log("no props state (build.mjs swap)");
    const st: Record<string, unknown> = {};
    out.stream = st;
    const all = multiLod().length;
    const t0 = L.__labT0;
    const readyAt = t0 + (out.hudMs as number);
    const inBy = (t: number) => [...nearAt.values()].filter((at) => at <= t).length;
    const heapLine: Array<[number, number | null, number]> = [];
    const heapTimer = setInterval(() => {
      if (heapLine.length < 400)
        heapLine.push([+((performance.now() - readyAt) / 1000).toFixed(0), heapMB(), nearAt.size]);
    }, 2000);
    st.multiLodModels = all;
    st.nearAtReady = inBy(readyAt);
    st.atReady = {
      ...downloads(0, readyAt),
      heapMB: heapMB(),
      gl: glTotals(),
    };
    // Every change of your phase, when (s after Ready): plane, parachute, ground, swim.
    const phases: Array<[number, string]> = [];
    st.phases = phases;
    const notePhase = () => {
      const now = phase();
      if (phases.at(-1)?.[1] !== now)
        phases.push([+((performance.now() - readyAt) / 1000).toFixed(1), now]);
    };
    const leg = async (
      name: string,
      ms: number,
      during0?: (p: number) => void,
      until?: () => boolean,
    ) => {
      const during = (p: number) => {
        notePhase();
        during0?.(p);
      };
      const a = performance.now(),
        n0 = nearAt.size,
        seen0 = upgradesSeen.length;
      const r = (await measure(name, ms, during, until)) as Record<string, unknown>;
      const b = performance.now();
      (st[name] as unknown) = {
        seconds: +((b - a) / 1000).toFixed(1),
        nearLoaded: nearAt.size - n0,
        upgradesSeen: upgradesSeen.length - seen0,
        downloads: downloads(a, b),
        heapMB: heapMB(),
        frames: {
          fps: r.fps,
          medianMs: r.medianMs,
          p95Ms: r.p95Ms,
          p99Ms: r.p99Ms,
          maxMs: r.maxMs,
          low1: r.low1,
          low01: r.low01,
          over33: r.over33,
          over50: r.over50,
          over100: r.over100,
          // The collections the heap shows (memory and garbage collection audit, 2026-12-09).
          heapDrops: r.heapDrops,
          heapGrowthMBs: r.heapGrowthMBs,
          heapMinMB: r.heapMinMB,
          heapMaxMB: r.heapMaxMB,
          scriptMs: r.scriptMs,
          scriptP95: r.scriptP95,
          scriptP99: r.scriptP99,
          gpuMs: r.gpuMs,
          gpuP95: r.gpuP95,
          // Frames that lasted more than one refresh, and the pacer's beat when the leg ended.
          uneven: r.uneven,
          over1Refresh: r.over1Refresh,
          beat: (globalThis as { __labPacer?: { n: number; reason: string } }).__labPacer?.n,
          longTasks: r.longTasks,
          longTaskMs: r.longTaskMs,
          longTaskMax: r.longTaskMax,
          spikes: r.spikes,
          sent: r.sent,
          links: r.links,
          uploads: r.uploads,
        },
      };
    };
    const finish = async () => {
      // The heap once the stream is done, a quiet minute later, and after the page has had to
      // make room (`__labPressure`: 2 GB of buffers made and dropped, which is when a browser
      // collects): what of it was garbage (final optimisation pass, 2026-12-08).
      clearInterval(heapTimer);
      st.heapTimeline = heapLine;
      st.heapAtDone = heapMB();
      st.held = heldBytes();
      if ((globalThis as { __labPressure?: boolean }).__labPressure) {
        await wait(((globalThis as { __labQuietS?: number }).__labQuietS ?? 20) * 1000);
        st.heapAfterQuiet = heapMB();
        for (let i = 0; i < 64; i++) {
          new ArrayBuffer(32 << 20);
          await wait(30);
        }
        await wait(1500);
        st.heapAfterPressure = heapMB();
        st.heldAfterPressure = heldBytes();
      }
      st.textures = textureCensus();
      st.loadCost = { n: loadCost.n, ms: Math.round(loadCost.ms), top: loadCost.top };
      const last = Math.max(...nearAt.values());
      st.streamDoneS = nearAt.size >= all ? +((last - readyAt) / 1000).toFixed(1) : null;
      st.nearIn = nearAt.size;
      st.upgradesSeen = {
        count: upgradesSeen.length,
        within25: upgradesSeen.filter((d) => d <= 25).length,
        within60: upgradesSeen.filter((d) => d <= 60).length,
        medianM: [...upgradesSeen].sort((a, b) => a - b)[upgradesSeen.length >> 1] ?? null,
      };
      st.end = { heapMB: heapMB(), gl: glTotals(), all: downloads(0, performance.now()) };
    };
    // `__labGun`: a gun in hand for the run, so its first-person pictures are drawn (the Low
    // tier's first-person pack through the game's own loading, 2026-12-08).
    const inHand = (globalThis as { __labGun?: string }).__labGun;
    if (inHand) {
      // (In place of the warm-up's own gun: a gun picked up goes to a free slot, not to hand.)
      const { state, me } = inside();
      state.seats[me]!.kit.guns = [null, null, null];
      state.seats[me]!.kitVersion++;
      await wait(200);
      sim().giveGun!(inHand, null, null);
      await wait(800);
    }
    const warmS = (globalThis as { __labWarmS?: number }).__labWarmS ?? 20;
    if (warmS > 0) await leg("s-ground", warmS * 1000, pan(-0.05, 0.5));
    // `__labGroundOnly`: no flight; the rest of the stream from the airfield, then the heap.
    if ((globalThis as { __labGroundOnly?: boolean }).__labGroundOnly) {
      await leg("s-rest", 120000, pan(-0.05, 0.5), () => nearAt.size >= all);
      await finish();
      return;
    }
    sim().takeOff!();
    if (!(await waitFor(() => phase() === "plane", 20000))) return log("no plane");
    const flying = performance.now();
    // Out over a town: the town the route passes nearest (`__labJumpAt` to choose one), where
    // the plane comes closest to it (or after 150 s). The descent is the fastest a player's can be.
    const route = (inside().state as { route: { a: number[]; dir: number[]; length: number } })
      .route;
    const along = (x: number, z: number) =>
      Math.max(
        0,
        Math.min(
          route.length,
          (x - route.a[0]!) * route.dir[0]! + (z - route.a[1]!) * route.dir[1]!,
        ),
      );
    const off = (x: number, z: number) => {
      const t = along(x, z);
      return Math.hypot(route.a[0]! + route.dir[0]! * t - x, route.a[1]! + route.dir[1]! * t - z);
    };
    const towns = ["downtown", "northstar", "millhaven", "crossroads", "riverwood", "blackwater",
      "bayview", "fishers-cove", "east-works", "military-base"]; // prettier-ignore
    const given = (globalThis as { __labJumpAt?: [number, number] }).__labJumpAt;
    const town = given
      ? "given"
      : towns.reduce((a, b) => (off(...PLACES[b]!.slice(0, 2) as [number, number]) <
          off(...PLACES[a]!.slice(0, 2) as [number, number]) ? b : a)); // prettier-ignore
    const [jx, jz] = given ?? (PLACES[town]!.slice(0, 2) as [number, number]);
    let closest = Infinity;
    await leg("s-plane", 150000, pan(-0.25, 0.25), () => {
      const [x, z] = camera2d();
      const d = Math.hypot(x - jx, z - jz);
      if (d < closest) closest = d;
      return d > closest + 40 && closest < off(jx, jz) + 400;
    });
    st.jump = {
      town,
      routeOffM: Math.round(off(jx, jz)),
      closestM: Math.round(closest),
      at: camera2d().map(Math.round),
    };
    for (let i = 0; i < 40 && phase() === "plane"; i++) {
      await hold("Space", 400);
      await waitFor(() => phase() !== "plane", 1500);
    }
    if (!(await waitFor(() => phase() === "parachute", 8000))) return log(`no canopy (${phase()})`);
    key("KeyQ", true);
    await leg(
      "s-descent",
      120000,
      pan(-0.55, 0.5),
      () => !["plane", "freefall", "parachute"].includes(phase()),
    );
    st.landedAs = phase();
    key("KeyQ", false);
    const [lx, , lz] = (arena().debug() as { camera: number[] }).camera as [number, number, number];
    st.landing = {
      at: [Math.round(lx), Math.round(lz)],
      sinceReadyS: +((performance.now() - readyAt) / 1000).toFixed(1),
      sinceTakeOffS: +((performance.now() - flying) / 1000).toFixed(1),
      nearIn: nearAt.size,
      // What is drawn at its middle LOD where you stand: within 25 m (the building you run into),
      // 100 m, and everything within its own near ring.
      missing25: missingNear(lx, lz, 25),
      missing100: missingNear(lx, lz, 100),
      missingRing: missingNear(lx, lz),
    };
    await leg("s-landed", 15000, pan(-0.05, 1));
    st.landedAfter15s = { missing25: missingNear(lx, lz, 25), missingRing: missingNear(lx, lz) };
    // On foot into a town while the rest streams (a player arriving by road or zip line).
    const [tx, tz] = PLACES[(globalThis as { __labTown?: string }).__labTown ?? "downtown"]!;
    const s = spot(tx, tz);
    sim().place!(s.x, s.z, s.y + 0.05, s.y + 1);
    arena().look(openYaw(s.x, s.z, s.y), -0.04);
    st.townArrival = { missing25: missingNear(s.x, s.z, 25), missingRing: missingNear(s.x, s.z) };
    await leg("s-town", 15000, pan(-0.04, 1));
    st.townAfter15s = { missing25: missingNear(s.x, s.z, 25), missingRing: missingNear(s.x, s.z) };
    // The rest of the stream (or two minutes of it).
    await leg("s-rest", 120000, pan(-0.04, 0.5), () => nearAt.size >= all);
    await finish();
  },
  async warmup() {
    await measure("warmup-airfield", 8000, pan(-0.05, 0.5));
  },
  async plane() {
    // `__labBotLook`: everyone aboard flies a canopy from the store and wears an outfit and a
    // pack skin (the bots too: build.mjs lets their rows carry them), for the cosmetics in the
    // air against the same flight without.
    if ((globalThis as { __labBotLook?: boolean }).__labBotLook) {
      const { state, me } = inside();
      const skins = CHARACTER_SKIN_IDS.filter((id) => id !== "default");
      const chutes = (Object.keys(PARACHUTE_SKINS) as ParachuteSkinId[]).filter(
        (id) => PARACHUTE_SKINS[id].code > 0,
      );
      const packs = BACKPACK_SKIN_IDS.filter((id) => id !== "default");
      for (const [k, s] of state.seats.entries()) {
        if (s.seat === me) continue;
        Object.assign(s, {
          skin: skins[k % skins.length],
          chute: chutes[k % Math.max(1, chutes.length)],
          pack: packs[k % packs.length],
        });
        pickUp(s.kit, { item: "backpack-3", qty: 1 });
        s.kitVersion++;
      }
    }
    sim().takeOff!();
    if (!(await waitFor(() => phase() === "plane", 20000))) return log("no plane");
    await wait(3000);
    await measure("plane", 10000, pan(-0.25, 0.5));
  },
  async drop() {
    if (phase() !== "plane") return;
    // Out of the door (the canopy opens at once: drop.ts). Held, and again until it takes.
    for (let i = 0; i < 30 && phase() === "plane"; i++) {
      await hold("Space", 400);
      await waitFor(() => phase() !== "plane", 1500);
    }
    if (!(await waitFor(() => phase() === "parachute", 5000)))
      return log(
        `no canopy (${phase()}, predicted ${(arena().debug() as { body: { phase: string } }).body.phase})`,
      );
    await wait(2500);
    key("KeyW", true);
    await measure("canopy", 8000, pan(-0.3, 0.25));
    key("KeyW", false);
    key("KeyQ", true);
    await measure("canopy-dive", 6000);
    key("KeyQ", false);
  },
  async places() {
    const f = forest();
    const all: Record<string, [number, number, boolean?]> = { ...PLACES, forest: [f.x, f.z] };
    log(`forest cell ${f.n} trees at ${f.x.toFixed(0)},${f.z.toFixed(0)}`);
    for (const [name, [x, z, roof]] of Object.entries(all)) {
      const at = await goTo(x, z, roof);
      await measure(`${name}-look`, 8000, pan(-0.04, 1, at.yaw));
      arena().look(at.yaw, -0.04);
      key("ShiftLeft", true);
      key("KeyW", true);
      await measure(`${name}-run`, 6000);
      key("KeyW", false);
      key("ShiftLeft", false);
    }
  },
  async crowds() {
    const at = await goTo(...(PLACES.downtown as [number, number]));
    for (const n of [5, 10, 20, 40]) {
      const placed = crowdHere(n, at.yaw);
      await wait(2500);
      const r = await measure(`downtown-crowd-${n}`, 8000, sweep(at.yaw, 1.4));
      (r as Record<string, unknown>).placed = placed;
    }
    crowdHere(0, at.yaw);
  },
  async combat() {
    const at = await goTo(...(PLACES.downtown as [number, number]));
    crowdHere(10, at.yaw);
    sim().giveGun!("ak47", "sight-red", "compensator");
    await wait(1500);
    await hold("Digit1", 300);
    await wait(1200);
    mouse(0, true);
    await measure("fire-ak", 5000, sweep(at.yaw, 0.5));
    mouse(0, false);
    for (const n of ["he", "smoke", "fire"] as const) sim().throwNade!(n);
    await wait(800);
    await measure("grenades", 10000, sweep(at.yaw + Math.PI, 1.0, -0.2));
    sim().giveGun!("awp", "scope-6x", null);
    await wait(1200);
    await hold("Digit2", 300);
    await wait(1500);
    mouse(2, true);
    await wait(600);
    await measure("awp-scope", 6000, sweep(at.yaw, 0.3));
    mouse(2, false);
    await hold("KeyR", 300);
    await measure("reload-switch", 4000, async () => {});
    crowdHere(0, at.yaw);
  },
  async screens() {
    window.ui.open("inventory");
    await wait(1500);
    await measure("inventory", 5000);
    window.ui.open("map");
    await wait(1500);
    await measure("tactical-map", 5000);
    window.ui.open(null);
    await wait(500);
  },
  async water() {
    // Wading in from the shore as a player does (the lake's surroundings streamed in first):
    // the first entry into the water, then swimming.
    const yaw = sim().toWater!(0.8);
    arena().look(yaw, -0.05);
    await wait(6000);
    key("KeyW", true);
    await measure("water-entry", 6000);
    await measure("swim", 6000, (p) => arena().look(yaw + p * 0.8, -0.05));
    key("KeyW", false);
  },
  async zip() {
    const yaw = sim().toZip!();
    arena().look(yaw, -0.1);
    await wait(2500);
    inside().act({ act: "zip" });
    await wait(500);
    await measure("zipline", 7000);
  },
  /**
   * The audit's locations (the brief's eight groups) by camera direction, with movement at
   * the main ones; the island's other locations as one full turn each.
   */
  async audit() {
    const f = forest();
    const { island, hf } = inside();
    const v = island.vegetation;
    // A second stand far from the first, the forest's edge (the densest cell's emptiest
    // neighbour), and open fields.
    let f2 = { n: 0, x: 0, z: 0 },
      edge = { n: Infinity, x: f.x, z: f.z };
    for (let cj = 0; cj < CELLS; cj++)
      for (let ci = 0; ci < CELLS; ci++) {
        const n = cellTrees(v, ci, cj).length / TREE_STRIDE;
        const x = (ci + 0.5) * CELL_SIZE - WORLD_HALF,
          z = (cj + 0.5) * CELL_SIZE - WORLD_HALF;
        const d = Math.hypot(x - f.x, z - f.z);
        if (d > 2000 && n > f2.n) f2 = { n, x, z };
        if (d > 0 && d < CELL_SIZE * 2.5 && n < edge.n && hf.heightAt(x, z) > 2) edge = { n, x, z };
      }
    log(
      `forest ${f.n} at ${f.x.toFixed(0)},${f.z.toFixed(0)}; second ${f2.n} at ${f2.x.toFixed(0)},${f2.z.toFixed(0)}; edge ${edge.n} at ${edge.x.toFixed(0)},${edge.z.toFixed(0)}`,
    );
    const mall = model("la-shopping-mall");
    const places: Array<[string, At | null, boolean?]> = [
      // 1. Forest and open fields
      ["forest-deep", { x: f.x, z: f.z }, true],
      ["forest-second", { x: f2.x, z: f2.z }],
      ["forest-edge", { x: (f.x + edge.x) / 2, z: (f.z + edge.z) / 2 }],
      ["field", { x: 1700, z: -2700 }, true],
      ["field-northfield", { x: 1500, z: -2050 }],
      // 2. Downtown, La Shopping and the streets between
      ["la-shopping", { x: 1335, z: 969 }, true],
      ["la-shopping-dense", densest("southgate")],
      ["la-shopping-mall-inside", mall ? { ...mall, roof: true } : null],
      ["street-downtown-shopping", { x: 1318, z: 700 }],
      ["downtown", { x: 1300, z: 420 }, true],
      ["downtown-dense", densest("downtown")],
      ["downtown-north", { x: 1300, z: 180 }],
      // 3. Crossroads
      ["crossroads", { x: 17, z: -1280 }, true],
      ["crossroads-dense", densest("crossroads")],
      // 4. Millhaven
      ["millhaven", { x: -2415, z: -1856 }, true],
      ["millhaven-dense", densest("millhaven")],
      // 5. Northstar Town
      ["northstar", { x: -3229, z: -3568 }, true],
      ["northstar-dense", densest("northstar-town")],
      // 6. Underground: Iron Peak Mines
      ["mine-rail-tunnel", mineAt("t1-mid"), true],
      ["mine-junction", mineAt("junction")],
      ["mine-main-hall", mineAt("main-hall")],
      ["mine-workshop", mineAt("workshop")],
      [
        "mine-portal-outside",
        {
          x: MINE_PORTALS[0]!.x - MINE_PORTALS[0]!.dir[0] * 30,
          z: MINE_PORTALS[0]!.z - MINE_PORTALS[0]!.dir[1] * 30,
        },
      ],
      // 7. Superstore
      ["superstore-outside", { x: 441, z: 3848 + 110 }],
      ["superstore-inside", { x: 441, z: 3848, roof: true }, true],
      ["superstore-aisles", { x: 441 + 28, z: 3848 - 18, roof: true }],
      // 8. Southern Military Base
      ["military-base", { x: 1119, z: 1602 }, true],
      ["military-dense", densest("southern-military-base")],
      ["military-flightline", { x: 1119, z: 1602 + 330 }],
    ];
    for (const [name, at, moves] of places) {
      if (!at) {
        log(`${name}: no such place`);
        continue;
      }
      await probe(name, at);
      if (moves) await motion(name, at);
    }
    for (const [name, [x, z]] of Object.entries(PLACES)) {
      if (/downtown|military|northstar|millhaven|crossroads|superstore|field/.test(name)) continue;
      const at = await goTo(x, z);
      await measure(`${name}-look`, 5000, pan(-0.04, 1, at.yaw));
    }
  },
  /** Routes between the locations, a second at a time (travel above). */
  async routes() {
    const f = forest();
    const mall = model("la-shopping-mall") ?? { x: 1335, z: 969 };
    await travel("route-downtown-shopping", [[1300, 150], [1300, 420], [1318, 700], [1335, 969], [1335, 1200]], 25); // prettier-ignore
    await travel(
      "route-shopping-military",
      [
        [1335, 1200],
        [1119, 1602],
        [1119, 1950],
      ],
      30,
    );
    await travel("route-into-mall", [[mall.x, mall.z - 120], [mall.x, mall.z], [mall.x, mall.z + 120]], 8); // prettier-ignore
    await travel(
      "route-downtown-crossroads",
      [
        [1300, 150],
        [650, -560],
        [17, -1280],
      ],
      45,
    );
    await travel(
      "route-crossroads-millhaven",
      [
        [17, -1280],
        [-1200, -1560],
        [-2415, -1856],
      ],
      45,
    );
    await travel(
      "route-millhaven-northstar",
      [
        [-2415, -1856],
        [-2820, -2700],
        [-3229, -3568],
      ],
      45,
    );
    await travel(
      "route-forest",
      [
        [f.x - 600, f.z],
        [f.x, f.z],
        [f.x + 600, f.z],
      ],
      30,
    );
    await travel(
      "route-into-superstore",
      [
        [441, 3848 + 150],
        [441, 3848],
        [441, 3848 - 150],
      ],
      8,
    );
    await travel("route-mine", mineRoute(["t1-east", "t1-mid", "t1-valley", "t1-west"]), 20);
  },
  /**
   * Late game: the match played on (open the page with &zone=0.05 to run the zone 20× faster)
   * until 30 or fewer are left or four minutes pass, then you in the middle of the circle with
   * the survivors around: a look round, a run and a firefight.
   */
  async late() {
    const { state } = inside();
    if (state.phase === "starting" || state.phase === "waiting") sim().takeOff!();
    const t0 = performance.now();
    while (performance.now() - t0 < 240_000) {
      const alive = state.seats.filter((x) => !x.dead).length;
      if (state.phase === "active" && alive <= 30) break;
      await wait(2000);
    }
    const z = (state as unknown as { zoneNow?: { now: { x: number; z: number; r: number } } })
      .zoneNow;
    const c = z?.now ?? { x: 0, z: 0, r: 0 };
    const at = await goTo(c.x, c.z);
    const alive = state.seats.filter((x) => !x.dead).length;
    log(
      `late game: ${alive} alive, circle r ${Math.round(c.r)} at ${Math.round(c.x)},${Math.round(c.z)}`,
    );
    await measure("late-look", 8000, pan(-0.04, 1, at.yaw));
    sim().giveGun!("m4", "sight-red", null);
    await wait(800);
    await hold("Digit1", 300);
    await wait(1000);
    crowdHere(Math.min(16, alive), at.yaw);
    mouse(0, true);
    await measure("late-fight", 6000, sweep(at.yaw, 0.6));
    mouse(0, false);
  },
  /**
   * Every named location of the island (final audit, 2026-12-07: "The entire map must receive
   * coverage"): from open ground at its middle a turn on the spot, a sprint, and a fast spin.
   * The same places, views and moves on any computer.
   */
  async map() {
    for (const p of inside().meta.pois) {
      const at = await goTo(p.x, p.z);
      await measure(`map|${p.id}|look`, 5000, pan(-0.04, 1, at.yaw));
      arena().look(at.yaw, -0.04);
      key("ShiftLeft", true);
      key("KeyW", true);
      await measure(`map|${p.id}|run`, 4000);
      key("KeyW", false);
      key("ShiftLeft", false);
      await measure(`map|${p.id}|spin`, 2000, pan(-0.04, 2, at.yaw));
    }
  },
  /**
   * What cosmetics cost with many players in view (synthetic: the crowd stands in rows on the
   * airfield's apron, where the island itself is cheap to draw). Crowds of 1 to 98, each in
   * five kits: nothing bought, one outfit without levels of detail on everyone, one with them,
   * every outfit mixed, and everything at once (mixed outfits, a skin on every gun, a second
   * gun on the back, level 3 helmet, vest and pack with the pack skins). `|first` is the three
   * seconds after the change (files, textures and shader programs arriving), the other the
   * steady six seconds after.
   */
  async cosmetics() {
    const p = inside().meta.pois.find((q) => q.id === "island-airfield")!;
    const at = await goTo(p.x, p.z);
    const seats = inside().state.seats.length - 2;
    for (const n of [1, 10, 25, 50, 98].map((v) => Math.min(v, seats))) {
      for (const wear of WEARS) {
        const placed = crowdRows(n, at.yaw);
        dress(wear);
        await measure(`cos|${n}|${wear}|first`, 3000, sweep(at.yaw, 0.5));
        const r = await measure(`cos|${n}|${wear}`, 6000, sweep(at.yaw, 0.5));
        (r as Record<string, unknown>).placed = placed;
      }
    }
    dress("default");
    crowdRows(0, at.yaw);
  },
  /**
   * Your own gun in first person, each as issued and then in its skin (held, then fired): the
   * skins' textures and shader programs as they first arrive (`links`, `uploads`) and what
   * they cost to draw after.
   */
  async fpskins() {
    const { state, me } = inside();
    const p = inside().meta.pois.find((q) => q.id === "island-airfield")!;
    const at = await goTo(p.x, p.z);
    for (const w of Object.values(WEAPON_SKINS)) {
      if (w.gun === "karambit") continue;
      for (const code of [0, w.code]) {
        sim().giveGun!(w.gun, null, null);
        await wait(300);
        const kit = state.seats[me]!.kit;
        for (const g of kit.guns)
          if (g?.item === w.gun) {
            if (code) g.skin = code;
            else delete g.skin;
          }
        state.seats[me]!.kitVersion++;
        await hold(w.gun === "deagle" ? "Digit3" : "Digit1", 300);
        await wait(1200);
        mouse(0, true);
        await measure(`fp|${w.gun}|${code ? w.look : "issued"}`, 3500, sweep(at.yaw, 0.4));
        mouse(0, false);
        await wait(300);
      }
    }
  },
  /**
   * The first-person textures at half size against full size, the same frame drawn both ways
   * (final optimisation pass, 2026-12-08: the Low tier's first-person pack). For each gun and
   * pose the view (guns, hands, sleeves) is drawn into a target of the frame's own size with
   * the pictures as loaded, then with some of them at half size (made in the page from the
   * same pictures), and the two are compared where the view covers the frame: PSNR, the
   * largest difference, the share of pixels that differ by more than 3 and 10 of 255, and
   * SSIM (8 px blocks of brightness). Which are halved: the shared pack's pictures over 512 px
   * (`packAll`), only those of 1536 px and over (`packBig`), one kind of them at a time
   * (`packBase`, `packNormal`, `packOrm`), and the gun files' own (`ownAll`).
   * `__labVmPack`: a pack file to compare instead (its pictures by key), as `pack`.
   * Also lists the pictures each gun's view shows: whose (the shared pack's, by key, or the
   * gun file's own), where, and their size. `__labVmShot(gun, pose, variant)` puts a matched
   * pair on the page, full size left and the variant right, for a screenshot.
   */
  async vmtex() {
    const d = arena().debug() as unknown as {
      renderer: THREE.WebGLRenderer;
      viewScene: THREE.Scene;
    };
    const { renderer, viewScene } = d;
    let cam: THREE.PerspectiveCamera | null = null;
    viewScene.traverse((o) => {
      if ((o as THREE.PerspectiveCamera).isPerspectiveCamera) cam = o as THREE.PerspectiveCamera;
    });
    if (!cam) return log("no view camera");
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const W = size.x,
      H = size.y;
    const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.FloatType, depthBuffer: true });
    type Tex = THREE.Texture;
    type Mat = THREE.Material & Record<string, unknown>;
    const SLOTS = ["map", "normalMap", "metalnessMap", "roughnessMap", "aoMap", "emissiveMap"];
    const KIND: Record<string, string> = {
      map: "base", emissiveMap: "base", normalMap: "normal",
      metalnessMap: "orm", roughnessMap: "orm", aoMap: "orm",
    }; // prettier-ignore
    /** The pictures the view's shown meshes draw with, and where each is used. */
    const inUse = () => {
      const used = new Map<Tex, { slots: Set<string>; at: Array<[Mat, string]> }>();
      viewScene.traverseVisible((o) => {
        const mat = (o as { material?: Mat | Mat[] }).material;
        for (const m of Array.isArray(mat) ? mat : mat ? [mat] : [])
          for (const slot of SLOTS) {
            const t = m[slot] as Tex | null | undefined;
            if (!t?.isTexture) continue;
            let u = used.get(t);
            if (!u) used.set(t, (u = { slots: new Set(), at: [] }));
            u.slots.add(slot);
            u.at.push([m, slot]);
          }
      });
      return used;
    };
    const long = (t: Tex) => {
      const im = t.image as { width?: number; height?: number } | null;
      return Math.max(im?.width ?? 0, im?.height ?? 0);
    };
    const halves = new Map<Tex, Tex>();
    const halfOf = async (t: Tex) => {
      let h = halves.get(t);
      if (!h) {
        const im = t.image as ImageBitmap;
        const bm = await createImageBitmap(im, {
          resizeWidth: Math.max(1, im.width >> 1),
          resizeHeight: Math.max(1, im.height >> 1),
          resizeQuality: "medium",
          premultiplyAlpha: "none",
          colorSpaceConversion: "none",
        });
        h = t.clone();
        h.source = new THREE.Source(bm);
        h.needsUpdate = true;
        halves.set(t, h);
      }
      return h;
    };
    // Pack files' pictures by key (a Low pack as built, to check it: `__labVmPack`, one URL
    // or several, compared as `pack`, `pack1`, …).
    const packUrls = ([] as string[]).concat(
      (globalThis as { __labVmPack?: string | string[] }).__labVmPack ?? [],
    );
    const packs: Array<Map<string, Tex>> = [];
    for (const url of packUrls) {
      const g = await new GLTFLoader().loadAsync(url);
      const mats = (await g.parser.getDependencies("material")) as THREE.MeshStandardMaterial[];
      const packed = new Map<string, Tex>();
      for (const m of mats) if (m.map) packed.set(m.name, m.map);
      packs.push(packed);
    }
    const packName = (i: number) => (i ? `pack${i}` : "pack");
    const shared = (t: Tex) => !!(t.userData as { sharedKey?: string }).sharedKey;
    const kinds = (s: Set<string>, kind: string) => [...s].every((x) => KIND[x] === kind);
    // The pack's pictures (what a Low pack file can change), and the gun files' own.
    const VARIANTS: Record<string, (t: Tex, slots: Set<string>) => boolean> = {
      packAll: (t) => shared(t) && long(t) > 512,
      packBig: (t) => shared(t) && long(t) >= 1536,
      packBase: (t, s) => shared(t) && long(t) > 512 && kinds(s, "base"),
      packNormal: (t, s) => shared(t) && long(t) > 512 && kinds(s, "normal"),
      packOrm: (t, s) => shared(t) && long(t) > 512 && kinds(s, "orm"),
      ownAll: (t) => !shared(t) && long(t) > 512,
    };
    const draw = () => {
      const was = renderer.getRenderTarget(),
        colour = renderer.getClearColor(new THREE.Color()),
        alpha = renderer.getClearAlpha();
      renderer.setRenderTarget(rt);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(viewScene, cam!);
      const px = new Float32Array(W * H * 4);
      renderer.readRenderTargetPixels(rt, 0, 0, W, H, px);
      renderer.setRenderTarget(was);
      renderer.setClearColor(colour, alpha);
      return px;
    };
    /** Light as the screen shows it: 0-255 after the display's curve. */
    const shown = (v: number) => Math.round(255 * Math.min(1, Math.max(0, v)) ** (1 / 2.2));
    const compare = (a: Float32Array, b: Float32Array) => {
      let n = 0, se = 0, max = 0, over3 = 0, over10 = 0; // prettier-ignore
      let x0 = W, y0 = H, x1 = -1, y1 = -1; // prettier-ignore
      const la = new Float32Array(W * H),
        lb = new Float32Array(W * H),
        on = new Uint8Array(W * H);
      for (let i = 0, k = 0; i < W * H; i++, k += 4) {
        if (a[k + 3]! <= 0 && b[k + 3]! <= 0) continue;
        on[i] = 1;
        n++;
        let worst = 0;
        for (let c = 0; c < 3; c++) {
          const e = Math.abs(shown(a[k + c]!) - shown(b[k + c]!));
          se += e * e;
          if (e > worst) worst = e;
        }
        if (worst > max) max = worst;
        if (worst > 3) over3++;
        if (worst > 10) over10++;
        la[i] = 0.2126 * shown(a[k]!) + 0.7152 * shown(a[k + 1]!) + 0.0722 * shown(a[k + 2]!);
        lb[i] = 0.2126 * shown(b[k]!) + 0.7152 * shown(b[k + 1]!) + 0.0722 * shown(b[k + 2]!);
        const x = i % W,
          y = (i / W) | 0;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
      // SSIM over 8 px blocks that the view fills.
      let ssim = 0, blocks = 0, low = 1; // prettier-ignore
      const C1 = (0.01 * 255) ** 2,
        C2 = (0.03 * 255) ** 2;
      for (let by = y0; by + 8 <= y1 + 1; by += 8)
        for (let bx = x0; bx + 8 <= x1 + 1; bx += 8) {
          let m = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0; // prettier-ignore
          for (let y = by; y < by + 8; y++)
            for (let x = bx; x < bx + 8; x++) {
              const i = y * W + x;
              if (!on[i]) continue;
              m++;
              sa += la[i]!;
              sb += lb[i]!;
              saa += la[i]! ** 2;
              sbb += lb[i]! ** 2;
              sab += la[i]! * lb[i]!; // prettier-ignore
            }
          if (m < 48) continue;
          const ma = sa / m, mb = sb / m; // prettier-ignore
          const va = saa / m - ma * ma, vb = sbb / m - mb * mb, cov = sab / m - ma * mb; // prettier-ignore
          const v =
            ((2 * ma * mb + C1) * (2 * cov + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2));
          ssim += v;
          blocks++;
          if (v < low) low = v;
        }
      return {
        covered: n,
        psnr: se ? +(10 * Math.log10((255 * 255) / (se / (n * 3)))).toFixed(1) : 99,
        max,
        over3: +((100 * over3) / Math.max(1, n)).toFixed(2),
        over10: +((100 * over10) / Math.max(1, n)).toFixed(2),
        ssim: blocks ? +(ssim / blocks).toFixed(4) : 1,
        ssimLow: +low.toFixed(3),
        box: [x0, y0, x1, y1],
      };
    };
    const shots = new Map<string, { a: Float32Array; b: Float32Array; box: number[] }>();
    const wanted = (globalThis as { __labVmKeep?: string[] }).__labVmKeep ?? ["packAll", "pack"];
    const sample = async (gun: string, pose: string, into: Record<string, unknown>) => {
      const used = inUse();
      for (const t of used.keys()) if (long(t) > 512) await halfOf(t);
      const full = draw();
      const row: Record<string, unknown> = {};
      const names = [...Object.keys(VARIANTS), ...packs.map((_, i) => packName(i))];
      for (const name of names) {
        const swapped: Array<[Mat, string, Tex]> = [];
        for (const [t, u] of used) {
          const key = (t.userData as { sharedKey?: string }).sharedKey;
          let to: Tex | undefined;
          const packed = packs[packs.findIndex((_, i) => packName(i) === name)];
          if (packed) {
            const p = key ? packed.get(key) : undefined;
            if (p && p !== t) {
              // (The pack's picture with this one's own sampling.)
              let twin = halves.get(p);
              if (!twin) {
                twin = t.clone();
                twin.source = p.source;
                twin.needsUpdate = true;
                halves.set(p, twin);
              }
              to = twin;
            }
          } else if (VARIANTS[name]!(t, u.slots)) to = halves.get(t);
          if (!to) continue;
          for (const [m, slot] of u.at) {
            swapped.push([m, slot, t]);
            m[slot] = to;
          }
        }
        const px = draw();
        for (const [m, slot, t] of swapped) m[slot] = t;
        const c = compare(full, px);
        row[name] = [c.psnr, c.max, c.over3, c.over10, c.ssim, c.ssimLow];
        row.covered = c.covered;
        if (wanted.includes(name))
          shots.set(`${gun}|${pose}|${name}`, { a: full, b: px, box: c.box });
      }
      into[pose] = row;
      // One picture of the pack at a time (`__labVmKeys`): the worst each does, over every
      // gun and pose it is seen in, alone at half size.
      if ((globalThis as { __labVmKeys?: boolean }).__labVmKeys)
        for (const [t, u] of used) {
          const key = (t.userData as { sharedKey?: string }).sharedKey;
          const to = halves.get(t);
          if (!key || !to || long(t) <= 512) continue;
          for (const [m, slot] of u.at) m[slot] = to;
          const c = compare(full, draw());
          for (const [m, slot] of u.at) m[slot] = t;
          const w = (keyWorst[key] ??= {
            size: long(t),
            kind: [...u.slots].map((x) => KIND[x]).filter((x, i, a) => a.indexOf(x) === i).join("+"), // prettier-ignore
            psnr: 99,
            over3: 0,
            max: 0,
            at: "",
          });
          if (c.psnr < w.psnr) {
            w.psnr = c.psnr;
            w.at = `${gun}/${pose}`;
          }
          w.over3 = Math.max(w.over3, c.over3);
          w.max = Math.max(w.max, c.max);
        }
    };
    const keyWorst: Record<
      string,
      { size: number; kind: string; psnr: number; over3: number; max: number; at: string }
    > = {};
    (globalThis as { __labVmShot?: unknown }).__labVmShot = (
      gun: string,
      pose: string,
      name: string,
    ) => {
      const s = shots.get(`${gun}|${pose}|${name}`);
      if (!s) return [...shots.keys()];
      const [x0, y0, x1, y1] = s.box as [number, number, number, number];
      const w = x1 - x0 + 1,
        h = y1 - y0 + 1;
      let c = document.getElementById("lab-vm") as HTMLCanvasElement | null;
      if (!c) {
        c = document.createElement("canvas");
        c.id = "lab-vm";
        c.style.cssText =
          "position:fixed;left:0;top:0;z-index:99999;background:#3a4148;max-width:100vw;max-height:100vh";
        document.body.appendChild(c);
      }
      c.width = w * 2 + 8;
      c.height = h;
      const g = c.getContext("2d")!;
      for (const [k, px] of [s.a, s.b].entries()) {
        const im = g.createImageData(w, h);
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            // (The target's rows run bottom up.)
            const i = ((y0 + y) * W + x0 + x) * 4,
              o = ((h - 1 - y) * w + x) * 4;
            const al = Math.min(1, Math.max(0, px[i + 3]!));
            for (let ch = 0; ch < 3; ch++)
              im.data[o + ch] = shown(px[i + ch]!) * al + 0x40 * (1 - al);
            im.data[o + 3] = 255;
          }
        g.putImageData(im, k * (w + 8), 0);
      }
      return [w, h];
    };
    const result: Record<string, unknown> = {
      size: [W, H],
      tier: (arena().debug() as { tier?: unknown }).tier,
    };
    out.vmtex = result;
    result.keys = keyWorst;
    const { state, me } = inside();
    const guns = (globalThis as { __labVmGuns?: string[] }).__labVmGuns ?? ["ak47", "m4", "awp", "hunting", "mp5", "deagle", "spas12"]; // prettier-ignore
    for (const gun of guns) {
      const kit = state.seats[me]!.kit;
      kit.guns = [null, null, null];
      state.seats[me]!.kitVersion++;
      await wait(200);
      sim().giveGun!(gun, null, null);
      await wait(400);
      await hold(gun === "deagle" ? "Digit3" : "Digit1", 300);
      await wait(1800);
      const g: Record<string, unknown> = {};
      result[gun] = g;
      g.pictures = [...inUse()]
        .map(([t, u]) => {
          const im = t.image as { width?: number; height?: number } | null;
          return [
            (t.userData as { sharedKey?: string }).sharedKey ?? "own",
            [...u.slots]
              .map((x) => KIND[x])
              .filter((x, i, a) => a.indexOf(x) === i)
              .join("+"),
            `${im?.width ?? 0}x${im?.height ?? 0}`,
          ].join(" ");
        })
        .sort();
      const poses: Record<string, unknown> = {};
      g.poses = poses;
      await sample(gun, "idle", poses);
      mouse(2, true);
      await wait(700);
      await sample(gun, "aim", poses);
      mouse(2, false);
      await wait(500);
      sim().setMag?.(3);
      await wait(200);
      await hold("KeyR", 120);
      await wait(500);
      await sample(gun, "reload-a", poses);
      await wait(700);
      await sample(gun, "reload-b", poses);
      await wait(2600);
      mouse(0, true);
      await wait(160);
      await sample(gun, "fire", poses);
      mouse(0, false);
      await wait(500);
      key("ShiftLeft", true);
      key("KeyW", true);
      await wait(900);
      await sample(gun, "sprint", poses);
      key("KeyW", false);
      key("ShiftLeft", false);
      await wait(500);
      if (gun === "spas12") {
        await hold("KeyF", 120);
        await wait(900);
        await sample(gun, "inspect", poses);
        await wait(2500);
      }
      log(`vmtex ${gun}`);
    }
    rt.dispose();
  },
  /**
   * A long session (`__labSessionMin` minutes, 15 unless given): round the island's locations
   * again and again, a look and a sprint at each, with what the page holds noted every lap
   * (frame rate, script heap, textures, buffers and programs on the GPU). Does the game get
   * slower or keep growing as more of the island and more cosmetics have been seen?
   */
  async session() {
    const minutes = (globalThis as { __labSessionMin?: number }).__labSessionMin ?? 15;
    const laps: unknown[] = [];
    out.session = laps;
    const t0 = performance.now();
    const pois = inside().meta.pois;
    for (let lap = 0; performance.now() - t0 < minutes * 60_000; lap++) {
      const fps: number[] = [],
        gpu: number[] = [];
      for (const [i, p] of pois.entries()) {
        if (performance.now() - t0 >= minutes * 60_000) break;
        const at = await goTo(p.x, p.z);
        // A crowd in the kits by turns at every fourth location: cosmetics come and go.
        if (i % 4 === 0) {
          crowdRows(16, at.yaw);
          dress(WEARS[(lap + i / 4) % WEARS.length]!);
        } else crowdRows(0, at.yaw);
        const r = (await measure(`session|${lap}|${p.id}`, 3000, pan(-0.04, 1, at.yaw))) as {
          fps?: number;
          gpuMs?: number;
        };
        if (r.fps) fps.push(r.fps);
        if (r.gpuMs) gpu.push(r.gpuMs);
        delete (out.results as Record<string, unknown>)[`session|${lap}|${p.id}`];
      }
      const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1] ?? null;
      const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      laps.push({
        lap,
        minute: +((performance.now() - t0) / 60_000).toFixed(1),
        fps: median(fps),
        gpuMs: median(gpu),
        heapMB: memory ? Math.round(memory.usedJSHeapSize / 1048576) : null,
        ...snapshot(),
      });
    }
    crowdRows(0, 0);
  },
  /**
   * The brief's shared control places, the same on both GPUs, a minute each ("Record at least
   * 30–60 seconds per major benchmark scenario"): Crossroads, the Central Hospital, a dense
   * forest (Pine Ridge's densest stand) and a dense interior (the Superstore's floor). Half a
   * minute looking round, a quarter running, a quarter turning fast.
   */
  async controls() {
    const at: Record<string, At & { roof?: boolean }> = {
      crossroads: { x: PLACES.crossroads![0], z: PLACES.crossroads![1] },
      "central-hospital": densest("central-hospital") ?? { x: 2178, z: -1534 },
      "dense-forest": { x: -873, z: -2975 },
      "dense-interior": { x: PLACES.superstore![0], z: PLACES.superstore![1], roof: true },
    };
    for (const [name, p] of Object.entries(at)) {
      const s = await goTo(p.x, p.z, p.roof === true);
      await measure(`control|${name}|look`, 30000, pan(-0.04, 2, s.yaw));
      key("KeyW", true);
      key("ShiftLeft", true);
      await measure(`control|${name}|run`, 15000);
      key("KeyW", false);
      key("ShiftLeft", false);
      await measure(`control|${name}|spin`, 15000, pan(-0.04, 10, s.yaw));
    }
  },
  /**
   * Does a frame cost more the longer the page has been open? Nothing but standing in one
   * place (Downtown's middle, one view): `__labDriftMin` minutes (10 unless given), six
   * seconds measured out of every thirty. `out.drift` rows: [minute, FPS, script ms, of it the
   * update and three's render, GPU ms, heap MB, frames drawn so far].
   */
  async drift() {
    const minutes = (globalThis as { __labDriftMin?: number }).__labDriftMin ?? 10;
    const rows: unknown[] = [];
    out.drift = rows;
    const s = await goTo(...(PLACES.downtown as [number, number]));
    const t0 = performance.now();
    for (let k = 0; performance.now() - t0 < minutes * 60_000; k++) {
      const r = (await measure(`drift|${k}`, 6000, sweep(s.yaw, 0.6))) as Record<string, number>;
      delete (out.results as Record<string, unknown>)[`drift|${k}`];
      const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      rows.push([
        +((performance.now() - t0) / 60_000).toFixed(1),
        r.fps,
        r.scriptMs,
        r.updateMs,
        r.renderMs,
        r.gpuMs,
        memory ? Math.round(memory.usedJSHeapSize / 1048576) : null,
        L.__labRec.total,
      ]);
      await wait(24000);
    }
  },
  /** The vehicle audit's runs (2026-12-08): cars, the dirt bike and the aircraft. Asked by name. */
  async cars() {
    await vehicleSetup();
    await carRuns("sedan");
  },
  async bikes() {
    await vehicleSetup();
    await carRuns("bike");
  },
  async flying() {
    await vehicleSetup();
    await flightRuns();
  },
  /** The town routes alone, by car (what a frame that hitches there is spent on). */
  async towns() {
    await vehicleSetup();
    const r = runway();
    await driveFrom("sedan", ...onRunway(250), r.yaw);
    for (const [place, from] of ROUTES.filter(([p]) =>
      ["millhaven", "downtown", "crossroads"].includes(p),
    )) {
      const road = clearLine(roadFrom(from), spec("sedan").width / 2);
      const [sx, sz] = road[0]!,
        [nx, nz] = road[3]!;
      await driveFrom("sedan", sx, sz, yawTo(nx - sx, nz - sz));
      await wait(5000);
      await measure(`car-route-${place}`, 20000, autopilot(road, spec("sedan").maxSpeed));
      releaseAll();
    }
  },
  async vehicles() {
    await vehicleSetup();
    await carRuns("sedan");
    await carRuns("bike");
    await flightRuns();
  },
  async drive() {
    const { state, me } = inside();
    const b = state.seats[me]!.body;
    const cars = state.vehicles.filter((v) => !v.destroyed && v.kind !== "bike");
    if (!cars.length) return log("no vehicles (open the page with ?vehicles=1)");
    const near = cars.sort(
      (a, c) => Math.hypot(a.x - 1300, a.z - 420) - Math.hypot(c.x - 1300, c.z - 420),
    )[0]!;
    sim().place!(near.x + 2.6, near.z, undefined, near.y + 3);
    await wait(2000);
    inside().act({ act: "enter", id: near.id });
    await wait(1500);
    log(`drive: ${b.phase}, vehicle ${near.kind} at ${near.x.toFixed(0)},${near.z.toFixed(0)}`);
    key("KeyW", true);
    await measure("drive", 8000);
    key("KeyW", false);
    inside().act({ act: "exit" });
    await wait(1000);
  },
};

async function suite() {
  const t0 = L.__labT0;
  await window.sim.ready;
  out.simReadyMs = Math.round(performance.now() - t0);
  log("sim ready");
  // The first frame with the island drawn and the HUD up (the player's "in control").
  await waitFor(() => !!hud(), 120000);
  out.hudMs = Math.round(performance.now() - t0);
  const res = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
  out.load = {
    requests: res.length,
    transferMB: +(res.reduce((a, r) => a + (r.transferSize || 0), 0) / 1048576).toFixed(1),
    decodedMB: +(res.reduce((a, r) => a + (r.decodedBodySize || 0), 0) / 1048576).toFixed(1),
    cached: res.filter((r) => r.transferSize === 0 && r.decodedBodySize > 0).length,
  };
  const c = (
    arena().debug() as { renderer: { getContext(): WebGL2RenderingContext } }
  ).renderer.getContext();
  const dbg = c.getExtension("WEBGL_debug_renderer_info");
  out.env = {
    gpu: dbg ? c.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : "?",
    ua: navigator.userAgent,
    cores: navigator.hardwareConcurrency,
    memoryGB: (navigator as unknown as { deviceMemory?: number }).deviceMemory,
    dpr: devicePixelRatio,
    host: (globalThis as { __labSize?: number[] }).__labSize ?? [1536, 864],
    clock: (globalThis as { __labClock?: string }).__labClock ?? "display",
    // The vehicle audit's switches (patches.ts): every GL call timed, the pacer's motion mode.
    glt: (globalThis as { __labGlt?: boolean }).__labGlt === true,
    motion: (globalThis as { __labMotion?: boolean }).__labMotion !== false,
    // Whether the page's audio ran: a suspended context is another page to measure (patches.ts).
    audio: await (globalThis as unknown as { __labAudio: () => Promise<string> }).__labAudio(),
    ...snapshot(),
  };
  // The script's time in two halves: three's render calls, and the client's own update.
  (globalThis as unknown as { __labTimeRenders: (r: unknown) => void }).__labTimeRenders(
    (arena().debug() as { renderer: unknown }).renderer,
  );
  out.results = {};
  out.status = "running";
  invulnerable();
  setInterval(invulnerable, 1000);
  await wait(3000);
  // (The late game plays the match on for minutes: asked for by name.)
  // (And the audit's own scenarios: `__labPlan` names them.)
  const plan =
    L.__labPlan ??
    Object.keys(SCENARIOS).filter(
      (n) =>
        ![
          "late",
          "audit",
          "routes",
          "map",
          "cosmetics",
          "fpskins",
          "session",
          "controls",
          "drift",
          "stream",
          "vmtex",
          "cars",
          "bikes",
          "towns",
          "flying",
          "vehicles",
        ].includes(n),
    );
  for (const name of plan) {
    try {
      await SCENARIOS[name]!();
    } catch (e) {
      log(`${name} failed: ${String(e)}`);
    }
    if (deadNow()) log(`DEAD after ${name}: what follows is not your view`);
  }
  out.end = snapshot();
  out.status = "done";
  log("done");
}
L.labGame = {
  suite,
  measure,
  goTo,
  crowdHere,
  crowdRows,
  dress,
  texCensus,
  SCENARIOS,
  PLACES,
  // The audit's tools, for use from the page once the suite is done.
  stand,
  probe,
  motion,
  travel,
  parts,
  pick,
  breakdown,
  table,
  densest,
  mineAt,
  pan,
  sweep,
  snapshot,
  wait,
  key,
  hold,
  mouse,
  // The vehicle audit's (2026-12-08).
  matchActive,
  clearBots,
  driveFrom,
  myVehicle,
  myAircraft,
  hold2,
  releaseAll,
  autopilot,
  slalom,
  runway,
  onRunway,
  roadFrom,
  ROUTES,
  carRuns,
  flightRuns,
  flyPass,
  PASSES,
};
void suite().catch((e) => {
  out.status = `error: ${String(e)}`;
});
