import { buildMineVoids, floorAt, S, SEG, type MineVoids } from "./mine";
import { MINE_PORTALS, MINE_SECTORS, MINE_TUNNELS, mineSegments, tunnelLine } from "./mine-layout";
import { mineLamps, type MineLamp } from "./mine-lamps";

/**
 * Iron Peak Mines: the rock's surface, built offline (scripts/br/bake-mine.mjs) from the same
 * voids the collision uses (mine.ts, mine-layout.ts), so the walls players see are where the
 * walls they touch are.
 *
 * The rock is solid where it is under the terrain and outside every void; its surface is the
 * zero set of F = min(terrain + lip − y, sdf − off): `sdf` the (approximate) signed distance to
 * the union of the voids, `off` a deterministic noise that carves the walls and roofs back into
 * the rock (blasted faces, fractures, ledges of layered strata, cave bulges) and only a little
 * the other way (at most `INTRUDE` m into the space bodies move in), and leaves the floors as
 * flat as the collision's. Meshed by surface nets on a 0.5 m grid: one closed surface for the
 * whole union, with no seams where tunnels meet. Only the faces toward the voids are kept (the
 * terrain draws the outside); round the portals the rock stands a little proud of the ground
 * (`lip`), so the cutting's walls meet the terrain's hole with no crack.
 *
 * Lighting is baked per vertex: ambient occlusion, the lamps (mine-lamps.ts) with soft
 * shadows, and the daylight through the portals. Plus four material weights per vertex: the
 * strata's tone, wetness, iron staining and concrete lining (mine-renderer.ts draws them).
 *
 * No three.js: runs in Node (the bake) and in the tests.
 */

/**
 * A chunk's quantisation origin (scripts/br/mine-bake.ts): its centre snapped to the 1/q grid,
 * so every chunk quantises a position to the same grid point and their seams meet exactly.
 */
export function quantOrigin(centre: readonly number[], q: number) {
  return centre.map((v) => Math.round(v * q) / q);
}

export const SURFACE = {
  /** Grid cell (m). */
  cell: 0.5,
  /** Longest stretch of tunnel in one chunk (m): the renderer's unit of drawing and loading. */
  chunkM: 110,
  /** How far the walls may stand into a void (m) — no farther than a body's skin. */
  intrude: 0.12,
  /**
   * The rock's top round a portal against the terrain (m; negative: under it), and the reach of
   * that (m). It stood 0.7 m proud, a ragged pale rim round each cutting, then 0.25 m, still
   * ragged slabs in the grass at exit B's mouth (owner, 2026-12-01: "gaps and needs to be
   * poolished"). The cuttings' retaining walls finish their edges now (mine-structures.ts
   * portalCuttings), so the rock stays just under the grass (never level with it: the two
   * would fight for the same pixels).
   */
  lip: -0.08,
  lipNear: 30,
  /** Light below this is lifted to it (linear): nobody needs more monitor brightness. */
  ambient: [0.05, 0.052, 0.058] as [number, number, number],
  /** Encoded light: value × 255 / LIGHT_MAX in a byte. */
  lightMax: 4,
  /**
   * The open sky's light on rock that sees it (a portal's open cutting, the rim over the
   * terrain): about the sunlit ground's (linear), so a cutting isn't a black pit from outside.
   */
  sky: [0.85, 0.88, 0.94] as [number, number, number],
};

type Ground = { heightAt(x: number, z: number): number };

export type MineGeometry = {
  id: number;
  /** The tunnel it is part of, and that tunnel's visibility sector (MINE_SECTORS). */
  tunnel: string;
  sector: number;
  bounds: [number, number, number, number, number, number];
  /** World positions (3 a vertex). */
  positions: Float32Array;
  indices: Uint32Array;
};

export type MineChunk = MineGeometry & {
  /** Unit normals (3 a vertex), light (RGB + AO, 4 bytes) and material weights (strata tone,
   * wet, iron, concrete). */
  normals: Float32Array;
  light: Uint8Array;
  mat: Uint8Array;
};

// ------------------------------------------------------------------------------------ noise

