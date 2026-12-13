/**
 * The island's collision boxes as instances of shared templates (shared island memory audit,
 * 2026-12-13).
 *
 * A placed model's world boxes are its model boxes turned by the placement's quarter turns and
 * moved to its place (static-world.ts turnBox), kept as float32. 1.94 million world boxes come
 * from 205,000 model boxes (1,096 models, each placed up to thousands of times), and storing
 * every world coordinate, even paged and palette-coded (collision-coordinates.ts), held 21.8 MB
 * of the room isolate's 128 MB. Here each model's boxes are kept once (their numbers in one
 * palette of doubles, a 16-bit code a coordinate) and each placement is a turn and a place: a
 * coordinate is worked out on reading with the very operations the world was built with
 * (`turnBox`, `x0 + p.x`, the float32 store), so every one is the same number, bit for bit.
 * 6.8 MB for the same boxes.
 *
 * Boxes that are not a model's (bridges, walls, the mine's stairs, … : `raw`) are stored as
 * they are. Box numbers, and so the order of the boxes, are the world's as before: a box's
 * instance is found from its number (`blockFirst` and a byte a box, `boxInst`), never stored
 * by the cells.
 *
 * Gameplay module: no rendering state (fairness boundary).
 */

/** Boxes per `blockFirst` entry: a box's instance is at most 255 past its block's first. */
const BLOCK_SHIFT = 8;
/** An instance whose boxes are stored as they are (`raw`), not a template turned and moved. */
export const RAW_INSTANCE = 4;

/** What a box store answers (InstancedBoxes, and the older paged CollisionCoordinates). */
export interface BoxCoordinates {
  /** Coordinates (six a box). */
  readonly length: number;
  readonly byteLength: number;
  /** Coordinate `index` (box index / 6, its `index % 6`th: x0, y0, z0, x1, y1, z1). */
  get(index: number): number;
  /** Box i's six coordinates into `out`, as `get` gives them. */
  box(i: number, out: BoxOut): void;
}
export type BoxOut = { [k: number]: number };

/**
 * For `get`: coordinate k (0…5) of a box turned t quarter turns is SIGN · template[SRC] + the
 * place's x, y or z (k % 3); the tables are turnBox's cases (static-world.ts).
 */
// prettier-ignore
const SRC = Int8Array.of(0, 1, 2, 3, 4, 5, 2, 1, 3, 5, 4, 0, 3, 1, 5, 0, 4, 2, 5, 1, 0, 2, 4, 3);
// prettier-ignore
const SIGN = Int8Array.of(1, 1, 1, 1, 1, 1, 1, 1, -1, 1, 1, -1, -1, 1, -1, -1, 1, -1, -1, 1, 1, -1, 1, 1);

export class InstancedBoxes implements BoxCoordinates {
  /** Coordinates (six a box). */
  readonly length: number;
  /** The templates' numbers, each once (doubles: the model files' own values). */
  readonly palette: Float64Array;
  /** Six palette codes per template box: x0, y0, z0, x1, y1, z1 as the model has them. */
  readonly codes: Uint16Array | Uint32Array;
  /** The boxes stored as they are (float32), six a box. */
  readonly raw: Float32Array;
  /** Per instance: its first box's number. */
  readonly instBox: Uint32Array;
  /** Per instance: its first template box (or raw box, for a RAW_INSTANCE). */
  readonly instFrom: Uint32Array;
  /** Per instance: its quarter turns (0…3), or RAW_INSTANCE. */
  readonly instTurn: Uint8Array;
  /** Per instance: where it is placed (x, y, z), added to its turned template's coordinates. */
  readonly instXyz: Float64Array;
  /** Per block of 256 boxes: the instance its first box is in. */
  readonly blockFirst: Uint32Array;
  /** Per box: its instance less its block's first. */
  readonly boxInst: Uint8Array;

