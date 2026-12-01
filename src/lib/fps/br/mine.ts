import type { Heightfield } from "./heightfield";

/**
 * Iron Peak Mines (owner's spec, 2026-11-30): the underground between Redstone Quarry and Iron
 * Peaks as a union of VOIDS cut out of the mountain. Rock is everything below the terrain that
 * is not inside a void; the terrain is a floor only where the ground under its surface is rock
 * (at a portal's cutting it is not: the hole players walk into).
 *
 * A void is a swept segment: a centre line from A to B on the map with the floor, the half
 * width, the crown height and the wall height (where the arch springs) each going linearly
 * from A to B. Its plan is a stadium (round ends: a dead end, a chamber's apse, a shaft when A
 * and B coincide) and its section an arch: vertical walls to `wall`, then a half ellipse to the
 * crown. Tunnels are chains of short segments (mine-layout.ts), so the floor runs on without a
 * step from one to the next (the end caps share the vertex's height).
 *
 * Gameplay module, shared by the match server and client prediction (no rendering state).
 */

/** Floats per void segment. */
export const SEG = 22;
export const S = {
  ax: 0,
  az: 1,
  bx: 2,
  bz: 3,
  /** Floor at A, at B. */
  ya: 4,
  yb: 5,
  /** Half width at A, at B. */
  wa: 6,
  wb: 7,
  /** Crown height over the floor at A, at B. */
  ha: 8,
  hb: 9,
  /** Wall height (the arch's springing) over the floor at A, at B. */
  ka: 10,
  kb: 11,
  /** Unit direction A → B (0, 0 for a shaft). */
  ux: 12,
  uz: 13,
  len: 14,
  /** The visibility sector the segment belongs to (mine-layout.ts). */
  sector: 15,
  /**
   * The floor's rise per metre in the round caps off A (back along the axis) and off B: the
   * neighbouring segment's slope in a tunnel, so the floor goes on as the tunnel does (its own
   * at a tunnel's ends).
   */
  sa: 16,
  sb: 17,
  /** The directions those slopes run in: the previous segment's (off A) and the next's (off B). */
  pax: 18,
  paz: 19,
  nbx: 20,
  nbz: 21,
} as const;

/** Grid cell (m) of the segment index. */
const CELL = 8;

export type MineVoids = {
  segs: Float64Array;
  count: number;
  /** Plan bounds of every segment (with its width) and the lowest floor and highest crown. */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  y0: number;
  y1: number;
  cols: number;
  rows: number;
  /** Segments of cell (c, r): items[start[k] .. start[k + 1]) with k = r * cols + c. */
  start: Uint32Array;
  items: Uint32Array;
  /** Lowest floor and highest crown among each cell's segments (NaN when empty). */
  cellLow: Float32Array;
  cellHigh: Float32Array;
  /** The support sets' legs against the walls (attachMinePosts), for mineSlide's fairings. */
  posts?: MinePosts;
};

/** Legs: x, z and half width a leg; per cell (the voids' grid) the legs within reach. */
export type MinePosts = { legs: Float64Array; start: Int32Array; items: Int32Array };

export type VoidSegment = {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  ya: number;
  yb: number;
  wa: number;
  wb: number;
  ha: number;
  hb: number;
  ka: number;
  kb: number;
  sector: number;
  /** The floor's rise per metre in the caps off A and off B (default: the segment's own). */
  sa?: number;
  sb?: number;
  /** The directions (unit, on the plan) those rises are along (default: the segment's own). */
  pa?: [number, number];
  nb?: [number, number];
};

