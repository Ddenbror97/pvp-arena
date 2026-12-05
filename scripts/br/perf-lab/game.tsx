/**
 * Perf lab, game bench: the real BR client (br-arena.ts with its React HUD, through
 * scripts/br/client-sim/ui.tsx) against the shared match run in the page, driven through a
 * fixed scenario list while patches.ts records every displayed frame.
 *
 * Set before importing (see lab.md): `__labTier` (low | balanced | standard; else the game
 * detects it), `__labSize` ([w, h] CSS px of the game's area), `__labPlan` (scenario names;
 * default: all). Open the page with `?loot=1&vehicles=1&immortal=1`. Results: `window.__lab`.
 */
import "./patches";
import "../client-sim/ui";
import { ITEMS } from "@/lib/fps/br/items";
import { pickUp } from "@/lib/fps/br/inventory";
import { MINE_PORTALS, MINE_TUNNELS, tunnelLine } from "@/lib/fps/br/mine-layout";
import { CELL_SIZE, CELLS, cellTrees, TREE_STRIDE } from "@/lib/fps/br/vegetation";
import { WORLD_HALF } from "@/lib/fps/br/world";
import { CHARACTER_SKIN_IDS } from "@/lib/fps/character-skins";
import { WEAPON_SKIN_IDS, WEAPON_SKINS } from "@/lib/fps/weapon-skins";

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

