import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland, type Island } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import type { CollisionData } from "@/lib/fps/br/static-world";
import { cellTrees, cellOf, TREE_STRIDE } from "@/lib/fps/br/vegetation";
import type { WorldMeta } from "@/lib/fps/br/world";

const buffer = (path: string) => {
  const f = readFileSync(path);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const meta = JSON.parse(readFileSync("public/fps/br/world.v7.json", "utf8")) as WorldMeta;
const collision = JSON.parse(
  readFileSync("public/fps/br/models/collision.json", "utf8"),
) as CollisionData;
const manifest = JSON.parse(readFileSync("public/fps/br/models/models.json", "utf8")) as {
  models: Record<string, { ring: string; lods: Array<{ tris: number }> }>;
};
let island: Island;
beforeAll(async () => {
  const [hf, cover] = await Promise.all([
    decodeHeightfield(buffer("public/fps/br/height.v8.hf")),
    decodeLandCover(buffer("public/fps/br/landcover.v6.lc")),
  ]);
  island = buildIsland(hf, cover, meta, collision);
}, 60_000);

/** The lots' boundary pieces (world polish, 2026-11-29: build_lot_walls.mjs, the kit's lot-*). */
const FENCES = new Set([
  "lot-planks",
  "lot-planks-broken",
  "lot-bars",
  "lot-rail",
  "lot-pickets-broken",
  "lot-wall-white",
  "lot-wall-sand",
  "lot-wall-terra",
  "lot-wall-concrete",
  "lot-wall-broken",
  "lot-wall-stone",
]);
const SEE_THROUGH = ["lot-bars", "lot-pickets-broken", "lot-rail"];
/** The top a jump reaches (movement.ts: apex 0.81 m, then AIR_STEP 0.35 m onto an edge). */
const JUMP_REACH = 1.16;

describe("town house lots (owner, 2026-11-05: neighbourhoods like H1Z1)", () => {
  it("bounds lots in every grid town, each town its own way, the old yard fences gone", () => {
    const used = (town: string) =>
      new Set(
        island.layout.filter((p) => p.poi === town && FENCES.has(p.model)).map((p) => p.model),
      );
    for (const town of ["northstar-town", "millhaven", "crossroads", "riverwood"]) {
      const n = island.layout.filter((p) => p.poi === town && FENCES.has(p.model)).length;
      expect(n, town).toBeGreaterThan(500);
      expect(used(town).size, town).toBeGreaterThanOrEqual(3);
    }
    // Crossroads in stucco and stone, Riverwood in rails, Millhaven in concrete and boards.
    expect(used("crossroads").has("lot-wall-sand")).toBe(true);
    expect(used("riverwood").has("lot-rail")).toBe(true);
    expect(used("millhaven").has("lot-wall-concrete")).toBe(true);
    expect(used("crossroads").has("lot-planks")).toBe(false);
    // (owner, 2026-11-29: "remove the white fence thats old … players can walk over it".)
    expect(island.layout.some((p) => p.model === "yard-fence" || p.model === "yard-picket")).toBe(
      false,
    );
  });

  it("makes every section collide, low enough to jump, the see-through ones for bodies only", () => {
    for (const id of FENCES) {
      const boxes = collision.models[id]!;
      expect(boxes.length, id).toBeGreaterThan(0);
      // Jumped onto and over as any low wall: nobody is shut in a yard.
      expect(Math.max(...boxes.map((b) => b[4]!)), id).toBeLessThan(JUMP_REACH - 0.08);
      const m = manifest.models[id]!;
      expect(m.ring, id).toBe("yard");
      expect(m.lods.at(-1)!.tris, id).toBeLessThanOrEqual(150);
    }
    // Bars, rails and broken pickets: shots and sight through them, as what is drawn (and La
    // Shopping's steel crowd barriers, 2026-11-29, the same open rails).
    expect([...(collision.seeThrough ?? [])].sort()).toEqual([...SEE_THROUGH, "ls-crowd-barrier"]);
  });

  it("never runs a fence through a building", () => {
    const solid = island.layout.filter(
      (p) => !FENCES.has(p.model) && (collision.models[p.model]?.length ?? 0) > 0,
    );
    const boxes = solid.map((p) => {
      const [w, d] = [0, 2].map((axis) => {
        const bs = collision.models[p.model]!;
        return Math.max(...bs.map((b) => Math.max(Math.abs(b[axis]!), Math.abs(b[axis + 3]!))));
      }) as [number, number];
      const [hx, hz] = p.turn % 2 ? [d, w] : [w, d];
      return { x: p.x, z: p.z, hx, hz, model: p.model };
    });
    const big = boxes.filter((b) => b.hx > 3 && b.hz > 3);
    const fences = island.layout.filter((p) => FENCES.has(p.model));
    const inside = fences.filter((f) =>
      big.some((b) => Math.abs(f.x - b.x) < b.hx - 0.5 && Math.abs(f.z - b.z) < b.hz - 0.5),
    );
    expect(inside.length / fences.length).toBeLessThan(0.002);
  });

  it("plants yard trees through the shared vegetation (drawn and collided like any tree)", () => {
    expect(island.layout.some((p) => p.model.startsWith("tree-"))).toBe(false);
    const p = meta.pois.find((q) => q.id === "northstar-town")!;
    let planted = 0;
    for (let ci = cellOf(p.x - 400); ci <= cellOf(p.x + 400); ci++)
      for (let cj = cellOf(p.z - 400); cj <= cellOf(p.z + 400); cj++) {
        const t = cellTrees(island.vegetation, ci, cj);
        for (let k = 0; k < t.length; k += TREE_STRIDE)
          if (Math.hypot(t[k]! - p.x, t[k + 2]! - p.z) < (p.padRadius ?? 0)) planted++;
      }
    // The town pad grows no trees of its own: these are the yards'.
    expect(planted).toBeGreaterThan(40);
  });
});
