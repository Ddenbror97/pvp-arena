import { STEP_HEIGHT } from "../map";
import type { StaticWorld } from "./static-world";

/**
 * Ways on foot for the bots (owner, 2026-12-10: "many bots now dont loot items … standing still
 * in buildings"). Bots used to walk in a straight line at what they wanted and take a sideways
 * detour when something stopped them: inside a building that left them against the inner walls,
 * short of loot on the floor above, and in the gas still inside a room (bot-only matches,
 * scripts/br/bot-sim: 51–70 of 99 deaths to the gas, 70 % of them under a roof).
 *
 * A search over a 2.5-D grid laid on the collision world itself (the hull a player has, its
 * step, the drops a bot takes without hurting): rooms, doorways, stairs, ramps, decks and
 * roofs, with nothing baked. Each cell keeps the floor it stands on, so one column holds every
 * storey. A* within a square round the bot; a goal outside it, or out of reach, gives the way to
 * the best place found (out in the open and nearest the goal), so a bot heads out of a building
 * toward a far circle. Plans are cheap enough for a few a tick (`NAV.maxNodes` cells at most),
 * and a straight walkable line needs none.
 */
export const NAV = {
  /** Grid step (m). With `hullR` every 0.8 m doorway has a cell centre the hull fits through. */
  cell: 0.4,
  /** Hull tested on the way: narrower than the body (0.35 m), as the movement slides round edges. */
  hullR: 0.2,
  /** Footprint the floor is found under: the body's own (the movement stands on its edge). */
  footR: 0.35,
  /** Standing hull height (eye 1.6 m plus head room). */
  hullH: 1.75,
  /** Deepest drop taken on the way (m): under BOT_LEDGE (movement.ts), where a fall starts to hurt. */
  drop: 3.2,
  /**
   * …and for a bot shut in (a roof with no way down, a balcony): a jump that costs it a little
   * health (fall damage from 3.6 m: 7.5 m takes about a third).
   */
  escapeDrop: 7.5,
  /** Cells searched at most per plan (fewer for a near goal: `budget`). */
  maxNodes: 6000,
  /** Half side of the square a plan searches (m). */
  half: 46,
  /** Straight line checked before any search (m; checked again as the bot goes). */
  line: 14,
  /**
   * Work a tick for all a match's bots' searches together: a cell searched costs `cellWork`
   * (its four steps and the room beyond each, most worked out: the bots roam the whole island),
   * a straight line 2. The same whatever the step table holds (it is the island's, shared by
   * the isolate's matches): a cost by what was remembered made a match's bots depend on what
   * other matches had searched, and on whether it was restored from a checkpoint. Per match, so
   * set for three rooms in an isolate (br-runtime's three rooms, 2026-12-10: tick p99 11 ms;
   * 14 with 1500 shared by the isolate as before, 8.7 before the bots searched at all).
   */
  work: 600,
  cellWork: 3.5,
  /** …and for one bot's. */
  workPerBot: 600,
  /** Searches going on at once in a match (each holds its cells, 0.6 MB at most). */
  searches: 4,
} as const;

export type NavPoint = { x: number; y: number; z: number };
export type NavPlan = {
  /** Waypoints after the start (x, y, z), the last one the goal or the best place found. */
  pts: number[];
  /** The goal itself was reached (else the way goes as near as it could). */
  reached: boolean;
  /** Every place it could get to was searched (shut in, or the goal out of reach). */
  exhausted?: boolean;
};

/** How far along the found cells the string-pulling looks for a straight walk (cells). */
const PULL = [12, 6, 3, 1];
const SPAN = Math.ceil(NAV.half / NAV.cell);
const SIDE = SPAN * 2 + 1;
const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

/**
 * The floor a hull stands on at x/z coming from feet at `y`, or NaN where it cannot go: a step up
 * to STEP_HEIGHT (or walkable terrain), a drop up to NAV.drop, and room for the hull there and
 * half-way (corners are not cut through).
 */