function hash3(i: number, j: number, k: number) {
  let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(k, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Value noise in [-1, 1], smooth (quintic) between lattice points. */
function vnoise(x: number, y: number, z: number) {
  const i = Math.floor(x),
    j = Math.floor(y),
    k = Math.floor(z);
  const fx = x - i,
    fy = y - j,
    fz = z - k;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10),
    v = fy * fy * fy * (fy * (fy * 6 - 15) + 10),
    w = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const a = hash3(i, j, k),
    b = hash3(i + 1, j, k),
    c = hash3(i, j + 1, k),
    d = hash3(i + 1, j + 1, k),
    e = hash3(i, j, k + 1),
    f = hash3(i + 1, j, k + 1),
    g = hash3(i, j + 1, k + 1),
    h = hash3(i + 1, j + 1, k + 1);
  const x0 = a + (b - a) * u,
    x1 = c + (d - c) * u,
    x2 = e + (f - e) * u,
    x3 = g + (h - g) * u;
  const y0 = x0 + (x1 - x0) * v,
    y1 = x2 + (x3 - x2) * v;
  return (y0 + (y1 - y0) * w) * 2 - 1;
}

function fbm(x: number, y: number, z: number, octaves: number) {
  let s = 0,
    a = 0.5,
    f = 1;
  for (let o = 0; o < octaves; o++) {
    s += a * vnoise(x * f + o * 31.7, y * f + o * 17.3, z * f + o * 11.1);
    a *= 0.5;
    f *= 2.03;
  }
  return s;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------------------------ the field

/** How much each kind of void's walls are carved (m). */
const CARVE: Record<string, number> = {
  rail: 0.3,
  incline: 0.32,
  drift: 0.34,
  chamber: 0.55,
  cave: 0.7,
  shaft: 0.26,
};

/** The rooms partly lined with concrete, and the portals' first metres. */
const LINED = new Set([
  "workshop",
  "ventilation",
  "personnel",
  "storage",
  "junction",
  "rail-station",
]);

type Field = {
  m: MineVoids;
  ground: Ground;
  /** Per segment: its tunnel's index in MINE_TUNNELS, carve amplitude, chunk. */
  tunnelOf: Int32Array;
  carve: Float32Array;
  /** Per segment: 1 in a portal's tunnel (its cutting is lined with walls: never carved forward). */
  cut: Uint8Array;
  chunkOf: Int32Array;
  /** Bake grid of segments (cell GRID m, with a wide margin: distances outside the voids). */
  gx0: number;
  gz0: number;
  cols: number;
  rows: number;
  start: Uint32Array;
  items: Uint32Array;
};

const GRID = 6;
/** How far outside a void its distance is needed (m). */
const REACH = 4;

/** The field the rock is built from (one per bake). */
export type MineField = { field: Field; chunks: Array<{ tunnel: string; sector: number }> };

export function mineField(ground: Ground): MineField {
  const segs = mineSegments();
  const m = buildMineVoids(segs);
  const tunnelOf = new Int32Array(m.count),
    carve = new Float32Array(m.count),
    cut = new Uint8Array(m.count),
    chunkOf = new Int32Array(m.count);
  const chunks: Array<{ tunnel: string; sector: number }> = [];
  let i = 0;
  for (let ti = 0; ti < MINE_TUNNELS.length; ti++) {
    const t = MINE_TUNNELS[ti]!;
    const n = tunnelLine(t).length - 1;
    let run = Infinity;
    for (let k = 0; k < n; k++, i++) {
      const o = i * SEG;
      const len = m.segs[o + S.len]!;
      // A new chunk at the tunnel's start and every chunkM along it (rooms: one chunk).
      if (run + len > SURFACE.chunkM && (k === 0 || (t.kind !== "chamber" && t.kind !== "shaft"))) {
        chunks.push({ tunnel: t.id, sector: MINE_SECTORS.indexOf(t.sector as never) });
        run = 0;
      }
      run += len;
      tunnelOf[i] = ti;
      carve[i] = CARVE[t.kind] ?? 0.3;
      cut[i] = PORTAL_TUNNELS.has(t.id) ? 1 : 0;
      chunkOf[i] = chunks.length - 1;
    }
  }
  // The bake's own segment grid: every segment in each cell its stadium widened by REACH
  // touches.
  const gx0 = Math.floor((m.x0 - REACH) / GRID) * GRID,
    gz0 = Math.floor((m.z0 - REACH) / GRID) * GRID;
  const cols = Math.ceil((m.x1 + REACH - gx0) / GRID) + 1,
    rows = Math.ceil((m.z1 + REACH - gz0) / GRID) + 1;
  const lists: number[][] = Array.from({ length: cols * rows }, () => []);
  for (let s = 0; s < m.count; s++) {
    const o = s * SEG;
    const w = Math.max(m.segs[o + S.wa]!, m.segs[o + S.wb]!) + REACH;
    const c0 = Math.floor((Math.min(m.segs[o + S.ax]!, m.segs[o + S.bx]!) - w - gx0) / GRID),
      c1 = Math.floor((Math.max(m.segs[o + S.ax]!, m.segs[o + S.bx]!) + w - gx0) / GRID),
      r0 = Math.floor((Math.min(m.segs[o + S.az]!, m.segs[o + S.bz]!) - w - gz0) / GRID),
      r1 = Math.floor((Math.max(m.segs[o + S.az]!, m.segs[o + S.bz]!) + w - gz0) / GRID);
    for (let r = Math.max(0, r0); r <= Math.min(rows - 1, r1); r++)
      for (let c = Math.max(0, c0); c <= Math.min(cols - 1, c1); c++) lists[r * cols + c]!.push(s);
  }
  const start = new Uint32Array(cols * rows + 1);
  let total = 0;
  lists.forEach((l, k) => {
    start[k] = total;
    total += l.length;
  });
  start[cols * rows] = total;
  const items = new Uint32Array(total);
  lists.forEach((l, k) => items.set(l, start[k]!));
  return {
    field: { m, ground, tunnelOf, carve, cut, chunkOf, gx0, gz0, cols, rows, start, items },
    chunks,
  };
}

/** Scratch: the nearest segment of the last `sdf` call and its floor there. */
const NEAR = { seg: -1, floor: 0, side: 0, above: 0, crown: 0 };

/**
 * The signed distance (approximate: exact along each of the floor, the wall and the arch) from
 * (x, y, z) to the union of the voids, negative inside; NEAR gets the segment that decided it.
 */
function sdf(F: Field, x: number, y: number, z: number): number {
  const c = Math.floor((x - F.gx0) / GRID),
    r = Math.floor((z - F.gz0) / GRID);
  NEAR.seg = -1;
  if (c < 0 || r < 0 || c >= F.cols || r >= F.rows) return REACH;
  const k = r * F.cols + c;
  const segs = F.m.segs;
  let best = REACH;
  let g: number | undefined;
  for (let j = F.start[k]!, e = F.start[k + 1]!; j < e; j++) {
    const s = F.items[j]!;
    const o = s * SEG;
    const rx = x - segs[o + S.ax]!,
      rz = z - segs[o + S.az]!,
      len = segs[o + S.len]!;
    const free = len > 0 ? rx * segs[o + S.ux]! + rz * segs[o + S.uz]! : 0;
    const a = free < 0 ? 0 : free > len ? len : free;
    const px = rx - segs[o + S.ux]! * a,
      pz = rz - segs[o + S.uz]! * a;
    const t = len > 0 ? a / len : 0,
      fu = len > 0 ? free / len : 0;
    const d = Math.sqrt(px * px + pz * pz);
    const w = segs[o + S.wa]! + (segs[o + S.wb]! - segs[o + S.wa]!) * t;
    const side = d - w;
    if (side > best) continue;
    const fl = floorAt(segs, o, fu, x, z);
    const h = segs[o + S.ha]! + (segs[o + S.hb]! - segs[o + S.ha]!) * t,
      kk = segs[o + S.ka]! + (segs[o + S.kb]! - segs[o + S.ka]!) * t;
    const q = d < w ? d / w : 1;
    const roof = fl + kk + (h - kk) * Math.sqrt(1 - q * q);
    let v = Math.max(side, fl - y, y - roof);
    // In a portal's open cutting (the ground under the bore's crown there) the arch's shoulders
    // are not drawn: the cutting's concrete walls go straight up from the floor, and the rock
    // over the springing stood in front of them as pale sheets (owner, 2026-12-01). (Drawn
    // only: the collision keeps them, behind the walls' faces.) Per segment, so the union
    // stays whole; eased in as the ground comes down under the crown.
    if (F.cut[s] && side < 0 && y > fl + kk) {
      g ??= F.ground.heightAt(x, z);
      const k = smooth(fl + h, fl + h - 0.8, g);
      if (k > 0) v += (Math.min(v, Math.max(side, fl - y)) - v) * k;
    }
    if (v < best) {
      best = v;
      NEAR.seg = s;
      NEAR.floor = fl;
      NEAR.side = side;
      NEAR.above = y - fl - kk;
      NEAR.crown = fl + h;
    }
  }
  return best;
}

/** How far the rock is carved back (+) or stands forward (−) at a point near segment `s`. */
function carveAt(F: Field, s: number, x: number, y: number, z: number, floor: number) {
  const A = F.carve[s]!;
  // Floors stay put (bodies stand on the collision's floor); walls and roofs are carved.
  const up = y - floor;
  const wall = smooth(0.12, 0.9, up);
  const big = fbm(x * 0.21, y * 0.27, z * 0.21, 2);
  const fine = fbm(x * 1.1 + 7.1, y * 1.3, z * 1.1 - 3.3, 2);
  // Layered strata: ledges a few centimetres deep every metre or two up the walls.
  const strata = Math.sin(y * 2.3 + big * 3.4) * 0.5 + 0.5;
  const off = A * (0.24 + 0.55 * big + 0.22 * fine + 0.18 * strata * strata);
  // (In a portal's tunnel the rock never stands forward of the void: the cuttings' concrete
  // walls stand on its walls, and rock a few centimetres proud showed through them in patches.)
  // And within a metre and a half of the ground over it, carved back well behind them: the
  // rock's corner with the ground there is meshed as a bevel half a cell wide, and that bevel
  // stood in front of the walls' faces as a pale sloping sheet.
  if (F.cut[s]) {
    const g = F.ground.heightAt(x, z);
    // (The walls only, under the arch's springing; the roof carved little, 0.15 m at most:
    // carved up, the roof over a mouth where the ground over it is thin had no rock left, and
    // the sky showed through it from inside, owner 2026-12-01.)
    const c =
      NEAR.above < 0
        ? Math.max(0.04, off) + 0.7 * smooth(g - 1.6, g - 0.5, y)
        : Math.min(Math.max(0.04, off), 0.15);
    return c * wall + (1 - wall) * 0.01 * fine;
  }
  return Math.max(-SURFACE.intrude, off) * wall + (1 - wall) * 0.01 * fine;
}

/** The tunnels out to the portals with a cutting (mine-structures.ts portalCuttings). */
const PORTAL_TUNNELS = new Set([
  "t1-q",
  "a-portal",
  "b-portal",
  "c-house",
  "c-house-n",
  "c-house-s",
  "c-house-w",
  "c-house-e",
]);

/** Rock proud of the terrain round the portals (m). */
function lipAt(x: number, z: number) {
  let best = Infinity;
  for (const p of MINE_PORTALS) best = Math.min(best, Math.hypot(p.x - x, p.z - z));
  return SURFACE.lip * smooth(SURFACE.lipNear, SURFACE.lipNear - 10, best);
}

/** The solid field: > 0 in rock. Also sets NEAR. */
function solid(F: Field, x: number, y: number, z: number) {
  const d = sdf(F, x, y, z);
  const s = NEAR.seg;
  const vis = s >= 0 ? d - carveAt(F, s, x, y, z, NEAR.floor) : d;
  const g = F.ground.heightAt(x, z);
  const top = g + lipAt(x, z);
  return Math.min(top - y, vis);
}

/** Whether an air point is in a void (the faces toward it are drawn), not the open sky. */
function voidAir(F: Field, x: number, y: number, z: number) {
  const d = sdf(F, x, y, z);
  const s = NEAR.seg;
  return (s >= 0 ? d - carveAt(F, s, x, y, z, NEAR.floor) : d) <= 0;
}

/**
 * The lamps as they hang on the rock as drawn (owner, 2026-12-01: "fix the lamp in the air"):
 * mine-lamps.ts hangs each 0.3 m inside its void's wall, but the drawn walls are carved back
 * from the void by up to most of a metre (carveAt: deepest in the caves and the big rooms), so
 * a lamp hung in the air off them. Each wall lamp is moved along its facing until its back is
 * a few centimetres into the rock there (the drawn surface is the field's zero to within its
 * grid); a hanging lamp (no wall) gets the length of its hanger up to the roof over it.
 * Shared by the bake (its light) and the renderer (its fixture), so both have it in one place.
 */
const SEATED = new WeakMap<MineField, MineLamp[]>();
/** The field's lamps, seated (once a field). */
export function fieldLamps(mf: MineField): MineLamp[] {
  let l = SEATED.get(mf);
  if (!l) {
    l = seatLamps(
      mf,
      mineLamps((x, z) => mf.field.ground.heightAt(x, z)),
    );
    SEATED.set(mf, l);
  }
  return l;
}

/** Whether (x, y, z) is in the rock as drawn (the field the surface is meshed from). */
export function drawnRock(mf: MineField, x: number, y: number, z: number) {
  return solid(mf.field, x, y, z) > 0;
}

export function seatLamps(mf: MineField, lamps: readonly MineLamp[]): MineLamp[] {
  const F = mf.field;
  const STEP = 0.02,
    FAR = 3;
  return lamps
    .map((l): MineLamp | null => {
      if (l.kind === "daylight") return l;
      const [fx, fz] = l.face;
      if (!fx && !fz) {
        // Up to the roof (the drawn one), for the hanger.
        let up = 0;
        while (up < 30 && solid(F, l.x, l.y + up, l.z) <= 0) up += 0.1;
        return up > 0.1 && up < 30 ? { ...l, hang: up } : l;
      }
      // Toward the wall (against the facing) to where the rock begins, or out of it if the lamp
      // stands in the rock already (a wall standing forward of the void). Where there is no
      // wall behind it (a lamp's place in a junction's mouth, a room's round end), the nearest
      // rock round it instead, and it turns to face out of that.
      if (solid(F, l.x, l.y, l.z) > 0) {
        let d = 0;
        while (d > -0.6 && solid(F, l.x + fx * -d, l.y, l.z + fz * -d) > 0) d -= STEP;
        return place(l, fx, fz, d);
      }
      let best: [number, number, number] | null = null;
      for (const turn of TURNS) {
        const c = Math.cos(turn),
          sn = Math.sin(turn);
        const tx = fx * c - fz * sn,
          tz = fx * sn + fz * c;
        const d = toRock(F, l.x, l.y, l.z, -tx, -tz, best ? best[0] : turn === 0 ? FAR : 1.5);
        if (d < Infinity) best = [d, tx, tz];
      }
      return best ? place(l, best[1], best[2], best[0]) : null;
    })
    .filter((l): l is MineLamp => l !== null);
}

/**
 * How far from (x, y, z) along (dx, dz) the drawn rock begins (to within 6 mm), or Infinity
 * if not within `far` m: 0.1 m steps, then halved.
 */
function toRock(F: Field, x: number, y: number, z: number, dx: number, dz: number, far: number) {
  let d = 0;
  while (d < far && solid(F, x + dx * d, y, z + dz * d) <= 0) d += 0.1;
  if (d >= far) return Infinity;
  if (d === 0) return 0;
  let lo = d - 0.1,
    hi = d;
  for (let k = 0; k < 4; k++) {
    const mid = (lo + hi) / 2;
    if (solid(F, x + dx * mid, y, z + dz * mid) > 0) hi = mid;
    else lo = mid;
  }
  return hi;
}

/** The headings tried round a lamp's own for a wall to hang on (radians). */
const TURNS = [0, 0.5, -0.5, 1, -1, 1.57, -1.57, 2.1, -2.1, 2.6, -2.6, Math.PI];

/** A wall lamp moved `d` m against facing (tx, tz) onto the rock there. */
function place(l: MineLamp, tx: number, tz: number, d: number): MineLamp {
  // (The fixture is 0.14 m deep, drawn 0.06 m out of its point: its point 0.02 m into the
  // rock puts its back 0.03 m in, its face 0.11 m out.)
  const back = d + 0.02;
  return { ...l, x: l.x - tx * back, z: l.z - tz * back, face: [tx, tz] };
}

// ------------------------------------------------------------------------- surface nets

const C = SURFACE.cell;
/** Packed grid key: x 0..2^14, y 0..2^10, z 0..2^13 over the mine's box. */
type Keys = { x0: number; y0: number; z0: number };
const key = (i: number, j: number, k: number) => i + 16384 * (k + 8192 * j);

/** Phase times of the last build (ms), for the bake's log. */
export const TIMES = { cells: 0, faces: 0, cellCount: 0, points: 0 };

/** Every chunk of the mine's rock surface (geometry: light and material by bakeMineChunk). */
export function buildMineGeometry(mf: MineField): MineGeometry[] {
  const T0 = performance.now();
  const { field: F, chunks: chunkInfo } = mf;
  const m = F.m;
  const K: Keys = {
    x0: Math.floor((m.x0 - REACH) / C) - 2,
    y0: Math.floor((m.y0 - 3) / C) - 2,
    z0: Math.floor((m.z0 - REACH) / C) - 2,
  };
  // The grid's points' field values, evaluated once each, in bricks of 16³ points.
  const bricks = new Map<number, Float32Array>();
  let points = 0;
  const at = (i: number, j: number, k: number) => {
    const bk = key(i >> 4, j >> 4, k >> 4);
    let b = bricks.get(bk);
    if (!b) {
      b = new Float32Array(4096).fill(NaN);
      bricks.set(bk, b);
    }
    const o = (i & 15) + ((k & 15) << 4) + ((j & 15) << 8);
    let v = b[o]!;
    if (v !== v) {
      v = solid(F, (i + K.x0) * C, (j + K.y0) * C, (k + K.z0) * C);
      b[o] = v;
      points++;
    }
    return v;
  };
  // Candidate cells: within a band round each segment's surface (by its own distance).
  const cells = new Set<number>();
  const segs = m.segs;
  for (let s = 0; s < m.count; s++) {
    const o = s * SEG;
    const w = Math.max(segs[o + S.wa]!, segs[o + S.wb]!) + 1.4;
    const y0 = Math.min(segs[o + S.ya]!, segs[o + S.yb]!) - 1.2,
      y1 = Math.max(segs[o + S.ya]! + segs[o + S.ha]!, segs[o + S.yb]! + segs[o + S.hb]!) + 1.4;
    const i0 = Math.floor((Math.min(segs[o + S.ax]!, segs[o + S.bx]!) - w) / C) - K.x0,
      i1 = Math.ceil((Math.max(segs[o + S.ax]!, segs[o + S.bx]!) + w) / C) - K.x0,
      k0 = Math.floor((Math.min(segs[o + S.az]!, segs[o + S.bz]!) - w) / C) - K.z0,
      k1 = Math.ceil((Math.max(segs[o + S.az]!, segs[o + S.bz]!) + w) / C) - K.z0,
      j0 = Math.floor(y0 / C) - K.y0,
      j1 = Math.ceil(y1 / C) - K.y0;
    for (let k = k0; k <= k1; k++)
      for (let i = i0; i <= i1; i++) {
        const cx = (i + K.x0 + 0.5) * C,
          cz = (k + K.z0 + 0.5) * C;
        // The cell column's distance to this segment's line on the plan, first: most of a
        // diagonal segment's box is far from it.
        const rx = cx - segs[o + S.ax]!,
          rz = cz - segs[o + S.az]!,
          len = segs[o + S.len]!;
        let a = len > 0 ? rx * segs[o + S.ux]! + rz * segs[o + S.uz]! : 0;
        a = a < 0 ? 0 : a > len ? len : a;
        const d = Math.hypot(rx - segs[o + S.ux]! * a, rz - segs[o + S.uz]! * a);
        if (d > w) continue;
        // Well inside the walls only the floor's and the roof's bands can hold the surface.
        const t = len > 0 ? a / len : 0;
        const wt = segs[o + S.wa]! + (segs[o + S.wb]! - segs[o + S.wa]!) * t;
        const inner = d < wt - 1.6;
        const fl = segs[o + S.ya]! + (segs[o + S.yb]! - segs[o + S.ya]!) * t;
        const ht = segs[o + S.ha]! + (segs[o + S.hb]! - segs[o + S.ha]!) * t,
          kt = segs[o + S.ka]! + (segs[o + S.kb]! - segs[o + S.ka]!) * t;
        const q = Math.min(1, d / wt);
        const roof = fl + kt + (ht - kt) * Math.sqrt(1 - q * q);
        const jf0 = Math.floor((fl - 1.2) / C) - K.y0,
          jf1 = Math.ceil((fl + 1) / C) - K.y0,
          jr0 = Math.floor((roof - 1.6) / C) - K.y0,
          jr1 = Math.ceil((roof + 1.6) / C) - K.y0;
        for (let j = j0; j <= j1; j++) {
          if (inner && j > jf1 && j < jr0) continue;
          if (inner && (j < jf0 || j > jr1)) continue;
          const kk = key(i, j, k);
          if (cells.has(kk)) continue;
          const v = sdf(F, cx, (j + K.y0 + 0.5) * C, cz);
          if (v > -0.9 && v < 1.5) cells.add(kk);
        }
      }
  }
  const T1 = performance.now();
  // A vertex in every cell the surface crosses: the mean of its edges' crossings.
  const vertexOf = new Map<number, number>();
  const pos: number[] = [];
  const cellVertex = (i: number, j: number, k: number): number => {
    const kk = key(i, j, k);
    const known = vertexOf.get(kk);
    if (known !== undefined) return known;
    const v: number[] = [];
    for (let n = 0; n < 8; n++) v.push(at(i + (n & 1), j + ((n >> 2) & 1), k + ((n >> 1) & 1)));
    let sx = 0,
      sy = 0,
      sz = 0,
      count = 0;
    // The 12 edges: pairs of corners differing in one bit.
    for (let a = 0; a < 8; a++)
      for (const bit of [1, 2, 4]) {
        if (a & bit) continue;
        const b = a | bit;
        const va = v[a]!,
          vb = v[b]!;
        if (va > 0 === vb > 0) continue;
        const t = va / (va - vb);
        const ax = a & 1,
          ay = (a >> 2) & 1,
          az = (a >> 1) & 1;
        const bx = b & 1,
          by = (b >> 2) & 1,
          bz = (b >> 1) & 1;
        sx += ax + (bx - ax) * t;
        sy += ay + (by - ay) * t;
        sz += az + (bz - az) * t;
        count++;
      }
    const idx = pos.length / 3;
    pos.push((i + K.x0 + sx / count) * C, (j + K.y0 + sy / count) * C, (k + K.z0 + sz / count) * C);
    vertexOf.set(kk, idx);
    return idx;
  };
  // Faces: a quad round every grid edge the surface crosses (from the cell at its low end),
  // kept when its air end is in a void, given to the chunk of that cell's nearest segment.
  const quads: number[][] = chunkInfo.map(() => []);
  const AX = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ] as const;
  // Every grid edge of every candidate cell (its 12, not only the three at its low corner): a
  // crossing is then emitted when any of the four cells round it is a candidate, so a cell the
  // distance band missed (the arch's distance is steep near the springing) leaves no hole.
  const done = new Set<number>();
  const edge = (i: number, j: number, k: number, a: number) => {
    const ek = key(i, j, k) * 3 + a;
    if (done.has(ek)) return;
    done.add(ek);
    const [dx, dy, dz] = AX[a]!;
    const v0 = at(i, j, k),
      v1 = at(i + dx, j + dy, k + dz);
    if (v0 > 0 === v1 > 0) return;
    // The air end must be in a void (not the open air over the terrain).
    const air0 = v0 <= 0;
    const ai = air0 ? i : i + dx,
      aj = air0 ? j : j + dy,
      ak = air0 ? k : k + dz;
    if (!voidAir(F, (ai + K.x0) * C, (aj + K.y0) * C, (ak + K.z0) * C)) return;
    // The four cells round the edge: the other two axes' −1 offsets.
    const b = (a + 1) % 3,
      c = (a + 2) % 3;
    const ob = AX[b]!,
      oc = AX[c]!;
    const q0 = cellVertex(i, j, k),
      q1 = cellVertex(i - ob[0], j - ob[1], k - ob[2]),
      q2 = cellVertex(i - ob[0] - oc[0], j - ob[1] - oc[1], k - ob[2] - oc[2]),
      q3 = cellVertex(i - oc[0], j - oc[1], k - oc[2]);
    // Given to the chunk of the low-corner cell's nearest segment; facing the air (the winding
    // flips with which end is solid).
    sdf(F, (i + K.x0 + 0.5) * C, (j + K.y0 + 0.5) * C, (k + K.z0 + 0.5) * C);
    const owner = NEAR.seg >= 0 ? F.chunkOf[NEAR.seg]! : 0;
    if (air0) quads[owner]!.push(q0, q3, q2, q1);
    else quads[owner]!.push(q0, q1, q2, q3);
  };
  for (const kk of cells) {
    const i = kk % 16384,
      k = Math.floor(kk / 16384) % 8192,
      j = Math.floor(kk / (16384 * 8192));
    // A cell with no crossing has none on its edges either.
    const v = at(i, j, k) > 0;
    let mixed = false;
    for (let n = 1; n < 8 && !mixed; n++)
      if (at(i + (n & 1), j + ((n >> 2) & 1), k + ((n >> 1) & 1)) > 0 !== v) mixed = true;
    if (!mixed) continue;
    for (let d1 = 0; d1 <= 1; d1++)
      for (let d2 = 0; d2 <= 1; d2++) {
        edge(i, j + d1, k + d2, 0);
        edge(i + d1, j, k + d2, 1);
        edge(i + d1, j + d2, k, 2);
      }
  }
  const T2 = performance.now();
  const nv = pos.length / 3;
  const used = new Uint8Array(nv);
  for (const list of quads) for (const q of list) used[q] = 1;
  const T3 = performance.now();
  TIMES.cells = T1 - T0;
  TIMES.faces = T2 - T1;

  TIMES.cellCount = cells.size;
  TIMES.points = points;
  // The chunks: their own vertices, quads split along the shorter diagonal.
  const out: MineGeometry[] = [];
  quads.forEach((list, id) => {
    if (!list.length) return;
    const local = new Map<number, number>();
    const take = (g: number) => {
      let l = local.get(g);
      if (l === undefined) {
        l = local.size;
        local.set(g, l);
      }
      return l;
    };
    const idx: number[] = [];
    for (let q = 0; q < list.length; q += 4) {
      const a = list[q]!,
        b = list[q + 1]!,
        c = list[q + 2]!,
        d = list[q + 3]!;
      const ac = dist2(pos, a, c),
        bd = dist2(pos, b, d);
      const [la, lb, lc, ld] = [take(a), take(b), take(c), take(d)];
      if (ac <= bd) idx.push(la, lb, lc, la, lc, ld);
      else idx.push(la, lb, ld, lb, lc, ld);
    }
    const n = local.size;
    const P = new Float32Array(n * 3);
    const bounds: MineChunk["bounds"] = [
      Infinity,
      Infinity,
      Infinity,
      -Infinity,
      -Infinity,
      -Infinity,
    ];
    for (const [g, l] of local) {
      for (let e = 0; e < 3; e++) {
        P[l * 3 + e] = pos[g * 3 + e]!;
        bounds[e] = Math.min(bounds[e]!, pos[g * 3 + e]!);
        bounds[e + 3] = Math.max(bounds[e + 3]!, pos[g * 3 + e]!);
      }
    }
    out.push({
      id,
      tunnel: chunkInfo[id]!.tunnel,
      sector: chunkInfo[id]!.sector,
      bounds,
      positions: P,
      indices: new Uint32Array(idx),
    });
  });
  return out;
}

const dist2 = (p: number[], a: number, b: number) =>
  (p[a * 3]! - p[b * 3]!) ** 2 +
  (p[a * 3 + 1]! - p[b * 3 + 1]!) ** 2 +
  (p[a * 3 + 2]! - p[b * 3 + 2]!) ** 2;

// ------------------------------------------------------------------------------- lighting

/** Air distance at a point (≥ 0 in the void): the base distance, without the carving. */
const airAt = (F: Field, x: number, y: number, z: number) => {
  const d = -sdf(F, x, y, z);
  return Math.min(d, F.ground.heightAt(x, z) + 50 - y);
};

/** 0 (shadowed) … 1 (lit): a soft march from the point toward the light through the voids. */
function shadow(F: Field, x: number, y: number, z: number, lx: number, ly: number, lz: number) {
  const dx = lx - x,
    dy = ly - y,
    dz = lz - z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.6) return 1;
  const ux = dx / dist,
    uy = dy / dist,
    uz = dz / dist;
  let t = 0.35,
    k = 1;
  for (let i = 0; i < 28 && t < dist - 0.4; i++) {
    const a = airAt(F, x + ux * t, y + uy * t, z + uz * t);
    if (a < 0.02) return 0;
    k = Math.min(k, (6 * a) / t);
    t += Math.max(0.3, Math.min(3, a * 0.9));
  }
  return Math.max(0, Math.min(1, k));
}