export function buildMineVoids(list: VoidSegment[]): MineVoids {
  const n = list.length;
  const segs = new Float64Array(n * SEG);
  let x0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    z1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  list.forEach((v, i) => {
    const o = i * SEG;
    const dx = v.bx - v.ax,
      dz = v.bz - v.az,
      len = Math.hypot(dx, dz);
    segs[o + S.ax] = v.ax;
    segs[o + S.az] = v.az;
    segs[o + S.bx] = v.bx;
    segs[o + S.bz] = v.bz;
    segs[o + S.ya] = v.ya;
    segs[o + S.yb] = v.yb;
    segs[o + S.wa] = v.wa;
    segs[o + S.wb] = v.wb;
    segs[o + S.ha] = v.ha;
    segs[o + S.hb] = v.hb;
    segs[o + S.ka] = Math.min(v.ka, v.ha);
    segs[o + S.kb] = Math.min(v.kb, v.hb);
    segs[o + S.ux] = len > 1e-9 ? dx / len : 0;
    segs[o + S.uz] = len > 1e-9 ? dz / len : 0;
    segs[o + S.len] = len;
    segs[o + S.sector] = v.sector;
    const own = len > 1e-9 ? (v.yb - v.ya) / len : 0;
    segs[o + S.sa] = v.sa ?? own;
    segs[o + S.sb] = v.sb ?? own;
    const [pax, paz] = v.pa ?? [segs[o + S.ux]!, segs[o + S.uz]!],
      [nbx, nbz] = v.nb ?? [segs[o + S.ux]!, segs[o + S.uz]!];
    segs[o + S.pax] = pax;
    segs[o + S.paz] = paz;
    segs[o + S.nbx] = nbx;
    segs[o + S.nbz] = nbz;
    const w = Math.max(v.wa, v.wb);
    x0 = Math.min(x0, v.ax - w, v.bx - w);
    z0 = Math.min(z0, v.az - w, v.bz - w);
    x1 = Math.max(x1, v.ax + w, v.bx + w);
    z1 = Math.max(z1, v.az + w, v.bz + w);
    y0 = Math.min(y0, v.ya, v.yb);
    y1 = Math.max(y1, v.ya + v.ha, v.yb + v.hb);
  });
  if (!n) x0 = z0 = x1 = z1 = y0 = y1 = 0;
  x0 = Math.floor(x0 / CELL) * CELL;
  z0 = Math.floor(z0 / CELL) * CELL;
  const cols = Math.max(1, Math.ceil((x1 - x0) / CELL)),
    rows = Math.max(1, Math.ceil((z1 - z0) / CELL));
  // Each segment in every cell its stadium's bounding box touches (a few cells too many at a
  // diagonal: the exact test runs per query).
  const lists: number[][] = Array.from({ length: cols * rows }, () => []);
  for (let i = 0; i < n; i++) {
    const o = i * SEG;
    const w = Math.max(segs[o + S.wa]!, segs[o + S.wb]!);
    const c0 = Math.floor((Math.min(segs[o + S.ax]!, segs[o + S.bx]!) - w - x0) / CELL),
      c1 = Math.floor((Math.max(segs[o + S.ax]!, segs[o + S.bx]!) + w - x0) / CELL),
      r0 = Math.floor((Math.min(segs[o + S.az]!, segs[o + S.bz]!) - w - z0) / CELL),
      r1 = Math.floor((Math.max(segs[o + S.az]!, segs[o + S.bz]!) + w - z0) / CELL);
    for (let r = Math.max(0, r0); r <= Math.min(rows - 1, r1); r++)
      for (let c = Math.max(0, c0); c <= Math.min(cols - 1, c1); c++)
        if (segmentNearCell(segs, o, x0 + c * CELL, z0 + r * CELL, w)) lists[r * cols + c]!.push(i);
  }
  const start = new Uint32Array(cols * rows + 1);
  let total = 0;
  lists.forEach((l, k) => {
    start[k] = total;
    total += l.length;
  });
  start[cols * rows] = total;
  const items = new Uint32Array(total);
  const cellLow = new Float32Array(cols * rows).fill(NaN),
    cellHigh = new Float32Array(cols * rows).fill(NaN);
  lists.forEach((l, k) => {
    items.set(l, start[k]!);
    let lo = Infinity,
      hi = -Infinity;
    for (const i of l) {
      const o = i * SEG;
      lo = Math.min(lo, segs[o + S.ya]!, segs[o + S.yb]!);
      hi = Math.max(hi, segs[o + S.ya]! + segs[o + S.ha]!, segs[o + S.yb]! + segs[o + S.hb]!);
    }
    if (l.length) {
      cellLow[k] = lo;
      cellHigh[k] = hi;
    }
  });
  return {
    segs,
    count: n,
    x0,
    z0,
    x1,
    z1,
    y0,
    y1,
    cols,
    rows,
    start,
    items,
    cellLow,
    cellHigh,
  };
}

/** Whether a segment's stadium (half width `w`) reaches the square cell at (cx, cz). */
function segmentNearCell(segs: Float64Array, o: number, cx: number, cz: number, w: number) {
  // Distance from the cell's centre to the centre line, against the half diagonal plus w.
  const mx = cx + CELL / 2,
    mz = cz + CELL / 2;
  return centreDistance(segs, o, mx, mz) <= w + CELL * Math.SQRT1_2 + 1e-6;
}

/** Plan distance from (x, z) to a segment's centre line. */
function centreDistance(segs: Float64Array, o: number, x: number, z: number) {
  const rx = x - segs[o + S.ax]!,
    rz = z - segs[o + S.az]!,
    len = segs[o + S.len]!;
  let a = len > 0 ? rx * segs[o + S.ux]! + rz * segs[o + S.uz]! : 0;
  a = a < 0 ? 0 : a > len ? len : a;
  const px = rx - segs[o + S.ux]! * a,
    pz = rz - segs[o + S.uz]! * a;
  return Math.hypot(px, pz);
}

/**
 * Scratch for `place`: the fraction along the segment (t, 0..1), the same unclamped (f: past
 * the ends in the round caps) and the plan distance off its line (d).
 */
const AT = { t: 0, f: 0, d: 0, px: 0, pz: 0 };

/** Where (x, z) lies against segment `o` (AT). */
function place(segs: Float64Array, o: number, x: number, z: number) {
  const rx = x - segs[o + S.ax]!,
    rz = z - segs[o + S.az]!,
    len = segs[o + S.len]!;
  const free = len > 0 ? rx * segs[o + S.ux]! + rz * segs[o + S.uz]! : 0;
  const a = free < 0 ? 0 : free > len ? len : free;
  const px = rx - segs[o + S.ux]! * a,
    pz = rz - segs[o + S.uz]! * a;
  AT.t = len > 0 ? a / len : 0;
  AT.f = len > 0 ? free / len : 0;
  AT.d = Math.sqrt(px * px + pz * pz);
  AT.px = px;
  AT.pz = pz;
}

/**
 * Floor of segment `o` at the unclamped fraction f. In a round cap past an end the floor goes on
 * at the neighbouring segment's slope (S.sa, S.sb): a level cap at the end of a rising segment
 * held the floor flat for a cap's width where the next segment already climbed (a step at the
 * cap's edge), and a cap going on at its own slope where the next climbed faster left a pit as
 * deep as the slope's change times the width (mine collision audit 2026-11-30: 0.2–0.3 m at the
 * inclines' bends).
 */
export function floorAt(segs: Float64Array, o: number, f: number, x: number, z: number) {
  // (Measured along the neighbour's own direction: at a bend the cap's floor is the next
  // segment's floor across the whole width, not only on the line.)
  if (f < 0)
    return (
      segs[o + S.ya]! +
      segs[o + S.sa]! *
        ((x - segs[o + S.ax]!) * segs[o + S.pax]! + (z - segs[o + S.az]!) * segs[o + S.paz]!)
    );
  if (f > 1)
    return (
      segs[o + S.yb]! +
      segs[o + S.sb]! *
        ((x - segs[o + S.bx]!) * segs[o + S.nbx]! + (z - segs[o + S.bz]!) * segs[o + S.nbz]!)
    );
  return segs[o + S.ya]! + (segs[o + S.yb]! - segs[o + S.ya]!) * f;
}
const widthAt = (segs: Float64Array, o: number, t: number) =>
  segs[o + S.wa]! + (segs[o + S.wb]! - segs[o + S.wa]!) * t;

