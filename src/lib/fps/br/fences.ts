/**
 * The countryside's rail fences break (owner, 2026-11-29: "Countryside rail fences. Should they
 * get collision too? no those can be breakable with shots and vichele can drive over there"):
 * the farm paddocks' rail fences (layout.ts paddock, kit fence-rail) still stop nobody and no
 * shot (a 1.2 m fence would trap players who jump 0.9 m), and now a section goes when a bullet
 * or a thrown grenade passes through it, a blast reaches it, a knife swing crosses it or a
 * vehicle drives into it, for everyone (a byte per section per match, like the panes).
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
};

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
  return { count: at.length, boxes, placement, cells };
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
  w.shatter = (ox, oy, oz, dx, dy, dz, length) => {
    base.shatter?.(ox, oy, oz, dx, dy, dz, length);
    for (const id of fencesOnRay(set, broken, ox, oy, oz, dx, dy, dz, length, scratch)) brk(id);
  };
  w.blast = function (x, y, z, radius) {
    base.blast?.call(this, x, y, z, radius);
    for (const id of fencesInReach(set, broken, x, y, z, radius)) brk(id);
  };
  return w;
}

/** Whether a StaticWorld carries the island's fences (set by buildIsland). */
export const fencesOf = (world: StaticWorld): FenceSet | undefined =>
  (world as StaticWorld & { fences?: FenceSet }).fences;
