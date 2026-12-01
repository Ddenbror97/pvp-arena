import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";
import { decodeHeightfield, type Heightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { stepBody, type BrBody } from "@/lib/fps/br/movement";
import { inRock, inVoid, S, SEG, voidSector } from "@/lib/fps/br/mine";
import {
  MINE_PORTALS,
  MINE_SECTORS,
  MINE_TUNNELS,
  islandMine,
  tunnelLine,
} from "@/lib/fps/br/mine-layout";
import type { CollisionData, StaticWorld } from "@/lib/fps/br/static-world";
import { C_SHAFT, MAIN_HALL_GALLERY, mineLadders } from "@/lib/fps/br/mine-structures";
import { ladders } from "@/lib/fps/br/ladders";
import { EYE_HEIGHT, PLAYER_RADIUS } from "@/lib/fps/map";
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
            thin.push(
              `${t.id} (${x.toFixed(0)}, ${z.toFixed(0)}) ${(ground - y - h).toFixed(1)} m`,
            );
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
      const s = m.segs[i * SEG + S.sector]!;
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
function walk(
  b: BrBody,
  route: Array<[number, number]>,
  opts: { crouch?: boolean; reach?: number } = {},
) {
  const reach = opts.reach ?? 1.2;
  let i = 0,
    ticks = 0,
    best = Infinity,
    stall = 0;
  const lowest = { y: b.y };
  while (i < route.length) {
    const [tx, tz] = route[i]!;
    const d = Math.hypot(tx - b.x, tz - b.z);
    if (d < reach) {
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
  // Come to rest (a waypoint is reached on the move: a step down may still be under way).
  for (let k = 0; k < 30; k++) stepBody(world, b, { forward: 0, strafe: 0, yaw: 0 }, TICK_MS);
  return { body: b, seconds: (ticks * TICK_MS) / 1000 };
}

/** A tunnel's centre line as waypoints (every few metres), optionally reversed. */
const along = (id: string, reverse = false, off = 0): Array<[number, number]> => {
  const t = MINE_TUNNELS.find((x) => x.id === id)!;
  const line = tunnelLine(t);
  // (`off`: that far left of the line, past the carts left on the rails.)
  const pts = line.map(([x, z], i) => {
    const a = line[Math.max(0, i - 1)]!,
      b = line[Math.min(line.length - 1, i + 1)]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [x - ((b[1] - a[1]) / l) * off, z + ((b[0] - a[0]) / l) * off] as [number, number];
  });
  return reverse ? pts.reverse() : pts;
};

describe("Iron Peak Mines: walking", () => {
  it("walks from the quarry through the main rail tunnel to the main hall", () => {
    const b = stand(2636, -3525, 95);
    expect(b.y).toBeGreaterThan(85);
    const { body, seconds } = walk(b, [
      [2614, -3525],
      [2606, -3525],
      ...along("t1-q").slice(3),
      ...along("t1-east", false, 2),
      ...along("t1-mid", false, 2),
      ...along("t1-valley", false, 2),
      ...along("t1-west", false, 2),
      [985, -3705],
      ...along("t2", false, -1.6),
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
    // Sideways from the line: the wall, a little over the tunnel's half width away.
    const sx = -dz / l,
      sz = dx / l;
    const far = world.raycast(x0, y0 + 1.6, z0, sx, 0, sz, 400);
    expect(far).not.toBeNull();
    expect(far!.rock).toBe(true);
    expect(far!.distance).toBeGreaterThan(3.3);
    expect(far!.distance).toBeLessThan(4.2);
    // The hit is on the rock face: in rock just past it, in the void just before.
    const hx = x0 + sx * far!.distance,
      hy = y0 + 1.6,
      hz = z0 + sz * far!.distance;
    expect(inRock(islandMine(), hf, hx + sx * 0.05, hy, hz + sz * 0.05)).toBe(true);
    expect(inRock(islandMine(), hf, hx - sx * 0.05, hy, hz - sz * 0.05)).toBe(false);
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

describe("Iron Peak Mines: built parts", () => {
  /** Up the main hall's switchback stair from the floor to the gallery. */
  const hallStair: Array<[number, number]> = [
    [315, -3800.6],
    [317.6, -3800.6],
    [328.2, -3800.6],
    [329.7, -3800.6],
    [329.7, -3803.4],
    [328.3, -3803.4],
    [318.2, -3803.4],
    [317, -3803.4],
    [317, -3800],
    [306, -3800],
  ];

  it("climbs the main hall's stair to the gallery and leaves by T10, T11 and exit C", () => {
    const b = stand(330, -3812, 101);
    const flights: Array<[number, number]> = [];
    // The service shaft: flights along x, south lane first, landings at the ends, an odd count.
    const { x, z, floor } = C_SHAFT;
    const top = hf.heightAt(x, z + 2.6);
    const total = Math.ceil((top - floor) / 0.2 - 1e-6);
    const n = [12, 11, 13, 10, 14].find((k) => Math.ceil(total / k) % 2 === 1)!;
    let y = floor;
    for (let k = 0; y + 1e-6 < top; k++) {
      const east = k % 2 === 0;
      const lane = east ? z + 0.55 : z - 0.55;
      const run = (n * 0.3) / 2;
      const steps = Math.min(n, Math.ceil((top - y) / 0.2 - 1e-6));
      const from = east ? x + run - 0.05 : x - run + 0.05;
      const to = from + (east ? -1 : 1) * (steps * 0.3 - 0.1);
      flights.push([from, lane], [to, lane]);
      y += steps * 0.2;
      if (y + 1e-6 < top) {
        const land = east ? x - run - 0.45 : x + run + 0.45;
        flights.push([land, lane], [land, east ? z - 0.55 : z + 0.55]);
      }
    }
    walk(b, hallStair, { reach: 0.35 });
    expect(b.y).toBeCloseTo(MAIN_HALL_GALLERY, 1);
    walk(b, [[298, -3808], ...along("t10"), [-57, -3719], ...along("t11")]);
    expect(b.y).toBeCloseTo(143, 0);
    walk(b, [[x + 2.25, z + 0.55], ...flights], { reach: 0.35 });
    walk(b, [
      [x, z + 2.4],
      [x, z + 4],
      [x, z + 11],
    ]);
    // Out on the mountainside by the headhouse, past the steps down from its door.
    expect(b.y).toBeCloseTo(hf.heightAt(b.x, b.z), 1);
    expect(b.y).toBeGreaterThan(155);
  });

  it("comes down from the upper mine by T8 to the gallery and the stair to the floor", () => {
    const b = stand(560, -3640, 131);
    walk(b, [...along("t8", true), [340, -3797], [318, -3797]]);
    expect(b.y).toBeCloseTo(MAIN_HALL_GALLERY, 1);
    walk(b, [...hallStair].reverse(), { reach: 0.35 });
    walk(b, [[330, -3812]]);
    expect(b.y).toBeCloseTo(100, 1);
  });

  it("has the old shaft's ladder from the flooded cave's floor to the upper mine's", () => {
    const l = ladders(hf).at(-1)!;
    expect(mineLadders()).toHaveLength(1);
    expect(l.bottom).toBe(92);
    expect(world.supportAt(l.x, l.z + 0.27, 0.2, l.bottom + 0.35)).toBeCloseTo(l.bottom, 0);
    expect(world.supportAt(l.exit.x, l.exit.z, PLAYER_RADIUS, l.top + 0.35)).toBeCloseTo(l.top, 3);
    // The hole is railed round (a body cannot walk into it but at the ladder).
    expect(world.blocked(607, 130 + 1e-4, -3623 + 2.3, 1.8, PLAYER_RADIUS)).toBe(true);
  });

  it("slides a body along a drift's wall at a slant, and round the sets' legs, without a hitch", () => {
    // (Mine collision audit 2026-11-30: the per-axis moves took a body along x one tick and
    // along z the next on a wall at a slant, T5; a set's leg stopped a body sliding along the
    // wall for a tick or two, the collapsed drift.)
    const runs: Array<[number, number, number, number, boolean]> = [
      // x, z, yaw, the feet's guess, sprint
      [308.4952, -3772.4269, 1.574, 100.7443, true],
      [563.714, -3672.6646, 1.312, 95.1417, false],
      [392.148, -3783.267, 1.312, 99.6004, false],
    ];
    for (const [x, z, yaw, y, sprint] of runs) {
      const b = stand(x, z, y + 1);
      const steps: Array<[number, number]> = [];
      for (let i = 0; i < 56; i++) {
        const x0 = b.x,
          z0 = b.z;
        stepBody(world, b, { forward: 1, strafe: 0, yaw, sprint }, TICK_MS);
        steps.push([b.x - x0, b.z - z0]);
      }
      const lengths = steps.map(([a, c]) => Math.hypot(a, c));
      const pace = Math.max(...lengths);
      // Never under half the pace for a tick (a snag), past the first few.
      expect(Math.min(...lengths.slice(3)), `${x}, ${z}`).toBeGreaterThan(pace * 0.5);
      // No zig-zag: each tick within 30° of the last.
      for (let i = 4; i < steps.length; i++) {
        const [a, c] = steps[i]!,
          [p, q] = steps[i - 1]!;
        const cos = (a * p + c * q) / (Math.hypot(a, c) * Math.hypot(p, q));
        expect(cos, `${x}, ${z} at ${i}`).toBeGreaterThan(Math.cos(Math.PI / 6));
      }
    }
  });

  it("stops every shot at the rock, slivers between two voids too", () => {
    // (A 0.2 m march went through rock thinner than its step where two voids' walls nearly
    // meet: the junction, the main hall's end, the quarry's mouth.)
    const m = islandMine();
    let seed = 7;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let shots = 0;
    for (let n = 0; n < 4000 && shots < 1500; n++) {
      const o = Math.floor(rand() * m.count) * SEG;
      const t = rand();
      const x = m.segs[o + S.ax]! + (m.segs[o + S.bx]! - m.segs[o + S.ax]!) * t,
        z = m.segs[o + S.az]! + (m.segs[o + S.bz]! - m.segs[o + S.az]!) * t,
        y = m.segs[o + S.ya]! + (m.segs[o + S.yb]! - m.segs[o + S.ya]!) * t + 1.5;
      if (inRock(m, hf, x, y, z) || y > hf.heightAt(x, z)) continue;
      const a = rand() * Math.PI * 2,
        e = (rand() - 0.4) * 1.2;
      const dx = Math.cos(a) * Math.cos(e),
        dy = Math.sin(e),
        dz = Math.sin(a) * Math.cos(e);
      const hit = world.raycast(x, y, z, dx, dy, dz, 40);
      const end = hit ? hit.distance : 40;
      shots++;
      // Every 2.5 cm up to the hit: no rock before it (a hair's breadth at the hit itself).
      for (let s = 0.025; s < end - 0.03; s += 0.025)
        expect(inRock(m, hf, x + dx * s, y + dy * s, z + dz * s), `${x}, ${y}, ${z} at ${s}`).toBe(
          false,
        );
    }
    expect(shots).toBe(1500);
    // The sliver at the junction's east end (a shot from the audit's sweep went 15 m through
    // it): stopped at it.
    const [dx, dy, dz] = [0.03, 0.42, -0.91];
    const l = Math.hypot(dx, dy, dz);
    const hit = world.raycast(1003.5, 96.5, -3693.6, dx / l, dy / l, dz / l, 40);
    expect(hit!.distance).toBeLessThan(4.7);
  });

  it("never lets a body into a rock edge between two voids (the junction's east end)", () => {
    // (Mine collision audit 2026-11-30: the hull was tested at its corners and centre only; the
    // edge where the maintenance way meets the junction's round end slipped in between them, a
    // sprint along the wall stood the body a few centimetres into it and jammed it there.)
    // (More than 1 cm in: the rock test follows the hull's sides to a few millimetres.)
    const inside = (b: BrBody) =>
      world.blocked(b.x, b.y + 0.36, b.z, EYE_HEIGHT + 0.2 - 0.36, PLAYER_RADIUS - 0.01);
    for (const [x, z, yaw] of [
      [1002.29, -3714.21, 5.763],
      [999.4, -3698.7, 0.8],
      [1001.9, -3699.0, 2.4],
      [1001.6, -3701.5, 3.9],
    ] as const)
      for (let k = 0; k < 24; k++) {
        const b = stand(x, z, 95.5);
        const heading = yaw + (k * Math.PI) / 12;
        for (let i = 0; i < 45; i++) {
          stepBody(world, b, { forward: 1, strafe: 0, yaw: heading, sprint: true }, TICK_MS);
          expect(inside(b), `${x}, ${z} at ${heading.toFixed(2)}, tick ${i}`).toBe(false);
        }
      }
  });

  it("has no ledge in its floors where voids meet (a step a body takes in one tick)", async () => {
    // (Mine collision audit 2026-11-30: a tunnel climbing into a room left its own floor as a
    // groove along its sides through the room's round end, up to 0.96 m deep at the upper
    // mine and 0.98 m where T10 meets the ventilation room; a bend of an incline left a pit as
    // deep as the slope's change times the width.)
    const { floorAt, mineGround } = await import("@/lib/fps/br/mine");
    const m = islandMine();
    const G = 0.5;
    const ledges: string[] = [];
    for (let s = 0; s < m.count; s++) {
      const o = s * SEG;
      const len = m.segs[o + S.len]!;
      if (len < 0.1) continue;
      const w = Math.max(m.segs[o + S.wa]!, m.segs[o + S.wb]!);
      const ux = m.segs[o + S.ux]!,
        uz = m.segs[o + S.uz]!;
      // (An incline rises by its slope over a grid step: a ledge is a step beyond the
      // steepest floor here, its own or its neighbours'.)
      const slope = Math.max(
        Math.abs((m.segs[o + S.yb]! - m.segs[o + S.ya]!) / len),
        Math.abs(m.segs[o + S.sa]!),
        Math.abs(m.segs[o + S.sb]!),
      );
      const most = 0.12 + slope * G;
      const at = (d: number, a: number) =>
        [m.segs[o + S.ax]! + ux * d - uz * a, m.segs[o + S.az]! + uz * d + ux * a] as const;
      // (A void floor only: at a portal's mouth the terrain meets the floor at its own slope.)
      const floorOf = (x: number, z: number, maxY: number) => {
        const g = mineGround(m, hf, x, z, maxY);
        return Math.abs(g - hf.heightAt(x, z)) < 1e-6 ? NaN : g;
      };
      // (The round ends too: a drift climbing into a room's end left a trench in its floor.)
      const e = w - PLAYER_RADIUS - 0.1;
      for (let d = -e; d + G < len + e; d += G)
        for (let a = -e; a + G <= e; a += G) {
          if (d < 0 ? Math.hypot(d, a) > e : d + G > len ? Math.hypot(d + G - len, a) > e : false)
            continue;
          const [x, z] = at(d, a);
          const floor = floorAt(m.segs, o, d / len, x, z);
          const here = floorOf(x, z, floor + 0.6);
          if (!(Math.abs(here - floor) < 1)) continue;
          for (const [x2, z2] of [at(d + G, a), at(d, a + G)]) {
            const there = floorOf(x2, z2, floor + 0.6);
            if (Math.abs(there - floor) < 1 && Math.abs(there - here) > most)
              ledges.push(`${(there - here).toFixed(2)} m at ${x.toFixed(1)}, ${z.toFixed(1)}`);
          }
        }
    }
    expect(ledges.slice(0, 10)).toEqual([]);
  });

  it("never sends a body pressed into the rock up through the mountain", () => {
    // (Its centre a little into the rock at the mine's edge: its ground was the mountain's top
    // over it, and the next step took it there, 130 m up.)
    const t = MINE_TUNNELS.find((x) => x.id === "t1-mid")!;
    const line = tunnelLine(t);
    for (const i of [3, 20, 40]) {
      const [x, z, floor, w] = line[i]!;
      const [nx, nz] = [line[i + 1]![1] - z, x - line[i + 1]![0]];
      const l = Math.hypot(nx, nz);
      for (const into of [0.03, 0.1, 0.2]) {
        const px = x + (nx / l) * (w + into),
          pz = z + (nz / l) * (w + into);
        const y = world.supportAt(px, pz, PLAYER_RADIUS, floor + 0.35);
        expect(Math.abs(y - floor)).toBeLessThan(0.3);
        const b: BrBody = { x: px, y: floor, z: pz, velocityY: 0, grounded: true, crouched: false };
        for (let k = 0; k < 20; k++)
          stepBody(world, b, { forward: 1, strafe: 0, yaw: k * 0.7, sprint: true }, TICK_MS);
        expect(b.y).toBeLessThan(floor + 1);
        expect(b.y).toBeGreaterThan(floor - 1);
      }
    }
  });

  it("lands a body jumping in at a portal on the floor, never through the rock", () => {
    // (Mine collision audit 2026-11-30: the terrain at the quarry's mouth lies a few centimetres
    // under the drift's floor; a jump in came down under the floor there and fell on through
    // the rock, as far as the sweep went.)
    for (const p of MINE_PORTALS.filter((q) => q.id !== "C")) {
      const [dx, dz] = p.dir;
      for (const off of [-1.2, 0, 1.2]) {
        const sx = p.x - dx * 25 - dz * off,
          sz = p.z - dz * 25 + dx * off;
        const b = stand(sx, sz, hf.heightAt(sx, sz) + 2);
        const yaw = Math.atan2(-dx, -dz);
        let lowest = Infinity;
        for (let i = 0; i < 300; i++) {
          stepBody(
            world,
            b,
            { forward: 1, strafe: 0, yaw, sprint: true, jump: i % 30 === 5 },
            TICK_MS,
          );
          // Past the mouth: never under the drift's floor.
          if ((b.x - p.x) * dx + (b.z - p.z) * dz > 1) lowest = Math.min(lowest, b.y - p.floor);
        }
        expect(lowest, `${p.id} at ${off}`).toBeGreaterThan(-1);
      }
    }
  });

  it("holds a body on the old shaft's collar until its whole footprint is over the hole", () => {
    // (Its centre past the hole's edge, the rest of it on the floor: it stands, as on a box's
    // edge. It fell as its centre passed the edge, its side in the rock round the hole.)
    const l = mineLadders()[0]!;
    const cx = l.x,
      cz = l.z - 0.2 + 1.8;
    for (const a of [0.3, 1.2, 2.5, 4]) {
      const r = 1.8 - 0.15;
      const x = cx + Math.cos(a) * r,
        z = cz + Math.sin(a) * r;
      expect(world.supportAt(x, z, PLAYER_RADIUS, 130.35)).toBeCloseTo(130, 3);
      // Over the hole by the whole footprint: down it goes.
      const x2 = cx + Math.cos(a) * 1.2,
        z2 = cz + Math.sin(a) * 1.2;
      expect(world.supportAt(x2, z2, PLAYER_RADIUS, 130.35)).toBeLessThan(100);
    }
  });

  it("lets a body between the portals' bollards and no vehicle", () => {
    for (const p of MINE_PORTALS.filter((q) => q.id !== "C")) {
      const [dx, dz] = p.dir;
      const cx = p.x + dx * 4,
        cz = p.z + dz * 4;
      let free = 0;
      for (let s = -p.width / 2 + 0.7; s <= p.width / 2 - 0.7; s += 0.05) {
        const x = cx - dz * s,
          z = cz + dx * s;
        const y = world.supportAt(x, z, 0.3, p.floor + 0.5);
        // A bike's hull (half width 0.7) never fits; a body's fits in each gap.
        expect(world.blocked(x, y + 0.35, z, 1, 0.7)).toBe(true);
        if (!world.blocked(x, y + 1e-4, z, 1.8, PLAYER_RADIUS)) free++;
      }
      expect(free).toBeGreaterThan(3);
    }
  });
});

describe("Iron Peak Mines: visibility sectors", () => {
  it("connects every sector, by openings, to a way out", async () => {
    const { mineSectorGraph } = await import("@/lib/fps/br/mine-sectors");
    const t0 = performance.now();
    const g = mineSectorGraph(islandMine());
    expect(performance.now() - t0).toBeLessThan(400);
    // From the open sectors, every sector is reached through the openings.
    const seen = new Set<number>(g.open);
    const queue = [...g.open];
    while (queue.length) {
      const s = queue.pop()!;
      for (const o of g.bySector[s]!) {
        const t = o.a === s ? o.b : o.a;
        if (!seen.has(t)) {
          seen.add(t);
          queue.push(t);
        }
      }
    }
    expect([...MINE_SECTORS].filter((_, i) => !seen.has(i))).toEqual([]);
    // No opening between the levels where they only pass over each other (T4 under T9).
    const t4 = MINE_SECTORS.indexOf("t4"),
      t9 = MINE_SECTORS.indexOf("t9");
    expect(g.openings.some((o) => (o.a === t4 && o.b === t9) || (o.a === t9 && o.b === t4))).toBe(
      false,
    );
  });

  it("opens every place two sectors meet: standing there, the other is drawn", async () => {
    // (The gap capture at the personnel room: T10 meets both the personnel and the storage
    // rooms, one sector; one opening a pair of sectors left the personnel room undrawn.)
    const { mineSectorGraph } = await import("@/lib/fps/br/mine-sectors");
    const m = islandMine();
    const g = mineSectorGraph(m);
    const segs = m.segs;
    const missing = new Set<string>();
    for (let i = 0; i < m.count; i++) {
      const o = i * SEG;
      const len = Math.max(segs[o + S.len]!, 0.01);
      for (let d = 0; d <= len; d += 1) {
        const t = d / len;
        const x = segs[o + S.ax]! + (segs[o + S.bx]! - segs[o + S.ax]!) * t,
          z = segs[o + S.az]! + (segs[o + S.bz]! - segs[o + S.az]!) * t,
          y = segs[o + S.ya]! + (segs[o + S.yb]! - segs[o + S.ya]!) * t + 1.6;
        const here = voidSector(m, x, y, z);
        if (here < 0) continue;
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          for (const r of [1.5, 3]) {
            const px = x + Math.cos(a) * r,
              pz = z + Math.sin(a) * r;
            const there = voidSector(m, px, y, pz);
            if (there < 0 || there === here) continue;
            // In plain sight (no rock between).
            let clear = true;
            for (let f = 0.2; f < 1; f += 0.2)
              if (!inVoid(m, x + (px - x) * f, y, z + (pz - z) * f)) clear = false;
            if (!clear) continue;
            const ok = g.bySector[here]!.some(
              (q) =>
                (q.a === there || q.b === there) && Math.hypot(q.x - x, q.y - y, q.z - z) < q.r + 6,
            );
            if (!ok)
              missing.add(
                `${MINE_SECTORS[here]}→${MINE_SECTORS[there]} at ${x.toFixed(0)},${z.toFixed(0)}`,
              );
          }
        }
      }
    }
    expect([...missing]).toEqual([]);
  });
});

describe("Iron Peak Mines: props", () => {
  it("stand on the floor in the mine (or on the ground past a portal), none in the rock", async () => {
    const { mineProps, MINE_MODEL_SIZE } = await import("@/lib/fps/br/mine-props");
    const m = islandMine();
    const props = mineProps((x, z) => hf.heightAt(x, z));
    expect(props.length).toBeGreaterThan(90);
    const bad: string[] = [];
    for (const p of props) {
      const outside = p.y > hf.heightAt(p.x, p.z) - 0.3;
      const floor = outside ? hf.heightAt(p.x, p.z) : world.supportAt(p.x, p.z, 0.05, p.y + 0.2);
      // Wall-hung ones (a phone, a fuse box) sit over the floor on purpose.
      const hung = p.y - floor > 0.5;
      if (!hung && Math.abs(p.y - floor) > 0.06)
        bad.push(`${p.model} floats/sinks ${(p.y - floor).toFixed(2)}`);
      if (!outside && !inVoid(m, p.x, p.y + 0.3, p.z)) bad.push(`${p.model} in rock`);
      // Its footprint's corners in the mine too (not through a wall).
      const [sx, , sz] = MINE_MODEL_SIZE[p.model]!;
      // (Rock, rubble and debris are meant to be part buried in the walls.)
      if (!outside && !/rock|rubble|planks|slab/.test(p.model))
        for (const [a, b] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ]) {
          const lx = (a! * sx) / 2,
            lz = (b! * sz) / 2;
          const x = p.x + lx * Math.cos(p.yaw) + lz * Math.sin(p.yaw),
            z = p.z - lx * Math.sin(p.yaw) + lz * Math.cos(p.yaw);
          if (!inVoid(m, x, p.y + 0.3, z) && p.y + 0.3 < hf.heightAt(x, z))
            bad.push(`${p.model} at (${p.x.toFixed(1)}, ${p.z.toFixed(1)}) corner in rock`);
        }
    }
    expect(bad).toEqual([]);
  });
});

describe("Iron Peak Mines: loot", () => {
  it("lies on the mine's floors and decks, clear of the props and the water", async () => {
    const { mineLootSpots, mineProps, MINE_MODEL_SIZE } = await import("@/lib/fps/br/mine-props");
    const { MINE_WATER } = await import("@/lib/fps/br/mine-surface");
    const m = islandMine();
    const spots = mineLootSpots();
    expect(spots.length).toBeGreaterThan(50);
    const props = mineProps((x, z) => hf.heightAt(x, z));
    const bad: string[] = [];
    for (const s of spots) {
      const at = `${s.room} (${s.x.toFixed(1)}, ${s.y.toFixed(1)}, ${s.z.toFixed(1)})`;
      if (!inVoid(m, s.x, s.y + 0.3, s.z)) bad.push(`${at} in rock`);
      if (s.y + 0.3 > hf.heightAt(s.x, s.z)) bad.push(`${at} out under the sky`);
      const floor = world.supportAt(s.x, s.z, 0.15, s.y + 0.4);
      if (Math.abs(floor - s.y) > 0.25) bad.push(`${at} floor ${floor.toFixed(2)}`);
      if (world.blocked(s.x, floor + 0.05, s.z, 0.4, 0.15)) bad.push(`${at} blocked`);
      if (floor < MINE_WATER.level + 0.05 && voidSector(m, s.x, s.y + 0.3, s.z) === 10)
        bad.push(`${at} under the water`);
      // Clear of every prop (the decorative ones too: nothing lies inside a pile of rubble).
      for (const p of props) {
        const [sx, sy, sz] = MINE_MODEL_SIZE[p.model]!;
        if (s.y > p.y + sy || s.y + 1 < p.y) continue;
        const dx = s.x - p.x,
          dz = s.z - p.z;
        const lx = dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw),
          lz = dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw);
        if (Math.abs(lx) < sx / 2 + 0.35 && Math.abs(lz) < sz / 2 + 0.35)
          bad.push(`${at} in ${p.model}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("is shot past the gallery's railing, which a body can't pass", () => {
    // Over the main hall from the gallery: down through the railing (z -3798.6) to the floor.
    const g = MAIN_HALL_GALLERY;
    expect(world.blocked(338, g + 0.05, -3798.6, 1.8, PLAYER_RADIUS)).toBe(true);
    const hit = world.raycast(338, g + 0.5, -3797.5, 0, -0.35, -1, 30);
    // Past the railing (1.1 m out) to the hall's floor beyond it.
    expect(hit && hit.distance).toBeGreaterThan(3);
  });

  it("dropped by a player stays on the floor or the deck they stood on", async () => {
    const { layDown } = await import("@/lib/fps/br/actions");
    const { LootWorld } = await import("@/lib/fps/br/loot-world");
    type F = Parameters<typeof layDown>[2];
    const drops = [
      { item: "ammo-rifle" as const, qty: 30 },
      { item: "bandage" as const, qty: 2 },
      { item: "ammo-9mm" as const, qty: 30 },
    ];
    // The main hall's floor, its gallery right over it, the upper mine, a drift (T10).
    for (const [x, y, z] of [
      [338, 100, -3797],
      [338, MAIN_HALL_GALLERY, -3797],
      [570, 130, -3635],
      [150, 122, -3758],
    ] as const) {
      const loot = new LootWorld();
      layDown(loot, world, { seat: 3, body: { x, y, z } } as unknown as F, drops);
      expect(loot.items.size).toBe(drops.length);
      for (const i of loot.items.values()) {
        expect(Math.abs(i.y - y), `${i.item} at ${x},${y},${z}: ${i.y}`).toBeLessThan(0.3);
        expect(inVoid(islandMine(), i.x, i.y + 0.3, i.z)).toBe(true);
      }
    }
  });

  it("is worth the trip, not a better landing than a town: ≈ 30 finds, the best deep in", async () => {
    const { rollLoot } = await import("@/lib/fps/br/loot");
    const { ITEMS } = await import("@/lib/fps/br/items");
    const { mineLootSpots } = await import("@/lib/fps/br/mine-props");
    const m = islandMine();
    const deep = mineLootSpots().filter((s) => s.tier === 3);
    let total = 0,
      deepRare = 0,
      deepAll = 0,
      shallowRare = 0,
      shallowAll = 0;
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
    for (const seed of seeds) {
      // No layout: only the caches the island adds (the summit perches and the mine).
      const items = rollLoot(seed, [], collision, world, meta).filter(
        (i) => i.y + 0.3 < hf.heightAt(i.x, i.z) && inVoid(m, i.x, i.y + 0.3, i.z),
      );
      total += items.length;
      for (const i of items) {
        if (i.item.startsWith("ammo-")) continue;
        const rare = ITEMS[i.item].rarity === "rare" || ITEMS[i.item].rarity === "epic";
        if (deep.some((s) => Math.hypot(s.x - i.x, s.z - i.z) < 0.1)) {
          deepAll++;
          if (rare) deepRare++;
        } else {
          shallowAll++;
          if (rare) shallowRare++;
        }
      }
      // Same seed, same loot.
      expect(rollLoot(seed, [], collision, world, meta).length).toBe(
        rollLoot(seed, [], collision, world, meta).length,
      );
    }
    const perMatch = total / seeds.length;
    console.log(
      JSON.stringify({
        perMatch,
        deepRare: deepRare / deepAll,
        shallowRare: shallowRare / shallowAll,
      }),
    );
    expect(perMatch).toBeGreaterThan(20);
    expect(perMatch).toBeLessThan(55);
    expect(deepRare / deepAll).toBeGreaterThan(shallowRare / shallowAll);
  });
});

describe("Iron Peak Mines: signs", () => {
  it("hang in the tunnels (or stand in the rooms) over heads, every way and room named", async () => {
    const { mineSigns, signArrow, SIGN_W, SIGN_H } = await import("@/lib/fps/br/mine-signs");
    const m = islandMine();
    const signs = mineSigns();
    expect(signs.length).toBeGreaterThan(15);
    const bad: string[] = [];
    for (const s of signs) {
      const name = s.fwd?.title ?? s.back?.title;
      // The board's corners in the mine (not in the rock), its bottom over a head.
      const rx = -s.uz,
        rz = s.ux;
      for (const a of [-1, 1])
        for (const b of [-1, 1]) {
          const x = s.x + (rx * a * SIGN_W) / 2,
            y = s.y + (b * SIGN_H) / 2,
            z = s.z + (rz * a * SIGN_W) / 2;
          if (!inVoid(m, x, y, z)) bad.push(`${name}: corner in rock`);
        }
      if (s.y - SIGN_H / 2 - s.floor < 2.05) bad.push(`${name}: too low`);
      if (s.roof !== null && s.y + SIGN_H / 2 > s.roof - 0.2) bad.push(`${name}: in the roof`);
    }
    expect(bad).toEqual([]);
    // Both levels' rooms are named (L1-…, L2-…) and every exit is signed.
    const titles = signs
      .flatMap((s) => [s.fwd?.title, s.back?.title])
      .filter(Boolean)
      .join(" | ");
    for (const want of ["L1-", "L2-", "EXIT Q", "EXIT A", "EXIT B", "EXIT C"])
      expect(titles).toContain(want);
    // The arrow points the reader's way: ahead, or left/right as they face.
    const face = { title: "X", tone: "way" as const, to: [10, 0] as [number, number] };
    expect(signArrow(face, 0, 0, 1, 0)).toBe("up");
    // Facing −z (north on the map), +x is on the right.
    expect(signArrow(face, 0, 0, 0, -1)).toBe("right");
    expect(signArrow(face, 0, 0, 0, 1)).toBe("left");
  });
});

describe("Iron Peak Mines: exit C's headhouse", () => {
  it("has its room at the deck the stairs come up to", async () => {
    const { C_DECK } = await import("@/lib/fps/br/mine-layout");
    const { mineParts } = await import("@/lib/fps/br/mine-structures");
    const ground = (x: number, z: number) => hf.heightAt(x, z);
    // The top deck's grating (its top is the deck) over the collar's south half.
    const deck = mineParts(ground).find(
      (p) =>
        p.finish === "grating" &&
        Math.abs(p.box[0] - (C_SHAFT.x - 3.3)) < 1e-6 &&
        Math.abs(p.box[2] - (C_SHAFT.z + 1.05)) < 1e-6,
    );
    expect(deck).toBeDefined();
    expect(deck!.box[4]).toBeCloseTo(C_DECK, 6);
    // Standing anywhere on the house's floor round the well: on that floor, not the slope.
    const m = world.mine!;
    for (const [dx, dz] of [
      [0, -4],
      [-4, 0],
      [4, 0],
      [0, 4],
    ] as const)
      expect(inVoid(m, C_SHAFT.x + dx, C_DECK + 1, C_SHAFT.z + dz)).toBe(true);
  });
});

describe("Iron Peak Mines: the exits' retaining walls", () => {
  it("can't be walked through from the slope (owner: 'should not be walk through-able')", () => {
    for (const p of MINE_PORTALS) {
      if (p.id === "C") continue;
      const [dx, dz] = p.dir,
        ax = -dz,
        az = dx,
        half = p.width / 2;
      let tried = 0;
      for (const t of [-1, 1, 3, 6, 9, 12, 15, 18]) {
        for (const side of [-1, 1]) {
          // From the ground 2.5 m out past the wall's outer face, walking (and sprinting)
          // straight at the cutting.
          const s = side * (half + 1.6 + 2.5);
          const x = p.x + ax * s + dx * t,
            z = p.z + az * s + dz * t;
          const g = hf.heightAt(x, z);
          if (g < p.floor + 1.2) continue;
          // Facing the axis: forward is (−sin yaw, −cos yaw).
          const yaw = Math.atan2(ax * side, az * side);
          for (const sprint of [false, true]) {
            const b = stand(x, z, g + 0.5);
            tried++;
            for (let i = 0; i < 150; i++)
              stepBody(world, b, { forward: 1, strafe: 0, yaw, sprint }, TICK_MS);
            const across = (b.x - p.x) * ax + (b.z - p.z) * az;
            expect(Math.abs(across), `${p.id} t ${t} side ${side}`).toBeGreaterThan(half + 1.5);
          }
        }
      }
      expect(tried, p.id).toBeGreaterThan(0);
    }
  });
});
