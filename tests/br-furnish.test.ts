import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { modelDoors } from "@/lib/fps/br/doors";
import { furnish, PIECES, SLOTS, type Site } from "@/lib/fps/br/furnish";
import sites from "@/lib/fps/br/furniture-sites.json";
import type { Placement } from "@/lib/fps/br/layout";
import { roomGraph, turnPoint } from "@/lib/fps/br/loot-spots";
import { modelLootSpots } from "@/lib/fps/br/loot";
import { turnBox, type CollisionData } from "@/lib/fps/br/static-world";
import { WORLD_ASSETS } from "@/lib/fps/br/world";

/**
 * Furniture in the houses' rooms (furnish.ts, world polish 2026-11-29): every slot stands on its
 * building's floor against a wall, inside none of the building's boxes, clear of its doorways
 * and loot, and with the slots of an arrangement all filled every floor the walk reached before
 * is still reached (but the floor under and right round them): no door, stair or room shut.
 */
const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
const models = JSON.parse(readFileSync(`public${WORLD_ASSETS.models}`, "utf8")) as {
  models: Record<string, { size: number[]; ring?: string }>;
};
const SITES = sites as unknown as {
  kinds: Record<string, string>;
  models: Record<string, Site[][]>;
};
const KINDS = Object.keys(SLOTS) as Array<keyof typeof SLOTS>;
const furnished = Object.keys(SITES.models).filter((m) => SITES.models[m]!.length);

/** A slot's whole room as a box (model space): from the wall's face out by its depth. */
function slotBox([x, y, z, turn, kind]: Site) {
  const { w, d, tall } = SLOTS[KINDS[kind]!];
  const [fx, fz] = turnPoint(0, 1, turn);
  const [x0, , z0, x1, , z1] = turnBox([-w / 2, 0, -d / 2, w / 2, 1, d / 2], turn as 0);
  const cx = x + (fx * d) / 2,
    cz = z + (fz * d) / 2;
  return [cx + x0, y, cz + z0, cx + x1, y + (tall ? 1.9 : 0.9), cz + z1];
}
const overlaps = (a: number[], b: number[], m = 0) =>
  a[0]! < b[3]! - m &&
  a[3]! > b[0]! + m &&
  a[1]! < b[4]! - m &&
  a[4]! > b[1]! + m &&
  a[2]! < b[5]! - m &&
  a[5]! > b[2]! + m;

