/**
 * The countryside's rail fences break (owner, 2026-11-29: "Countryside rail fences. Should they
 * get collision too? no those can be breakable with shots and vichele can drive over there"):
 * the farm paddocks' rail fences (layout.ts paddock, kit fence-rail) still stop nobody and no
 * shot (a 1.2 m fence would trap players who jump 0.9 m), and now a section goes when a bullet
 * or a thrown grenade passes through it, a blast reaches it, a knife swing crosses it or a
 * vehicle drives into it, for everyone (a byte per section per match, like the panes).
 *
 * A fence line has health (owner, 2026-12-08: "make it easier to break the fence ... keep it
 * simple. like 10 round of bullets break it"). A hit took out the one 2.2 m section it crossed
 * and nothing else, so fire held on one spot went through the gap it had made and the fence
 * stood. Now every bullet, knife swing or thrown grenade that crosses a line counts as a hit
 * on it, through a standing section or a gap, and a blast as FENCE_BLAST_HITS: at FENCE_HITS
 * what is left of the line falls. A line is one straight run of joined sections (a paddock's
 * side between two gates: 4 to 20 sections, 80 on the island of 2026-12-08). A vehicle still
 * breaks only what it drives into.
 *
 * The section list is a deterministic function of the layout (server, client and tests agree);
 * which sections are broken is per match. Shared gameplay module: no three.js.
 */
import type { Placement } from "./layout";
import type { StaticWorld } from "./static-world";

/** The breakable fence models: model-space box (x0, y0, z0, x1, y1, z1) of one section. */
export const FENCE_BOXES: Record<string, readonly number[]> = {
  // fence-rail.lod0.glb: ±1.083 along x, 0–1.2 m up, its rails ±0.024 (a hand's width each way
  // for the rays that graze it).
  "fence-rail": [-1.085, 0, -0.1, 1.085, 1.2, 0.1],
};

export type FenceSet = {
  count: number;
  /** Six per section: its world box x0, y0, z0, x1, y1, z1. */
  boxes: Float32Array;
  /** Per section: its layout index (the props renderer hides that placement). */
  placement: Int32Array;
  /** The CELL cells holding sections: cell key → section ids, ascending. */
  cells: Map<number, number[]>;
  /** Per section: the line it is part of (FENCE_HITS). */
  line: Int32Array;
  /** Per line: its sections, ascending. */
  lines: number[][];
};

/** The hits that bring a whole fence line down (a hit: a bullet, a knife swing, a thrown grenade). */
export const FENCE_HITS = 10;
/** What an HE grenade's blast counts for on each line it reaches. */
export const FENCE_BLAST_HITS = 5;
/** Paths this short from one point in one tick are one hit (a knife swing is several rays). */
const SWING_REACH = 3;

/** (16 m: a paddock's side is 44 m, its sections 2.2 m apart.) */
const CELL = 16;
const cellOf = (v: number) => Math.floor(v / CELL);
const cellKey = (c: number, r: number) => (r + 2048) * 4096 + c + 2048;

/** The island's breakable fences (the same layout → the same sections, the same ids). */
export function islandFences(layout: readonly Placement[]): FenceSet {
  const at: number[] = [];
  for (let i = 0; i < layout.length; i++) if (FENCE_BOXES[layout[i]!.model]) at.push(i);
  const boxes = new Float32Array(at.length * 6),
    placement = new Int32Array(at.length);
  const cells = new Map<number, number[]>();
  at.forEach((i, id) => {
    const p = layout[i]!;
    const [x0, y0, z0, x1, y1, z1] = FENCE_BOXES[p.model]!;
    // Quarter turns (three.js rotation.y = turn · π/2): odd turns swap the axes.
    const odd = (p.turn & 1) === 1;
    const o = id * 6;
    boxes[o] = p.x + (odd ? z0! : x0!);
    boxes[o + 1] = p.y + y0!;
    boxes[o + 2] = p.z + (odd ? x0! : z0!);
    boxes[o + 3] = p.x + (odd ? z1! : x1!);
    boxes[o + 4] = p.y + y1!;
    boxes[o + 5] = p.z + (odd ? x1! : z1!);
    placement[id] = i;
    for (let r = cellOf(boxes[o + 2]!); r <= cellOf(boxes[o + 5]!); r++)
      for (let c = cellOf(boxes[o]!); c <= cellOf(boxes[o + 3]!); c++) {
        const k = cellKey(c, r);
        const list = cells.get(k);
        if (list) list.push(id);
        else cells.set(k, [id]);
      }
  });
  // The lines: sections end to end along one axis (2.13 to 2.2 m apart, on one line across).
  const line = new Int32Array(at.length).fill(-1);
  const lines: number[][] = [];
  const rows = new Map<string, number[]>();
  const alongX = (id: number) =>
    boxes[id * 6 + 3]! - boxes[id * 6]! > boxes[id * 6 + 5]! - boxes[id * 6 + 2]!;
  const mid = (id: number, k: 0 | 2) => (boxes[id * 6 + k]! + boxes[id * 6 + k + 3]!) / 2;
  for (let id = 0; id < at.length; id++) {
    const x = alongX(id);
    const key = `${x ? "x" : "z"}:${Math.round(mid(id, x ? 2 : 0) * 2)}`;
    const row = rows.get(key);
    if (row) row.push(id);
    else rows.set(key, [id]);
  }
  for (const row of rows.values()) {
    const k = alongX(row[0]!) ? 0 : 2;
    row.sort((a, b) => mid(a, k) - mid(b, k));
    let last = -Infinity;
    for (const id of row) {
      if (mid(id, k) - last > 3) lines.push([]);
      last = mid(id, k);
      line[id] = lines.length - 1;
      lines.at(-1)!.push(id);
    }
  }
  for (const l of lines) l.sort((a, b) => a - b);
  return { count: at.length, boxes, placement, cells, line, lines };
}

