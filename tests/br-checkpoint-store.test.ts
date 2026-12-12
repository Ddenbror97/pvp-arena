import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  joinCheckpoint,
  lootChunkCount,
  lootKeys,
  LOOT_CHUNK,
  LOOT_CHUNK_IDS,
  splitCheckpoint,
  touchedChunks,
} from "../workers/fps/br-checkpoint";
import { checkpointBrMatch, createBrMatch, type BrCheckpoint } from "../src/lib/fps/br/match";
import type { WorldMeta } from "../src/lib/fps/br/world";
import { LootWorld } from "../src/lib/fps/br/loot-world";
import { BrRoom } from "../workers/fps/br";

type Rows = NonNullable<BrCheckpoint["lootRows"]>;
const rows = (n: number): Rows =>
  Array.from({ length: n }, (_, i) => [i, i * 0.5, 12.345, -i, { item: "ammo-rifle", qty: 30 }]);

describe("battle royale checkpoint storage", () => {
  it("does not traverse unchanged ground loot and rejoins the existing stored chunks exactly", () => {
    const meta = JSON.parse(readFileSync("public/fps/br/world.v7.json", "utf8")) as WorldMeta;
    const state = createBrMatch(meta, 7, () => 1);
    state.loot.add({ item: "ammo-rifle", qty: 30 }, 1, 2, 3);
    const full = checkpointBrMatch(state);
    const { chunks } = splitCheckpoint(full);
    const values = vi.spyOn(state.loot.items, "values");
    try {
      const lean = splitCheckpoint(checkpointBrMatch(state, false));
      expect(values).not.toHaveBeenCalled();
      expect(lean.chunks).toEqual([]);
      const keys = lootKeys(chunks.length);
      const stored = new Map(keys.map((key, i) => [key, chunks[i]!]));
      expect(joinCheckpoint(lean.data, keys, stored)).toEqual(full);
    } finally {
      values.mockRestore();
    }
  });

  it("stores the loot beside the checkpoint in chunks under the 2 MB value limit", () => {
    // A full island: about 15,000 items on the ground.
    const checkpoint = {
      seed: 7,
      phase: "active",
      lootRows: rows(15_001),
    } as unknown as BrCheckpoint & { lootRows: Rows };
    const { data, chunks } = splitCheckpoint(checkpoint);
    expect("lootRows" in data).toBe(false);
    expect(chunks.length).toBe(Math.ceil(15_001 / LOOT_CHUNK));
    for (const chunk of chunks) expect(JSON.stringify(chunk).length).toBeLessThan(1_000_000);
    const keys = lootKeys(chunks.length);
    const stored = new Map(keys.map((key, i) => [key, chunks[i]!]));
    const back = joinCheckpoint(data, keys, stored);
    expect(back.lootRows).toEqual(checkpoint.lootRows);
    expect((back as unknown as { seed: number }).seed).toBe(7);
  });

  it("an empty island has no chunks, and a missing chunk reads as empty", () => {
    const empty = { lootRows: [] } as unknown as BrCheckpoint & { lootRows: Rows };
    expect(splitCheckpoint(empty).chunks.length).toBe(0);
    expect(lootKeys(0)).toEqual([]);
    expect(joinCheckpoint({} as BrCheckpoint, lootKeys(2), new Map()).lootRows).toEqual([]);
  });

  it("the loot's revision moves with every change (the room rewrites loot only then)", () => {
    const loot = new LootWorld();
    const start = loot.revision;
    const item = loot.add({ item: "ammo-rifle", qty: 30 }, 1, 2, 3);
    expect(loot.revision).toBe(start + 1);
    loot.setQty(item.id, 10);
    expect(loot.revision).toBe(start + 2);
    loot.remove(item.id);
    expect(loot.revision).toBe(start + 3);
    loot.remove(item.id);
    expect(loot.revision).toBe(start + 3);
  });

  it("stores the loot by id range: a pickup rewrites its own chunk, and the chunks rejoin exactly", () => {
    // Owner, 2026-12-12 (the room's ticks stalled): with bots looting, every 5 s checkpoint
    // rewrote all ~15,000 rows (10 ms of a tick to store). Now only the chunks that changed.
    const items = Array.from({ length: 1700 }, (_, id) => ({
      id,
      item: "ammo-rifle" as const,
      qty: 30,
      x: id,
      y: 1,
      z: -id,
    }));
    const loot = new LootWorld(items);
    const chunked = () => {
      const all: Rows = [];
      for (let k = 0; k < lootChunkCount(loot.idEnd); k++)
        all.push(...loot.checkpointRows(k * LOOT_CHUNK_IDS, (k + 1) * LOOT_CHUNK_IDS));
      return all;
    };
    expect(chunked()).toEqual(loot.checkpointRows());
    expect(loot.takeTouched()).toEqual([]);
    loot.remove(3);
    loot.setQty(LOOT_CHUNK_IDS + 7, 5);
    const added = loot.add({ item: "ammo-rifle", qty: 9 }, 1, 2, 3);
    expect(touchedChunks(loot.takeTouched())).toEqual([
      0,
      1,
      Math.floor(added.id / LOOT_CHUNK_IDS),
    ]);
    expect(loot.takeTouched()).toEqual([]);
    expect(chunked()).toEqual(loot.checkpointRows());
    expect(lootChunkCount(loot.idEnd)).toBe(Math.ceil(1701 / LOOT_CHUNK_IDS));
  });
});

