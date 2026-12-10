import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { NAV, navPlan, walkLine } from "@/lib/fps/br/bot-path";
import { botThink } from "@/lib/fps/br/bots";
import { decodeHeightfield, type Heightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { turnPoint } from "@/lib/fps/br/loot-spots";
import { createBrMatch } from "@/lib/fps/br/match";
import { stepBody, type BrBody } from "@/lib/fps/br/movement";
import { StaticWorld, type CollisionData } from "@/lib/fps/br/static-world";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";

/**
 * Bots' ways on foot (bot-path.ts; owner 2026-12-10: bots "dont loot items … standing still in
 * buildings"): the authored entrance and stair routes (art/br/building-access-routes.json, the
 * ones the movement is checked on) planned from their first point to their last, every storey.
 */
const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
const routes = JSON.parse(readFileSync("art/br/building-access-routes.json", "utf8")) as Array<
  [string, number[][]]
>;

function placed(model: string) {
  const placement = { model, turn: 0 as const, x: 100, y: 12, z: -100, poi: "test" };
  return new StaticWorld(
    { heightAt: () => 12 } as unknown as Heightfield,
    [placement],
    collision,
    null,
  );
}

describe("bot ways on foot", () => {
  it("plans the authored building routes, up every flight of stairs", () => {
    const failed: string[] = [];
    let upstairs = 0;
    for (const [model, local] of routes) {
      const world = placed(model);
      const pts = local.map(([x, z]) => {
        const p = turnPoint(x!, z!, 0);
        return [p[0] + 100, p[1] - 100] as const;
      });
      // Where the route ends, walked by the real movement (its floor: the goal's).
      const body: BrBody = {
        x: pts[0]![0],
        z: pts[0]![1],
        y: 12,
        velocityY: 0,
        grounded: true,
        crouched: false,
      };
      for (const [x, z] of pts.slice(1))
        for (let t = 0; t < 160 && Math.hypot(body.x - x, body.z - z) > 0.18; t++)
          stepBody(
            world,
            body,
            { forward: 1, strafe: 0, yaw: Math.atan2(body.x - x, body.z - z) },
            34,
          );
      const [ex, ez] = pts.at(-1)!;
      const plan = navPlan(world, { x: pts[0]![0], y: 12, z: pts[0]![1] }, ex, body.y, ez, 0.6);
      if (!plan.reached) failed.push(model);
      else if (body.y > 14) upstairs++;
      // Every waypoint stands on a floor a body has room on.
      for (let i = 0; i < plan.pts.length; i += 3)
        expect(
          world.blocked(
            plan.pts[i]!,
            plan.pts[i + 1]! + 0.05,
            plan.pts[i + 2]!,
            NAV.hullH,
            NAV.hullR,
          ),
          `${model} waypoint ${i / 3}`,
        ).toBe(false);
    }
    // (Not reached on 2026-12-10: the chimney's long stair tower and one of the school's three
    // routes, past the search's cells, and the barn's loft, up a ladder.)
    expect(failed.length).toBeLessThanOrEqual(4);
    expect(failed).not.toContain("modern-house");
    expect(failed).not.toContain("bay-apartments");
    expect(upstairs).toBeGreaterThan(40);
  }, 120_000);

  it("walks straight where nothing is in the way, and not through a wall", () => {
    const world = placed("house");
    expect(walkLine(world, { x: 60, y: 12, z: -60 }, 70, -60)).toBeCloseTo(12, 1);
    // From outside the house straight through it to the far side: a wall in the way.
    expect(Number.isNaN(walkLine(world, { x: 100, y: 12, z: -90 }, 100, -110))).toBe(true);
    const plan = navPlan(world, { x: 100, y: 12, z: -90 }, 100, null, -110, 0.6);
    expect(plan.reached).toBe(true);
  });
});

describe("bots on the island", () => {
  const meta = JSON.parse(readFileSync("public/fps/br/world.v7.json", "utf8")) as WorldMeta;
  let hf: Heightfield, world: StaticWorld;
  beforeAll(async () => {
    const buffer = (path: string) => {
      const f = readFileSync(path);
      return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
    };
    hf = await decodeHeightfield(buffer("public/fps/br/height.v9.hf"));
    const cover = await decodeLandCover(buffer("public/fps/br/landcover.v6.lc"));
    world = buildIsland(hf, cover, meta, collision).solid;
  });

  it("loots on the way while the circle waits, and heads in once time runs short", () => {
    const decide = (leftMs: number, shrinking: boolean) => {
      const state = createBrMatch(meta, 7, (x, z) => hf.heightAt(x, z));
      const seat = state.seats[0]!;
      const y = hf.heightAt(500, 0);
      Object.assign(seat.body, { phase: "ground", x: 500, y, z: 0 });
      seat.kit.guns[0] = { item: "ak47", mag: 30, optic: null, muzzle: null };
      seat.kit.active = 0;
      // A vest 20 m off, on its way in (the circle's centre is west).
      state.loot.add({ item: "vest-2", qty: 1 }, 480, hf.heightAt(480, 0), 0);
      const zone = {
        now: { x: 0, z: 0, r: 2000 },
        next: { x: 0, z: 0, r: 300 },
        leftMs,
        shrinking,
      };
      const mind = state.minds[0]!;
      botThink(mind, seat, state.seats, state.loot, world, zone, false, 1000, 100, [], world);
      return mind.mode;
    };
    // Four minutes before the circle closes in, a 200 m run: time to loot.
    expect(decide(240_000, false)).toBe("loot");
    // The gas on its way and the circle 200 m off: straight in.
    expect(decide(20_000, true)).toBe("rotate");
  });
});
