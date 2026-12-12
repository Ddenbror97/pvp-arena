import type { Loose } from "./inventory";
import { ITEM_IDS, ITEMS, type ItemId, type WeaponDef } from "./items";
import type { WorldItem } from "./loot";

/**
 * The items lying on the island during a match: rolled loot, drops and eliminated players'
 * gear. Indexed on a 32 m grid for reach checks and interest management. Clients learn about
 * items only near them (LOOT_SEND_M) and receive additions and removals as they change, so
 * nobody can read the whole map's loot off the wire.
 */
export const LOOT_SEND_M = 70;
const CELL = 32;
const key = (x: number, z: number) =>
  (Math.floor(x / CELL) + 512) * 1024 + Math.floor(z / CELL) + 512;
const CODE = new Map<ItemId, number>(ITEM_IDS.map((id, i) => [id, i]));
export const itemCode = (id: ItemId) => CODE.get(id)!;
export const itemFromCode = (code: number): ItemId | undefined => ITEM_IDS[code];

/**
 * Wire row: [id, item code, x, y, z, qty, durability|-1, magazine|-1, optic code|-1,
 * muzzle code|-1, extended magazine code|-1, laser code|-1, weapon skin code (0: none)].
 */
export type LootRow = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];
export function lootRow(i: WorldItem): LootRow {
  return [
    i.id,
    itemCode(i.item),
    i.x,
    i.y,
    i.z,
    i.qty,
    i.durability !== undefined ? Math.round(i.durability * 10) / 10 : -1,
    i.mag ?? -1,
    i.optic ? itemCode(i.optic) : -1,
    i.muzzle ? itemCode(i.muzzle) : -1,
    i.extMag ? itemCode(i.extMag) : -1,
    i.laser ? itemCode(i.laser) : -1,
    i.skin ?? 0,
  ];
}

/** What a LootItems read gives: the item, or for a compact one an object made for this read. */
export interface LootItems {
  readonly size: number;
  has(id: number): boolean;
  get(id: number): WorldItem | undefined;
  values(): IterableIterator<WorldItem>;
  keys(): IterableIterator<number>;
  entries(): IterableIterator<[number, WorldItem]>;
  [Symbol.iterator](): IterableIterator<[number, WorldItem]>;
}

/**
 * How a LootWorld holds each item it began with (`state`): gone, compact (its item, quantity and
 * place in typed arrays, the rest its item's definition: a rolled gun's full magazine and no
 * attachments, rolled armour's full durability), or kept as an object (any other shape).
 */
const GONE = 0,
  PLAIN = 1,
  GUN = 2,
  WORN = 3,
  OBJECT = 4;
/** By item code: a gun's magazine, armour's durability (what a compact item of it carries). */
const MAGAZINE = ITEM_IDS.map((id) => {
  const d = ITEMS[id];
  return d.category === "weapon" ? (d as WeaponDef).magazine : NaN;
});
const DURABILITY = ITEM_IDS.map((id) => {
  const d = ITEMS[id] as { durability?: number };
  return typeof d.durability === "number" ? d.durability : NaN;
});
const sameKeys = (o: object, keys: readonly string[]) => {
  const own = Object.keys(o);
  return own.length === keys.length && keys.every((k) => Object.hasOwn(o, k));
};
const INT32 = (v: number) =>
  Number.isInteger(v) && v >= -0x80000000 && v <= 0x7fffffff && !Object.is(v, -0);
/** The compact shape an item can be held in exactly (GONE: none; it stays an object). */
function compactShape(i: WorldItem): number {
  const code = CODE.get(i.item);
  if (code === undefined || !INT32(i.qty)) return GONE;
  if (typeof i.x !== "number" || typeof i.y !== "number" || typeof i.z !== "number") return GONE;
  if (sameKeys(i, ["id", "item", "qty", "x", "y", "z"])) return PLAIN;
  if (
    sameKeys(i, ["id", "item", "qty", "mag", "optic", "muzzle", "x", "y", "z"]) &&
    i.optic === null &&
    i.muzzle === null &&
    Object.is(i.mag, MAGAZINE[code])
  )
    return GUN;
  if (
    sameKeys(i, ["id", "item", "qty", "durability", "x", "y", "z"]) &&
    Object.is(i.durability, DURABILITY[code])
  )
    return WORN;
  return GONE;
}
/** A checkpoint row (match.ts checkpointBrMatch): [id, x, y to the millimetre, z, the rest]. */
export type LootCheckpointRow = [number, number, number, number, Loose];
const rowOf = ({ id, x, y, z, ...rest }: WorldItem): LootCheckpointRow => [
  id,
  x,
  Math.round(y * 1000) / 1000,
  z,
  rest,
];

