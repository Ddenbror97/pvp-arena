/** Immutable after construction. Consecutive model boxes reuse many coordinates.
 * Encode one bounded page at a time so world construction never needs a second
 * full-size coordinate buffer. The palette stores the original float32 bit patterns. */
const SHIFT = 10;
const PAGE = 1 << SHIFT;
type Page = { values: Float32Array; codes?: Uint8Array | Uint16Array };

export class CollisionCoordinates {
  private readonly pages: Page[] = [];
  private pending: Float32Array;
  private count = 0;

  constructor(readonly length: number) {
    this.pending = new Float32Array(Math.min(length, PAGE));
  }

  append(value: number) {
    const offset = this.count & (PAGE - 1);
    this.pending[offset] = value;
    this.count++;
    if (offset + 1 === this.pending.length) {
      this.pages.push(encode(this.pending));
      this.pending = new Float32Array(Math.min(PAGE, this.length - this.count));
    }
  }

  get(index: number): number {
    const page = this.pages[index >>> SHIFT]!;
    const offset = index & (PAGE - 1);
    return page.values[page.codes ? page.codes[offset]! : offset]!;
  }

  /** Box i's six coordinates (collision-boxes.ts BoxCoordinates). */
  box(i: number, out: { [k: number]: number }) {
    for (let k = 0; k < 6; k++) out[k] = this.get(i * 6 + k);
  }

  get byteLength(): number {
    return this.pages.reduce(
      (sum, page) => sum + page.values.byteLength + (page.codes?.byteLength ?? 0),
      0,
    );
  }
}

function encode(values: Float32Array): Page {
  const bits = new Uint32Array(values.buffer);
  const palette = new Map<number, number>();
  for (const value of bits) {
    if (!palette.has(value)) palette.set(value, palette.size);
  }
  const narrow = palette.size <= 256;
  if (palette.size * 4 + values.length * (narrow ? 1 : 2) >= values.byteLength) return { values };
  const codes = narrow ? new Uint8Array(bits.length) : new Uint16Array(bits.length);
  for (let i = 0; i < bits.length; i++) codes[i] = palette.get(bits[i]!)!;
  return { values: new Float32Array(Uint32Array.from(palette.keys()).buffer), codes };
}

/** Where the bake put one array (server-world.ts): its type, chunk, byte offset and size. */
export type BakedArray = { type: string; chunk: number; offset: number; bytes: number };

/** A raw page's codes: each coordinate its own (a page read through it is its floats). */
const IDENTITY = Uint16Array.from({ length: PAGE }, (_, i) => i);

/**
 * The pages of a baked CollisionCoordinates read where they lie in the bake's chunks: a page is
 * its values' offset in its chunk's float view and its codes' offset in the chunk's byte or
 * 16-bit view (a raw page's codes are IDENTITY), not an object and two typed arrays of its own.
 * The server island's 11,390 pages were 11,390 objects and 22,548 views, 1.8 MB of the room
 * isolate's 128 MB (2026-12-09). The bytes are the bake's own: `get` returns the float32 the
 * page's arrays hold, bit for bit, and with no branch and a few shared views it reads faster.
 */
export class BakedCollisionCoordinates {
  readonly length: number;
  readonly byteLength: number;
  /** Per page: the view its values are read through (its chunk's floats, shared). */
  private readonly valueViews: Float32Array[] = [];
  /** Per page: the view its codes are read through (its chunk's bytes or 16-bit codes, shared). */
  private readonly codeViews: (Uint8Array | Uint16Array)[] = [];
  /** Per page: where its values begin in its value view, and its codes in its code view. */
  private readonly valueAt: Uint32Array;
  private readonly codeAt: Uint32Array;

  private constructor(length: number, pages: number) {
    this.length = length;
    this.byteLength = 0;
    this.valueAt = new Uint32Array(pages);
    this.codeAt = new Uint32Array(pages);
  }

  /**
   * The baked pages (as the bake lists them) over the downloaded chunks, or null when their
   * layout is not one this reads in place (the caller then makes the pages' own views).
   */
  static read(
    length: number,
    pages: readonly { values: BakedArray; codes?: BakedArray }[],
    chunks: readonly ArrayBuffer[],
  ): BakedCollisionCoordinates | null {
    if (pages.length !== Math.ceil(length / PAGE)) return null;
    const out = new BakedCollisionCoordinates(length, pages.length);
    // One view of each kind a chunk, made when a page first needs it.
    const views = new Map<
      number,
      { floats: Float32Array; bytes: Uint8Array; shorts: Uint16Array }
    >();
    const viewOf = (a: BakedArray) => {
      const buffer = chunks[a.chunk];
      if (!buffer || a.offset < 0 || a.offset + a.bytes > buffer.byteLength) return null;
      let v = views.get(a.chunk);
      if (!v)
        views.set(
          a.chunk,
          (v = {
            floats: new Float32Array(buffer, 0, buffer.byteLength >>> 2),
            bytes: new Uint8Array(buffer),
            shorts: new Uint16Array(buffer, 0, buffer.byteLength >>> 1),
          }),
        );
      return v;
    };
    let bytes = 0;
    for (let p = 0; p < pages.length; p++) {
      const { values, codes } = pages[p]!;
      // A page holds PAGE coordinates, the last one the rest.
      const size = Math.min(PAGE, length - p * PAGE);
      const floats = values.bytes / 4;
      const v = values.type === "Float32Array" && values.offset % 4 === 0 ? viewOf(values) : null;
      if (!v) return null;
      if (codes) {
        const width = codes.type === "Uint8Array" ? 1 : codes.type === "Uint16Array" ? 2 : 0;
        // A palette no longer than its codes can number (codes index it).
        if (!width || codes.offset % width || codes.bytes !== size * width) return null;
        if (floats < 1 || floats > (width === 1 ? 256 : 65536)) return null;
        const c = viewOf(codes);
        if (!c) return null;
        out.codeViews.push(width === 1 ? c.bytes : c.shorts);
        out.codeAt[p] = codes.offset / width;
        bytes += codes.bytes;
      } else {
        if (floats !== size) return null;
        out.codeViews.push(IDENTITY);
      }
      out.valueViews.push(v.floats);
      out.valueAt[p] = values.offset / 4;
      bytes += values.bytes;
    }
    (out as { byteLength: number }).byteLength = bytes;
    return out;
  }

  get(index: number): number {
    const p = index >>> SHIFT;
    return this.valueViews[p]![
      this.valueAt[p]! + this.codeViews[p]![this.codeAt[p]! + (index & (PAGE - 1))]!
    ]!;
  }

  /** Box i's six coordinates (collision-boxes.ts BoxCoordinates). */
  box(i: number, out: { [k: number]: number }) {
    for (let k = 0; k < 6; k++) out[k] = this.get(i * 6 + k);
  }
}
