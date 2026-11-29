import { PLAYER_RADIUS, STEP_HEIGHT } from "../map";
import type { CollisionData } from "./static-world";

/**
 * Where loot can lie in one model (LOOT-SPEC §2.2, §15.1), found from the model's own collision
 * boxes (the same boxes the server collides against), in model space:
 *
 * 1. A 0.5 m grid of columns over the model plus a margin; in each column the floor levels a
 *    standing player fits on (ground, or a box top with 1.8 m of clearance).
 * 2. A flood fill from the open ground around the model, stepping up at most one stair step
 *    (and dropping down any height): only floors a player can walk to count, so nothing lands
 *    in a sealed room, inside a wall or on a roof.
 * 3. Indoor spots need a ceiling and surrounding room walls. Walled spots need the walls but
 *    not the ceiling (a roofless ruin's rooms, a castle's courts); open spots are those or any
 *    floor up on the model (a ruin's terraces, a tower's top, a wall walk), by a wall, never the
 *    plain ground round it; tops spots are the open ones, reached from any floor 2 m up as well
 *    (a fort's wall walks); roof spots are a building's own roof tops a player walks up to
 *    (the flood from the ground and the doors, by stairs: no ladder, no jump), at least 2 m up
 *    with open sky over them, on a flat stretch by a parapet or a stair head. The broader
 *    sheltered mode is retained for door inference only. Spots are kept at least `spacing` apart.
 * 4. With `upper` > 0 (2026-11-28, owner: "add loot to accessible second floors and upper
 *    floors"), a model with several storeys gets `upper` more spots for each storey over the
 *    first, and the picks go round the storeys in turn (the hash order within each), so a tall
 *    building's upper floors hold their share instead of what the hash happened to leave them.
 *
 * Deterministic (no randomness): per-match variety comes from which spots spawn and what
 * (loot.ts). Results are memoised per model.
 */
export type Spot = { x: number; y: number; z: number };
// Door inference needs the original broad sheltered-space topology, including porches.
// Loot uses the stricter indoor room classification instead.
type SpotMode = "indoor" | "walled" | "open" | "tops" | "sheltered" | "beside" | "roof";

/** A roof alone also covers porches. Require a room around the point, not just an eave. */
export function indoorLootPoint(
  collision: CollisionData,
  model: string,
  x: number,
  y: number,
  z: number,
) {
  const flat = collision.packed?.[model];
  if (flat) return insideRoomFlat(flat, x, y, z);
  return insideRoom(collision.models[model] ?? [], x, y, z);
}

/** Walls round the point (a room, roofed or not): the walled mode's test. */
export function walledLootPoint(
  collision: CollisionData,
  model: string,
  x: number,
  y: number,
  z: number,
) {
  const flat = collision.packed?.[model];
  if (flat) return insideRoomFlat(flat, x, y, z, false);
  return insideRoom(collision.models[model] ?? [], x, y, z, false);
}

const ROOM_RAYS = Array.from({ length: 16 }, (_, i) => {
  const a = (i * Math.PI * 2) / 16;
  return [Math.cos(a), Math.sin(a)] as const;
});

function insideRoom(boxes: number[][], x: number, y: number, z: number, roof = true) {
  // Test the point itself; the player-hull grid also overlaps roofs outside their edges.
  if (
    roof &&
    !boxes.some(
      (b) =>
        x >= b[0]! &&
        x <= b[3]! &&
        z >= b[2]! &&
        z <= b[5]! &&
        b[1]! >= y + CLEAR - 0.01 &&
        b[1]! < y + ROOF_MAX,
    )
  )
    return false;
  // Voxel walls can be split vertically across several boxes. Sample torso height,
  // rather than requiring one box to span the entire height of a wall.
  const walls = boxes.filter((b) => b[1]! <= y + 1.2 && b[4]! >= y + 1.2);
  let enclosed = 0;
  for (const [dx, dz] of ROOM_RAYS) {
    // A 2D ray against each wall's footprint (slab test, x then z; no per-wall allocation).
    let hit = false;
    for (let i = 0; i < walls.length && !hit; i++) {
      const w = walls[i]!;
      let near = 0,
        far = 80;
      if (Math.abs(dx) < 1e-8) {
        if (x < w[0]! || x > w[3]!) continue;
      } else {
        const a = (w[0]! - x) / dx,
          c = (w[3]! - x) / dx;
        near = Math.max(near, Math.min(a, c));
        far = Math.min(far, Math.max(a, c));
        if (far < near) continue;
      }
      if (Math.abs(dz) < 1e-8) {
        if (z < w[2]! || z > w[5]!) continue;
      } else {
        const a = (w[2]! - z) / dz,
          c = (w[5]! - z) / dz;
        near = Math.max(near, Math.min(a, c));
        far = Math.min(far, Math.max(a, c));
        if (far < near) continue;
      }
      hit = far >= near;
    }
    if (hit) enclosed++;
  }
  // Leave room for doorways and shopfronts, but reject open-sided verandas and carports.
  return enclosed >= 12;
}
/** Wall indices of the flat test's current point (grown as needed, reused). */
let wallScratch = new Int32Array(1024);

