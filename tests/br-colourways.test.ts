import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COLOURWAY_OF, shapeOf } from "@/lib/fps/br/colourways";
import { COLOURWAYS } from "../art/blender/br/colourways.mjs";
import FILL from "@/lib/fps/br/collision-fill.json";
import panes from "@/lib/fps/br/window-panes.json";
import sites from "@/lib/fps/br/furniture-sites.json";
import { boxesFingerprint, collisionFill } from "@/lib/fps/br/collision-fill";
import { WORLD_ASSETS } from "@/lib/fps/br/world";
import type { CollisionData } from "@/lib/fps/br/static-world";

const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
const models = JSON.parse(readFileSync(`public${WORLD_ASSETS.models}`, "utf8")) as {
  models: Record<string, unknown>;
};

describe("hospital colourways share their base's shape tables (frontend audit M3)", () => {
  it("lists the same colourways for the art writers as for the game", () => {
    expect([...COLOURWAYS].sort()).toEqual(Object.keys(COLOURWAY_OF).sort());
  });
  it("keeps each colourway a model of its own with its base's collision boxes", () => {
    for (const [id, base] of Object.entries(COLOURWAY_OF)) {
      expect(models.models[id], id).toBeTruthy();
      expect(boxesFingerprint(collision.models[id]!), id).toBe(
        boxesFingerprint(collision.models[base]!),
      );
      expect(shapeOf(id)).toBe(base);
    }
    expect(shapeOf("hq-gable-flats")).toBe("hq-gable-flats");
  });
  it("holds the shape tables under the base only, and gives a colourway its base's fill", () => {
    const fill = FILL as Record<string, unknown>;
    const paneModels = (panes as unknown as { models: Record<string, unknown> }).models;
    const siteModels = (sites as unknown as { models: Record<string, unknown> }).models;
    const { shot, body } = collisionFill(collision);
    for (const [id, base] of Object.entries(COLOURWAY_OF)) {
      expect(fill[id]).toBeUndefined();
      expect(paneModels[id]).toBeUndefined();
      expect(siteModels[id]).toBeUndefined();
      expect(paneModels[base] ?? siteModels[base] ?? fill[base], base).toBeDefined();
      expect(shot[id] ?? body[id] ?? null).toBe(shot[base] ?? body[base] ?? null);
    }
  });
});