/** The roof over the floor at plan offset d (half width w) of segment `o` at fraction t. */
function roofAt(segs: Float64Array, o: number, t: number, d: number, w: number) {
  const h = segs[o + S.ha]! + (segs[o + S.hb]! - segs[o + S.ha]!) * t,
    k = segs[o + S.ka]! + (segs[o + S.kb]! - segs[o + S.ka]!) * t;
  const q = d / w;
  return k + (h - k) * Math.sqrt(Math.max(0, 1 - q * q));
}

/** The cell index of (x, z), or -1 off the mine's plan. */
function cellOf(m: MineVoids, x: number, z: number) {
  if (x < m.x0 || z < m.z0 || x >= m.x1 || z >= m.z1) return -1;
  const c = Math.floor((x - m.x0) / CELL),
    r = Math.floor((z - m.z0) / CELL);
  if (c >= m.cols || r >= m.rows) return -1;
  return r * m.cols + c;
}

/** Whether (x, y, z) is inside a void. */
export function inVoid(m: MineVoids, x: number, y: number, z: number): boolean {
  const k = cellOf(m, x, z);
  if (k < 0) return false;
  // (NaN compares false: an empty cell.)
  if (!(y >= m.cellLow[k]! && y <= m.cellHigh[k]!)) return false;
  const segs = m.segs;
  for (let j = m.start[k]!, e = m.start[k + 1]!; j < e; j++) {
    const o = m.items[j]! * SEG;
    place(segs, o, x, z);
    const w = widthAt(segs, o, AT.t);
    if (AT.d >= w) continue;
    const f = floorAt(segs, o, AT.f, x, z);
    if (y < f) continue;
    if (y < f + roofAt(segs, o, AT.t, AT.d, w)) return true;
  }
  return false;
}

/** The sector of the void (x, y, z) is in, or -1 (the first segment that holds it). */
export function voidSector(m: MineVoids, x: number, y: number, z: number): number {
  const k = cellOf(m, x, z);
  if (k < 0 || !(y >= m.cellLow[k]! && y <= m.cellHigh[k]!)) return -1;
  const segs = m.segs;
  for (let j = m.start[k]!, e = m.start[k + 1]!; j < e; j++) {
    const o = m.items[j]! * SEG;
    place(segs, o, x, z);
    const w = widthAt(segs, o, AT.t);
    if (AT.d >= w) continue;
    const f = floorAt(segs, o, AT.f, x, z);
    if (y >= f && y < f + roofAt(segs, o, AT.t, AT.d, w)) return segs[o + S.sector]!;
  }
  return -1;
}

/** Whether any void lies under the plan square (x ± r, z ± r) between heights y0 and y1. */
export function mineNear(m: MineVoids, x: number, z: number, r: number, y0: number, y1: number) {
  if (x + r < m.x0 || x - r > m.x1 || z + r < m.z0 || z - r > m.z1) return false;
  if (y1 < m.y0 || y0 > m.y1) return false;
  const c0 = Math.max(0, Math.floor((x - r - m.x0) / CELL)),
    c1 = Math.min(m.cols - 1, Math.floor((x + r - m.x0) / CELL)),
    r0 = Math.max(0, Math.floor((z - r - m.z0) / CELL)),
    r1 = Math.min(m.rows - 1, Math.floor((z + r - m.z0) / CELL));
  for (let row = r0; row <= r1; row++)
    for (let c = c0; c <= c1; c++) {
      const k = row * m.cols + c;
      if (y1 >= m.cellLow[k]! && y0 <= m.cellHigh[k]!) return true;
    }
  return false;
}

/** Below the terrain and in no void: the mountain's rock. */
export function inRock(m: MineVoids, hf: Heightfield, x: number, y: number, z: number) {
  return y < hf.heightAt(x, z) && !inVoid(m, x, y, z);
}

/** How far under a surface its solid begins (a floor stands on rock this deep under it). */
const UNDER = 0.02;

/**
 * The highest void floor at (x, z) not above `maxY` that stands on rock: under the terrain, and
 * not inside another void (where two segments overlap at a bend the lower void's floor is the
 * floor), or -Infinity.
 */
export function voidFloor(
  m: MineVoids,
  hf: Heightfield,
  x: number,
  z: number,
  maxY: number,
): number {
  const k = cellOf(m, x, z);
  if (k < 0 || !(maxY >= m.cellLow[k]!)) return -Infinity;
  // A floor out of the mountain (a bore running on past its portal) is air, not rock.
  const terrain = hf.heightAt(x, z);
  const segs = m.segs;
  let best = -Infinity;
  for (let j = m.start[k]!, e = m.start[k + 1]!; j < e; j++) {
    const o = m.items[j]! * SEG;
    place(segs, o, x, z);
    if (AT.d >= widthAt(segs, o, AT.t)) continue;
    const f = floorAt(segs, o, AT.f, x, z);
    if (f > maxY || f <= best) continue;
    if (f - UNDER < terrain && !inVoid(m, x, f - UNDER, z)) best = f;
  }
  return best;
}

/**
 * Under the terrain by more than this (m), a point in no void is in the mountain's rock (on its
 * surface a step reaches at most a cliff's foot, never this far under the ground's top).
 */
const DEEP = 2.5;

/** Where a floor beside a point is looked for (half a metre round it). */
const BESIDE: ReadonlyArray<readonly [number, number]> = Array.from({ length: 8 }, (_, k) => [
  Math.cos((k * Math.PI) / 4) * 0.5,
  Math.sin((k * Math.PI) / 4) * 0.5,
]);