/**
 * The items lying on the island in a match. The ones it began with (the rolled loot, or a
 * checkpoint's) are held compact: an id is an index into typed arrays of item codes, quantities
 * and places, and the 32 m grid lists them in one array (2026-12-09: a match's 25,000 rolled
 * items were an object each, with map and cell-set entries: 3.7 MB of the room isolate's 128 MB,
 * now about 1 MB). Items added since (drops, eliminated players' gear, supply drops) are objects
 * as before, and an initial item of any shape the arrays cannot hold exactly stays one.
 *
 * Everything reads as it did when every item was an object in one map filled in id order: the
 * same items, fields and values, `items` and `near` in the same order. `items.get` makes a new
 * object for a compact item on each read (a copy: change the world through its methods).
 * `near` and `count` hand their visitor, for a compact item, one object refilled for each item:
 * read it there, keep its id, never the object.
 */
export class LootWorld {
  readonly items: LootItems;
  /** Ids below this are the initial items' (state, code, qty, place); 0 when they are objects. */
  private readonly initialEnd: number;
  private readonly state: Uint8Array;
  private readonly code: Uint16Array;
  private readonly qty: Int32Array;
  /** x, y, z of each compact item. */
  private readonly place: Float64Array;
  /** The initial items by cell (ids ascending): cellIds[cellStart[c] … cellStart[c + 1]). */
  private readonly cellOf = new Map<number, number>();
  private readonly cellStart: Int32Array;
  private readonly cellIds: Int32Array;
  /** Items kept as objects: those added since, and initial ones of no compact shape. */
  private readonly objects = new Map<number, WorldItem>();
  /** The added items by cell, in the order added. */
  private readonly added = new Map<number, Set<number>>();
  /** How many compact items are on the ground (the rest of `items.size` is `objects`). */
  private compact = 0;
  private nextId = 0;
  /** Items whose row changed (quantity) since they were sent: resent to whoever knows them. */
  private changed = new Set<number>();
  /** Counts every add, removal and quantity change (the room checkpoints loot only when it moved). */
  revision = 0;
  /** Ids changed since takeTouched (each `revision` step names one). */
  private readonly touched = new Set<number>();
  /** What `near` and `count` lend a visitor for a compact item: one per shape, refilled. */
  private readonly lens: [WorldItem, WorldItem, WorldItem];

