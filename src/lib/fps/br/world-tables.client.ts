import type collisionFill from "./collision-fill.json";
import type windowPanes from "./window-panes.json";
import type furnitureSites from "./furniture-sites.json";
import collisionFillUrl from "./collision-fill.json?url";
import windowPanesUrl from "./window-panes.json?url";
import furnitureSitesUrl from "./furniture-sites.json?url";

/**
 * world-tables.ts in the browser build (vite.config.ts "br-world-tables"): the tables are
 * files of their own (content-named, /assets/), downloaded with the world by island-scene.ts
 * and given here before the island is built (frontend audit M9, 2026-12-06).
 */
export type WorldTables = {
  "collision-fill": typeof collisionFill;
  "window-panes": typeof windowPanes;
  "furniture-sites": typeof furnitureSites;
};
export type WorldTableName = keyof WorldTables;

export const WORLD_TABLE_URLS: Record<WorldTableName, string> | null = {
  "collision-fill": collisionFillUrl,
  "window-panes": windowPanesUrl,
  "furniture-sites": furnitureSitesUrl,
};

let tables: WorldTables | null = null;

export function setWorldTables(given: WorldTables) {
  tables = given;
}

export function worldTable<N extends WorldTableName>(name: N): WorldTables[N] {
  if (!tables) throw new Error(`World table ${name} used before it was downloaded`);
  return tables[name];
}
