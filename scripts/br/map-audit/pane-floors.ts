/**
 * Map audit: window panes that stand up through a floor (final island collision sweep,
 * 2026-12-04). A pane is a breakable box (panes.ts) that blocks bodies but is no support. Where
 * a model's glass runs on into the floor slab above (hidden by the slab) the pane's top stands
 * proud of that floor: an invisible kerb a body walking there runs into, and on stepping down
 * beside it the hull ends inside the glass and the stuck-body rescue (movement.ts unstick) moves
 * it up to a ring of 0.25 m in a tick (found at the roadside motel: "faster than the pace",
 * "back 36 mm" three ticks running).
 *
 * For every pane, both sides of it every 0.25 m along it: the highest surface under a small
 * disc at most the pane's top. A surface over the pane's bottom and more than 1 cm under its top
 * is a floor the glass stands up through.
 *   node scripts/br/map-audit/run.mjs pane-floors [--out=file.json]
 */
import { readFileSync, writeFileSync } from "node:fs";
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
const isl = buildIsland(
  hf,
  await decodeLandCover(buf(`public${WORLD_ASSETS.landcover}`)),
  meta,
  col,
);
const world = isl.solid;
const set = isl.panes;
const B = set.boxes;
type Hit = {
  pane: number;
  model: string;
  placement: number;
  box: number[];
  floor: number;
  proud: number;
  at: [number, number];
};
const hits: Hit[] = [];
const owner = (id: number) => set.placement[id]!;
for (let id = 0; id < set.count; id++) {
  const b = Array.from(B.subarray(id * 6, id * 6 + 6));
  const [x0, y0, z0, x1, y1, z1] = b as [number, number, number, number, number, number];
  const alongX = x1 - x0 >= z1 - z0;
  const len = alongX ? x1 - x0 : z1 - z0;
  let worst: { floor: number; at: [number, number] } | null = null;
  for (let t = 0.1; t <= len - 0.1 + 1e-6; t += 0.25)
    // (Where a hull just touches the glass: the pane's half thickness and a body's radius off
    // its middle. Glass set in a wall's thickness is not reached: the wall stops the hull.)
    for (const side of [-0.42, 0.42]) {
      const x = alongX ? x0 + t : (x0 + x1) / 2 + side,
        z = alongX ? (z0 + z1) / 2 + side : z0 + t;
      const floor = world.supportAt(x, z, 0.05, y1);
      // (Somewhere a body stands: a hull fits there, glass aside.)
      if (world.blocked(x, floor + 0.01, z, 1.7, 0.36)) continue;
      // (Glass standing more than half a metre over the floor is a balustrade or a low
      // window: seen, and meant to be in the way.)
      if (
        floor > y0 + 0.02 &&
        floor < y1 - 0.004 &&
        floor > y1 - 0.5 &&
        (!worst || floor < worst.floor)
      )
        worst = { floor, at: [x, z] };
    }
  if (worst) {
    const o = owner(id);
    const p = o >= 0 ? isl.layout[o] : undefined;
    hits.push({
      pane: id,
      model: p?.model ?? "?",
      placement: o,
      box: b.map((v) => Math.round(v * 1000) / 1000),
      floor: Math.round(worst.floor * 1000) / 1000,
      proud: Math.round((y1 - worst.floor) * 1000) / 1000,
      at: worst.at.map((v) => Math.round(v * 100) / 100) as [number, number],
    });
  }
}
const byModel = new Map<string, number>();
for (const h of hits) byModel.set(h.model, (byModel.get(h.model) ?? 0) + 1);
console.log(`${set.count} panes; ${hits.length} stand up through a floor`);
for (const [m, n] of [...byModel].sort((a, b) => b[1] - a[1])) console.log(`  ${m} ${n}`);
for (const h of hits.slice(0, 12)) console.log(" ", JSON.stringify(h));
const out = process.argv.find((a) => a.startsWith("--out="))?.slice(6);
if (out) writeFileSync(out, JSON.stringify(hits, null, 1));