  constructor(initial: readonly WorldItem[] = []) {
    this.nextId = initial.reduce((m, i) => Math.max(m, i.id + 1), 0);
    // Compact when the ids ascend (rolled loot, a checkpoint's rows): their order, read or
    // visited, is then the ids' order, as the map they used to fill in that order gave it.
    let ascending = true;
    for (let k = 0; k < initial.length && ascending; k++) {
      const id = initial[k]!.id;
      ascending = Number.isInteger(id) && id >= 0 && (k === 0 || id > initial[k - 1]!.id);
    }
    const end = ascending ? this.nextId : 0;
    this.initialEnd = end;
    this.state = new Uint8Array(end);
    this.code = new Uint16Array(end);
    this.qty = new Int32Array(end);
    this.place = new Float64Array(end * 3);
    if (!ascending) {
      // As objects, in the order given (the map and the cells' sets as they always were).
      for (const i of initial) this.insert({ ...i });
      this.cellStart = new Int32Array(1);
      this.cellIds = new Int32Array(0);
    } else {
      const counts: number[] = [];
      const cellOfItem = new Int32Array(initial.length);
      initial.forEach((i, k) => {
        const key_ = key(i.x, i.z);
        let c = this.cellOf.get(key_);
        if (c === undefined) this.cellOf.set(key_, (c = counts.push(0) - 1));
        counts[c]!++;
        cellOfItem[k] = c;
      });
      this.cellStart = new Int32Array(counts.length + 1);
      for (let c = 0; c < counts.length; c++)
        this.cellStart[c + 1] = this.cellStart[c]! + counts[c]!;
      this.cellIds = new Int32Array(initial.length);
      const fill = this.cellStart.slice(0, counts.length);
      initial.forEach((i, k) => {
        const id = i.id;
        this.cellIds[fill[cellOfItem[k]!]!++] = id;
        const shape = compactShape(i);
        if (shape === GONE) {
          this.state[id] = OBJECT;
          this.objects.set(id, { ...i });
          return;
        }
        this.state[id] = shape;
        this.code[id] = CODE.get(i.item)!;
        this.qty[id] = i.qty;
        this.place[id * 3] = i.x;
        this.place[id * 3 + 1] = i.y;
        this.place[id * 3 + 2] = i.z;
        this.compact++;
      });
    }
    const lent = (extra: object): WorldItem =>
      ({ id: 0, item: ITEM_IDS[0]!, qty: 0, ...extra, x: 0.5, y: 0.5, z: 0.5 }) as WorldItem;
    this.lens = [lent({}), lent({ mag: 0, optic: null, muzzle: null }), lent({ durability: 0.5 })];
    const size = () => this.compact + this.objects.size;
    this.items = {
      get size() {
        return size();
      },
      has: (id) => this.has(id),
      get: (id) => this.get(id),
      values: () => this.values(),
      keys: () => this.ids(),
      entries: () => this.entries(),
      [Symbol.iterator]: () => this.entries(),
    };
  }

  private insert(i: WorldItem) {
    this.objects.set(i.id, i);
    const k = key(i.x, i.z);
    let c = this.added.get(k);
    if (!c) this.added.set(k, (c = new Set()));
    c.add(i.id);
  }

  private has(id: number) {
    const s = this.state[id];
    return s === undefined ? this.objects.has(id) : s !== GONE;
  }

  private get(id: number): WorldItem | undefined {
    const s = this.state[id];
    if (s === undefined || s === OBJECT) return this.objects.get(id);
    return s === GONE ? undefined : this.make(id, s);
  }

  /** A compact item as the object it was (its fields in the rolled loot's order). */
  private make(id: number, s: number): WorldItem {
    const c = this.code[id]!,
      o = id * 3;
    const item = ITEM_IDS[c]!,
      qty = this.qty[id]!,
      x = this.place[o]!,
      y = this.place[o + 1]!,
      z = this.place[o + 2]!;
    if (s === PLAIN) return { id, item, qty, x, y, z };
    if (s === GUN) return { id, item, qty, mag: MAGAZINE[c]!, optic: null, muzzle: null, x, y, z };
    return { id, item, qty, durability: DURABILITY[c]!, x, y, z };
  }

  /** The lens for a compact item, filled with it (valid until the next one is lent). */
  private lend(id: number, s: number): WorldItem {
    const c = this.code[id]!,
      o = id * 3;
    const lens = this.lens[s - 1]!;
    lens.id = id;
    lens.item = ITEM_IDS[c]!;
    lens.qty = this.qty[id]!;
    if (s === GUN) lens.mag = MAGAZINE[c]!;
    else if (s === WORN) lens.durability = DURABILITY[c]!;
    lens.x = this.place[o]!;
    lens.y = this.place[o + 1]!;
    lens.z = this.place[o + 2]!;
    return lens;
  }

  private *ids(): IterableIterator<number> {
    for (let id = 0; id < this.initialEnd; id++) if (this.state[id] !== GONE) yield id;
    for (const id of this.objects.keys()) if (id >= this.initialEnd) yield id;
  }

  private *values(): IterableIterator<WorldItem> {
    for (let id = 0; id < this.initialEnd; id++) {
      const s = this.state[id]!;
      if (s === GONE) continue;
      yield s === OBJECT ? this.objects.get(id)! : this.make(id, s);
    }
    for (const [id, i] of this.objects) if (id >= this.initialEnd) yield i;
  }

