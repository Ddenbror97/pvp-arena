/**
 * Map audit: Iron Peak Mines' collision, movement and camera (owner, 2026-11-30: "production-
 * grade underground mine tunnel collision and movement audit"). The same counts and the same run
 * as the building audits (sweep-core.ts: collision audit 2026-11-27, new buildings 2026-11-29),
 * against the movement the server and the client both run (stepDrop / stepBody on the published
 * island, doors open, panes whole), over every accessible part of the mine:
 *
 *   inventory   the standing points the sweep uses, by tunnel and by kind of place
 *   sweep       from every standing point (a 2.5 m grid over every tunnel, room, deck and
 *               stair; 1.25 m at corners, narrow and low passages, the openings between
 *               sectors, the portals, slopes, decks and stairs, the supports and the props),
 *               24 headings (every 15°) at a walk, a run and a sprint for 2 s. Body: back,
 *               bounce, stutter, stall, snag, inside, fast, jolt, tread, slide retention. With
 *               --view, the first-person view at 144 fps for the sprints (back, shake, hitch,
 *               far, height snaps). With --stance, crouched walks and jumps instead.
 *   portals     each way in and out, from 25 m outside to 30 m in and back, at a walk, a sprint,
 *               crouched and jumping, straight and at ±20°, and turned about at the mouth every
 *               1.5 s (rapid in-and-out): through, no teleport, no fall, no climb out
 *   above       bodies on the mountain over the mine (a grid over every tunnel's plan), 16
 *               headings, 3 s: none drops into the mine but at a portal; bodies in the mine:
 *               none comes up out of it but at a portal
 *   reconcile   your own prediction against the room's (sweep-core.ts reconcileSession) at 10,
 *               15 and 30 Hz over LAN … 200 ms, jitter, late snapshots and lost packets: pressed
 *               into the rock, sliding along it (60°, 30°), steering about the tunnels and rooms
 *   combat      shots: rays from the tunnels every way (none goes through rock: sampled every
 *               0.25 m up to its hit), and the rendered rock against the collision's (the baked
 *               chunks, the same rays: how far the drawn wall stands from the collision's);
 *               grenades thrown about the tunnels (none ends in the rock or out of the mine but
 *               by a portal); loot (every spot's item picked up by a body standing at it)
 *   crowd       5, 10, 20 and 40 players sprinting and steering in the main hall, the junction,
 *               T1, the upper mine and the workshop, each looking at or shooting another and
 *               throwing a grenade now and then: movement, rays and grenades timed apart per
 *               tick, heap growth; then the queries a step makes and the void segments a
 *               query's cell holds
 *   trace       one run tick by tick (--at=x,y,z --yaw=r --pace=p [--ticks=n])
 *
 *   node scripts/br/map-audit/run.mjs mine <mode> [--grid=2.5] [--secs=2] [--view] [--stance]
 *        [--shard=k/n] [--out=file.json] [--tunnels=a,b]
 *
 * Every failure is written with its tunnel, world x, y, z, heading and pace: the reproduction
 * is `mine trace` with the same arguments.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { newDropBody, stepDrop, type DropInput, type Route } from "@/lib/fps/br/drop";
import { withDoors } from "@/lib/fps/br/doors";
import {
  brNadeAdvance,
  brNadeStart,
  brThrowStart,
  nadeSteps,
  type BrNadeSim,
} from "@/lib/fps/br/grenades";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import {
  floorAt,
  inRock,
  inVoid,
  mineGround,
  S,
  SEG,
  voidSector,
  type MineVoids,
} from "@/lib/fps/br/mine";
import { MINE_PORTALS, MINE_SECTORS, MINE_TUNNELS, tunnelLine } from "@/lib/fps/br/mine-layout";
import { mineLootSpots, mineProps, MINE_MODEL_SIZE } from "@/lib/fps/br/mine-props";
import { mineSectorGraph } from "@/lib/fps/br/mine-sectors";
import { mineParts } from "@/lib/fps/br/mine-structures";
import { withPanes } from "@/lib/fps/br/panes";
import { hullHeight } from "@/lib/fps/br/prone";
import type { CollisionData } from "@/lib/fps/br/static-world";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";
import { EYE_HEIGHT, PLAYER_RADIUS } from "@/lib/fps/map";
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
const mine = isl.solid.mine as MineVoids;
const route: Route = { a: [0, 0], b: [1, 0], dir: [1, 0], length: 1 };
const R = PLAYER_RADIUS,
  HULL = EYE_HEIGHT + 0.2;
const ground = (x: number, z: number) => hf.heightAt(x, z);
const run = sweepRunner(world, meta, route);
const out = arg("out");
const save = (v: unknown) => {
  if (out) writeFileSync(out, JSON.stringify(v, null, 1));
};
const f1 = (v: number) => Math.round(v * 100) / 100;
/** Failure coordinates: to the 0.1 mm, so `trace` reproduces the run exactly. */
const f4 = (v: number) => Math.round(v * 1e4) / 1e4;
let seed = 7;
const rand = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const under = (x: number, y: number, z: number) => y < ground(x, z) && inVoid(mine, x, y, z);

// ------------------------------------------------------------------ the standing points
/** What a standing point is near (the sweep samples these places twice as densely). */
type Tag =
  | "corner"
  | "narrow"
  | "low"
  | "opening"
  | "portal"
  | "slope"
  | "deck"
  | "support"
  | "prop"
  | "plain";
type MineSpot = Spot & { tunnel: string; tags: Tag[]; crawl?: true };

/** Each void segment's tunnel (mine-layout.ts mineSegments: each tunnel's line in order). */
const tunnelOfSeg: string[] = [];
for (const t of MINE_TUNNELS)
  for (let k = 0; k < tunnelLine(t).length - 1; k++) tunnelOfSeg.push(t.id);
if (tunnelOfSeg.length !== mine.count)
  throw new Error("mine audit: segments do not match the tunnels");
/** The tunnel a point is in (the first void holding it), by its segment. */
const tunnelAt = (x: number, y: number, z: number) => {
  const s = voidSector(mine, x, y, z);
  return s < 0 ? "-" : MINE_SECTORS[s]!;
};

