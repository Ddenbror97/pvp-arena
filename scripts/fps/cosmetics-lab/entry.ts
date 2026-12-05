/**
 * Cosmetics lab for 1v1 and 5v5 (cosmetics performance audit, 2026-12-05): the real 1v1
 * renderer (renderer.ts) and Bomb Defusal renderer (bomb-renderer.ts), each fed by its match
 * simulation in the page, with character and weapon skins put on and changed on a script.
 * Every frame is timed (interval, the renderer's CPU time, GPU time where the browser gives
 * timer queries), with long tasks, draw counts and the JS heap. Not shipped.
 *
 *   node scripts/fps/cosmetics-lab/build.mjs <outDir>   → lab.js
 *
 * Run on a page of the deployed site without a content policy (the game's files are read from
 * its root), e.g. https://pvpspinarena.com/robots.txt: set `window.__labPlan` (["duel", "bomb"])
 * and import lab.js from a blob. Results: `window.__lab`.
 */
import { mountArena } from "../../../src/lib/fps/renderer";
import { createMatch, startMatch, stepMatch, TICK_MS } from "../../../src/lib/fps/simulation";
import { mountBombArena } from "../../../src/lib/fps/bomb/bomb-renderer";
import { createBombMatch, startBombMatch, stepBombMatch } from "../../../src/lib/fps/bomb/match";
import type { BombInput, BombMatchState } from "../../../src/lib/fps/bomb/rules";
import { BombReveal, bombViewFor } from "../../../src/lib/fps/bomb/snapshot";
import { bombMap } from "../../../src/lib/fps/bomb/maps";
import { traceWorld } from "../../../src/lib/fps/collision";
import { getMap } from "../../../src/lib/fps/maps/registry";
import { HANDLING } from "../../../src/lib/fps/handling";
import { startPerformanceSampler } from "../../../tests/e2e/helpers/fps-performance-sampler";
import { CHARACTER_SKIN_IDS, type CharacterSkinId } from "../../../src/lib/fps/character-skins";
import {
  WEAPON_SKIN_IDS,
  WEAPON_SKINS,
  type SkinnableGun,
  type WeaponSkinId,
} from "../../../src/lib/fps/weapon-skins";

