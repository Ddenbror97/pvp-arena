/**
 * The deployment bake's work (bundled and run by bake-server-world.mjs): the island built
 * from the world's files, what a match room needs of it encoded, and the encoded island
 * restored and compared with the one just built before anything is published.
 */
import fs from "node:fs";
import { decodeHeightfield } from "../../src/lib/fps/br/heightfield";
import { decodeLandCover } from "../../src/lib/fps/br/landcover";
import { rollLoot } from "../../src/lib/fps/br/loot";
import { bakeServerIsland, restoreServerIsland } from "../../src/lib/fps/br/server-island";
import type { ServerIsland } from "../../src/lib/fps/br/server-island";
import { decodeServerIsland, encodeServerWorld } from "../../src/lib/fps/br/server-world";
import { StaticWorld, type CollisionData } from "../../src/lib/fps/br/static-world";
import { spawnVehicles } from "../../src/lib/fps/br/vehicles";
import { WORLD_ASSETS, type WorldMeta } from "../../src/lib/fps/br/world";

const bytes = (p: string) => {
  const b = fs.readFileSync("public" + p);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const json = <T>(p: string) => JSON.parse(fs.readFileSync("public" + p, "utf8")) as T;

const hf = await decodeHeightfield(bytes(WORLD_ASSETS.height), true),
  cover = await decodeLandCover(bytes(WORLD_ASSETS.landcover));
const meta = json<WorldMeta>(WORLD_ASSETS.meta),
  collision = json<CollisionData>(WORLD_ASSETS.collision);
const baked = bakeServerIsland(hf, cover, meta, collision);
export const result = encodeServerWorld(
  baked.tables,
  WORLD_ASSETS.revision,
  baked.island as unknown as Record<string, unknown>,
);
/**
 * The same island in format 2 (island-v2.json): its tables as the Worker deployed before
 * 2026-12-13 reads them, for its rooms while a deployment is half done (site first). Its
 * island sections are the same bytes as format 3's, so they are the same files.
 */
export const legacy = encodeServerWorld(
  StaticWorld.legacyTables(baked.tables),
  WORLD_ASSETS.revision,
  baked.island as unknown as Record<string, unknown>,
  2,
);

// What a room will assemble from these bytes must be the island just built (both formats).
const restoreFrom = (encoded: typeof result) => {
  const decoded = decodeServerIsland(
    { ...encoded.islandManifest, chunks: encoded.chunks.map((_, i) => String(i)) },
    encoded.chunks.map(
      (c) => c.buffer.slice(c.byteOffset, c.byteOffset + c.byteLength) as ArrayBuffer,
    ),
    WORLD_ASSETS.revision,
  );
  return restoreServerIsland(
    json<WorldMeta>(WORLD_ASSETS.meta),
    decoded.tables,
    decoded.island as unknown as ServerIsland,
  );
};
const restored = restoreFrom(result);
// Every box coordinate, bit for bit, in both formats; the cells' lists as the world has them.
{
  const fromLegacy = restoreFrom(legacy).island.solid;
  const a = restored.island.solid.boxes,
    b = baked.built.solid.boxes,
    c = fromLegacy.boxes;
  if (a.length !== b.length || c.length !== b.length)
    throw new Error("Server island bake: the restored boxes differ in number");
  for (let i = 0; i < b.length; i++) {
    const v = b.get(i);
    if (!Object.is(a.get(i), v) || !Object.is(c.get(i), v))
      throw new Error(`Server island bake: box coordinate ${i} differs once restored`);
  }
  for (let i = 0; i < baked.built.solid.boxCount; i++)
    if (
      restored.island.solid.isSlantBox(i) !== baked.built.solid.isSlantBox(i) ||
      fromLegacy.isSlantBox(i) !== baked.built.solid.isSlantBox(i)
    )
      throw new Error(`Server island bake: box ${i}'s slant flag differs once restored`);
}
const same = (name: string, a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error(`Server island bake: the restored ${name} differ from the built island`);
};
same("layout", restored.island.layout, baked.built.layout);
same("doors", restored.island.doors.doors, baked.built.doors.doors);
same("pane count", restored.island.panes.count, baked.built.panes.count);
same("box count", restored.island.solid.boxCount, baked.built.solid.boxCount);
const seed = 0x5eed1234;
same(
  "loot",
  rollLoot(seed, restored.island.layout, restored.collision, restored.island.solid, meta),
  rollLoot(seed, baked.built.layout, collision, baked.built.solid, meta),
);
same(
  "vehicles",
  spawnVehicles(meta, restored.island.solid, seed, restored.island.layout),
  spawnVehicles(meta, baked.built.solid, seed, baked.built.layout),
);
export const summary = {
  placements: baked.built.layout.length,
  doors: baked.built.doors.doors.length,
  panes: baked.built.panes.count,
  lootPlacements: baked.island.loot.spots.start.length - 1,
  lootSpots: baked.island.loot.spots.roof.length,
};
