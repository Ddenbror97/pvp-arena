import { modelDoors } from "./doors";
import type { Placement } from "./layout";
import { roomGraph, turnPoint, type Spot } from "./loot-spots";
import type { CollisionData } from "./static-world";
import { worldTable } from "./world-tables";
import { shapeOf } from "./colourways";

/**
 * Furniture in the houses' rooms (world polish, 2026-11-29; owner: "empty and unrealistic
 * interiors … not every room needs furniture"): a few old pieces a storey, against the walls,
 * from the owner's downloads (kit furn-*): kitchen tables with chairs, sofas and couches, iron
 * beds, wardrobes, sideboards and shelves, fridges and stoves, lockers and steel racks in the
 * works.
 *
 * Where (offline, scripts/br/map-audit/furnish.ts → furniture-sites.json): in each model's own
 * rooms as the loot finds them (loot-spots.ts roomGraph), each slot backed by a solid wall (a
 * tall piece's by one without a window), clear of the loot spots (1 m), the entrances
 * (1.5 m) and the doorways between rooms (0.9 m), off the stairs, and only where every floor the walk reached before is reached with
 * the pieces in it: no corridor, stair or doorway is shut, no loot cut off. A few arrangements
 * a model; each placement takes one by where it stands, and some storeys none.
 *
 * Each piece collides as one box (kit "solid"): stood behind, jumped on, shot into, like the
 * towers' furniture. Rendered on the "furniture" ring (props-renderer.ts: 110 m).
 */

/** A slot's room (m, along the wall × out from it) and what fills it. */
export const SLOTS = {
  /** A table and its chairs, a sofa or a couch (the front half for the chairs, or open floor). */
  wide: { w: 2.2, d: 1.8, tall: false },
  bed: { w: 1.1, d: 2.2, tall: false },
  /** A wardrobe, a sideboard, a row of lockers. */
  cabinet: { w: 1.6, d: 0.9, tall: true },
  /** Steel racking. */
  shelving: { w: 2.1, d: 0.7, tall: true },
  /** A fridge, a stove, a cupboard, a bookcase, an armchair. */
  small: { w: 0.9, d: 0.9, tall: true },
} as const;
export type SlotKind = keyof typeof SLOTS;
const KINDS = Object.keys(SLOTS) as SlotKind[];

