/**
 * Vehicle audit (2026-12-08): which of the island's long roads an autopilot can drive flat out
 * without meeting anything (for the perf lab's high-speed run): the clear line (as the lab plans
 * it) driven for 30 s at the server's tick, from both ends.
 *   node scripts/br/map-audit/run.mjs vehicle-routes [kind]
 */
import { readFileSync } from "node:fs";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import type { CollisionData } from "@/lib/fps/br/static-world";
import {
  spawnVehicles,
  stepVehicle,
  spec,
  type Vehicle,
  type VehicleKind,
} from "@/lib/fps/br/vehicles";
import { WORLD_ASSETS, WORLD_HALF, type WorldMeta } from "@/lib/fps/br/world";
import { CELL_SIZE, CELLS, cellTrees, TREE_STRIDE } from "@/lib/fps/br/vegetation";
import { TICK_MS } from "@/lib/fps/simulation";

const buf = (p: string) => {
  const f = readFileSync(p);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8")) as WorldMeta;
const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
const hf = await decodeHeightfield(buf(`public${WORLD_ASSETS.height}`));
const cover = await decodeLandCover(buf(`public${WORLD_ASSETS.landcover}`));
const island = buildIsland(hf, cover, meta, collision);
const world = island.solid;
const parked = spawnVehicles(meta, world, 20261103, island.layout);
const kind = (process.argv[2] ?? "sedan") as VehicleKind;
type Pt = [number, number];
const yawTo = (dx: number, dz: number) => Math.atan2(-dx, -dz);
const len = (r: { points: Pt[] }) =>
  r.points
    .slice(1)
    .reduce((a, p, i) => a + Math.hypot(p[0] - r.points[i]![0], p[1] - r.points[i]![1]), 0);
function clearLine(points: Pt[], halfWidth: number, vehicles: Vehicle[]): Pt[] {
  const samples: Array<[number, number, number, number]> = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, az] = points[i]!,
      [bx, bz] = points[i + 1]!;
    const L = Math.hypot(bx - ax, bz - az);
    for (let d = 0; d < L; d += 1)
      samples.push([
        ax + ((bx - ax) * d) / L,
        az + ((bz - az) * d) / L,
        -(bz - az) / L,
        (bx - ax) / L,
      ]);
  }
  const free = (x: number, z: number) => {
    const g = hf.heightAt(x, z);
    if (world.blocked(x, g + 0.45, z, 1.3, halfWidth + 0.8)) return false;
    for (const v of vehicles) if (Math.hypot(v.x - x, v.z - z) < halfWidth + 2.6) return false;
    return true;
  };
  const OFFS = [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1, 2.8, -2.8];
  let last = 0;
  const offs = samples.map(([x, z, nx, nz]) => {
    const ok = OFFS.filter((o) => free(x + nx * o, z + nz * o));
    if (!ok.length) return last;
    last = ok.reduce((a, b) => (Math.abs(b - last) < Math.abs(a - last) ? b : a));
    return last;
  });
  const wide = offs.map((_, i) =>
    offs
      .slice(Math.max(0, i - 16), i + 17)
      .reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0),
  );
  return samples.map(([x, z, nx, nz], i) => {
    const near = wide.slice(Math.max(0, i - 6), i + 7);
    const o = near.reduce((a, b) => a + b, 0) / near.length;
    return [x + nx * o, z + nz * o] as Pt;
  });
}
function drive(path: Pt[], cruise: number, seconds: number) {
  const v: Vehicle = structuredClone(parked.find((c) => c.kind === kind)!);
  const [sx, sz] = path[0]!;
  Object.assign(v, {
    x: sx,
    z: sz,
    yaw: yawTo(path[5]![0] - sx, path[5]![1] - sz),
    speed: 0,
    pitch: 0,
    roll: 0,
    steer: 0,
    slip: 0,
    vy: 0,
    air: false,
    sus: 0,
  });
  v.y = world.supportAt(sx, sz, 0.3, hf.heightAt(sx, sz) + 1.5);
  const others = parked.filter((c) => c.id !== v.id && Math.hypot(c.x - sx, c.z - sz) < 5000);
  let crashes = 0,
    maxImpact = 0,
    dist = 0,
    px = v.x,
    pz = v.z,
    speedSum = 0,
    airTicks = 0;
  for (let tick = 0; tick < 30 * seconds; tick++) {
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    let best = 0,
      bestD = Infinity,
      bestT = 0;
    const lo = Math.max(0, Math.floor(dist) - 40),
      hi = Math.min(path.length - 1, Math.floor(dist) + 400);
    for (let i = lo; i < hi; i++) {
      const [ax, az] = path[i]!,
        [bx, bz] = path[i + 1]!;
      const dx = bx - ax,
        dz = bz - az,
        L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((v.x - ax) * dx + (v.z - az) * dz) / L2));
      const d = Math.hypot(ax + dx * t - v.x, az + dz * t - v.z);
      if (d < bestD) [bestD, best, bestT] = [d, i, t];
    }
    const ahead = Math.min(path.length - 1, best + Math.round(7 + Math.abs(v.speed) * 0.55));
    let bend = 0;
    for (let i = best + 1; i < Math.min(path.length - 1, best + 60); i++) {
      const a1 = Math.atan2(path[i]![1] - path[i - 1]![1], path[i]![0] - path[i - 1]![0]);
      const a2 = Math.atan2(path[i + 1]![1] - path[i]![1], path[i + 1]![0] - path[i]![0]);
      bend = Math.max(bend, Math.abs(Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1))));
    }
    void bestT;
    const [tx, tz] = path[ahead]!;
    const ox = tx - v.x,
      oz = tz - v.z;
    const err = Math.atan2(ox * Math.cos(v.yaw) - oz * Math.sin(v.yaw), ox * fx + oz * fz);
    const want = bend > 0.35 ? Math.min(cruise, 14) : cruise;
    const input = {
      forward: v.speed < want - 0.5 ? 1 : v.speed > want + 2.5 ? -1 : 0,
      strafe: err > 0.025 ? 1 : err < -0.025 ? -1 : 0,
    };
    const impact = stepVehicle(world, meta, v, input, TICK_MS, others);
    if (impact > 0) {
      crashes++;
      maxImpact = Math.max(maxImpact, impact);
    }
    if (v.air) airTicks++;
    dist += Math.hypot(v.x - px, v.z - pz);
    px = v.x;
    pz = v.z;
    speedSum += v.speed;
    if (best >= path.length - 3) break;
  }
  return {
    dist: Math.round(dist),
    crashes,
    maxImpact: +maxImpact.toFixed(1),
    meanSpeed: +(speedSum / (30 * seconds)).toFixed(1),
    airTicks,
  };
}
const roads = (meta as unknown as { roads: Array<{ points: Pt[] }> }).roads;
const towns: Record<string, Pt> = {
  downtown: [1300, 420],
  crossroads: [17, -1280],
  millhaven: [-2415, -1856],
  riverwood: [3152, 203],
  northstar: [-3229, -3568],
  bayview: [-4152, -1652],
  blackwater: [-385, 290],
  fishers: [-3703, 3076],
  ironpeaks: [-491, -4288],
  skyline: [1850, 900],
};
const veg = island.vegetation as unknown as Parameters<typeof cellTrees>[0];
const treesAt = (x: number, z: number) => {
  const ci = Math.floor((x + WORLD_HALF) / CELL_SIZE),
    cj = Math.floor((z + WORLD_HALF) / CELL_SIZE);
  if (ci < 0 || cj < 0 || ci >= CELLS || cj >= CELLS) return 0;
  return cellTrees(veg, ci, cj).length / TREE_STRIDE;
};
const minLen = Number(process.argv[3] ?? 600);
const cands = roads.map((r, i) => ({ i, r, L: len(r) })).filter((c) => c.L > minLen);
for (const c of cands) {
  const near = Object.entries(towns)
    .map(
      ([n, [x, z]]) =>
        [n, Math.min(...c.r.points.map((p) => Math.hypot(p[0] - x, p[1] - z)))] as const,
    )
    .sort((a, b) => a[1] - b[1])[0]!;
  const trees = c.r.points.reduce((a, p) => a + treesAt(p[0], p[1]), 0) / c.r.points.length;
  const hs = c.r.points.map((p) => hf.heightAt(p[0], p[1]));
  const rise = Math.max(...hs) - Math.min(...hs);
  for (const dir of [1, -1]) {
    const pts = dir === 1 ? c.r.points : [...c.r.points].reverse();
    const line = clearLine(pts, spec(kind).width / 2, parked);
    const res = drive(line, spec(kind).maxSpeed, 20);
    if (res.crashes === 0 && res.dist > 250)
      console.log(
        `road ${c.i} ${dir > 0 ? "fwd" : "rev"} L ${Math.round(c.L)} from ${pts[0]!.map(Math.round)} near ${near[0]} ${Math.round(near[1])} m trees/cell ${trees.toFixed(0)} rise ${rise.toFixed(0)} m: ${JSON.stringify(res)}`,
      );
  }
}
