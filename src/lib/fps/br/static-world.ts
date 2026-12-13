import {
  cellList,
  InstancedBoxesBuilder,
  packBits,
  packCellLists,
  type BoxCoordinates,
} from "./collision-boxes";
import { CollisionCoordinates } from "./collision-coordinates";
import type { Heightfield } from "./heightfield";
import type { Placement } from "./layout";
import {
  findSlants,
  placePrism,
  prismFace,
  prismNearestFace,
  prismNormal,
  prismOverlaps,
  prismRay,
  prismUnder,
  S_BOUNDS,
  S_NORMALS,
  S_PLANES,
  S_Y1,
  SLANT,
  slantPrisms,
  straightPartners,
} from "./slants";
import { forEachTrunkNear, type VegetationWorld } from "./vegetation";
import {
  mineBlocked,
  mineGround,
  mineNear,
  mineRay,
  mineSlide,
  nearMinePosts,
  rockNormal,
  voidFloor,
  type MineVoids,
} from "./mine";
import { WORLD_HALF } from "./world";

/** A drop in the mine's floor under a hull's centre deeper than this looks under its edge. */
const MINE_EDGE_DROP = 0.5;
/** Where (in radii) round a hull's centre the mine's floor is looked for at a drop. */
const MINE_EDGE: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/**
 * The solid world of Project Island for movement, bullets and sight lines, shared by the server
 * room and the client prediction: the heightfield, every placed building/prop as axis-aligned
 * collision boxes (from public/fps/br/models/collision.json, rotated by quarter turns), and tree
 * trunks (vertical cylinders, from the shared vegetation placement).
 *
 * Boxes are indexed in a 4 m grid, so hull queries don't scan a whole detailed building.
 *
 * Slanted walls (slants.ts) are prisms rebuilt from the staircases of boxes they were given: the
 * queries bodies, sight and shots use (blocked, supportAt, topBetween, raycast and the blocker
 * functions below) read the prisms and pass over those boxes; whatever reads the boxes alone
 * (forEachBox) still sees the staircase, or asks `isSlantBox` and `forEachSlant`.
 */
export type CollisionData = {
  worldRevision?: string;
  voxel: number;
  models: Record<string, number[][]>;
  /**
   * Models whose boxes stop bodies but not shots or sight: see-through fences (bars, rails,
   * chain link, broken pickets). A player is fenced out as by any wall and jumps a low one; a
   * bullet, a look, a grenade's blast and the room's line of sight to another player pass
   * through, as they do through what is drawn there (world polish, 2026-11-29).
   */
  seeThrough?: string[];
  /** Authored, rendered entrances override inference from porch/window gaps. */
  entrances?: Record<
    string,
    Array<{ x: number; z: number; y0: number; y1: number; along: "x" | "z"; width: number }>
  >;
  /**
   * The same boxes flat, six per box, for the models given (the match server's bake): the
   * readers with a flat path (loot-spots.ts) read these and make no row arrays.
   */
  packed?: Record<string, Float64Array>;
};

const CELL = 4;
const COLS = Math.ceil((2 * WORLD_HALF) / CELL);
/** Blocks of 8 × 8 cells a side (StaticWorld.slantBlocks). */
const SLANT_BLOCK_COLS = Math.ceil(COLS / 8);
/** The last query stamp a byte holds (StaticWorld.scratch): the next clears them all. */
const STAMP_MAX = 0xff;

