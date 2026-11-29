/**
 * Map audit: every location's buildings by model (the world polish's inventory).
 *   node scripts/br/map-audit/run.mjs polish-inventory [--json]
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
const manifest = JSON.parse(readFileSync(`public${WORLD_ASSETS.models}`, "utf8"));
const hf = await decodeHeightfield(buf(`public${WORLD_ASSETS.height}`));
const cover = await decodeLandCover(buf(`public${WORLD_ASSETS.landcover}`));
const isl = buildIsland(hf, cover, meta, col);
const BUILT = new Set(["building", "dwelling", "shop", "outbuilding", "hero", "structure"]);
const cls = (m: string) => manifest.models[m]?.ring ?? manifest.models[m]?.class ?? "?";
const out: Record<string, Record<string, number>> = {};
const all: Record<string, number> = {};
for (const p of isl.layout) {
  const c = manifest.models[p.model]?.class ?? "?";
  if (!BUILT.has(c) && !BUILT.has(cls(p.model))) continue;
  const poi = (p as { poi?: string }).poi ?? "(open country)";
  (out[poi] ??= {})[p.model] = (out[poi]![p.model] ?? 0) + 1;
  all[p.model] = (all[p.model] ?? 0) + 1;
}
if (process.argv.includes("--json")) console.log(JSON.stringify({ byPoi: out, all }));
else {
  for (const [poi, m] of Object.entries(out)) {
    const list = Object.entries(m).sort((a, b) => b[1] - a[1]);
    console.log(`\n## ${poi}: ${list.reduce((a, b) => a + b[1], 0)} built, ${list.length} models`);
    console.log(list.map(([k, n]) => `${k}×${n}`).join(" "));
  }
  console.log(
    `\ntotal placements ${isl.layout.length}; built ${Object.values(all).reduce((a, b) => a + b, 0)}; models ${Object.keys(all).length}`,
  );
}