/** Calls `fn` once for each section in a cell the rectangle touches (a section may repeat). */
function forEachFence(
  set: FenceSet,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  fn: (id: number) => void,
) {
  if (!set.count) return;
  for (let r = cellOf(z0); r <= cellOf(z1); r++)
    for (let c = cellOf(x0); c <= cellOf(x1); c++) {
      const list = set.cells.get(cellKey(c, r));
      if (list) for (const id of list) fn(id);
    }
}

/** Ray (origin, unit dir) against section `id`'s box: the entry distance, or Infinity. */
function rayBox(
  b: Float32Array,
  id: number,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
) {
  let t0 = 0,
    t1 = Infinity;
  const o = [ox, oy, oz],
    d = [dx, dy, dz];
  for (let k = 0; k < 3; k++) {
    const lo = b[id * 6 + k]!,
      hi = b[id * 6 + k + 3]!;
    if (Math.abs(d[k]!) < 1e-9) {
      if (o[k]! < lo || o[k]! > hi) return Infinity;
      continue;
    }
    let a = (lo - o[k]!) / d[k]!,
      c = (hi - o[k]!) / d[k]!;
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, c);
    if (t0 > t1) return Infinity;
  }
  return t0;
}

/** The whole sections a ray (origin, unit dir) crosses within `length`. */
export function fencesOnRay(
  set: FenceSet,
  broken: Uint8Array,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  length: number,
  out: number[] = [],
) {
  out.length = 0;
  if (!set.count || !(length > 0)) return out;
  // Walk the cells along the ray (a sniper's shot crosses a few hundred metres of them).
  const steps = Math.max(1, Math.ceil(length / CELL));
  for (let i = 0; i < steps; i++) {
    const a = (length * i) / steps,
      b = (length * (i + 1)) / steps;
    const x0 = ox + dx * a,
      x1 = ox + dx * b,
      z0 = oz + dz * a,
      z1 = oz + dz * b;
    forEachFence(
      set,
      Math.min(x0, x1),
      Math.min(z0, z1),
      Math.max(x0, x1),
      Math.max(z0, z1),
      (id) => {
        if (broken[id] || out.includes(id)) return;
        if (rayBox(set.boxes, id, ox, oy, oz, dx, dy, dz) <= length) out.push(id);
      },
    );
  }
  return out;
}

/** The whole sections with a point of their box within `radius` of (x, y, z). */
export function fencesInReach(
  set: FenceSet,
  broken: Uint8Array,
  x: number,
  y: number,
  z: number,
  radius: number,
) {
  const out: number[] = [];
  const b = set.boxes;
  forEachFence(set, x - radius, z - radius, x + radius, z + radius, (id) => {
    if (broken[id] || out.includes(id)) return;
    const o = id * 6;
    const px = Math.max(b[o]!, Math.min(b[o + 3]!, x)),
      py = Math.max(b[o + 1]!, Math.min(b[o + 4]!, y)),
      pz = Math.max(b[o + 2]!, Math.min(b[o + 5]!, z));
    if (Math.hypot(px - x, py - y, pz - z) <= radius) out.push(id);
  });
  return out;
}

/**
 * The whole sections a vehicle's footprint (centre, heading as vehicles.ts: forward =
 * (−sin yaw, −cos yaw), its width and length) runs into: a point of the section's rail inside
 * the footprint grown by `pad`, its rails within reach of the body (y: the vehicle's ground).
 */
export function fencesUnder(
  set: FenceSet,
  broken: Uint8Array,
  x: number,
  y: number,
  z: number,
  yaw: number,
  width: number,
  length: number,
  pad = 0.3,
) {
  const out: number[] = [];
  const b = set.boxes;
  const reach = Math.hypot(width, length) / 2 + pad;
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const hw = width / 2 + pad,
    hl = length / 2 + pad;
  forEachFence(set, x - reach, z - reach, x + reach, z + reach, (id) => {
    if (broken[id] || out.includes(id)) return;
    const o = id * 6;
    if (y + 2.0 < b[o + 1]! || y - 0.5 > b[o + 4]!) return;
    // Along the section's long axis, every 0.25 m: any point inside the footprint.
    const alongX = b[o + 3]! - b[o]! > b[o + 5]! - b[o + 2]!;
    const mx = (b[o]! + b[o + 3]!) / 2,
      mz = (b[o + 2]! + b[o + 5]!) / 2;
    const half = alongX ? (b[o + 3]! - b[o]!) / 2 : (b[o + 5]! - b[o + 2]!) / 2;
    for (let t = -half; t <= half + 1e-6; t += 0.25) {
      const dx = (alongX ? mx + t : mx) - x,
        dz = (alongX ? mz : mz + t) - z;
      // Into the vehicle's frame (as match.ts tests a player under it).
      const lx = dx * c - dz * s,
        lz = dx * s + dz * c;
      if (Math.abs(lx) <= hw && Math.abs(lz) <= hl) {
        out.push(id);
        return;
      }
    }
  });
  return out;
}

