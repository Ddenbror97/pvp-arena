import type { ModelDoor } from "./doors";
import { Heightfield } from "./heightfield";
import { buildIslandSteps, type Island, type IslandBake } from "./island";
import { LandCoverMap } from "./landcover";
import type { Placement } from "./layout";
import {
  packLootSpots,
  primeLootSpots,
  warmedLootCollision,
  warmLootSteps,
  type PackedLootSpots,
} from "./loot";
import type { CollisionData } from "./static-world";
import type { WorldMeta } from "./world";

/**
 * The island as the match server needs it, worked out once at deployment.
 *
 * A Cloudflare isolate may hold 128 MB. Building the island in a cold room (the layout, every
 * model's doorways, every building's loot spots, from the 5 MB collision file) took ten
 * seconds and passed that limit while it ran: the room was reset, its players hung in the
 * warm-up, and the retry met the same wall ("waiting for game server", 2026-11-28). The
 * deployment build now does that work (scripts/br/bake-server-world.mjs) and publishes the
 * results as flat binary sections beside the collision tables; a cold room downloads them and
 * assembles the island without computing it or reading the collision file.
 *
 * Nothing here decides what the island is: the bake stores what `buildIslandSteps` and the
 * loot warm-up arrive at, and `restoreServerIslandSteps` runs the same assembly on the stored
 * values (tests/br-server-island.test.ts compares the two islands).
 *
 * Gameplay module: no rendering state (fairness boundary).
 */
export type ServerIsland = {
  /** The compact heightfield as decoded: no inflate in the room. */
  hf: { width: number; height: number; spacing: number; offset: number; packed: Uint16Array };
  cover: { width: number; height: number; data: Uint8Array };
  modelDoors: Record<string, ModelDoor[]>;
  loot: {
    voxel: number;
    /** The loot buildings' boxes whose rooms a roll still checks, flat (6 per box). */
    models: Record<string, Float64Array>;
    spots: PackedLootSpots;
  };
  /**
   * Read once while the island is assembled, then dropped. Encoded last, in chunks of their
   * own (SERVER_ISLAND_ORDER): a view keeps its whole chunk alive, and these megabytes would
   * otherwise stay in the room for good beside the sections it does keep.
   */
  assembly: {
    placed: PackedPlacements;
    /** Three per circle: x, z, radius. */
    clearings: Float64Array;
  };
};

/** A layout as columns: one row per placement, strings by index. */
export type PackedPlacements = {
  models: string[];
  pois: string[];
  model: Uint16Array;
  poi: Uint16Array;
  turn: Uint8Array;
  /** Three per placement: x, y, z. */
  xyz: Float64Array;
};

const PLACEMENT_KEYS = new Set(["model", "x", "y", "z", "turn", "poi"]);

export function packPlacements(list: readonly Placement[]): PackedPlacements {
  const models: string[] = [],
    pois: string[] = [];
  const modelIndex = new Map<string, number>(),
    poiIndex = new Map<string, number>();
  const index = (value: string, seen: Map<string, number>, names: string[]) => {
    let at = seen.get(value);
    if (at === undefined) {
      seen.set(value, (at = names.length));
      names.push(value);
    }
    return at;
  };
  const model = new Uint16Array(list.length),
    poi = new Uint16Array(list.length),
    turn = new Uint8Array(list.length),
    xyz = new Float64Array(list.length * 3);
  for (const [i, p] of list.entries()) {
    // A field this does not carry would silently be missing on the server: fail the bake.
    for (const key of Object.keys(p))
      if (!PLACEMENT_KEYS.has(key)) throw new Error(`Placement field "${key}" is not baked`);
    model[i] = index(p.model, modelIndex, models);
    poi[i] = index(p.poi, poiIndex, pois);
    turn[i] = p.turn;
    xyz[i * 3] = p.x;
    xyz[i * 3 + 1] = p.y;
    xyz[i * 3 + 2] = p.z;
  }
  if (models.length > 0xffff || pois.length > 0xffff) throw new Error("Too many placement names");
  return { models, pois, model, poi, turn, xyz };
}

export function unpackPlacements(packed: PackedPlacements): Placement[] {
  const out: Placement[] = new Array(packed.model.length);
  for (let i = 0; i < out.length; i++)
    out[i] = {
      model: packed.models[packed.model[i]!]!,
      x: packed.xyz[i * 3]!,
      y: packed.xyz[i * 3 + 1]!,
      z: packed.xyz[i * 3 + 2]!,
      turn: packed.turn[i]! as Placement["turn"],
      poi: packed.pois[packed.poi[i]!]!,
    };
  return out;
}