export function stepTo(
  w: StaticWorld,
  x: number,
  y: number,
  z: number,
  nx: number,
  nz: number,
  run: number,
): number {
  const ny = climb(w, x, y, z, nx, nz, run);
  if (Number.isNaN(ny) || y - ny > NAV.drop || !clear(w, nx, ny, nz)) return NaN;
  // (A diagonal step: half-way too, so corners are not cut. Straight steps overlap already.)
  if (run > NAV.cell * 1.2) {
    const my = Math.max(y, ny);
    if (!clear(w, (x + nx) / 2, my, (z + nz) / 2)) return NaN;
  }
  return ny;
}

/** Room for the standing hull on the floor at y. */
const clear = (w: StaticWorld, x: number, y: number, z: number) =>
  !w.blocked(x, y + 0.05, z, NAV.hullH, NAV.hullR);

/** The floor reached walking from (x, y, z) to (nx, nz), or NaN (too steep, or too deep a drop). */
function climb(
  w: StaticWorld,
  x: number,
  y: number,
  z: number,
  nx: number,
  nz: number,
  run: number,
): number {
  // Level (or a step down), nothing to climb at the far end: one look there does.
  const end = w.supportAt(nx, nz, NAV.footR, y + STEP_HEIGHT * 2 + 0.05);
  if (end <= y + 0.05) return end;
  // Up: in short strides, as the movement climbs a stair tread by tread (a cell spans two).
  const k = Math.max(1, Math.ceil(run / 0.2));
  let fy = y;
  for (let i = 1; i <= k; i++) {
    const px = x + ((nx - x) * i) / k,
      pz = z + ((nz - z) * i) / k;
    const limit = fy + STEP_HEIGHT + 0.02;
    // (The floor under the whole body, as the movement finds it: on a stair the tread ahead.)
    const py = w.supportAt(px, pz, NAV.footR, limit);
    // (supportAt gives the terrain even above the limit: walkable while it rises no steeper than 1.)
    if (py > limit && py - fy > (run / k) * 0.95) return NaN;
    fy = py;
  }
  return fy;
}

/**
 * Whether a body walks straight from a to b (horizontal line, the floor followed step by step):
 * no search needed. Returns the floor at b, or NaN.
 */
export function walkLine(w: StaticWorld, a: NavPoint, bx: number, bz: number, maxM = Infinity) {
  const dx = bx - a.x,
    dz = bz - a.z;
  const len = Math.min(Math.hypot(dx, dz), maxM);
  if (len < 1e-3) return a.y;
  const n = Math.ceil(len / NAV.cell);
  const ux = dx / Math.hypot(dx, dz),
    uz = dz / Math.hypot(dx, dz);
  const run = len / n;
  let x = a.x,
    y = a.y,
    z = a.z;
  for (let i = 1; i <= n; i++) {
    const nx = a.x + ux * run * i,
      nz = a.z + uz * run * i;
    navStats.lines++;
    const ny = stepTo(w, x, y, z, nx, nz, run);
    if (Number.isNaN(ny)) return NaN;
    x = nx;
    y = ny;
    z = nz;
  }
  return y;
}

/**
 * Steps between grid cells, remembered per island (the heightfield stands for it: the same for
 * every match on it): bots looting one town walk the same cells. An open-addressed table keyed
 * by the cell and its floor's height, one per island; each entry holds the floor each of the four steps out of it
 * reaches (NaN: none; UNKNOWN: not worked out yet) and whether the hull has room on that floor.
 * Started again once 70 % full (2^17 entries, 3.1 MB: the isolate's 128 MB holds the island and
 * its rooms, and at 2^19 this held 13 MB; worker-memory test, 2026-12-10). The steps are worked
 * out on the island as built (navIsland: every pane and fence whole, no doors, no vehicles), so
 * what is remembered is the same whichever match worked it out, and whatever its glass: a match
 * never steers by another's broken windows.
 */