/**
 * The ground under a body at (x, z) whose step reaches `maxY`, as StaticWorld.supportAt starts
 * it: the terrain, unless the body is in the mine. There the terrain over its head is not its
 * ground, and where the terrain's own surface is in a void (a portal's cutting, a shaft's
 * collar) there is no terrain at all: the floor is the void's.
 */
export function mineGround(m: MineVoids, hf: Heightfield, x: number, z: number, maxY: number) {
  const top = hf.heightAt(x, z);
  if (!mineNear(m, x, z, 0, Math.min(top, maxY) - 1, Math.max(top, maxY) + 1)) return top;
  const hole = inVoid(m, x, top - UNDER, z);
  // Below the terrain (its feet's reach under the surface) and in a void: underground.
  // (Also a body a few centimetres into the floor, or in the air with its feet just under the
  // floor of a climbing drift: the mountain overhead is never its ground.)
  const under =
    !hole &&
    top > maxY + 1e-6 &&
    (inVoid(m, x, maxY - 0.05, z) || inVoid(m, x, maxY + 0.05, z) || inVoid(m, x, maxY + 0.5, z));
  if (!hole && !under) {
    // Deep under the terrain yet in no void: a body pressed a few centimetres into the rock at
    // the mine's edge. Its ground is the floor beside it, never the mountain's top over it (that
    // took it up through the rock to the surface in one step: mine collision audit 2026-11-30).
    if (top > maxY + 1) {
      let beside = -Infinity;
      for (const [dx, dz] of BESIDE) {
        const f = voidFloor(m, hf, x + dx, z + dz, maxY + 1e-6);
        if (f > beside) beside = f;
      }
      if (beside > -Infinity) return beside;
      // Deep in the rock with no floor beside: no ground at all (a search for a free spot,
      // movement.ts unstick, took the mountain's top 130 m up as one).
      if (top > maxY + DEEP) return -Infinity;
    }
    return top;
  }
  const f = voidFloor(m, hf, x, z, maxY + 1e-6);
  // Underground with the floor just over the feet (a rounding of the slope between two
  // segments), or at a portal's mouth (the terrain a few centimetres under the floor there: a
  // jump in came down under it, and fell on through the rock, mine collision audit
  // 2026-11-30): that floor, not a fall through the rock.
  return f > -Infinity ? f : voidFloor(m, hf, x, z, maxY + 0.6);
}

/** Sample heights over the feet for the hull's rock test (from over a step to the head). */
const KNEE = 0.45;

/**
 * The hull's sides in plan, on a square of half width 1, in order round it: the corners and the
 * sides' middles. Only the corners and the centre were tested: a rock edge between two voids (a
 * jamb where a drift meets a room, the fin between two caps, a bend's inner corner) slipped in
 * between them, and a body stood a few centimetres into the rock, then jammed there (mine
 * collision audit 2026-11-30, the junction's east end). Between two neighbouring points in
 * different voids the side itself is followed (sideFree); in one void it is free (a void is
 * convex at a height).
 */
const RING: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
];

/** Whether segment `o`'s void holds (x, y, z). */
function inSegment(segs: Float64Array, o: number, x: number, y: number, z: number) {
  place(segs, o, x, z);
  const w = widthAt(segs, o, AT.t);
  if (AT.d >= w) return false;
  const f = floorAt(segs, o, AT.f, x, z);
  return y >= f && y < f + roofAt(segs, o, AT.t, AT.d, w);
}

/** The most voids a hull point is counted in (more overlap nowhere in the layout). */
const MAX_HERE = 8;

/** The voids (segment offsets) holding (x, y, z), written to `out` from `at`; their count. */
function voidsAt(
  m: MineVoids,
  x: number,
  y: number,
  z: number,
  out: Int32Array,
  at: number,
): number {
  const k = cellOf(m, x, z);
  if (k < 0 || !(y >= m.cellLow[k]! && y <= m.cellHigh[k]!)) return 0;
  const segs = m.segs;
  let n = 0;
  for (let j = m.start[k]!, e = m.start[k + 1]!; j < e && n < MAX_HERE; j++) {
    const o = m.items[j]! * SEG;
    if (inSegment(segs, o, x, y, z)) out[at + n++] = o;
  }
  return n;
}

/** Scratch: each ring point's first void at one height, the terrain over each, and voids. */
const RING_FIRST = new Int32Array(RING.length);
const RING_TOP = new Float64Array(RING.length);
const SIDE_START = new Int32Array(MAX_HERE);
const SIDE_VOIDS = new Int32Array(MAX_HERE);

/** Bisection rounds for where a side leaves a void (3 mm on a body's 35 cm), and the step past it. */
const SIDE_ROUNDS = 7;
const SIDE_GAP = 0.004;
/** The step along a side through open air (a hull across a portal's mouth). */
const SIDE_AIR = 0.01;

/**
 * Whether the plan line from (ax, az) to (bx, bz) at height y meets no rock: from void to void
 * along it (each void's way out found by bisection, a void being convex along a line), rock
 * being a gap between them under the terrain. `first` holds the voids at its start (`n`).
 */
function sideFree(
  m: MineVoids,
  hf: Heightfield,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  y: number,
  first: Int32Array,
  firstAt: number,
  n: number,
) {
  const segs = m.segs;
  const dx = bx - ax,
    dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < 1e-9) return true;
  let u = 0;
  let here = first,
    at = firstAt;
  for (let guard = 0; guard < 40; guard++) {
    if (n === 0) {
      const x = ax + dx * u,
        z = az + dz * u;
      // In no void: rock under the terrain, open air over it (on along the side).
      if (y < hf.heightAt(x, z)) return false;
      u += SIDE_AIR / len;
    } else {
      let far = u;
      for (let i = 0; i < n; i++) {
        const o = here[at + i]!;
        // (The side's end in the same void: all of it between, the void being convex.)
        if (inSegment(segs, o, bx, y, bz)) return true;
        let lo = u,
          hi = 1;
        for (let r = 0; r < SIDE_ROUNDS; r++) {
          const c = (lo + hi) / 2;
          if (inSegment(segs, o, ax + dx * c, y, az + dz * c)) lo = c;
          else hi = c;
        }
        if (lo > far) far = lo;
      }
      u = far + SIDE_GAP / len;
    }
    if (u >= 1) return true;
    here = SIDE_VOIDS;
    at = 0;
    n = voidsAt(m, ax + dx * u, y, az + dz * u, SIDE_VOIDS, 0);
  }
  return true;
}

