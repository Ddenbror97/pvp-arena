/**
 * Map audit: one street view and one view from above for every named place, aimed at a
 * building near its middle (the world polish's before and after, from identical positions).
 *   node scripts/br/map-audit/run.mjs polish-views > views.json
 * Use with VIEW_FILE=views.json node scripts/br/explorer/capture.mjs <outDir>
 */
import { readFileSync } from "node:fs";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { weathers } from "@/lib/fps/br/building-weather";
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
const built = isl.layout.filter((p) => {
  const m = manifest.models[p.model];
  return m && weathers(p.model, m.ring ?? m.class) && (m.size?.[0] ?? 0) > 4;
});
const views: Record<string, unknown> = {};
const r1 = (n: number) => Math.round(n * 10) / 10;
for (const poi of meta.pois as Array<{ id: string; x: number; z: number }>) {
  const near = built
    .map((p) => ({ p, d: Math.hypot(p.x - poi.x, p.z - poi.z) }))
    .filter((e) => e.d < 400)
    .sort((a, b) => a.d - b.d);
  if (!near.length) continue;
  // The third nearest building (the middle one is often a landmark of its own).
  const t = near[Math.min(2, near.length - 1)]!.p;
  const size = manifest.models[t.model].size as number[];
  const back = Math.max(12, Math.max(size[0]!, size[2] ?? size[0]!) * 1.1);
  let eye: number[] | null = null;
  for (let k = 0; k < 16 && !eye; k++) {
    const a = (k / 16) * Math.PI * 2 + 0.6;
    const x = t.x + Math.cos(a) * back,
      z = t.z + Math.sin(a) * back;
    if (built.every((p) => p === t || Math.hypot(p.x - x, p.z - z) > 7))
      eye = [r1(x), r1(hf.heightAt(x, z) + 1.7), r1(z)];
  }
  const look = [r1(t.x), r1(t.y + Math.min(4, (size[1] ?? 6) * 0.45)), r1(t.z)];
  if (eye) views[`${poi.id}-street`] = [eye, look, { fov: 75 }];
  views[`${poi.id}-above`] = [
    [r1(poi.x + 95), r1(hf.heightAt(poi.x, poi.z) + 70), r1(poi.z + 95)],
    [r1(poi.x), r1(hf.heightAt(poi.x, poi.z) + 4), r1(poi.z)],
  ];
}
console.log(JSON.stringify(views, null, 1));
