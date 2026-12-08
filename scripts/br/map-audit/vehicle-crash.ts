/**
 * Vehicle audit (2026-12-08): a car and the dirt bike driven into a pickup parked across the
 * runway (the perf lab's crash), at the server's tick: the body's path through the impact, to
 * see what the chase camera is given to follow (a jump in one tick shows as a snap on screen).
 *   node scripts/br/map-audit/run.mjs vehicle-crash [kind]
 */
import { readFileSync } from "node:fs";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import type { CollisionData } from "@/lib/fps/br/static-world";
import { spawnVehicles, stepVehicle, type Vehicle, type VehicleKind } from "@/lib/fps/br/vehicles";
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
const parked = spawnVehicles(meta, world, 20261103, island.layout);
const kind = (process.argv[2] ?? "bike") as VehicleKind;
type Pt = [number, number];
const runways = (meta as unknown as { runways: Array<{ a: Pt; b: Pt }> }).runways;
const r = runways.sort(
  (p, q) =>
    Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]) - Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]),
)[0]!;
const L = Math.hypot(r.b[0] - r.a[0], r.b[1] - r.a[1]);
const dir: Pt = [(r.b[0] - r.a[0]) / L, (r.b[1] - r.a[1]) / L];
const at = (d: number): Pt => [r.a[0] + dir[0] * d, r.a[1] + dir[1] * d];
const yaw = Math.atan2(-dir[0], -dir[1]);
const pose = (v: Vehicle, [x, z]: Pt, y: number) =>
  Object.assign(v, {
    x,
    z,
    yaw: y,
    speed: 0,
    pitch: 0,
    roll: 0,
    steer: 0,
    slip: 0,
    vy: 0,
    air: false,
    sus: 0,
    health: v.maxHealth,
    y: world.supportAt(x, z, 0.3, hf.heightAt(x, z) + 1.5),
  });
const v = pose(structuredClone(parked.find((c) => c.kind === kind)!), at(400), yaw);
const o = pose(
  structuredClone(parked.find((c) => c.kind === "pickup")!),
  at(560),
  yaw + Math.PI / 2,
);
let met = false;
let last = { x: v.x, z: v.z };
for (let tick = 0; tick < 30 * 13; tick++) {
  if (Math.hypot(v.x - at(560)[0], v.z - at(560)[1]) < 5) met = true;
  const impact = stepVehicle(world, meta, v, { forward: met ? 0 : 1, strafe: 0 }, TICK_MS, [o]);
  const step = Math.hypot(v.x - last.x, v.z - last.z);
  if (impact > 0 || met || tick % 30 === 0)
    console.log(
      `t ${(tick / 30).toFixed(2)} s step ${step.toFixed(3)} m speed ${v.speed.toFixed(2)} impact ${impact.toFixed(1)} y ${v.y.toFixed(3)} pitch ${v.pitch.toFixed(3)} roll ${v.roll.toFixed(3)} air ${!!v.air}`,
    );
  last = { x: v.x, z: v.z };
}