/** Population count for one unsigned 32-bit occupancy word. */
function bitCount(word: number) {
  word -= (word >>> 1) & 0x55555555;
  word = (word & 0x33333333) + ((word >>> 2) & 0x33333333);
  return (((word + (word >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/** Model-space box rotated by `turn` quarter turns about +y (three.js rotation.y = turn·π/2). */
export function turnBox(
  b: number[],
  turn: number,
): [number, number, number, number, number, number] {
  const [x0, y0, z0, x1, y1, z1] = b as [number, number, number, number, number, number];
  switch (turn & 3) {
    case 1:
      return [z0, y0, -x1, z1, y1, -x0];
    case 2:
      return [-x1, y0, -z1, -x0, y1, -z0];
    case 3:
      return [-z1, y0, x0, -z0, y1, x1];
    default:
      return [x0, y0, z0, x1, y1, z1];
  }
}

export type RayHit = {
  distance: number;
  kind: "ground" | "box" | "trunk";
  /** What stopped it, for checking the same blocker again cheaply (BrSight's witnesses). */
  box?: number;
  /** A "ground" hit on the mine's rock under the terrain (mine.ts): a tunnel's wall or roof. */
  rock?: boolean;
  /** A trunk: x, z, radius, bottom, top. */
  trunk?: [number, number, number, number, number];
};

/**
 * A bridge deck as a surface (bridges.ts bridgeDecks): its centre line from (ax, az) along the
 * unit (ux, uz), `half` its half width, `ys` the deck's top every `step` metres.
 */
export type DeckSurface = {
  ax: number;
  az: number;
  ux: number;
  uz: number;
  length: number;
  half: number;
  step: number;
  ys: number[];
  x0: number;
  z0: number;
  x1: number;
  z1: number;
};

/** A deck's top under (x, z), within `radius` of its edge (NaN off it). */
export function deckTopAt(d: DeckSurface, x: number, z: number, radius: number): number {
  const rx = x - d.ax,
    rz = z - d.az;
  const along = rx * d.ux + rz * d.uz;
  if (along < 0 || along > d.length) return NaN;
  if (Math.abs(-rx * d.uz + rz * d.ux) > d.half + radius) return NaN;
  const f = along / d.step;
  const k = Math.min(Math.floor(f), d.ys.length - 2);
  const w = f - k;
  return d.ys[k]! * (1 - w) + d.ys[k + 1]! * w;
}

export class StaticWorld {
  readonly hf: Heightfield;
  /**
   * The bridges' decks as exact surfaces (bridges.ts bridgeDecks). Their slab boxes sit a little
   * below: an axis-aligned box per 1.5 m of a turned, sloping deck gave the wheels a staircase
   * (owner, 2026-11-15: "the 2 bridges … makes the car or bike lag/jitter while driving on").
   */
  decks: DeckSurface[] = [];
  /**
   * The roads' drawn surface at x/z (road-grade.ts, with its lift), or null off the carriageway:
   * a road is level across and floats over a side slope's downhill half, and a player stood on
   * the ground there, ankle-deep in the asphalt (owner, 2026-11-22: "asfalt road that can be
   * walk into/thro"). Set by island.ts.
   */
  roadTop: ((x: number, z: number) => number | null) | null = null;
  /**
   * Iron Peak Mines (mine.ts): the voids under the terrain. Set by island.ts from the shared
   * layout (mine-layout.ts), never baked: a few hundred segments, built in a millisecond.
   */
  mine: MineVoids | null = null;
  readonly vegetation: VegetationWorld | null;
  /**
   * World boxes, 6 floats each: x0, y0, z0, x1, y1, z1, as the placed models' boxes turned and
   * moved (collision-boxes.ts: each model's boxes kept once, each placement a turn and a place;
   * 2026-12-13, 21.8 → 6.8 MB). Restored from a bake, its arrays are read where they lie. (A
   * bake of the older format restored by a newer room: its paged coordinates, collision-
   * coordinates.ts.)
   */
  readonly boxes: BoxCoordinates;
  /** Each occupied cell has one dense slot in geographical order. The prefix per word
   * plus the count of occupied lower bits gives its slot without a per-cell Map entry. */
  private readonly occupied = new Uint32Array(Math.ceil((COLS * COLS) / 32));
  private readonly firstSlot = new Uint32Array(this.occupied.length);
  /**
   * Each slot's solid boxes, ascending, as gaps of a byte or so each (collision-boxes.ts
   * packCellLists; 32-bit numbers held 11.7 MB, these 3.3): from `cellBytes[cellByteStart[s]]`
   * to `cellBytes[cellByteStart[s + 1]]`.
   */
  private readonly cellByteStart: Uint32Array;
  private readonly cellBytes: Uint8Array;
  /**
   * Boxes from `solidCount` on stop shots and sight only (collision-fill.ts): walls, trunks and
   * objects drawn solid that had no box. Bodies, grenades and loot ignore them, so no walk,
   * door, ladder or loot spot changes. A cell's shot boxes are packed as its solid ones, in
   * `shotBytes` from `shotByteStart[slot]`.
   */
  readonly solidCount: number;
  /**
   * A bit a solid box (8 a byte), set for the see-through models' boxes (CollisionData.
   * seeThrough): rays pass them. Empty when there are none.
   */
  private readonly seeThroughBits: Uint8Array;
  private readonly shotByteStart: Uint32Array;
  private readonly shotBytes: Uint8Array;
  /**
   * The query that last visited each box (a stamp; a byte: a box per entry is 1.9 million
   * entries, and the match room's memory is tight; `nextStamp` clears them when it wraps).
   * One for the world and every per-match view of it (withDoors, withVehicles, … inherit it):
   * the views each kept a 6.8 MB copy, two per match (2026-11-23). Queries never interleave
   * (each runs to its end), so one counter and one array serve them all.
   *
   * A byte, not 16 bits (2026-12-09: 1.9 MB of the room isolate's 128 MB): the stamps wrap
   * every 255 stamped queries instead of every 65,535, and each wrap clears the array. Most
   * queries take no stamp (one cell, or a cell decoded for bodies): a room of a hundred
   * players in the ground game stamps about 70 a tick (2,400 in its busiest), a wrap every
   * four ticks or so. Clearing the 1.9 MB of bytes takes about 30 µs (230 at worst); the
   * 3.7 MB of 16-bit stamps took 170 µs (1.8 ms at worst), a few times a match.
   */
  private readonly scratch: { seen: Uint8Array; stamp: number; slants: Uint8Array };
  /**
   * The slanted walls (slants.ts: SLANT floats each, in the world), how many, and which boxes
   * are their staircases (1: read the prism instead). A ray's or a sight's hit on one is a
   * "box" numbered from `boxCount` on (RayHit.box = boxCount + the wall's number).
   */
  readonly slants: Float64Array;
  readonly slantCount: number;
  /** A bit a solid box (8 a byte), set for a slanted wall's staircase box. */
  private readonly slantBoxBits: Uint8Array;
  /**
   * The 32 m blocks (8 × 8 cells) with a slanted wall in them, a bit each, and the walls of each
   * cell. (A bit a 4 m cell was 0.75 MB for the island's 512 such cells, 2026-12-13: a cell of a
   * block with one asks the map, any other is passed over as before.)
   */
  private readonly slantBlocks = new Uint32Array(
    Math.ceil((SLANT_BLOCK_COLS * SLANT_BLOCK_COLS) / 32),
  );
  private readonly slantCells = new Map<number, Int32Array>();
  /**
   * The cells bodies are in, decoded: each one's solid boxes as plain floats (6 a box), lowest
   * underside first (collision audit 2026-11-27: "movement becomes laggy … close to building
   * geometry"). A hull's query read every box of its 4 m cell through `boxes.get` (a page and a
   * palette look-up per coordinate) and a callback per box: all four storeys of a block for a
   * body on its ground floor, the stair's 5 cm ramp slices among them, and a body pressed to a
   * wall asks forty times a tick (stepBody's bisection and corner assist), the camera again
   * every frame (frame-view.ts) and prediction again per pending input. Read from here the
   * same boxes cost a tenth, and the ones that start over the hull's head are never reached.
   *
   * `slot`/`boxes` are the last cell asked for at each of HOT places (no look-up at all for a
   * body that stays where it is); behind them two generations hold every cell decoded lately,
   * so a hundred bodies on a server never decode each other's cells out (two cells that share
   * a place cost a map look-up, not a decode). A generation that reaches HOT_BYTES retires the
   * one before it: a cell still in use was moved to the new one when it was next asked for.
   * The floats are the stored ones bit for bit (collision-coordinates.ts keeps float32), and
   * the boxes never change after construction, so nothing here is ever stale. Shared by the
   * world and its per-match views (doors.ts, panes.ts).
   */
  private readonly hot: {
    slot: Int32Array;
    boxes: Array<Float32Array | undefined>;
    young: Map<number, Float32Array>;
    old: Map<number, Float32Array>;
    bytes: number;
  };
  private static readonly HOT = 1024;
  /** Decoded boxes a generation holds (bytes): some thousand cells of town. */
  private static readonly HOT_BYTES = 4 << 20;
  private cellCacheBudget = StaticWorld.HOT_BYTES;
  private static readonly NONE = new Float32Array(0);

  /** Static tables for the deployment bake. Runtime query scratch is allocated per isolate. */
  bakedTables() {
    const tables: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(this))
      if (
        ![
          "hf",
          "vegetation",
          "roadTop",
          "mine",
          "hot",
          "scratch",
          "doors",
          "panes",
          "cellCacheBudget",
        ].includes(key)
      )
        tables[key] = value;
    return tables;
  }

  static fromBaked(hf: Heightfield, vegetation: VegetationWorld, baked: Record<string, unknown>) {
    // (Tables of the older format, island-v2.json's, are upgraded first.)
    const tables = StaticWorld.upgradeTables(baked);
    for (const key of [
      "boxes",
      "cellByteStart",
      "cellBytes",
      "shotByteStart",
      "shotBytes",
      "slantBlocks",
    ])
      if (!tables[key]) throw new Error(`Baked collision tables lack ${key}`);
    const world: StaticWorld = Object.assign(Object.create(StaticWorld.prototype), tables, {
      hf,
      vegetation,
      roadTop: null,
      mine: null,
      hot: {
        slot: new Int32Array(64).fill(-1),
        boxes: [],
        young: new Map(),
        old: new Map(),
        bytes: 0,
      },
    });
    Object.assign(world, {
      scratch: {
        seen: new Uint8Array(world.boxCount),
        stamp: 0,
        slants: new Uint8Array(world.slantCount),
      },
    });
    world.setCellCacheBudget(512 * 1024);
    return world;
  }

  /**
   * A bake's tables of the format before 2026-12-13 (island-v2.json) in this one's: the cell
   * lists packed, the per-box flags as bits. Their boxes stay the paged coordinates they are
   * (collision-coordinates.ts: a room reads them as before). For a room that meets a site not
   * yet deployed with the new bake; the new arrays are made, the old ones dropped.
   */
  static upgradeTables(tables: Record<string, unknown>): Record<string, unknown> {
    if (tables["cellBytes"]) return tables;
    const {
      cellStart,
      cellItems,
      shotStart,
      shotItems,
      seeThrough,
      slantBox,
      slantBits: _slantBits,
      ...rest
    } = tables as Record<string, Uint32Array | Uint8Array | unknown>;
    const slantBlocks = new Uint32Array(Math.ceil((SLANT_BLOCK_COLS * SLANT_BLOCK_COLS) / 32));
    for (const key of (rest["slantCells"] as Map<number, Int32Array>).keys()) {
      const block = (Math.floor(key / COLS) >>> 3) * SLANT_BLOCK_COLS + ((key % COLS) >>> 3);
      slantBlocks[block >>> 5]! |= 1 << (block & 31);
    }
    const cells = packCellLists(cellStart as Uint32Array, cellItems as Uint32Array),
      shots = packCellLists(shotStart as Uint32Array, shotItems as Uint32Array);
    return {
      ...rest,
      // A copy: the older bake has the slanted walls in the chunk of the lists dropped here,
      // and a view of it kept that chunk's 16 MB alive.
      slants: (rest["slants"] as Float64Array).slice(),
      cellByteStart: cells.start,
      cellBytes: cells.bytes,
      shotByteStart: shots.start,
      shotBytes: shots.bytes,
      seeThroughBits: packBits(seeThrough as Uint8Array),
      slantBoxBits: packBits(slantBox as Uint8Array),
      slantBlocks,
    };
  }

  /**
   * This format's tables as the format before 2026-12-13 has them (island-v2.json, for rooms of
   * the Worker before it while a deployment is half done): the paged coordinates, a 32-bit
   * number per cell entry, a byte per box per flag. Deployment only.
   */
  static legacyTables(tables: Record<string, unknown>): Record<string, unknown> {
    const {
      boxes,
      cellByteStart,
      cellBytes,
      shotByteStart,
      shotBytes,
      seeThroughBits,
      slantBoxBits,
      slantBlocks: _slantBlocks,
      ...rest
    } = tables as Record<string, unknown>;
    const slantBits = new Uint32Array(Math.ceil((COLS * COLS) / 32));
    for (const key of (rest["slantCells"] as Map<number, Int32Array>).keys())
      slantBits[key >>> 5]! |= 1 << (key & 31);
    const b = boxes as BoxCoordinates;
    const coordinates = new CollisionCoordinates(b.length);
    for (let i = 0; i < b.length; i++) coordinates.append(b.get(i));
    const unpack = (start: Uint32Array, bytes: Uint8Array) => {
      const slots = start.length - 1,
        lists: number[][] = [];
      let n = 0;
      for (let s = 0; s < slots; s++) {
        const list = cellList(start, bytes, s);
        lists.push(list);
        n += list.length;
      }
      const at = new Uint32Array(slots + 1),
        items = new Uint32Array(n);
      for (let s = 0, k = 0; s < slots; s++) {
        at[s] = k;
        for (const i of lists[s]!) items[k++] = i;
      }
      at[slots] = n;
      return { at, items };
    };
    const cells = unpack(cellByteStart as Uint32Array, cellBytes as Uint8Array),
      shots = unpack(shotByteStart as Uint32Array, shotBytes as Uint8Array);
    const solid = tables["solidCount"] as number;
    const flags = (bits: Uint8Array, length: number) =>
      Uint8Array.from({ length }, (_, i) => (bits[i >>> 3]! >>> (i & 7)) & 1);
    const through = seeThroughBits as Uint8Array,
      slant = slantBoxBits as Uint8Array;
    return {
      ...rest,
      boxes: coordinates,
      cellStart: cells.at,
      cellItems: cells.items,
      shotStart: shots.at,
      shotItems: shots.items,
      seeThrough: flags(through, through.length ? solid : 0),
      slantBox: flags(slant, slant.length ? solid : 0),
      slantBits,
    };
  }

  /** Bound decoded collision memory in a server isolate shared by multiple rooms. */
  setCellCacheBudget(bytes: number, slots = 64) {
    if (!Number.isFinite(bytes) || bytes < 1024) throw new Error("Invalid collision cache budget");
    if (!Number.isInteger(Math.log2(slots))) throw new Error("Cache slots must be a power of two");
    this.cellCacheBudget = Math.floor(bytes);
    this.hot.slot = new Int32Array(slots).fill(-1);
    this.hot.boxes.length = 0;
    this.hot.young.clear();
    this.hot.old.clear();
    this.hot.bytes = 0;
  }

  /** The decoded solid boxes of the cell at column c, row r (empty: none). */
  private cellBoxes(c: number, r: number): Float32Array {
    const s = this.slotOf(r * COLS + c);
    if (s === undefined) return StaticWorld.NONE;
    const hot = this.hot,
      k = s & (hot.slot.length - 1);
    if (hot.slot[k] === s) return hot.boxes[k]!;
    let out = hot.young.get(s);
    if (!out) {
      out = hot.old.get(s) ?? this.decodeCell(s);
      // Oversized cells are decoded for this query without entering any retained cache.
      if (out.byteLength > this.cellCacheBudget) return out;
      if (hot.bytes + out.byteLength > this.cellCacheBudget && hot.young.size) {
        // Direct slots must not keep discarded generations alive.
        hot.slot.fill(-1);
        hot.boxes.length = 0;
        hot.old = hot.young;
        hot.young = new Map();
        hot.bytes = 0;
      }
      hot.young.set(s, out);
      hot.bytes += out.byteLength;
    }
    hot.slot[k] = s;
    hot.boxes[k] = out;
    return out;
  }

  /** The solid boxes of the cell in slot s as floats, lowest underside first. */
  private decodeCell(s: number): Float32Array {
    // The cell's boxes in its own order (ascending), each read once.
    // (Not a slanted wall's staircase: its prism is tested instead.)
    const ids: number[] = [];
    const bytes = this.cellBytes,
      slant = this.slantBoxBits;
    let i = -1;
    for (let p = this.cellByteStart[s]!, e = this.cellByteStart[s + 1]!; p < e;) {
      let v = bytes[p++]!;
      if (v > 0x7f) {
        v &= 0x7f;
        let shift = 7,
          more: number;
        do {
          more = bytes[p++]!;
          v |= (more & 0x7f) << shift;
          shift += 7;
        } while (more > 0x7f);
      }
      i += v + 1;
      if (!((slant[i >>> 3]! >>> (i & 7)) & 1)) ids.push(i);
    }
    const n = ids.length,
      read = new Float32Array(n * 6),
      box = StaticWorld.CELL_BOX;
    for (let q = 0; q < n; q++) {
      this.boxes.box(ids[q]!, box);
      for (let v = 0; v < 6; v++) read[q * 6 + v] = box[v]!;
    }
    // By the lower of its two heights (its underside; a few boxes in the data are upside down,
    // top under underside, and the old queries took them as they are), ties in the cell's own
    // order: the result is the same on every machine.
    const low = (q: number) => Math.min(read[q * 6 + 1]!, read[q * 6 + 4]!);
    const order = Array.from({ length: n }, (_, q) => q);
    order.sort((a, b) => low(a) - low(b) || ids[a]! - ids[b]!);
    const out = new Float32Array(n * 6);
    for (let q = 0; q < n; q++) out.set(read.subarray(order[q]! * 6, order[q]! * 6 + 6), q * 6);
    return out;
  }

  /** One box's coordinates, read for a query (queries never interleave). */
  private static readonly BOX = new Float64Array(6);
  /** The same for decoding a cell (decodeCell). */
  private static readonly CELL_BOX = new Float64Array(6);

  /** A stamp for a new query (the stamps cleared and restarted when they run out). */
  private nextStamp() {
    const s = this.scratch;
    if (s.stamp === STAMP_MAX) {
      s.seen.fill(0);
      s.slants.fill(0);
      s.stamp = 0;
    }
    return ++s.stamp;
  }

  constructor(
    hf: Heightfield,
    placements: Placement[],
    collision: CollisionData,
    vegetation: VegetationWorld | null,
    /**
     * World-space boxes that are not models (bridges): x0, y0, z0, x1, y1, z1, and a 1 after
     * them for one that stops bodies only (a see-through railing, as a fence model's).
     */
    extraBoxes: number[][] = [],
    /** Model-space boxes per model, flat (6 per box), that stop shots and sight only (collision-fill.ts). */
    shotModels: Record<string, ArrayLike<number>> = {},
    /** Model-space boxes per model, flat, that stop bodies too (the fill's trunks and logs). */
    bodyModels: Record<string, ArrayLike<number>> = {},
  ) {
    this.hf = hf;
    this.vegetation = vegetation;
    // Counted first and written straight into the typed array (no million-element list).
    let count = extraBoxes.length;
    for (const p of placements) {
      const local = collision.models[p.model];
      if (!local) throw new Error(`No collision for model ${p.model}`);
      count += local.length + (bodyModels[p.model]?.length ?? 0) / 6;
    }
    const solidCount = (this.solidCount = count);
    for (const p of placements) count += (shotModels[p.model]?.length ?? 0) / 6;
    // Slanted walls: found once per model (its staircases, rebuilt), placed with it.
    const found = new Map<string, { used: Uint8Array; prisms: Float64Array }>();
    let walls = 0;
    for (const p of placements) {
      let f = found.get(p.model);
      if (!f) {
        const boxes = collision.models[p.model]!;
        const { walls: w, used } = findSlants(boxes);
        f = { used, prisms: slantPrisms(w, straightPartners(boxes, used, w)) };
        found.set(p.model, f);
      }
      walls += f.prisms.length / SLANT;
    }
    const slants = (this.slants = new Float64Array(walls * SLANT));
    this.slantCount = walls;
    const slantBox = new Uint8Array(walls ? solidCount : 0);
    {
      let base = 0,
        w = 0;
      for (const p of placements) {
        const f = found.get(p.model)!;
        if (walls) for (let k = 0; k < f.used.length; k++) if (f.used[k]) slantBox[base + k] = 1;
        for (let o = 0; o < f.prisms.length; o += SLANT, w++)
          placePrism(f.prisms, o, p.turn, p.x, p.y, p.z, slants, w * SLANT);
        base += collision.models[p.model]!.length;
      }
    }
    // The see-through models' boxes, in placement order as they are written below.
    const extraThrough = extraBoxes.some((b) => b[6] === 1);
    const seeThrough = new Uint8Array(
      collision.seeThrough?.length || extraThrough ? solidCount : 0,
    );
    if (extraThrough) {
      // The extra boxes follow every placement's model and body boxes.
      let base = 0;
      for (const p of placements)
        base += collision.models[p.model]!.length + (bodyModels[p.model]?.length ?? 0) / 6;
      extraBoxes.forEach((b, k) => {
        if (b[6] === 1) seeThrough[base + k] = 1;
      });
    }
    if (collision.seeThrough?.length) {
      const through = new Set(collision.seeThrough);
      let base = 0;
      for (const p of placements) {
        const n = collision.models[p.model]!.length;
        if (through.has(p.model)) seeThrough.fill(1, base, base + n);
        base += n;
      }
    }
    this.seeThroughBits = packBits(seeThrough);
    this.slantBoxBits = packBits(slantBox);
    // Each model's boxes once, each placement a turn and a place (collision-boxes.ts): the
    // models' boxes, the fill's that stop bodies, the extra boxes as they are, then the fill's
    // that stop shots, in that order (the boxes' numbers).
    const built = new InstancedBoxesBuilder(count);
    for (const p of placements) {
      const rows = collision.models[p.model]!;
      built.place(built.template(rows, rows), p.turn, p.x, p.y, p.z);
    }
    for (const p of placements) {
      const flat = bodyModels[p.model];
      if (flat) built.place(built.template(flat, flat, true), p.turn, p.x, p.y, p.z);
    }
    for (const b of extraBoxes) built.addRaw(b);
    for (const p of placements) {
      const flat = shotModels[p.model];
      if (flat) built.place(built.template(flat, flat, true), p.turn, p.x, p.y, p.z);
    }
    const boxes = (this.boxes = built.finish());
    this.scratch = { seen: new Uint8Array(count), stamp: 0, slants: new Uint8Array(walls) };
    {
      const lists = new Map<number, number[]>();
      for (let w = 0; w < walls; w++) {
        const o = w * SLANT;
        const c0 = this.cellIndex(slants[o + S_BOUNDS]!),
          c1 = this.cellIndex(slants[o + S_BOUNDS + 2]!),
          r0 = this.cellIndex(slants[o + S_BOUNDS + 1]!),
          r1 = this.cellIndex(slants[o + S_BOUNDS + 3]!);
        for (let r = r0; r <= r1; r++)
          for (let c = c0; c <= c1; c++) {
            const key = r * COLS + c;
            const block = (r >>> 3) * SLANT_BLOCK_COLS + (c >>> 3);
            this.slantBlocks[block >>> 5]! |= 1 << (block & 31);
            let l = lists.get(key);
            if (!l) lists.set(key, (l = []));
            l.push(w);
          }
      }
      for (const [key, l] of lists) this.slantCells.set(key, Int32Array.from(l));
    }
    this.hot = {
      slot: new Int32Array(StaticWorld.HOT).fill(-1),
      boxes: [],
      young: new Map(),
      old: new Map(),
      bytes: 0,
    };
    const read = new Float64Array(6);
    const eachCell = (visit: (key: number, box: number) => void) => {
      for (let i = 0; i < count; i++) {
        boxes.box(i, read);
        const c0 = this.cellIndex(read[0]!),
          c1 = this.cellIndex(read[3]!),
          r0 = this.cellIndex(read[2]!),
          r1 = this.cellIndex(read[5]!);
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) visit(r * COLS + c, i);
      }
    };
    eachCell((key) => {
      this.occupied[key >>> 5]! |= 1 << (key & 31);
    });
    let slots = 0;
    for (let word = 0; word < this.occupied.length; word++) {
      this.firstSlot[word] = slots;
      slots += bitCount(this.occupied[word]!);
    }
    const start = new Uint32Array(slots + 1);
    const shotStart = new Uint32Array(slots + 1);
    eachCell((key, box) => {
      const counts = box >= solidCount ? shotStart : start;
      counts[this.slotOf(key)! + 1]!++;
    });
    for (let s = 0; s < slots; s++) {
      start[s + 1]! += start[s]!;
      shotStart[s + 1]! += shotStart[s]!;
    }
    const items = new Uint32Array(start[slots]!);
    const shotItems = new Uint32Array(shotStart[slots]!);
    const cursor = start.slice(0, slots);
    const shotCursor = shotStart.slice(0, slots);
    eachCell((key, box) => {
      const s = this.slotOf(key)!;
      if (box >= solidCount) shotItems[shotCursor[s]!++] = box;
      else items[cursor[s]!++] = box;
    });
    // Kept packed (collision-boxes.ts packCellLists): the same lists in the same order.
    const cells = packCellLists(start, items),
      shots = packCellLists(shotStart, shotItems);
    this.cellByteStart = cells.start;
    this.cellBytes = cells.bytes;
    this.shotByteStart = shots.start;
    this.shotBytes = shots.bytes;
  }

  /** The packed index of a cell's boxes, or undefined for an empty cell. */
  private slotOf(key: number) {
    const index = key >>> 5;
    const word = this.occupied[index]!;
    const bit = 1 << (key & 31);
    return (word & bit) === 0 ? undefined : this.firstSlot[index]! + bitCount(word & (bit - 1));
  }

  private cellIndex(v: number) {
    return Math.min(COLS - 1, Math.max(0, Math.floor((v + WORLD_HALF) / CELL)));
  }

  /** The slanted walls in the cell at column c, row r (undefined: none). */
  private cellSlants(c: number, r: number): Int32Array | undefined {
    const key = r * COLS + c;
    const block = (r >>> 3) * SLANT_BLOCK_COLS + (c >>> 3);
    return this.slantBlocks[block >>> 5]! & (1 << (block & 31))
      ? this.slantCells.get(key)
      : undefined;
  }

  /** Whether box i is part of a slanted wall's staircase (its prism stands for it: slants.ts). */
  isSlantBox(i: number): boolean {
    return ((this.slantBoxBits[i >>> 3]! >>> (i & 7)) & 1) === 1;
  }

  /** Calls `visit(offset into slants)` once for every slanted wall whose cells overlap x/z. */
  forEachSlant(minX: number, minZ: number, maxX: number, maxZ: number, visit: (o: number) => void) {
    if (!this.slantCount) return;
    const c0 = this.cellIndex(minX),
      c1 = this.cellIndex(maxX),
      r0 = this.cellIndex(minZ),
      r1 = this.cellIndex(maxZ);
    const stamp = this.nextStamp(),
      seen = this.scratch.slants;
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const l = this.cellSlants(c, r);
        if (l)
          for (const w of l) {
            if (seen[w] === stamp) continue;
            seen[w] = stamp;
            visit(w * SLANT);
          }
      }
  }

  /**
   * Where a hull whose step to (x, z) ran into the mine's rock slides to instead (mine.ts
   * mineSlide): x, z in `out`; false when the mine's rock is not what stopped it.
   */
  mineSlide(x: number, y: number, z: number, height: number, radius: number, out: Float64Array) {
    return this.mine ? mineSlide(this.mine, this.hf, x, y, z, height, radius, out) : false;
  }

  /** Whether a set's leg's fairing in the mine is near (x, z) (mine.ts nearMinePosts). */
  nearMinePosts(x: number, z: number) {
    return !!this.mine && nearMinePosts(this.mine, x, z);
  }

  /**
   * The slanted faces a hull at x/z (feet at y) is held by (movement.ts slides along them): for
   * each slanted wall it overlaps whose face it meets flat (not by a corner), that face's
   * outward normal and plane, three floats in `out` (up to four). Returns how many.
   */
  slantFaces(
    x: number,
    y: number,
    z: number,
    height: number,
    radius: number,
    out: Float64Array,
  ): number {
    if (!this.slantCount) return 0;
    let n = 0;
    const face = { edge: -1, gap: 0 },
      s = this.slants;
    this.forEachSlant(x - radius, z - radius, x + radius, z + radius, (o) => {
      if (n >= 4 || !prismOverlaps(s, o, x, y, z, height, radius)) return;
      if (!prismFace(s, o, x, z, radius, face)) return;
      out[n * 3] = s[o + S_NORMALS + face.edge * 2]!;
      out[n * 3 + 1] = s[o + S_NORMALS + face.edge * 2 + 1]!;
      out[n * 3 + 2] = s[o + S_PLANES + face.edge]!;
      n++;
    });
    return n;
  }

  get boxCount() {
    return this.boxes.length / 6;
  }

  /** Calls `visit(index)` once for every box whose cells overlap the x/z rectangle. */
  forEachBox(minX: number, minZ: number, maxX: number, maxZ: number, visit: (i: number) => void) {
    const c0 = this.cellIndex(minX),
      c1 = this.cellIndex(maxX),
      r0 = this.cellIndex(minZ),
      r1 = this.cellIndex(maxZ);
    // Most player hulls and support probes fit in one cell. A box occurs only once
    // in that cell, so deduplication stamps and typed-array writes do no useful work.
    const bytes = this.cellBytes;
    if (c0 === c1 && r0 === r1) {
      const s = this.slotOf(r0 * COLS + c0);
      if (s === undefined) return;
      let i = -1;
      for (let p = this.cellByteStart[s]!, e = this.cellByteStart[s + 1]!; p < e;) {
        let v = bytes[p++]!;
        if (v > 0x7f) {
          v &= 0x7f;
          let shift = 7,
            more: number;
          do {
            more = bytes[p++]!;
            v |= (more & 0x7f) << shift;
            shift += 7;
          } while (more > 0x7f);
        }
        visit((i += v + 1));
      }
      return;
    }
    const stamp = this.nextStamp(),
      seen = this.scratch.seen;
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const s = this.slotOf(r * COLS + c);
        if (s === undefined) continue;
        let i = -1;
        for (let p = this.cellByteStart[s]!, e = this.cellByteStart[s + 1]!; p < e;) {
          let v = bytes[p++]!;
          if (v > 0x7f) {
            v &= 0x7f;
            let shift = 7,
              more: number;
            do {
              more = bytes[p++]!;
              v |= (more & 0x7f) << shift;
              shift += 7;
            } while (more > 0x7f);
          }
          i += v + 1;
          if (seen[i] === stamp) continue;
          seen[i] = stamp;
          visit(i);
        }
      }
  }

  /**
   * Whether a box overlapping the square of half-width `radius` at x/z has its top between `y0`
   * and `y1`: a floor laid at the ground (the grass keeps off building floors flush with it or
   * buried under it).
   */
  topBetween(x: number, z: number, radius: number, y0: number, y1: number): boolean {
    let hit = false;
    const b = StaticWorld.BOX;
    this.forEachBox(x - radius, z - radius, x + radius, z + radius, (i) => {
      if (hit || this.isSlantBox(i)) return;
      this.boxes.box(i, b);
      const t = b[4]!;
      if (
        t >= y0 &&
        t <= y1 &&
        x + radius > b[0]! &&
        x - radius < b[3]! &&
        z + radius > b[2]! &&
        z - radius < b[5]!
      )
        hit = true;
    });
    if (!hit)
      this.forEachSlant(x - radius, z - radius, x + radius, z + radius, (o) => {
        const t = this.slants[o + S_Y1]!;
        if (!hit && t >= y0 && t <= y1 && prismUnder(this.slants, o, x, z, radius)) hit = true;
      });
    return hit;
  }

  /**
   * Whether a standing (or crouched) player hull — a square of half-width `radius` from `y` to
   * `y + height` — overlaps a box or a trunk.
   */
  blocked(x: number, y: number, z: number, height: number, radius: number): boolean {
    let hit = false;
    const x0 = x - radius,
      x1 = x + radius,
      z0 = z - radius,
      z1 = z + radius,
      head = y + height;
    const c0 = this.cellIndex(x0),
      c1 = this.cellIndex(x1),
      r0 = this.cellIndex(z0),
      r1 = this.cellIndex(z1);
    // (A box in two of the hull's cells is tested twice: the answer is the same.)
    cells: for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const b = this.cellBoxes(c, r);
        for (let o = 0, n = b.length; o < n; o += 6) {
          // Lowest first: this one and every later one is wholly over the head.
          if (!(head > Math.min(b[o + 1]!, b[o + 4]!) + 1e-7)) break;
          if (
            y < b[o + 4]! - 1e-7 &&
            x1 > b[o]! + 1e-7 &&
            x0 < b[o + 3]! - 1e-7 &&
            z1 > b[o + 2]! + 1e-7 &&
            z0 < b[o + 5]! - 1e-7
          ) {
            hit = true;
            break cells;
          }
        }
      }
    if (!hit && this.slantCount)
      walls: for (let r = r0; r <= r1; r++)
        for (let c = c0; c <= c1; c++) {
          const l = this.cellSlants(c, r);
          if (l)
            for (const w of l)
              if (prismOverlaps(this.slants, w * SLANT, x, y, z, height, radius)) {
                hit = true;
                break walls;
              }
        }
    if (hit) return hit;
    // The mine's rock round a hull underground (mine.ts).
    if (this.mine && mineBlocked(this.mine, this.hf, x, y, z, height, radius)) return true;
    if (!this.vegetation) return hit;
    forEachTrunkNear(this.vegetation, x, z, radius + 1, (tx, tz, r, h, ground) => {
      if (hit) return;
      if (y > ground + h || y + height < ground - 0.5) return;
      if (Math.hypot(tx - x, tz - z) < r + radius) hit = true;
    });
    return hit;
  }

  /**
   * Highest support under a hull at x/z that is not above `maxY`: the terrain, or the top of a
   * box overlapping the footprint. Used for landing and for stepping up (maxY = feet + step).
   */
  supportAt(x: number, z: number, radius: number, maxY: number): number {
    // The terrain, or underground the mine's floor (mine.ts): never the mountain over the head.
    let top = this.mine ? mineGround(this.mine, this.hf, x, z, maxY) : this.hf.heightAt(x, z);
    // Over a drop in the mine's floor (the old shaft's collar): the mine's floor under the
    // hull's edge, as a box's top under it holds it. Taken at the centre alone, a body fell as
    // its centre passed the edge and went down the hole with its side in the rock round it
    // (mine collision audit 2026-11-30). (Void floors only: the terrain is the centre's.)
    if (this.mine && top < maxY - MINE_EDGE_DROP && mineNear(this.mine, x, z, radius, top, maxY))
      for (const [ex, ez] of MINE_EDGE) {
        const g = voidFloor(this.mine, this.hf, x + ex * radius, z + ez * radius, maxY + 1e-6);
        if (g > top) top = g;
      }
    const x0 = x - radius,
      x1 = x + radius,
      z0 = z - radius,
      z1 = z + radius,
      limit = maxY + 1e-6;
    const c0 = this.cellIndex(x0),
      c1 = this.cellIndex(x1),
      r0 = this.cellIndex(z0),
      r1 = this.cellIndex(z1);
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const b = this.cellBoxes(c, r);
        for (let o = 0, n = b.length; o < n; o += 6) {
          // Lowest first: a box wholly over the limit has its top over it too.
          if (Math.min(b[o + 1]!, b[o + 4]!) > limit) break;
          const t = b[o + 4]!;
          if (
            t > top &&
            t <= limit &&
            x1 > b[o]! &&
            x0 < b[o + 3]! &&
            z1 > b[o + 2]! &&
            z0 < b[o + 5]!
          )
            top = t;
        }
      }
    if (this.slantCount)
      for (let r = r0; r <= r1; r++)
        for (let c = c0; c <= c1; c++) {
          const l = this.cellSlants(c, r);
          if (l)
            for (const w of l) {
              const o = w * SLANT,
                t = this.slants[o + S_Y1]!;
              if (t > top && t <= limit && prismUnder(this.slants, o, x, z, radius)) top = t;
            }
        }
    for (const d of this.decks) {
      if (x + radius < d.x0 || x - radius > d.x1 || z + radius < d.z0 || z - radius > d.z1)
        continue;
      const t = deckTopAt(d, x, z, radius);
      if (t > top && t <= maxY + 1e-6) top = t;
    }
    if (this.roadTop) {
      const t = this.roadTop(x, z);
      if (t !== null && t > top && t <= maxY + 1e-6) top = t;
    }
    return top;
  }

  /**
   * First hit of a ray with the ground, a box or a trunk within `maxDistance` (direction need
   * not be normalised). Boxes are tested cell by cell along the ray's x/z path.
   */
  raycast(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDistance: number,
    /** Bodies' boxes only, without the shot-only ones (reaching for loot, as before the fill). */
    solidOnly = false,
  ): RayHit | null {
    const len = Math.hypot(dx, dy, dz);
    if (!(len > 0)) return null;
    dx /= len;
    dy /= len;
    dz /= len;
    let best: RayHit | null = null;
    const ground = this.hf.raycast(ox, oy, oz, dx, dy, dz, maxDistance);
    if (ground) best = { distance: ground.distance, kind: "ground" };
    // The mine (mine.ts): a ray into a void (at a portal, or from underground) runs on through it
    // to the rock it meets.
    const m = this.mine;
    if (m) {
      const ex = ox + dx * maxDistance,
        ey = oy + dy * maxDistance,
        ez = oz + dz * maxDistance;
      if (
        Math.max(ox, ex) >= m.x0 &&
        Math.min(ox, ex) <= m.x1 &&
        Math.max(oz, ez) >= m.z0 &&
        Math.min(oz, ez) <= m.z1 &&
        Math.min(oy, ey) <= m.y1 &&
        (ground || mineNear(m, ox, oz, 0, oy - 1, oy + 1))
      ) {
        const t = mineRay(
          m,
          this.hf,
          ox,
          oy,
          oz,
          dx,
          dy,
          dz,
          maxDistance,
          ground ? ground.distance : null,
        );
        if (t === null) best = null;
        else if (!ground || t !== ground.distance)
          best = { distance: t, kind: "ground", rock: true };
        else if (oy + dy * t < this.hf.heightAt(ox + dx * t, oz + dz * t) - 0.05)
          best = { distance: t, kind: "ground", rock: true };
      }
    }
    const limit = best ? best.distance : maxDistance;
    // Walk the ray in steps of one cell and test the boxes of the cells it crosses.
    const boxes = this.boxes,
      b = StaticWorld.BOX,
      through = this.seeThroughBits,
      slantBits = this.slantBoxBits;
    const steps = Math.ceil(limit / CELL) + 1;
    let nearest = limit;
    let boxHit = false,
      boxIndex = -1;
    const stamp = this.nextStamp(),
      seen = this.scratch.seen,
      slantSeen = this.scratch.slants;
    for (let s = 0; s < steps; s++) {
      const t0 = s * CELL,
        t1 = Math.min(limit, (s + 1) * CELL);
      if (t0 > nearest) break;
      const ax = ox + dx * t0,
        az = oz + dz * t0,
        bx = ox + dx * t1,
        bz = oz + dz * t1;
      const c0 = this.cellIndex(Math.min(ax, bx)),
        c1 = this.cellIndex(Math.max(ax, bx)),
        r0 = this.cellIndex(Math.min(az, bz)),
        r1 = this.cellIndex(Math.max(az, bz));
      for (let r = r0; r <= r1; r++)
        for (let c = c0; c <= c1; c++) {
          const cs = this.slotOf(r * COLS + c);
          // The cell's solid boxes, then its shot-only boxes (`shot`: the second list).
          if (cs !== undefined) {
            let bytes = this.cellBytes,
              p = this.cellByteStart[cs]!,
              e = this.cellByteStart[cs + 1]!,
              i = -1,
              shot = false;
            for (;;) {
              if (p >= e) {
                if (shot || solidOnly) break;
                shot = true;
                bytes = this.shotBytes;
                p = this.shotByteStart[cs]!;
                e = this.shotByteStart[cs + 1]!;
                i = -1;
                continue;
              }
              let v = bytes[p++]!;
              if (v > 0x7f) {
                v &= 0x7f;
                let shift = 7,
                  more: number;
                do {
                  more = bytes[p++]!;
                  v |= (more & 0x7f) << shift;
                  shift += 7;
                } while (more > 0x7f);
              }
              i += v + 1;
              if (seen[i] === stamp) continue;
              seen[i] = stamp;
              if (!shot && (slantBits[i >>> 3]! >>> (i & 7)) & 1) continue;
              // A see-through fence: bodies only.
              if (!shot && through.length && (through[i >>> 3]! >>> (i & 7)) & 1) continue;
              boxes.box(i, b);
              // A shot-only box the ray starts in doesn't stop it: a body (or a grenade) that
              // stands in one, which it can, still sees, shoots and blasts out of it.
              if (
                shot &&
                ox > b[0]! &&
                ox < b[3]! &&
                oy > b[1]! &&
                oy < b[4]! &&
                oz > b[2]! &&
                oz < b[5]!
              )
                continue;
              const t = slab(ox, oy, oz, dx, dy, dz, b[0]!, b[1]!, b[2]!, b[3]!, b[4]!, b[5]!);
              if (t < nearest) {
                nearest = t;
                boxHit = true;
                boxIndex = i;
              }
            }
          }
          // The cell's slanted walls (numbered after the boxes).
          const l = this.slantCount ? this.cellSlants(c, r) : undefined;
          if (l)
            for (const w of l) {
              if (slantSeen[w] === stamp) continue;
              slantSeen[w] = stamp;
              const t = prismRay(this.slants, w * SLANT, ox, oy, oz, dx, dy, dz);
              if (t < nearest) {
                nearest = t;
                boxHit = true;
                boxIndex = this.boxCount + w;
              }
            }
        }
    }
    if (boxHit) best = { distance: nearest, kind: "box", box: boxIndex };
    // Trunks: only near the ray's first stretch is common; test along the ray in 30 m chunks.
    if (this.vegetation) {
      const reach = best ? best.distance : maxDistance;
      for (let t = 0; t < reach; t += 30) {
        const cx = ox + dx * (t + 15),
          cz = oz + dz * (t + 15);
        let hit = Infinity;
        let trunk: [number, number, number, number, number] | undefined;
        forEachTrunkNear(this.vegetation, cx, cz, 17, (tx, tz, r, h, groundY) => {
          const d = rayCylinder(ox, oy, oz, dx, dy, dz, tx, tz, r, groundY, groundY + h);
          if (d < hit) {
            hit = d;
            trunk = [tx, tz, r, groundY, groundY + h];
          }
        });
        if (hit < (best ? best.distance : maxDistance)) {
          best = trunk ? { distance: hit, kind: "trunk", trunk } : { distance: hit, kind: "trunk" };
          break;
        }
      }
    }
    return best;
  }
}