/**
 * insideRoom on a model's boxes as one flat array (six per box): the same tests in the same
 * order, without a row array per box. A match's loot roll runs this for every weapon found.
 */
export function insideRoomFlat(flat: Float64Array, x: number, y: number, z: number, roof = true) {
  const count = flat.length / 6;
  if (roof) {
    let covered = false;
    for (let o = 0; o < flat.length && !covered; o += 6)
      covered =
        x >= flat[o]! &&
        x <= flat[o + 3]! &&
        z >= flat[o + 2]! &&
        z <= flat[o + 5]! &&
        flat[o + 1]! >= y + CLEAR - 0.01 &&
        flat[o + 1]! < y + ROOF_MAX;
    if (!covered) return false;
  }
  if (wallScratch.length < count) wallScratch = new Int32Array(count * 2);
  const walls = wallScratch;
  let n = 0;
  for (let o = 0; o < flat.length; o += 6)
    if (flat[o + 1]! <= y + 1.2 && flat[o + 4]! >= y + 1.2) walls[n++] = o;
  let enclosed = 0;
  for (const [dx, dz] of ROOM_RAYS) {
    let hit = false;
    for (let i = 0; i < n && !hit; i++) {
      const o = walls[i]!;
      let near = 0,
        far = 80;
      if (Math.abs(dx) < 1e-8) {
        if (x < flat[o]! || x > flat[o + 3]!) continue;
      } else {
        const a = (flat[o]! - x) / dx,
          c = (flat[o + 3]! - x) / dx;
        near = Math.max(near, Math.min(a, c));
        far = Math.min(far, Math.max(a, c));
        if (far < near) continue;
      }
      if (Math.abs(dz) < 1e-8) {
        if (z < flat[o + 2]! || z > flat[o + 5]!) continue;
      } else {
        const a = (flat[o + 2]! - z) / dz,
          c = (flat[o + 5]! - z) / dz;
        near = Math.max(near, Math.min(a, c));
        far = Math.min(far, Math.max(a, c));
        if (far < near) continue;
      }
      hit = far >= near;
    }
    if (hit) enclosed++;
  }
  return enclosed >= 12;
}
const CELL = 0.5;
const MARGIN = 2;
// Strictly more than the standing hull the server collides (EYE_HEIGHT + 0.2 = 1.8 m): a 1.8 m
// window opening reached over a sill must not count as a way in.
const CLEAR = 1.82;
const ROOF_MAX = 14;
const HULL = PLAYER_RADIUS - 0.05;

const caches = new WeakMap<CollisionData, Map<string, Spot[]>>();
/** The flood's four steps: +x, −x, +z, −z. */
const STEP_DI = [1, -1, 0, 0] as const,
  STEP_DK = [0, 0, 1, -1] as const;

/**
 * The flood's visited nodes (column × 64 + level), iterated in the order first reached, as
 * the Set it replaces was (load-time audit 2026-11-24: hashing a node id per step was a large
 * part of finding every model's loot spots on each island build).
 */