type Row = Record<string, unknown>;
const L = window as unknown as {
  __labPlan?: string[];
  __lab?: { status: string; log: string[]; results: Record<string, Row>; gpu?: string };
};
const out = (L.__lab = { status: "loading", log: [] as string[], results: {} as Record<string, Row> });
const t0 = performance.now();
const log = (s: string) => out.log.push(`${((performance.now() - t0) / 1000).toFixed(1)}s ${s}`);
/** The same render size in both browsers, whatever their window (as the BR lab's __labSize). */
const HOST_CSS = "position:fixed;left:0;top:0;width:1536px;height:730px";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const CHAR: CharacterSkinId[] = CHARACTER_SKIN_IDS.filter((id) => id !== "default");
const ALL_GUNS: Partial<Record<SkinnableGun, WeaponSkinId>> = {};
for (const id of WEAPON_SKIN_IDS) {
  const gun = WEAPON_SKINS[id].gun as SkinnableGun;
  if (!ALL_GUNS[gun]) ALL_GUNS[gun] = id;
}
const KNIVES = WEAPON_SKIN_IDS.filter((id) => WEAPON_SKINS[id].gun === "karambit");
const gunsWith = (i: number): Partial<Record<SkinnableGun, WeaponSkinId>> => ({
  ...ALL_GUNS,
  karambit: KNIVES[i % KNIVES.length]!,
});
const heapMB = () =>
  ((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ??
    0) / 1048576;

type Diag = { calls: number; triangles: number; cpuMs: number; frameMs: number } & Record<
  string,
  unknown
>;
/** From (x, y, z), the yaw with the longest open line at eye height (up to 40 m), and its length. */
function openLine(p: { x: number; y: number; z: number }, map: Parameters<typeof traceWorld>[3]) {
  let best = 0,
    far = -1;
  for (let i = 0; i < 72; i++) {
    const yaw = (i / 72) * Math.PI * 2 - Math.PI;
    const hit = traceWorld(
      { x: p.x, y: p.y + 1.5, z: p.z },
      { x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) },
      40,
      map,
    );
    const d = hit?.distance ?? 40;
    if (d > far) {
      far = d;
      best = yaw;
    }
  }
  return { yaw: best, far };
}
/** Turn your own view by `delta` radians, as the mouse would (the client owns your yaw). */
const turnView = (delta: number) => {
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  document.dispatchEvent(new MouseEvent("mousemove", { movementX: -delta / HANDLING.sensitivity }));
};
/** Pretend the pointer is captured and the page focused, so the renderer reads the mouse. */
const capture = (canvas: HTMLCanvasElement) => {
  Object.defineProperty(document, "pointerLockElement", { configurable: true, get: () => canvas });
  document.hasFocus = () => true;
};
/** Your view sweeps ±0.5 rad around where it looks now, ~2 s a cycle. */
const sweepView = () => {
  let phase = 0;
  return setInterval(() => {
    phase += 0.05;
    turnView(Math.cos(phase) * 0.025);
  }, 16);
};
/** One measured window: every frame's interval, CPU and GPU time, long tasks, counts. */
async function measure(
  name: string,
  ms: number,
  canvas: HTMLCanvasElement,
  diag: () => Diag,
  each?: (elapsedMs: number) => void,
) {
  log(`measure ${name}`);
  const longs: number[] = [];
  const po = new PerformanceObserver((l) => {
    for (const e of l.getEntries()) longs.push(e.duration);
  });
  try {
    po.observe({ type: "longtask" });
  } catch {
    /* no long tasks API */
  }
  const sampler = startPerformanceSampler(canvas, diag as never);
  const intervals: number[] = [],
    cpu: number[] = [];
  let last = 0,
    calls = 0,
    tris = 0,
    seen = 0,
    seenFrames = 0,
    actorsMax = 0,
    prev: Diag | null = null;
  // Slow frames (> 40 ms) and what was new on them: shader programs, textures, geometries.
  const slow: string[] = [];
  let heapMin = Infinity,
    heapMax = 0;
  const began = performance.now();
  let raf = 0;
  const tick = (ts: number) => {
    const d = diag();
    if (last) {
      intervals.push(ts - last);
      cpu.push(d.cpuMs);
      if (ts - last > 40 && prev && slow.length < 12)
        slow.push(
          `${Math.round(ts - last)}ms cpu${Math.round(d.cpuMs)} prog+${Number(d["programs"]) - Number(prev["programs"])} tex+${Number(d["textures"]) - Number(prev["textures"])} geo+${Number(d["geometries"]) - Number(prev["geometries"])}`,
        );
    }
    prev = d;
    last = ts;
    calls = Math.max(calls, d.calls);
    tris = Math.max(tris, d.triangles);
    // Is the other player drawn (1v1) / how many players are (5v5): the skins must be seen.
    if (typeof d["opponentVisible"] === "boolean") {
      seenFrames++;
      if (d["opponentVisible"]) seen++;
    }
    if (typeof d["visibleActors"] === "number")
      actorsMax = Math.max(actorsMax, d["visibleActors"] as number);
    const h = heapMB();
    heapMin = Math.min(heapMin, h);
    heapMax = Math.max(heapMax, h);
    each?.(performance.now() - began);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  await sleep(ms);
  cancelAnimationFrame(raf);
  const rep = sampler.report();
  sampler.stop();
  po.disconnect();
  const sorted = [...intervals].sort((a, b) => b - a);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  const worst = (f: number) => 1000 / mean(sorted.slice(0, Math.max(1, Math.round(sorted.length * f))));
  const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * (1 - p)))] ?? 0;
  const cs = [...cpu].sort((a, b) => b - a);
  const d = diag();
  const row: Row = {
    seconds: +(ms / 1000).toFixed(1),
    fps: +(1000 / mean(intervals)).toFixed(1),
    low1: +worst(0.01).toFixed(1),
    medianMs: +pct(0.5).toFixed(1),
    p99Ms: +pct(0.99).toFixed(1),
    maxMs: +(sorted[0] ?? 0).toFixed(1),
    over50: sorted.filter((v) => v > 50).length,
    cpuP95: +(cs[Math.floor(cs.length * 0.05)] ?? 0).toFixed(1),
    cpuMax: +(cs[0] ?? 0).toFixed(1),
    gpuP95: rep.gpuP95,
    gpuSamples: rep.gpuSamples,
    calls,
    mtris: +(tris / 1e6).toFixed(2),
    textures: d["textures"],
    geometries: d["geometries"],
    programs: d["programs"],
    opponentShownPct: seenFrames ? Math.round((100 * seen) / seenFrames) : undefined,
    actorsMax: actorsMax || undefined,
    slow: slow.join(" | "),
    longTasks: longs.length,
    longTaskMs: Math.round(longs.reduce((a, b) => a + b, 0)),
    longTaskMax: Math.round(Math.max(0, ...longs)),
    heapMinMB: Math.round(heapMin),
    heapMaxMB: Math.round(heapMax),
    visible: document.visibilityState === "visible",
  };
  out.results[name] = row;
  return row;
}

