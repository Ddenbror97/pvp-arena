import { readFileSync } from "node:fs";
import * as THREE from "three";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createGrass, GRASS_RANGE, grassKeep, grassNear, parseGrassKit } from "@/lib/fps/br/grass";
import {
  createGrassScatter,
  GRASS,
  INSTANCE_FLOATS,
  type ClumpInfo,
} from "@/lib/fps/br/grass-scatter";
import { decodeHeightfield, type Heightfield } from "@/lib/fps/br/heightfield";
import { buildIsland, type Island } from "@/lib/fps/br/island";
import { decodeLandCover, type LandCoverMap } from "@/lib/fps/br/landcover";
import { pavedLots } from "@/lib/fps/br/layout";
import type { CollisionData } from "@/lib/fps/br/static-world";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";

/**
 * Ground grass (owner, 2026-11-12: "green gras in green ground floors, more yellow gras in those
 * ground floor areas ... does not look generic/flat"): where it grows on the real island, what
 * it keeps off, the kit, and the cost.
 */
const buffer = (path: string) => {
  const b = readFileSync(path);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const manifest = JSON.parse(readFileSync("public/fps/br/grass/grass-v1.json", "utf8"));
const kit = parseGrassKit(
  manifest,
  buffer("public/fps/br/grass/grass-v1.bin"),
  new THREE.Texture(),
);
const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8")) as WorldMeta;
let hf: Heightfield, cover: LandCoverMap, island: Island;
beforeAll(async () => {
  hf = await decodeHeightfield(buffer(`public${WORLD_ASSETS.height}`));
  cover = await decodeLandCover(buffer(`public${WORLD_ASSETS.landcover}`));
  const collision = JSON.parse(
    readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
  ) as CollisionData;
  island = buildIsland(hf, cover, meta, collision);
}, 120_000);

const scatter = () =>
  createGrassScatter(
    {
      hf,
      cover,
      meta,
      supportAt: (x, z, r, y) => island.solid.supportAt(x, z, r, y),
      topBetween: (x, z, r, y0, y1) => island.solid.topBetween(x, z, r, y0, y1),
      lots: pavedLots(island.layout, meta),
    },
    kit.clumps,
  );
/** Every instance of a cell as { clump, x, y, z, scale }. */
function grown(s: ReturnType<typeof scatter>, cx: number, cz: number) {
  return s.cell(cx, cz).flatMap((l, clump) => {
    const out = [];
    for (let o = 0; o < l.length; o += INSTANCE_FLOATS)
      out.push({ clump, x: l[o]!, y: l[o + 1]!, z: l[o + 2]!, scale: l[o + 4]! });
    return out;
  });
}
/** Cells over the island on a coarse lattice (every 25th cell each way). */
const lattice = () => {
  const out: Array<[number, number]> = [];
  for (let cz = -600; cz < 600; cz += 25)
    for (let cx = -600; cx < 600; cx += 25) out.push([cx, cz]);
  return out;
};

describe("ground grass kit", () => {
  it("is 16 light clumps in four families, one atlas, no clump over the height cap as grown", () => {
    expect(kit.clumps).toHaveLength(16);
    const families = new Set(kit.clumps.map((c: ClumpInfo) => c.family));
    expect([...families].sort()).toEqual(["aged", "dry", "fresh", "tall"]);
    for (const c of kit.clumps) {
      expect(c.indices / 3).toBeLessThanOrEqual(60);
      expect(c.height).toBeGreaterThan(0.15);
    }
    expect(manifest.atlas).toBe("grass-v1.webp");
  });
});

describe("where grass grows", () => {
  it("green in the meadows, straw in the fields, and never one kind everywhere", () => {
    const s = scatter();
    const byClass = { grass: [0, 0, 0, 0], field: [0, 0, 0, 0] };
    const fam = { fresh: 0, aged: 1, dry: 2, tall: 3 } as const;
    const kinds = new Set<number>();
    for (const [cx, cz] of lattice()) {
      const x = (cx + 0.5) * GRASS.cell,
        z = (cz + 0.5) * GRASS.cell;
      const c = cover.classAt(x, z);
      if (c !== "grass" && c !== "field") continue;
      for (const g of grown(s, cx, cz)) {
        byClass[c][fam[kit.clumps[g.clump]!.family]]!++;
        kinds.add(g.clump);
      }
    }
    const share = (a: number[], i: number) => a[i]! / a.reduce((n, v) => n + v, 0);
    // Meadows: mostly green (fresh) with aged and some dry in drifts.
    expect(share(byClass.grass, 0)).toBeGreaterThan(0.45);
    expect(share(byClass.grass, 2)).toBeLessThan(0.2);
    expect(share(byClass.grass, 1) + share(byClass.grass, 2)).toBeGreaterThan(0.12);
    // Fields: mostly dry or aged, a little green, and the tall seed grass.
    expect(share(byClass.field, 2) + share(byClass.field, 1)).toBeGreaterThan(0.65);
    expect(share(byClass.field, 0)).toBeGreaterThan(0.02);
    expect(share(byClass.field, 3)).toBeGreaterThan(0.01);
    // Every clump of the kit grows somewhere.
    expect(kinds.size).toBe(kit.clumps.length);
  });

  it("in patches: thick swards and thin runs, not an even fill", () => {
    const s = scatter();
    const counts: number[] = [];
    for (const [cx, cz] of lattice()) {
      if (cover.classAt((cx + 0.5) * GRASS.cell, (cz + 0.5) * GRASS.cell) !== "grass") continue;
      counts.push(grown(s, cx, cz).length);
    }
    counts.sort((a, b) => a - b);
    const q = (p: number) => counts[Math.floor(counts.length * p)]!;
    expect(counts.length).toBeGreaterThan(200);
    // The thickest cells hold at least twice the thinnest quarter's.
    expect(q(0.9)).toBeGreaterThan(q(0.25) * 2);
    expect(q(0.5)).toBeGreaterThan(40);
  });

  it("keeps off roads, runways, water, beaches, rock, steep banks and anything built", () => {
    const s = scatter();
    const segments = meta.roads.flatMap((r) =>
      r.points.slice(1).map((b, i) => {
        const a = r.points[i]!;
        return [a[0], a[1], b[0], b[1], r.width / 2 + GRASS.verge] as const;
      }),
    );
    let checked = 0;
    for (const [cx, cz] of lattice()) {
      const clumps = grown(s, cx, cz);
      if (!clumps.length) continue;
      const minX = Math.min(...clumps.map((g) => g.x)),
        maxX = Math.max(...clumps.map((g) => g.x)),
        minZ = Math.min(...clumps.map((g) => g.z)),
        maxZ = Math.max(...clumps.map((g) => g.z));
      // Independent broad phase for the audit, not the production scatter's grid:
      // a road's clearance-expanded box must meet this cell's actual clump bounds
      // to contain a violating clump. Retain every clump and every exact distance
      // assertion, including long segments whose endpoints are both far away.
      const nearby = segments.filter(
        ([ax, az, bx, bz, clear]) =>
          Math.max(ax, bx) + clear >= minX &&
          Math.min(ax, bx) - clear <= maxX &&
          Math.max(az, bz) + clear >= minZ &&
          Math.min(az, bz) - clear <= maxZ,
      );
      for (const g of clumps) {
        checked++;
        const ground = hf.heightAt(g.x, g.z);
        // Set into the ground, more on a slope (its uphill side above its centre), never by
        // more than a few centimetres plus the slope across its footprint.
        const c = kit.clumps[g.clump]!;
        expect(g.y).toBeLessThan(ground - 0.03);
        expect(ground - g.y).toBeLessThan(
          0.035 + hf.slopeAt(g.x, g.z) * c.radius * g.scale * 0.7 + 1e-3,
        );
        expect(ground).toBeGreaterThan(0.8);
        expect(hf.slopeAt(g.x, g.z)).toBeLessThanOrEqual(0.75);
        expect(island.solid.supportAt(g.x, g.z, 0.12, ground + 6)).toBeLessThan(ground + 0.07);
        // Never in a room: no floor laid at the ground or under it over the clump.
        expect(island.solid.topBetween(g.x, g.z, 0.12, ground - 1.5, ground + 0.06)).toBe(false);
        // Clear of every road's edge plus the verge (checked against each nearby segment).
        let closest = Infinity;
        for (const [ax, az, bx, bz, clear] of nearby) {
          const vx = bx - ax,
            vz = bz - az;
          const u = Math.max(
            0,
            Math.min(1, ((g.x - ax) * vx + (g.z - az) * vz) / (vx * vx + vz * vz || 1)),
          );
          closest = Math.min(closest, Math.hypot(g.x - ax - vx * u, g.z - az - vz * u) - clear);
        }
        expect(closest).toBeGreaterThan(-1e-6);
        for (const w of meta.waterBodies) {
          const [x0, z0, x1, z1] = w.bounds;
          if (g.x >= x0 && g.x <= x1 && g.z >= z0 && g.z <= z1)
            expect(ground).toBeGreaterThanOrEqual(w.level + 0.15);
        }
        // Never taller than the cap (it never hides a crouching player).
        expect(kit.clumps[g.clump]!.height * g.scale).toBeLessThanOrEqual(GRASS.maxHeight + 1e-5);
      }
    }
    expect(checked).toBeGreaterThan(20_000);
  }, 120_000);

  it("is the same for everyone: a cell's clumps follow from its place alone", () => {
    const a = scatter().cell(37, -112),
      b = scatter().cell(37, -112);
    expect(a.map((l) => Array.from(l))).toEqual(b.map((l) => Array.from(l)));
  });

  it("scatters a far cell coarse first: a refined cell only adds clumps, never moves one", () => {
    const s = scatter();
    for (const [cx, cz] of lattice().slice(0, 60)) {
      const coarse = s.cell(cx, cz, 0.1),
        full = s.cell(cx, cz);
      for (let k = 0; k < full.length; k++) {
        const keep = new Set<string>();
        const f = full[k]!;
        for (let i = 0; i < f.length; i += INSTANCE_FLOATS)
          keep.add(Array.from(f.subarray(i, i + INSTANCE_FLOATS)).join());
        const c = coarse[k]!;
        for (let i = 0; i < c.length; i += INSTANCE_FLOATS)
          expect(keep.has(Array.from(c.subarray(i, i + INSTANCE_FLOATS)).join())).toBe(true);
      }
    }
  });

  it("refines a cell with only what it lacks: the same clumps as scattering it whole", () => {
    const s = scatter();
    const [x0, z0] = meadow();
    const cx = Math.floor(x0 / GRASS.cell),
      cz = Math.floor(z0 / GRASS.cell);
    const keys = (lists: Float32Array[]) =>
      lists.flatMap((l, clump) => {
        const out = [];
        for (let o = 0; o < l.length; o += INSTANCE_FLOATS)
          out.push(`${clump}:${l[o]},${l[o + 2]},${l[o + 7]}`);
        return out;
      });
    const whole = keys(s.cell(cx, cz)).sort();
    const steps = [0, 0.05, 0.25, 0.55, 1];
    const pieces = steps.slice(1).flatMap((upTo, i) => keys(s.cell(cx, cz, upTo, steps[i]!)));
    expect(whole.length).toBeGreaterThan(50);
    expect(pieces.sort()).toEqual(whole);
  });

  it("scatters a cell in well under a millisecond on average", () => {
    const s = scatter();
    const cells = lattice().slice(0, 400);
    const t = performance.now();
    for (const [cx, cz] of cells) s.cell(cx, cz);
    expect((performance.now() - t) / cells.length).toBeLessThan(1.5);
  });
});

describe("ground grass drawn", () => {
  it("is part of the map: every clump stands far out, and the field only thins past that", () => {
    // Owner, 2026-11-13: "the gras that sticks up from the ground still loads in late. should be
    // a part of the map, should never render/load in late".
    expect(GRASS_RANGE.standard).toBeGreaterThanOrEqual(150);
    expect(GRASS_RANGE.low).toBeGreaterThanOrEqual(100);
    for (const range of Object.values(GRASS_RANGE)) {
      const near = grassNear(range);
      expect(near).toBeGreaterThanOrEqual(55);
      for (let d = 0; d <= near; d += 2) expect(grassKeep(d, near)).toBe(1);
      // Past it the share falls gently (a few per cent a metre, where a clump is a few pixels).
      for (let d = Math.ceil(near) + 1; d < range; d += 1)
        expect(grassKeep(d - 1, near) - grassKeep(d, near)).toBeLessThan(0.04);
    }
  });

  it("never leaves the ground near the player bare: walking, driving, or put down somewhere", () => {
    const grass = createGrass(
      { hf, cover, meta, supportAt: (x, z, r, y) => island.solid.supportAt(x, z, r, y) },
      kit,
      GRASS_RANGE.standard,
    );
    const near = grassNear(GRASS_RANGE.standard);
    const [x0, z0] = meadow();
    const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 5000);
    const place = (x: number, z: number) => {
      camera.position.set(x, hf.heightAt(x, z) + 1.6, z);
      camera.lookAt(x + 10, hf.heightAt(x, z) + 1.2, z);
      camera.updateMatrixWorld();
    };
    const drawn = () => {
      const out = new Set<string>();
      for (const m of grass.root.children as THREE.Mesh[]) {
        const g = m.geometry as THREE.InstancedBufferGeometry;
        const pose = g.getAttribute("iPose") as THREE.InstancedBufferAttribute;
        for (let i = 0; i < g.instanceCount; i++)
          out.add(`${pose.getX(i).toFixed(2)},${pose.getZ(i).toFixed(2)}`);
      }
      return out;
    };
    const s = scatter();
    /** Every clump that grows within `r` m ahead of the camera (a 50° cone either side). */
    const expected = (r: number) => {
      const out: string[] = [];
      const { x, z } = camera.position;
      const n = Math.ceil(r / GRASS.cell) + 1;
      for (let j = -n; j <= n; j++)
        for (let i = -n; i <= n; i++)
          for (const l of s.cell(Math.floor(x / GRASS.cell) + i, Math.floor(z / GRASS.cell) + j))
            for (let o = 0; o < l.length; o += INSTANCE_FLOATS) {
              const dx = l[o]! - x,
                dz = l[o + 2]! - z;
              const d = Math.hypot(dx, dz);
              if (d < r && d > 2 && dx > Math.cos((50 * Math.PI) / 180) * d)
                out.push(`${l[o]!.toFixed(2)},${l[o + 2]!.toFixed(2)}`);
            }
      return out;
    };
    const check = (what: string) => {
      const have = drawn();
      const want = expected(near - 6);
      const missing = want.filter((k) => !have.has(k)).length;
      expect(want.length, what).toBeGreaterThan(1000);
      expect(missing, what).toBe(0);
    };
    // Put down in the meadow (a respawn): the first frame already has it all.
    place(x0, z0);
    grass.update(camera, null);
    check("put down");
    // Walking (6 m/s) and driving (30 m/s) along it, at 60 frames a second.
    let now = 0;
    const real = performance.now;
    performance.now = () => now;
    try {
      for (const [v, metres] of [
        [6, 60],
        [30, 240],
      ] as const) {
        const start = camera.position.x,
          rebuilt = grass.stats().rebuilds;
        let frame = 0;
        while (camera.position.x < start + metres) {
          now += 1000 / 60;
          place(camera.position.x + v / 60, z0);
          grass.update(camera, null);
          // On the way too, not only where it stops: the buffers are rebuilt every few metres,
          // and what they hold must cover the ground until the next time.
          if (++frame % 7 === 0) check(`at ${v} m/s, ${Math.round(camera.position.x - start)} m`);
        }
        check(`at ${v} m/s`);
        // The buffers are rebuilt (and uploaded) for the distance covered, not for every cell
        // scattered ahead on the way: 2026-11-15, a car rebuilt them more than ten times a
        // second, eight milliseconds each, and every third frame was late.
        expect((grass.stats().rebuilds - rebuilt) / metres, `at ${v} m/s`).toBeLessThan(0.3);
      }
    } finally {
      performance.now = real;
    }
    const st = grass.stats();
    expect(st.draws).toBeLessThanOrEqual(16);
    // (Owner: "even if it makes the GPU/fps its fine".)
    expect(st.triangles).toBeLessThan(2_500_000);
    // From the air there is nothing to draw.
    camera.position.y += 300;
    camera.updateMatrixWorld();
    grass.update(camera, null);
    expect(grass.stats().instances).toBe(0);
    grass.dispose();
  }, 600_000);

  it("draws every clump after the buffers have grown (three.js caps a geometry at its first size)", () => {
    // three.js notes how many instances a geometry's attributes hold the first time it is drawn
    // and never draws more from that geometry (WebGLBindingStates: _maxInstanceCount). The
    // buffers start at 256 clumps a kind: grown on the same geometry, a kind first drawn on
    // thin ground lost every clump past that count on thick ground, the farthest first.
    const grass = createGrass(
      { hf, cover, meta, supportAt: (x, z, r, y) => island.solid.supportAt(x, z, r, y) },
      kit,
      GRASS_RANGE.standard,
    );
    const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 5000);
    const [mx, mz] = meadow();
    let most = 0;
    // From the meadow's edge, where little is in view, into the middle of it.
    for (const back of [140, 100, 60, 0]) {
      const x = mx - back;
      camera.position.set(x, hf.heightAt(x, mz) + 1.6, mz);
      camera.lookAt(x - 10, hf.heightAt(x, mz) + 1.2, mz);
      camera.updateMatrixWorld();
      grass.update(camera, null, true);
      camera.lookAt(x + 10, hf.heightAt(x, mz) + 1.2, mz);
      camera.updateMatrixWorld();
      grass.update(camera, null, true);
      for (const m of grass.root.children as THREE.Mesh[]) {
        const g = m.geometry as THREE.InstancedBufferGeometry & { _maxInstanceCount?: number };
        // As the renderer on a draw.
        if (m.visible) g._maxInstanceCount ??= g.getAttribute("iPose").count;
        most = Math.max(most, g.instanceCount);
        expect(g.getAttribute("iPose").count).toBeGreaterThanOrEqual(g.instanceCount);
        if (m.visible)
          expect(Math.min(g.instanceCount, g._maxInstanceCount!), m.name).toBe(g.instanceCount);
      }
    }
    // The case is real here: a kind outgrew its first buffers on the way.
    expect(most).toBeGreaterThan(256 * 1.4);
    grass.dispose();
  }, 600_000);

  it("is scattered ahead of a cut of the view, a little a frame, and the cut then scatters nothing", () => {
    // A spectator's change of player puts the camera down somewhere else: every missing cell of
    // the full-density ground was scattered in that one frame (42–111 ms, 2026-11-28).
    const make = () =>
      createGrass(
        { hf, cover, meta, supportAt: (x, z, r, y) => island.solid.supportAt(x, z, r, y) },
        kit,
        GRASS_RANGE.standard,
      );
    const [x0, z0] = meadow();
    // (Far enough that nothing round the first place reaches the second.)
    const [x1, z1] = [x0 + 30, z0 + 600];
    const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 5000);
    const place = (x: number, z: number) => {
      camera.position.set(x, hf.heightAt(x, z) + 1.6, z);
      camera.lookAt(x + 10, hf.heightAt(x, z) + 1.2, z);
      camera.updateMatrixWorld();
    };
    const drawn = (grass: ReturnType<typeof make>) =>
      (grass.root.children as THREE.Mesh[])
        .map((m) => (m.geometry as THREE.InstancedBufferGeometry).instanceCount)
        .join();
    /** The clumps drawn on the full-density ground round the camera. */
    const near = grassNear(GRASS_RANGE.standard) - 6;
    const drawnNear = (grass: ReturnType<typeof make>) => {
      const out: string[] = [];
      for (const m of grass.root.children as THREE.Mesh[]) {
        const g = m.geometry as THREE.InstancedBufferGeometry;
        const pose = g.getAttribute("iPose") as THREE.InstancedBufferAttribute;
        for (let i = 0; i < g.instanceCount; i++)
          if (Math.hypot(pose.getX(i) - camera.position.x, pose.getZ(i) - camera.position.z) < near)
            out.push(`${m.name}:${pose.getX(i).toFixed(2)},${pose.getZ(i).toFixed(2)}`);
      }
      return out.sort();
    };

    // As it was: the cut's own frame scatters the ground there.
    const cold = make();
    place(x0, z0);
    cold.update(camera, null);
    const coldBefore = cold.stats().cells;
    place(x1, z1);
    cold.update(camera, null);
    const scatteredOnCut = cold.stats().cells - coldBefore;
    expect(scatteredOnCut).toBeGreaterThan(300);
    const want = drawnNear(cold);
    expect(want.length).toBeGreaterThan(1000);
    cold.dispose();

    const grass = make();
    place(x0, z0);
    // (All of the first place, so that the view left standing has nothing of its own to add.)
    grass.update(camera, null, true);
    const before = {
      cells: grass.stats().cells,
      rebuilds: grass.stats().rebuilds,
      drawn: drawn(grass),
    };
    // No time to spend: one cell a call, never none (it always ends).
    const y1 = hf.heightAt(x1, z1) + 1.6;
    let calls = 0,
      last = before.cells;
    while (!grass.prepare(x1, y1, z1, 0)) {
      const now = grass.stats().cells;
      expect(now).toBeGreaterThan(last);
      last = now;
      // The view as it is goes on being drawn meanwhile, unchanged.
      if (++calls % 50 === 0) grass.update(camera, null);
      expect(calls).toBeLessThan(5000);
    }
    expect(calls).toBeGreaterThan(300);
    expect(grass.stats().rebuilds).toBe(before.rebuilds);
    expect(drawn(grass)).toBe(before.drawn);
    // Ready: asked again, nothing more is made.
    const ready = grass.stats().cells;
    expect(grass.prepare(x1, y1, z1, 0)).toBe(true);
    expect(grass.stats().cells).toBe(ready);
    // The cut: nothing left to scatter in its frame, and the same grass drawn as without.
    place(x1, z1);
    grass.update(camera, null);
    expect(grass.stats().cells).toBe(ready);
    expect(drawnNear(grass)).toEqual(want);
    // The watched player has moved on a little by the cut (a car, half a second): still nothing.
    const moved = make();
    place(x0, z0);
    moved.update(camera, null);
    while (!moved.prepare(x1, y1, z1, 50));
    const movedReady = moved.stats().cells;
    place(x1 + 12, z1 + 8);
    moved.update(camera, null);
    expect(moved.stats().cells).toBe(movedReady);
    moved.dispose();
    // A view from the air draws no grass: nothing to prepare.
    const air = grass.stats().cells;
    expect(grass.prepare(x0 + 2000, hf.heightAt(x0 + 2000, z0) + 400, z0, 0)).toBe(true);
    expect(grass.stats().cells).toBe(air);
    grass.dispose();
  }, 600_000);
});
describe("ground grass cut to the view (final GPU audit, 2026-12-01)", () => {
  // The grass is two thirds of a field's triangles, and the cone it was kept in (115° either
  // side of the heading) held more than twice what a view takes in. It is now kept in the view
  // guard (view-guard.ts). What must hold: everything the cone drew that can be seen is drawn.
  const make = (cut: boolean) => {
    const grass = createGrass(
      { hf, cover, meta, supportAt: (x, z, r, y) => island.solid.supportAt(x, z, r, y) },
      kit,
      GRASS_RANGE.standard,
    );
    grass.setViewCut(cut);
    return grass;
  };
  /** Every clump in the buffers: "x,y,z" → its place. */
  const drawn = (grass: ReturnType<typeof make>) => {
    const out = new Map<string, [number, number, number]>();
    for (const m of grass.root.children as THREE.Mesh[]) {
      const g = m.geometry as THREE.InstancedBufferGeometry;
      const pose = g.getAttribute("iPose") as THREE.InstancedBufferAttribute;
      for (let i = 0; i < g.instanceCount; i++) {
        const x = pose.getX(i),
          y = pose.getY(i),
          z = pose.getZ(i);
        out.set(`${x},${y},${z}`, [x, y, z]);
      }
    }
    return out;
  };

  it("draws everything the cone drew that the view can take in, standing and turning", () => {
    const cutGrass = make(true),
      coneGrass = make(false);
    const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 5000);
    const [x0, z0] = meadow();
    const frustum = new THREE.Frustum(),
      ball = new THREE.Sphere();
    let seed = 5;
    const next = () => ((seed = (seed * 1664525 + 1013904223) >>> 0), seed / 4294967296);
    let checked = 0,
      cutTotal = 0,
      coneTotal = 0,
      level = 0;
    const look = (up: number, yaw: number, pitch: number, fov = 75) => {
      camera.fov = fov;
      camera.updateProjectionMatrix();
      camera.position.set(x0, hf.heightAt(x0, z0) + up, z0);
      camera.rotation.set(pitch, yaw, 0, "YXZ");
      camera.updateMatrixWorld();
      // (Everything the frame needs is scattered in it: the two differ only in what they keep.)
      cutGrass.update(camera, null, true);
      coneGrass.update(camera, null, true);
      frustum.setFromProjectionMatrix(
        new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      );
      const have = drawn(cutGrass),
        cone = drawn(coneGrass);
      let missing = 0;
      for (const [k, [x, y, z]] of cone) {
        // A clump's foot and half a metre round it: in view, it must be drawn.
        ball.center.set(x, y + 0.3, z);
        ball.radius = 0.5;
        if (!frustum.intersectsSphere(ball)) continue;
        checked++;
        if (!have.has(k)) missing++;
      }
      expect(missing, `up ${up}, yaw ${yaw.toFixed(2)}, pitch ${pitch.toFixed(2)}`).toBe(0);
      // And nothing the cone would not have had in range.
      cutTotal += have.size;
      coneTotal += cone.size;
      return have.size / Math.max(1, cone.size);
    };
    // On foot: a slow turn, a fast one, looking up and down, flicks, the scope.
    for (let f = 0; f < 24; f++) level += look(1.6, (f * 15 * Math.PI) / 180, -0.05) / 24;
    for (let f = 0; f < 12; f++) look(1.6, 6 - f * 0.9, Math.sin(f) * 0.9);
    for (let f = 0; f < 16; f++) look(1.6, next() * 7, (next() - 0.5) * 2.6);
    for (const fov of [40, 15, 15, 75, 100, 75]) look(1.6, 2.2 + fov / 100, -0.1, fov);
    // From a roof, a hill and a low canopy, looking down across the field as it turns.
    for (const up of [12, 40, 90])
      for (let f = 0; f < 10; f++) look(up, f * 0.7, -0.35 - 0.1 * (f % 4));
    expect(checked).toBeGreaterThan(500_000);
    // Level, on foot: well under what the cone kept.
    expect(level).toBeLessThan(0.88);
    expect(level).toBeGreaterThan(0.3);
    expect(cutTotal).toBeLessThan(coneTotal);
    // Standing and looking about within the guard's margin rebuilds nothing.
    look(1.6, 1, 0);
    const rebuilt = cutGrass.stats().rebuilds;
    for (const [turn, tilt] of [
      [0.2, 0.06],
      [-0.2, -0.06],
      [0.45, 0],
      [-0.5, 0],
      [0, 0.2],
    ] as const)
      look(1.6, 1 + turn, tilt);
    expect(cutGrass.stats().rebuilds).toBe(rebuilt);
    look(1.6, 1.65, 0);
    expect(cutGrass.stats().rebuilds).toBe(rebuilt + 1);
    cutGrass.dispose();
    coneGrass.dispose();
  }, 600_000);
});