const graph = mineSectorGraph(mine);
// (As drawn: a flight's treads, not the collision's ramp under them.)
const parts = mineParts(ground).filter((p) => p.use !== "collide");
const decks = parts.filter((p) => p.finish === "grating" || p.finish === "stair");
const supports = parts.filter((p) => p.finish === "set" || p.finish === "timber");
const props = mineProps(ground);
const propBoxes = props.map((p) => {
  const [sx, sy, sz] = MINE_MODEL_SIZE[p.model]!;
  const c = Math.abs(Math.cos(p.yaw)),
    s = Math.abs(Math.sin(p.yaw));
  const hx = (sx * c + sz * s) / 2,
    hz = (sx * s + sz * c) / 2;
  return { x0: p.x - hx, z0: p.z - hz, x1: p.x + hx, z1: p.z + hz, y0: p.y, y1: p.y + sy };
});
const near2d = (
  x: number,
  z: number,
  b: { x0: number; z0: number; x1: number; z1: number },
  d: number,
) => x > b.x0 - d && x < b.x1 + d && z > b.z0 - d && z < b.z1 + d;

function tagsOf(x: number, y: number, z: number, seg: number): Tag[] {
  const o = seg * SEG;
  const tags: Tag[] = [];
  const w = Math.min(mine.segs[o + S.wa]!, mine.segs[o + S.wb]!);
  const crown = Math.min(mine.segs[o + S.ha]!, mine.segs[o + S.hb]!);
  const len = mine.segs[o + S.len]!;
  if (w < 2.05) tags.push("narrow");
  if (crown < 3) tags.push("low");
  if (len > 0.1 && Math.abs(mine.segs[o + S.yb]! - mine.segs[o + S.ya]!) / len > 0.03)
    tags.push("slope");
  // A bend: the next or the previous segment of the tunnel turned by 12° or more.
  for (const n of [seg - 1, seg + 1]) {
    if (n < 0 || n >= mine.count || tunnelOfSeg[n] !== tunnelOfSeg[seg]) continue;
    const q = n * SEG;
    const dot =
      mine.segs[o + S.ux]! * mine.segs[q + S.ux]! + mine.segs[o + S.uz]! * mine.segs[q + S.uz]!;
    if (dot < Math.cos((12 * Math.PI) / 180)) tags.push("corner");
  }
  if (graph.openings.some((op) => Math.hypot(op.x - x, op.z - z) < op.r + 2)) tags.push("opening");
  if (MINE_PORTALS.some((p) => Math.hypot(p.x - x, p.z - z) < 40)) tags.push("portal");
  if (
    decks.some(
      (p) =>
        near2d(x, z, { x0: p.box[0], z0: p.box[2], x1: p.box[3], z1: p.box[5] }, 0.5) &&
        Math.abs(p.box[4] - y) < 1.5,
    )
  )
    tags.push("deck");
  if (
    supports.some((p) =>
      near2d(x, z, { x0: p.box[0], z0: p.box[2], x1: p.box[3], z1: p.box[5] }, 1.5),
    )
  )
    tags.push("support");
  if (propBoxes.some((b) => near2d(x, z, b, 1.5) && y > b.y0 - 1 && y < b.y1 + 0.5))
    tags.push("prop");
  return [...new Set(tags.length ? tags : (["plain"] as Tag[]))];
}

/** The void segment whose start is nearest (x, z) (for a deck's tags). */
function nearestSeg(x: number, z: number) {
  let seg = 0,
    best = Infinity;
  for (let i = 0; i < mine.count; i++) {
    const o = i * SEG;
    const d = Math.hypot(mine.segs[o + S.ax]! - x, mine.segs[o + S.az]! - z);
    if (d < best) {
      best = d;
      seg = i;
    }
  }
  return seg;
}

/** A standing point at (x, z) on the floor near `floor` in the mine, or null. */
function standAt(x: number, z: number, floor: number): (Spot & { crawl?: true }) | null {
  const y = world.supportAt(x, z, R * 0.6, floor + 1.2);
  if (!(Math.abs(y - floor) < 2.5)) return null;
  if (!inVoid(mine, x, y + 0.6, z) && y + 0.6 < ground(x, z)) return null;
  if (!world.blocked(x, y + 0.02, z, HULL, R)) return { x, y, z };
  // Room for a crouched body only (the collapse's crawl): the stance sweep's.
  if (!world.blocked(x, y + 0.02, z, hullHeight({ crouched: true }), R))
    return { x, y, z, crawl: true };
  return null;
}

function allSpots(grid: number): MineSpot[] {
  const fine = grid / 2;
  const spots: MineSpot[] = [];
  const taken = new Set<string>();
  const keep = (
    sp: (Spot & { crawl?: true }) | null,
    tunnel: string,
    seg: number,
    dense: boolean,
  ) => {
    if (!sp) return;
    // A crouch-only spot is the stance sweep's (a standing body there is in the roof).
    if (sp.crawl && !flag("stance")) return;
    const key = `${Math.round(sp.x / 0.6)},${Math.round(sp.z / 0.6)},${Math.round(sp.y / 1.5)}`;
    if (taken.has(key)) return;
    const tags = tagsOf(sp.x, sp.y, sp.z, seg);
    if (sp.crawl && !tags.includes("low")) tags.push("low");
    // The fine grid only where the places are that need it.
    if (dense && tags.length === 1 && tags[0] === "plain") return;
    taken.add(key);
    spots.push({ ...sp, tunnel, tags });
  };
  for (let i = 0; i < mine.count; i++) {
    const o = i * SEG;
    const len = mine.segs[o + S.len]!;
    if (len < 0.1) continue; // shafts: their stairs and decks below
    const ux = mine.segs[o + S.ux]!,
      uz = mine.segs[o + S.uz]!;
    for (const [step, dense] of [
      [grid, false],
      [fine, true],
    ] as const)
      for (let d = step / 2; d < len; d += step) {
        const t = d / len;
        const cx = mine.segs[o + S.ax]! + (mine.segs[o + S.bx]! - mine.segs[o + S.ax]!) * t,
          cz = mine.segs[o + S.az]! + (mine.segs[o + S.bz]! - mine.segs[o + S.az]!) * t,
          floor = mine.segs[o + S.ya]! + (mine.segs[o + S.yb]! - mine.segs[o + S.ya]!) * t,
          w = mine.segs[o + S.wa]! + (mine.segs[o + S.wb]! - mine.segs[o + S.wa]!) * t;
        // Across: the centre, then out to a hull from each wall.
        const offs = [0];
        for (let a = step; a < w - R; a += step) offs.push(a, -a);
        offs.push(w - R - 0.06, -(w - R - 0.06));
        for (const a of offs)
          keep(standAt(cx - uz * a, cz + ux * a, floor), tunnelOfSeg[i]!, i, dense);
      }
  }
  // The decks and stairs (gallery, landings, the shaft's flights and decks): a tread's middle,
  // a deck's grid.
  for (const p of decks) {
    if (p.finish === "stair") {
      const [x0, , z0, x1, y1, z1] = p.box;
      const x = (x0 + x1) / 2,
        z = (z0 + z1) / 2;
      const sp = standAt(x, z, y1);
      if (sp && Math.abs(sp.y - y1) < 0.3)
        keep(sp, tunnelAt(sp.x, sp.y + 1, sp.z), nearestSeg(x, z), false);
      continue;
    }
    const [x0, , z0, x1, y1, z1] = p.box;
    for (let x = x0 + 0.35; x <= x1 - 0.35 + 1e-6; x += Math.max(fine, 0.6))
      for (let z = z0 + 0.35; z <= z1 - 0.35 + 1e-6; z += Math.max(fine, 0.6)) {
        const sp = standAt(x, z, y1);
        if (!sp || Math.abs(sp.y - y1) > 0.3) continue;
        keep(sp, tunnelAt(sp.x, sp.y + 1, sp.z), nearestSeg(x, z), false);
      }
  }
  const only = arg("tunnels")?.split(",");
  const shard = arg("shard");
  const [k, n] = shard ? shard.split("/").map(Number) : [0, 1];
  return spots.filter((s) => !only || only.includes(s.tunnel)).filter((_, i) => i % n! === k!);
}