/**
 * The outward normal of what `raycast` hit at (x, y, z): the box's face the point lies on, the
 * ground's slope, a trunk's side (bullet impact marks, 2026-11-25).
 */
export function hitNormal(
  world: StaticWorld,
  hit: RayHit,
  x: number,
  y: number,
  z: number,
): [number, number, number] {
  if (hit.kind === "box" && hit.box !== undefined && hit.box >= world.boxCount) {
    const o = (hit.box - world.boxCount) * SLANT;
    return prismNormal(world.slants, o, prismNearestFace(world.slants, o, x, y, z));
  }
  if (hit.kind === "box" && hit.box !== undefined && hit.box >= 0) {
    const b = world.boxes,
      o = hit.box * 6;
    const faces: Array<[number, [number, number, number]]> = [
      [Math.abs(x - b.get(o)), [-1, 0, 0]],
      [Math.abs(x - b.get(o + 3)), [1, 0, 0]],
      [Math.abs(y - b.get(o + 1)), [0, -1, 0]],
      [Math.abs(y - b.get(o + 4)), [0, 1, 0]],
      [Math.abs(z - b.get(o + 2)), [0, 0, -1]],
      [Math.abs(z - b.get(o + 5)), [0, 0, 1]],
    ];
    let best = faces[0]!;
    for (const f of faces) if (f[0] < best[0]) best = f;
    return best[1];
  }
  if (hit.rock && world.mine) return rockNormal(world.mine, x, y, z);
  if (hit.kind === "trunk" && hit.trunk) {
    const nx = x - hit.trunk[0],
      nz = z - hit.trunk[1],
      l = Math.hypot(nx, nz) || 1;
    return [nx / l, 0, nz / l];
  }
  const n = world.hf.normalAt(x, z);
  return [n.x, n.y, n.z];
}

