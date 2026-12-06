import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";
import { decodeHeightfield, type Heightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { openSegments, S, SEG, type MineVoids } from "@/lib/fps/br/mine";
import { mineHoleData, MINE_HOLES } from "@/lib/fps/br/terrain";
import type { CollisionData } from "@/lib/fps/br/static-world";

/**
 * The terrain's cut over Iron Peak Mines' portals (owner, 2026-12-01: white patches on the
 * ground seen from the plane). The cut read the mine's segments 16 numbers apart after they
 * had grown to 22: every segment after the first was garbage, and the cut took kilometres of
 * ground away.
 */
const buffer = (path: string) => {
  const f = readFileSync(path);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const meta = JSON.parse(readFileSync("public/fps/br/world.v7.json", "utf8")) as WorldMeta;
const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
let hf: Heightfield, mine: MineVoids;
beforeAll(async () => {
  hf = await decodeHeightfield(buffer("public/fps/br/height.v9.hf"));
  const cover = await decodeLandCover(buffer("public/fps/br/landcover.v6.lc"));
  mine = buildIsland(hf, cover, meta, collision).solid.mine!;
}, 120_000);

describe("Iron Peak Mines: the terrain's cut", () => {
  it("is every open segment, as laid out, and no more than the portals", () => {
    const open = openSegments(mine, hf);
    const segs = new Float64Array(open.length * SEG);
    open.forEach((i, k) => segs.set(mine.segs.subarray(i * SEG, i * SEG + SEG), k * SEG));
    const holes = mineHoleData(segs, MINE_HOLES);
    // Every open segment fits in the shader's MINE_HOLES.
    expect(open.length).toBeLessThanOrEqual(MINE_HOLES);
    expect(holes.count).toBe(open.length);
    for (let i = 0; i < holes.count; i++) {
      const o = open[i]! * SEG;
      // Each hole is its own segment, read by the mine's layout.
      expect([...holes.a.subarray(i * 4, i * 4 + 4)]).toEqual(
        [S.ax, S.az, S.bx, S.bz].map((k) => Math.fround(mine.segs[o + k]!)),
      );
      expect([...holes.b.subarray(i * 4, i * 4 + 4)]).toEqual(
        [S.ya, S.yb, S.wa, S.wb].map((k) => Math.fround(mine.segs[o + k]!)),
      );
      expect([...holes.c.subarray(i * 4, i * 4 + 4)]).toEqual(
        [S.ha, S.hb, S.ka, S.kb].map((k) => Math.fround(mine.segs[o + k]!)),
      );
      // A portal's cutting: tens of metres, never kilometres.
      const [x0, z0, x1, z1] = holes.boxes.subarray(i * 4, i * 4 + 4);
      expect(x1! - x0!).toBeLessThan(150);
      expect(z1! - z0!).toBeLessThan(150);
      const w = Math.max(holes.b[i * 4 + 2]!, holes.b[i * 4 + 3]!);
      expect(w).toBeGreaterThan(0.5);
      expect(w).toBeLessThan(20);
    }
  });
});