  private *entries(): IterableIterator<[number, WorldItem]> {
    for (const i of this.values()) yield [i.id, i];
  }

  add(loose: Loose, x: number, y: number, z: number): WorldItem {
    const i: WorldItem = {
      ...loose,
      id: this.nextId++,
      x: +x.toFixed(2),
      y: +y.toFixed(3),
      z: +z.toFixed(2),
    };
    this.insert(i);
    this.revision++;
    this.touched.add(i.id);
    return i;
  }

  remove(id: number) {
    const s = this.state[id];
    if (s === undefined) {
      const i = this.objects.get(id);
      if (!i) return;
      this.objects.delete(id);
      this.revision++;
      this.touched.add(id);
      this.added.get(key(i.x, i.z))?.delete(id);
      this.changed.delete(id);
      return;
    }
    if (s === GONE) return;
    if (s === OBJECT) this.objects.delete(id);
    else this.compact--;
    this.state[id] = GONE;
    this.revision++;
    this.touched.add(id);
    this.changed.delete(id);
  }

  /** A pickup that took only part of a stack. */
  setQty(id: number, qty: number) {
    const s = this.state[id];
    if (s === undefined || s === OBJECT) {
      const i = this.objects.get(id);
      if (!i) return;
      i.qty = qty;
    } else if (s === GONE) return;
    else if (INT32(qty)) this.qty[id] = qty;
    else {
      // A quantity the arrays cannot hold exactly: the item is an object from now on.
      const i = this.make(id, s);
      i.qty = qty;
      this.objects.set(id, i);
      this.state[id] = OBJECT;
      this.compact--;
    }
    this.revision++;
    this.touched.add(id);
    this.changed.add(id);
  }

  /**
   * Calls `visit` for every item within `radius` of x/z (cell by cell, each cell's in id order).
   * A compact item comes as a lent object, refilled for the next: keep its id, not it.
   */
  near(x: number, z: number, radius: number, visit: (i: WorldItem) => void) {
    const c0 = Math.floor((x - radius) / CELL),
      c1 = Math.floor((x + radius) / CELL),
      r0 = Math.floor((z - radius) / CELL),
      r1 = Math.floor((z + radius) / CELL);
    const place = this.place,
      state = this.state;
    for (let a = c0; a <= c1; a++)
      for (let b = r0; b <= r1; b++) {
        const k = (a + 512) * 1024 + b + 512;
        const c = this.cellOf.get(k);
        if (c !== undefined)
          for (let n = this.cellStart[c]!, e = this.cellStart[c + 1]!; n < e; n++) {
            const id = this.cellIds[n]!,
              s = state[id]!;
            if (s === GONE) continue;
            if (s === OBJECT) {
              const i = this.objects.get(id)!;
              if ((i.x - x) ** 2 + (i.z - z) ** 2 <= radius * radius) visit(i);
            } else if ((place[id * 3]! - x) ** 2 + (place[id * 3 + 2]! - z) ** 2 <= radius * radius)
              visit(this.lend(id, s));
          }
        const added = this.added.get(k);
        if (added)
          for (const id of added) {
            const i = this.objects.get(id)!;
            if ((i.x - x) ** 2 + (i.z - z) ** 2 <= radius * radius) visit(i);
          }
      }
  }

  /** How many items pass `test` (a compact item lent, as in `near`). */
  count(test: (i: WorldItem) => boolean) {
    let n = 0;
    for (let id = 0; id < this.initialEnd; id++) {
      const s = this.state[id]!;
      if (s !== GONE && test(s === OBJECT ? this.objects.get(id)! : this.lend(id, s))) n++;
    }
    for (const [id, i] of this.objects) if (id >= this.initialEnd && test(i)) n++;
    return n;
  }

  /** Where an item on the ground lies, x and z (NaN for none): a recipient's range (LootSync). */
  xOf(id: number) {
    const s = this.state[id];
    if (s === undefined || s === OBJECT) return this.objects.get(id)?.x ?? NaN;
    return s === GONE ? NaN : this.place[id * 3]!;
  }
  zOf(id: number) {
    const s = this.state[id];
    if (s === undefined || s === OBJECT) return this.objects.get(id)?.z ?? NaN;
    return s === GONE ? NaN : this.place[id * 3 + 2]!;
  }

