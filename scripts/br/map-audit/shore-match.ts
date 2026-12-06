/**
 * Map audit: does the water a player swims in (drop.ts waterSurface) match the water that is
 * drawn (water.ts: the land cover's blurred water mask, kept from 0.35, and the ground under the
 * level)? Per lake, on a 2 m grid:
 *   swimDry   the server says swim (deeper than wading) where no water is drawn: swimming on grass
 *   drawnDry  water drawn deeper than wading where the server says ground: walking on water
 *   node scripts/br/map-audit/run.mjs shore-match [lake id]
 */
import { readFileSync } from "node:fs";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { DROP, waterSurface } from "@/lib/fps/br/drop";
import {
  LAND_COVER,
  WORLD_ASSETS,
  WORLD_HALF,
  WORLD_SIZE,
  type WorldMeta,
} from "@/lib/fps/br/world";
import { keptBy, damCuts, registerWaterMask, lakeMargin } from "@/lib/fps/br/water-cuts";

const buf = (p: string) => {
  const f = readFileSync(p);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8")) as WorldMeta;
const hf = await decodeHeightfield(buf(`public${WORLD_ASSETS.height}`));
const lc = await decodeLandCover(buf(`public${WORLD_ASSETS.landcover}`));
const { width: cw, height: ch, data } = lc;
const WATER = LAND_COVER.indexOf("water" as (typeof LAND_COVER)[number]);
// The renderer's mask: water = 1, box blur radius 2 (two passes), bytes, read bilinearly.
const plane = new Float32Array(cw * ch);
for (let i = 0; i < plane.length; i++) plane[i] = data[i] === WATER ? 1 : 0;
const tmp = new Float32Array(plane.length);
for (let y = 0; y < ch; y++)
  for (let x = 0; x < cw; x++) {
    let s = 0,
      k = 0;
    for (let d = -2; d <= 2; d++)
      if (x + d >= 0 && x + d < cw) {
        s += plane[y * cw + x + d]!;
        k++;
      }
    tmp[y * cw + x] = s / k;
  }
for (let y = 0; y < ch; y++)
  for (let x = 0; x < cw; x++) {
    let s = 0,
      k = 0;
    for (let d = -2; d <= 2; d++)
      if (y + d >= 0 && y + d < ch) {
        s += tmp[(y + d) * cw + x]!;
        k++;
      }
    plane[y * cw + x] = Math.round((s / k) * 255) / 255;
  }
const mask = (x: number, z: number) => {
  const u = ((x + WORLD_HALF) / WORLD_SIZE) * cw - 0.5,
    v = ((z + WORLD_HALF) / WORLD_SIZE) * ch - 0.5;
  const i = Math.floor(u),
    j = Math.floor(v),
    fu = u - i,
    fv = v - j;
  const at = (a: number, b: number) =>
    plane[Math.min(ch - 1, Math.max(0, b)) * cw + Math.min(cw - 1, Math.max(0, a))]!;
  return (
    (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) +
    (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv
  );
};
if (process.env.FIXED) registerWaterMask(meta, lc, WATER);
console.log(`cover ${cw}x${ch} (${(WORLD_SIZE / cw).toFixed(2)} m), height spacing ${hf.spacing}`);
const cuts = damCuts(meta);
const only = process.argv[2];
const G = 2;
for (const w of meta.waterBodies) {
  if (only && w.id !== only) continue;
  const [x0, z0, x1, z1] = w.bounds;
  let swimDry = 0,
    drawnDry = 0,
    swim = 0;
  const spots: Array<[number, number, number]> = [];
  for (let x = x0 - lakeMargin(w.id) - 20; x <= x1 + lakeMargin(w.id) + 20; x += G)
    for (let z = z0 - lakeMargin(w.id) - 20; z <= z1 + lakeMargin(w.id) + 20; z += G) {
      const g = hf.heightAt(x, z);
      if (g < 0) continue;
      const s = waterSurface(meta, g, x, z);
      const serverSwim = s !== null && s - g > DROP.wadeDepth + 0.2;
      const drawn =
        Math.abs(x - (x0 + x1) / 2) <= (x1 - x0) / 2 + lakeMargin(w.id) &&
        Math.abs(z - (z0 + z1) / 2) <= (z1 - z0) / 2 + lakeMargin(w.id) &&
        mask(x, z) >= 0.35 &&
        g < w.level - 0.12 &&
        keptBy(cuts.get(w.id), x, z);
      const drawnDeep = drawn && w.level - g > DROP.wadeDepth + 0.2;
      if (serverSwim) swim++;
      if (serverSwim && s === w.level && !drawn) {
        swimDry++;
        spots.push([x, z, s - g]);
      }
      if (drawnDeep && s === null) drawnDry++;
    }
  const a = G * G;
  console.log(
    `${w.id.padEnd(16)} level ${w.level.toFixed(2)}  swim ${((swim * a) / 1e4).toFixed(2)} ha  swimDry ${swimDry * a} m²  drawnDry ${drawnDry * a} m²`,
  );
  // Clusters of swimDry (100 m cells).
  const cells = new Map<string, [number, number, number, number]>();
  for (const [x, z, d] of spots) {
    const k = `${Math.floor(x / 100)},${Math.floor(z / 100)}`;
    const c = cells.get(k) ?? [0, 0, 0, 0];
    c[0]++;
    c[1] += x;
    c[2] += z;
    c[3] = Math.max(c[3], d);
    cells.set(k, c);
  }
  for (const [, c] of [...cells].sort((p, q) => q[1][0] - p[1][0]).slice(0, 8))
    console.log(
      `   ${c[0] * a} m² around (${(c[1] / c[0]).toFixed(0)}, ${(c[2] / c[0]).toFixed(0)}) deepest ${c[3].toFixed(2)} m`,
    );
}

// Hanging edges: where the drawn water stops at the mask (not at the bank) over ground well
// under the level: the sheet's edge stands in the air over lower ground. 2 m grid, per lake.
if (process.env.HANG) {
  for (const w of meta.waterBodies) {
    if (only && w.id !== only) continue;
    const [x0, z0, x1, z1] = w.bounds;
    const drawnAt = (x: number, z: number) =>
      Math.abs(x - (x0 + x1) / 2) <= (x1 - x0) / 2 + lakeMargin(w.id) &&
      Math.abs(z - (z0 + z1) / 2) <= (z1 - z0) / 2 + lakeMargin(w.id) &&
      mask(x, z) >= 0.35 &&
      hf.heightAt(x, z) < w.level - 0.12 &&
      hf.heightAt(x, z) >= 0 &&
      keptBy(cuts.get(w.id), x, z);
    let n = 0,
      worst = 0;
    const cells = new Map<string, [number, number, number, number]>();
    for (let x = x0 - lakeMargin(w.id) - 2; x <= x1 + lakeMargin(w.id) + 2; x += G)
      for (let z = z0 - lakeMargin(w.id) - 2; z <= z1 + lakeMargin(w.id) + 2; z += G) {
        if (!drawnAt(x, z)) continue;
        // A drawn point beside an undrawn one, both under the level by more than 0.5 m.
        for (const [dx, dz] of [
          [G, 0],
          [-G, 0],
          [0, G],
          [0, -G],
        ] as const) {
          const nx = x + dx,
            nz = z + dz;
          const g = hf.heightAt(nx, nz);
          if (drawnAt(nx, nz) || g >= w.level - 0.5) continue;
          if (!keptBy(cuts.get(w.id), nx, nz)) continue; // the dam's own line
          const drop = w.level - Math.max(g, hf.heightAt(x, z));
          n++;
          worst = Math.max(worst, drop);
          const k = `${Math.floor(x / 50)},${Math.floor(z / 50)}`;
          const c = cells.get(k) ?? [0, 0, 0, 0];
          c[0]++;
          c[1] += x;
          c[2] += z;
          c[3] = Math.max(c[3], drop);
          cells.set(k, c);
          break;
        }
      }
    if (!n) continue;
    console.log(
      `${w.id.padEnd(16)} hanging edge ~${n * G} m, worst ${worst.toFixed(1)} m under the level`,
    );
    for (const [, c] of [...cells].sort((p, q) => q[1][3] - p[1][3]).slice(0, 10))
      console.log(
        `   ${c[0] * G} m at (${(c[1] / c[0]).toFixed(0)}, ${(c[2] / c[0]).toFixed(0)}) drop ${c[3].toFixed(1)} m`,
      );
  }
}