/** Directions over the upper hemisphere the sky is looked for along (unit vectors). */
const SKY_DIRS: Array<[number, number, number]> = [[0, 1, 0]];
for (let k = 0; k < 8; k++) {
  const a = (k * Math.PI) / 4,
    e = (50 * Math.PI) / 180;
  SKY_DIRS.push([Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)]);
}
for (let k = 0; k < 8; k++) {
  const a = ((k + 0.5) * Math.PI) / 4,
    e = (18 * Math.PI) / 180;
  SKY_DIRS.push([Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)]);
}

/**
 * 0 … 1: how much of the open sky the point sees, weighted by its facing (a portal's open
 * cutting, the rock's rim over the terrain). March each direction through the voids until it
 * comes out over the terrain (sky) or meets rock.
 */
function skyAt(F: Field, x: number, y: number, z: number, nx: number, ny: number, nz: number) {
  const g = F.ground.heightAt(x, z);
  // Deep under the mountain (no way up to the sky within reach): none.
  if (g - y > 16) return 0;
  let vis = 0,
    sum = 0;
  for (const [dx, dy, dz] of SKY_DIRS) {
    const w = Math.max(0, (nx * dx + ny * dy + nz * dz) * 0.5 + 0.5);
    if (w <= 0) continue;
    sum += w;
    let t = 0.3;
    for (let i = 0; i < 40 && t < 48; i++) {
      const px = x + dx * t + nx * 0.1,
        py = y + dy * t + ny * 0.1,
        pz = z + dz * t + nz * 0.1;
      if (py > F.ground.heightAt(px, pz) + 0.3) {
        vis += w;
        break;
      }
      const a = -sdf(F, px, py, pz);
      if (a < 0.02) break;
      t += Math.max(0.3, Math.min(3, a * 0.9));
    }
  }
  return sum > 0 ? vis / sum : 0;
}