const line = (c: Counts) =>
  `runs ${c.runs}, ticks ${c.ticks}: back ${c.back}, bounce ${c.bounce}, stutter ${c.stutter} (air ${c.airStutter}), drop ${c.drop}, stall ${c.stall}, snag ${c.snag} (one in ${Math.round(c.ticks / Math.max(1, c.snag))}), inside ${c.inside}, fast ${c.fast}, jolt ${c.jolt}, tread ${c.tread}, slide kept ${c.slideTicks ? ((100 * c.slideKept) / c.slideTicks).toFixed(1) : "-"} % of ${c.slideTicks} slide ticks` +
  (c.frames
    ? `; view ${c.frames} frames: back ${c.vback}, shake ${c.shake}, hitch ${c.hitch}, far ${c.far}, height snaps ${c.vjump}`
    : "") +
  `; ${c.swum} runs reached water; ${(c.us / Math.max(1, c.steps)).toFixed(1)} µs a step`;

// ------------------------------------------------------------------ inventory
if (mode === "inventory") {
  const spots = allSpots(Number(arg("grid", "2.5")));
  const byTunnel = new Map<string, number>(),
    byTag = new Map<string, number>();
  for (const s of spots) {
    byTunnel.set(s.tunnel, (byTunnel.get(s.tunnel) ?? 0) + 1);
    for (const t of s.tags) byTag.set(t, (byTag.get(t) ?? 0) + 1);
  }
  console.log(`${spots.length} standing points`);
  console.log(`  by kind: ${[...byTag].map(([k, v]) => `${k} ${v}`).join(", ")}`);
  console.log(`  by sector: ${[...byTunnel].map(([k, v]) => `${k} ${v}`).join(", ")}`);
  save({
    spots: spots.length,
    byTag: Object.fromEntries(byTag),
    bySector: Object.fromEntries(byTunnel),
  });
}

// ------------------------------------------------------------------ sweep
type MineFailure = {
  tunnel: string;
  tags: Tag[];
  at: [number, number, number];
  yaw: number;
  pace: Pace;
  what: string;
};
if (mode === "sweep") {
  const grid = Number(arg("grid", "2.5")),
    secs = Number(arg("secs", "2"));
  const ticks = Math.round((secs * 1000) / TICK_MS);
  const view = flag("view"),
    stance = flag("stance");
  const spots = allSpots(grid);
  const total = zeroCounts();
  const perTunnel = new Map<string, Counts>(),
    perTag = new Map<string, Counts>();
  const failures: MineFailure[] = [];
  const t0 = performance.now();
  let done = 0;
  for (const spot of spots) {
    const c = zeroCounts();
    for (let h = 0; h < 24; h++) {
      const yaw = (h / 24) * Math.PI * 2 + 0.003;
      const paces: Pace[] = stance
        ? spot.crawl
          ? ["crouch"]
          : ["crouch", "jump"]
        : ["walk", "run", "sprint"];
      for (const pace of paces) {
        const bad = run(spot, yaw, pace, ticks, c, view && pace === "sprint" && h % 2 === 0);
        if (bad.length)
          failures.push({
            tunnel: spot.tunnel,
            tags: spot.tags,
            at: [f4(spot.x), f4(spot.y), f4(spot.z)],
            yaw: Math.round(yaw * 1000) / 1000,
            pace,
            what: bad.slice(0, 4).join("; "),
          });
      }
    }
    addCounts(total, c);
    const t = perTunnel.get(spot.tunnel) ?? zeroCounts();
    addCounts(t, c);
    perTunnel.set(spot.tunnel, t);
    for (const tag of spot.tags) {
      const g = perTag.get(tag) ?? zeroCounts();
      addCounts(g, c);
      perTag.set(tag, g);
    }
    if (++done % 500 === 0)
      console.error(
        `${done}/${spots.length} spots, ${((performance.now() - t0) / 1000).toFixed(0)} s`,
      );
  }
  const seconds = (performance.now() - t0) / 1000;
  console.log(`${spots.length} standing points in ${seconds.toFixed(0)} s`);
  console.log(`  all: ${line(total)}`);
  for (const [k, c] of perTag) console.log(`  [${k}] ${line(c)}`);
  for (const [k, c] of [...perTunnel].sort((a, b) => a[0].localeCompare(b[0])))
    console.log(`  ${k.padEnd(14)} ${line(c)}`);
  // Where the failures gather: 3 m cells, by what went wrong.
  const clusters = new Map<
    string,
    { n: number; at: [number, number, number]; tunnel: string; kinds: Set<string> }
  >();
  for (const f of failures) {
    const key = `${Math.round(f.at[0] / 3)},${Math.round(f.at[1] / 3)},${Math.round(f.at[2] / 3)}`;
    const c = clusters.get(key) ?? { n: 0, at: f.at, tunnel: f.tunnel, kinds: new Set<string>() };
    c.n++;
    for (const w of f.what.split("; "))
      c.kinds.add(w.replace(/ at (tick|frame) \d+.*$/, "").replace(/\d+ (mm|cm)/, "#"));
    clusters.set(key, c);
  }
  const top = [...clusters.values()].sort((a, b) => b.n - a.n).slice(0, 40);
  console.log(
    `  ${failures.length} runs with anything counted, in ${clusters.size} 3 m cells; the busiest:`,
  );
  for (const c of top.slice(0, 20))
    console.log(
      `    ${c.n} runs at ${c.at.map((v) => v.toFixed(1)).join(", ")} (${c.tunnel}): ${[...c.kinds].join(", ")}`,
    );
  save({
    mode,
    grid,
    secs,
    view,
    stance,
    seconds,
    spots: spots.length,
    total,
    tags: Object.fromEntries(perTag),
    tunnels: Object.fromEntries(perTunnel),
    clusters: top.map((c) => ({ ...c, kinds: [...c.kinds] })),
    failures,
  });
}

