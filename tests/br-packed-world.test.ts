import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { decodeHeightfield } from "../src/lib/fps/br/heightfield";
import { drawnGround } from "../src/lib/fps/br/paved";
import { WORLD_ASSETS } from "../src/lib/fps/br/world";
import {
  BakedCollisionCoordinates,
  CollisionCoordinates,
  type BakedArray,
} from "../src/lib/fps/br/collision-coordinates";
import { decodeServerWorld, encodeServerWorld } from "../src/lib/fps/br/server-world";
import { packCollisionModels } from "../workers/fps/br";

describe("BR server packed world", () => {
  it("preserves float bits across narrow, wide, raw and partial pages", () => {
    const raw = Float32Array.from({ length: 3 * 4096 + 19 }, (_, i) =>
      i < 4096 ? (i % 3 === 0 ? -0 : i % 2) : i < 8192 ? i % 601 : i / 7,
    );
    const packed = new CollisionCoordinates(raw.length);
    for (const coordinate of raw) packed.append(coordinate);
    expect(packed.byteLength).toBeLessThan(raw.byteLength);
    expect(Array.from(raw, (_, i) => packed.get(i))).toEqual(Array.from(raw));
  });
  it("reads baked pages in place, bit for bit, wherever the bake put their arrays", () => {
    // Narrow (byte codes), wide (16-bit codes), raw and a partial last page, -0 and NaN too.
    const raw = Float32Array.from({ length: 5 * 1024 + 300 }, (_, i) =>
      i < 1024
        ? i % 5 === 0
          ? -0
          : (i % 7) * 0.25
        : i < 2048
          ? (i % 400) / 3
          : i < 3072
            ? i / 7
            : i === 3500
              ? NaN
              : (i % 211) - 0.5,
    );
    const built = new CollisionCoordinates(raw.length);
    for (const v of raw) built.append(v);
    type Page = { values: Float32Array; codes?: Uint8Array | Uint16Array };
    const pages = (built as unknown as { pages: Page[] }).pages;
    expect(pages.some((p) => p.codes instanceof Uint8Array)).toBe(true);
    expect(pages.some((p) => p.codes instanceof Uint16Array)).toBe(true);
    expect(pages.some((p) => !p.codes)).toBe(true);
    // Two chunks, the arrays 8-byte aligned as the bake lays them; one page's palette at the
    // end of the first chunk and its codes at the start of the second.
    const chunks = [new ArrayBuffer(64 * 1024), new ArrayBuffer(64 * 1024)];
    const at = [16, 8];
    const put = (a: Float32Array | Uint8Array | Uint16Array, chunk: number): BakedArray => {
      const offset = Math.ceil(at[chunk]! / 8) * 8;
      new Uint8Array(chunks[chunk]!, offset, a.byteLength).set(
        new Uint8Array(a.buffer, a.byteOffset, a.byteLength),
      );
      at[chunk] = offset + a.byteLength;
      return { type: a.constructor.name, chunk, offset, bytes: a.byteLength };
    };
    const refs = pages.map((p, i) => {
      const values = put(p.values, i < 4 ? 0 : 1);
      return { values, ...(p.codes && { codes: put(p.codes, i < 3 ? 0 : 1) }) };
    });
    expect(refs.some((r) => r.codes && r.codes.chunk !== r.values.chunk)).toBe(true);
    const read = BakedCollisionCoordinates.read(raw.length, refs, chunks)!;
    expect(read).toBeInstanceOf(BakedCollisionCoordinates);
    expect(read.length).toBe(built.length);
    expect(read.byteLength).toBe(built.byteLength);
    for (let i = 0; i < raw.length; i++) expect(Object.is(read.get(i), built.get(i))).toBe(true);
    // A layout it cannot read in place (an unaligned palette, a short page) is left to views.
    const odd = refs.map((r, i) => (i === 1 ? { ...r, values: { ...r.values, offset: 2 } } : r));
    expect(BakedCollisionCoordinates.read(raw.length, odd, chunks)).toBeNull();
    expect(BakedCollisionCoordinates.read(raw.length + 1024, refs, chunks)).toBeNull();
  });

  it("restores a bake's coordinates in place, and never bakes them again", () => {
    const raw = Float32Array.from({ length: 3 * 1024 + 7 }, (_, i) => (i % 300) * 0.5 - 20);
    const built = new CollisionCoordinates(raw.length);
    for (const v of raw) built.append(v);
    const baked = encodeServerWorld({ boxes: built }, "test");
    baked.manifest.chunks = baked.chunks.map((_, i) => String(i));
    const buffers = baked.chunks.map(
      (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer,
    );
    const restored = decodeServerWorld(baked.manifest, buffers, "test")["boxes"] as
      BakedCollisionCoordinates | CollisionCoordinates;
    expect(restored).toBeInstanceOf(BakedCollisionCoordinates);
    for (let i = 0; i < raw.length; i++) expect(restored.get(i)).toBe(built.get(i));
    expect(() => encodeServerWorld({ boxes: restored }, "test")).toThrow();
  });

  it("preserves terrain samples, slopes and road support exactly", async () => {
    const file = readFileSync("public" + WORLD_ASSETS.height);
    const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    const normal = await decodeHeightfield(bytes);
    const compact = await decodeHeightfield(bytes, true);
    for (let j = 0; j < normal.height; j += 17)
      for (let i = 0; i < normal.width; i += 19)
        expect(compact.sample(i, j)).toBe(normal.sample(i, j));
    const a = drawnGround(normal),
      b = drawnGround(compact);
    for (let i = 0; i < 100; i++) {
      const x = -4900 + i * 97.31,
        z = 4800 - i * 93.13;
      expect(compact.heightAt(x, z)).toBe(normal.heightAt(x, z));
      expect(compact.meshAt(x, z)).toEqual(normal.meshAt(x, z));
      expect(b(x, z)).toBe(a(x, z));
    }
  });
  it("preserves collision rows and array operations without retaining row arrays", () => {
    const rows = [
      [-1.125, 0, 2.42, 3, 4.1, 5],
      [6, 7, 8, 9, 10, 11],
    ];
    const collision = { voxel: 0.1, models: { a: rows, empty: [] } };
    packCollisionModels(collision);
    expect([...collision.models.a]).toEqual(rows);
    expect(collision.models.a.map((row) => row[0])).toEqual([-1.125, 6]);
    expect(collision.models.a.reduce((sum, row) => sum + row[1]!, 0)).toBe(7);
    expect(collision.models.a[2]).toBeUndefined();
    expect(collision.models.empty.length).toBe(0);
  });
});