describe("furnished rooms", () => {
  it("furnishes the towns' houses, shops, offices and works", () => {
    expect(furnished.length).toBeGreaterThan(70);
    for (const k of ["home", "shop", "office", "works"])
      expect(furnished.filter((m) => SITES.kinds[m] === k).length, k).toBeGreaterThanOrEqual(3);
    for (const id of Object.keys(PIECES)) {
      expect(collision.models[id]?.length, id).toBe(1);
      expect(models.models[id]?.ring, id).toBe("furniture");
    }
  });

  it("stands every slot on a floor against a wall, inside no box of its building", () => {
    for (const model of furnished) {
      const boxes = collision.models[model]!;
      for (const variant of SITES.models[model]!)
        for (const s of variant) {
          const b = slotBox(s);
          const [, y] = s;
          const mx = (b[0]! + b[3]!) / 2,
            mz = (b[2]! + b[5]!) / 2;
          // A floor under its middle, level with the slot (or the pad itself: a ground floor
          // without a floor of its own). (A middle on the seam of two slabs laid edge to edge,
          // the tannery loft's top floor, 2026-11-29: on both, to the millimetre.)
          const under = boxes.filter(
            (q) =>
              mx > q[0]! - 1e-3 &&
              mx < q[3]! + 1e-3 &&
              mz > q[2]! - 1e-3 &&
              mz < q[5]! + 1e-3 &&
              q[1]! < y + 0.1,
          );
          const top = Math.max(0, ...under.map((q) => q[4]!));
          expect(Math.abs(top - y), `${model} slot at ${s} on a floor`).toBeLessThan(0.06);
          // Clear of the walls (a few cm of the back's face allowed).
          const inside = boxes.find((q) =>
            overlaps([b[0]!, y + 0.12, b[2]!, b[3]!, b[4]!, b[5]!], q, 0.05),
          );
          expect(inside, `${model} slot at ${s} inside a box`).toBeUndefined();
          // A wall right behind its back.
          const [fx, fz] = turnPoint(0, 1, s[3]);
          const bx = s[0] - fx * 0.05,
            bz = s[2] - fz * 0.05;
          for (const h of [0.3, 0.8])
            expect(
              boxes.some(
                (q) =>
                  bx > q[0]! &&
                  bx < q[3]! &&
                  bz > q[2]! &&
                  bz < q[5]! &&
                  y + h > q[1]! &&
                  y + h < q[4]!,
              ),
              `${model} slot at ${s} against a wall (${h} m up)`,
            ).toBe(true);
        }
    }
  });

  it("keeps the slots clear of the doorways and the loot", () => {
    for (const model of furnished) {
      const doors = modelDoors(collision, model);
      const loot = modelLootSpots(collision, model);
      for (const variant of SITES.models[model]!)
        for (const s of variant) {
          const b = slotBox(s);
          const dist = (x: number, z: number) =>
            Math.hypot(Math.max(b[0]! - x, 0, x - b[3]!), Math.max(b[2]! - z, 0, z - b[5]!));
          for (const d of doors)
            if (Math.abs(d.y0 - s[1]) < 1.5)
              expect(dist(d.x, d.z), `${model} slot at ${s} by a door`).toBeGreaterThan(0.9);
          for (const p of loot)
            if (Math.abs(p.y - s[1]) < 1.5)
              expect(dist(p.x, p.z), `${model} slot at ${s} on loot`).toBeGreaterThan(0.4);
        }
    }
  });

  it("shuts no room: the floors reached before are reached with every slot filled", () => {
    for (const model of furnished) {
      const boxes = collision.models[model]!;
      const entrances = collision.entrances?.[model] ?? [];
      const g0 = roomGraph(boxes, entrances);
      const reached = (g: ReturnType<typeof roomGraph>) => {
        const out: Array<[number, number, number]> = [];
        for (const id of g.reach(new Set())) {
          const c = Math.floor(id / 64);
          const i = c % g.nx,
            k = (c - i) / g.nx;
          out.push([g.x0 + (i + 0.5) * g.cell, g.levels[c]![id % 64]!, g.z0 + (k + 0.5) * g.cell]);
        }
        return out;
      };
      const before = reached(g0);
      for (const variant of SITES.models[model]!) {
        const slots = variant.map(slotBox);
        const g1 = roomGraph([...boxes, ...slots], entrances);
        const after = new Set(
          reached(g1).map(
            ([x, y, z]) => `${Math.round(x * 2)},${Math.round(z * 2)},${Math.round(y * 10)}`,
          ),
        );
        const near = (x: number, y: number, z: number) =>
          slots.some(
            (b) =>
              y > b[1]! - 0.3 &&
              y < b[4]! + 0.3 &&
              x > b[0]! - 0.9 &&
              x < b[3]! + 0.9 &&
              z > b[2]! - 0.9 &&
              z < b[5]! + 0.9,
          );
        const lost = before.filter(
          ([x, y, z]) =>
            !near(x, y, z) &&
            ![-1, 0, 1].some((dy) =>
              after.has(`${Math.round(x * 2)},${Math.round(z * 2)},${Math.round(y * 10) + dy}`),
            ),
        );
        expect(lost.length, `${model}: ${lost.length} floors shut, e.g. ${lost[0]}`).toBe(0);
      }
    }
  });

  it("puts each piece inside its slot, the same way every time", () => {
    const layout: Placement[] = [];
    for (const [n, model] of furnished.entries())
      for (const turn of [0, 1, 2, 3] as const)
        layout.push({
          model,
          x: 1000 + n * 40,
          y: 10,
          z: 2000 + turn * 40 + n * 0.25,
          turn,
          poi: "town",
        });
    const a = furnish(layout);
    expect(furnish(layout)).toEqual(a);
    const each = layout.map((p) => furnish([p]));
    expect(each.flat()).toEqual(a);
    expect(a.length).toBeGreaterThan(layout.length);
    // A share of storeys are left empty: not every room has furniture.
    const slotsPlaced = layout.reduce((t, p) => t + SITES.models[p.model]![0]!.length, 0);
    expect(a.filter((p) => p.model !== "furn-chair").length).toBeLessThan(slotsPlaced);
    // Every piece's footprint lies within one of its building's slots (turned with it).
    for (const [n, p] of layout.entries())
      for (const q of each[n]!) {
        const [w, d] = PIECES[q.model]!;
        const [x0, , z0, x1, , z1] = turnBox([-w / 2, 0, -d / 2, w / 2, 1, d / 2], q.turn);
        const world = [q.x + x0, q.z + z0, q.x + x1, q.z + z1];
        const inSlot = SITES.models[p.model]!.some((variant) =>
          variant.some((s) => {
            const b = slotBox(s);
            const [ax, , az, bx, , bz] = turnBox(
              b as [number, number, number, number, number, number],
              p.turn,
            );
            return (
              Math.abs(p.y + s[1] - q.y) < 0.01 &&
              world[0]! >= p.x + ax - 0.06 &&
              world[1]! >= p.z + az - 0.06 &&
              world[2]! <= p.x + bx + 0.06 &&
              world[3]! <= p.z + bz + 0.06
            );
          }),
        );
        expect(inSlot, `${q.model} at ${q.x},${q.z} in ${p.model} (turn ${p.turn})`).toBe(true);
      }
  });
});