/** The pieces a slot takes, by the rooms' kind (interior-style.ts INTERIOR_STYLE). */
const FILL: Record<string, Partial<Record<SlotKind, string[]>>> = {
  home: {
    wide: ["table", "furn-sofa", "furn-couch", "table"],
    bed: ["furn-bed"],
    cabinet: ["furn-wardrobe", "furn-sideboard"],
    shelving: ["furn-bookcase"],
    small: ["furn-fridge", "furn-stove", "furn-cupboard", "furn-bookcase", "furn-armchair"],
  },
  shop: {
    wide: ["table"],
    cabinet: ["furn-lockers", "furn-sideboard"],
    shelving: ["furn-rack"],
    small: ["furn-cupboard", "furn-fridge"],
  },
  office: {
    wide: ["table", "furn-couch"],
    cabinet: ["furn-lockers", "furn-sideboard", "furn-wardrobe"],
    shelving: ["furn-rack"],
    small: ["furn-bookcase", "furn-cupboard", "furn-armchair"],
  },
  works: {
    wide: ["table"],
    cabinet: ["furn-lockers"],
    shelving: ["furn-rack"],
    small: ["furn-cupboard"],
  },
  // The fifty infill buildings' finishes (interior-style.ts, 2026-11-29): each its own mix.
  // Lofts: couches and a long table, steel racks for shelves, lockers.
  loft: {
    wide: ["furn-couch", "table", "furn-sofa"],
    bed: ["furn-bed"],
    cabinet: ["furn-sideboard", "furn-lockers"],
    shelving: ["furn-rack"],
    small: ["furn-fridge", "furn-stove", "furn-armchair", "furn-bookcase"],
  },
  // Modern: a sofa first, a sideboard, the kitchen.
  modern: {
    wide: ["furn-sofa", "table", "furn-couch"],
    bed: ["furn-bed"],
    cabinet: ["furn-sideboard"],
    small: ["furn-fridge", "furn-stove", "furn-armchair"],
  },
  // Heritage: the dining table, wardrobes, bookcases and armchairs.
  heritage: {
    wide: ["table", "furn-couch", "table"],
    bed: ["furn-bed"],
    cabinet: ["furn-wardrobe", "furn-sideboard"],
    small: ["furn-bookcase", "furn-armchair", "furn-cupboard", "furn-stove"],
  },
  // A store (La Shopping's mall, 2026-11-29): racks, shelves and counters on every floor.
  store: {
    wide: ["table"],
    cabinet: ["furn-lockers", "furn-sideboard"],
    shelving: ["furn-rack"],
    small: ["furn-cupboard", "furn-fridge", "furn-bookcase"],
  },
  // The school (own build, 2026-11-29): tables with their chairs, lockers, bookcases.
  school: {
    wide: ["table"],
    cabinet: ["furn-lockers"],
    shelving: ["furn-bookcase"],
    small: ["furn-bookcase", "furn-cupboard"],
  },
  // Rustic: a farmhouse table, a cupboard and a stove.
  rustic: {
    wide: ["table", "furn-sofa", "table"],
    bed: ["furn-bed"],
    cabinet: ["furn-wardrobe", "furn-sideboard"],
    small: ["furn-stove", "furn-cupboard", "furn-armchair", "furn-fridge"],
  },
};
/** Each storey's wish list, by the rooms' kind: the first slots that fit, up to three. */
const PLAN: Record<string, { ground: SlotKind[]; upper: SlotKind[]; per?: number }> = {
  home: { ground: ["wide", "small", "cabinet", "small"], upper: ["bed", "cabinet", "small"] },
  shop: {
    ground: ["shelving", "shelving", "cabinet", "small"],
    upper: ["bed", "cabinet", "small"],
  },
  office: { ground: ["wide", "cabinet", "small", "shelving"], upper: ["wide", "cabinet", "small"] },
  works: { ground: ["cabinet", "shelving", "shelving", "small"], upper: ["cabinet", "small"] },
  loft: { ground: ["wide", "shelving", "small", "cabinet"], upper: ["bed", "shelving", "small"] },
  modern: { ground: ["wide", "small", "cabinet", "small"], upper: ["bed", "cabinet", "small"] },
  heritage: { ground: ["wide", "cabinet", "small", "small"], upper: ["bed", "cabinet", "small"] },
  rustic: { ground: ["wide", "small", "small", "cabinet"], upper: ["bed", "cabinet", "small"] },
  // (A school's floor is seven classrooms: up to 10 pieces a storey.)
  school: {
    ground: Array.from(
      { length: 10 },
      (_, i) => (["wide", "cabinet", "wide", "small"] as const)[i % 4]!,
    ),
    upper: Array.from(
      { length: 10 },
      (_, i) => (["wide", "wide", "cabinet", "small"] as const)[i % 4]!,
    ),
    per: 10,
  },
  // (A mall's floor is fifty shops' worth: up to 24 pieces a storey, its wish list round again.)
  store: {
    ground: Array.from(
      { length: 24 },
      (_, i) => (["shelving", "cabinet", "small"] as const)[i % 3]!,
    ),
    upper: Array.from(
      { length: 24 },
      (_, i) => (["shelving", "small", "cabinet"] as const)[i % 3]!,
    ),
    per: 24,
  },
};
/** Models furnished as another kind than their rooms are painted (interior-style.ts). */
export const FURNISH_AS: Record<string, string> = {
  "la-shopping-mall": "store",
  school: "school",
  // The hospital quarter's clinics and offices, painted as homes (interior-style.ts).
  "hq-specialist-centre": "office",
  "hq-outpatient-clinic": "office",
  "hq-imaging-centre": "office",
  "hq-dental-eye-clinic": "office",
  "hq-rehab-centre": "office",
  "hq-admin-tower": "office",
  "hq-records-office": "office",
  "hq-ambulance-station": "office",
  "hq-training-centre": "office",
};
export const FURNISHED_KINDS = Object.keys(PLAN);
/** Pieces a storey at most; arrangements a model; share of storeys left empty. */
const PER_STOREY = 3;
const VARIANTS = 3;
const EMPTY = 0.2;

