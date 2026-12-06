/**
 * The furnished models' slots (furnish.ts): for every model with painted rooms (interior-style.ts
 * INTERIOR_STYLE) that the layout places, its arrangements, written to
 * src/lib/fps/br/furniture-sites.json. Run after a model's collision or entrances change.
 *   node scripts/br/map-audit/run.mjs furnish [model …]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { FURNISH_AS, FURNISHED_KINDS, furnishModel } from "@/lib/fps/br/furnish";
import { INTERIOR_STYLE } from "@/lib/fps/br/interior-style";
import { modelLootSpots } from "@/lib/fps/br/loot";
import type { CollisionData } from "@/lib/fps/br/static-world";
import { WORLD_ASSETS } from "@/lib/fps/br/world";
import { COLOURWAY_OF } from "@/lib/fps/br/colourways";

const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
const only = process.argv.slice(2);
// The authored walks' points (tests/br-building-access.test.ts walks them at every placement).
const routes = JSON.parse(readFileSync("art/br/building-access-routes.json", "utf8")) as Array<
  [string, number[][]]
>;
const keepOf = (model: string) =>
  routes.filter(([m]) => m === model).flatMap(([, pts]) => pts.map(([x, z]) => [x!, z!] as const));
const file = "src/lib/fps/br/furniture-sites.json";
const out = JSON.parse(readFileSync(file, "utf8")) as {
  kinds: Record<string, string>;
  models: Record<string, unknown>;
};
let total = 0;
for (const [model, painted] of Object.entries(INTERIOR_STYLE)) {
  const kind = FURNISH_AS[model] ?? painted;
  if (only.length && !only.includes(model)) continue;
  // (A colourway takes its base's sites: colourways.ts.)
  if (COLOURWAY_OF[model]) continue;
  if (!FURNISHED_KINDS.includes(kind) || !collision.models[model]?.length) continue;
  const t0 = performance.now();
  const variants = furnishModel(
    collision,
    model,
    kind,
    modelLootSpots(collision, model),
    keepOf(model),
  );
  out.kinds[model] = kind;
  out.models[model] = variants;
  const n = variants.map((v) => v.length);
  total += n.reduce((a, b) => a + b, 0);
  console.log(
    `${model.padEnd(22)} ${kind.padEnd(7)} ${n.join("/").padEnd(9)} slots (${((performance.now() - t0) / 1000).toFixed(1)} s)`,
  );
}
out.kinds = Object.fromEntries(Object.entries(out.kinds).sort(([a], [b]) => a.localeCompare(b)));
out.models = Object.fromEntries(Object.entries(out.models).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(file, JSON.stringify(out) + "\n");
console.log(`${Object.keys(out.models).length} models, ${total} slots → ${file}`);
