/**
 * Map audit: a view from the middle of the ground floor of one placement of each given model
 * (the world polish's rooms, before and after).
 *   node scripts/br/map-audit/run.mjs polish-rooms <model> … > rooms.json
 */
import { readFileSync } from "node:fs";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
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
const views: Record<string, unknown> = {};
const r1 = (n: number) => Math.round(n * 10) / 10;
for (const model of process.argv.slice(2)) {
  const all = isl.layout.filter((p) => p.model === model);
  // Two of them: the rooms differ from placement to placement.
  for (const [k, p] of [all[0], all[Math.floor(all.length / 2)]].entries()) {
    if (!p) continue;
    const a = ((p as { yaw?: number }).yaw ?? 0) + 0.5;
    views[`${model}-room-${k}`] = [
      [r1(p.x + 0.6), r1(p.y + 1.65), r1(p.z + 0.4)],
      [r1(p.x + Math.cos(a) * 8), r1(p.y + 1.2), r1(p.z + Math.sin(a) * 8)],
      { fov: 75, near: 0.1 },
    ];
  }
}
console.log(JSON.stringify(views));