/** Model-space footprint (m) of each piece at turn 0: width (x), depth (z); front +z. */
export const PIECES: Record<string, [number, number]> = {
  "furn-table": [1.68, 0.99],
  "furn-chair": [0.4, 0.46],
  "furn-sofa": [1.9, 0.8],
  "furn-couch": [2.0, 0.87],
  "furn-bed": [0.9, 2.0],
  "furn-wardrobe": [1.33, 0.76],
  "furn-sideboard": [1.34, 0.5],
  "furn-lockers": [1.45, 0.77],
  "furn-rack": [1.87, 0.5],
  "furn-bookcase": [0.59, 0.59],
  "furn-fridge": [0.75, 0.78],
  "furn-stove": [0.65, 0.58],
  "furn-cupboard": [0.63, 0.52],
  "furn-armchair": [0.65, 0.66],
};

/**
 * A slot: where its back meets the wall (x, z, model space), its floor (y), which way its front
 * faces (turn: front +z at 0), its kind (index in SLOTS) and its storey.
 */
export type Site = [x: number, y: number, z: number, turn: number, kind: number, storey: number];

/** The model's arrangements (offline: scripts/br/map-audit/furnish.ts). */
export function furnishModel(
  collision: CollisionData,
  model: string,
  kind: string,
  loot: readonly Spot[],
  /** Points the authored walks pass (art/br/building-access-routes.json): kept clear, any floor. */
  keep: ReadonlyArray<readonly [number, number]> = [],
): Site[][] {
  const plan = PLAN[kind];
  const boxes = collision.models[model];
  if (!plan || !boxes?.length) return [];
  const entrances = collision.entrances?.[model] ?? [];
  const g = roomGraph(boxes, entrances);
  const { x0, z0, nx, nz, spans, levels, seen, cell } = g;
  const before = g.reach(new Set());
  // Reached floors in rooms (not porches), off the stairs, by storey (1.6 m bands).
  type Floor = { c: number; li: number; y: number; x: number; z: number };
  const floors: Floor[] = [];
  for (const id of seen) {
    const c = Math.floor(id / 64),
      li = id % 64;
    const y = levels[c]![li]!;
    const i = c % nx,
      k = (c - i) / nx;
    if (i < 2 || k < 2 || i >= nx - 2 || k >= nz - 2) continue;
    const x = x0 + (i + 0.5) * cell,
      z = z0 + (k + 0.5) * cell;
    if (g.onFlight(c, y) || !g.inRoom(x, y, z)) continue;
    floors.push({ c, li, y, x, z });
  }
  const levelsY = [...new Set(floors.map((f) => +f.y.toFixed(1)))].sort((a, b) => a - b);
  const storeyOf = (y: number) => {
    let s = 0;
    for (let k = 1, base = levelsY[0] ?? 0; k < levelsY.length; k++)
      if (levelsY[k]! - base > 1.6 && levelsY[k]! <= y + 0.05) {
        s++;
        base = levelsY[k]!;
      }
    return s;
  };
  const at = new Map<number, Floor>();
  for (const f of floors) at.set(f.c, f);
  const nodeAt = (i: number, k: number, y: number) => {
    if (i < 0 || k < 0 || i >= nx || k >= nz) return -1;
    const c = k * nx + i;
    const li = levels[c]!.findIndex((t) => Math.abs(t - y) < 0.06);
    return li < 0 ? -1 : c * 64 + li;
  };
  // A wall behind the column (toward the wall), high enough: a span from the floor to `top`.
  const wallBehind = (c: number, y: number, top: number) =>
    spans[c]!.some((v, j) => j % 2 === 0 && v <= y + 0.35 && spans[c]![j + 1]! >= y + top);
  // The four ways a back can face: the wall at -z (turn 0: front +z), -x (turn 1), +z, +x.
  const BACK: Array<[number, number]> = [
    [0, -1],
    [-1, 0],
    [0, 1],
    [1, 0],
  ];
  const near = (x: number, z: number, y: number, r: number, pts: readonly Spot[]) =>
    pts.some((p) => Math.abs(p.y - y) < 1.5 && Math.hypot(p.x - x, p.z - z) < r);
  // Every doorway the building gets (doors.ts: its listed entrances, or the ones found for it).
  const doors = modelDoors(collision, model).map((e) => ({ x: e.x, y: e.y0, z: e.z }));
  // And the doorways between its rooms (owner, 2026-11-29: "don't put beds close to a door
  // entrance"; a bed stood across the way into a room): floor where full-height wall stands
  // within 0.9 m on both sides one way and the floor runs on both ways the other, through an
  // opening (a corridor's or a room's middle has its walls farther apart; an alcove has a back).
  const doorways: Array<{ x: number; y: number; z: number }> = [];
  {
    const jamb = Math.max(1, Math.round(0.9 / cell)),
      run = Math.max(1, Math.round(0.5 / cell));
    const wallAt = (i: number, k: number, y: number) =>
      i >= 0 && k >= 0 && i < nx && k < nz && wallBehind(k * nx + i, y, 1.9);
    for (const f of floors) {
      const i = f.c % nx,
        k = (f.c - i) / nx;
      for (const [ax, az] of [
        [1, 0],
        [0, 1],
      ] as const) {
        let lo = false,
          hi = false;
        for (let s = 1; s <= jamb; s++) {
          lo ||= wallAt(i - ax * s, k - az * s, f.y);
          hi ||= wallAt(i + ax * s, k + az * s, f.y);
        }
        if (!lo || !hi) continue;
        let open = true;
        for (let s = 1; s <= run && open; s++)
          open =
            nodeAt(i + az * s, k + ax * s, f.y) >= 0 && nodeAt(i - az * s, k - ax * s, f.y) >= 0;
        if (open) doorways.push({ x: f.x, y: f.y, z: f.z });
      }
    }
  }
  const hash = (a: number, b: number) =>
    (Math.imul((a * 73856093) ^ (b * 19349663), 2654435761) >>> 0) / 2 ** 32;

  /** The slot of `kind` backed onto the wall behind floor `f` facing `turn`, or null. */
  const slot = (f: Floor, turn: number, sk: SlotKind) => {
    const { w, d, tall } = SLOTS[sk];
    const [bx, bz] = BACK[turn]!;
    const i = f.c % nx,
      k = (f.c - i) / nx;
    // The back row starts at this column and runs along the wall (+x or +z, turned).
    const ax = bz === 0 ? 0 : 1,
      az = bz === 0 ? 1 : 0;
    const nw = Math.ceil(w / cell),
      nd = Math.ceil(d / cell);
    const nodes = new Set<number>();
    // (And the ring round it a body cannot stand in: the reach check blocks those too.)
    const ring = new Set<number>();
    for (let a = 0; a < nw; a++) {
      const ci = i + ax * a,
        ck = k + az * a;
      // A wall behind each column of the back row (a tall piece: no window over it).
      const bc = (ck + bz) * nx + (ci + bx);
      if (ck + bz < 0 || ci + bx < 0 || ck + bz >= nz || ci + bx >= nx) return null;
      if (!wallBehind(bc, f.y, tall ? 2.0 : 1.0)) return null;
      for (let b = 0; b < nd; b++) {
        const n = nodeAt(ci - bx * b, ck - bz * b, f.y);
        if (n < 0) return null;
        const fl = at.get(Math.floor(n / 64));
        if (!fl || Math.abs(fl.y - f.y) > 0.06) return null;
        nodes.add(n);
      }
    }
    for (let a = -1; a <= nw; a++)
      for (let b = 0; b <= nd; b++) {
        const n = nodeAt(i + ax * a - bx * b, k + az * a - bz * b, f.y);
        if (n >= 0 && !nodes.has(n)) ring.add(n);
      }
    // Its back's middle: the back row's middle, pushed onto the wall's face (the model's own
    // boxes, at hip height), so the piece stands against the wall, not off it. The face is found
    // at the row's middle and both its ends: a wall that steps (a pillar, a bay) leaves none.
    const rx = f.x + ((ax * (nw - 1)) / 2) * cell,
      rz = f.z + ((az * (nw - 1)) / 2) * cell;
    const faceAt = (along: number) => {
      const sx = rx + ax * along,
        sz = rz + az * along,
        py = f.y + 0.8;
      for (let t = 0.02; t <= 0.9; t += 0.02) {
        const px = sx + bx * t,
          pz = sz + bz * t;
        if (
          boxes.some(
            (q) => px > q[0]! && px < q[3]! && py > q[1]! && py < q[4]! && pz > q[2]! && pz < q[5]!,
          )
        )
          return t - 0.01;
      }
      return Infinity;
    };
    const faces = [0, -(w / 2 - 0.1), w / 2 - 0.1].map(faceAt);
    if (!Number.isFinite(faces[0]!) || Math.max(...faces) - Math.min(...faces) > 0.08) return null;
    const face = faces[0]!;
    const mx = rx + bx * face,
      mz = rz + bz * face;
    const cx = mx - (bx * d) / 2,
      cz = mz - (bz * d) / 2;
    // And nothing of the building in the slot's room: no beam, sill, ledge or pillar end.
    const hx = ax ? w / 2 : d / 2,
      hz = az ? w / 2 : d / 2,
      y0 = f.y + 0.12,
      y1 = f.y + (tall ? 1.9 : 0.9);
    if (
      boxes.some(
        (q) =>
          cx - hx < q[3]! - 0.04 &&
          cx + hx > q[0]! + 0.04 &&
          y0 < q[4]! - 0.04 &&
          y1 > q[1]! + 0.04 &&
          cz - hz < q[5]! - 0.04 &&
          cz + hz > q[2]! + 0.04,
      )
    )
      return null;
    const reach = Math.hypot(w, d) / 2;
    if (near(cx, cz, f.y, reach + 0.6, loot)) return null;
    if (near(cx, cz, f.y, reach + 1.5, doors)) return null;
    if (near(cx, cz, f.y, reach + 0.9, doorways)) return null;
    if (keep.some(([x, z]) => Math.hypot(x - cx, z - cz) < reach + 0.9)) return null;
    return { nodes, ring, x: +mx.toFixed(2), z: +mz.toFixed(2), cx, cz, reach };
  };

  const out: Site[][] = [];
  for (let v = 0; v < VARIANTS; v++) {
    const chosen: Site[] = [];
    const blocked = new Set<number>();
    const placed: Array<{ x: number; z: number; y: number; r: number }> = [];
    const order = floors
      .map((f) => ({ f, s: hash(f.c * 64 + f.li, v + 1) }))
      .sort((a, b) => a.s - b.s)
      .map((e) => e.f);
    for (let storey = 0; storey <= storeyOf(Infinity); storey++) {
      const wishes = storey === 0 ? plan.ground : plan.upper;
      let count = 0;
      for (const sk of wishes) {
        if (count >= (plan.per ?? PER_STOREY)) break;
        let done = false;
        for (const f of order) {
          if (done) break;
          if (storeyOf(f.y) !== storey) continue;
          for (let turn = 0; turn < 4 && !done; turn++) {
            const s = slot(f, turn, sk);
            if (!s) continue;
            if (
              placed.some(
                (p) =>
                  Math.abs(p.y - f.y) < 1.5 &&
                  Math.hypot(p.x - s.cx, p.z - s.cz) < p.r + s.reach + 0.4,
              )
            )
              continue;
            if ([...s.nodes].some((n) => blocked.has(n))) continue;
            // Every floor reached before is reached with it there (but its own).
            const trial = new Set([...blocked, ...s.nodes, ...s.ring]);
            const after = g.reach(trial);
            let shut = false;
            for (const id of before)
              if (!trial.has(id) && !after.has(id)) {
                shut = true;
                break;
              }
            if (shut) continue;
            for (const n of s.nodes) blocked.add(n);
            for (const n of s.ring) blocked.add(n);
            placed.push({ x: s.cx, z: s.cz, y: f.y, r: s.reach });
            chosen.push([s.x, +f.y.toFixed(3), s.z, turn, KINDS.indexOf(sk), storey]);
            count++;
            done = true;
          }
        }
      }
    }
    if (chosen.length) out.push(chosen);
  }
  return out;
}

