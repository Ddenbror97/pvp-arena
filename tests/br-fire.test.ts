import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";
import { decodeHeightfield, type Heightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import type { Placement } from "@/lib/fps/br/layout";
import type { CollisionData, StaticWorld } from "@/lib/fps/br/static-world";
import { brFireCells, brInFire } from "@/lib/fps/br/fire";
import { GRENADES } from "@/lib/fps/grenades/rules";

const buffer = (path: string) => {
  const f = readFileSync(path);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const meta = JSON.parse(readFileSync("public/fps/br/world.v7.json", "utf8")) as WorldMeta;
const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
let hf: Heightfield, world: StaticWorld, layout: Placement[];
beforeAll(async () => {
  hf = await decodeHeightfield(buffer("public/fps/br/height.v9.hf"));
  const cover = await decodeLandCover(buffer("public/fps/br/landcover.v6.lc"));
  const island = buildIsland(hf, cover, meta, collision);
  world = island.solid;
  layout = island.layout;
}, 60_000);

const F = GRENADES.fire;
/** An incendiary resting on the floor at x/z (its centre a radius above the support). */
const landed = (x: number, z: number) => {
  const y = world.supportAt(x, z, 0.05, 1e4) + GRENADES.physics.radius;
  return { x, y, z, cells: brFireCells(x, y, z, world) };
};

describe("battle royale fire", () => {
  it("spreads over open ground to a ragged edge, cell by cell, the same every time", () => {
    const [ax, az] = meta.runways[0]!.a,
      [bx, bz] = meta.runways[0]!.b;
    const x = ax + (bx - ax) * 0.4,
      z = az + (bz - az) * 0.4;
    const f = landed(x, z);
    const n = f.cells.length / 4;
    expect(n).toBeGreaterThan(90);
    expect(brFireCells(f.x, f.y, f.z, world)).toEqual(f.cells);
    let near = Infinity,
      far = 0,
      last = 0;
    for (let i = 0; i < f.cells.length; i += 4) {
      const d = Math.hypot(f.cells[i]! - x, f.cells[i + 2]! - z);
      expect(d).toBeLessThanOrEqual(F.radius + 1e-6);
      last = Math.max(last, f.cells[i + 3]!);
      if (d > 2) far = Math.max(far, d);
    }
    // The edge: the farthest cell well past the old 3.1 m circle, the nearest edge well inside.
    for (let a = 0; a < 64; a++) {
      const dx = Math.cos((a / 64) * Math.PI * 2),
        dz = Math.sin((a / 64) * Math.PI * 2);
      let reach = 0;
      for (let i = 0; i < f.cells.length; i += 4) {
        const ex = f.cells[i]! - x,
          ez = f.cells[i + 2]! - z;
        const along = ex * dx + ez * dz;
        if (Math.abs(ex * dz - ez * dx) < F.cell * 0.6 && along > reach) reach = along;
      }
      near = Math.min(near, reach);
    }
    expect(far).toBeGreaterThan(3.8);
    expect(near).toBeLessThan(far - 0.6);
    // It takes a second and more to reach its edge; the middle is alight at once.
    expect(last).toBeGreaterThan(1200);
    expect(brInFire(f.cells, 0, x, f.y - GRENADES.physics.radius, z)).toBe(true);
    const edge = f.cells.findIndex((_, i) => i % 4 === 3 && f.cells[i]! === last) - 3;
    const ex = f.cells[edge]!,
      ey = f.cells[edge + 1]!,
      ez = f.cells[edge + 2]!;
    expect(brInFire(f.cells, 300, ex, ey, ez)).toBe(false);
    expect(brInFire(f.cells, last, ex, ey, ez)).toBe(true);
    expect(brInFire(f.cells, F.durationMs, x, f.y, z)).toBe(false);
  });

  it("never burns inside a wall, nor through one, nor on the sea", () => {
    // Beside a dozen houses: every cell clear of the walls (and none through one: fire.ts
    // tests the step between each two cells).
    let checked = 0,
      cells = 0;
    for (const p of layout) {
      if (checked >= 12 || !p.model.includes("house")) continue;
      const x = p.x + 9,
        z = p.z;
      const f = landed(x, z);
      for (let i = 0; i < f.cells.length; i += 4) {
        const cx = f.cells[i]!,
          cy = f.cells[i + 1]!,
          cz = f.cells[i + 2]!;
        expect(world.blocked(cx, cy + 0.12, cz, 0.3, 0.05)).toBe(false);
      }
      cells += f.cells.length / 4;
      checked++;
    }
    expect(checked).toBe(12);
    expect(cells).toBeGreaterThan(12 * 20);
    const sea = { x: meta.world.size * 0.5 + 400, z: 0 };
    expect(hf.heightAt(sea.x, sea.z)).toBeLessThan(0);
    expect(brFireCells(sea.x, 0.05, sea.z, world)).toEqual([]);
  });
});