/**
 * A model's boxes read from a flat array as the rows the collision data has (`rows[i]` is a
 * new six-number array). The loot roll reads a handful of rows per building; keeping them as
 * arrays of arrays cost the room several megabytes for the whole match.
 */
export function packedRows(coordinates: Float64Array): number[][] {
  const length = coordinates.length / 6;
  return new Proxy([] as number[][], {
    get(target, key, receiver) {
      if (key === "length") return length;
      if (typeof key === "string" && /^(0|[1-9]\d*)$/.test(key)) {
        const index = Number(key);
        if (index >= length) return undefined;
        return Array.from(coordinates.subarray(index * 6, index * 6 + 6));
      }
      return Reflect.get(target, key, receiver);
    },
    has(target, key) {
      if (typeof key === "string" && /^(0|[1-9]\d*)$/.test(key)) return Number(key) < length;
      return Reflect.has(target, key);
    },
  });
}

/** Deployment only: build the island from the world's files and keep what a room needs. */
export function bakeServerIsland(
  hf: Heightfield,
  cover: LandCoverMap,
  meta: WorldMeta,
  collision: CollisionData,
): { tables: Record<string, unknown>; island: ServerIsland; built: Island } {
  const heights = hf.packedHeights();
  if (!heights) throw new Error("The server island is baked from the compact heightfield");
  let bake: IslandBake | undefined;
  const steps = buildIslandSteps(hf, cover, meta, collision, undefined, (b) => (bake = b));
  let built: Island;
  for (;;) {
    const step = steps.next();
    if (step.done) {
      built = step.value;
      break;
    }
  }
  if (!bake) throw new Error("The island build captured nothing");
  for (const _ of warmLootSteps(built.layout, collision, built.solid, meta)) void _;
  const lootModels: Record<string, Float64Array> = {};
  for (const [name, rows] of Object.entries(warmedLootCollision(built.layout, collision).models)) {
    const flat = new Float64Array(rows.length * 6);
    for (const [i, row] of rows.entries()) flat.set(row, i * 6);
    lootModels[name] = flat;
  }
  return {
    tables: bake.tables,
    built,
    island: {
      hf: {
        width: hf.width,
        height: hf.height,
        spacing: hf.spacing,
        offset: heights.offset,
        packed: heights.packed,
      },
      cover: { width: cover.width, height: cover.height, data: cover.data },
      modelDoors: bake.modelDoors,
      loot: { voxel: collision.voxel, models: lootModels, spots: packLootSpots(built.layout) },
      assembly: {
        placed: packPlacements(bake.placed),
        clearings: Float64Array.from(bake.clearings.flat()),
      },
    },
  };
}

/** What a room holds of the island: the island itself and the loot roll's model boxes. */
export type RestoredIsland = { island: Island; collision: CollisionData };

/**
 * A room's island from the bake, as steps (a room awaits between them). The layout is whole
 * here, as a build leaves it; the room drops what a match never reads afterwards.
 */
export function* restoreServerIslandSteps(
  meta: WorldMeta,
  tables: Record<string, unknown>,
  baked: ServerIsland,
): Generator<void, RestoredIsland, void> {
  const hf = new Heightfield(
    baked.hf.width,
    baked.hf.height,
    baked.hf.spacing,
    new Float32Array(0),
    baked.hf.packed,
    baked.hf.offset,
  );
  const cover = new LandCoverMap(baked.cover.width, baked.cover.height, baked.cover.data);
  yield;
  // The loot roll's room test reads the flat boxes; `models` answers any other reader.
  const collision: CollisionData = {
    voxel: baked.loot.voxel,
    models: {},
    packed: baked.loot.models,
  };
  for (const [name, flat] of Object.entries(baked.loot.models))
    collision.models[name] = packedRows(flat);
  const circles = baked.assembly.clearings;
  const clearings: Array<[number, number, number]> = [];
  for (let i = 0; i < circles.length; i += 3)
    clearings.push([circles[i]!, circles[i + 1]!, circles[i + 2]!]);
  const placed = unpackPlacements(baked.assembly.placed);
  yield;
  const island = yield* buildIslandSteps(hf, cover, meta, collision, {
    tables,
    placed,
    clearings,
    modelDoors: baked.modelDoors,
  });
  primeLootSpots(island.layout, baked.loot.spots);
  return { island, collision };
}

export function restoreServerIsland(
  meta: WorldMeta,
  tables: Record<string, unknown>,
  baked: ServerIsland,
): RestoredIsland {
  const steps = restoreServerIslandSteps(meta, tables, baked);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}
