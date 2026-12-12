import type { BrCheckpoint } from "../../src/lib/fps/br/match";

/**
 * The battle royale checkpoint as stored values (foundation audit 2026-11-10). One value held
 * the whole match, about 1 MB, nine tenths of it the ground loot, against a limit of 2 MB per
 * stored value. The loot is stored beside the rest in chunks of LOOT_CHUNK rows.
 */
export const LOOT_CHUNK = 4000;
/**
 * The room's loot chunks hold the items of an id range each, LOOT_CHUNK_IDS ids (owner,
 * 2026-12-12: the room's ticks stalled). Chunk k holds ids [k·N, (k+1)·N): an item picked up,
 * dropped or split changes its own chunk only, and a checkpoint rewrites only those. Before,
 * chunks were cut by row count, so one pickup shifted every later chunk and the whole ground
 * loot (~15,000 rows, 10 ms of the room's tick to store) went out every 5 s once bots looted.
 * About 34 chunks on an island (a put or get takes 128 keys).
 */
export const LOOT_CHUNK_IDS = 500;

/** The id-range chunks the loot's ids up to `idEnd` need. */
export const lootChunkCount = (idEnd: number) => Math.ceil(Math.max(0, idEnd) / LOOT_CHUNK_IDS);

/** The chunks the touched ids are in, ascending, each once. */
export const touchedChunks = (ids: readonly number[]) =>
  [...new Set(ids.map((id) => Math.floor(id / LOOT_CHUNK_IDS)))].sort((a, b) => a - b);
export const LOOT_KEY = "br:checkpoint:loot:";
type LootRows = NonNullable<BrCheckpoint["lootRows"]>;

/** The checkpoint without its loot, and the loot in chunks. */
export function splitCheckpoint(checkpoint: BrCheckpoint & { lootRows: LootRows }) {
  const { lootRows, ...data } = checkpoint;
  const chunks: LootRows[] = [];
  for (let i = 0; i < lootRows.length; i += LOOT_CHUNK)
    chunks.push(lootRows.slice(i, i + LOOT_CHUNK));
  return { data: data as BrCheckpoint, chunks };
}

/** The stored keys of `count` loot chunks. */
export const lootKeys = (count: number) =>
  Array.from({ length: Math.max(0, count) }, (_, i) => `${LOOT_KEY}${i}`);

/** The checkpoint with its loot back (chunks missing from storage count as empty). */
export function joinCheckpoint(
  data: BrCheckpoint,
  keys: string[],
  stored: Map<string, LootRows>,
): BrCheckpoint {
  const lootRows: LootRows = [];
  for (const key of keys) for (const row of stored.get(key) ?? []) lootRows.push(row);
  return { ...data, lootRows };
}