/** A chunk's light and material, for its vertices as they are (after any simplification). */
export function bakeMineChunk(
  mf: MineField,
  g: MineGeometry,
  lamps: MineLamp[] = fieldLamps(mf),
): MineChunk {
  const F = mf.field;
  const pos = g.positions;
  const nv = pos.length / 3;
  const used = new Uint8Array(nv).fill(1);
  // Normals: the solid field's gradient (out of the rock).
  const normals = new Float32Array(nv * 3);
  const h = 0.2;
  for (let v = 0; v < nv; v++) {
    const x = pos[v * 3]!,
      y = pos[v * 3 + 1]!,
      z = pos[v * 3 + 2]!;
    let nx = solid(F, x - h, y, z) - solid(F, x + h, y, z),
      ny = solid(F, x, y - h, z) - solid(F, x, y + h, z),
      nz = solid(F, x, y, z - h) - solid(F, x, y, z + h);
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    normals[v * 3] = nx;
    normals[v * 3 + 1] = ny;
    normals[v * 3 + 2] = nz;
  }
  return {
    ...g,
    normals,
    light: bakeLight(F, pos, normals, used, lamps),
    mat: bakeMaterial(F, pos, normals, used),
  };
}

function bakeLight(
  F: Field,
  pos: ArrayLike<number>,
  normals: Float32Array,
  used: Uint8Array,
  lamps: MineLamp[],
) {
  const nv = pos.length / 3;
  const out = new Uint8Array(nv * 4);
  // A grid of the lamps (24 m cells) by reach.
  const LG = 24;
  const grid = new Map<number, number[]>();
  lamps.forEach((l, i) => {
    const r = l.range;
    for (let gx = Math.floor((l.x - r) / LG); gx <= Math.floor((l.x + r) / LG); gx++)
      for (let gz = Math.floor((l.z - r) / LG); gz <= Math.floor((l.z + r) / LG); gz++) {
        const k = gx * 100003 + gz;
        const list = grid.get(k);
        if (list) list.push(i);
        else grid.set(k, [i]);
      }
  });
  const [ar, ag, ab] = SURFACE.ambient;
  const enc = 255 / SURFACE.lightMax;
  for (let v = 0; v < nv; v++) {
    if (!used[v]) continue;
    const x = pos[v * 3]!,
      y = pos[v * 3 + 1]!,
      z = pos[v * 3 + 2]!;
    const nx = normals[v * 3]!,
      ny = normals[v * 3 + 1]!,
      nz = normals[v * 3 + 2]!;
    // Ambient occlusion: how much rock is near the point, out along its normal.
    let occ = 0;
    for (const [d, wgt] of [
      [0.3, 0.35],
      [0.8, 0.3],
      [1.8, 0.22],
      [3.6, 0.13],
    ] as const) {
      const a = airAt(F, x + nx * d, y + ny * d, z + nz * d);
      occ += (wgt * Math.max(0, d - a)) / d;
    }
    const ao = Math.max(0.25, 1 - occ);
    let r = 0,
      g = 0,
      b = 0;
    // The open sky where it is seen (not occluded again: what hides it is in its march).
    const sky = skyAt(F, x, y, z, nx, ny, nz);
    // (A portal's daylight is the sky's light carried in: on rock that sees the sky itself it
    // was that light twice over, and a cutting's floor burnt white in the sun.)
    const dayK = Math.max(0, 1 - sky * 3);
    const list = grid.get(Math.floor(x / LG) * 100003 + Math.floor(z / LG)) ?? [];
    for (const li of list) {
      const l = lamps[li]!;
      const dx = l.x - x,
        dy = l.y - y,
        dz = l.z - z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist >= l.range) continue;
      // Wrapped Lambert (the rough rock scatters), inverse square with a near core, and a
      // window to nothing at the reach.
      const ndl = (nx * dx + ny * dy + nz * dz) / (dist || 1);
      const wrap = Math.max(0, (ndl + 0.35) / 1.35);
      const core = l.kind === "daylight" ? 6 : l.kind === "flood" ? 4 : 1.6;
      const fall = 1 / (1 + (dist / core) ** 2);
      const win = (1 - (dist / l.range) ** 4) ** 2;
      const s = shadow(F, x + nx * 0.12, y + ny * 0.12, z + nz * 0.12, l.x, l.y, l.z);
      const e = wrap * fall * win * s * (l.kind === "daylight" ? dayK : 1);
      r += l.color[0] * e;
      g += l.color[1] * e;
      b += l.color[2] * e;
    }
    // A floor of light everywhere (never black), the occlusion over the lamps' and that.
    const q = ao;
    out[v * 4] = Math.min(255, Math.round(((ar + r) * q + SURFACE.sky[0] * sky) * enc));
    out[v * 4 + 1] = Math.min(255, Math.round(((ag + g) * q + SURFACE.sky[1] * sky) * enc));
    out[v * 4 + 2] = Math.min(255, Math.round(((ab + b) * q + SURFACE.sky[2] * sky) * enc));
    out[v * 4 + 3] = Math.round(ao * 255);
  }
  return out;
}

