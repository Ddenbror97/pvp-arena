import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CollisionData } from "@/lib/fps/br/static-world";
import { WORLD_ASSETS } from "@/lib/fps/br/world";

const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
const inside = (boxes: number[][], x: number, y: number, z: number) =>
  boxes.some((b) => x > b[0]! && x < b[3]! && y > b[1]! && y < b[4]! && z > b[2]! && z < b[5]!);

// Owner, 2026-11-29: "there is some invisible wall around all these military boxes fix" (bullet
// holes in the air between the crates at Island Airfield). The "pallets" model (an open crate with
// its lid up, a stack and a lid on the ground) collided as one 2.4 × 1 × 3.7 m box.
describe("props that are groups of things collide as what is drawn", () => {
  it("lets shots and players through the gaps between the airfield's crates", () => {
    const boxes = collision.models["pallets"] as unknown as number[][];
    expect(boxes.length).toBeGreaterThan(1);
    // Beside the stack, where nothing is drawn (model space, metres).
    expect(inside(boxes, 0.9, 0.5, -1.2)).toBe(false);
    expect(inside(boxes, -0.9, 0.7, -1.2)).toBe(false);
    // The open crate itself is still solid.
    expect(inside(boxes, -0.7, 0.3, 0.4)).toBe(true);
  });

  it("leaves the obstacles that are meant to stop a body across their gaps as one box", () => {
    for (const id of ["police-barrier", "crowd-barrier", "hesco", "cheval-de-frise"])
      expect((collision.models[id] as unknown as number[][]).length, id).toBe(1);
  });
});