/** (A function: the browser build has the table once the island's files are in.) */
const siteTable = () =>
  worldTable("furniture-sites") as unknown as {
    kinds: Record<string, string>;
    models: Record<string, Site[][]>;
  };

const mix = (a: number, b: number) =>
  (Math.imul((Math.round(a * 4) * 73856093) ^ (Math.round(b * 4) * 19349663), 2654435761) >>> 0) /
  2 ** 32;

/**
 * The pieces for the layout's furnished models (island.ts): each placement takes one of its
 * model's arrangements by where it stands, some storeys none, and each slot a piece for its
 * kind. A kitchen table gets its two chairs.
 */
export function furnish(layout: readonly Placement[]): Placement[] {
  const out: Placement[] = [];
  for (const p of layout) {
    const SITES = siteTable();
    const variants = SITES.models[shapeOf(p.model)];
    if (!variants?.length) continue;
    const fill = FILL[SITES.kinds[shapeOf(p.model)] ?? ""];
    if (!fill) continue;
    const h = mix(p.x, p.z);
    const sites = variants[Math.floor(h * variants.length) % variants.length]!;
    for (const [n, [bx, by, bz, turn, kindIndex, storey]] of sites.entries()) {
      if (mix(p.x + storey * 7.1, p.z - storey * 3.3) < EMPTY) continue;
      const sk = KINDS[kindIndex]!;
      const options = fill[sk];
      if (!options?.length) continue;
      const pick = options[Math.floor(mix(p.x + n * 1.7, p.z + n * 2.9) * options.length)]!;
      const put = (model: string, lx: number, lz: number, faceTurn: number) => {
        const [dx, dz] = turnPoint(lx, lz, p.turn);
        out.push({
          model,
          x: +(p.x + dx).toFixed(2),
          y: +(p.y + by).toFixed(3),
          z: +(p.z + dz).toFixed(2),
          turn: ((faceTurn + p.turn) & 3) as Placement["turn"],
          poi: p.poi,
        });
      };
      // The slot's inward direction in model space (front of a turn-`turn` piece).
      const [fx, fz] = turnPoint(0, 1, turn);
      const model = pick === "table" ? "furn-table" : pick;
      const depth = PIECES[model]![1];
      const cx = bx + fx * (depth / 2 + 0.04),
        cz = bz + fz * (depth / 2 + 0.04);
      put(model, cx, cz, turn);
      if (pick === "table") {
        // Two chairs at the table's front, turned to it.
        const [sx, sz] = turnPoint(1, 0, turn);
        for (const side of [-0.45, 0.45])
          put(
            "furn-chair",
            cx + fx * (depth / 2 + 0.3) + sx * side,
            cz + fz * (depth / 2 + 0.3) + sz * side,
            (turn + 2) & 3,
          );
      }
    }
  }
  return out;
}