// ------------------------------------------------------------------ portals
if (mode === "portals") {
  type Row = {
    portal: string;
    how: string;
    runs: number;
    through: number;
    teleports: number;
    falls: number;
    stuck: number;
    outside: number;
  };
  const rows: Row[] = [];
  const problems: string[] = [];
  for (const p of MINE_PORTALS) {
    // The line through the mouth: from 25 m out to 30 m in (C: up its stairs, walked by the
    // route test; here the collar's door and the deck).
    if (p.id === "C") continue;
    const [dx, dz] = p.dir;
    const ax = -dz,
      az = dx;
    for (const how of ["walk", "sprint", "crouch", "jump", "angled", "turnabout"] as const)
      for (const dir of [1, -1] as const)
        for (const off of [-1.2, 0, 1.2]) {
          const row: Row = rows.find((r) => r.portal === p.id && r.how === how) ?? {
            portal: p.id,
            how,
            runs: 0,
            through: 0,
            teleports: 0,
            falls: 0,
            stuck: 0,
            outside: 0,
          };
          if (!rows.includes(row)) rows.push(row);
          // In: from 25 m out; out: from 30 m in.
          const s0 = dir > 0 ? -25 : 30;
          const sx = p.x + dx * s0 + ax * off,
            sz = p.z + dz * s0 + az * off;
          const y0 =
            dir > 0
              ? world.supportAt(sx, sz, R, ground(sx, sz) + 2)
              : world.supportAt(sx, sz, R, p.floor + 1.5);
          const body = Object.assign(newDropBody(), {
            x: sx,
            y: y0,
            z: sz,
            grounded: true,
            phase: "ground" as const,
          });
          let yaw = Math.atan2(-dx * dir, -dz * dir);
          if (how === "angled") yaw += (off >= 0 ? 1 : -1) * ((20 * Math.PI) / 180);
          const pace: Pace =
            how === "walk"
              ? "walk"
              : how === "crouch"
                ? "crouch"
                : how === "jump"
                  ? "jump"
                  : "sprint";
          let through = false,
            prev = { x: body.x, y: body.y, z: body.z };
          // (55 m at a walk or crouched takes some 25 s: 40 s for those, 12 s for the rest.)
          const ticks = Math.round(
            (pace === "walk" || pace === "crouch" ? 40000 : 12000) / TICK_MS,
          );
          let stall = 0;
          for (let i = 0; i < ticks; i++) {
            let y2 = yaw;
            if (how === "turnabout")
              y2 = yaw + (Math.floor((i * TICK_MS) / 1500) % 2 ? Math.PI : 0);
            // Steer back on line (the line's offset kept) once past a turn.
            const along = (body.x - p.x) * dx + (body.z - p.z) * dz;
            const side = (body.x - p.x) * ax + (body.z - p.z) * az;
            if (how !== "angled" && how !== "turnabout")
              y2 += Math.max(-0.3, Math.min(0.3, (side - off) * 0.15 * dir));
            stepDrop(
              world,
              meta,
              route,
              body,
              inputOf(y2, pace, pace === "jump" && i % 30 === 5),
              0,
              TICK_MS,
            );
            const jump = Math.hypot(body.x - prev.x, body.z - prev.z);
            if (jump > 1 || Math.abs(body.y - prev.y) > 1.2) {
              row.teleports++;
              problems.push(
                `${p.id} ${how} ${dir > 0 ? "in" : "out"} off ${off}: jumped ${jump.toFixed(2)} m / ${(body.y - prev.y).toFixed(2)} m at ${body.x.toFixed(1)},${body.y.toFixed(1)},${body.z.toFixed(1)}`,
              );
            }
            if (!body.grounded && body.velocityY < -12) row.falls++;
            // Out through the mountain: under the terrain and in no void.
            if (
              body.y + 1 < ground(body.x, body.z) - 0.3 &&
              !inVoid(mine, body.x, body.y + 1, body.z)
            )
              row.outside++;
            stall = jump < 0.01 ? stall + 1 : 0;
            if (how !== "turnabout" && ((dir > 0 && along > 30) || (dir < 0 && along < -20))) {
              through = true;
              break;
            }
            prev = { x: body.x, y: body.y, z: body.z };
          }
          row.runs++;
          if (how === "turnabout")
            through = Math.abs((body.x - p.x) * dx + (body.z - p.z) * dz) < 40 && row.outside === 0;
          if (through) row.through++;
          else if (stall > 20) {
            row.stuck++;
            problems.push(
              `${p.id} ${how} ${dir > 0 ? "in" : "out"} off ${off}: stuck at ${body.x.toFixed(1)},${body.y.toFixed(1)},${body.z.toFixed(1)}`,
            );
          } else
            problems.push(
              `${p.id} ${how} ${dir > 0 ? "in" : "out"} off ${off}: not through, at ${body.x.toFixed(1)},${body.y.toFixed(1)},${body.z.toFixed(1)}`,
            );
        }
  }
  for (const r of rows)
    console.log(
      `  ${r.portal} ${r.how.padEnd(10)} ${r.through}/${r.runs} through, teleports ${r.teleports}, falls ${r.falls}, stuck ${r.stuck}, in the rock ${r.outside}`,
    );
  for (const p of problems.slice(0, 40)) console.log(`    ${p}`);
  save({ mode, rows, problems });
}