  constructor(fields: {
    length: number;
    palette: Float64Array;
    codes: Uint16Array | Uint32Array;
    raw: Float32Array;
    instBox: Uint32Array;
    instFrom: Uint32Array;
    instTurn: Uint8Array;
    instXyz: Float64Array;
    blockFirst: Uint32Array;
    boxInst: Uint8Array;
  }) {
    this.length = fields.length;
    this.palette = fields.palette;
    this.codes = fields.codes;
    this.raw = fields.raw;
    this.instBox = fields.instBox;
    this.instFrom = fields.instFrom;
    this.instTurn = fields.instTurn;
    this.instXyz = fields.instXyz;
    this.blockFirst = fields.blockFirst;
    this.boxInst = fields.boxInst;
    const boxes = this.length / 6;
    if (
      !Number.isInteger(boxes) ||
      this.boxInst.length !== boxes ||
      this.blockFirst.length !== Math.ceil(boxes / (1 << BLOCK_SHIFT)) ||
      this.instFrom.length !== this.instBox.length ||
      this.instTurn.length !== this.instBox.length ||
      this.instXyz.length !== this.instBox.length * 3
    )
      throw new Error("Instanced collision boxes do not fit together");
  }

  get byteLength(): number {
    return (
      this.palette.byteLength +
      this.codes.byteLength +
      this.raw.byteLength +
      this.instBox.byteLength +
      this.instFrom.byteLength +
      this.instTurn.byteLength +
      this.instXyz.byteLength +
      this.blockFirst.byteLength +
      this.boxInst.byteLength
    );
  }

  /** The instance box i belongs to. */
  instanceOf(i: number): number {
    return this.blockFirst[i >>> BLOCK_SHIFT]! + this.boxInst[i]!;
  }

  get(index: number): number {
    const i = (index / 6) | 0,
      k = index - i * 6;
    const n = this.blockFirst[i >>> BLOCK_SHIFT]! + this.boxInst[i]!;
    const t = this.instTurn[n]!;
    const at = (this.instFrom[n]! + i - this.instBox[n]!) * 6;
    if (t === RAW_INSTANCE) return this.raw[at + k]!;
    const s = t * 6 + k;
    const v = this.palette[this.codes[at + SRC[s]!]!]!;
    return Math.fround((SIGN[s]! < 0 ? -v : v) + this.instXyz[n * 3 + (k % 3)]!);
  }

  box(i: number, out: BoxOut): void {
    const n = this.blockFirst[i >>> BLOCK_SHIFT]! + this.boxInst[i]!;
    const t = this.instTurn[n]!;
    const at = (this.instFrom[n]! + i - this.instBox[n]!) * 6;
    if (t === RAW_INSTANCE) {
      const r = this.raw;
      out[0] = r[at]!;
      out[1] = r[at + 1]!;
      out[2] = r[at + 2]!;
      out[3] = r[at + 3]!;
      out[4] = r[at + 4]!;
      out[5] = r[at + 5]!;
      return;
    }
    const p = this.palette,
      c = this.codes,
      o = n * 3;
    // turnBox's cases (static-world.ts), then `x0 + p.x` and the float32 store as the world
    // was built.
    let x0: number, z0: number, x1: number, z1: number;
    switch (t) {
      case 1:
        x0 = p[c[at + 2]!]!;
        z0 = -p[c[at + 3]!]!;
        x1 = p[c[at + 5]!]!;
        z1 = -p[c[at]!]!;
        break;
      case 2:
        x0 = -p[c[at + 3]!]!;
        z0 = -p[c[at + 5]!]!;
        x1 = -p[c[at]!]!;
        z1 = -p[c[at + 2]!]!;
        break;
      case 3:
        x0 = -p[c[at + 5]!]!;
        z0 = p[c[at]!]!;
        x1 = -p[c[at + 2]!]!;
        z1 = p[c[at + 3]!]!;
        break;
      default:
        x0 = p[c[at]!]!;
        z0 = p[c[at + 2]!]!;
        x1 = p[c[at + 3]!]!;
        z1 = p[c[at + 5]!]!;
    }
    const x = this.instXyz[o]!,
      y = this.instXyz[o + 1]!,
      z = this.instXyz[o + 2]!;
    out[0] = Math.fround(x0 + x);
    out[1] = Math.fround(p[c[at + 1]!]! + y);
    out[2] = Math.fround(z0 + z);
    out[3] = Math.fround(x1 + x);
    out[4] = Math.fround(p[c[at + 4]!]! + y);
    out[5] = Math.fround(z1 + z);
  }
}

/** A template: its first box among the templates' and how many. */
export type BoxTemplate = { from: number; count: number };

