/**
 * Vehicle audit (2026-12-08): the cost of one step of each vehicle's physics (the shared code the
 * client predicts and previews with), and what a step allocates. Node, one core.
 *   node scripts/br/map-audit/run.mjs vehicle-cost
 */
import { readFileSync } from "node:fs";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import type { CollisionData } from "@/lib/fps/br/static-world";
import { spawnVehicles, stepVehicle, type Vehicle } from "@/lib/fps/br/vehicles";
import { newAircraft, stepAircraft } from "@/lib/fps/br/aircraft";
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
const gc = (globalThis as { gc?: () => void }).gc;
function bench(name: string, n: number, f: (i: number) => void) {
  for (let i = 0; i < Math.min(2000, n); i++) f(i);
  gc?.();
  const h0 = process.memoryUsage().heapUsed;
  const t0 = performance.now();
  for (let i = 0; i < n; i++) f(i);
  const ms = performance.now() - t0;
  const h1 = process.memoryUsage().heapUsed;
  console.log(
    `${name}: ${((ms * 1000) / n).toFixed(1)} µs a call, heap +${((h1 - h0) / n) | 0} B a call (no GC in between: an upper bound)`,
  );
}
// A sedan on the runway road at speed, the town's parked vehicles about (as the client predicts).
const car: Vehicle = structuredClone(parked.find((c) => c.kind === "sedan")!);
const others = parked.filter((c) => Math.hypot(c.x - car.x, c.z - car.z) < 1100);
console.log(`vehicles within 1100 m of it: ${others.length}`);
const start = structuredClone(car);
const input = { forward: 1, strafe: 0.4 };
bench("stepVehicle (sedan, others in range)", 20000, (i) => {
  if (i % 120 === 0) Object.assign(car, start);
  stepVehicle(world, meta, car, input, TICK_MS, others);
});
const a0 = newAircraft(0, 0, hf.heightAt(0, 0) + 300, 0, 0);
Object.assign(a0, { vz: -52, engine: "running", throttle: 1, rpm: 1, grounded: false });
const a = structuredClone(a0);
const fin = {
  elev: 0.05,
  ail: 0.2,
  rud: 0,
  thr: 1,
  flaps: 0 as const,
  engine: false,
  brake: false,
};
bench("stepAircraft (cruise)", 20000, (i) => {
  if (i % 300 === 0) Object.assign(a, a0);
  stepAircraft(world, meta, a, fin, i * TICK_MS, TICK_MS);
});