// ------------------------------------------------------------------ above
if (mode === "above") {
  const secs = Number(arg("secs", "3"));
  const ticks = Math.round((secs * 1000) / TICK_MS);
  const grid = Number(arg("grid", "12"));
  let runs = 0,
    fellIn = 0,
    cameUp = 0,
    ticksDone = 0;
  const where: string[] = [];
  const nearPortal = (x: number, z: number) =>
    MINE_PORTALS.some((p) => Math.hypot(p.x - x, p.z - z) < (p.id === "C" ? 12 : 35));
  // On the mountain over the tunnels: a grid along every segment, on the terrain.
  for (let i = 0; i < mine.count; i += 2) {
    const o = i * SEG;
    const x = mine.segs[o + S.ax]!,
      z = mine.segs[o + S.az]!;
    if (Math.round(x / grid) % 1 !== 0) continue;
    if (nearPortal(x, z)) continue;
    const y = world.supportAt(x, z, R, ground(x, z) + 3);
    for (let h = 0; h < 16; h++) {
      const yaw = (h / 16) * Math.PI * 2 + 0.01;
      const body = Object.assign(newDropBody(), {
        x,
        y,
        z,
        grounded: true,
        phase: "ground" as const,
      });
      for (let k = 0; k < ticks; k++) {
        stepDrop(world, meta, route, body, inputOf(yaw, "sprint", k % 30 === 5), 0, TICK_MS);
        ticksDone++;
        if (body.y < ground(body.x, body.z) - 1 && !nearPortal(body.x, body.z)) {
          fellIn++;
          where.push(
            `fell into the mine at ${body.x.toFixed(1)},${body.y.toFixed(1)},${body.z.toFixed(1)}`,
          );
          break;
        }
      }
      runs++;
    }
  }
  // In the mine: none comes up out of it.
  const spots = allSpots(10);
  for (const s of spots) {
    if (nearPortal(s.x, s.z)) continue;
    for (let h = 0; h < 8; h++) {
      const yaw = (h / 8) * Math.PI * 2 + 0.01;
      const body = Object.assign(newDropBody(), s, { grounded: true, phase: "ground" as const });
      for (let k = 0; k < ticks; k++) {
        stepDrop(world, meta, route, body, inputOf(yaw, "sprint", k % 30 === 5), 0, TICK_MS);
        ticksDone++;
        if (body.y > ground(body.x, body.z) - 0.2 && !nearPortal(body.x, body.z)) {
          cameUp++;
          where.push(
            `came up at ${body.x.toFixed(1)},${body.y.toFixed(1)},${body.z.toFixed(1)} from ${s.x.toFixed(1)},${s.y.toFixed(1)},${s.z.toFixed(1)}`,
          );
          break;
        }
      }
      runs++;
    }
  }
  console.log(
    `${runs} runs, ${ticksDone} ticks: fell into the mine ${fellIn}, came up out of it ${cameUp}`,
  );
  for (const w of where.slice(0, 30)) console.log(`  ${w}`);
  save({ mode, runs, ticks: ticksDone, fellIn, cameUp, where });
}

// ------------------------------------------------------------------ reconcile
if (mode === "reconcile") {
  const RATES = (arg("rates", "10,15,30") ?? "").split(",").map(Number);
  const secs = Number(arg("secs", "8"));
  const session = reconcileSession(world, meta, route, rand, secs);
  /** The direction from a spot to its nearest wall (the first of 16 probes at 0.9 m blocked). */
  const wallYaw = (p: Spot) => {
    for (let a = 0; a < 16; a++) {
      const yaw = (a / 16) * Math.PI * 2;
      if (world.blocked(p.x - Math.sin(yaw) * 0.9, p.y + 0.5, p.z - Math.cos(yaw) * 0.9, 1, R))
        return yaw;
    }
    return null;
  };
  const all = allSpots(2.5);
  const wallSpots: Array<Spot & { yaw: number }> = [];
  const roomSpots: Array<Spot & { yaw: number }> = [];
  const want = Number(arg("spots", "160"));
  for (
    let tries = 0;
    tries < 20000 && (wallSpots.length < want || roomSpots.length < want / 4);
    tries++
  ) {
    const p = all[Math.floor(rand() * all.length)]!;
    const yaw = wallYaw(p);
    if (yaw !== null && wallSpots.length < want) wallSpots.push({ ...p, yaw });
    else if (yaw === null && roomSpots.length < want / 4)
      roomSpots.push({ ...p, yaw: rand() * 6.28 });
  }
  const steerAbout = (p: Spot & { yaw: number }) => {
    let yaw = p.yaw,
      pace: Pace = "sprint";
    return (i: number): DropInput => {
      if (i % 12 === 11) {
        yaw += (rand() - 0.5) * 1.6;
        pace = rand() < 0.7 ? "sprint" : rand() < 0.5 ? "run" : "walk";
      }
      return inputOf(yaw, pace);
    };
  };
  const scenarios: Array<
    [string, (p: Spot & { yaw: number }) => (i: number) => DropInput, "wall" | "room"]
  > = [
    ["pressed into the rock (90°)", (p) => () => inputOf(p.yaw + 0.003, "sprint"), "wall"],
    ["sliding along it (60°)", (p) => () => inputOf(p.yaw + Math.PI / 6, "sprint"), "wall"],
    ["sliding along it (30°)", (p) => () => inputOf(p.yaw + Math.PI / 3, "run"), "wall"],
    ["steering about the tunnels", steerAbout, "wall"],
    ["steering about the rooms", steerAbout, "room"],
  ];
  const rows: Array<{ scenario: string; net: string; hz: number; runs: number; t: Tally }> = [];
  const t0 = performance.now();
  console.log(
    `${wallSpots.length} spots by the rock, ${roomSpots.length} in the open of a room, ${secs} s a run`,
  );
  for (const [name, steerOf, where] of scenarios)
    for (const net of NETS)
      for (const hz of RATES) {
        const t = tally();
        const spots = where === "wall" ? wallSpots : roomSpots;
        for (const p of spots) session(p, steerOf(p), net, hz, t);
        rows.push({ scenario: name, net: net.name, hz, runs: spots.length, t });
        console.log(
          `${name.padEnd(30)} ${net.name.padEnd(24)} ${String(hz).padStart(2)} Hz: ${t.snaps} snapshots, corrected ${t.corr} (${((100 * t.corr) / Math.max(1, t.snaps)).toFixed(2)} %), >1 cm ${t.over1cm}, >5 cm ${t.over5cm}, >25 cm ${t.over25cm}, pushed back ${t.back}, mean ${t.corr ? ((t.sum / t.corr) * 100).toFixed(1) : "0"} cm, max ${(t.max * 100).toFixed(1)} cm; room repeated ${t.held}, skipped ${t.skipped}; corrections without a timing event ${t.unexplained}`,
        );
      }
  console.log(`${((performance.now() - t0) / 1000).toFixed(0)} s`);
  save({ mode, secs, wallSpots: wallSpots.length, roomSpots: roomSpots.length, rows });
}

