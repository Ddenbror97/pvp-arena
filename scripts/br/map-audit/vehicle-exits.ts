/**
 * Map audit: can the match's drivable vehicles drive away? For each spawned vehicle, a flood
 * fill on a 1 m grid with a car's body (radius 1 m, 1.2 m high, climbing kerbs) from where it
 * stands; boxed in if it cannot reach 30 m away (world polish, 2026-11-29: the house lots'
 * boundaries collide now, and cars are parked by the houses).
 *   node scripts/br/map-audit/run.mjs vehicle-exits [seeds]
 */
import { readFileSync } from "node:fs";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { spawnVehicles } from "@/lib/fps/br/vehicles";
import { WORLD_ASSETS } from "@/lib/fps/br/world";

const buf = (p: string) => {
  const f = readFileSync(p);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8"));
const col = JSON.parse(readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"));
const hf = await decodeHeightfield(buf(`public${WORLD_ASSETS.height}`));
const cover = await decodeLandCover(buf(`public${WORLD_ASSETS.landcover}`));
const isl = buildIsland(hf, cover, meta, col);
const world = isl.solid;
const seeds = Number(process.argv[2] ?? 4);
let total = 0,
  boxed = 0;
const where: Record<string, number> = {};
for (let seed = 1; seed <= seeds; seed++) {
  for (const v of spawnVehicles(meta, world, seed * 7919, isl.layout)) {
    total++;
    // Flood fill outward from the car.
    const seen = new Set<string>();
    const queue: Array<[number, number, number]> = [[Math.round(v.x), Math.round(v.z), v.y]];
    seen.add(`${queue[0]![0]},${queue[0]![1]}`);
    let out = false;
    while (queue.length && !out && seen.size < 6000) {
      const [x, z, y] = queue.shift()!;
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nx = x + dx,
          nz = z + dz;
        const key = `${nx},${nz}`;
        if (seen.has(key)) continue;
        const ground = Math.max(hf.heightAt(nx, nz), world.supportAt(nx, nz, 0.9, y + 0.5));
        if (ground > y + 0.5 || world.blocked(nx, ground + 0.05, nz, 1.2, 0.95)) continue;
        seen.add(key);
        if (Math.hypot(nx - v.x, nz - v.z) > 30) {
          out = true;
          break;
        }
        queue.push([nx, nz, ground]);
      }
    }
    if (!out) {
      boxed++;
      const poi = meta.pois.find(
        (p: { x: number; z: number; radius: number }) =>
          Math.hypot(p.x - v.x, p.z - v.z) < p.radius,
      );
      where[poi?.id ?? "-"] = (where[poi?.id ?? "-"] ?? 0) + 1;
    }
  }
}
console.log(
  `${WORLD_ASSETS.revision}: ${total} vehicles over ${seeds} matches, ${boxed} cannot drive 30 m away`,
  JSON.stringify(where),
);