/**
 * Builds InstancedBoxes in box order: `place` a template (its boxes turned and moved), `raw`
 * boxes as they are. `count` is the boxes there will be.
 */
export class InstancedBoxesBuilder {
  private readonly count: number;
  private boxes = 0;
  private readonly values: number[] = [];
  private readonly valueCode = new Map<number, number>();
  /** -0 has a code of its own (a Map takes it for 0). */
  private negativeZero = -1;
  private codes = new Uint32Array(6 * 1024);
  private templateBoxes = 0;
  private readonly templates = new Map<object, BoxTemplate>();
  private raw = new Float32Array(6 * 64);
  private rawBoxes = 0;
  private instBox: number[] = [];
  private instFrom: number[] = [];
  private instTurn: number[] = [];
  private instXyz: number[] = [];
  private readonly blockFirst: Uint32Array;
  private readonly boxInst: Uint8Array;

  constructor(count: number) {
    this.count = count;
    this.blockFirst = new Uint32Array(Math.ceil(count / (1 << BLOCK_SHIFT)));
    this.boxInst = new Uint8Array(count);
  }

  private code(v: number) {
    if (v === 0 && 1 / v < 0) {
      if (this.negativeZero < 0) {
        this.negativeZero = this.values.length;
        this.values.push(-0);
      }
      return this.negativeZero;
    }
    let c = this.valueCode.get(v);
    if (c === undefined) {
      this.valueCode.set(v, (c = this.values.length));
      this.values.push(v);
    }
    return c;
  }

  /**
   * A model's boxes as a template (once per `key`: the same rows are the same template), from
   * rows (number[][], six numbers a row are read) or flat (six a box).
   */
  template(key: object, boxes: ArrayLike<ArrayLike<number>> | ArrayLike<number>, flat = false) {
    let t = this.templates.get(key);
    if (t) return t;
    const n = flat ? boxes.length / 6 : boxes.length;
    t = { from: this.templateBoxes, count: n };
    const need = (this.templateBoxes + n) * 6;
    if (need > this.codes.length) {
      const grown = new Uint32Array(Math.max(need, this.codes.length * 2));
      grown.set(this.codes);
      this.codes = grown;
    }
    let o = this.templateBoxes * 6;
    for (let b = 0; b < n; b++)
      for (let k = 0; k < 6; k++)
        this.codes[o++] = this.code(
          flat
            ? (boxes as ArrayLike<number>)[b * 6 + k]!
            : (boxes as ArrayLike<ArrayLike<number>>)[b]![k]!,
        );
    this.templateBoxes += n;
    this.templates.set(key, t);
    return t;
  }

  private instance(from: number, n: number, turn: number, x: number, y: number, z: number) {
    if (this.boxes + n > this.count) throw new Error("More collision boxes than counted");
    const id = this.instBox.length;
    this.instBox.push(this.boxes);
    this.instFrom.push(from);
    this.instTurn.push(turn);
    this.instXyz.push(x, y, z);
    for (let b = this.boxes; b < this.boxes + n; b++) {
      if ((b & ((1 << BLOCK_SHIFT) - 1)) === 0) this.blockFirst[b >>> BLOCK_SHIFT] = id;
      const d = id - this.blockFirst[b >>> BLOCK_SHIFT]!;
      // (Each instance has a box: at most 255 begin after a block's first box.)
      if (d > 255) throw new Error("Collision box block spans too many instances");
      this.boxInst[b] = d;
    }
    this.boxes += n;
  }

  /** A template's boxes turned `turn` quarter turns and moved to x, y, z. */
  place(t: BoxTemplate, turn: number, x: number, y: number, z: number) {
    if (t.count) this.instance(t.from, t.count, turn & 3, x, y, z);
  }