/**
 * Whether one void holds the whole hull (the circle round its square, from `lo` to `hi`): its
 * plan, its floor (with the slope across the hull) and its arched roof at the hull's farthest
 * reach. Most of a body's steps in the mine are this (off the walls): one test, no samples.
 */
function hullInOneVoid(m: MineVoids, x: number, z: number, lo: number, hi: number, radius: number) {
  const k = cellOf(m, x, z);
  if (k < 0) return false;
  const reach = radius * Math.SQRT2;
  const segs = m.segs;
  for (let j = m.start[k]!, e = m.start[k + 1]!; j < e; j++) {
    const o = m.items[j]! * SEG;
    place(segs, o, x, z);
    const len = segs[o + S.len]!;
    // The narrower end within the hull's reach along the axis (a taper).
    const dt = len > 0 ? reach / len : 0;
    const w = Math.min(
      widthAt(segs, o, Math.max(0, AT.t - dt)),
      widthAt(segs, o, Math.min(1, AT.t + dt)),
    );
    const d = AT.d + reach;
    if (d >= w) continue;
    const slope = Math.max(
      len > 0 ? Math.abs(segs[o + S.yb]! - segs[o + S.ya]!) / len : 0,
      Math.abs(segs[o + S.sa]!),
      Math.abs(segs[o + S.sb]!),
    );
    const f = floorAt(segs, o, AT.f, x, z);
    if (lo < f + slope * reach) continue;
    if (hi < f - slope * reach + roofAt(segs, o, AT.t, d, w) - 0.01) return true;
  }
  return false;
}

/**
 * Whether a hull (a square of half width `radius` from `y` to `y + height`) in the mine overlaps
 * rock: one void holding all of it is free (hullInOneVoid); otherwise its centre and eight
 * points round its sides (RING), and the sides between points in different voids, at the knee,
 * the middle and the head. The floor is left
 * to `mineGround` (as the terrain's is to supportAt): a slope must not snag the feet. A hull not
 * in the mine (its centre neither in a void nor under the terrain) is the terrain's business.
 */
export function mineBlocked(
  m: MineVoids,
  hf: Heightfield,
  x: number,
  y: number,
  z: number,
  height: number,
  radius: number,
) {
  const head = y + height;
  if (!mineNear(m, x, z, radius, y, head)) return false;
  const knee = y + Math.min(KNEE, height * 0.5);
  const ground = hf.heightAt(x, z);
  const inside =
    inVoid(m, x, knee, z) || inVoid(m, x, head, z) || (knee < ground && inVoid(m, x, y + 0.05, z));
  if (!inside && !(knee < ground - 0.5)) return false;
  if (inside && hullInOneVoid(m, x, z, knee, head, radius)) return false;
  const mid = (knee + head) / 2;
  // (Rock is under the terrain only: one height lookup a column.) Each point is tried first
  // against the void that held the last (most of a hull is in the one its centre is in).
  let hint = -1;
  for (const sy of SAMPLE_Y(knee, mid, head)) {
    hint = firstVoid(m, x, sy, z, hint);
    if (hint < 0 && sy < ground) return true;
  }
  for (let i = 0; i < RING.length; i++)
    RING_TOP[i] = hf.heightAt(x + RING[i]![0] * radius, z + RING[i]![1] * radius);
  const segs = m.segs;
  for (const sy of SAMPLE_Y(knee, mid, head)) {
    // Each point: the first void holding it (-1: none), rock if none under the terrain.
    for (let i = 0; i < RING.length; i++) {
      const o = firstVoid(m, x + RING[i]![0] * radius, sy, z + RING[i]![1] * radius, hint);
      RING_FIRST[i] = o;
      if (o < 0) {
        if (sy < RING_TOP[i]!) return true;
      } else hint = o;
    }
    // Between two neighbouring points in no common void: along the side (a rock edge between
    // two voids reaches in there, or a bend's inner corner). One void is convex at a height:
    // between two points in it there is no rock.
    for (let i = 0; i < RING.length; i++) {
      const j = (i + 1) % RING.length;
      const a = RING_FIRST[i]!,
        b = RING_FIRST[j]!;
      const ax = x + RING[i]![0] * radius,
        az = z + RING[i]![1] * radius,
        bx = x + RING[j]![0] * radius,
        bz = z + RING[j]![1] * radius;
      if (a === b) continue;
      if (a >= 0 && inSegment(segs, a, bx, sy, bz)) continue;
      if (b >= 0 && inSegment(segs, b, ax, sy, az)) continue;
      const n = voidsAt(m, ax, sy, az, SIDE_START, 0);
      if (!sideFree(m, hf, ax, az, bx, bz, sy, SIDE_START, 0, n)) return true;
    }
  }
  return false;
}

/** The three heights a hull is sampled at (one scratch array: no garbage a call). */
const SAMPLE = [0, 0, 0];
function SAMPLE_Y(knee: number, mid: number, head: number) {
  SAMPLE[0] = knee;
  SAMPLE[1] = mid;
  SAMPLE[2] = head;
  return SAMPLE;
}

