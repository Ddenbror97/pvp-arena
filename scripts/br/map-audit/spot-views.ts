/**
 * Map audit: views of given model-space spots (one placement of each model in the named
 * places): from 2.2 m toward the model's middle, at eye height over the spot, looking at it.
 *   SPOTS='[["model",x,y,z],…]' node scripts/br/map-audit/run.mjs spot-views <pois,…> > views.json
 */
import { readFileSync } from "node:fs";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { turnPoint } from "@/lib/fps/br/loot-spots";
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
const pois = new Set(process.argv[2]!.split(","));
const spots = JSON.parse(process.env.SPOTS!) as Array<[string, number, number, number]>;
const r2 = (n: number) => Math.round(n * 100) / 100;
const views: Record<string, unknown> = {};
for (const [n, [model, x, y, z]] of spots.entries()) {
  const p = isl.layout.find((q) => q.model === model && (pois.has(q.poi) || pois.has("*")));
  if (!p) continue;
  const d = Math.hypot(x, z) || 1;
  const ex = x - (x / d) * 2.2,
    ez = z - (z / d) * 2.2;
  const w = (a: number, b: number, c: number) => {
    const [dx, dz] = turnPoint(a, c, p.turn);
    return [r2(p.x + dx), r2(p.y + b), r2(p.z + dz)];
  };
  views[`${model}-spot${n}`] = [w(ex, y + 1.4, ez), w(x, y, z), { fov: 75, near: 0.05 }];
}
console.log(JSON.stringify(views));