// ------------------------------------------------------------------ combat
if (mode === "combat") {
  const spots = allSpots(4);
  // Shots: no ray goes through rock before its hit (sampled every 0.25 m), and its hit is on
  // rock or something solid (the point just past it not in a void, or a box).
  let rays = 0,
    leaks = 0,
    hitsRock = 0,
    hitsBox = 0,
    misses = 0;
  const leakAt: string[] = [];
  for (const s of spots) {
    for (let k = 0; k < 12; k++) {
      const a = rand() * Math.PI * 2,
        e = (rand() - 0.35) * 1.2;
      const dx = Math.cos(a) * Math.cos(e),
        dy = Math.sin(e),
        dz = Math.sin(a) * Math.cos(e);
      const ox = s.x,
        oy = s.y + 1.6,
        oz = s.z;
      const hit = world.raycast(ox, oy, oz, dx, dy, dz, 300);
      rays++;
      const dist = hit ? hit.distance : 300;
      for (let t = 0.25; t < dist - 0.15; t += 0.25) {
        const x = ox + dx * t,
          y = oy + dy * t,
          z = oz + dz * t;
        if (inRock(mine, hf, x, y, z)) {
          leaks++;
          if (leakAt.length < 30)
            leakAt.push(
              `from ${ox.toFixed(1)},${oy.toFixed(1)},${oz.toFixed(1)} dir ${dx.toFixed(2)},${dy.toFixed(2)},${dz.toFixed(2)}: rock at ${t.toFixed(2)} m, hit at ${dist.toFixed(2)} m`,
            );
          break;
        }
      }
      if (!hit) misses++;
      else if (hit.rock) hitsRock++;
      else hitsBox++;
    }
  }
  console.log(
    `shots: ${rays} rays from ${spots.length} spots: through rock ${leaks}; on rock ${hitsRock}, on boxes ${hitsBox}, nothing within 300 m ${misses}`,
  );
  for (const l of leakAt) console.log(`  ${l}`);
  // Grenades: thrown about the tunnels, none ends in rock or out of the mine but by a portal.
  let nades = 0,
    inRockEnd = 0,
    escaped = 0,
    nadeUs = 0;
  const nadeAt: string[] = [];
  for (const s of spots.filter((_, i) => i % 3 === 0)) {
    for (let k = 0; k < 4; k++) {
      const yaw = rand() * Math.PI * 2,
        pitch = (rand() - 0.3) * 1.2;
      const th = brThrowStart(
        { x: s.x, y: s.y + 1.5, z: s.z },
        yaw,
        pitch,
        rand() < 0.5 ? "over" : "under",
        world,
      );
      const n = brNadeStart(th.origin, th.velocity);
      const t0 = performance.now();
      brNadeAdvance(n, world, nadeSteps(5));
      nadeUs += (performance.now() - t0) * 1000;
      nades++;
      const nearPortal = MINE_PORTALS.some((p) => Math.hypot(p.x - n.x, p.z - n.z) < 40);
      if (inRock(mine, hf, n.x, n.y + 0.05, n.z)) {
        inRockEnd++;
        if (nadeAt.length < 20)
          nadeAt.push(
            `in rock at ${n.x.toFixed(2)},${n.y.toFixed(2)},${n.z.toFixed(2)} from ${s.x.toFixed(1)},${s.y.toFixed(1)},${s.z.toFixed(1)}`,
          );
      } else if (n.y > ground(n.x, n.z) && !nearPortal) {
        escaped++;
        if (nadeAt.length < 20)
          nadeAt.push(
            `out on the mountain at ${n.x.toFixed(2)},${n.y.toFixed(2)},${n.z.toFixed(2)}`,
          );
      }
    }
  }
  console.log(
    `grenades: ${nades} thrown: ended in rock ${inRockEnd}, out on the mountain ${escaped}; ${(nadeUs / nades).toFixed(0)} µs a grenade's flight`,
  );
  for (const l of nadeAt) console.log(`  ${l}`);
  // Loot: every spot's floor reached by a body standing on it, the item within reach.
  let loot = 0,
    unreachable = 0;
  const lootAt: string[] = [];
  for (const sp of mineLootSpots()) {
    loot++;
    const y = world.supportAt(sp.x, sp.z, 0.15, sp.y + 0.4);
    const stand = [0, 0.6, -0.6].some((d) =>
      [0, Math.PI / 2].some((a) => {
        const x = sp.x + Math.cos(a) * d,
          z = sp.z + Math.sin(a) * d;
        const fy = world.supportAt(x, z, R, y + 0.5);
        return Math.abs(fy - y) < 0.4 && !world.blocked(x, fy + 0.02, z, HULL, R);
      }),
    );
    if (!stand) {
      unreachable++;
      lootAt.push(`${sp.room} ${sp.x},${sp.y},${sp.z}`);
    }
  }
  console.log(`loot: ${loot} spots, ${unreachable} with nowhere to stand within reach`);
  for (const l of lootAt) console.log(`  ${l}`);
  save({
    mode,
    rays,
    leaks,
    hitsRock,
    hitsBox,
    misses,
    leakAt,
    nades,
    inRockEnd,
    escaped,
    nadeUs: nadeUs / nades,
    loot,
    unreachable,
  });
}

// ------------------------------------------------------------------ replay
if (mode === "replay") {
  // The runs an earlier sweep counted anything in (its --out files, comma separated), run again
  // on this code: which still count anything, by tunnel and by kind.
  const files = arg("from")!.split(",");
  const secs = Number(arg("secs", "2"));
  const ticks = Math.round((secs * 1000) / TICK_MS);
  const old: MineFailure[] = files.flatMap(
    (f) => (JSON.parse(readFileSync(f, "utf8")) as { failures: MineFailure[] }).failures,
  );
  const kinds = (w: string) =>
    w
      .split("; ")
      .map((k) =>
        k.replace(/ at (tick|frame) \d+.*$/, "").replace(/-?\d+(\.\d+)? ?(mm|cm|m)\b.*$/, "#"),
      );
  const before = new Map<string, number>(),
    after = new Map<string, number>(),
    still: MineFailure[] = [];
  const total = zeroCounts();
  for (const f of old) {
    for (const k of new Set(kinds(f.what)))
      before.set(`${f.tunnel} ${k}`, (before.get(`${f.tunnel} ${k}`) ?? 0) + 1);
    const [x, y, z] = f.at;
    const bad = run({ x, y, z }, f.yaw, f.pace, ticks, total, f.pace === "sprint");
    if (!bad.length) continue;
    still.push({ ...f, what: bad.slice(0, 4).join("; ") });
    for (const k of new Set(kinds(bad.join("; "))))
      after.set(`${f.tunnel} ${k}`, (after.get(`${f.tunnel} ${k}`) ?? 0) + 1);
  }
  console.log(`${old.length} runs replayed: ${still.length} still count anything`);
  const keys = [...new Set([...before.keys(), ...after.keys()])].sort(
    (a, b) =>
      (after.get(b) ?? 0) - (after.get(a) ?? 0) || (before.get(b) ?? 0) - (before.get(a) ?? 0),
  );
  for (const k of keys.slice(0, 60))
    console.log(
      `  ${k.padEnd(48)} ${String(before.get(k) ?? 0).padStart(5)} -> ${after.get(k) ?? 0}`,
    );
  save({
    mode,
    files,
    runs: old.length,
    still: still.length,
    before: Object.fromEntries(before),
    after: Object.fromEntries(after),
    failures: still,
  });
}

