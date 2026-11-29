/**
 * Map audit: how many of the fifty infill buildings (designs_infill.py, 2026-11-29) each town
 * places, and of which design.
 *   node scripts/br/map-audit/run.mjs infill-count
 */
import { readFileSync } from "node:fs";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";

const buf = (p: string) => {
  const f = readFileSync(p);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8")) as WorldMeta;
const col = JSON.parse(readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"));
const hf = await decodeHeightfield(buf(`public${WORLD_ASSETS.height}`));
const cover = await decodeLandCover(buf(`public${WORLD_ASSETS.landcover}`));
const island = buildIsland(hf, cover, meta, col);
const src = readFileSync("art/blender/br/towns/designs_infill.py", "utf8");
const ids = new Set([...src.matchAll(/^@design\("([a-z-]+)"/gm)].map((m) => m[1]!));
const by = new Map<string, Map<string, number>>();
for (const p of island.layout) {
  if (!ids.has(p.model)) continue;
  const t = by.get(p.poi ?? "-") ?? new Map<string, number>();
  t.set(p.model, (t.get(p.model) ?? 0) + 1);
  by.set(p.poi ?? "-", t);
}
let total = 0;
for (const [poi, t] of by) {
  const n = [...t.values()].reduce((a, b) => a + b, 0);
  total += n;
  console.log(`${poi.padEnd(16)} ${n}  ${[...t].map(([m, k]) => `${m}×${k}`).join(" ")}`);
}
console.log(`total ${total}`);
