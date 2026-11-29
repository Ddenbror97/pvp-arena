/**
 * Map audit: views of the furnished rooms (furnish.ts): for each given model, two of its
 * placements, each looking at one of its pieces from the room, across the floor.
 *   node scripts/br/map-audit/run.mjs furnish-views <model> … > views.json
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
const views: Record<string, unknown> = {};
const r1 = (n: number) => Math.round(n * 10) / 10;
const pieces = isl.layout.filter((p) => p.model.startsWith("furn-") && p.model !== "furn-chair");
for (const model of process.argv.slice(2)) {
  const homes = isl.layout.filter((p) => p.model === model);
  let k = 0;
  for (const h of homes) {
    if (k >= 2) break;
    const mine = pieces.filter((q) => Math.hypot(q.x - h.x, q.z - h.z) < 18 && q.y < h.y + 1);
    const q = mine[k % Math.max(1, mine.length)];
    if (!q) continue;
    const [fx, fz] = turnPoint(0, 1, q.turn);
    // Back off across the room until a wall is near (the ray from the piece's front out).
    const oy = q.y + 1.0;
    const hit = isl.solid.raycast(q.x + fx * 0.6, oy, q.z + fz * 0.6, fx, 0, fz, 4.2);
    const dist = Math.max(1.4, (hit?.distance ?? 4.2) - 0.5);
    const side = 0.6;
    views[`${model}-furn-${k}`] = [
      [
        r1(q.x + fx * (0.6 + dist) - fz * side),
        r1(q.y + 1.6),
        r1(q.z + fz * (0.6 + dist) + fx * side),
      ],
      [r1(q.x), r1(q.y + 0.5), r1(q.z)],
      { fov: 75, near: 0.1, piece: q.model },
    ];
    k++;
  }
}
console.log(JSON.stringify(views));