// ------------------------------------------------------------------ floors
if (mode === "floors") {
  // The rock floors (mineGround, no boxes: the stairs' and decks' steps are meant) on a fine
  // grid over every segment's plan: a neighbour higher or lower by more than a slope explains
  // is a ledge in the floor (where two voids' floors meet at different heights), a step the
  // body takes in one tick or cannot take at all.
  const G = Number(arg("grid", "0.25"));
  const cells = new Map<string, number>();
  const at = (i: number, k: number, maxY: number) => {
    const key = `${i},${k}`;
    let g = cells.get(key);
    if (g === undefined) {
      g = mineGround(mine, hf, i * G, k * G, maxY);
      cells.set(key, g);
    }
    return g;
  };
  const ledges = new Map<
    string,
    { n: number; x: number; z: number; y: number; step: number; tunnels: Set<string> }
  >();
  let points = 0;
  for (let s = 0; s < mine.count; s++) {
    const o = s * SEG;
    const len = mine.segs[o + S.len]!;
    if (len < 0.1) continue;
    const w = Math.max(mine.segs[o + S.wa]!, mine.segs[o + S.wb]!);
    const ux = mine.segs[o + S.ux]!,
      uz = mine.segs[o + S.uz]!;
    // (The round ends too: a drift running into a room's end meets its floor there.)
    for (let d = -w + R; d < len + w - R; d += G)
      for (let a = -w + R; a <= w - R; a += G) {
        if (d < 0 ? Math.hypot(d, a) > w - R : d > len ? Math.hypot(d - len, a) > w - R : false)
          continue;
        const x = mine.segs[o + S.ax]! + ux * d - uz * a,
          z = mine.segs[o + S.az]! + uz * d + ux * a;
        const floor = floorAt(mine.segs, o, d / len, x, z);
        const i = Math.round(x / G),
          k = Math.round(z / G);
        const here = at(i, k, floor + 0.6);
        if (!Number.isFinite(here) || Math.abs(here - floor) > 1) continue;
        points++;
        for (const [di, dk] of [
          [1, 0],
          [0, 1],
        ] as const) {
          const there = at(i + di, k + dk, floor + 0.6);
          if (!Number.isFinite(there) || Math.abs(there - floor) > 1) continue;
          const step = there - here;
          if (Math.abs(step) <= 0.12) continue;
          const key = `${Math.round(x / 2)},${Math.round(z / 2)}`;
          const l = ledges.get(key) ?? { n: 0, x, z, y: here, step, tunnels: new Set<string>() };
          l.n++;
          if (Math.abs(step) > Math.abs(l.step)) l.step = step;
          l.tunnels.add(tunnelOfSeg[s]!);
          ledges.set(key, l);
        }
      }
  }
  const list = [...ledges.values()].sort((a, b) => Math.abs(b.step) - Math.abs(a.step));
  console.log(
    `${points} floor points (${G} m grid): ${list.length} places with a ledge over 12 cm`,
  );
  for (const l of list.slice(0, 40))
    console.log(
      `  ${l.step > 0 ? "+" : ""}${l.step.toFixed(2)} m at ${l.x.toFixed(1)}, ${l.y.toFixed(2)}, ${l.z.toFixed(1)} (${[...l.tunnels].join(", ")}; ${l.n} edges)`,
    );
  save({ mode, grid: G, points, ledges: list.map((l) => ({ ...l, tunnels: [...l.tunnels] })) });
}

// ------------------------------------------------------------------ surface
if (mode === "surface") {
  // The drawn rock (the baked chunks as the client decodes them) against the collision's rock:
  // level rays from standing points at the knee, the chest and the head, 8 ways, to 15 m. Drawn
  // rock nearer than the collision's: the eye sees a wall the body walks into (it clips into
  // the drawing); farther: an invisible wall before the drawn one.
  const THREE = await import("three");
  const { MeshoptDecoder } = await import("meshoptimizer");
  await MeshoptDecoder.ready;
  const manifest = JSON.parse(readFileSync("public/fps/br/mine/mine.json", "utf8")) as {
    chunks: Array<{ file: string; bounds: number[] }>;
  };
  const meshes = manifest.chunks.map((c) => {
    const bytes = buf("public" + c.file);
    const view = new DataView(bytes);
    const headLen = view.getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, headLen))) as {
      origin: number[];
      scale: number;
      stride: number;
      vertexCount: number;
      indexCount: number;
      indexSize: 2 | 4;
      vertexBytes: number;
      indexBytes: number;
    };
    const start = 4 + headLen + ((4 - ((4 + headLen) % 4)) % 4);
    const n = head.vertexCount;
    const raw = new Uint8Array(n * head.stride);
    MeshoptDecoder.decodeVertexBuffer(
      raw,
      n,
      head.stride,
      new Uint8Array(bytes, start, head.vertexBytes),
    );
    const index = new Uint8Array(head.indexCount * head.indexSize);
    MeshoptDecoder.decodeIndexBuffer(
      index,
      head.indexCount,
      head.indexSize,
      new Uint8Array(bytes, start + head.vertexBytes, head.indexBytes),
    );
    const i16 = new Int16Array(raw.buffer);
    const pos = new Float32Array(n * 3);
    for (let v = 0; v < n; v++)
      for (let a = 0; a < 3; a++)
        pos[v * 3 + a] = i16[(v * head.stride) / 2 + a]! * head.scale + head.origin[a]!;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setIndex(
      new THREE.BufferAttribute(
        head.indexSize === 2 ? new Uint16Array(index.buffer) : new Uint32Array(index.buffer),
        1,
      ),
    );
    g.computeBoundingSphere();
    return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  });
  const rc = new THREE.Raycaster();
  const spots = allSpots(Number(arg("grid", "6")));
  const diffs: number[] = [];
  let rays = 0,
    nearer = 0,
    farther = 0,
    noDrawn = 0;
  const worst: string[] = [];
  for (const s of spots) {
    for (const h of [0.5, 1.2, 1.8])
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + 0.2;
        const dx = Math.cos(a),
          dz = Math.sin(a);
        const oy = s.y + h;
        const hit = world.raycast(s.x, oy, s.z, dx, 0, dz, 15);
        if (!hit || !hit.rock) continue;
        rays++;
        rc.set(new THREE.Vector3(s.x, oy, s.z), new THREE.Vector3(dx, 0, dz));
        rc.far = 20;
        const near = meshes.filter((mm) => {
          const bs = mm.geometry.boundingSphere!;
          return Math.hypot(bs.center.x - s.x, bs.center.z - s.z) < bs.radius + 20;
        });
        const drawn = rc.intersectObjects(near, false)[0];
        if (!drawn) {
          noDrawn++;
          continue;
        }
        const d = drawn.distance - hit.distance;
        diffs.push(d);
        if (d < -0.15) nearer++;
        if (d > 0.2) farther++;
        if (Math.abs(d) > 0.35 && worst.length < 40)
          worst.push(
            `${d > 0 ? "invisible wall" : "drawn rock in the way"} ${d.toFixed(2)} m from ${s.x.toFixed(1)},${oy.toFixed(1)},${s.z.toFixed(1)} toward ${dx.toFixed(2)},${dz.toFixed(2)} (${s.tunnel})`,
          );
      }
  }
  diffs.sort((x, y) => x - y);
  const q = (p: number) => diffs[Math.min(diffs.length - 1, Math.floor(diffs.length * p))]!;
  const meanAbs = diffs.reduce((x, y) => x + Math.abs(y), 0) / diffs.length;
  console.log(
    `${rays} rays to the collision's rock from ${spots.length} spots; the drawn rock minus the collision's (m): p1 ${q(0.01).toFixed(3)}, p5 ${q(0.05).toFixed(3)}, median ${q(0.5).toFixed(3)}, p95 ${q(0.95).toFixed(3)}, p99 ${q(0.99).toFixed(3)}, mean |d| ${meanAbs.toFixed(3)}; drawn nearer by > 15 cm ${nearer} (${((100 * nearer) / diffs.length).toFixed(2)} %), farther by > 20 cm ${farther} (${((100 * farther) / diffs.length).toFixed(2)} %), no drawn hit ${noDrawn}`,
  );
  for (const w of worst) console.log(`  ${w}`);
  save({
    mode,
    rays,
    quantiles: { p1: q(0.01), p5: q(0.05), p50: q(0.5), p95: q(0.95), p99: q(0.99) },
    meanAbs,
    nearer,
    farther,
    noDrawn,
    worst,
  });
}