/** A void (segment offset) holding (x, y, z), or -1: `hint`'s first if it does. */
function firstVoid(m: MineVoids, x: number, y: number, z: number, hint = -1): number {
  if (hint >= 0 && inSegment(m.segs, hint, x, y, z)) return hint;
  const k = cellOf(m, x, z);
  if (k < 0 || !(y >= m.cellLow[k]! && y <= m.cellHigh[k]!)) return -1;
  const segs = m.segs;
  for (let j = m.start[k]!, e = m.start[k + 1]!; j < e; j++) {
    const o = m.items[j]! * SEG;
    if (inSegment(segs, o, x, y, z)) return o;
  }
  return -1;
}

/** How far mineSlide keeps a hull off a wall, the most rounds it pushes, a leg's fairing. */
const SLIDE_SKIN = 0.002;
const SLIDE_ROUNDS = 4;
const POST_TAPER = 0.9;
/** How far round a leg its fairing reaches (the grid's reach for legs). */
const POST_REACH = 2.5;

/**
 * Where a hull whose step to (x, z) (feet at y) ran into the mine's rock goes instead: pushed
 * back out of each wall it is in (the deepest first, a few rounds for a corner) to SLIDE_SKIN
 * off it, along the wall's own facing there, so a body slides along a drift at any angle and
 * round its bends. (movement.ts's per-axis moves took a body along x one tick and along z the
 * next at a wall at a slant: a zig-zag along every diagonal drift, mine collision audit
 * 2026-11-30.) A set's leg against the wall is a smooth bulge in it (a fairing POST_TAPER long
 * each side of the leg, as far out as the leg stands), so a body sliding along glides round the
 * leg instead of stopping at it. Writes x, z to `out`; false when no wall of the mine's held it
 * (the rock not what stopped the step).
 */
export function mineSlide(
  m: MineVoids,
  hf: Heightfield,
  x: number,
  y: number,
  z: number,
  height: number,
  radius: number,
  out: Float64Array,
): boolean {
  const head = y + height;
  if (!mineNear(m, x, z, radius, y, head)) return false;
  const knee = y + Math.min(KNEE, height * 0.5),
    mid = (knee + head) / 2;
  const segs = m.segs;
  let qx = x,
    qz = z,
    moved = false;
  for (let round = 0; round < SLIDE_ROUNDS; round++) {
    const k = cellOf(m, qx, qz);
    if (k < 0) break;
    let best = 0,
      bx = 0,
      bz = 0;
    for (let j = m.start[k]!, e = m.start[k + 1]!; j < e; j++) {
      const o = m.items[j]! * SEG;
      place(segs, o, qx, qz);
      const t = AT.t,
        d = AT.d,
        w = widthAt(segs, o, t);
      if (d >= w || d < 1e-6) continue;
      const f = floorAt(segs, o, AT.f, qx, qz);
      // (The body in this void.)
      if (knee < f || knee >= f + roofAt(segs, o, t, d, w)) continue;
      const ux = AT.px / d,
        uz = AT.pz / d,
        cx = qx - AT.px,
        cz = qz - AT.pz;
      // The plan's half width at the head where the arch is lower than it.
      const h = segs[o + S.ha]! + (segs[o + S.hb]! - segs[o + S.ha]!) * t,
        kk = segs[o + S.ka]! + (segs[o + S.kb]! - segs[o + S.ka]!) * t;
      const over = (head - f - kk) / Math.max(1e-6, h - kk);
      // (The head over the crown: no way across the drift frees the step.)
      if (over >= 1) continue;
      const wide = over <= 0 ? w : w * Math.sqrt(1 - over * over);
      const reach = radius * (Math.abs(ux) + Math.abs(uz));
      const bump = postBump(m, qx, qz, cx, cz, ux, uz, w, segs[o + S.ux]!, segs[o + S.uz]!, radius);
      const deep = d + reach - (wide - bump - SLIDE_SKIN);
      if (deep <= best) continue;
      // Rock just past this wall where it is nearest (not another void there: the next
      // segment's round end inside this one is no wall).
      const sx = cx + ux * (wide + 0.01),
        sz = cz + uz * (wide + 0.01);
      const top = hf.heightAt(sx, sz);
      let rock = false;
      for (const sy of SAMPLE_Y(knee, mid, head))
        if (sy < top && !inVoid(m, sx, sy, sz)) {
          rock = true;
          break;
        }
      if (!rock) continue;
      best = deep;
      bx = ux;
      bz = uz;
    }
    if (best <= 1e-9) break;
    qx -= bx * best;
    qz -= bz * best;
    moved = true;
  }
  out[0] = qx;
  out[1] = qz;
  return moved;
}

/**
 * How far the wall at (cx, cz) facing (ux, uz) (its void's half width w, axis ax, az) bulges
 * by the legs on it near (qx, qz): as far as a leg stands out from it over the leg and the
 * hull's length along the drift, then down to nothing over POST_TAPER, smoothly.
 */
function postBump(
  m: MineVoids,
  qx: number,
  qz: number,
  cx: number,
  cz: number,
  ux: number,
  uz: number,
  w: number,
  ax: number,
  az: number,
  radius: number,
): number {
  const posts = m.posts;
  if (!posts) return 0;
  const k = cellOf(m, qx, qz);
  if (k < 0) return 0;
  const along = Math.abs(ax) + Math.abs(az);
  let bump = 0;
  for (let j = posts.start[k]!, e = posts.start[k + 1]!; j < e; j++) {
    const i = posts.items[j]! * 3;
    const px = posts.legs[i]!,
      pz = posts.legs[i + 1]!,
      s = posts.legs[i + 2]!;
    // On this wall: out at it, toward it from the axis.
    const lateral = (px - cx) * ux + (pz - cz) * uz;
    if (lateral < w - 1) continue;
    const proud = w - (lateral - s * (Math.abs(ux) + Math.abs(uz)));
    if (!(proud > 0)) continue;
    const a = Math.abs((px - qx) * ax + (pz - qz) * az);
    const flat = (s + radius) * along;
    if (a >= flat + POST_TAPER) continue;
    const b = a <= flat ? proud : (proud * (1 + Math.cos((Math.PI * (a - flat)) / POST_TAPER))) / 2;
    if (b > bump) bump = Math.min(b, 0.6);
  }
  return bump;
}

