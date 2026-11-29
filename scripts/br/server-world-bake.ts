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
import type { CollisionData } from "../../src/lib/fps/br/static-world";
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

// What a room will assemble from these bytes must be the island just built.
const manifest = { ...result.islandManifest, chunks: result.chunks.map((_, i) => String(i)) };
const decoded = decodeServerIsland(
  manifest,
  result.chunks.map(
    (c) => c.buffer.slice(c.byteOffset, c.byteOffset + c.byteLength) as ArrayBuffer,
  ),
  WORLD_ASSETS.revision,
);
const restored = restoreServerIsland(
  json<WorldMeta>(WORLD_ASSETS.meta),
  decoded.tables,
  decoded.island as unknown as ServerIsland,
);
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
