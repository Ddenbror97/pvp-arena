/**
 * Map audit: the models a POI's layout places (and where), for finding a building from a
 * screenshot.
 *   node scripts/br/map-audit/run.mjs poi-buildings <poi> [model]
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
const models = JSON.parse(readFileSync(`public${WORLD_ASSETS.models}`, "utf8"));
const hf = await decodeHeightfield(buf(`public${WORLD_ASSETS.height}`));
const cover = await decodeLandCover(buf(`public${WORLD_ASSETS.landcover}`));
const isl = buildIsland(hf, cover, meta, col);
const [poi, only] = process.argv.slice(2);
const p0 = meta.pois.find((p: { id: string }) => p.id === poi);
console.log(poi, p0 ? `at ${p0.x},${p0.z} r ${p0.radius ?? ""}` : "");
const counts = new Map<string, number>();
for (const p of isl.layout) if (p.poi === poi) counts.set(p.model, (counts.get(p.model) ?? 0) + 1);
for (const [m, n] of [...counts].sort((a, b) => b[1] - a[1])) {
  const e = models.models[m];
  if (only && m !== only) continue;
  if (!e || e.class === "prop") continue;
  console.log(
    m.padEnd(26),
    String(n).padStart(4),
    e.class ?? "",
    (e.size ?? []).map((v: number) => v.toFixed(1)).join("×"),
    (e.title ?? "").slice(0, 50),
  );
}
if (only)
  for (const p of isl.layout.filter((q) => q.poi === poi && q.model === only))
    console.log(p.x, p.y, p.z, p.turn);