/** Whether a set's leg's fairing reaches (x, z) (mineSlide steers a body round it there). */
export function nearMinePosts(m: MineVoids, x: number, z: number) {
  const k = cellOf(m, x, z);
  return k >= 0 && !!m.posts && m.posts.start[k] !== m.posts.start[k + 1];
}

/** The support sets' legs (x, z, half width each) for mineSlide, on the voids' grid. */
export function attachMinePosts(
  m: MineVoids,
  legs: ReadonlyArray<readonly [number, number, number]>,
) {
  const n = m.cols * m.rows;
  const lists: number[][] = Array.from({ length: n }, () => []);
  legs.forEach(([x, z], i) => {
    const c0 = Math.max(0, Math.floor((x - POST_REACH - m.x0) / CELL)),
      c1 = Math.min(m.cols - 1, Math.floor((x + POST_REACH - m.x0) / CELL)),
      r0 = Math.max(0, Math.floor((z - POST_REACH - m.z0) / CELL)),
      r1 = Math.min(m.rows - 1, Math.floor((z + POST_REACH - m.z0) / CELL));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) lists[r * m.cols + c]!.push(i);
  });
  const start = new Int32Array(n + 1);
  for (let k = 0; k < n; k++) start[k + 1] = start[k]! + lists[k]!.length;
  const items = new Int32Array(start[n]!);
  lists.forEach((l, k) => items.set(l, start[k]!));
  const flat = new Float64Array(legs.length * 3);
  legs.forEach(([x, z, s], i) => flat.set([x, z, s], i * 3));
  m.posts = { legs: flat, start, items };
}

/** March step (m) through a void, and the bisection's rounds at the rock. */
const STEP = 0.2;
const ROUNDS = 12;
/** A ray's march in a void: its shortest and longest step (m). */
const RAY_MIN = 0.05;
const RAY_MAX = 0.35;

/**
 * How far (x, y, z) is from the rock at least, by the voids holding it (-1 in none): for each,
 * the least of its wall's, floor's and arch's distance (rock lies outside every void, so the
 * largest of these bounds it).
 */
function voidClearance(m: MineVoids, x: number, y: number, z: number): number {
  const k = cellOf(m, x, z);
  if (k < 0 || !(y >= m.cellLow[k]! && y <= m.cellHigh[k]!)) return -1;
  const segs = m.segs;
  let best = -1;
  for (let j = m.start[k]!, e = m.start[k + 1]!; j < e; j++) {
    const o = m.items[j]! * SEG;
    place(segs, o, x, z);
    const t = AT.t,
      d = AT.d,
      w = widthAt(segs, o, t);
    if (d >= w) continue;
    const f = floorAt(segs, o, AT.f, x, z);
    if (y < f || y >= f + roofAt(segs, o, t, d, w)) continue;
    const h = segs[o + S.ha]! + (segs[o + S.hb]! - segs[o + S.ha]!) * t,
      kk = segs[o + S.ka]! + (segs[o + S.kb]! - segs[o + S.ka]!) * t;
    // The arch: inside the ellipse scaled by q, at least (1 - q) its smaller half axis off it.
    const up = Math.max(0, y - f - kk) / Math.max(1e-6, h - kk);
    const q = Math.sqrt((d / w) * (d / w) + up * up);
    const c = Math.min(w - d, (y - f) * 0.95, (1 - q) * Math.min(w, h - kk));
    if (c > best) best = c;
  }
  return best;
}

/**
 * Where a ray first meets rock, given the terrain's own first hit `groundT` (Heightfield.raycast,
 * null for none): the terrain's hit where the ground there is rock; where it is a void (the ray
 * goes in at a portal, or starts in the mine), the ray is followed through the void in short
 * steps to the rock it meets (and on through the open air past a portal, to the terrain again).
 * Null when it meets none within `maxDistance`. (dx, dy, dz) is a unit vector.
 */
export function mineRay(
  m: MineVoids,
  hf: Heightfield,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDistance: number,
  groundT: number | null,
): number | null {
  let t = groundT;
  for (let guard = 0; guard < 64; guard++) {
    if (t === null) return null;
    const px = ox + dx * t,
      py = oy + dy * t,
      pz = oz + dz * t;
    // The terrain's hit (or the start under it) on rock: a hit.
    if (!inVoid(m, px, py, pz) && !inVoid(m, px, py - UNDER, pz)) return t;
    // In a void: on to the first rock, or out into the air.
    let prev = t;
    let s = t;
    let out = false;
    // (Steps as long as the room there is: the voids' own clearance, so rock as thin as
    // RAY_MIN is met. A fixed 0.2 m step went through slivers of rock where two voids' walls
    // nearly meet, mine collision audit 2026-11-30.)
    let step = RAY_MIN;
    for (;;) {
      s = Math.min(maxDistance, s + step);
      const qx = ox + dx * s,
        qy = oy + dy * s,
        qz = oz + dz * s;
      if (qy >= hf.heightAt(qx, qz)) {
        out = true;
        break;
      }
      const room = voidClearance(m, qx, qy, qz);
      if (room < 0) break;
      if (s >= maxDistance) return null;
      prev = s;
      step = Math.min(RAY_MAX, Math.max(RAY_MIN, room));
    }
    if (out) {
      // Over the terrain again (through a portal or a shaft's collar): the terrain from here on.
      const g = hf.raycast(ox + dx * s, oy + dy * s, oz + dz * s, dx, dy, dz, maxDistance - s);
      t = g ? s + g.distance : null;
      if (t !== null && t <= s + 1e-6) t = s + STEP * 0.5;
      continue;
    }
    // Rock between prev (void) and s: bisect.
    let a = prev,
      b = s;
    for (let i = 0; i < ROUNDS; i++) {
      const c = (a + b) / 2;
      if (inRock(m, hf, ox + dx * c, oy + dy * c, oz + dz * c)) b = c;
      else a = c;
    }
    return b;
  }
  return t;
}

