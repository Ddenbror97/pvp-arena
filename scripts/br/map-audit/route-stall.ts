/**
 * Map audit: walk a building's authored access route (art/br/building-access-routes.json) at
 * one of its island placements, as tests/br-building-access.test.ts does, and report where the
 * walk stalls and what stands there.
 *   node scripts/br/map-audit/run.mjs route-stall <model> <x> <z>
 */
import { readFileSync } from "node:fs";
import { withDoors } from "@/lib/fps/br/doors";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { turnPoint } from "@/lib/fps/br/loot-spots";
import { stepBody, type BrBody } from "@/lib/fps/br/movement";
import type { CollisionData } from "@/lib/fps/br/static-world";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";

const buf = (p: string) => {
  const f = readFileSync(p);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8")) as WorldMeta;
const hf = await decodeHeightfield(buf(`public${WORLD_ASSETS.height}`));
const cover = await decodeLandCover(buf(`public${WORLD_ASSETS.landcover}`));
const island = buildIsland(hf, cover, meta, collision);
const world = withDoors(
  island.solid,
  island.doors,
  new Uint8Array(island.doors.doors.length).fill(1),
);
const routes = JSON.parse(readFileSync("art/br/building-access-routes.json", "utf8")) as Array<
  [string, number[][]]
>;
const [model, X, Z] = [process.argv[2]!, +process.argv[3]!, +process.argv[4]!];
const p = island.layout.find((q) => q.model === model && Math.hypot(q.x - X, q.z - Z) < 1)!;
for (const [m, local] of routes) {
  if (m !== model) continue;
  const pts = local.map(([x, z]) => {
    const q = turnPoint(x!, z!, p.turn);
    return [q[0] + p.x, q[1] + p.z] as [number, number];
  });
  const body = {
    x: pts[0]![0],
    z: pts[0]![1],
    y: hf.heightAt(pts[0]![0], pts[0]![1]),
    grounded: true,
    crouched: false,
    velocityY: 0,
  } as BrBody;
  for (const way of [pts.slice(1), [...pts].reverse().slice(1)])
    for (const [x, z] of way) {
      let t = 0;
      for (; t < 160 && Math.hypot(body.x - x, body.z - z) > 0.18; t++)
        stepBody(
          world,
          body,
          { forward: 1, strafe: 0, yaw: Math.atan2(body.x - x, body.z - z) },
          34,
        );
      const miss = Math.hypot(body.x - x, body.z - z);
      if (miss > 0.19) {
        console.log(
          `stall at ${body.x.toFixed(2)},${body.y.toFixed(2)},${body.z.toFixed(2)} aiming ${x.toFixed(2)},${z.toFixed(2)} (miss ${miss.toFixed(2)})`,
        );
        for (const q of island.layout.filter((q) => Math.hypot(q.x - body.x, q.z - body.z) < 6))
          console.log("  near", q.model, q.x, q.y, q.z, q.turn);
        process.exit(0);
      }
    }
  console.log("route ok", pts.map((q) => q.map((v) => v.toFixed(1)).join(",")).join(" → "));
}
