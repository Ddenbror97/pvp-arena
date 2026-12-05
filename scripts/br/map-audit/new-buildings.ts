/**
 * Map audit: every newly built building (owner, 2026-11-29: "audit all new built buildings":
 * the town kit's houses, the school and La Shopping's mall and garage, every one modelled by
 * art/blender/br/build_towns.mjs), at every placement on the island, against the collision and
 * the movement the server and the client both run (stepDrop / stepBody on the published island,
 * doors open, panes whole). The same counts as wall-slide, area-slide and view-smooth
 * (collision audit 2026-11-27), per placement:
 *
 *   inventory  models, placements (layout index = placement id), turn, terrain under the
 *              footprint, the nearest other building, floor levels
 *   sweep      every walkable surface on a grid over the footprint (all levels, a margin
 *              outside) that has a wall within reach; from each, 24 headings (every 15°, so
 *              every wall is met at 0, 15, 30, 45, 60, 75 and 90°) at a walk, a run and a sprint
 *              for 2 s. Body: back, bounce, stutter, stall, snag, inside, fast, jolt, and slide
 *              retention (the share of the step's part along a wall a slide keeps). With
 *              --view, the first-person view at 144 fps for the sprints (back, shake, hitch,
 *              far from the body). With --stance, crouched walks and jumps at the same spots.
 *   doors      every doorway of every placement: through it at 0, ±15, ±30° from 2 m out, at a
 *              walk, a run and a sprint, both ways; through within 3 s, and the same counts
 *   reconcile  your own prediction against the room's (workers/fps/br-input.ts BrInputQueue: one
 *              input a tick, the last repeated through a gap, one skipped to drain a backlog;
 *              room-clock.ts Cadence: snapshots at 10, 15 or 30 Hz) over connections from LAN to
 *              200 ms with jitter, late snapshots and lost packets (resent, in order, as on a
 *              WebSocket): pressed into a wall (90°), sliding along one (60°, 30°), steering
 *              about among the walls, and the same in open country. Corrections counted by size
 *              and by direction (pushed back from the wall the prediction ran into).
 *   access     every floor under the footprint a player can stand on, reached by walking from
 *              outside (0.5 m grid, the movement's step, slope and hull; doors open; no jumps;
 *              an edge the cheap tests refuse is walked by the body itself): floor area that
 *              cannot be reached, by level (--map=id draws one placement's levels). Narrow
 *              flights can still read as unreached at some turns: walk them with trace.
 *   envelope   doors shut: walk-ins from 2.5 m outside every metre of the footprint's sides;
 *              those that get 3.5 m past the edge. A screen only: an L-shaped footprint's yard,
 *              a porch or an arcade counts too (the school's yard is most of its entries).
 *
 * Counts in the air are told apart: a run that falls off a roof past a tree's trunk is held
 * inside it (trunks are not support), a fall down the side of something below stops a tick or
 * three (airStutter), and falls of 2 m or more are listed with where they began (drop).
 *
 *   node scripts/br/map-audit/run.mjs new-buildings <mode> [--models=a,b] [--shard=k/n]
 *        [--out=file.json] [--view] [--stance] [--grid=2.5] [--secs=2] [--any] [--poi=id]
 *
 * Every failure is written with the model, placement id, world x, y, z, heading and pace: the
 * reproduction is new-buildings trace with the same arguments (--at=x,y,z --yaw=r --pace=p).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { newDropBody, stepDrop, waterSurface, type DropInput, type Route } from "@/lib/fps/br/drop";
import { withDoors } from "@/lib/fps/br/doors";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { MAX_SLOPE } from "@/lib/fps/br/movement";
import { withPanes } from "@/lib/fps/br/panes";
import { turnBox, type CollisionData } from "@/lib/fps/br/static-world";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";
import { EYE_HEIGHT, PLAYER_RADIUS, STEP_HEIGHT } from "@/lib/fps/map";
import { TICK_MS } from "@/lib/fps/simulation";
import {
  addCounts,
  inputOf,
  NETS,
  reconcileSession,
  sweepRunner,
  tally,
  zeroCounts,
  type Counts,
  type Failure,
  type Pace,
  type Spot,
  type Tally,
} from "./sweep-core";

const buf = (p: string) => {
  const f = readFileSync(p);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const arg = (name: string, fallback?: string) => {
  const a = process.argv.find((v) => v.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : fallback;
};
const flag = (name: string) => process.argv.includes(`--${name}`);
const mode = process.argv[2] ?? "inventory";

const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8")) as WorldMeta;
const col = JSON.parse(readFileSync(`public${WORLD_ASSETS.collision}`, "utf8")) as CollisionData;
const hf = await decodeHeightfield(buf(`public${WORLD_ASSETS.height}`));
const isl = buildIsland(
  hf,
  await decodeLandCover(buf(`public${WORLD_ASSETS.landcover}`)),
  meta,
  col,
);
const world = withPanes(
  withDoors(isl.solid, isl.doors, new Uint8Array(isl.doors.doors.length).fill(1)),
  isl.panes,
  new Uint8Array(isl.panes.count),
);
const route: Route = { a: [0, 0], b: [1, 0], dir: [1, 0], length: 1 };
const R = PLAYER_RADIUS,
  HULL = EYE_HEIGHT + 0.2;

// ------------------------------------------------------------------ what is new
const kit = JSON.parse(readFileSync("art/br/assets/kit.json", "utf8")) as {
  assets: Array<{ id: string; procedural?: string }>;
};
const NEW = new Set(
  kit.assets.filter((a) => a.procedural === "art/blender/br/build_towns.mjs").map((a) => a.id),
);
const onlyModels = arg("models")?.split(",");
// (--poi=id: only the placements of one place, e.g. a town's older buildings with --any.)
const onlyPoi = arg("poi");
type Site = {
  id: number;
  model: string;
  poi: string;
  turn: number;
  x: number;
  y: number;
  z: number;
  /** World footprint of the collision boxes: x0, y0, z0, x1, y1, z1. */
  box: [number, number, number, number, number, number];
};
const footprint = (model: string, turn: number, x: number, y: number, z: number) => {
  const b: Site["box"] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const raw of col.models[model] ?? []) {
    const t = turnBox(raw, turn);
    b[0] = Math.min(b[0], x + t[0]);
    b[1] = Math.min(b[1], y + t[1]);
    b[2] = Math.min(b[2], z + t[2]);
    b[3] = Math.max(b[3], x + t[3]);
    b[4] = Math.max(b[4], y + t[4]);
    b[5] = Math.max(b[5], z + t[5]);
  }
  return b;
};
const allSites: Site[] = [];
isl.layout.forEach((p, id) => {
  // (--any: the models named, new or not: a baseline from the island's older buildings.)
  if ((!NEW.has(p.model) && !flag("any")) || (onlyModels && !onlyModels.includes(p.model))) return;
  if (onlyPoi && p.poi !== onlyPoi) return;
  allSites.push({
    id,
    model: p.model,
    poi: p.poi,
    turn: p.turn,
    x: p.x,
    y: p.y,
    z: p.z,
    box: footprint(p.model, p.turn, p.x, p.y, p.z),
  });
});
// --combos: the first placement of each model at each of its turns (the view and the stances,
// which terrain does not change).
if (flag("combos")) {
  const seen = new Set<string>();
  const keep = allSites.filter((s) => {
    const k = `${s.model}:${s.turn}`;
    return !seen.has(k) && !!seen.add(k);
  });
  allSites.length = 0;
  allSites.push(...keep);
}
const shard = arg("shard");
const [shardK, shardN] = shard ? shard.split("/").map(Number) : [0, 1];
const sites = allSites.filter((_, i) => i % shardN! === shardK!);
const out = arg("out");
const save = (v: unknown) => {
  if (out) writeFileSync(out, JSON.stringify(v, null, 1));
};
const f1 = (v: number) => Math.round(v * 100) / 100;
/** Failure coordinates: to the 0.1 mm, so `trace` reproduces the run exactly. */
const f4 = (v: number) => Math.round(v * 1e4) / 1e4;