/**
 * The surface normal of the rock at (x, y, z) facing into the mine (bullet marks): the floor's
 * up, or the wall's or arch's facing for the nearest void.
 */
export function rockNormal(
  m: MineVoids,
  x: number,
  y: number,
  z: number,
): [number, number, number] {
  const k = cellOf(m, x, z);
  if (k < 0) return [0, 1, 0];
  const segs = m.segs;
  let best = Infinity,
    nx = 0,
    ny = 1,
    nz = 0;
  for (let j = m.start[k]!, e = m.start[k + 1]!; j < e; j++) {
    const o = m.items[j]! * SEG;
    place(segs, o, x, z);
    const t = AT.t,
      d = AT.d,
      w = widthAt(segs, o, t),
      f = floorAt(segs, o, AT.f, x, z);
    // How far outside (or inside) this void's floor, wall and arch the point is.
    const below = f - y;
    const side = d - w;
    const h = segs[o + S.ha]! + (segs[o + S.hb]! - segs[o + S.ha]!) * t,
      kk = segs[o + S.ka]! + (segs[o + S.kb]! - segs[o + S.ka]!) * t;
    const q = Math.min(1, d / w),
      roof = f + kk + (h - kk) * Math.sqrt(Math.max(0, 1 - q * q));
    const above = y - roof;
    const miss = Math.max(below, side, above);
    if (Math.abs(miss) >= best) continue;
    best = Math.abs(miss);
    // The away-from-the-line direction on the plan.
    const ax = segs[o + S.ax]!,
      az = segs[o + S.az]!,
      len = segs[o + S.len]!;
    const cx = ax + segs[o + S.ux]! * len * t,
      cz = az + segs[o + S.uz]! * len * t;
    let lx = x - cx,
      lz = z - cz;
    const l = Math.hypot(lx, lz) || 1;
    lx /= l;
    lz /= l;
    if (miss === below) {
      nx = 0;
      ny = 1;
      nz = 0;
    } else if (miss === side && y - f <= kk) {
      nx = -lx;
      ny = 0;
      nz = -lz;
    } else {
      // The arch: the ellipse's inward normal at the point's place on it.
      const a = w,
        b = Math.max(0.01, h - kk),
        u = Math.min(1, d / a),
        v = Math.max(0, (y - f - kk) / b);
      const gx = u / a,
        gy = v / b,
        g = Math.hypot(gx, gy) || 1;
      nx = (-lx * gx) / g;
      ny = -gy / g;
      nz = (-lz * gx) / g;
    }
  }
  return [nx, ny, nz];
}

/**
 * A small sphere (radius r) moving from (x, y, z) by (dx, dy, dz) in the mine: the fraction of
 * the move at which its leading point meets rock (0..1), or -1 when it does not (a grenade's
 * fixed step; the rock face is found by bisection).
 */
export function mineSweep(
  m: MineVoids,
  hf: Heightfield,
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  dz: number,
  r: number,
): number {
  const l = Math.hypot(dx, dy, dz);
  if (!(l > 0)) return -1;
  const lx = (dx / l) * r,
    ly = (dy / l) * r,
    lz = (dz / l) * r;
  // Also straight down by r: a rolling grenade rests on the floor, not on its leading point.
  const hits = (t: number) =>
    inRock(m, hf, x + dx * t + lx, y + dy * t + ly, z + dz * t + lz) ||
    inRock(m, hf, x + dx * t, y + dy * t - r, z + dz * t);
  if (!hits(1)) return -1;
  if (hits(0)) return 0;
  let a = 0,
    b = 1;
  for (let i = 0; i < ROUNDS; i++) {
    const c = (a + b) / 2;
    if (hits(c)) b = c;
    else a = c;
  }
  return a;
}

/**
 * The segments whose void meets the terrain's surface: the portals' cuttings and the service
 * shaft's collar, where the terrain is a hole (the renderer cuts it there: terrain.ts).
 */
export function openSegments(m: MineVoids, hf: Heightfield): number[] {
  const out: number[] = [];
  const segs = m.segs;
  for (let i = 0; i < m.count; i++) {
    const o = i * SEG;
    const w = Math.max(segs[o + S.wa]!, segs[o + S.wb]!);
    let hit = false;
    for (let a = 0; a <= 1 && !hit; a += 0.0625)
      for (let s = -1; s <= 1 && !hit; s += 0.125) {
        const x =
          segs[o + S.ax]! + (segs[o + S.bx]! - segs[o + S.ax]!) * a - segs[o + S.uz]! * s * w;
        const z =
          segs[o + S.az]! + (segs[o + S.bz]! - segs[o + S.az]!) * a + segs[o + S.ux]! * s * w;
        if (inVoid(m, x, hf.heightAt(x, z) - 0.05, z)) hit = true;
      }
    // A shaft (no length) samples its disc.
    if (!hit && segs[o + S.len]! === 0)
      for (let r = 0; r <= w && !hit; r += 0.4)
        for (let k = 0; k < 16 && !hit; k++) {
          const x = segs[o + S.ax]! + Math.cos((k / 16) * Math.PI * 2) * r,
            z = segs[o + S.az]! + Math.sin((k / 16) * Math.PI * 2) * r;
          if (inVoid(m, x, hf.heightAt(x, z) - 0.05, z)) hit = true;
        }
    if (hit) out.push(i);
  }
  return out;
}