  /** One box stored as it is (x0, y0, z0, x1, y1, z1 are read). */
  addRaw(b: ArrayLike<number>) {
    if (this.boxes + 1 > this.count) throw new Error("More collision boxes than counted");
    if ((this.rawBoxes + 1) * 6 > this.raw.length) {
      const grown = new Float32Array(this.raw.length * 2);
      grown.set(this.raw);
      this.raw = grown;
    }
    for (let k = 0; k < 6; k++) this.raw[this.rawBoxes * 6 + k] = b[k]!;
    const last = this.instBox.length - 1;
    // Raw boxes one after another are one instance.
    if (
      last >= 0 &&
      this.instTurn[last] === RAW_INSTANCE &&
      this.instFrom[last]! + (this.boxes - this.instBox[last]!) === this.rawBoxes
    ) {
      const b0 = this.boxes;
      if ((b0 & ((1 << BLOCK_SHIFT) - 1)) === 0) this.blockFirst[b0 >>> BLOCK_SHIFT] = last;
      const d = last - this.blockFirst[b0 >>> BLOCK_SHIFT]!;
      this.boxInst[b0] = d;
      this.boxes++;
    } else this.instance(this.rawBoxes, 1, RAW_INSTANCE, 0, 0, 0);
    this.rawBoxes++;
  }

  finish(): InstancedBoxes {
    if (this.boxes !== this.count) throw new Error("Fewer collision boxes than counted");
    const codes = this.codes.subarray(0, this.templateBoxes * 6);
    return new InstancedBoxes({
      length: this.count * 6,
      palette: Float64Array.from(this.values),
      codes: this.values.length <= 0x10000 ? Uint16Array.from(codes) : codes.slice(),
      raw: this.raw.slice(0, this.rawBoxes * 6),
      instBox: Uint32Array.from(this.instBox),
      instFrom: Uint32Array.from(this.instFrom),
      instTurn: Uint8Array.from(this.instTurn),
      instXyz: Float64Array.from(this.instXyz),
      blockFirst: this.blockFirst,
      boxInst: this.boxInst,
    });
  }
}

/**
 * Ascending box numbers per cell slot, as gaps (LEB128 bytes: number − previous − 1, the first
 * from −1). A cell's boxes are mostly a building's, numbered one after another: one byte a box
 * where a 32-bit number took four (the island's 3.06 million entries: 11.7 → 3.3 MB). Read in
 * order, as the lists were: `start` is each slot's first byte.
 */
export function packCellLists(
  start: Uint32Array,
  items: Uint32Array,
): { start: Uint32Array; bytes: Uint8Array } {
  const slots = start.length - 1;
  const at = new Uint32Array(slots + 1);
  let size = 0;
  for (let s = 0; s < slots; s++) {
    at[s] = size;
    let prev = -1;
    for (let k = start[s]!; k < start[s + 1]!; k++) {
      const gap = items[k]! - prev - 1;
      if (gap < 0) throw new Error("Cell lists must ascend");
      if (gap >= 1 << 28) throw new Error("Collision box number out of range");
      size += gap < 0x80 ? 1 : gap < 0x4000 ? 2 : gap < 0x200000 ? 3 : 4;
      prev = items[k]!;
    }
  }
  at[slots] = size;
  const bytes = new Uint8Array(size);
  let p = 0;
  for (let s = 0; s < slots; s++) {
    let prev = -1;
    for (let k = start[s]!; k < start[s + 1]!; k++) {
      let gap = items[k]! - prev - 1;
      prev = items[k]!;
      while (gap >= 0x80) {
        bytes[p++] = (gap & 0x7f) | 0x80;
        gap >>>= 7;
      }
      bytes[p++] = gap;
    }
  }
  return { start: at, bytes };
}

/** The numbers of slot s in lists packed by packCellLists, in order (tests, tools). */
export function cellList(start: Uint32Array, bytes: Uint8Array, s: number): number[] {
  const out: number[] = [];
  let i = -1;
  for (let p = start[s]!, e = start[s + 1]!; p < e;) {
    let v = bytes[p++]!;
    if (v > 0x7f) {
      v &= 0x7f;
      let shift = 7,
        b: number;
      do {
        b = bytes[p++]!;
        v |= (b & 0x7f) << shift;
        shift += 7;
      } while (b > 0x7f);
    }
    out.push((i += v + 1));
  }
  return out;
}

/** One bit a box from a byte a box (1 set). */
export function packBits(flags: ArrayLike<number>): Uint8Array {
  const bits = new Uint8Array(Math.ceil(flags.length / 8));
  for (let i = 0; i < flags.length; i++) if (flags[i]) bits[i >>> 3]! |= 1 << (i & 7);
  return bits;
}
