import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import {
  cellList,
  InstancedBoxes,
  InstancedBoxesBuilder,
  packBits,
  packCellLists,
} from "@/lib/fps/br/collision-boxes";
import { collisionFill } from "@/lib/fps/br/collision-fill";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland, type Island } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { SOLID_FENCES } from "@/lib/fps/br/fences";
import { StaticWorld, turnBox, type CollisionData } from "@/lib/fps/br/static-world";
import { WORLD_ASSETS, WORLD_HALF, type WorldMeta } from "@/lib/fps/br/world";

/**
 * The collision world's boxes as instances of shared templates, its cells' lists packed and its
 * flags as bits (shared island memory audit, 2026-12-13): the island's 1.94 million boxes in
 * 6.8 MB instead of 21.8, its cell lists in 3.8 MB instead of 13.6. Nothing about the world may
 * change: every coordinate, every list and every flag here is checked against the world worked
 * out the way StaticWorld did before (each box turned, moved and stored as float32 one by one).
 */
const bytes = (path: string) => {
  const b = readFileSync("public" + path);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const json = <T>(path: string) => JSON.parse(readFileSync("public" + path, "utf8")) as T;

describe("instanced collision boxes", () => {
  it("gives each box as its template turned, moved and stored as float32, bit for bit", () => {
    const rows = [
      [-1.25, 0, 0.1, 2.5, 3.3, 4.75],
      [0, -0, -0.3, 0.7, 1e-7, 0],
      [-0, 0.05, 1 / 3, 7, 9.999, 12.5],
    ];
    const flat = Float32Array.of(0.5, 0, 0.25, 1.5, 2, 0.75);
    const raws = [
      [-4000.123, 12.5, 333.3, -3999.9, 14, 340.01],
      [NaN, 0, -0, 1, 2, 3],
    ];
    const places = [
      [0, 10.5, 2.25, -7.125],
      [1, -4999.97, 0.333, 4999.5],
      [2, 0, 0, 0],
      [3, 123.456789, -2.5, -0.000001],
      [5, 1.1, 2.2, 3.3],
    ] as const;
    const count = places.length * (rows.length + 1) + raws.length;
    const b = new InstancedBoxesBuilder(count);
    const expected: number[] = [];
    for (const [turn, x, y, z] of places) {
      b.place(b.template(rows, rows), turn, x, y, z);
      for (const r of rows) {
        const t = turnBox(r, turn);
        expected.push(t[0] + x, t[1] + y, t[2] + z, t[3] + x, t[4] + y, t[5] + z);
      }
    }
    for (const r of raws) {
      b.addRaw(r);
      expected.push(...r);
    }
    for (const [turn, x, y, z] of places) {
      b.place(b.template(flat, flat, true), turn, x, y, z);
      const t = turnBox(Array.from(flat), turn);
      expected.push(t[0] + x, t[1] + y, t[2] + z, t[3] + x, t[4] + y, t[5] + z);
    }
    const boxes = b.finish();
    const stored = Float32Array.from(expected);
    expect(boxes.length).toBe(stored.length);
    const out = new Float64Array(6);
    for (let i = 0; i < count; i++) {
      boxes.box(i, out);
      for (let k = 0; k < 6; k++) {
        expect(Object.is(boxes.get(i * 6 + k), stored[i * 6 + k]), `box ${i} [${k}]`).toBe(true);
        expect(Object.is(out[k], stored[i * 6 + k]), `box ${i} [${k}] read whole`).toBe(true);
      }
    }
    // The template is kept once, whatever the placements.
    expect(boxes.codes.length).toBe((rows.length + 1) * 6);
    // Two raw boxes one after another are one instance.
    expect(boxes.instBox.length).toBe(places.length * 2 + 1);
  });

  it("finds each box's instance among long runs of one-box instances, and needs every box", () => {
    // 700 one-box instances, then one of 600 boxes, then 300 more: blocks of 256 boxes span
    // up to 256 instances (a byte a box).
    const one = [[0, 0, 0, 1, 1, 1]],
      big = Array.from({ length: 600 }, (_, i) => [i, 0, 0, i + 0.5, 1, 1]);
    const b = new InstancedBoxesBuilder(700 + 600 + 300);
    for (let k = 0; k < 700; k++) b.place(b.template(one, one), k & 3, k, 0, 0);
    b.place(b.template(big, big), 0, 0, 5, 0);
    for (let k = 0; k < 300; k++) b.place(b.template(one, one), 0, 0, 0, k);
    const boxes = b.finish();
    expect(boxes.instanceOf(0)).toBe(0);
    expect(boxes.instanceOf(699)).toBe(699);
    expect(boxes.instanceOf(700)).toBe(700);
    expect(boxes.instanceOf(1299)).toBe(700);
    expect(boxes.instanceOf(1300)).toBe(701);
    expect(boxes.get(1299 * 6 + 3)).toBe(599.5);
    expect(boxes.get(1599 * 6 + 5)).toBe(300);
    const short = new InstancedBoxesBuilder(3);
    short.place(short.template(one, one), 0, 0, 0, 0);
    expect(() => short.finish()).toThrow();
    expect(() => short.place(short.template(big, big), 0, 0, 0, 0)).toThrow();
  });

  it("codes the templates in 32 bits when they have more than 65,536 numbers", () => {
    const rows = Array.from({ length: 12_000 }, (_, i) => [
      i,
      i + 0.1,
      i + 0.2,
      i + 0.3,
      i + 0.4,
      i + 0.5,
    ]);
    const b = new InstancedBoxesBuilder(rows.length);
    b.place(b.template(rows, rows), 1, 2, 3, 4);
    const boxes = b.finish();
    expect(boxes.codes).toBeInstanceOf(Uint32Array);
    const t = turnBox(rows[11_999]!, 1);
    expect(boxes.get(11_999 * 6 + 3)).toBe(Math.fround(t[3] + 2));
  });

  it("packs ascending cell lists as gaps of one to four bytes, read back in order", () => {
    const lists = [
      [],
      [0],
      [0, 1, 2, 127, 128, 255, 16_510],
      [3, 2_100_000, 2_100_001, 268_000_000],
      [7],
    ];
    const start = new Uint32Array(lists.length + 1);
    lists.forEach((l, s) => (start[s + 1] = start[s]! + l.length));
    const items = Uint32Array.from(lists.flat());
    const packed = packCellLists(start, items);
    lists.forEach((l, s) => expect(cellList(packed.start, packed.bytes, s)).toEqual(l));
    // One byte a gap under 128: [0, 1, 2] are a byte each.
    expect(packed.start[2]! - packed.start[1]!).toBe(1);
    expect(() => packCellLists(Uint32Array.of(0, 2), Uint32Array.of(5, 5))).toThrow();
    const bits = packBits([1, 0, 0, 1, 0, 0, 0, 0, 1]);
    expect(Array.from(bits)).toEqual([0b1001, 1]);
  });
});

describe("the island's collision world, instanced", () => {
  let island: Island, collision: CollisionData;
  beforeAll(async () => {
    const hf = await decodeHeightfield(bytes(WORLD_ASSETS.height), true);
    const cover = await decodeLandCover(bytes(WORLD_ASSETS.landcover));
    collision = json<CollisionData>(WORLD_ASSETS.collision);
    island = buildIsland(hf, cover, json<WorldMeta>(WORLD_ASSETS.meta), collision);
  }, 120_000);

  it("has every model box of every placement where the old construction put it, bit for bit", () => {
    // The boxes as StaticWorld stored them one by one before (turnBox, `+ p.x`, float32):
    // the placed models' boxes, in placement order, are the world's first boxes.
    const solid = island.solid;
    expect(solid.boxes).toBeInstanceOf(InstancedBoxes);
    const placed = island.layout.filter((p) => !SOLID_FENCES.has(p.model));
    const fill = collisionFill(collision);
    const v = new Float32Array(6),
      out = new Float64Array(6);
    let i = 0,
      differ = 0;
    const check = (p: (typeof placed)[number], b: ArrayLike<number>) => {
      const t = turnBox(Array.from(b), p.turn);
      v.set([t[0] + p.x, t[1] + p.y, t[2] + p.z, t[3] + p.x, t[4] + p.y, t[5] + p.z]);
      solid.boxes.box(i, out);
      for (let k = 0; k < 6; k++)
        if (!Object.is(out[k], v[k]) || !Object.is(solid.boxes.get(i * 6 + k), v[k])) differ++;
      i++;
    };
    for (const p of placed) for (const b of collision.models[p.model]!) check(p, b);
    for (const p of placed) {
      const f = fill.body[p.model];
      if (f) for (let o = 0; o < f.length; o += 6) check(p, f.subarray(o, o + 6));
    }
    expect(i).toBeGreaterThan(1_600_000);
    expect(differ).toBe(0);
    // The shot-only fill boxes are the last: the same from the other end.
    let shot = 0;
    for (const p of placed) shot += (fill.shot[p.model]?.length ?? 0) / 6;
    i = solid.boxCount - shot;
    for (const p of placed) {
      const f = fill.shot[p.model];
      if (f) for (let o = 0; o < f.length; o += 6) check(p, f.subarray(o, o + 6));
    }
    expect(i).toBe(solid.boxCount);
    expect(differ).toBe(0);
  });

  it("lists in each 4 m cell every box over it, ascending, as the old grid did", () => {
    // The grid rebuilt plainly from the boxes: a Map of cell → boxes, as a reference.
    const solid = island.solid as unknown as {
      boxes: InstancedBoxes;
      solidCount: number;
      occupied: Uint32Array;
      firstSlot: Uint32Array;
      cellByteStart: Uint32Array;
      cellBytes: Uint8Array;
      shotByteStart: Uint32Array;
      shotBytes: Uint8Array;
    };
    const COLS = (2 * WORLD_HALF) / 4;
    const cell = (v: number) => Math.min(COLS - 1, Math.max(0, Math.floor((v + WORLD_HALF) / 4)));
    const ref = new Map<number, number[]>(),
      refShot = new Map<number, number[]>();
    const out = new Float64Array(6);
    for (let i = 0; i < solid.boxes.length / 6; i++) {
      solid.boxes.box(i, out);
      for (let r = cell(out[2]!); r <= cell(out[5]!); r++)
        for (let c = cell(out[0]!); c <= cell(out[3]!); c++) {
          const into = i < solid.solidCount ? ref : refShot;
          let l = into.get(r * COLS + c);
          if (!l) into.set(r * COLS + c, (l = []));
          l.push(i);
        }
    }
    const keys = [...new Set([...ref.keys(), ...refShot.keys()])].sort((a, b) => a - b);
    expect(keys.length).toBe(solid.cellByteStart.length - 1);
    let entries = 0;
    keys.forEach((key, s) => {
      // The slot of a cell is its rank among the occupied cells (slotOf).
      expect((solid.occupied[key >>> 5]! >>> (key & 31)) & 1).toBe(1);
      expect(cellList(solid.cellByteStart, solid.cellBytes, s)).toEqual(ref.get(key) ?? []);
      expect(cellList(solid.shotByteStart, solid.shotBytes, s)).toEqual(refShot.get(key) ?? []);
      entries += (ref.get(key)?.length ?? 0) + (refShot.get(key)?.length ?? 0);
    });
    expect(entries).toBeGreaterThan(3_000_000);
  });

  it("goes to the older tables and back without a change", () => {
    const tables = island.solid.bakedTables();
    const back = StaticWorld.upgradeTables(StaticWorld.legacyTables(tables));
    for (const key of [
      "cellByteStart",
      "cellBytes",
      "shotByteStart",
      "shotBytes",
      "seeThroughBits",
      "slantBoxBits",
    ])
      expect(
        Buffer.from(back[key] as Uint8Array).equals(Buffer.from(tables[key] as Uint8Array)),
        key,
      ).toBe(true);
    const old = StaticWorld.legacyTables(tables) as {
      seeThrough: Uint8Array;
      slantBox: Uint8Array;
    };
    // The flags: a byte a box there, a bit here; the see-through fences and slanted walls' boxes.
    expect(old.seeThrough.reduce((n, f) => n + f, 0)).toBeGreaterThan(1000);
    expect(old.slantBox.reduce((n, f) => n + f, 0)).toBeGreaterThan(1000);
    for (let i = 0; i < old.slantBox.length; i++)
      if (old.slantBox[i] !== (island.solid.isSlantBox(i) ? 1 : 0)) throw new Error(`flag ${i}`);
  });
});
