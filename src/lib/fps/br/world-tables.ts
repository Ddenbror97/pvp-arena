import collisionFill from "./collision-fill.json";
import windowPanes from "./window-panes.json";
import furnitureSites from "./furniture-sites.json";

/**
 * The island's three big baked tables (1.5 MB): the collision fill, the window panes and the
 * furniture sites. Here (the server, tests, tools) they are part of the program. The browser
 * build swaps this module for world-tables.client.ts (vite.config.ts "br-world-tables"), where
 * they are files of their own the island downloads with the world (frontend audit M9): not in
 * the game's script, parsed only when a match loads.
 */
const TABLES = {
  "collision-fill": collisionFill,
  "window-panes": windowPanes,
  "furniture-sites": furnitureSites,
};
export type WorldTables = typeof TABLES;
export type WorldTableName = keyof WorldTables;

/** Where the browser build downloads each table from (null here: they are built in). */
export const WORLD_TABLE_URLS: Record<WorldTableName, string> | null = null;

/** The downloaded tables (the browser build); nothing to do here. */
export function setWorldTables(_tables: WorldTables) {}

/** A table (the browser build: once setWorldTables has given it). */
export function worldTable<N extends WorldTableName>(name: N): WorldTables[N] {
  return TABLES[name];
}
