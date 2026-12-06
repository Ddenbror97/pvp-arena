/**
 * The lakes' shores (owner, 2026-12-06, the Old Dam: "broken UX here at the water. audit and
 * fix", and twice swimming on dry grass beside it). A lake is swum in only where it is drawn (the
 * land cover's water outline, water-cuts.ts registerWaterMask), and its drawn water nowhere stops
 * in the air over lower ground (height.v9, art/br/lake_banks.py).
 * Audit: `HANG=1 FIXED=1 node scripts/br/map-audit/run.mjs shore-match`.
 */
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { DROP, waterSurface } from "@/lib/fps/br/drop";
import { decodeHeightfield, type Heightfield } from "@/lib/fps/br/heightfield";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import {
  damCuts,
  inLakeMask,
  keptBy,
  lakeMargin,
  registerWaterMask,
} from "@/lib/fps/br/water-cuts";
import { LAND_COVER, WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";

const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8")) as WorldMeta;
const buf = (p: string) => {
  const f = readFileSync(p);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
let hf: Heightfield;
beforeAll(async () => {
  hf = await decodeHeightfield(buf(`public${WORLD_ASSETS.height}`));
  const cover = await decodeLandCover(buf(`public${WORLD_ASSETS.landcover}`));
  registerWaterMask(meta, cover, LAND_COVER.indexOf("water"));
});

describe("lake shores", () => {
  it("does not put a swimmer in a lake on dry ground beside it", () => {
    // The owner's spots by the Old Dam reservoir's east bank (grass, 4–9 m under its level).
    for (const [x, z] of [
      [-2713, 254],
      [-2727, 352],
      [-2730, 443],
    ] as const) {
      const g = hf.heightAt(x, z);
      expect(g, `${x},${z}`).toBeLessThan(61.5 - 2);
      expect(waterSurface(meta, g, x, z), `${x},${z}`).toBeNull();
    }
    // Every lake: swum in deeper than wading only where it is drawn.
    let dry = 0;
    for (const w of meta.waterBodies) {
      const [x0, z0, x1, z1] = w.bounds;
      for (let x = x0 - 40; x <= x1 + 40; x += 4)
        for (let z = z0 - 40; z <= z1 + 40; z += 4) {
          const g = hf.heightAt(x, z);
          const s = waterSurface(meta, g, x, z);
          if (s === w.level && s - g > DROP.wadeDepth + 0.2 && !inLakeMask(meta, w.id, x, z)) dry++;
        }
    }
    expect(dry).toBe(0);
  });

  it("has no lake water standing in the air at the Old Dam or the south coast's ponds", () => {
    const cuts = damCuts(meta);
    for (const id of ["lake-3", "lake-4", "lake-13", "lake-15"]) {
      const w = meta.waterBodies.find((b) => b.id === id)!;
      const [x0, z0, x1, z1] = w.bounds;
      const m = lakeMargin(id);
      const drawn = (x: number, z: number) => {
        const g = hf.heightAt(x, z);
        return (
          x >= x0 - m &&
          x <= x1 + m &&
          z >= z0 - m &&
          z <= z1 + m &&
          g < w.level - 0.12 &&
          g >= 0 &&
          keptBy(cuts.get(id), x, z) &&
          inLakeMask(meta, id, x, z)
        );
      };
      // Along a dam's own line its wall is the edge.
      const dam = meta.bridges.find((b) => b.id === "old-dam")!;
      const onDam = (x: number, z: number) => {
        const [ax, az] = dam.a,
          [bx, bz] = dam.b;
        const l = Math.hypot(bx - ax, bz - az);
        return Math.abs(((x - ax) * (az - bz) + (z - az) * (bx - ax)) / l) < dam.width / 2 + 4;
      };
      let hanging = 0;
      for (let x = x0 - m; x <= x1 + m; x += 2)
        for (let z = z0 - m; z <= z1 + m; z += 2) {
          if (!drawn(x, z) || onDam(x, z)) continue;
          for (const [dx, dz] of [
            [2, 0],
            [-2, 0],
            [0, 2],
            [0, -2],
          ] as const)
            if (!drawn(x + dx, z + dz) && hf.heightAt(x + dx, z + dz) < w.level - 1) hanging++;
        }
      expect(hanging, id).toBeLessThanOrEqual(4);
    }
  });
});