/**
 * Where the ray from (ox, oy, oz) along (dx, dy, dz) (unit) meets the blocker a ray met before
 * (`raycast`'s `box`, or `trunk`), or Infinity: the same test `raycast` makes for that blocker,
 * alone. A hit short of the ray's end is a hit for the whole ray (it is stopped there or
 * earlier, whatever else lies along it); a miss says nothing.
 */
export function blockerDistance(
  world: StaticWorld,
  box: number,
  trunk: ArrayLike<number> | undefined,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
): number {
  if (box >= world.boxCount)
    return prismRay(world.slants, (box - world.boxCount) * SLANT, ox, oy, oz, dx, dy, dz);
  if (box >= 0) {
    const b = world.boxes,
      o = box * 6;
    return slab(
      ox,
      oy,
      oz,
      dx,
      dy,
      dz,
      b.get(o),
      b.get(o + 1),
      b.get(o + 2),
      b.get(o + 3),
      b.get(o + 4),
      b.get(o + 5),
    );
  }
  if (trunk)
    return rayCylinder(
      ox,
      oy,
      oz,
      dx,
      dy,
      dz,
      trunk[0]!,
      trunk[1]!,
      trunk[2]!,
      trunk[3]!,
      trunk[4]!,
    );
  return Infinity;
}