// ------------------------------------------------------------------ crowd
if (mode === "crowd") {
  const all = allSpots(2.5);
  const places: Array<[string, Spot[]]> = [
    ["main hall (floor and gallery)", all.filter((s) => s.tunnel === "main-hall")],
    ["rail junction", all.filter((s) => s.tunnel === "junction")],
    ["T1 (rail tunnel)", all.filter((s) => s.tunnel === "t1-mid")],
    ["upper mine", all.filter((s) => s.tunnel === "upper-mine")],
    ["workshop", all.filter((s) => s.tunnel === "workshop")],
  ];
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
      const nades: BrNadeSim[] = [];
      const move: number[] = [],
        rays: number[] = [],
        nadeT: number[] = [];
      let heapUp = 0;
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
        // A grenade thrown by someone every 10 ticks; all in flight advanced.
        if (i % 10 === 0) {
          const c = bodies[i % bodies.length]!;
          const th = brThrowStart(
            { x: c.b.x, y: c.b.y + 1.5, z: c.b.z },
            c.yaw,
            0.3,
            "over",
            world,
          );
          nades.push(brNadeStart(th.origin, th.velocity));
        }
        for (const nd of nades) if (!nd.rest) brNadeAdvance(nd, world, nadeSteps(TICK_MS / 1000));
        for (let k = nades.length - 1; k >= 0; k--) if (nades[k]!.rest) nades.splice(k, 1);
        const t3 = performance.now();
        const h1 = process.memoryUsage().heapUsed;
        if (i >= 60) {
          move.push((t1 - t0) * 1000);
          rays.push((t2 - t1) * 1000);
          nadeT.push((t3 - t2) * 1000);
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
        nadesMeanUs: f1(mean(nadeT)),
        heapKbPerTick: f1(heapUp / 1024 / move.length),
      };
      rows.push(r);
      console.log(JSON.stringify(r));
    }
  // The queries a step makes, and the void segments a query's cell holds where a crowd stands.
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
    const cellSegs: number[] = [];
    for (let k = 0; k < Math.min(200, spots.length); k++) {
      const p = spots[Math.floor(rand() * spots.length)]!;
      const b = Object.assign(newDropBody(), p, { grounded: true, phase: "ground" as const });
      const yaw = rand() * 6.28;
      for (let i = 0; i < 60; i++) {
        stepDrop(counted, meta, route, b, inputOf(yaw, "sprint"), 0, TICK_MS);
        steps++;
      }
      const c = Math.floor((b.x - mine.x0) / 8),
        r = Math.floor((b.z - mine.z0) / 8);
      const cell = r * mine.cols + c;
      cellSegs.push(
        cell >= 0 && cell < mine.cols * mine.rows ? mine.start[cell + 1]! - mine.start[cell]! : 0,
      );
    }
    cellSegs.sort((a, b) => a - b);
    const r = {
      place: name,
      blockedPerStep: f1(blocked / steps),
      supportPerStep: f1(support / steps),
      segmentsInCellMedian: cellSegs[cellSegs.length >> 1],
      segmentsInCellMax: cellSegs[cellSegs.length - 1],
    };
    rows.push(r);
    console.log(JSON.stringify(r));
  }
  save({ mode, ticks, rows });
}

// ------------------------------------------------------------------ trace
if (mode === "trace") {
  const [x, y, z] = arg("at")!.split(",").map(Number) as [number, number, number];
  const yaw = Number(arg("yaw")),
    pace = arg("pace", "sprint") as Pace;
  const body = Object.assign(
    newDropBody(),
    { x, y, z },
    { grounded: true, crouched: pace === "crouch", phase: "ground" as const },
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
      `${String(i).padStart(3)} ${body.x.toFixed(4)} ${body.y.toFixed(4)} ${body.z.toFixed(4)}  d ${(body.x - x0).toFixed(4)} ${(body.y - y0).toFixed(4)} ${(body.z - z0).toFixed(4)} ${body.grounded ? "g" : "a"} ${under(body.x, body.y + 1, body.z) ? "mine" : ""}`,
    );
  }
}