const UNKNOWN = -1e9;
class StepTable {
  readonly size = 1 << 17;
  readonly mask = this.size - 1;
  readonly a = new Int32Array(this.size);
  readonly b = new Int32Array(this.size);
  /** Four steps' floors per entry. */
  readonly v = new Float32Array(this.size * 4);
  /** Room on the floor: 0 unknown, 1 blocked, 2 room. */
  readonly room = new Uint8Array(this.size);
  count = 0;
  constructor() {
    this.b.fill(-1);
  }
  /** The entry for a cell and floor, made (empty) when missing. */
  slot(ka: number, kb: number): number {
    let i = (Math.imul(ka, 0x9e3779b1) ^ Math.imul(kb, 0x85ebca6b)) & this.mask;
    for (;;) {
      const b = this.b[i]!;
      if (b === kb && this.a[i] === ka) return i;
      if (b === -1) break;
      i = (i + 1) & this.mask;
    }
    if (this.count > this.size * 0.7) {
      this.b.fill(-1);
      this.count = 0;
      return this.slot(ka, kb);
    }
    this.count++;
    this.a[i] = ka;
    this.b[i] = kb;
    this.v.fill(UNKNOWN, i * 4, i * 4 + 4);
    this.room[i] = 0;
    return i;
  }
}
const memory = new WeakMap<object, StepTable>();
/** The island as built, by its heightfield (navIsland). */
const islands = new WeakMap<object, StaticWorld>();
/**
 * The island as built (match.ts: before its panes, fences, doors and vehicles): the world the
 * remembered steps are worked out on. Without it (tools, tests) they are the searched world's.
 */
export function navIsland(w: StaticWorld) {
  if (islands.get(w.hf) !== w) islands.set(w.hf, w);
}
/** Cells along a side of the world grid (cell indexes are offset by half of it). */
const GRID = 32768;
const cellId = (ix: number, iz: number) => (ix + GRID / 2) * GRID + (iz + GRID / 2);
/** A height's float32 bits: the table's key for it, exactly that height and no other. */
const bits = new Float32Array(1),
  bitsAs = new Int32Array(bits.buffer);
const heightKey = (y: number) => {
  bits[0] = y;
  return bitsAs[0]!;
};
function stepMemo(
  cache: StepTable,
  w: StaticWorld,
  ix: number,
  iz: number,
  y: number,
  d: number,
): number {
  const [dx, dz] = DIRS[d]!;
  // Keyed by the height exactly (as a float32), and worked out from that very height: what is
  // remembered is what any search would work out, whoever came first, so a search finds the
  // same way however much the table holds (a match plays out the same from the same inputs,
  // restored from a checkpoint or beside other matches). (It was keyed to 1/8 m and worked out
  // from the first caller's height, which moved later ways by millimetres, 2026-12-10.)
  const fy = Math.fround(y);
  const i = cache.slot(cellId(ix, iz), heightKey(fy));
  let ny = cache.v[i * 4 + d]!;
  if (ny === UNKNOWN) {
    navStats.misses++;
    const cs = NAV.cell;
    // (Read back: the float32 the table holds, as every later search gets it.)
    cache.v[i * 4 + d] = climb(w, ix * cs, fy, iz * cs, (ix + dx) * cs, (iz + dz) * cs, cs);
    ny = cache.v[i * 4 + d]!;
  }
  if (Number.isNaN(ny)) return ny;
  // Room on the floor stepped onto: once per cell and floor, however it is come to (the
  // cell's key complemented: its own entries, apart from the steps').
  const jx = ix + dx,
    jz = iz + dz;
  const fn = Math.fround(ny);
  const j = cache.slot(~cellId(jx, jz), heightKey(fn));
  if (!cache.room[j]) {
    navStats.misses++;
    cache.room[j] = clear(w, jx * NAV.cell, fn, jz * NAV.cell) ? 2 : 1;
  }
  return cache.room[j] === 2 ? ny : NaN;
}

/** Loot this far over (or under) the feet is in a player's reach (bots.ts picks up within it). */
export const inReach = (dy: number) => dy > -1.2 && dy < 1.55;