// ------------------------------------------------------------------ 1v1
type DuelSkins = { skins?: Record<"A" | "B", CharacterSkinId>; wskins?: Record<"A" | "B", ReturnType<typeof gunsWith>> };
async function duelMount(tag: string, initial: DuelSkins, script: (m: DuelMount) => Promise<void>) {
  const host = document.createElement("div");
  host.style.cssText = HOST_CSS;
  document.body.appendChild(host);
  const now0 = Date.now();
  const state = createMatch({ A: "lab-a", B: "lab-b" }, 5, now0 - 3000, undefined, "dustfront");
  startMatch(state, now0 - 3000);
  stepMatch(state, {}, now0, TICK_MS);
  const s = state as unknown as DuelSkins;
  Object.assign(s, initial);
  const mountedAt = performance.now();
  const controls = mountArena(host, () => {}, () => {}, undefined, undefined, { mapId: "dustfront" });
  state.server.lastStepAt = Date.now();
  state.phaseEndsAt = Date.now() + 3_600_000;
  // B stands up to 8 m from A along A's longest open line; A sweeps its view across B (±0.6 rad).
  const a = state.players.A,
    b = state.players.B;
  const line = openLine(a, getMap("dustfront"));
  const d = Math.max(3, Math.min(8, line.far - 1));
  b.x = a.x - Math.sin(line.yaw) * d;
  b.z = a.z - Math.cos(line.yaw) * d;
  b.y = a.y;
  b.yaw = line.yaw + Math.PI;
  const face = line.yaw;
  log(`duel ${tag}: B at ${d.toFixed(1)} m (open ${line.far.toFixed(1)} m)`);
  const push = () =>
    controls.snapshot(
      {
        state: structuredClone(state),
        serverNow: Date.now(),
        poseAt: state.server.lastStepAt,
        settled: false,
        settlementPending: false,
      },
      "A",
    );
  let seq = 0;
  const timer = setInterval(() => {
    const t = Date.now();
    if (t - state.server.lastStepAt < 34) return;
    const input = {
      v: 1,
      type: "input",
      combatVersion: 2,
      seq: ++seq,
      round: state.round,
      forward: 0,
      strafe: 0,
      yaw: face,
      pitch: 0,
      weapon: "rifle",
      fire: false,
      reload: false,
      jump: false,
      sprint: false,
      walk: false,
      crouch: false,
    } as never;
    stepMatch(state, { A: input }, state.server.lastStepAt + 34, TICK_MS);
    state.phaseEndsAt = Date.now() + 3_600_000;
    state.players.B.hp = state.players.A.hp = 100;
    push();
  }, 8);
  push();
  await controls.ready;
  const canvas = host.querySelector("canvas")!;
  (window as unknown as { __duel: unknown }).__duel = { controls, state };
  capture(canvas);
  turnView(face - ((controls.diagnostics().camera as number[])[3] ?? 0));
  const sweep = sweepView();
  log(`duel ${tag} ready in ${Math.round(performance.now() - mountedAt)} ms`);
  await script({
    canvas,
    diag: () => controls.diagnostics() as unknown as Diag,
    set: (next) => Object.assign(s, next),
    clear: () => {
      delete s.skins;
      delete s.wskins;
    },
  });
  clearInterval(sweep);
  clearInterval(timer);
  controls.dispose();
  host.remove();
  await sleep(1500);
}
type DuelMount = {
  canvas: HTMLCanvasElement;
  diag: () => Diag;
  set: (next: DuelSkins) => void;
  clear: () => void;
};

