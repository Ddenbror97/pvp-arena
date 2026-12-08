import { groundRocks, visibleFloor } from "./rock-ground";
import { furnish } from "./furnish";
import { clearLotDoorways } from "./lot-clear";
import { zipClearings, zipStationBoxes } from "./zipline";
import { islandMine, mineClearings, MINE_PORTALS } from "./mine-layout";
import { mineBoxes, mineSetLegs } from "./mine-structures";
import { attachMinePosts } from "./mine";
import { minePropBoxes } from "./mine-props";
import { bridgeBoxes, bridgeDecks } from "./bridges";
import { islandDoors, modelDoors, primeModelDoors, type DoorSet, type ModelDoor } from "./doors";
import type { Heightfield } from "./heightfield";
import type { LandCoverMap } from "./landcover";
import { islandLayoutSteps, pavedLots, type Placement } from "./layout";
import { collisionFill } from "./collision-fill";
import { pavedSurface } from "./paved";
import { registerLadders } from "./ladders";
import { registerWaterMask } from "./water-cuts";
import { registerLifts } from "./lifts";
import { islandFences, SOLID_FENCES, type FenceSet } from "./fences";
import { islandPanes, type PaneSet } from "./panes";
import { ropeClearings } from "./rope";
import { StaticWorld, turnBox, type CollisionData } from "./static-world";
import { vegetationWorld, type Species, type VegetationWorld } from "./vegetation";
import { islandWalls, wallBoxes } from "./walls";
import { LAND_COVER, type WorldMeta } from "./world";

/**
 * The whole solid world of Project Island, built the same way by the server room, client
 * prediction, the renderer and the tests: the layout first (it reads only the ground and land
 * cover), then trees with every building's footprint kept clear, then the collision world
 * (models, bridges, the dam and the prison walls).
 *
 * Gameplay module: no rendering state (fairness boundary).
 */
export type Island = {
  layout: Placement[];
  vegetation: VegetationWorld;
  solid: StaticWorld;
  /** Openable doors in the buildings' doorways (doors.ts); open/closed is per match. */
  doors: DoorSet;
  /** Breakable window panes (panes.ts); whole or broken is per match. */
  panes: PaneSet;
  /** The countryside's breakable rail fences (fences.ts); whole or broken is per match. */
  fences: FenceSet;
};