// ------------------------------------------------------------------ inventory
if (mode === "inventory") {
  const big = isl.layout
    .map((p, id) => ({ p, id }))
    .filter(({ p }) => (col.models[p.model]?.length ?? 0) > 8 && !p.model.startsWith("tree-"));
  const rows = allSites.map((s) => {
    // Terrain under the footprint (a 1 m grid): how far it falls away from the floor.
    let lo = Infinity,
      hi = -Infinity;
    for (let x = s.box[0]; x <= s.box[3]; x += 1)
      for (let z = s.box[2]; z <= s.box[5]; z += 1) {
        const h = hf.heightAt(x, z);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
    // The nearest other building's footprint (gap between the two boxes in plan).
    let near = Infinity,
      nearModel = "";
    for (const { p, id } of big) {
      if (id === s.id || Math.hypot(p.x - s.x, p.z - s.z) > 150) continue;
      const o = footprint(p.model, p.turn, p.x, p.y, p.z);
      const gx = Math.max(0, o[0] - s.box[3], s.box[0] - o[3]),
        gz = Math.max(0, o[2] - s.box[5], s.box[2] - o[5]);
      const gap = Math.hypot(gx, gz);
      if (gap < near) {
        near = gap;
        nearModel = p.model;
      }
    }
    return {
      id: s.id,
      model: s.model,
      poi: s.poi,
      turn: s.turn,
      at: [f1(s.x), f1(s.y), f1(s.z)],
      size: [f1(s.box[3] - s.box[0]), f1(s.box[4] - s.box[1]), f1(s.box[5] - s.box[2])],
      terrain: [f1(lo - s.y), f1(hi - s.y)],
      boxes: col.models[s.model]?.length ?? 0,
      nearest: [f1(near), nearModel],
    };
  });
  const models = new Map<string, number>();
  for (const r of rows) models.set(r.model, (models.get(r.model) ?? 0) + 1);
  const turns = [0, 0, 0, 0];
  for (const r of rows) turns[r.turn]!++;
  console.log(
    `${NEW.size} new models, ${models.size} placed, ${rows.length} placements (turns ${turns.join("/")})`,
  );
  const unplaced = [...NEW].filter((m) => !models.has(m));
  if (unplaced.length) console.log(`  not placed: ${unplaced.join(" ")}`);
  const pois = new Map<string, number>();
  for (const r of rows) pois.set(r.poi, (pois.get(r.poi) ?? 0) + 1);
  console.log(`  by place: ${[...pois].map(([k, v]) => `${k} ${v}`).join(", ")}`);
  const steep = rows.filter((r) => r.terrain[0]! < -1 || r.terrain[1]! > 0.3);
  console.log(`  standing over ground falling > 1 m or rising > 0.3 m: ${steep.length}`);
  const tight = rows.filter((r) => r.nearest[0]! < 1);
  console.log(`  within 1 m of another building: ${tight.length}`);
  save({ models: Object.fromEntries(models), placements: rows });
}

// ------------------------------------------------------------------ the shared run
// (sweep-core.ts: the counts, the run, the reconciliation session.)
const run = sweepRunner(world, meta, route);
const add = addCounts;

/** Standing points: each surface under a grid point a hull fits on, with a wall within reach. */
function spotsOf(s: Site, grid: number, margin: number) {
  const spots: Spot[] = [];
  for (let x = s.box[0] - margin + 0.17; x <= s.box[3] + margin; x += grid)
    for (let z = s.box[2] - margin + 0.23; z <= s.box[5] + margin; z += grid) {
      let max = s.box[4] + 2;
      for (let level = 0; level < 12; level++) {
        const y = world.supportAt(x, z, R, max);
        max = y - 2;
        const water = waterSurface(meta, hf.heightAt(x, z), x, z);
        if (!world.blocked(x, y, z, HULL, R) && (water === null || y >= water)) {
          let near = false;
          for (let a = 0; a < 8 && !near; a++)
            near = world.blocked(
              x + Math.cos((a * Math.PI) / 4) * 1.2,
              y + 0.5,
              z + Math.sin((a * Math.PI) / 4) * 1.2,
              1,
              R,
            );
          if (near) spots.push({ x, y, z });
        }
        if (y <= hf.heightAt(x, z) + 1e-3 || y < s.box[1] - 3) break;
      }
    }
  return spots;
}

// ------------------------------------------------------------------ sweep
if (mode === "sweep") {
  const grid = Number(arg("grid", "2.5")),
    secs = Number(arg("secs", "2"));
  const ticks = Math.round((secs * 1000) / TICK_MS);
  const view = flag("view"),
    stance = flag("stance");
  const total = zeroCounts();
  const perModel = new Map<string, Counts>();
  const perSite: Array<{ id: number; model: string; spots: number; c: Counts }> = [];
  const failures: Failure[] = [];
  const t0 = performance.now();
  for (const s of sites) {
    const spots = spotsOf(s, grid, 2.5);
    const c = zeroCounts();
    for (const spot of spots)
      for (let h = 0; h < 24; h++) {
        const yaw = (h / 24) * Math.PI * 2 + 0.003;
        const paces: Pace[] = stance ? ["crouch", "jump"] : ["walk", "run", "sprint"];
        for (const pace of paces) {
          // The view: the sprints only (the camera's case at its fastest), every other heading.
          const bad = run(spot, yaw, pace, ticks, c, view && pace === "sprint" && h % 2 === 0);
          if (bad.length)
            failures.push({
              model: s.model,
              id: s.id,
              at: [f4(spot.x), f4(spot.y), f4(spot.z)],
              yaw: Math.round(yaw * 1000) / 1000,
              pace,
              what: bad.slice(0, 4).join("; "),
            });
        }
      }
    add(total, c);
    const m = perModel.get(s.model) ?? zeroCounts();
    add(m, c);
    perModel.set(s.model, m);
    perSite.push({ id: s.id, model: s.model, spots: spots.length, c });
  }
  const secsSpent = (performance.now() - t0) / 1000;
  const line = (c: Counts) =>
    `runs ${c.runs}, ticks ${c.ticks}: back ${c.back}, bounce ${c.bounce}, stutter ${c.stutter} (air ${c.airStutter}), drop ${c.drop}, stall ${c.stall}, snag ${c.snag} (one in ${Math.round(c.ticks / Math.max(1, c.snag))}), inside ${c.inside}, fast ${c.fast}, jolt ${c.jolt}, tread ${c.tread}, slide kept ${c.slideTicks ? ((100 * c.slideKept) / c.slideTicks).toFixed(1) : "-"} % of ${c.slideTicks} slide ticks` +
    (c.frames
      ? `; view ${c.frames} frames: back ${c.vback}, shake ${c.shake}, hitch ${c.hitch}, far ${c.far}, height snaps ${c.vjump}`
      : "") +
    `; ${c.swum} runs reached water; ${(c.us / Math.max(1, c.steps)).toFixed(1)} µs a step`;
  console.log(`${sites.length} placements in ${secsSpent.toFixed(0)} s`);
  console.log(`  all: ${line(total)}`);
  const sorted = [...perModel].sort(
    (a, b) =>
      b[1].back +
      b[1].bounce +
      b[1].stutter +
      b[1].inside +
      b[1].fast +
      b[1].snag -
      (a[1].back + a[1].bounce + a[1].stutter + a[1].inside + a[1].fast + a[1].snag),
  );
  for (const [m, c] of sorted.slice(0, 15)) console.log(`  ${m.padEnd(22)} ${line(c)}`);
  save({
    mode,
    grid,
    secs,
    view,
    stance,
    seconds: secsSpent,
    total,
    models: Object.fromEntries(perModel),
    sites: perSite,
    failures,
  });
}

// ------------------------------------------------------------------ doors
if (mode === "doors") {
  const total = zeroCounts();
  const failures: Failure[] = [];
  let tries = 0,
    through = 0;
  const notThrough: Failure[] = [];
  const ids = new Set(sites.map((s) => s.id));
  // Doors carry their model and position; a door belongs to the placement whose footprint
  // holds it.
  const siteOf = (d: { x: number; z: number; model?: string }) =>
    sites.find(
      (s) =>
        s.model === d.model &&
        d.x >= s.box[0] - 0.5 &&
        d.x <= s.box[3] + 0.5 &&
        d.z >= s.box[2] - 0.5 &&
        d.z <= s.box[5] + 0.5,
    );
  const t0 = performance.now();
  for (const d of isl.doors.doors) {
    if (!d.model || !NEW.has(d.model)) continue;
    const s = siteOf(d);
    if (!s || !ids.has(s.id)) continue;
    // Across the doorway: the axis it does not run along.
    const nx = d.along === "x" ? 0 : 1,
      nz = d.along === "x" ? 1 : 0;
    for (const side of [1, -1])
      for (const off of [0, 15, -15, 30, -30])
        for (const pace of ["walk", "run", "sprint"] as Pace[]) {
          const sx = d.x + nx * side * 2,
            sz = d.z + nz * side * 2;
          const y = world.supportAt(sx, sz, R, d.y0 + 0.6);
          if (Math.abs(y - d.y0) > 0.7 || world.blocked(sx, y, sz, HULL, R)) continue;
          // Heading back toward the doorway, turned by `off`.
          const base = Math.atan2(nx * side, nz * side);
          const yaw = base + (off * Math.PI) / 180;
          const spot = { x: sx, y, z: sz };
          tries++;
          const c = zeroCounts();
          const bad = run(spot, yaw, pace, Math.round(3000 / TICK_MS), c, false);
          add(total, c);
          // Through: past the door's line by 1.5 m on the far side, within 3 s. Re-run to
          // read where it ended (run() keeps no body).
          const body = Object.assign(newDropBody(), spot, {
            grounded: true,
            phase: "ground" as const,
          });
          let passed = false;
          for (let i = 0; i < Math.round(3000 / TICK_MS) && !passed; i++) {
            stepDrop(world, meta, route, body, inputOf(yaw, pace), 0, TICK_MS);
            const past = ((body.x - d.x) * nx + (body.z - d.z) * nz) * -side;
            passed = past > 1.2 && Math.abs(body.y - d.y0) < 1;
          }
          if (passed) through++;
          else if (off === 0)
            notThrough.push({
              model: s.model,
              id: s.id,
              at: [f4(sx), f4(y), f4(sz)],
              yaw: Math.round(yaw * 1000) / 1000,
              pace,
              what: `door ${d.id} (${d.index}) not passed head-on`,
            });
          if (bad.length)
            failures.push({
              model: s.model,
              id: s.id,
              at: [f4(sx), f4(y), f4(sz)],
              yaw: Math.round(yaw * 1000) / 1000,
              pace,
              what: `door ${d.id}: ${bad.slice(0, 4).join("; ")}`,
            });
        }
  }
  console.log(
    `${sites.length} placements, ${tries} door runs in ${((performance.now() - t0) / 1000).toFixed(0)} s: through ${through} (${((100 * through) / Math.max(1, tries)).toFixed(1)} %), head-on not through ${notThrough.length}`,
  );
  console.log(
    `  back ${total.back}, bounce ${total.bounce}, stutter ${total.stutter}, snag ${total.snag}, inside ${total.inside}, fast ${total.fast}, stall ${total.stall}`,
  );
  for (const f of notThrough.slice(0, 20)) console.log("  ", JSON.stringify(f));
  save({ mode, tries, through, total, notThrough, failures });
}

// ------------------------------------------------------------------ envelope
if (mode === "envelope") {
  // The shell, from outside: with every door shut (and the glass whole, or with --broken all
  // of it shot out), a body set 2.5 m out from the footprint every metre along each side runs
  // straight in for 4 s on the ground. Where it gets 3.5 m or more past the footprint's edge it
  // went through the shell: an open doorway (an arch, the mall's entrances, the garage's open
  // sides) or a gap. Each such entry is listed with where it crossed the edge.
  const shut = withPanes(
    withDoors(isl.solid, isl.doors, new Uint8Array(isl.doors.doors.length)),
    isl.panes,
    new Uint8Array(isl.panes.count).fill(flag("broken") ? 1 : 0),
  );
  const ticks = Math.round(4000 / TICK_MS);
  let tries = 0;
  const entries: Array<{
    model: string;
    id: number;
    at: number[];
    yaw: number;
    crossed: number[];
    depth: number;
  }> = [];
  const perModel = new Map<string, [number, number]>();
  const t0 = performance.now();
  for (const s of sites) {
    const [x0, , z0, x1, , z1] = s.box;
    const sides: Array<[number, number, number, number, number, number]> = [];
    // (start x, z, step x, z, heading x, z) per side
    for (let a = x0 + 0.5; a < x1; a += 1) {
      sides.push([a, z0 - 2.5, 0, 0, 0, 1]);
      sides.push([a, z1 + 2.5, 0, 0, 0, -1]);
    }
    for (let a = z0 + 0.5; a < z1; a += 1) {
      sides.push([x0 - 2.5, a, 0, 0, 1, 0]);
      sides.push([x1 + 2.5, a, 0, 0, -1, 0]);
    }
    let n = 0;
    for (const [sx, sz, , , hx, hz] of sides) {
      const y = shut.supportAt(sx, sz, R, s.y + 0.6);
      if (Math.abs(y - s.y) > 1.2 || shut.blocked(sx, y, sz, HULL, R)) continue;
      const water = waterSurface(meta, hf.heightAt(sx, sz), sx, sz);
      if (water !== null && y < water) continue;
      tries++;
      const yaw = Math.atan2(-hx, -hz);
      const body = Object.assign(
        newDropBody(),
        { x: sx, y, z: sz },
        { grounded: true, phase: "ground" as const },
      );
      let crossed: number[] | null = null;
      const edge = hx > 0 ? x0 : hx < 0 ? x1 : hz > 0 ? z0 : z1;
      const past = () => (hx ? (body.x - edge) * hx : (body.z - edge) * hz);
      for (let i = 0; i < ticks; i++) {
        stepDrop(shut, meta, route, body, inputOf(yaw, "run"), 0, TICK_MS);
        if (!crossed && past() > 0) crossed = [f4(body.x), f4(body.y), f4(body.z)];
      }
      const depth = past();
      if (depth >= 3.5 && Math.abs(body.y - s.y) < 2) {
        n++;
        entries.push({
          model: s.model,
          id: s.id,
          at: [f4(sx), f4(y), f4(sz)],
          yaw: Math.round(yaw * 1000) / 1000,
          crossed: crossed ?? [],
          depth: f1(depth),
        });
      }
    }
    const m = perModel.get(s.model) ?? [0, 0];
    m[0]++;
    m[1] += n;
    perModel.set(s.model, m);
  }
  console.log(
    `${sites.length} placements, ${tries} walk-ins in ${((performance.now() - t0) / 1000).toFixed(0)} s (doors shut, glass ${flag("broken") ? "shot out" : "whole"}): ${entries.length} got in`,
  );
  for (const [m, [p, n]] of [...perModel]
    .sort((a, b) => b[1][1] / b[1][0] - a[1][1] / a[1][0])
    .slice(0, 30))
    if (n)
      console.log(
        `  ${m.padEnd(22)} ${p} placements, ${n} entries (${(n / p).toFixed(1)} a placement)`,
      );
  save({ mode, broken: flag("broken"), tries, entries });
}

// ------------------------------------------------------------------ access
if (mode === "access") {
  // Breadth-first on a 0.5 m grid, levels by support height: from every standing point at the
  // footprint's rim on the ground outside, by steps of the movement's rules.
  const G = 0.5;
  const rows: Array<{
    id: number;
    model: string;
    floors: number;
    reached: number;
    unreached: number;
    levels: Array<[number, number, number]>;
    sample: number[][];
  }> = [];
  /** A body walked from (x, y, z) toward (xx, zz): there (within 0.45 m, at yy) in 16 ticks. */
  const walksTo = (x: number, y: number, z: number, xx: number, yy: number, zz: number) => {
    const body = Object.assign(
      newDropBody(),
      { x, y, z },
      { grounded: true, phase: "ground" as const },
    );
    const yaw = Math.atan2(-(xx - x), -(zz - z));
    // (Within 0.45 m: in a flight 1 m wide the body starts against its side and is set clear
    // of it first, a quarter metre over.)
    for (let i = 0; i < 16 && Math.hypot(body.x - xx, body.z - zz) > 0.06; i++)
      stepDrop(world, meta, route, body, inputOf(yaw, "walk"), 0, TICK_MS);
    return Math.hypot(body.x - xx, body.z - zz) < 0.45 && Math.abs(body.y - yy) < 0.25;
  };
  const t0 = performance.now();
  for (const s of sites) {
    const m = 3;
    const x0 = s.box[0] - m,
      z0 = s.box[2] - m;
    const nx = Math.ceil((s.box[3] - s.box[0] + 2 * m) / G),
      nz = Math.ceil((s.box[5] - s.box[2] + 2 * m) / G);
    // Every surface a hull fits on in each column, top down.
    const cols: number[][] = [];
    for (let i = 0; i < nx; i++)
      for (let k = 0; k < nz; k++) {
        const x = x0 + (i + 0.5) * G,
          z = z0 + (k + 0.5) * G;
        const ys: number[] = [];
        let max = s.box[4] + 2;
        for (let level = 0; level < 16; level++) {
          const y = world.supportAt(x, z, R * 0.6, max);
          max = y - 1.2;
          if (!world.blocked(x, y + 0.02, z, HULL, R * 0.6)) ys.push(y);
          if (y <= hf.heightAt(x, z) + 1e-3) break;
        }
        cols.push(ys);
      }
    const key = (i: number, k: number, l: number) => (i * nz + k) * 16 + l;
    const seen = new Set<number>();
    const queue: Array<[number, number, number]> = [];
    // Start: the rim, on the ground.
    for (let i = 0; i < nx; i++)
      for (let k = 0; k < nz; k++) {
        if (i > 1 && k > 1 && i < nx - 2 && k < nz - 2) continue;
        const ys = cols[i * nz + k]!;
        const l = ys.length - 1;
        if (l < 0) continue;
        seen.add(key(i, k, l));
        queue.push([i, k, l]);
      }
    while (queue.length) {
      const [i, k, l] = queue.pop()!;
      const y = cols[i * nz + k]![l]!;
      const x = x0 + (i + 0.5) * G,
        z = z0 + (k + 0.5) * G;
      for (const [di, dk] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const ii = i + di,
          kk = k + dk;
        if (ii < 0 || kk < 0 || ii >= nx || kk >= nz) continue;
        const ys = cols[ii * nz + kk]!;
        const xx = x0 + (ii + 0.5) * G,
          zz = z0 + (kk + 0.5) * G;
        for (let ll = 0; ll < ys.length; ll++) {
          const yy = ys[ll]!;
          // Up a step at most, down anything; not through a wall between (the hull swept
          // half-way at the higher of the two floors), not up a bank steeper than MAX_SLOPE.
          // (A flight's 5 cm slices rise more than a step over a 0.5 m cell, the hull's
          // support reaching a little up the ramp too: there the body itself is walked across,
          // as the game steps it.)
          // (A narrow flight's hull test between two cells can fail where the body goes up:
          // any edge the cheap tests refuse, within 0.8 m up, is walked by the body instead.)
          if (yy - y > 0.8) continue;
          const terrain =
            Math.abs(yy - hf.heightAt(xx, zz)) < 0.05 && Math.abs(y - hf.heightAt(x, z)) < 0.05;
          if (terrain && yy - y > G * MAX_SLOPE + 0.02) continue;
          const mid = Math.max(y, yy);
          if (
            (yy - y > STEP_HEIGHT + 1e-3 ||
              world.blocked((x + xx) / 2, mid + 0.02, (z + zz) / 2, HULL - 0.1, R * 0.6)) &&
            !walksTo(x, y, z, xx, yy, zz)
          )
            continue;
          const kq = key(ii, kk, ll);
          if (seen.has(kq)) continue;
          seen.add(kq);
          queue.push([ii, kk, ll]);
        }
      }
    }
    // Floors: the surfaces inside the footprint above the ground (the building's own).
    let floors = 0,
      reached = 0;
    const levels = new Map<number, [number, number]>();
    const sample: number[][] = [];
    for (let i = 0; i < nx; i++)
      for (let k = 0; k < nz; k++) {
        const x = x0 + (i + 0.5) * G,
          z = z0 + (k + 0.5) * G;
        if (x < s.box[0] + 0.4 || x > s.box[3] - 0.4 || z < s.box[2] + 0.4 || z > s.box[5] - 0.4)
          continue;
        const ys = cols[i * nz + k]!;
        for (let l = 0; l < ys.length; l++) {
          const y = ys[l]!;
          if (y < hf.heightAt(x, z) + 0.05 && l === ys.length - 1) continue; // bare ground
          floors++;
          const lv = Math.round((y - s.y) / 0.5) * 0.5;
          const e = levels.get(lv) ?? [0, 0];
          e[0]++;
          if (seen.has(key(i, k, l))) {
            reached++;
            e[1]++;
          } else if (sample.length < 12) sample.push([f1(x), f1(y), f1(z)]);
          levels.set(lv, e);
        }
      }
    // --map=id: the placement's floors drawn, level by level (# reached, o not reached, . none).
    if (Number(arg("map", "-1")) === s.id) {
      const lvls = new Map<number, string[][]>();
      for (let i = 0; i < nx; i++)
        for (let k = 0; k < nz; k++) {
          const ys = cols[i * nz + k]!;
          for (let l = 0; l < ys.length; l++) {
            const lv = Math.round((ys[l]! - s.y) / 0.5) * 0.5;
            if (!lvls.has(lv))
              lvls.set(
                lv,
                Array.from({ length: nz }, () => Array<string>(nx).fill(".")),
              );
            lvls.get(lv)![k]![i] = seen.has(key(i, k, l)) ? "#" : "o";
          }
        }
      for (const [lv, g] of [...lvls].sort((a, b) => a[0] - b[0])) {
        if (g.flat().filter((c) => c !== ".").length < Number(arg("mapmin", "20"))) continue;
        console.log(`level ${lv} (x ${f1(x0)} → right, z ${f1(z0)} → down, 0.5 m a cell)`);
        for (const r of g) console.log("  " + r.join(""));
      }
    }
    rows.push({
      id: s.id,
      model: s.model,
      floors,
      reached,
      unreached: floors - reached,
      levels: [...levels].sort((a, b) => a[0] - b[0]).map(([lv, [n, r]]) => [lv, n, r]),
      sample,
    });
  }
  const sum = rows.reduce((a, r) => [a[0]! + r.floors, a[1]! + r.reached], [0, 0]);
  console.log(
    `${rows.length} placements in ${((performance.now() - t0) / 1000).toFixed(0)} s: ${sum[1]} of ${sum[0]} floor cells reached (${((100 * sum[1]!) / Math.max(1, sum[0]!)).toFixed(1)} %)`,
  );
  for (const r of [...rows]
    .sort((a, b) => b.unreached / b.floors - a.unreached / a.floors)
    .slice(0, 25))
    console.log(
      `  ${r.model.padEnd(22)} #${r.id} unreached ${r.unreached}/${r.floors} (${((100 * r.unreached) / Math.max(1, r.floors)).toFixed(0)} %) levels ${r.levels
        .filter((l) => l[2] < l[1])
        .map((l) => `${l[0]}:${l[2]}/${l[1]}`)
        .join(" ")} e.g. ${JSON.stringify(r.sample.slice(0, 2))}`,
    );
  save({ mode, rows });
}

// ------------------------------------------------------------------ trace
if (mode === "trace") {
  const [x, y, z] = arg("at")!.split(",").map(Number) as [number, number, number];
  const yaw = Number(arg("yaw")),
    pace = arg("pace", "sprint") as Pace;
  const body = Object.assign(
    newDropBody(),
    { x, y, z },
    {
      grounded: true,
      crouched: pace === "crouch",
      phase: "ground" as const,
    },
  );
  for (let i = 0; i < Number(arg("ticks", "60")); i++) {
    const x0 = body.x,
      y0 = body.y,
      z0 = body.z;
    stepDrop(
      world,
      meta,
      route,
      body,
      inputOf(yaw, pace, pace === "jump" && i % 30 === 5),
      0,
      TICK_MS,
    );
    console.log(
      `${String(i).padStart(3)} ${body.x.toFixed(4)} ${body.y.toFixed(4)} ${body.z.toFixed(4)}  d ${(body.x - x0).toFixed(4)} ${(body.y - y0).toFixed(4)} ${(body.z - z0).toFixed(4)} ${body.grounded ? "g" : "a"}`,
    );
  }
}

// ------------------------------------------------------------------ boxes
if (mode === "boxes") {
  // The world's boxes about a point (--at=x,z[,r]), and which model's local box each is.
  const [x, z, r = 0.6] = arg("at")!.split(",").map(Number) as [number, number, number?];
  const b = isl.solid.boxes;
  isl.solid.forEachBox(x - r, z - r, x + r, z + r, (n) => {
    const i = n * 6;
    if (b.get(i) - r < x && x < b.get(i + 3) + r && b.get(i + 2) - r < z && z < b.get(i + 5) + r)
      console.log(
        `#${n}`,
        [0, 1, 2, 3, 4, 5].map((k) => b.get(i + k).toFixed(3)).join(" "),
        `  size ${(b.get(i + 3) - b.get(i)).toFixed(3)} ${(b.get(i + 4) - b.get(i + 1)).toFixed(3)} ${(b.get(i + 5) - b.get(i + 2)).toFixed(3)}`,
      );
  });
}

// ------------------------------------------------------------------ reconcile
if (mode === "reconcile") {
  const RATES = (arg("rates", "10,15,30") ?? "").split(",").map(Number);
  const secs = Number(arg("secs", "8"));
  const perSite = Number(arg("spots", "3"));
  let seed = 11;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  /** The direction from a spot to its nearest wall (the first of 16 probes at 0.9 m blocked). */
  const wallYaw = (p: Spot) => {
    for (let a = 0; a < 16; a++) {
      const yaw = (a / 16) * Math.PI * 2;
      if (world.blocked(p.x - Math.sin(yaw) * 0.9, p.y + 0.5, p.z - Math.cos(yaw) * 0.9, 1, R))
        return yaw;
    }
    return null;
  };
  // Standing points: a few by walls at each model's turns, and open country (no box within
  // 6 m) near each place.
  const wallSpots: Array<Spot & { yaw: number }> = [];
  const seen = new Set<string>();
  for (const s of sites) {
    const k = `${s.model}:${s.turn}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const spots = spotsOf(s, 2.5, 1).filter((p) => p.y < s.box[1] + 0.5 || rand() < 0.5);
    for (let n = 0; n < perSite && spots.length; n++) {
      const p = spots.splice(Math.floor(rand() * spots.length), 1)[0]!;
      const yaw = wallYaw(p);
      if (yaw !== null) wallSpots.push({ ...p, yaw });
    }
  }
  const openSpots: Array<Spot & { yaw: number }> = [];
  for (
    let tries = 0;
    openSpots.length < Math.max(20, wallSpots.length / 4) && tries < 20000;
    tries++
  ) {
    const s = sites[Math.floor(rand() * sites.length)]!;
    const x = s.x + (rand() - 0.5) * 160,
      z = s.z + (rand() - 0.5) * 160;
    const y = world.supportAt(x, z, R, 1e4);
    if (y > hf.heightAt(x, z) + 0.01 || waterSurface(meta, y, x, z) !== null) continue;
    let clear = true;
    for (let a = 0; a < 12 && clear; a++)
      clear = !world.blocked(x + Math.cos(a) * 6, y + 0.4, z + Math.sin(a) * 6, 1.4, R);
    if (clear && !world.blocked(x, y + 0.02, z, HULL, R))
      openSpots.push({ x, y, z, yaw: rand() * 6.28 });
  }
  const session = reconcileSession(world, meta, route, rand, secs);
  const scenarios: Array<
    [string, (p: Spot & { yaw: number }) => (i: number) => DropInput, "wall" | "open"]
  > = [
    ["pressed into the wall (90°)", (p) => () => inputOf(p.yaw + 0.003, "sprint"), "wall"],
    ["sliding along it (60°)", (p) => () => inputOf(p.yaw + Math.PI / 6, "sprint"), "wall"],
    ["sliding along it (30°)", (p) => () => inputOf(p.yaw + Math.PI / 3, "run"), "wall"],
    [
      "steering about by the walls",
      (p) => {
        let yaw = p.yaw,
          pace: Pace = "sprint";
        return (i) => {
          if (i % 12 === 11) {
            yaw += (rand() - 0.5) * 1.6;
            pace = rand() < 0.7 ? "sprint" : rand() < 0.5 ? "run" : "walk";
          }
          return inputOf(yaw, pace);
        };
      },
      "wall",
    ],
    [
      "open country, steering about",
      (p) => {
        let yaw = p.yaw,
          pace: Pace = "sprint";
        return (i) => {
          if (i % 12 === 11) {
            yaw += (rand() - 0.5) * 1.6;
            pace = rand() < 0.7 ? "sprint" : rand() < 0.5 ? "run" : "walk";
          }
          return inputOf(yaw, pace);
        };
      },
      "open",
    ],
  ];
  const rows: Array<{ scenario: string; net: string; hz: number; runs: number; t: Tally }> = [];
  const t0 = performance.now();
  console.log(`${wallSpots.length} wall spots, ${openSpots.length} open spots, ${secs} s a run`);
  for (const [name, steerOf, where] of scenarios)
    for (const net of NETS)
      for (const hz of RATES) {
        const t = tally();
        const spots = where === "wall" ? wallSpots : openSpots;
        for (const p of spots) session(p, steerOf(p), net, hz, t);
        rows.push({ scenario: name, net: net.name, hz, runs: spots.length, t });
        console.log(
          `${name.padEnd(30)} ${net.name.padEnd(24)} ${String(hz).padStart(2)} Hz: ${t.snaps} snapshots, corrected ${t.corr} (${((100 * t.corr) / Math.max(1, t.snaps)).toFixed(2)} %), >1 cm ${t.over1cm}, >5 cm ${t.over5cm}, >25 cm ${t.over25cm}, pushed back ${t.back}, mean ${t.corr ? ((t.sum / t.corr) * 100).toFixed(1) : "0"} cm, max ${(t.max * 100).toFixed(1)} cm; room repeated ${t.held}, skipped ${t.skipped}; corrections without a timing event ${t.unexplained}`,
        );
      }
  console.log(`${((performance.now() - t0) / 1000).toFixed(0)} s`);
  save({ mode, secs, wallSpots: wallSpots.length, openSpots: openSpots.length, rows });
}

// ------------------------------------------------------------------ crowd
if (mode === "crowd") {
  // N players moving and fighting about the same buildings, as the room steps them: every
  // body's step a tick (steering about, sprinting into the walls), and each one's shot or look
  // at another (a ray between their eyes), timed per tick. Places: inside La Shopping's mall,
  // a block of Northstar's houses, the school, and open country. Then the queries a step makes
  // and the boxes a hull's cell holds there.
  const placeOf = (model: string) => allSites.find((s) => s.model === model);
  let seed = 5;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const places: Array<[string, Spot[]]> = [];
  const mall = placeOf("la-shopping-mall"),
    school = placeOf("school");
  if (mall) places.push(["La Shopping mall (all floors)", spotsOf(mall, 2, -1)]);
  if (school) places.push(["school", spotsOf(school, 2, 1)]);
  // A town block: the placements within 60 m of Northstar's first row house.
  const row = placeOf("ns-rowhouses");
  if (row) {
    const block: Spot[] = [];
    for (const s of allSites)
      if (Math.hypot(s.x - row.x, s.z - row.z) < 60) block.push(...spotsOf(s, 2, 2));
    places.push(["Northstar block (60 m)", block]);
  }
  const open: Spot[] = [];
  for (let k = 0; open.length < 400 && k < 50000; k++) {
    const x = (row ?? sites[0]!).x + 300 + (rand() - 0.5) * 200,
      z = (row ?? sites[0]!).z + (rand() - 0.5) * 200;
    const y = world.supportAt(x, z, R, 1e4);
    if (y <= hf.heightAt(x, z) + 0.01 && waterSurface(meta, y, x, z) === null)
      open.push({ x, y, z });
  }
  places.push(["open country", open]);
  const ticks = Number(arg("ticks", "900"));
  const rows: unknown[] = [];
  for (const [name, spots] of places)
    for (const n of [5, 10, 20, 40]) {
      const bodies = Array.from({ length: n }, () => {
        const p = spots[Math.floor(rand() * spots.length)]!;
        return {
          b: Object.assign(newDropBody(), p, { grounded: true, phase: "ground" as const }),
          yaw: rand() * 6.28,
          pace: "sprint" as Pace,
        };
      });
      const move: number[] = [],
        rays: number[] = [];
      let heapUp = 0;
      // Warm up (the cells a crowd stands in decoded once, as in a running room).
      for (let i = 0; i < ticks + 60; i++) {
        const h0 = process.memoryUsage().heapUsed;
        const t0 = performance.now();
        for (const c of bodies) {
          if (i % 12 === 11) {
            c.yaw += (rand() - 0.5) * 1.6;
            c.pace = rand() < 0.7 ? "sprint" : "run";
          }
          stepDrop(world, meta, route, c.b, inputOf(c.yaw, c.pace), 0, TICK_MS);
        }
        const t1 = performance.now();
        for (let k = 0; k < bodies.length; k++) {
          const a = bodies[k]!.b,
            o = bodies[(k + 1 + (i % (bodies.length - 1))) % bodies.length]!.b;
          const dx = o.x - a.x,
            dy = o.y - a.y,
            dz = o.z - a.z;
          world.raycast(a.x, a.y + 1.6, a.z, dx, dy, dz, Math.hypot(dx, dy, dz));
        }
        const t2 = performance.now();
        const h1 = process.memoryUsage().heapUsed;
        if (i >= 60) {
          move.push((t1 - t0) * 1000);
          rays.push((t2 - t1) * 1000);
          if (h1 > h0) heapUp += h1 - h0;
        }
      }
      const pct = (a: number[], p: number) =>
        [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))]!;
      const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
      const r = {
        place: name,
        players: n,
        moveMeanUs: f1(mean(move)),
        moveP95Us: f1(pct(move, 0.95)),
        moveP99Us: f1(pct(move, 0.99)),
        moveMaxUs: f1(Math.max(...move)),
        perStepUs: f1(mean(move) / n),
        raysMeanUs: f1(mean(rays)),
        raysP99Us: f1(pct(rays, 0.99)),
        heapKbPerTick: f1(heapUp / 1024 / move.length),
      };
      rows.push(r);
      console.log(JSON.stringify(r));
    }
  // Queries a step makes and candidate boxes, at the spots of each place (sprinting 2 s from
  // 200 of them).
  for (const [name, spots] of places) {
    let blocked = 0,
      support = 0,
      steps = 0;
    const counted = Object.create(world) as typeof world;
    counted.blocked = function (...a: Parameters<typeof world.blocked>) {
      blocked++;
      return world.blocked(...a);
    };
    counted.supportAt = function (...a: Parameters<typeof world.supportAt>) {
      support++;
      return world.supportAt(...a);
    };
    const cell: number[] = [];
    for (let k = 0; k < Math.min(200, spots.length); k++) {
      const p = spots[Math.floor(rand() * spots.length)]!;
      const b = Object.assign(newDropBody(), p, { grounded: true, phase: "ground" as const });
      const yaw = rand() * 6.28;
      for (let i = 0; i < 60; i++) {
        stepDrop(counted, meta, route, b, inputOf(yaw, "sprint"), 0, TICK_MS);
        steps++;
      }
      let n = 0;
      isl.solid.forEachBox(b.x - 2, b.z - 2, b.x + 2, b.z + 2, () => n++);
      cell.push(n);
    }
    cell.sort((a, b) => a - b);
    const r = {
      place: name,
      blockedPerStep: f1(blocked / steps),
      supportPerStep: f1(support / steps),
      boxesIn4mMedian: cell[cell.length >> 1],
      boxesIn4mMax: cell[cell.length - 1],
    };
    rows.push(r);
    console.log(JSON.stringify(r));
  }
  save({ mode, ticks, rows });
}