async function duel() {
  const both = (i: number) => ({ A: CHAR[i % CHAR.length]!, B: CHAR[(i + 5) % CHAR.length]! });
  const guns = { A: gunsWith(0), B: gunsWith(1) };
  // Warm the caches (HTTP, decoders): not measured.
  await duelMount("warm", {}, async () => sleep(4000));
  // A match that starts with both players skinned vs one without: the first seconds of play.
  await duelMount("start-none", {}, async (m) => {
    await measure("duel-start-none", 5000, m.canvas, m.diag);
  });
  await duelMount("start-combined", { skins: both(0), wskins: guns }, async (m) => {
    await measure("duel-start-combined", 5000, m.canvas, m.diag);
  });
  await duelMount("main", {}, async (m) => {
    await sleep(2000);
    await measure("duel-none", 8000, m.canvas, m.diag);
    m.set({ wskins: guns });
    await measure("duel-first-weapon", 4000, m.canvas, m.diag);
    await measure("duel-weapon", 8000, m.canvas, m.diag);
    m.set({ skins: both(2) });
    await measure("duel-first-character", 4000, m.canvas, m.diag);
    await measure("duel-combined", 8000, m.canvas, m.diag);
    // Half time: the sides swap, each character puts on the other player's (loaded) skin.
    const now = both(2);
    m.set({ skins: { A: now.B, B: now.A } });
    await measure("duel-side-swap", 4000, m.canvas, m.diag);
    // Repeated switching: both players' skins change every 400 ms.
    let turn = 3,
      lastAt = 0;
    await measure("duel-switch", 12000, m.canvas, m.diag, (el) => {
      if (el - lastAt < 400) return;
      lastAt = el;
      m.set({ skins: both(turn++) });
    });
    await sleep(2000);
    await measure("duel-after-switch", 8000, m.canvas, m.diag);
    m.clear();
    await sleep(2000);
    await measure("duel-none-again", 8000, m.canvas, m.diag);
  });
}

// ------------------------------------------------------------------ 5v5
async function bombMount(
  tag: string,
  skinned: boolean,
  script: (m: BombMount) => Promise<void>,
  /** Measured from the moment the match is ready (freeze time, then everyone in view). */
  startName?: string,
) {
  const host = document.createElement("div");
  host.style.cssText = HOST_CSS;
  document.body.appendChild(host);
  const me = 0;
  const queue: BombInput[] = [];
  const controls = mountBombArena(
    host,
    (input) => {
      queue.push(input);
      while (queue.length > 8) queue.shift();
    },
    () => {},
    {},
    "sandgate",
  );
  const canvas = host.querySelector("canvas")!;
  capture(canvas);
  const slots = Array.from({ length: 10 }, (_, i) => ({ id: `p${i}`, name: i ? `BOT ${i}` : "You", bot: i !== me }));
  const now = Date.now();
  const state: BombMatchState = createBombMatch(slots, now, 7, "sandgate");
  startBombMatch(state, now);
  state.phaseEndsAt = Date.now();
  const dress = (turn: number, kind: "none" | "weapon" | "character" | "combined") => {
    state.players.forEach((p, i) => {
      const q = p as unknown as { skin?: CharacterSkinId; wskins?: ReturnType<typeof gunsWith> };
      if (kind === "character" || kind === "combined") q.skin = CHAR[(i + turn) % CHAR.length];
      else delete q.skin;
      if (kind === "weapon" || kind === "combined") q.wskins = gunsWith(i + turn);
      else delete q.wskins;
    });
  };
  if (skinned) dress(0, "combined");
  const reveal = new BombReveal();
  // Everyone stands still in front of you along your longest open line of sight.
  let placed = false;
  const place = () => {
    const m = state.players[me]!;
    const { yaw: best, far } = openLine(m, bombMap(state.mapId).map);
    const reach = Math.min(far - 1, 22);
    state.players.forEach((p, i) => {
      if (i === me) return;
      const along = 4 + ((i - 1) / 8) * (reach - 4),
        side = ((i % 3) - 1) * 1.4;
      p.x = m.x - Math.sin(best) * along + Math.cos(best) * side;
      p.z = m.z - Math.cos(best) * along - Math.sin(best) * side;
      p.y = m.y;
      p.yaw = best + Math.PI;
    });
    // Your view turned onto the line, as a mouse would (the client owns your yaw).
    turnView(best - m.yaw);
    placed = true;
    log(`bomb placed along ${far.toFixed(1)} m`);
  };
  const step = setInterval(() => {
    const t = Date.now();
    const inputs: Record<number, BombInput> = {};
    const mine = queue.shift();
    if (mine) inputs[me] = mine;
    stepBombMatch(state, inputs, t);
    if (state.phase === "live" && !placed) place();
    state.roundEndsAt = Date.now() + 3_600_000;
    for (const p of state.players) p.hp = 100;
    controls.snapshot(bombViewFor(state, me, null, reveal, t));
  }, 34);
  await controls.ready;
  log(`bomb ${tag} ready`);
  const sweep = sweepView();
  const diag = () => controls.diagnostics() as unknown as Diag;
  if (startName) await measure(startName, 10000, canvas, diag);
  for (let i = 0; i < 100 && !placed; i++) await sleep(100);
  await script({ canvas, diag, dress });
  clearInterval(sweep);
  clearInterval(step);
  controls.dispose();
  host.remove();
  await sleep(1500);
}
type BombMount = {
  canvas: HTMLCanvasElement;
  diag: () => Diag;
  dress: (turn: number, kind: "none" | "weapon" | "character" | "combined") => void;
};