/** Plans made (all bots), cells searched, steps worked out: for the bot-only matches' numbers. */
export const navStats = {
  plans: 0,
  cells: 0,
  lines: 0,
  reached: 0,
  ms: 0,
  misses: 0,
  exhausted: 0,
  by: {} as Record<string, [number, number, number]>,
};

/**
 * One search, resumable: `run(work)` goes on for that much work (NAV.cellWork a cell) and
 * returns the plan once it is done. A long search (loot three
 * storeys up) so spreads over a few ticks instead of holding one up.
 */
export class NavSearch {
  private cap = 0;
  // (Float64: a waypoint stands 5 cm over its floor, and a float's rounding put it in it.)
  // A cell's x and z are not kept: they are its grid place times NAV.cell, the very numbers
  // `add` was given (px, pz), and the start's are `from`'s. (They were two Float64 columns,
  // 190 KB a search and 0.75 MB a match's four, worker memory 2026-12-12.)
  private PY = new Float64Array(0);
  private G = new Float32Array(0);
  private F = new Float32Array(0);
  private IX = new Int32Array(0);
  private IZ = new Int32Array(0);
  private PARENT = new Int32Array(0);
  private HEAP = new Int32Array(0);
  private CLOSED = new Uint8Array(0);
  /** Cell and floor → node: an open-addressed table, its entries current while stamped `gen`. */
  private hk = new Int32Array(0);
  private hv = new Int32Array(0);
  private hg = new Uint32Array(0);
  private gen = 0;
  private n = 0;
  private heap = 0;
  private expanded = 0;
  private best = 0;
  private bestScore = Infinity;
  private lookedAt = Infinity;
  private budget = 0;
  private drop: number = NAV.drop;
  private sx = 0;
  private sz = 0;
  private w!: StaticWorld;
  /** The island as built (navIsland): what the remembered steps are worked out on. */
  private built!: StaticWorld;
  private cache!: StepTable;
  private from: NavPoint = { x: 0, y: 0, z: 0 };
  gx = 0;
  gy: number | null = null;
  gz = 0;
  private tol = 0.6;
  private open: ((x: number, y: number, z: number) => boolean) | undefined;
  /** Who started it and when it was last worked on (a pool's searches are taken back). */
  owner: unknown = null;
  touched = 0;
  done = true;

