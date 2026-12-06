import { describe, expect, it } from "vitest";
import * as built from "@/lib/fps/br/world-tables";
import * as client from "@/lib/fps/br/world-tables.client";

describe("the island's baked tables (frontend audit M9)", () => {
  it("are built in for the server, tests and tools", () => {
    expect(built.WORLD_TABLE_URLS).toBeNull();
    expect(Object.keys(built.worldTable("collision-fill")).length).toBeGreaterThan(100);
  });
  it("are files of their own in the browser build, used only once given", () => {
    expect(Object.keys(client.WORLD_TABLE_URLS!).sort()).toEqual([
      "collision-fill",
      "furniture-sites",
      "window-panes",
    ]);
    for (const href of Object.values(client.WORLD_TABLE_URLS!)) expect(href).toMatch(/\.json/);
    expect(() => client.worldTable("window-panes")).toThrow(/before it was downloaded/);
    client.setWorldTables({
      "collision-fill": built.worldTable("collision-fill"),
      "window-panes": built.worldTable("window-panes"),
      "furniture-sites": built.worldTable("furniture-sites"),
    });
    expect(client.worldTable("window-panes")).toBe(built.worldTable("window-panes"));
  });
});