  /**
   * The checkpoint's loot (match.ts checkpointBrMatch): a row per item, in id order, each the
   * item's fields but its id and place, as a row of the object it was. With `from`/`to`, the
   * items whose ids are in [from, to) only (the room stores the loot in chunks by id).
   */
  checkpointRows(from = 0, to = Infinity): LootCheckpointRow[] {
    const rows: LootCheckpointRow[] = [];
    for (let id = Math.max(0, from), end = Math.min(this.initialEnd, to); id < end; id++) {
      const s = this.state[id]!;
      if (s === GONE) continue;
      if (s === OBJECT) {
        rows.push(rowOf(this.objects.get(id)!));
        continue;
      }
      const c = this.code[id]!,
        item = ITEM_IDS[c]!,
        qty = this.qty[id]!,
        o = id * 3;
      rows.push([
        id,
        this.place[o]!,
        Math.round(this.place[o + 1]! * 1000) / 1000,
        this.place[o + 2]!,
        s === PLAIN
          ? { item, qty }
          : s === GUN
            ? { item, qty, mag: MAGAZINE[c]!, optic: null, muzzle: null }
            : { item, qty, durability: DURABILITY[c]! },
      ]);
    }
    if (to > this.initialEnd)
      for (const [id, i] of this.objects)
        if (id >= this.initialEnd && id >= from && id < to) rows.push(rowOf(i));
    return rows;
  }

  /** One past the highest id an item has had: the ids' range (the room's loot chunks). */
  get idEnd() {
    return this.nextId;
  }

  /**
   * The ids added, removed or changed in quantity since the last call (every change that moves
   * `revision`), then forgotten: the room rewrites only the loot chunks they are in.
   */
  takeTouched(): number[] {
    const ids = [...this.touched];
    this.touched.clear();
    return ids;
  }

  /** Clear the per-tick change list (after every view has been built). */
  flush() {
    this.changed.clear();
  }

  wasChanged(id: number) {
    return this.changed.has(id);
  }
}

/**
 * What one seat has been told about the loot. `diff` returns rows to add (new, or changed) and
 * ids to forget (gone, or out of range with some hysteresis so walking along the edge does not
 * resend items every tick).
 */
/** A recipient who has moved less than this since the last full diff, with no loot changed, is not diffed again. */
const LOOT_STILL_M = 2;
const NOTHING: { add: LootRow[]; del: number[] } = { add: [], del: [] };
export class LootSync {
  private known = new Set<number>();
  /** The loot revision and the place of the last full diff. */
  private seenRevision = -1;
  private seenX = NaN;
  private seenZ = NaN;
  diff(world: LootWorld, x: number, z: number) {
    // Nothing on the ground changed and the recipient is where they were (within 2 m of a
    // 70 m range): the answer is "nothing", without walking every item near them. This ran
    // for every recipient every snapshot (performance audit 2026-11-11).
    if (
      world.revision === this.seenRevision &&
      (x - this.seenX) ** 2 + (z - this.seenZ) ** 2 < LOOT_STILL_M * LOOT_STILL_M
    )
      return NOTHING;
    this.seenRevision = world.revision;
    this.seenX = x;
    this.seenZ = z;
    const add: LootRow[] = [],
      del: number[] = [];
    const inRange = new Set<number>();
    world.near(x, z, LOOT_SEND_M, (i) => {
      inRange.add(i.id);
      if (!this.known.has(i.id) || world.wasChanged(i.id)) add.push(lootRow(i));
    });
    for (const id of this.known) {
      if (!world.items.has(id)) del.push(id);
      else if (
        !inRange.has(id) &&
        Math.hypot(world.xOf(id) - x, world.zOf(id) - z) > LOOT_SEND_M + 15
      )
        del.push(id);
    }
    for (const id of del) this.known.delete(id);
    for (const r of add) this.known.add(r[0]);
    return { add, del };
  }
  reset() {
    this.seenRevision = -1;
    this.known.clear();
  }
}