  start(
    w: StaticWorld,
    from: NavPoint,
    gx: number,
    gy: number | null,
    gz: number,
    tol = 0.6,
    open?: (x: number, y: number, z: number) => boolean,
    budget: number = NAV.maxNodes,
    drop: number = NAV.drop,
  ) {
    navStats.plans++;
    this.drop = drop;
    this.w = w;
    this.from = { x: from.x, y: from.y, z: from.z };
    this.gx = gx;
    this.gy = gy;
    this.gz = gz;
    this.tol = tol;
    this.open = open;
    this.budget = budget;
    this.done = false;
    let cache = memory.get(w.hf);
    if (!cache) memory.set(w.hf, (cache = new StepTable()));
    this.cache = cache;
    this.built = islands.get(w.hf) ?? w;
    // Cells found: each once (the hash), about twice the cells expanded at most on this grid;
    // the heap can hold a cell again when a shorter way to it turns up, so it gets more room.
    const max = budget * 2 + 16;
    if (max > this.cap) {
      this.cap = max;
      this.PY = new Float64Array(max);
      this.G = new Float32Array(max);
      this.F = new Float32Array(max);
      this.IX = new Int32Array(max);
      this.IZ = new Int32Array(max);
      this.PARENT = new Int32Array(max);
      this.HEAP = new Int32Array(budget * 4 + 16);
      this.CLOSED = new Uint8Array(max);
      // (Open addressing: at most 3/4 full when a search uses all its cells, which few do.)
      const hs = 1 << Math.ceil(Math.log2(max * 1.34));
      this.hk = new Int32Array(hs);
      this.hv = new Int32Array(hs);
      this.hg = new Uint32Array(hs);
      this.gen = 0;
    }
    this.gen++;
    const cs = NAV.cell;
    this.sx = Math.round(from.x / cs);
    this.sz = Math.round(from.z / cs);
    this.n = 0;
    this.heap = 0;
    this.expanded = 0;
    this.PY[0] = from.y;
    this.G[0] = 0;
    this.F[0] = this.h(from.x, from.y, from.z) * 1.3;
    this.PARENT[0] = -1;
    this.IX[0] = this.sx;
    this.IZ[0] = this.sz;
    this.CLOSED[0] = 1;
    this.n = 1;
    // The start: where the body stands (off the grid), joined to the cells round it.
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) {
        const nx = (this.sx + dx) * cs,
          nz = (this.sz + dz) * cs;
        const run = Math.hypot(nx - from.x, nz - from.z);
        const ny = climb(w, from.x, from.y, from.z, nx, nz, Math.max(run, 0.05));
        if (!Number.isNaN(ny) && from.y - ny <= drop && clear(w, nx, ny, nz))
          this.add(0, this.sx + dx, this.sz + dz, nx, ny, nz, run);
      }
    // The best place so far for a way short of the goal: nearest it, under the sky first.
    this.best = 0;
    this.lookedAt = Infinity;
    this.bestScore =
      this.h(from.x, from.y, from.z) + (open && !open(from.x, from.y, from.z) ? 25 : 0);
  }

  /** A found cell's x and z: the start's own, else its grid place's (as `add` was given them). */
  private px(i: number) {
    return i === 0 ? this.from.x : this.IX[i]! * NAV.cell;
  }
  private pz(i: number) {
    return i === 0 ? this.from.z : this.IZ[i]! * NAV.cell;
  }
  private h(x: number, y: number, z: number) {
    return (
      Math.hypot(this.gx - x, this.gz - z) + (this.gy === null ? 0 : Math.abs(this.gy - y) * 1.5)
    );
  }
  private key(ix: number, iz: number, y: number) {
    return (
      ((ix - this.sx + SPAN) * SIDE + (iz - this.sz + SPAN)) * 1024 +
      Math.max(0, Math.min(1023, Math.round(y * 2) + 400))
    );
  }
  private push(i: number) {
    const H = this.HEAP,
      F = this.F;
    if (this.heap >= H.length) return; // (never seen: the heap has twice the cells' room)
    let c = this.heap++;
    H[c] = i;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (F[H[p]!]! <= F[i]!) break;
      H[c] = H[p]!;
      H[p] = i;
      c = p;
    }
  }
  private pop() {
    const H = this.HEAP,
      F = this.F;
    const top = H[0]!;
    const last = H[--this.heap]!;
    let c = 0;
    if (this.heap > 0) {
      H[0] = last;
      for (;;) {
        const l = c * 2 + 1,
          r = l + 1;
        let m = c;
        if (l < this.heap && F[H[l]!]! < F[H[m]!]!) m = l;
        if (r < this.heap && F[H[r]!]! < F[H[m]!]!) m = r;
        if (m === c) break;
        const t = H[c]!;
        H[c] = H[m]!;
        H[m] = t;
        c = m;
      }
    }
    return top;
  }
  private add(i: number, ix: number, iz: number, nx: number, ny: number, nz: number, g: number) {
    const k = this.key(ix, iz, ny);
    const mask = this.hk.length - 1;
    let h = Math.imul(k, 0x9e3779b1) & mask;
    while (this.hg[h] === this.gen && this.hk[h] !== k) h = (h + 1) & mask;
    const j = this.hg[h] === this.gen ? this.hv[h]! : undefined;
    if (j !== undefined) {
      if (this.CLOSED[j] || this.G[j]! <= g) return;
      this.G[j] = g;
      this.F[j] = g + this.h(nx, ny, nz) * 1.3;
      this.PARENT[j] = i;
      this.push(j);
      return;
    }
    const n = this.n;
    if (n >= this.cap - 1) return;
    this.PY[n] = ny;
    this.IX[n] = ix;
    this.IZ[n] = iz;
    this.G[n] = g;
    this.F[n] = g + this.h(nx, ny, nz) * 1.3;
    this.PARENT[n] = i;
    this.CLOSED[n] = 0;
    this.hg[h] = this.gen;
    this.hk[h] = k;
    this.hv[h] = n;
    this.push(n);
    this.n++;
  }

  /** Go on for `work`; the plan once the search is over (found, or out of cells), else null. */
  run(work: number): NavPlan | null {
    if (this.done) return null;
    const cs = NAV.cell;
    const { gx, gy, gz, tol, open, cache, built } = this;
    let cells = 0,
      found = -1;
    while (this.heap > 0 && this.expanded < this.budget) {
      if (cells * NAV.cellWork >= work) {
        navStats.cells += cells;
        return null;
      }
      const i = this.pop();
      if (this.CLOSED[i]) continue;
      this.CLOSED[i] = 1;
      this.expanded++;
      cells++;
      const x = this.px(i),
        y = this.PY[i]!,
        z = this.pz(i);
      if (Math.hypot(gx - x, gz - z) <= tol && (gy === null || inReach(gy - y))) {
        found = i;
        break;
      }
      // (The sky is looked for once every metre gained: a ray a cell was most of a far plan.)
      const hs = this.h(x, y, z);
      if (hs < this.bestScore && hs < this.lookedAt - 1) {
        this.lookedAt = hs;
        const sc = hs + (open && !open(x, y, z) ? 25 : 0);
        if (sc < this.bestScore) {
          this.bestScore = sc;
          this.best = i;
        }
      }
      const ix = this.IX[i]!,
        iz = this.IZ[i]!;
      for (let d = 0; d < 4; d++) {
        const [dx, dz] = DIRS[d]!;
        const jx = ix + dx,
          jz = iz + dz;
        if (Math.abs(jx - this.sx) > SPAN || Math.abs(jz - this.sz) > SPAN) continue;
        const ny = stepMemo(cache, built, ix, iz, y, d);
        if (Number.isNaN(ny) || y - ny > this.drop) continue;
        this.add(i, jx, jz, jx * cs, ny, jz * cs, this.G[i]! + cs + (y - ny > 1 ? 2 : 0));
      }
    }
    navStats.cells += cells;
    if (found >= 0) navStats.reached++;
    else if (this.heap === 0) navStats.exhausted++;
    this.done = true;
    const plan = this.finish(found >= 0 ? found : this.best, found >= 0);
    if (found < 0 && this.heap === 0) plan.exhausted = true;
    return plan;
  }

  private finish(end: number, reached: boolean): NavPlan {
    const chain: number[] = [];
    for (let i = end; i > 0; i = this.PARENT[i]!) chain.push(i);
    chain.reverse();
    // String-pulling: from each kept point, on to the furthest of the next ones in a straight walk.
    const pts: number[] = [];
    let ax = this.from.x,
      ay = this.from.y,
      az = this.from.z,
      c = 0;
    while (c < chain.length) {
      let far = c;
      for (const ahead of PULL) {
        const t = Math.min(chain.length - 1, c + ahead);
        if (t <= c) continue;
        const j = chain[t]!;
        const fy = walkLine(this.w, { x: ax, y: ay, z: az }, this.px(j), this.pz(j));
        if (!Number.isNaN(fy) && Math.abs(fy - this.PY[j]!) < 0.5) {
          far = t;
          break;
        }
      }
      const j = chain[far]!;
      pts.push(this.px(j), this.PY[j]!, this.pz(j));
      ax = this.px(j);
      ay = this.PY[j]!;
      az = this.pz(j);
      c = far + 1;
    }
    return { pts, reached };
  }
}

const once = new NavSearch();
/** A whole search at once (tests and audit scripts; the bots use NavSearch a slice at a time). */
export function navPlan(
  w: StaticWorld,
  from: NavPoint,
  gx: number,
  gy: number | null,
  gz: number,
  tol = 0.6,
  open?: (x: number, y: number, z: number) => boolean,
  budget: number = NAV.maxNodes,
): NavPlan {
  once.start(w, from, gx, gy, gz, tol, open, budget);
  return once.run(Infinity)!;
}