export function buildIsland(
  hf: Heightfield,
  cover: LandCoverMap,
  meta: WorldMeta,
  collision: CollisionData,
): Island {
  const steps = buildIslandSteps(hf, cover, meta, collision);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/**
 * What a build works out before anything is assembled: found once at deployment for the server
 * (server-island.ts), so a cold room assembles the island without computing it. The same
 * values a build from the world's files arrives at.
 */
export type IslandBake = {
  /** The collision world's tables (StaticWorld.bakedTables). */
  tables: Record<string, unknown>;
  /** Everything the layout placed, in its order (the trees it planted included). */
  placed: Placement[];
  /** The tree-free circles (x, z, radius): buildings, zip-line stations, rope lines. */
  clearings: Array<[number, number, number]>;
  /** Every placed model's doorways (doors.ts), also for the models without one. */
  modelDoors: Record<string, ModelDoor[]>;
};

/**
 * The island as steps: the same work as buildIsland (which runs these to the end), pausing
 * between the layout's phases, the collision world and each model's door analysis. A server
 * room awaits between steps so a cold start does not stall the other rooms in its isolate.
 *
 * With `baked`, nothing is worked out: the layout, the clearings, the doorways and the
 * collision tables are taken as given, and `collision` only names the doorways' cache (its
 * models are not read). `capture` receives what a build without `baked` worked out.
 */
export function* buildIslandSteps(
  hf: Heightfield,
  cover: LandCoverMap,
  meta: WorldMeta,
  collision: CollisionData,
  baked?: IslandBake,
  capture?: (bake: IslandBake) => void,
): Generator<void, Island, void> {
  // The lots' fences and garden walls off the buildings' doorways (lot-clear.ts), and the
  // houses' rooms furnished (furnish.ts: slots found offline, clear of doors, stairs and loot):
  // a few pieces a storey, colliding like any prop. (A baked island has them in `placed`.)
  let placed: Placement[];
  if (baked) placed = baked.placed;
  else {
    const laid = clearLotDoorways(
      groundRocks(
        yield* islandLayoutSteps(
          meta,
          (x, z) => hf.heightAt(x, z),
          (x, z) => cover.classIdAt(x, z),
        ),
        collision,
        visibleFloor(meta, (x, z) => hf.heightAt(x, z)),
      ),
      collision,
    );
    placed = [...laid, ...furnish(laid)].filter((p) => !inPortal(p));
  }
  // Trees the layout planted (town yards) belong to the vegetation, not the props.
  const layout = placed.filter((p) => !PLANTED[p.model]);
  // The lakes' drawn outlines, for where a swimmer is in the water (water-cuts.ts).
  registerWaterMask(meta, cover, LAND_COVER.indexOf("water" as (typeof LAND_COVER)[number]));
  // The ladders drawn on placed models (the strait's watchtowers) climb like the Iron Peaks one.
  registerLadders(hf, layout);
  // The lifts (Skyline Residences): each column of storeys with a shaft (lifts.ts).
  registerLifts(hf, layout);
  const planted = placed
    .filter((p) => PLANTED[p.model])
    .map((p) => ({ x: p.x, z: p.z, species: PLANTED[p.model]! }));
  const clearings = baked?.clearings ?? [
    ...buildingClearings(layout, collision),
    ...zipClearings(),
    ...ropeClearings(),
    ...mineClearings(),
  ];
  const vegetation = vegetationWorld(hf, cover, meta, clearings, planted);
  yield;
  // What is drawn solid but had no box (collision-fill.ts): shots and sight stop at it, and
  // bodies at the trunks and logs.
  const fill = baked ? null : collisionFill(collision);
  const solid = baked
    ? StaticWorld.fromBaked(hf, vegetation, baked.tables)
    : new StaticWorld(
        hf,
        // (Not the lots' walls of boards: their collision is the fence set's, there till they
        // break: fences.ts withFenceWalls.)
        layout.filter((p) => !SOLID_FENCES.has(p.model)),
        collision,
        vegetation,
        [
          ...bridgeBoxes(meta, hf),
          ...wallBoxes(islandWalls(meta)),
          ...zipStationBoxes((x, z) => hf.heightAt(x, z)),
          // Iron Peak Mines' stairs, galleries, railings and portal bollards.
          ...mineBoxes((x, z) => hf.heightAt(x, z)),
          ...minePropBoxes((x, z) => hf.heightAt(x, z)),
        ],
        fill!.shot,
        fill!.body,
      );
  solid.decks = bridgeDecks(meta, hf);
  // Iron Peak Mines (mine.ts): the voids under the mountain, from the shared layout.
  solid.mine = islandMine();
  attachMinePosts(
    solid.mine,
    mineSetLegs((x, z) => hf.heightAt(x, z)),
  );
  // Players, vehicles and drops stand on the asphalt, not under it: the roads' carriageway,
  // the runways and the roadside lots, at the heights the renderer lays them (paved.ts).
  solid.roadTop = pavedSurface(meta, hf, pavedLots(layout, meta));
  yield;
  // Each model's doorways are found once (doors.ts caches them): one model per step.
  const models = new Set<string>();
  if (baked) primeModelDoors(collision, baked.modelDoors);
  for (const p of layout) {
    if (models.has(p.model)) continue;
    models.add(p.model);
    if (baked) {
      if (!baked.modelDoors[p.model]) throw new Error(`No baked doorways for ${p.model}`);
      continue;
    }
    modelDoors(collision, p.model);
    yield;
  }
  const doors = islandDoors(layout, collision);
  // The breakable panorama glass (panes.ts: Skyline Residences).
  const panes = islandPanes(layout);
  // The countryside's rail fences and the towns' walls of boards (fences.ts).
  const fences = islandFences(layout, collision);
  // The shared world carries the (static) door, pane and fence lists, so per-match views find
  // them.
  Object.assign(solid, { doors, panes, fences });
  capture?.({
    tables: solid.bakedTables(),
    placed,
    clearings,
    modelDoors: Object.fromEntries([...models].map((m) => [m, modelDoors(collision, m)])),
  });
  return { layout, vegetation, solid, doors, panes, fences };
}

/** Layout placements that are trees (planted by layout.ts), by species. */
const PLANTED: Record<string, Species | undefined> = {
  "tree-pine": "pine",
  "tree-oak": "broadleaf",
  "tree-birch": "birch",
  "tree-jungle": "jungle",
  "tree-palm": "palm",
};

/** A tree-free circle (x, z, radius) around each placed model's collision footprint. */
export function buildingClearings(
  layout: Placement[],
  collision: CollisionData,
): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  for (const p of layout) {
    const boxes = collision.models[p.model];
    if (!boxes?.length) continue;
    let x0 = Infinity,
      z0 = Infinity,
      x1 = -Infinity,
      z1 = -Infinity;
    for (const b of boxes) {
      const [bx0, , bz0, bx1, , bz1] = turnBox(b, p.turn);
      x0 = Math.min(x0, bx0);
      z0 = Math.min(z0, bz0);
      x1 = Math.max(x1, bx1);
      z1 = Math.max(z1, bz1);
    }
    // Small props (barriers, crates) can stand among trees; anything bigger gets a clearing.
    const r = Math.hypot(x1 - x0, z1 - z0) / 2;
    if (r < 2) continue;
    out.push([p.x + (x0 + x1) / 2, p.z + (z0 + z1) / 2, r + 2]);
  }
  return out;
}

/**
 * A loose rock or bush the layout put in a mine portal's cutting (it would stand on the
 * terrain the renderer cuts away there): left out.
 */
function inPortal(p: Placement) {
  if (!/^(rock|bush|boulder|big-boulder|river-rock|stump|log)/.test(p.model)) return false;
  return MINE_PORTALS.some((q) =>
    q.id === "C"
      ? Math.hypot(p.x - q.x, p.z - q.z) < 7
      : Math.hypot(p.x - (q.x + q.dir[0] * 10), p.z - (q.z + q.dir[1] * 10)) < 16,
  );
}
