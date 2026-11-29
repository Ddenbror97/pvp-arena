/**
 * Map audit: how much a jump costs a vehicle (owner, 2026-11-29: "fix so drivble car/bike is not
 * that sensitive to damage while jumping, takes way much damage right now"). Every vehicle the
 * match spawns (seed 1) is driven flat out from where it stands in eight headings for 6 s at the
 * server's tick; each crash's damage (crashDamage) is counted as a jump's when the vehicle was
 * airborne within the last half second, else as a crash. Reports, per kind, how many runs took
 * off, how many of those paid for it and how much (median, 90th percentile, worst), and the share
 * of the jump damage that came from the landing itself (vertical) or from hitting the ground or
 * a kerb on the way down (horizontal).
 *   node scripts/br/map-audit/run.mjs vehicle-jumps
 */
import { readFileSync } from "node:fs";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import type { CollisionData } from "@/lib/fps/br/static-world";
import { crashDamage, spawnVehicles, stepVehicle, type Vehicle } from "@/lib/fps/br/vehicles";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";
import { TICK_MS } from "@/lib/fps/simulation";

const buf = (p: string) => {
  const f = readFileSync(p);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8")) as WorldMeta;
const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
const hf = await decodeHeightfield(buf(`public${WORLD_ASSETS.height}`));
const cover = await decodeLandCover(buf(`public${WORLD_ASSETS.landcover}`));
const island = buildIsland(hf, cover, meta, collision);
const world = island.solid;
const parked = spawnVehicles(meta, world, 1, island.layout);

type Tally = { runs: number; flew: number; hurt: number[]; vertical: number; horizontal: number };
const tally = new Map<string, Tally>();
const gas = { forward: 1, strafe: 0 };
for (const start of parked) {
  for (let h = 0; h < 8; h++) {
    const v: Vehicle = structuredClone(start);
    v.yaw = start.yaw + (h * Math.PI) / 4;
    const t = tally.get(v.kind) ?? { runs: 0, flew: 0, hurt: [], vertical: 0, horizontal: 0 };
    tally.set(v.kind, t);
    t.runs++;
    let lastAir = -1e9,
      flew = false,
      paid = 0;
    for (let i = 0; i < Math.round(6000 / TICK_MS); i++) {
      const was = !!v.air;
      const impact = stepVehicle(world, meta, v, gas, TICK_MS, []);
      if (v.air) {
        lastAir = i;
        flew = true;
      }
      const damage = crashDamage(v.kind, impact);
      if (damage > 0 && i - lastAir <= 15) {
        paid += damage;
        // The landing tick itself (air before, ground now) is the vertical impact.
        if (was && !v.air) t.vertical += damage;
        else {
          t.horizontal += damage;
          if (process.env.SHOW && damage > 60)
            console.log(
              `${v.kind} hit ${damage.toFixed(0)} at ${v.x.toFixed(1)},${v.y.toFixed(1)},${v.z.toFixed(1)} ${was ? "in the air" : `${i - lastAir} ticks after landing`} speed ${v.speed.toFixed(1)} ground ${world.hf.heightAt(v.x, v.z).toFixed(1)} support ${world.supportAt(v.x, v.z, 0.5, v.y + 3).toFixed(1)}`,
            );
        }
      }
      if (v.drowned) break;
    }
    if (flew) t.flew++;
    if (paid > 0) t.hurt.push(paid);
  }
}
const pct = (a: number[], q: number) =>
  a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))]! : 0;
for (const [kind, t] of tally) {
  const total = t.vertical + t.horizontal;
  console.log(
    `${kind.padEnd(7)} runs ${t.runs}  took off ${t.flew}  paid ${t.hurt.length}  median ${pct(t.hurt, 0.5).toFixed(0)}  p90 ${pct(t.hurt, 0.9).toFixed(0)}  worst ${pct(t.hurt, 1).toFixed(0)}  landing ${total ? ((t.vertical / total) * 100).toFixed(0) : 0}% / hits ${total ? ((t.horizontal / total) * 100).toFixed(0) : 0}%`,
  );
}
