/** Map audit: boundary models (fences, walls) placed, by place. node scripts/br/map-audit/run.mjs boundary-count */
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
const re = new RegExp(process.argv[2] ?? "fence|wall|picket|barrier|chainlink|gate|hedge");
const by: Record<string, Record<string, number>> = {};
for (const p of isl.layout) {
  if (!re.test(p.model)) continue;
  const poi = (p as { poi?: string }).poi ?? "-";
  (by[p.model] ??= {})[poi] = (by[p.model]![poi] ?? 0) + 1;
}
for (const [m, v] of Object.entries(by))
  console.log(
    m,
    Object.values(v).reduce((a, b) => a + b, 0),
    JSON.stringify(v),
  );
console.log("placements", isl.layout.length);
