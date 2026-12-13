import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { decodeHeightfield, type Heightfield } from "@/lib/fps/br/heightfield";
import { cellList, InstancedBoxes } from "@/lib/fps/br/collision-boxes";
import { BakedCollisionCoordinates } from "@/lib/fps/br/collision-coordinates";
import type { Island } from "@/lib/fps/br/island";
import { ladders } from "@/lib/fps/br/ladders";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { lifts } from "@/lib/fps/br/lifts";
import { rollLoot } from "@/lib/fps/br/loot";
import { indoorLootPoint, walledLootPoint } from "@/lib/fps/br/loot-spots";
import {
  bakeServerIsland,
  packPlacements,
  restoreServerIsland,
  unpackPlacements,
  type RestoredIsland,
  type ServerIsland,
} from "@/lib/fps/br/server-island";
import {
  decodeServerIsland,
  decodeServerWorld,
  encodeServerWorld,
} from "@/lib/fps/br/server-world";
import { StaticWorld, type CollisionData } from "@/lib/fps/br/static-world";
import { spawnVehicles } from "@/lib/fps/br/vehicles";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";

/**
 * The match server's island comes from the deployment's bake (server-island.ts), not from a
 * build in the room. What a room assembles from the baked bytes must be the island a build
 * from the world's files gives: the clients build theirs that way, and a server that stood
 * on other ground, doors or loot would disagree with every one of them.
 */