/** Records `ms` of play while `during(progress)` steers (look, keys). */
async function measure(name: string, ms: number, during?: (p: number) => void) {
  log(`measure ${name} (${phase()})`);
  const rec = L.__labRec;
  const before = rec.total;
  const gl0 = glTotals();
  rec.start();
  const t0 = performance.now();
  while (performance.now() - t0 < ms) {
    during?.((performance.now() - t0) / ms);
    await wait(16);
  }
  const r = rec.stop();
  const gl1 = glTotals();
  const result = {
    ...r,
    ...snapshot(),
    framesSeen: rec.total - before,
    // Shader programs linked while measuring (a stall in play), and what went up to the GPU:
    // [uploads, MB] a second.
    links: gl1.programs - gl0.programs,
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

/** The results as rows of text (one line each), for reading out of the page. */
const COLS = [
  "fps", "low1", "low01", "medianMs", "p99Ms", "maxMs", "sdMs", "uneven", "scriptMs", "scriptP99",
  "gpuMs", "gpuP95", "drawCalls", "multiDraws", "mtris", "over33", "over50", "longTasks",
  "longTaskMax", "heapMaxMB", "serverMsPerSec",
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

// ── Cosmetics audit (2026-12-05): weapon skins, character skins and backpack skins on a crowd
// in Downtown, against the same crowd as issued; switching; a long run. ─────────────────────

type CosmeticMode = "none" | "weapon" | "character" | "backpack" | "combined";
const PACK_SKINS = ["molten_core", "cosmic_infinity", "rgb_hyperdrive"] as const;
const CHAR_SKINS = CHARACTER_SKIN_IDS.filter((id) => id !== "default");
const GUN_SKIN: Record<string, string> = {};
for (const id of WEAPON_SKIN_IDS) {
  const gun = WEAPON_SKINS[id].gun;
  if (!GUN_SKIN[gun]) GUN_SKIN[gun] = id;
}
const KNIVES = WEAPON_SKIN_IDS.filter((id) => WEAPON_SKINS[id].gun === "karambit");
/**
 * Dress the crowd (the seats crowdHere stood in front of you): every one wears a backpack of
 * level 1–3 in turn (so the packs' geometry is the same in every mode), and in `mode` its
 * cosmetics, shifted by `turn` (repeated switching: each turn a seat wears the next one).
 */
function dress(mode: CosmeticMode, turn = 0) {
  const { state, me, other } = inside();
  const b = state.seats[me]!.body;
  let k = 0;
  for (const s of state.seats) {
    if (s.seat === me || s.seat === other || s.bot !== false) continue;
    if (Math.hypot(s.body.x - b.x, s.body.z - b.z) > 80) continue;
    const i = k++ + turn;
    const kit = s.kit as { backpack: string | null; guns: Array<{ item: string; skin?: string } | null> };
    kit.backpack = `backpack-${(k % 3) + 1}`;
    const weapon = mode === "weapon" || mode === "combined";
    const wskins: Record<string, string> = {};
    if (weapon) {
      for (const g of kit.guns) {
        if (!g) continue;
        const skin = GUN_SKIN[g.item];
        if (skin) {
          g.skin = skin;
          wskins[g.item] = skin;
        }
      }
      wskins.karambit = KNIVES[i % KNIVES.length]!;
    } else for (const g of kit.guns) if (g) delete g.skin;
    const t = s as unknown as { skin?: string; pack?: string; wskins?: Record<string, string> };
    if (weapon) t.wskins = wskins;
    else delete t.wskins;
    if (mode === "character" || mode === "combined") t.skin = CHAR_SKINS[i % CHAR_SKINS.length];
    else delete t.skin;
    if (mode === "backpack" || mode === "combined") t.pack = PACK_SKINS[i % PACK_SKINS.length];
    else delete t.pack;
    s.kitVersion++;
  }
  return k;
}
/** Your own cosmetics in `mode` (your gun, knife, backpack and outfit). */
function dressMe(mode: CosmeticMode) {
  const a = arena() as unknown as {
    setOwnPack(p: unknown): void;
    setOwnSkin(p: unknown): void;
    setOwnKnife(p: unknown): void;
  };
  const { state, me } = inside();
  const s = state.seats[me]! as unknown as {
    kit: { backpack: string | null; guns: Array<{ item: string; skin?: string } | null> };
    kitVersion: number;
    skin?: string;
    pack?: string;
  };
  s.kit.backpack = "backpack-3";
  const weapon = mode === "weapon" || mode === "combined";
  for (const g of s.kit.guns) if (g) weapon && GUN_SKIN[g.item] ? (g.skin = GUN_SKIN[g.item]) : delete g.skin;
  a.setOwnKnife(weapon ? KNIVES[0] : null);
  const pack = mode === "backpack" || mode === "combined" ? "rgb_hyperdrive" : "default";
  a.setOwnPack(pack);
  s.pack = pack === "default" ? undefined : pack;
  const skin = mode === "character" || mode === "combined" ? "the_champion" : "default";
  a.setOwnSkin(skin);
  s.skin = skin === "default" ? undefined : skin;
  s.kitVersion++;
}
/** Character outfits worn now (one "skin-outfit" mesh per worn skin, whatever its LOD). */
const outfits = () => {
  let n = 0;
  (
    arena().debug() as unknown as { scene: { traverse(f: (o: { name: string }) => void): void } }
  ).scene.traverse((o) => {
    if (o.name === "skin-outfit") n++;
  });
  return n;
};
const heapMB = () =>
  +(((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 1048576).toFixed(1);
const COSMETIC_MODES: CosmeticMode[] = ["none", "weapon", "character", "backpack", "combined"];
async function cosmeticsRound(at: { yaw: number }, n: number, ms: number, tag = "") {
  for (const mode of COSMETIC_MODES) {
    crowdHere(n, at.yaw);
    dress(mode);
    dressMe(mode);
    // (Models and textures on first sight load here, as in a match: measured apart in `first`.)
    await wait(3500);
    const r = await measure(`cos-${n}-${mode}${tag}`, ms, sweep(at.yaw, 1.4));
    Object.assign(r as Record<string, unknown>, { heapMB: heapMB(), mode, crowd: n, outfits: outfits() });
  }
}

const SCENARIOS: Record<string, () => Promise<void>> = {
  /** Cosmetics audit: the first sight of each set, then crowds of 10 / 25 / 40 in each mode. */
  async cosmetics() {
    const at = await goTo(...(PLACES.downtown as [number, number]));
    sim().giveGun!("ak47", "sight-red", null);
    await wait(1500);
    await hold("Digit1", 300);
    // First sight: the moment a crowd in each set comes into view (loading, shader links).
    for (const mode of COSMETIC_MODES) {
      crowdHere(25, at.yaw);
      dress(mode);
      dressMe(mode);
      const r = await measure(`cos-first-${mode}`, 3000, sweep(at.yaw, 1.4));
      Object.assign(r as Record<string, unknown>, { heapMB: heapMB(), mode, crowd: 25, outfits: outfits() });
    }
    await cosmeticsRound(at, 10, 6000);
    await cosmeticsRound(at, 25, 8000);
    await cosmeticsRound(at, 40, 8000);
    // Again, to see whether a baseline drifted (warmer caches, a slower GPU as it heats).
    crowdHere(25, at.yaw);
    dress("none");
    dressMe("none");
    await wait(3000);
    Object.assign(
      (await measure("cos-25-none-again", 8000, sweep(at.yaw, 1.4))) as Record<string, unknown>,
      { heapMB: heapMB() },
    );
  },
  /** Repeated switching: every 400 ms every seat of a 25-crowd wears the next set. */
  async cosmeticsSwitch() {
    const at = await goTo(...(PLACES.downtown as [number, number]));
    crowdHere(25, at.yaw);
    dress("combined");
    await wait(3000);
    const h0 = heapMB();
    let turn = 0,
      last = 0;
    const r = await measure("cos-switch-25", 20000, (p) => {
      sweep(at.yaw, 1.4)(p);
      const now = performance.now();
      if (now - last < 400) return;
      last = now;
      turn++;
      dress(COSMETIC_MODES[turn % COSMETIC_MODES.length]!, turn);
      dressMe(COSMETIC_MODES[turn % COSMETIC_MODES.length]!);
    });
    Object.assign(r as Record<string, unknown>, { heapStartMB: h0, heapMB: heapMB(), turns: turn, outfits: outfits() });
    // Settled after switching: the same set as before it (memory left behind?).
    dress("combined", 0);
    dressMe("combined");
    await wait(4000);
    Object.assign(
      (await measure("cos-after-switch-25", 8000, sweep(at.yaw, 1.4))) as Record<string, unknown>,
      { heapMB: heapMB() },
    );
  },
  /** Stress over time: 40 in the combined set for three minutes, measured in 30 s parts. */
  async cosmeticsLong() {
    const at = await goTo(...(PLACES.downtown as [number, number]));
    crowdHere(40, at.yaw);
    dress("combined");
    dressMe("combined");
    await wait(3000);
    for (let i = 0; i < 6; i++) {
      const r = await measure(`cos-long-40-${i}`, 30000, pan(-0.04, 1, at.yaw));
      Object.assign(r as Record<string, unknown>, { heapMB: heapMB(), outfits: outfits() });
    }
  },
  async warmup() {
    await measure("warmup-airfield", 8000, pan(-0.05, 0.5));
  },
  async plane() {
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
    ...snapshot(),
  };
  out.results = {};
  out.status = "running";
  invulnerable();
  setInterval(invulnerable, 1000);
  await wait(3000);
  // (The late game plays the match on for minutes: asked for by name.)
  // (And the audit's own scenarios: `__labPlan` names them.)
  const plan =
    L.__labPlan ?? Object.keys(SCENARIOS).filter((n) => !["late", "audit", "routes"].includes(n));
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
};
void suite().catch((e) => {
  out.status = `error: ${String(e)}`;
});