// ------------------------------------------------------------------------------- material

/** The flooded cave's water level (mine-renderer.ts draws it). */
export const MINE_WATER = { level: 92.45, sector: "flooded" };

function bakeMaterial(F: Field, pos: ArrayLike<number>, normals: Float32Array, used: Uint8Array) {
  const nv = pos.length / 3;
  const out = new Uint8Array(nv * 4);
  for (let v = 0; v < nv; v++) {
    if (!used[v]) continue;
    const x = pos[v * 3]!,
      y = pos[v * 3 + 1]!,
      z = pos[v * 3 + 2]!;
    sdf(F, x, y, z);
    const s = NEAR.seg;
    const t = s >= 0 ? MINE_TUNNELS[F.tunnelOf[s]!]! : null;
    const up = y - NEAR.floor;
    // Strata: bands of darker and lighter stone, warped.
    const warp = fbm(x * 0.05, y * 0.11, z * 0.05, 2);
    const band = Math.sin((y + warp * 6) * 1.7) * 0.5 + 0.5;
    const tone = Math.max(
      0,
      Math.min(1, 0.5 + 0.35 * (band - 0.5) + 0.3 * fbm(x * 0.3, y * 0.3, z * 0.3, 2)),
    );
    // Wet: the flooded cave, the old shaft's foot, seeps lower down the caves' walls.
    let wet = 0;
    if (t && (t.sector === "flooded" || t.id === "old-shaft"))
      wet = smooth(MINE_WATER.level + 2.5, MINE_WATER.level + 0.2, y) + 0.35;
    if (t && t.kind === "cave")
      wet += smooth(0.25, 0.55, fbm(x * 0.13, y * 0.4, z * 0.13, 2)) * 0.6;
    // Iron staining in veins (rust-orange streaks, longer down the walls).
    const vein = Math.abs(fbm(x * 0.09 + 5, y * 0.05, z * 0.09 - 2, 3));
    const iron =
      smooth(0.08, 0.015, vein) * 0.9 + smooth(0.45, 0.7, fbm(x * 0.4, y * 0.9, z * 0.4, 2)) * 0.25;
    // Concrete lining: the rooms' lower walls, and the portals' first metres.
    let concrete = 0;
    if (t && LINED.has(t.id) && normals[v * 3 + 1]! < 0.6) concrete = smooth(3.2, 2.6, up);
    for (const p of MINE_PORTALS)
      if (
        p.id !== "B" &&
        p.id !== "C" &&
        Math.hypot(p.x - x, p.z - z) < 22 &&
        normals[v * 3 + 1]! < 0.7
      )
        concrete = Math.max(concrete, smooth(22, 16, Math.hypot(p.x - x, p.z - z)));
    out[v * 4] = Math.round(tone * 255);
    out[v * 4 + 1] = Math.round(Math.min(1, wet) * 255);
    out[v * 4 + 2] = Math.round(Math.min(1, iron) * 255);
    out[v * 4 + 3] = Math.round(Math.min(1, concrete) * 255);
  }
  return out;
}