async function bomb() {
  await bombMount("warm", false, async () => sleep(4000));
  await bombMount("start-none", false, async () => {}, "bomb-start-none");
  await bombMount("start-combined", true, async () => {}, "bomb-start-combined");
  await bombMount("main", false, async (m) => {
    await sleep(2000);
    await measure("bomb-none", 8000, m.canvas, m.diag);
    m.dress(0, "weapon");
    await measure("bomb-first-weapon", 4000, m.canvas, m.diag);
    await measure("bomb-weapon", 8000, m.canvas, m.diag);
    m.dress(0, "combined");
    await measure("bomb-first-character", 4000, m.canvas, m.diag);
    await measure("bomb-combined", 8000, m.canvas, m.diag);
    // Half time in 5v5: everyone changes side and model; here each body takes the next skin.
    m.dress(1, "combined");
    await measure("bomb-side-swap", 4000, m.canvas, m.diag);
    let turn = 2,
      lastAt = 0;
    await measure("bomb-switch", 12000, m.canvas, m.diag, (el) => {
      if (el - lastAt < 400) return;
      lastAt = el;
      m.dress(turn++, "combined");
    });
    await sleep(2000);
    await measure("bomb-after-switch", 8000, m.canvas, m.diag);
    m.dress(0, "none");
    await sleep(2000);
    await measure("bomb-none-again", 8000, m.canvas, m.diag);
  });
}

/** What the 1v1 start's freeze is made of: each part of the cosmetics alone at match start. */
async function duelParts() {
  const guns = { A: gunsWith(0), B: gunsWith(1) };
  await duelMount("warm", {}, async () => sleep(4000));
  const parts: [string, DuelSkins][] = [
    ["duel-start-own-skin", { skins: { A: CHAR[3]!, B: "default" } as never }],
    ["duel-start-opponent-skin", { skins: { A: "default", B: CHAR[4]! } as never }],
    ["duel-start-weapons", { wskins: guns }],
    ["duel-start-none-2", {}],
    ["duel-start-combined-2", { skins: { A: CHAR[3]!, B: CHAR[4]! } as never, wskins: guns }],
  ];
  for (const [name, skins] of parts)
    await duelMount(name, skins, async (m) => {
      await measure(name, 5000, m.canvas, m.diag);
    });
}

async function suite() {
  const gl = document.createElement("canvas").getContext("webgl2");
  const dbg = gl?.getExtension("WEBGL_debug_renderer_info");
  out.gpu = dbg ? String(gl!.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : "unknown";
  out.status = "running";
  for (const part of L.__labPlan ?? ["duel", "bomb"]) {
    if (part === "duel") await duel();
    if (part === "bomb") await bomb();
    if (part === "duelParts") await duelParts();
  }
  out.status = "done";
  log("done");
}
void suite().catch((e: unknown) => {
  out.status = `error: ${String(e)}`;
  log(String((e as Error)?.stack ?? e));
});
