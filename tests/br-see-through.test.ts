import { describe, expect, it } from "vitest";
import { StaticWorld, type CollisionData } from "@/lib/fps/br/static-world";

/**
 * See-through fences (world polish, 2026-11-29; owner: the old yard fences "players can walk over
 * it like its nothing"): bars, rails, chain link and broken pickets stop bodies as any wall, but
 * not shots or sight, as what is drawn there does not. A crouching player behind bars is seen
 * through them, by the other player and by the room's line of sight alike.
 */
const hf = { raycast: () => null, heightAt: () => 0 } as unknown as ConstructorParameters<
  typeof StaticWorld
>[0];
const fence = [-1.2, 0, -0.05, 1.2, 1.05, 0.05];
const world = (seeThrough: string[]) =>
  new StaticWorld(
    hf,
    [
      { model: "bars", x: 10, y: 0, z: 0, turn: 1, poi: "" },
      { model: "wall", x: 0, y: 0, z: 10, turn: 0, poi: "" },
    ],
    { models: { bars: [fence], wall: [fence] }, seeThrough } as unknown as CollisionData,
    null,
  );

describe("see-through collision", () => {
  it("stops a body, not a ray", () => {
    const w = world(["bars"]);
    // A body walking into it is held; one jumping lands on top of it.
    expect(w.blocked(10, 0, 0, 1.8, 0.3)).toBe(true);
    expect(w.supportAt(10, 0, 0.3, 1.4)).toBeCloseTo(1.05, 5);
    // A shot or a look along the ground passes, with or without the shot-only boxes.
    expect(w.raycast(0, 0.6, 0, 1, 0, 0, 20)).toBeNull();
    expect(w.raycast(0, 0.6, 0, 1, 0, 0, 20, true)).toBeNull();
  });

  it("leaves every other model as it was", () => {
    const w = world(["bars"]);
    expect(w.raycast(0, 0.6, 0, 0, 0, 1, 20)?.distance).toBeCloseTo(9.95, 5);
    const solid = world([]);
    expect(solid.raycast(0, 0.6, 0, 1, 0, 0, 20)?.distance).toBeCloseTo(9.95, 5);
    expect(solid.blocked(10, 0, 0, 1.8, 0.3)).toBe(true);
  });

  it("carries into the match's views of the world", () => {
    const w = world(["bars"]);
    // (withDoors, withVehicles, the panes: each is Object.create of the world it wraps.)
    const view = Object.create(w) as StaticWorld;
    expect(view.raycast(0, 0.6, 0, 1, 0, 0, 20)).toBeNull();
    expect(view.blocked(10, 0, 0, 1.8, 0.3)).toBe(true);
  });
});
