import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";
import { decodeHeightfield, type Heightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { stepBody, type BrBody } from "@/lib/fps/br/movement";
import { inRock, inVoid, voidSector } from "@/lib/fps/br/mine";
import {
  MINE_PORTALS,
  MINE_SECTORS,
  MINE_TUNNELS,
  islandMine,
  tunnelLine,
} from "@/lib/fps/br/mine-layout";
import type { CollisionData, StaticWorld } from "@/lib/fps/br/static-world";
import { PLAYER_RADIUS } from "@/lib/fps/map";
import { TICK_MS } from "@/lib/fps/simulation";

const buffer = (path: string) => {
  const f = readFileSync(path);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const meta = JSON.parse(readFileSync("public/fps/br/world.v6.json", "utf8")) as WorldMeta;
const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
let hf: Heightfield, world: StaticWorld;
beforeAll(async () => {
  hf = await decodeHeightfield(buffer("public/fps/br/height.v6.hf"));
  const cover = await decodeLandCover(buffer("public/fps/br/landcover.v5.lc"));
  world = buildIsland(hf, cover, meta, collision).solid;
}, 120_000);

/** Sectors whose voids open to the sky (the portals' cuttings and the service shaft). */
const OPEN = new Set(["q-portal", "a-portal", "b-portal", "c-shaft"]);
/** Rock over every crown elsewhere (m). */
const COVER = 8;

describe("Iron Peak Mines: the layout", () => {
  it("keeps every void under the mountain by its cover, but at the four ways in", () => {
    const thin: string[] = [];
    for (const t of MINE_TUNNELS) {
      if (OPEN.has(t.sector)) continue;
      for (const [x, z, y, w, h] of tunnelLine(t))
        for (const s of [-1, 0, 1]) {
          // Across the line at this point (its neighbours' direction is close enough: the
          // side offsets only widen the sampling).
          const sx = x + s * w * 0.9,
            sz = z + s * w * 0.9;
          const ground = Math.min(hf.heightAt(x, z), hf.heightAt(sx, z), hf.heightAt(x, sz));
          if (ground - (y + h) < COVER)
            thin.push(`${t.id} (${x.toFixed(0)}, ${z.toFixed(0)}) ${(ground - y - h).toFixed(1)} m`);
        }
    }
    expect(thin).toEqual([]);
  });

  it("has exactly one way in at Redstone Quarry and three on Iron Peaks' lake side", () => {
    const quarry = meta.pois.find((p) => p.id === "redstone-quarry")!,
      peaks = meta.pois.find((p) => p.id === "iron-peaks")!;
    const lake = meta.waterBodies.find((w) => w.id === "lake-1")!;
    const inQuarry = MINE_PORTALS.filter(
      (p) => Math.hypot(p.x - quarry.x, p.z - quarry.z) < quarry.radius,
    );
    expect(inQuarry.map((p) => p.id)).toEqual(["Q"]);
    const others = MINE_PORTALS.filter((p) => p.id !== "Q");
    expect(others.map((p) => p.id)).toEqual(["A", "B", "C"]);
    // On the south face (toward lake-1 and Pine Ridge), not the back of the mountain.
    for (const p of others) {
      expect(p.z).toBeGreaterThan(peaks.z + 400);
      expect(p.z).toBeLessThan(lake.bounds[1]);
    }
    // At three different heights.
    const floors = others.map((p) => p.floor).sort((a, b) => a - b);
    expect(floors[1]! - floors[0]!).toBeGreaterThan(10);
    expect(floors[2]! - floors[1]!).toBeGreaterThan(10);
  });

  it("opens to the sky only at the four portals", () => {
    // Every terrain grid point over the mine: its surface in a void only near a portal.
    const m = islandMine();
    const holes = new Map<string, number>();
    for (let x = m.x0; x <= m.x1; x += 2)
      for (let z = m.z0; z <= m.z1; z += 2) {
        const g = hf.heightAt(x, z);
        if (!inVoid(m, x, g - 0.05, z)) continue;
        const near = MINE_PORTALS.find((p) => Math.hypot(p.x - x, p.z - z) < 40);
        const key = near ? near.id : `stray (${x}, ${z})`;
        holes.set(key, (holes.get(key) ?? 0) + 1);
      }
    expect([...holes.keys()].sort()).toEqual(["A", "B", "C", "Q"]);
  });

  it("puts every segment in a known sector", () => {
    const m = islandMine();
    for (let i = 0; i < m.count; i++) {
      const s = m.segs[i * 16 + 15]!;
      expect(MINE_SECTORS[s]).toBeDefined();
    }
  });
});

/** A body on its feet at (x, z), on the support under `y`. */
const stand = (x: number, z: number, y: number): BrBody => ({
  x,
  y: world.supportAt(x, z, PLAYER_RADIUS, y),
  z,
  velocityY: 0,
  grounded: true,
  crouched: false,
});

/**
 * Walk (sprinting) through the waypoints in order: a waypoint is reached within 1.2 m on the
 * map. Fails when the body makes no progress for 4 s. Returns the body and the seconds taken.
 */
function walk(b: BrBody, route: Array<[number, number]>, opts: { crouch?: boolean } = {}) {
  let i = 0,
    ticks = 0,
    best = Infinity,
    stall = 0;
  const lowest = { y: b.y };
  while (i < route.length) {
    const [tx, tz] = route[i]!;
    const d = Math.hypot(tx - b.x, tz - b.z);
    if (d < 1.2) {
      i++;
      best = Infinity;
      stall = 0;
      continue;
    }
    if (d < best - 0.05) {
      best = d;
      stall = 0;
    } else if (++stall > 4000 / TICK_MS)
      throw new Error(
        `stuck at (${b.x.toFixed(1)}, ${b.y.toFixed(1)}, ${b.z.toFixed(1)}) on the way to waypoint ${i} (${tx}, ${tz})`,
      );
    const yaw = Math.atan2(-(tx - b.x), -(tz - b.z));
    stepBody(
      world,
      b,
      { forward: 1, strafe: 0, yaw, sprint: !opts.crouch, crouch: opts.crouch },
      TICK_MS,
    );
    lowest.y = Math.min(lowest.y, b.y);
    ticks++;
  }
  return { body: b, seconds: (ticks * TICK_MS) / 1000 };
}

/** A tunnel's centre line as waypoints (every few metres), optionally reversed. */
const along = (id: string, reverse = false): Array<[number, number]> => {
  const t = MINE_TUNNELS.find((x) => x.id === id)!;
  const pts = tunnelLine(t).map(([x, z]) => [x, z] as [number, number]);
  return reverse ? pts.reverse() : pts;
};

describe("Iron Peak Mines: walking", () => {
  it("walks from the quarry through the main rail tunnel to the main hall", () => {
    const b = stand(2636, -3525, 95);
    expect(b.y).toBeGreaterThan(85);
    const { body, seconds } = walk(b, [
      ...along("t1-q"),
      ...along("t1-east"),
      ...along("t1-mid"),
      ...along("t1-valley"),
      ...along("t1-west"),
      [985, -3705],
      ...along("t2"),
      [330, -3810],
    ]);
    // On the hall's floor, under 300 m of mountain, in the hall's sector.
    expect(body.y).toBeCloseTo(100, 0);
    expect(hf.heightAt(body.x, body.z)).toBeGreaterThan(250);
    expect(MINE_SECTORS[voidSector(islandMine(), body.x, body.y + 1, body.z)]).toBe("main-hall");
    expect(seconds).toBeLessThan(400);
  });

  it("walks from the junction by the flooded cave and the workshop out of exit B", () => {
    const b = stand(985, -3705, 96);
    const { body } = walk(b, [
      ...along("t3"),
      ...along("flooded"),
      ...along("t4"),
      [127, -3610],
      ...along("t6"),
      ...along("b-portal"),
      [-250, -3440],
    ]);
    // Out on the mountainside, on the terrain.
    expect(body.y).toBeCloseTo(hf.heightAt(body.x, body.z), 1);
  });

  it("climbs the incline to the upper mine and leaves by exit A", () => {
    const b = stand(985, -3705, 96);
    const { body } = walk(b, [
      [958, -3698],
      ...along("t7"),
      [570, -3636],
      ...along("t9"),
      ...along("a-portal"),
      [300, -3420],
    ]);
    expect(body.y).toBeCloseTo(hf.heightAt(body.x, body.z), 1);
    expect(body.y).toBeGreaterThan(120);
  });

  it("crawls through the collapse only crouched", () => {
    const route = along("collapsed");
    expect(() => walk(stand(360, -3797, 101), route)).toThrow(/stuck/);
    const { body } = walk(stand(360, -3797, 101), route, { crouch: true });
    expect(Math.hypot(body.x - 614, body.z + 3622)).toBeLessThan(3);
  });
});

describe("Iron Peak Mines: rock", () => {
  it("stops shots and sight at the rock, and lets them along a tunnel", () => {
    // Down T1 at head height: the curve's wall stops a long look, the tunnel lets a short one.
    const [x0, z0, y0] = tunnelLine(MINE_TUNNELS.find((t) => t.id === "t1-mid")!)[0]!;
    const [x1, z1, y1] = tunnelLine(MINE_TUNNELS.find((t) => t.id === "t1-mid")!)[3]!;
    const dx = x1 - x0,
      dy = y1 - y0,
      dz = z1 - z0;
    const l = Math.hypot(dx, dy, dz);
    expect(world.raycast(x0, y0 + 1.6, z0, dx, dy, dz, l)).toBeNull();
    const far = world.raycast(x0, y0 + 1.6, z0, dx, dy, dz, 400);
    expect(far).not.toBeNull();
    expect(far!.rock).toBe(true);
    // The hit is on the rock face: in rock just past it, in the void just before.
    const hx = x0 + (dx / l) * far!.distance,
      hy = y0 + 1.6 + (dy / l) * far!.distance,
      hz = z0 + (dz / l) * far!.distance;
    expect(inRock(islandMine(), hf, hx + (dx / l) * 0.05, hy, hz + (dz / l) * 0.05)).toBe(true);
    // Straight up from a tunnel: the roof, a few metres over the head.
    const up = world.raycast(x0, y0 + 1.6, z0, 0, 1, 0, 500);
    expect(up!.distance).toBeLessThan(6);
    // Down from the mountain above it: the terrain, not the tunnel.
    const g = hf.heightAt(x0, z0);
    const down = world.raycast(x0, g + 2, z0, 0, -1, 0, 500);
    expect(down!.distance).toBeCloseTo(2, 1);
  });

  it("keeps a body above the mine on the mountain and a body below in the tunnel", () => {
    const [x, z, y] = tunnelLine(MINE_TUNNELS.find((t) => t.id === "t1-valley")!)[5]!;
    const g = hf.heightAt(x, z);
    expect(world.supportAt(x, z, PLAYER_RADIUS, g + 0.35)).toBeCloseTo(g, 3);
    expect(world.supportAt(x, z, PLAYER_RADIUS, y + 0.35)).toBeCloseTo(y, 1);
    // A hull in the tunnel is free; pushed into its wall it is blocked.
    expect(world.blocked(x, y + 1e-4, z, 1.8, PLAYER_RADIUS)).toBe(false);
    expect(world.blocked(x + 6, y + 1e-4, z + 6, 1.8, PLAYER_RADIUS)).toBe(true);
  });
});