const bytes = (path: string) => {
  const b = readFileSync("public" + path);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const json = <T>(path: string) => JSON.parse(readFileSync("public" + path, "utf8")) as T;
/** A fixed sequence in [0, 1): the same points on every run. */
function sequence(seed: number) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

let meta: WorldMeta, collision: CollisionData, hf: Heightfield;
let built: Island, restored: RestoredIsland;
let encoded: ReturnType<typeof encodeServerWorld>;
let island: ServerIsland;

beforeAll(async () => {
  hf = await decodeHeightfield(bytes(WORLD_ASSETS.height), true);
  const cover = await decodeLandCover(bytes(WORLD_ASSETS.landcover));
  meta = json<WorldMeta>(WORLD_ASSETS.meta);
  collision = json<CollisionData>(WORLD_ASSETS.collision);
  const baked = bakeServerIsland(hf, cover, meta, collision);
  built = baked.built;
  island = baked.island;
  encoded = encodeServerWorld(
    baked.tables,
    WORLD_ASSETS.revision,
    baked.island as unknown as Record<string, unknown>,
  );
  // Through the bytes, as a room receives them.
  const chunks = encoded.chunks.map(
    (c) => c.buffer.slice(c.byteOffset, c.byteOffset + c.byteLength) as ArrayBuffer,
  );
  const decoded = decodeServerIsland(
    { ...encoded.islandManifest, chunks: chunks.map((_, i) => String(i)) },
    chunks,
    WORLD_ASSETS.revision,
  );
  restored = restoreServerIsland(
    json<WorldMeta>(WORLD_ASSETS.meta),
    decoded.tables,
    decoded.island as unknown as ServerIsland,
  );
}, 180_000);

describe("the match server's baked island", () => {
  it("has the layout, doors, panes and trees of an island built from the world's files", () => {
    const a = restored.island,
      b = built;
    expect(a.layout.length).toBe(b.layout.length);
    expect(JSON.stringify(a.layout)).toBe(JSON.stringify(b.layout));
    expect(JSON.stringify(a.doors.doors)).toBe(JSON.stringify(b.doors.doors));
    expect([...a.doors.cells]).toEqual([...b.doors.cells]);
    expect([a.doors.minY, a.doors.maxY]).toEqual([b.doors.minY, b.doors.maxY]);
    expect(a.panes.count).toBe(b.panes.count);
    for (const key of ["boxes", "placement", "cellKeys", "cellStart", "cellIds"] as const)
      expect(Buffer.from(a.panes[key].buffer).equals(Buffer.from(b.panes[key].buffer))).toBe(true);
    for (const key of ["clear", "planted", "roads"] as const) {
      expect([...a.vegetation[key].keys()]).toEqual([...b.vegetation[key].keys()]);
      for (const [cell, list] of a.vegetation[key])
        expect(Array.from(list)).toEqual(Array.from(b.vegetation[key].get(cell)!));
    }
    expect(Array.from(a.vegetation.jungles)).toEqual(Array.from(b.vegetation.jungles));
  });

  it("has the same ground, ladders and lifts", () => {
    const a = restored.island.solid.hf;
    expect([a.width, a.height, a.spacing, a.min, a.max]).toEqual([
      hf.width,
      hf.height,
      hf.spacing,
      hf.min,
      hf.max,
    ]);
    const next = sequence(7);
    for (let i = 0; i < 20_000; i++) {
      const x = (next() - 0.5) * 8200,
        z = (next() - 0.5) * 8200;
      expect(a.heightAt(x, z)).toBe(hf.heightAt(x, z));
      expect(restored.island.vegetation.cover.classIdAt(x, z)).toBe(
        built.vegetation.cover.classIdAt(x, z),
      );
    }
    expect(ladders(a).length).toBeGreaterThan(0);
    expect(JSON.stringify(ladders(a))).toBe(JSON.stringify(ladders(hf)));
    expect(lifts(a).length).toBeGreaterThan(0);
    expect(JSON.stringify(lifts(a))).toBe(JSON.stringify(lifts(hf)));
  });

  it("reads every box coordinate of the bake in place, bit for bit", () => {
    const a = restored.island.solid.boxes,
      b = built.solid.boxes;
    // The bake's arrays read where they lie: the instanced boxes (2026-12-13), no copies.
    expect(a).toBeInstanceOf(InstancedBoxes);
    const chunks = new Set(
      Object.values(a as InstancedBoxes)
        .filter((v) => ArrayBuffer.isView(v))
        .map((v) => (v as Uint8Array).buffer),
    );
    expect(chunks.size).toBe(1);
    expect(a.length).toBe(b.length);
    expect(a.byteLength).toBe(b.byteLength);
    let differ = 0;
    for (let i = 0; i < b.length; i++) if (!Object.is(a.get(i), b.get(i))) differ++;
    expect(differ).toBe(0);
  });

  it("restores the format 2 bake (island-v2.json, the deployed Worker's) to the same world", () => {
    // Written beside format 3 while a deployment is half done; a newer room reads it when the
    // site has no format 3 yet (StaticWorld.upgradeTables).
    const legacy = encodeServerWorld(
      StaticWorld.legacyTables(built.solid.bakedTables()),
      WORLD_ASSETS.revision,
      island as unknown as Record<string, unknown>,
      2,
    );
    const chunks = legacy.chunks.map(
      (c) => c.buffer.slice(c.byteOffset, c.byteOffset + c.byteLength) as ArrayBuffer,
    );
    const decoded = decodeServerIsland(
      { ...legacy.islandManifest, chunks: chunks.map((_, i) => String(i)) },
      chunks,
      WORLD_ASSETS.revision,
    );
    expect(legacy.islandManifest.format).toBe(2);
    // The older format's own fields, as the Worker before 2026-12-13 reads them.
    const t = decoded.tables as { boxes: unknown; cellItems: Uint32Array; seeThrough: Uint8Array };
    expect(t.boxes).toBeInstanceOf(BakedCollisionCoordinates);
    expect(t.cellItems.length).toBeGreaterThan(1_000_000);
    const old = restoreServerIsland(
      json<WorldMeta>(WORLD_ASSETS.meta),
      decoded.tables,
      decoded.island as never,
    ).island.solid;
    const b = built.solid;
    expect(old.boxCount).toBe(b.boxCount);
    for (let i = 0; i < b.boxes.length; i += 7) expect(old.boxes.get(i)).toBe(b.boxes.get(i));
    const next = sequence(5);
    for (let k = 0; k < 3000; k++) {
      const x = (next() - 0.5) * 8200,
        z = (next() - 0.5) * 8200,
        y = b.supportAt(x, z, 0.4, b.hf.heightAt(x, z) + 30);
      expect(old.supportAt(x, z, 0.4, y + 0.4)).toBe(b.supportAt(x, z, 0.4, y + 0.4));
      expect(old.blocked(x, y + 0.6, z, 1.8, 0.4)).toBe(b.blocked(x, y + 0.6, z, 1.8, 0.4));
      const a = next() * 6.28;
      expect(old.raycast(x, y + 1.5, z, Math.cos(a), -0.1, Math.sin(a), 120)).toEqual(
        b.raycast(x, y + 1.5, z, Math.cos(a), -0.1, Math.sin(a), 120),
      );
    }
  });

  it("answers collision, support, sight and road-surface queries as the built world does", () => {
    const a = restored.island.solid,
      b = built.solid;
    expect(a.boxCount).toBe(b.boxCount);
    const next = sequence(99);
    // Round the buildings (where the boxes, doors and panes are), then anywhere.
    const at: Array<[number, number]> = [];
    for (let i = 0; i < 4_000; i++) {
      const p = built.layout[Math.floor(next() * built.layout.length)]!;
      at.push([p.x + (next() - 0.5) * 30, p.z + (next() - 0.5) * 30]);
    }
    for (let i = 0; i < 1_000; i++) at.push([(next() - 0.5) * 8000, (next() - 0.5) * 8000]);
    let blocked = 0,
      hits = 0,
      paved = 0;
    for (const [x, z] of at) {
      const y = hf.heightAt(x, z) + next() * 12;
      const wall = a.blocked(x, y, z, 1.8, 0.35);
      expect(wall).toBe(b.blocked(x, y, z, 1.8, 0.35));
      if (wall) blocked++;
      expect(a.supportAt(x, z, 0.35, y + 2)).toBe(b.supportAt(x, z, 0.35, y + 2));
      const angle = next() * Math.PI * 2;
      const ray = a.raycast(x, y + 1, z, Math.cos(angle), -0.1, Math.sin(angle), 60);
      expect(ray).toEqual(b.raycast(x, y + 1, z, Math.cos(angle), -0.1, Math.sin(angle), 60));
      if (ray) hits++;
      const road = a.roadTop!(x, z);
      expect(road).toBe(b.roadTop!(x, z));
      if (road !== null) paved++;
    }
    // The points do meet walls, sight lines and asphalt: the comparison is not of nothing.
    expect(blocked).toBeGreaterThan(200);
    expect(hits).toBeGreaterThan(1_000);
    expect(paved).toBeGreaterThan(50);
  });

  it("rolls the same loot and parks the same vehicles for a match", () => {
    for (const seed of [1, 0x5eed1234, -77]) {
      const a = rollLoot(
          seed,
          restored.island.layout,
          restored.collision,
          restored.island.solid,
          meta,
        ),
        b = rollLoot(seed, built.layout, collision, built.solid, meta);
      expect(a.length).toBeGreaterThan(10_000);
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      expect(
        JSON.stringify(spawnVehicles(meta, restored.island.solid, seed, restored.island.layout)),
      ).toBe(JSON.stringify(spawnVehicles(meta, built.solid, seed, built.layout)));
    }
  });

  it("tests a loot room on the flat boxes as on the model's rows", () => {
    const next = sequence(3);
    const flat = restored.collision;
    expect(Object.keys(flat.packed!).length).toBeGreaterThan(20);
    let inside = 0;
    for (const model of Object.keys(flat.packed!)) {
      const rows = collision.models[model]!;
      for (let i = 0; i < 300; i++) {
        const box = rows[Math.floor(next() * rows.length)]!;
        const x = box[0]! + (next() - 0.5) * 6,
          y = Math.round(next() * 4) * 3 + next() * 0.4,
          z = box[2]! + (next() - 0.5) * 6;
        const indoor = indoorLootPoint(flat, model, x, y, z);
        expect(indoor).toBe(indoorLootPoint(collision, model, x, y, z));
        expect(walledLootPoint(flat, model, x, y, z)).toBe(
          walledLootPoint(collision, model, x, y, z),
        );
        if (indoor) inside++;
      }
    }
    expect(inside).toBeGreaterThan(100);
  });

  it("keeps what a room reads once apart from what it holds", () => {
    // A view keeps its whole chunk alive: the layout and the clearings (megabytes, read once)
    // must share no chunk with a section the room keeps for the match.
    const chunksOf = (packed: unknown, out = new Set<number>()): Set<number> => {
      if (!packed || typeof packed !== "object") return out;
      const node = packed as Record<string, unknown>;
      if (typeof node["chunk"] === "number" && typeof node["bytes"] === "number")
        out.add(node["chunk"]);
      else for (const value of Object.values(node)) chunksOf(value, out);
      return out;
    };
    const { assembly, ...kept } = encoded.islandManifest.island as Record<string, unknown>;
    const once = chunksOf(assembly),
      held = chunksOf(kept);
    chunksOf(encoded.islandManifest.tables, held);
    expect(once.size).toBeGreaterThan(0);
    for (const chunk of once) expect(held.has(chunk)).toBe(false);
    // And the tables' own chunks come first, as the format 1 manifest lists them alone.
    expect([...chunksOf(encoded.manifest.tables)].every((c) => c < encoded.tableChunks)).toBe(true);
    const tables = encoded.chunks
      .slice(0, encoded.tableChunks)
      .map((c) => c.buffer.slice(c.byteOffset, c.byteOffset + c.byteLength) as ArrayBuffer);
    type Lists = { cellByteStart: Uint32Array; cellBytes: Uint8Array };
    const alone = decodeServerWorld(
      { ...encoded.manifest, chunks: tables.map((_, i) => String(i)) },
      tables,
      WORLD_ASSETS.revision,
    ) as Lists;
    const own = built.solid as unknown as Lists;
    expect(alone.cellBytes.length).toBeGreaterThan(1_000_000);
    expect(Buffer.from(alone.cellBytes).equals(Buffer.from(own.cellBytes))).toBe(true);
    expect(Array.from(alone.cellByteStart)).toEqual(Array.from(own.cellByteStart));
    expect(cellList(alone.cellByteStart, alone.cellBytes, 0)).toEqual(
      cellList(own.cellByteStart, own.cellBytes, 0),
    );
  });

  it("carries every placement field, and refuses a bake for another world", () => {
    const some = built.layout.slice(0, 500);
    expect(unpackPlacements(packPlacements(some))).toEqual(some);
    expect(() => packPlacements([{ ...some[0]!, tilt: 1 } as never])).toThrow(/not baked/);
    expect(island.assembly.placed.model.length).toBeGreaterThan(built.layout.length);
    expect(() =>
      decodeServerIsland({ ...encoded.islandManifest, chunks: [] }, [], "another-world"),
    ).toThrow();
  });
});
