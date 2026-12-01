/**
 * Iron Peak Mines' server cost (owner's spec §14: "server collision processing"): the shared
 * collision's queries over and under the mountain, with the mine and without it (the same
 * island, `world.mine` cleared: what the island cost before the mine), and bodies walking in
 * the mine against bodies walking on open ground. Node, no browser:
 *
 *   npx tsx scripts/br/mine-bench.mts
 *
 * Prints one JSON line (the report's figures).
 */
import { readFileSync } from "node:fs";
import { decodeHeightfield } from "../../src/lib/fps/br/heightfield";
import { buildIsland } from "../../src/lib/fps/br/island";
import { decodeLandCover } from "../../src/lib/fps/br/landcover";
import { inVoid, S, SEG, type MineVoids } from "../../src/lib/fps/br/mine";
import { stepBody, type BrBody } from "../../src/lib/fps/br/movement";
import type { CollisionData } from "../../src/lib/fps/br/static-world";
import { WORLD_ASSETS, type WorldMeta } from "../../src/lib/fps/br/world";
import { PLAYER_RADIUS } from "../../src/lib/fps/map";
import { TICK_MS } from "../../src/lib/fps/simulation";

const buffer = (path: string) => {
  const f = readFileSync(path);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8")) as WorldMeta;
const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
const hf = await decodeHeightfield(buffer(`public${WORLD_ASSETS.height}`));
const cover = await decodeLandCover(buffer(`public${WORLD_ASSETS.landcover}`));
const t0 = performance.now();
const island = buildIsland(hf, cover, meta, collision);
const buildMs = performance.now() - t0;
const world = island.solid;
const mine = world.mine as MineVoids;

/** Seeded random (mulberry32). */
let seed = 0x9e3779b9;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Points over the mountain (on the terrain, the mine under it) and in the mine's tunnels. */
const surface: Array<[number, number, number]> = [];
while (surface.length < 4000) {
  const x = -350 + rnd() * 3000,
    z = -3900 + rnd() * 500;
  surface.push([x, hf.heightAt(x, z) + 1.6, z]);
}
const under: Array<[number, number, number]> = [];
while (under.length < 4000) {
  const i = Math.floor(rnd() * mine.count) * SEG;
  const t = rnd();
  const x = mine.segs[i + S.ax]! + (mine.segs[i + S.bx]! - mine.segs[i + S.ax]!) * t,
    z = mine.segs[i + S.az]! + (mine.segs[i + S.bz]! - mine.segs[i + S.az]!) * t,
    y = mine.segs[i + S.ya]! + (mine.segs[i + S.yb]! - mine.segs[i + S.ya]!) * t + 1.6;
  if (inVoid(mine, x, y, z) && y < hf.heightAt(x, z)) under.push([x, y, z]);
}
const dirs = Array.from({ length: 4000 }, () => {
  const a = rnd() * Math.PI * 2,
    e = (rnd() - 0.5) * 0.6;
  return [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)] as const;
});

/** Microseconds a call, the best of five passes over the points. */
function time(fn: (i: number) => void) {
  let best = Infinity;
  for (let pass = 0; pass < 5; pass++) {
    const s = performance.now();
    for (let i = 0; i < 4000; i++) fn(i);
    best = Math.min(best, performance.now() - s);
  }
  return +((best / 4000) * 1000).toFixed(2);
}

const queries = (pts: Array<[number, number, number]>) => ({
  rayUs: time((i) => {
    const [x, y, z] = pts[i]!;
    const [dx, dy, dz] = dirs[i]!;
    world.raycast(x, y, z, dx, dy, dz, 120);
  }),
  supportUs: time((i) => {
    const [x, y, z] = pts[i]!;
    world.supportAt(x, z, PLAYER_RADIUS, y);
  }),
  blockedUs: time((i) => {
    const [x, y, z] = pts[i]!;
    world.blocked(x, y - 1.6, z, 1.8, PLAYER_RADIUS);
  }),
});

const withMine = { surface: queries(surface), under: queries(under) };
world.mine = null;
const withoutMine = { surface: queries(surface) };
world.mine = mine;

/** Bodies walking (a tick each, turning now and then): µs a body-tick. */
function walkers(starts: Array<[number, number, number]>, n: number, ticks: number) {
  const bodies: BrBody[] = starts.slice(0, n).map(([x, y, z]) => ({
    x,
    y: world.supportAt(x, z, PLAYER_RADIUS, y - 1.2),
    z,
    velocityY: 0,
    grounded: true,
    crouched: false,
  }));
  const yaws = bodies.map(() => rnd() * Math.PI * 2);
  const s = performance.now();
  for (let k = 0; k < ticks; k++)
    bodies.forEach((b, i) => {
      if (k % 40 === 0) yaws[i] = rnd() * Math.PI * 2;
      stepBody(world, b, { forward: 1, strafe: 0, yaw: yaws[i]!, sprint: true }, TICK_MS);
    });
  return +(((performance.now() - s) / (n * ticks)) * 1000).toFixed(2);
}
const walk = {} as Record<string, Record<number, number>>;
walk["mine"] = {};
walk["surface"] = {};
for (const n of [5, 10, 20, 40]) {
  walk["mine"]![n] = walkers(under, n, 600);
  walk["surface"]![n] = walkers(surface, n, 600);
}

const bytes =
  mine.segs.byteLength +
  Object.values(mine)
    .filter((v): v is ArrayBufferView => ArrayBuffer.isView(v) && v !== mine.segs)
    .reduce((a, v) => a + v.byteLength, 0);

console.log(
  JSON.stringify({
    islandBuildMs: Math.round(buildMs),
    mineVoids: { segments: mine.count, bytes },
    withMine,
    withoutMine,
    walkUsPerBodyTick: walk,
  }),
);
