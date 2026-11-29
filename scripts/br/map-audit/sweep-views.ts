/**
 * Map audit: views to look over each given model's rooms (one of its placements in the named
 * places): per storey the loot flood reaches (loot-spots.ts roomGraph), from the middle of its
 * floor toward the far end of it and back, and one view of the outside from 14 m.
 *   node scripts/br/map-audit/run.mjs sweep-views <pois,…> <model> … > views.json
 */
import { readFileSync } from "node:fs";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { roomGraph, turnPoint } from "@/lib/fps/br/loot-spots";
import type { CollisionData } from "@/lib/fps/br/static-world";
import { WORLD_ASSETS } from "@/lib/fps/br/world";

const buf = (p: string) => {
  const f = readFileSync(p);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8"));
const col = JSON.parse(readFileSync(`public${WORLD_ASSETS.collision}`, "utf8")) as CollisionData;
const hf = await decodeHeightfield(buf(`public${WORLD_ASSETS.height}`));
const cover = await decodeLandCover(buf(`public${WORLD_ASSETS.landcover}`));
const isl = buildIsland(hf, cover, meta, col);
const [poiList, ...models] = process.argv.slice(2);
const pois = new Set(poiList!.split(","));
const r2 = (n: number) => Math.round(n * 100) / 100;
const views: Record<string, unknown> = {};
for (const model of models) {
  const p = isl.layout.find((q) => q.model === model && pois.has(q.poi));
  if (!p) continue;
  const g = roomGraph(col.models[model]!, col.entrances?.[model] ?? []);
  const nodes: Array<{ x: number; y: number; z: number }> = [];
  for (const node of g.reach(new Set())) {
    const c = Math.floor(node / 64);
    const y = g.levels[c]![node % 64]!;
    const i = c % g.nx,
      k = (c - i) / g.nx;
    const x = g.x0 + (i + 0.5) * g.cell,
      z = g.z0 + (k + 0.5) * g.cell;
    if (g.onFlight(c, y) || !g.inRoom(x, y, z)) continue;
    nodes.push({ x, y, z });
  }
  // Storeys: floors 1.6 m and more apart.
  const ys = [...new Set(nodes.map((n) => Math.round(n.y * 10) / 10))].sort((a, b) => a - b);
  const storeys: number[] = [];
  for (const y of ys)
    if (!storeys.length || y - storeys[storeys.length - 1]! > 1.6) storeys.push(y);
  const world = (x: number, y: number, z: number) => {
    const [dx, dz] = turnPoint(x, z, p.turn);
    return [r2(p.x + dx), r2(p.y + y), r2(p.z + dz)];
  };
  for (const [s, sy] of storeys.slice(0, 4).entries()) {
    const on = nodes.filter((n) => n.y >= sy - 0.05 && n.y < sy + 1.6);
    if (on.length < 4) continue;
    const mx = on.reduce((t, n) => t + n.x, 0) / on.length,
      mz = on.reduce((t, n) => t + n.z, 0) / on.length;
    const mid = on.reduce((b, n) =>
      Math.hypot(n.x - mx, n.z - mz) < Math.hypot(b.x - mx, b.z - mz) ? n : b,
    );
    const far = on.reduce((b, n) =>
      Math.hypot(n.x - mid.x, n.z - mid.z) > Math.hypot(b.x - mid.x, b.z - mid.z) ? n : b,
    );
    const dx = far.x - mid.x,
      dz = far.z - mid.z;
    for (const [v, sgn] of [
      ["a", 1],
      ["b", -1],
    ] as const)
      views[`${model}-s${s}${v}`] = [
        world(mid.x, mid.y + 1.6, mid.z),
        world(mid.x + sgn * dx, mid.y + 1.0, mid.z + sgn * dz),
        { fov: 80, near: 0.05 },
      ];
  }
  views[`${model}-out`] = [world(10, 6, 10), world(0, 2.5, 0), { fov: 60 }];
}
console.log(JSON.stringify(views));