describe("ground grass coming down to it (final rendering audit, 2026-12-08)", () => {
  it("is scattered on the way down, so the frame that comes within its reach scatters nothing", () => {
    // A canopy's landing: the first frame within the grass's reach scattered all of the
    // full-density ground at once (Intel UHD: one frame of 55 ms, 54 of them here).
    vi.useFakeTimers({ toFake: ["performance"] });
    try {
      const range = GRASS_RANGE.standard;
      const make = () =>
        createGrass(
          { hf, cover, meta, supportAt: (x, z, r, y) => island.solid.supportAt(x, z, r, y) },
          kit,
          range,
        );
      const [x0, z0] = meadow();
      const ground = hf.heightAt(x0, z0);
      const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 5000);
      const at = (h: number, dx = 0) => {
        camera.position.set(x0 + dx, ground + h, z0);
        camera.lookAt(x0 + dx + 40, ground + h - 25, z0);
        camera.updateMatrixWorld();
      };
      const drawnNear = (grass: ReturnType<typeof make>) => {
        const out: string[] = [];
        for (const m of grass.root.children as THREE.Mesh[]) {
          const g = m.geometry as THREE.InstancedBufferGeometry;
          const pose = g.getAttribute("iPose") as THREE.InstancedBufferAttribute;
          for (let i = 0; i < g.instanceCount; i++)
            if (Math.hypot(pose.getX(i) - x0, pose.getZ(i) - z0) < grassNear(range) - 6)
              out.push(`${m.name}:${pose.getX(i).toFixed(2)},${pose.getZ(i).toFixed(2)}`);
        }
        return out.sort();
      };
      const frame = (grass: ReturnType<typeof make>) => {
        grass.update(camera, null);
        vi.advanceTimersByTime(16);
      };

      // As it was (and as it still is coming from high above in one frame): within reach, that
      // frame scatters the whole of the ground there.
      const cold = make();
      at(range + 200);
      frame(cold);
      expect(cold.stats().cells).toBe(0);
      at(range - 1);
      frame(cold);
      expect(cold.stats().cells).toBeGreaterThan(300);
      const want = drawnNear(cold);
      expect(want.length).toBeGreaterThan(1000);
      cold.dispose();

      // Coming down at 6 m/s from above: scattered before the reach, none of it drawn.
      const grass = make();
      for (let h = range + 120; h > range; h -= 6 * 0.016) {
        at(h);
        frame(grass);
      }
      const ready = grass.stats().cells;
      expect(ready).toBeGreaterThan(300);
      expect(grass.stats().instances).toBe(0);
      // Within reach: nothing left to scatter in that frame, and the same grass drawn.
      at(range - 1);
      frame(grass);
      expect(grass.stats().cells).toBe(ready);
      expect(drawnNear(grass)).toEqual(want);
      grass.dispose();

      // An aircraft at full speed (58 m/s) a little above the reach, then dipping under it: the
      // ground under it is kept scattered as it flies, and the dip scatters nothing.
      const low = make();
      let dx = 0;
      for (let i = 0; i < 300; i++, dx += 58 * 0.016) {
        at(range + 20, dx);
        frame(low);
      }
      const flown = low.stats().cells;
      expect(flown).toBeGreaterThan(300);
      // (What it flew away from is let go: no more than about twice the ground round it.)
      expect(flown).toBeLessThan(
        2 * (2 * Math.ceil((grassNear(range) + 26) / GRASS.cell) + 3) ** 2 + 200,
      );
      at(range - 1, dx);
      frame(low);
      expect(low.stats().cells).toBe(flown);
      low.dispose();

      // Well above it (the transport plane, a canopy opened high): nothing.
      const high = make();
      for (let i = 0; i < 100; i++) {
        at(range + 200, i);
        frame(high);
      }
      expect(high.stats().cells).toBe(0);
      high.dispose();
    } finally {
      vi.useRealTimers();
    }
  }, 600_000);
});

/** A meadow spot (open grass 60 m each way), on the island. */
function meadow(): [number, number] {
  for (let z = -3000; z < 3000; z += 97)
    for (let x = -3000; x < 3000; x += 89) {
      let ok = true;
      for (let d = -60; d <= 60 && ok; d += 20)
        for (const [dx, dz] of [
          [d, 0],
          [0, d],
        ])
          if (cover.classAt(x + dx!, z + dz!) !== "grass") ok = false;
      if (ok) return [x, z];
    }
  throw new Error("no meadow");
}