describe("battle royale room checkpoint writes", () => {
  it("writes only the changed loot chunks, and what is stored rejoins to the match's loot", async () => {
    const stored = new Map<string, unknown>();
    const puts: string[][] = [];
    const storage = {
      put: vi.fn(async (entries: Record<string, unknown>) => {
        puts.push(Object.keys(entries));
        for (const [k, v] of Object.entries(entries)) stored.set(k, structuredClone(v));
      }),
      delete: vi.fn(async (keys: string[]) => keys.forEach((k) => stored.delete(k))),
      setAlarm: vi.fn(async () => {}),
    };
    const context = {
      storage,
      getWebSockets: () => [],
      waitUntil: () => {},
    } as unknown as ConstructorParameters<typeof BrRoom>[0];
    const room = new BrRoom(context, {} as ConstructorParameters<typeof BrRoom>[1]);
    const internal = room as unknown as {
      clock: number;
      savedLoot: { revision: number; at: number; chunks: number };
      saveCheckpoint(state: unknown): Promise<void>;
    };
    const meta = JSON.parse(readFileSync("public/fps/br/world.v7.json", "utf8")) as WorldMeta;
    const items = Array.from({ length: 1700 }, (_, id) => ({
      id,
      item: "ammo-rifle" as const,
      qty: 30,
      x: id,
      y: 1,
      z: -id,
    }));
    const state = createBrMatch(meta, 7, () => 1, items);
    // A checkpoint stored before the id ranges, with more chunks than they need.
    internal.savedLoot = { revision: -1, at: 0, chunks: 9 };
    for (let k = 0; k < 9; k++) stored.set(`br:checkpoint:loot:${k}`, []);
    const restored = () => {
      const saved = stored.get("br:checkpoint") as { data: BrCheckpoint; lootChunks: number };
      const keys = lootKeys(saved.lootChunks);
      return joinCheckpoint(saved.data, keys, stored as Map<string, Rows>).lootRows;
    };
    internal.clock = 5000;
    await internal.saveCheckpoint(state);
    expect(puts.at(-1)!.length).toBe(1 + lootChunkCount(1700));
    expect([...stored.keys()].filter((k) => k.includes("loot")).length).toBe(lootChunkCount(1700));
    expect(restored()).toEqual(state.loot.checkpointRows());
    // A pickup and a drop: two chunks and the checkpoint, nothing else.
    state.loot.remove(10);
    state.loot.add({ item: "ammo-rifle", qty: 3 }, 4, 5, 6);
    internal.clock = 10_000;
    await internal.saveCheckpoint(state);
    expect(puts.at(-1)!.sort()).toEqual(
      ["br:checkpoint", "br:checkpoint:loot:0", "br:checkpoint:loot:3"].sort(),
    );
    expect(restored()).toEqual(state.loot.checkpointRows());
    // Nothing moved: the checkpoint alone.
    internal.clock = 15_000;
    await internal.saveCheckpoint(state);
    expect(puts.at(-1)).toEqual(["br:checkpoint"]);
    // A failed write: the next one stores every chunk.
    state.loot.remove(20);
    storage.put.mockRejectedValueOnce(new Error("storage down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    internal.clock = 20_000;
    await internal.saveCheckpoint(state);
    internal.clock = 25_000;
    await internal.saveCheckpoint(state);
    expect(puts.at(-1)!.length).toBe(1 + lootChunkCount(1701));
    expect(restored()).toEqual(state.loot.checkpointRows());
  });
});