export function slab(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
): number {
  // (Unrolled, no arrays: this runs for every box in every cell a ray crosses, and the tuples
  // it used to build were most of the garbage a full room made; performance pass 2026-11-14.)
  let near = 0,
    far = Infinity;
  if (Math.abs(dx) < 1e-12) {
    if (ox < x0 || ox > x1) return Infinity;
  } else {
    const a = (x0 - ox) / dx,
      c = (x1 - ox) / dx;
    near = Math.max(near, Math.min(a, c));
    far = Math.min(far, Math.max(a, c));
    if (near > far) return Infinity;
  }
  if (Math.abs(dy) < 1e-12) {
    if (oy < y0 || oy > y1) return Infinity;
  } else {
    const a = (y0 - oy) / dy,
      c = (y1 - oy) / dy;
    near = Math.max(near, Math.min(a, c));
    far = Math.min(far, Math.max(a, c));
    if (near > far) return Infinity;
  }
  if (Math.abs(dz) < 1e-12) {
    if (oz < z0 || oz > z1) return Infinity;
  } else {
    const a = (z0 - oz) / dz,
      c = (z1 - oz) / dz;
    near = Math.max(near, Math.min(a, c));
    far = Math.min(far, Math.max(a, c));
    if (near > far) return Infinity;
  }
  return far < 0 ? Infinity : near;
}

/** Ray against a vertical cylinder (axis x/z, radius r, from y0 to y1); Infinity if missed. */
function rayCylinder(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cz: number,
  r: number,
  y0: number,
  y1: number,
): number {
  const px = ox - cx,
    pz = oz - cz;
  const a = dx * dx + dz * dz;
  if (a < 1e-12) return Math.hypot(px, pz) <= r && oy >= y0 && oy <= y1 ? 0 : Infinity;
  const b = 2 * (px * dx + pz * dz),
    c = px * px + pz * pz - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return Infinity;
  const sq = Math.sqrt(disc);
  const t0 = (-b - sq) / (2 * a),
    t1 = (-b + sq) / (2 * a);
  if (t0 >= 0) {
    const y = oy + dy * t0;
    if (y >= y0 && y <= y1) return t0;
  }
  if (t1 >= 0) {
    const y = oy + dy * t1;
    if (y >= y0 && y <= y1) return t1;
  }
  return Infinity;
}