/** The middle of section `id` (where its splinters fly from and its crack is heard). */
export function fenceMiddle(set: FenceSet, id: number): [number, number, number] {
  const b = set.boxes,
    o = id * 6;
  return [(b[o]! + b[o + 3]!) / 2, (b[o + 1]! + b[o + 4]!) / 2, (b[o + 2]! + b[o + 5]!) / 2];
}

/** A set's sections all standing: for the paths that count whether a section is there or not. */
const standing = new WeakMap<FenceSet, Uint8Array>();
function noneBroken(set: FenceSet) {
  let none = standing.get(set);
  if (!none) standing.set(set, (none = new Uint8Array(set.count)));
  return none;
}

type ShatterWorld = {
  shatter?: (
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    length: number,
  ) => void;
  blast?: (this: StaticWorld, x: number, y: number, z: number, radius: number) => void;
};

/**
 * The world plus this match's fences: they stop nothing (as before), and the two ways the
 * world breaks glass break them too: `shatter`, a shot's, a thrown grenade's or a knife's path
 * (panes.ts shatterAlong: combat.ts calls it with each bullet's path up to what it hits), and
 * `blast`, an HE grenade's reach (panes.ts shatterAround). The panes' own come first.
 */
export function withFences(
  world: StaticWorld,
  set: FenceSet,
  broken: Uint8Array,
  onBreak: (id: number) => void = () => {},
  /**
   * The hits each line has taken this match (a byte per line: `set.lines.length`). Without it
   * a hit breaks the sections it crosses and no more, as before the lines had health.
   */
  hits?: Uint8Array,
): StaticWorld {
  if (!set.count) return world;
  const w = Object.create(world) as StaticWorld & ShatterWorld;
  const base = world as StaticWorld & ShatterWorld;
  const scratch: number[] = [];
  const brk = (id: number) => {
    if (broken[id]) return;
    broken[id] = 1;
    onBreak(id);
  };
  /** Every section, standing or gone (a shot through a gap is a hit on its line all the same). */
  const none = hits ? noneBroken(set) : broken;
  /** The swings counted while this world lasts (a tick: match.ts makes one each step). */
  const swings = new Set<string>();
  const hit = (line: number, by: number) => {
    const ids = set.lines[line]!;
    // (A line that is down takes no more.)
    if (!hits || ids.every((id) => broken[id])) return;
    hits[line] = Math.min(255, hits[line]! + by);
    if (hits[line]! >= FENCE_HITS) for (const id of ids) brk(id);
  };
  w.shatter = (ox, oy, oz, dx, dy, dz, length) => {
    base.shatter?.(ox, oy, oz, dx, dy, dz, length);
    const crossed = fencesOnRay(set, none, ox, oy, oz, dx, dy, dz, length, scratch);
    if (!crossed.length) return;
    const lines = new Set<number>();
    for (const id of crossed) lines.add(set.line[id]!);
    // (What it crosses goes first: the crack is where the bullet went.)
    for (const id of crossed) brk(id);
    for (const line of lines) {
      if (length <= SWING_REACH) {
        const swing = `${line}:${ox},${oy},${oz}`;
        if (swings.has(swing)) continue;
        swings.add(swing);
      }
      hit(line, 1);
    }
  };
  w.blast = function (x, y, z, radius) {
    base.blast?.call(this, x, y, z, radius);
    const reached = fencesInReach(set, none, x, y, z, radius);
    const lines = new Set<number>();
    for (const id of reached) lines.add(set.line[id]!);
    for (const id of reached) brk(id);
    for (const line of lines) hit(line, FENCE_BLAST_HITS);
  };
  return w;
}

/**
 * What is heard of the sections that broke together: the `most` nearest to (x, y, z). A line
 * falling is up to twenty at once, and twenty cracks in one frame are one loud noise.
 */
export function nearestBreaks<T extends readonly [number, number, number]>(
  at: readonly T[],
  x: number,
  y: number,
  z: number,
  most = 3,
): T[] {
  if (at.length <= most) return [...at];
  const d = (p: T) => (p[0] - x) ** 2 + (p[1] - y) ** 2 + (p[2] - z) ** 2;
  return [...at].sort((a, b) => d(a) - d(b)).slice(0, most);
}

/** Whether a StaticWorld carries the island's fences (set by buildIsland). */
export const fencesOf = (world: StaticWorld): FenceSet | undefined =>
  (world as StaticWorld & { fences?: FenceSet }).fences;