class Visited {
  readonly order: number[] = [];
  private readonly bits: Uint32Array;
  constructor(cells: number) {
    this.bits = new Uint32Array(cells * 2 + 2);
  }
  has(id: number) {
    const w = Math.floor(id / 64) * 2 + ((id % 64) >> 5);
    return ((this.bits[w]! >>> (id % 32)) & 1) === 1;
  }
  add(id: number) {
    const w = Math.floor(id / 64) * 2 + ((id % 64) >> 5),
      m = 1 << (id % 32);
    if (this.bits[w]! & m) return;
    this.bits[w] = this.bits[w]! | m;
    this.order.push(id);
  }
  [Symbol.iterator]() {
    return this.order[Symbol.iterator]();
  }
}

export function modelSpots(
  collision: CollisionData,
  model: string,
  mode: SpotMode,
  spacing: number,
  limit: number,
  upper = 0,
): Spot[] {
  let cache = caches.get(collision);
  if (!cache) caches.set(collision, (cache = new Map()));
  const key = `${model}:${mode}:${spacing}:${limit}:${upper}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const boxes = collision.models[model] ?? [];
  const spots = boxes.length
    ? find(boxes, mode, spacing, limit, collision.entrances?.[model], upper)
    : [];
  cache.set(key, spots);
  return spots;
}

/** How a flood starts and what blocks it: rooms (indoor, walled, roof), open, tops, bare. */
type FloodKind = "rooms" | "open" | "tops" | "bare";
let lastFlood: {
  boxes: number[][];
  kind: FloodKind;
  entrances: NonNullable<CollisionData["entrances"]>[string];
  flood: ReturnType<typeof flood>;
} | null = null;

/** Steps 1 and 2: the model's columns, their standable levels and the floors a player reaches. */
function flood(
  boxes: number[][],
  kind: FloodKind,
  entrances: NonNullable<CollisionData["entrances"]>[string],
) {
  let x0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    z1 = -Infinity;
  for (const b of boxes) {
    x0 = Math.min(x0, b[0]!);
    z0 = Math.min(z0, b[2]!);
    x1 = Math.max(x1, b[3]!);
    z1 = Math.max(z1, b[5]!);
  }
  x0 -= MARGIN;
  z0 -= MARGIN;
  const nx = Math.ceil((x1 + MARGIN - x0) / CELL),
    nz = Math.ceil((z1 + MARGIN - z0) / CELL);
  // Column intervals: every box overlapping the hull square centred on the column.
  const spans: number[][] = Array.from({ length: nx * nz }, () => []);
  for (const b of boxes) {
    const i0 = Math.max(0, Math.floor((b[0]! - HULL - x0) / CELL)),
      i1 = Math.min(nx - 1, Math.floor((b[3]! + HULL - x0) / CELL)),
      k0 = Math.max(0, Math.floor((b[2]! - HULL - z0) / CELL)),
      k1 = Math.min(nz - 1, Math.floor((b[5]! + HULL - z0) / CELL));
    for (let k = k0; k <= k1; k++)
      for (let i = i0; i <= i1; i++) {
        const cx = x0 + (i + 0.5) * CELL,
          cz = z0 + (k + 0.5) * CELL;
        if (cx + HULL <= b[0]! || cx - HULL >= b[3]! || cz + HULL <= b[2]! || cz - HULL >= b[5]!)
          continue;
        spans[k * nx + i]!.push(b[1]!, b[4]!);
      }
  }
  // (Open: a box the hull would step up on is no obstacle, so the 5 cm steps of the ruins'
  // ramps, a few under one 0.5 m column, read as a slope a player walks up.)
  const open = kind === "open" || kind === "tops";
  const over = open ? STEP_HEIGHT : 0.01;
  const clearAt = (c: number, y: number) => {
    const s = spans[c]!;
    for (let j = 0; j < s.length; j += 2)
      if (s[j]! < y + CLEAR && s[j + 1]! > y + over) return false;
    return true;
  };
  // Standable levels per column.
  const levels: number[][] = spans.map((s, c) => {
    const out: number[] = [];
    const cand = [0];
    for (let j = 1; j < s.length; j += 2) if (s[j]! > 0.05 && s[j]! < 30) cand.push(s[j]!);
    cand.sort((a, b) => a - b);
    for (const y of cand) {
      if (out.length && y - out[out.length - 1]! < 0.05) continue;
      if (clearAt(c, y)) out.push(y);
    }
    return out;
  });
  // Flood fill from the open border at ground level.
  const seen = new Visited(nx * nz);
  const node = (c: number, li: number) => c * 64 + li;
  const queue: Array<[number, number]> = [];
  for (let k = 0; k < nz; k++)
    for (let i = 0; i < nx; i++) {
      if (i > 0 && i < nx - 1 && k > 0 && k < nz - 1) continue;
      const c = k * nx + i;
      if (levels[c]![0] === 0 && !seen.has(node(c, 0))) {
        seen.add(node(c, 0));
        queue.push([c, 0]);
      }
    }
  // Tops: also from every floor 2 m up or more (a fort's towers and walls are reached along the
  // wall walks, from the next piece: never from their own foot).
  if (kind === "tops")
    for (let c = 0; c < levels.length; c++)
      for (let li = 0; li < levels[c]!.length; li++)
        if (levels[c]![li]! >= 2 && !seen.has(node(c, li))) {
          seen.add(node(c, li));
          queue.push([c, li]);
        }
  // Authored doors/stairs have been walked with the real player hull. A half-metre
  // loot grid can miss a narrow stair tread, leaving an otherwise reachable room empty.
  // Start its interior flood just inside those verified portals as well.
  for (const d of kind !== "bare" ? entrances : []) {
    for (
      let k = Math.max(0, Math.floor((d.z - 1.2 - z0) / CELL));
      k <= Math.min(nz - 1, Math.floor((d.z + 1.2 - z0) / CELL));
      k++
    )
      for (
        let i = Math.max(0, Math.floor((d.x - 1.2 - x0) / CELL));
        i <= Math.min(nx - 1, Math.floor((d.x + 1.2 - x0) / CELL));
        i++
      ) {
        const c = k * nx + i;
        const x = x0 + (i + 0.5) * CELL,
          z = z0 + (k + 0.5) * CELL;
        for (let li = 0; li < levels[c]!.length; li++) {
          const y = levels[c]![li]!;
          if (Math.abs(y - d.y0) > STEP_HEIGHT || !insideRoom(boxes, x, y, z)) continue;
          const id = node(c, li);
          if (!seen.has(id)) {
            seen.add(id);
            queue.push([c, li]);
          }
        }
      }
  }
  const starts = queue.map(([c, li]) => node(c, li));
  while (queue.length) {
    const [c, li] = queue.pop()!;
    const y = levels[c]![li]!;
    const i = c % nx,
      k = (c - i) / nx;
    for (let d = 0; d < 4; d++) {
      const ni = i + STEP_DI[d]!,
        nk = k + STEP_DK[d]!;
      if (ni < 0 || nk < 0 || ni >= nx || nk >= nz) continue;
      const n = nk * nx + ni;
      const ls = levels[n]!;
      for (let lj = 0; lj < ls.length; lj++) {
        const t = ls[lj]!;
        if (t - y > STEP_HEIGHT + 0.01) break;
        // Moving across at the current height must fit; then step up or drop down.
        if (t < y - 0.01 && !clearAt(n, y)) continue;
        const id = node(n, lj);
        if (seen.has(id)) continue;
        seen.add(id);
        queue.push([n, lj]);
      }
    }
  }
  return { x0, z0, nx, nz, spans, levels, seen, clearAt, starts };
}

/**
 * A model's rooms as the loot finds them (world polish, 2026-11-29: furnish.ts places furniture
 * in the same rooms): its 0.5 m columns, their standable levels, the floors reached from the
 * ground and the doors (node = column · 64 + level), and where that walk starts.
 */
export function roomGraph(
  boxes: number[][],
  entrances: NonNullable<CollisionData["entrances"]>[string] = [],
) {
  const f = flood(boxes, "rooms", entrances);
  return {
    ...f,
    cell: CELL,
    hull: HULL,
    /** Column `c` at height `y` is a stair tread. */
    onFlight: (c: number, y: number) => onFlight(f.levels, c, f.nx, y),
    /** Walls round the point, roofed: a room. */
    inRoom: (x: number, y: number, z: number) => insideRoom(boxes, x, y, z),
    /**
     * The floors reached when the nodes in `blocked` cannot be stood on (a piece of furniture
     * there): the same walk as the flood's, from the same starts.
     */
    reach(blocked: ReadonlySet<number>) {
      const { nx, nz, levels, clearAt } = f;
      const seen = new Set<number>();
      const queue: number[] = [];
      for (const id of f.starts)
        if (!blocked.has(id) && !seen.has(id)) {
          seen.add(id);
          queue.push(id);
        }
      while (queue.length) {
        const id = queue.pop()!;
        const c = Math.floor(id / 64),
          li = id % 64;
        const y = levels[c]![li]!;
        const i = c % nx,
          k = (c - i) / nx;
        for (let d = 0; d < 4; d++) {
          const ni = i + STEP_DI[d]!,
            nk = k + STEP_DK[d]!;
          if (ni < 0 || nk < 0 || ni >= nx || nk >= nz) continue;
          const n = nk * nx + ni;
          const ls = levels[n]!;
          for (let lj = 0; lj < ls.length; lj++) {
            const t = ls[lj]!;
            if (t - y > STEP_HEIGHT + 0.01) break;
            if (t < y - 0.01 && !clearAt(n, y)) continue;
            const m = n * 64 + lj;
            if (seen.has(m) || blocked.has(m)) continue;
            seen.add(m);
            queue.push(m);
          }
        }
      }
      return seen;
    },
  };
}

function find(
  boxes: number[][],
  mode: SpotMode,
  spacing: number,
  limit: number,
  entrances: NonNullable<CollisionData["entrances"]>[string] = [],
  upper = 0,
): Spot[] {
  const kind: FloodKind =
    mode === "open" || mode === "tops"
      ? mode
      : mode === "indoor" || mode === "walled" || mode === "roof"
        ? "rooms"
        : "bare";
  // The model's roof tops are found from the same flood as its rooms (placementSpots asks for
  // both in turn): the last flood is kept, one model's, not every model's.
  if (lastFlood?.boxes !== boxes || lastFlood.kind !== kind || lastFlood.entrances !== entrances)
    lastFlood = { boxes, kind, entrances, flood: flood(boxes, kind, entrances) };
  const { x0, z0, nx, nz, spans, levels, seen } = lastFlood.flood;
  const roof = mode === "roof";
  const open = mode === "open" || mode === "tops";
  // Candidate spots.
  const wallAt = (c: number, y: number) => {
    const s = spans[c]!;
    for (let j = 0; j < s.length; j += 2) if (s[j]! < y + 1.5 && s[j + 1]! > y + 0.3) return true;
    return false;
  };
  const roofed = (c: number, y: number) => {
    const s = spans[c]!;
    for (let j = 0; j < s.length; j += 2)
      if (s[j]! >= y + CLEAR - 0.01 && s[j]! < y + ROOF_MAX) return true;
    return false;
  };
  const cands: Array<Spot & { score: number }> = [];
  for (const id of seen) {
    const c = Math.floor(id / 64),
      li = id % 64;
    const y = levels[c]![li]!;
    const i = c % nx,
      k = (c - i) / nx;
    if (i < 1 || k < 1 || i >= nx - 1 || k >= nz - 1) continue;
    const near = wallAt(c + 1, y) || wallAt(c - 1, y) || wallAt(c + nx, y) || wallAt(c - nx, y);
    if (!near) continue;
    // Not on a flight of stairs: a step up one way and a step down the other (2026-11-11: with
    // the rails beside flights solid again, access-v13, their treads read as "by a wall").
    if (onFlight(levels, c, nx, y)) continue;
    const inside = roofed(c, y);
    if (roof) {
      // A roof top: 2 m up, open sky, every neighbour the same flat floor or a wall (not a
      // pitched roof's steps, not the lip of an edge).
      if (y < 2 || inside) continue;
      const flat = [c + 1, c - 1, c + nx, c - nx].every(
        (n) => wallAt(n, y) || (levels[n] ?? []).some((t) => Math.abs(t - y) < 0.05),
      );
      if (!flat) continue;
      cands.push({
        x: +(x0 + (i + 0.5) * CELL).toFixed(2),
        y: +y.toFixed(3),
        z: +(z0 + (k + 0.5) * CELL).toFixed(2),
        score:
          (Math.imul((i * 73856093) ^ (k * 19349663) ^ (li * 83492791), 2654435761) >>> 0) /
          2 ** 32,
      });
      continue;
    }
    if (mode === "walled" || open ? false : mode !== "beside" ? !inside : inside || y > 0.05)
      continue;
    const x = +(x0 + (i + 0.5) * CELL).toFixed(2),
      z = +(z0 + (k + 0.5) * CELL).toFixed(2);
    if (mode === "indoor" && !insideRoom(boxes, x, y, z)) continue;
    if (mode === "walled" && !insideRoom(boxes, x, y, z, inside)) continue;
    // Open: up on the model (a terrace, a stair's head, a wall walk), or in a room; never the
    // plain ground round it.
    if (open && y < 0.3 && !insideRoom(boxes, x, y, z, inside)) continue;
    // Deterministic order that spreads picks across floors and rooms.
    const score =
      (Math.imul((i * 73856093) ^ (k * 19349663) ^ (li * 83492791), 2654435761) >>> 0) / 2 ** 32;
    cands.push({ x, y: +y.toFixed(3), z, score });
  }
  cands.sort((a, b) => a.score - b.score);
  const out: Spot[] = [];
  const room = (s: Spot) =>
    !out.some((o) => Math.hypot(o.x - s.x, o.z - s.z) < spacing && Math.abs(o.y - s.y) < 2);
  const floors = upper > 0 ? storeys(cands) : [];
  if (floors.length < 2) {
    for (const s of cands) {
      if (out.length >= limit) break;
      if (room(s)) out.push({ x: s.x, y: s.y, z: s.z });
    }
    return out;
  }
  // Round the storeys in turn, each in its own hash order.
  const total = limit + upper * (floors.length - 1);
  const next = floors.map(() => 0);
  for (let more = true; more && out.length < total;) {
    more = false;
    for (let f = 0; f < floors.length && out.length < total; f++) {
      const list = floors[f]!;
      while (next[f]! < list.length) {
        const s = list[next[f]!++]!;
        if (!room(s)) continue;
        out.push({ x: s.x, y: s.y, z: s.z });
        more = true;
        break;
      }
      if (next[f]! < list.length) more = true;
    }
  }
  return out;
}

/** The candidates by storey (a storey: floors within 1.6 m over its lowest), in their order. */
function storeys<T extends Spot>(cands: readonly T[]): T[][] {
  const ys = [...new Set(cands.map((s) => s.y))].sort((a, b) => a - b);
  const starts: number[] = [];
  for (const y of ys) if (!starts.length || y - starts[starts.length - 1]! > 1.6) starts.push(y);
  const out: T[][] = starts.map(() => []);
  for (const s of cands) {
    let f = starts.length - 1;
    while (f > 0 && starts[f]! > s.y) f--;
    out[f]!.push(s);
  }
  return out;
}

/** Column `c` at height `y` is a tread: a neighbour a step above and its opposite a step below. */
function onFlight(levels: number[][], c: number, nx: number, y: number) {
  const step = (n: number, sign: number) =>
    (levels[n] ?? []).some((t) => {
      const d = (t - y) * sign;
      return d > 0.1 && d <= 2 * STEP_HEIGHT + 0.02;
    });
  // (Within two cells each way: a tread can be deeper than a cell.)
  const either = (d: number, sign: number) => step(c + d, sign) || step(c + 2 * d, sign);
  for (const d of [1, nx])
    if ((either(d, 1) && either(-d, -1)) || (either(d, -1) && either(-d, 1))) return true;
  return false;
}

/** Model-space point turned like `turnBox` (three.js rotation.y = turn·π/2). */
export function turnPoint(x: number, z: number, turn: number): [number, number] {
  switch (turn & 3) {
    case 1:
      return [z, -x];
    case 2:
      return [-x, -z];
    case 3:
      return [-z, x];
    default:
      return [x, z];
  }
}
