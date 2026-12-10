/**
 * Loot reachability on foot (bot-path.ts): from open ground near each POI, the way to every item
 * within 40 m, and why the ones not found fail. Driven by nav-probe.mjs.
 */
import { readFileSync } from "node:fs";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { rollLoot } from "@/lib/fps/br/loot";
import { LootWorld } from "@/lib/fps/br/loot-world";
import { NAV, navPlan, navStats } from "@/lib/fps/br/bot-path";
import type { CollisionData } from "@/lib/fps/br/static-world";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";

const buffer = (path: string) => {
  const f = readFileSync(path);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
export async function probe(seed: number, limit: number) {
  const meta = JSON.parse(readFileSync("public/fps/br/world.v7.json", "utf8")) as WorldMeta;
  const collision = JSON.parse(
    readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
  ) as CollisionData;
  const hf = await decodeHeightfield(buffer("public/fps/br/height.v9.hf"));
  const cover = await decodeLandCover(buffer("public/fps/br/landcover.v6.lc"));
  const island = buildIsland(hf, cover, meta, collision);
  const w = island.solid;
  const loot = new LootWorld(rollLoot(seed, island.layout, collision, island.solid, meta));
  const items = [...loot.items.values()];
  const out: Record<string, number> = {};
  const samples: unknown[] = [];
  let t = 0;
  for (let n = 0; n < limit; n++) {
    const it = items[(n * 7919) % items.length]!;
    // A start on open ground 12-30 m away.
    let from = null;
    for (let a = 0; a < 16 && !from; a++) {
      const ang = a * 2.4,
        d = 12 + (a % 4) * 6;
      const x = it.x + Math.cos(ang) * d,
        z = it.z + Math.sin(ang) * d;
      const y = hf.heightAt(x, z);
      if (!w.blocked(x, y + 0.05, z, 1.8, 0.35) && !w.raycast(x, y + 1.7, z, 0, 1, 0, 30))
        from = { x, y, z };
    }
    if (!from) {
      out.noStart = (out.noStart ?? 0) + 1;
      continue;
    }
    const floor = w.supportAt(it.x, it.z, 0.05, it.y + 0.05);
    const t0 = performance.now();
    const plan = navPlan(
      w,
      from,
      it.x,
      it.y,
      it.z,
      1.1,
      undefined,
      Number(process.env.BUDGET ?? 2400),
    );
    t += performance.now() - t0;
    const end = plan.pts.length
      ? { x: plan.pts.at(-3)!, y: plan.pts.at(-2)!, z: plan.pts.at(-1)! }
      : from;
    const k = plan.reached
      ? "reached"
      : `fail dy=${Math.round((it.y - floor) * 2) / 2} endD=${Math.round(Math.hypot(end.x - it.x, end.z - it.z))} endDy=${Math.round(end.y - it.y)}`;
    const kk = plan.reached ? "reached" : "fail";
    out[kk] = (out[kk] ?? 0) + 1;
    if (!plan.reached && samples.length < 40)
      samples.push({
        k,
        item: it.item,
        x: Math.round(it.x),
        y: Math.round(it.y * 10) / 10,
        z: Math.round(it.z),
        from,
      });
  }
  console.log(JSON.stringify({ out, ms: Math.round(t), nav: { ...navStats, by: undefined }, NAV }));
  for (const s of samples) console.log(JSON.stringify(s));
}

/** The authored building routes (art/br/building-access-routes.json) walked by the real movement, then planned. */
export async function routes(only?: string) {
  const { StaticWorld } = await import("@/lib/fps/br/static-world");
  const { stepBody } = await import("@/lib/fps/br/movement");
  const { turnPoint } = await import("@/lib/fps/br/loot-spots");
  const collision = JSON.parse(
    readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
  ) as CollisionData;
  const list = JSON.parse(readFileSync("art/br/building-access-routes.json", "utf8")) as Array<
    [string, number[][]]
  >;
  let ok = 0,
    bad = 0;
  for (const [model, local] of list) {
    if (only && model !== only) continue;
    const placement = { model, turn: 0 as const, x: 100, y: 12, z: -100, poi: "test" };
    const solid = new StaticWorld({ heightAt: () => 12 } as never, [placement], collision, null);
    const pts = local.map(([x, z]) => {
      const p = turnPoint(x!, z!, 0);
      return [p[0] + 100, p[1] - 100] as const;
    });
    const body = {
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
          solid,
          body as never,
          { forward: 1, strafe: 0, yaw: Math.atan2(body.x - x, body.z - z) },
          34,
        );
    const [ex, ez] = pts.at(-1)!;
    const plan = navPlan(
      solid,
      { x: pts[0]![0], y: 12, z: pts[0]![1] },
      ex,
      body.y,
      ez,
      0.6,
      undefined,
      Number(process.env.BUDGET ?? 2400),
    );
    const end = plan.pts.length ? plan.pts.slice(-3) : [pts[0]![0], 12, pts[0]![1]];
    if (plan.reached) ok++;
    else {
      bad++;
      console.log(
        "FAIL",
        model,
        local.length,
        "endY",
        Math.round((body.y - 12) * 10) / 10,
        "planEnd",
        end.map((v) => Math.round(v * 10) / 10),
        "goal",
        [ex, ez],
      );
    }
  }
  console.log({ ok, bad });
}

/** Debug: walk one route with the real movement and test each move with the plan's step rule. */
export async function stepDebug(model: string, idx = 0) {
  const { StaticWorld } = await import("@/lib/fps/br/static-world");
  const { stepBody } = await import("@/lib/fps/br/movement");
  const { NAV: N } = await import("@/lib/fps/br/bot-path");
  const { STEP_HEIGHT } = await import("@/lib/fps/map");
  const collision = JSON.parse(
    readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
  ) as CollisionData;
  const list = (
    JSON.parse(readFileSync("art/br/building-access-routes.json", "utf8")) as Array<
      [string, number[][]]
    >
  ).filter((r) => r[0] === model);
  const local = list[idx]![1];
  const placement = { model, turn: 0 as const, x: 100, y: 12, z: -100, poi: "test" };
  const w = new StaticWorld({ heightAt: () => 12 } as never, [placement], collision, null);
  const body = {
    x: local[0]![0]! + 100,
    z: local[0]![1]! - 100,
    y: 12,
    velocityY: 0,
    grounded: true,
    crouched: false,
  };
  let last = { ...body };
  for (const [lx, lz] of local.slice(1)) {
    const x = lx! + 100,
      z = lz! - 100;
    for (let t = 0; t < 160 && Math.hypot(body.x - x, body.z - z) > 0.18; t++) {
      stepBody(
        w,
        body as never,
        { forward: 1, strafe: 0, yaw: Math.atan2(body.x - x, body.z - z) },
        34,
      );
      if (Math.hypot(body.x - last.x, body.z - last.z) >= 0.4) {
        const { stepTo } = await import("@/lib/fps/br/bot-path");
        const r = stepTo(
          w,
          last.x,
          last.y,
          last.z,
          body.x,
          body.z,
          Math.hypot(body.x - last.x, body.z - last.z),
        );
        if (Number.isNaN(r) || Math.abs(r - body.y) > 0.15)
          console.log(
            "STEP",
            last.x.toFixed(2),
            last.y.toFixed(2),
            last.z.toFixed(2),
            "->",
            body.x.toFixed(2),
            body.y.toFixed(2),
            body.z.toFixed(2),
            "got",
            r,
          );
      }
      if (Math.hypot(body.x - last.x, body.z - last.z) >= 0.4 || Math.abs(body.y - last.y) > 0.3) {
        const limit = last.y + STEP_HEIGHT + 0.02;
        const ny = w.supportAt(body.x, body.z, N.hullR, limit);
        const bl = w.blocked(body.x, ny + 0.05, body.z, N.hullH, N.hullR);
        const bl2 = w.blocked(body.x, body.y + 0.05, body.z, N.hullH, N.hullR);
        const bl3 = w.blocked(body.x, body.y + 0.05, body.z, 1.8, 0.35);
        if (Math.abs(ny - body.y) > 0.05 || bl)
          console.log(
            [body.x, body.y, body.z].map((v) => v.toFixed(2)).join(","),
            "from y",
            last.y.toFixed(2),
            "support",
            ny.toFixed(2),
            "blocked@support",
            bl,
            "blocked@body",
            bl2,
            "realHull",
            bl3,
          );
        last = { ...body };
      }
    }
  }
  console.log("end", body);
}
