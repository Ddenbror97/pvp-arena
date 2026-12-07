/**
 * Movement at buildings, map wide (collision audit 2026-11-27: "movement becomes laggy, jittery,
 * stiff … close to building geometry"). Every building model with a doorway is walked from its
 * first door at sixteen headings, as the game steps a body and as the client draws it; the full
 * sweep (every door, both paces, both frame rates) is scripts/br/map-audit's wall-slide and
 * view-smooth, the costs are collision-bench and frame-cost.
 */
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { withDoors, type DoorSet } from "@/lib/fps/br/doors";
import {
  newDropBody,
  stepDrop,
  SWIM_DEEP,
  SWIM_HEAD,
  waterSurface,
  type DropInput,
  type Route,
} from "@/lib/fps/br/drop";
import { BrFrameView } from "@/lib/fps/br/frame-view";
import { brNadeAdvance } from "@/lib/fps/br/grenades";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { stepBody, type BrBody } from "@/lib/fps/br/movement";
import { withPanes } from "@/lib/fps/br/panes";
import {
  prismOverlaps,
  prismUnder,
  S_CORNERS,
  S_NORMALS,
  S_PLANES,
  S_Y0,
  S_Y1,
  SLANT,
} from "@/lib/fps/br/slants";
import {
  blockerDistance,
  hitNormal,
  turnBox,
  type CollisionData,
  type StaticWorld,
} from "@/lib/fps/br/static-world";
import type { Placement } from "@/lib/fps/br/layout";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";
import { EYE_HEIGHT, PLAYER_RADIUS } from "@/lib/fps/map";
import { MOVE_SPEED, TICK_MS } from "@/lib/fps/simulation";

const buffer = (path: string) => {
  const f = readFileSync(path);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8")) as WorldMeta;
const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
const route: Route = { a: [0, 0], b: [1, 0], dir: [1, 0], length: 1 };
const HULL = EYE_HEIGHT + 0.2;

let solid: StaticWorld, world: StaticWorld;
let layoutOf: (model: string) => { x: number; y: number; z: number };
let layout: Placement[];
/** The first doorway of every building model that has one. */
let doors: DoorSet["doors"];
beforeAll(async () => {
  const hf = await decodeHeightfield(buffer(`public${WORLD_ASSETS.height}`));
  const cover = await decodeLandCover(buffer(`public${WORLD_ASSETS.landcover}`));
  const isl = buildIsland(hf, cover, meta, collision);
  solid = isl.solid;
  layoutOf = (model) => isl.layout.find((p) => p.model === model)!;
  layout = isl.layout;
  world = withPanes(
    withDoors(solid, isl.doors, new Uint8Array(isl.doors.doors.length).fill(1)),
    isl.panes,
    new Uint8Array(isl.panes.count),
  );
  const seen = new Set<string>();
  doors = isl.doors.doors.filter((d) => !seen.has(d.model) && seen.add(d.model));
}, 120_000);

const heading = (h: number) => (h / 16) * Math.PI * 2 + 0.05;
const stand = (d: { x: number; z: number; y0: number }): BrBody => ({
  x: d.x,
  y: world.supportAt(d.x, d.z, PLAYER_RADIUS, d.y0 + 0.3),
  z: d.z,
  velocityY: 0,
  grounded: true,
  crouched: false,
});

describe("a hull's queries in buildings", () => {
  it("answer as the stored boxes do, in every cell a body crosses", () => {
    // The boxes alone (no trunks, decks or road surface), asked the plain way: every box of
    // the hull's cells through the coordinate store, as the queries read them before.
    const bare = Object.create(solid, {
      vegetation: { value: null },
      decks: { value: [] },
      roadTop: { value: null },
    }) as StaticWorld;
    const b = solid.boxes;
    // (A slanted wall's staircase stands for nothing: its prism does, tested over all of them.)
    const walls = solid.slants;
    const blocked = (x: number, y: number, z: number, height: number, radius: number) => {
      let hit = false;
      for (let o = 0; o < walls.length && !hit; o += SLANT)
        hit = prismOverlaps(walls, o, x, y, z, height, radius);
      solid.forEachBox(x - radius, z - radius, x + radius, z + radius, (i) => {
        if (solid.isSlantBox(i)) return;
        const o = i * 6;
        if (
          x + radius > b.get(o) + 1e-7 &&
          x - radius < b.get(o + 3) - 1e-7 &&
          z + radius > b.get(o + 2) + 1e-7 &&
          z - radius < b.get(o + 5) - 1e-7 &&
          y + height > b.get(o + 1) + 1e-7 &&
          y < b.get(o + 4) - 1e-7
        )
          hit = true;
      });
      return hit;
    };
    const support = (x: number, z: number, radius: number, maxY: number) => {
      let top = solid.hf.heightAt(x, z);
      for (let o = 0; o < walls.length; o += SLANT) {
        const t = walls[o + S_Y1]!;
        if (t > top && t <= maxY + 1e-6 && prismUnder(walls, o, x, z, radius)) top = t;
      }
      solid.forEachBox(x - radius, z - radius, x + radius, z + radius, (i) => {
        if (solid.isSlantBox(i)) return;
        const o = i * 6;
        const t = b.get(o + 4);
        if (
          t > top &&
          t <= maxY + 1e-6 &&
          x + radius > b.get(o) &&
          x - radius < b.get(o + 3) &&
          z + radius > b.get(o + 2) &&
          z - radius < b.get(o + 5)
        )
          top = t;
      });
      return top;
    };
    // A seeded scatter about every doorway, on every storey: in walls, on stairs, under slabs.
    let seed = 20261127;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    let asked = 0,
      wrong = 0,
      hits = 0;
    for (const d of doors)
      for (let n = 0; n < 240; n++) {
        const x = d.x + (random() - 0.5) * 24,
          z = d.z + (random() - 0.5) * 24,
          y = d.y0 + random() * 12 - 1,
          radius = n % 5 ? PLAYER_RADIUS : 0.05,
          height = n % 3 ? HULL : 1.2;
        const want = blocked(x, y, z, height, radius);
        if (bare.blocked(x, y, z, height, radius) !== want) wrong++;
        if (bare.supportAt(x, z, radius, y + 0.35) !== support(x, z, radius, y + 0.35)) wrong++;
        if (bare.supportAt(x, z, radius, 1e4) !== support(x, z, radius, 1e4)) wrong++;
        if (want) hits++;
        asked++;
      }
    // And round every slanted wall, on its levels (the rebuilt walls' own neighbourhoods).
    for (let o = 0; o < walls.length; o += SLANT)
      for (let n = 0; n < 24; n++) {
        const cx = (walls[o + S_CORNERS]! + walls[o + S_CORNERS + 4]!) / 2,
          cz = (walls[o + S_CORNERS + 1]! + walls[o + S_CORNERS + 5]!) / 2;
        const x = cx + (random() - 0.5) * 6,
          z = cz + (random() - 0.5) * 6,
          y = walls[o + S_Y0]! + random() * (walls[o + S_Y1]! - walls[o + S_Y0]! + 2) - 1,
          radius = n % 5 ? PLAYER_RADIUS : 0.05;
        if (bare.blocked(x, y, z, HULL, radius) !== blocked(x, y, z, HULL, radius)) wrong++;
        if (bare.supportAt(x, z, radius, y + 0.35) !== support(x, z, radius, y + 0.35)) wrong++;
        asked++;
      }
    expect(asked).toBeGreaterThan(20_000);
    // (The scatter does land in walls and floors: it is not a comparison of empty air.)
    expect(hits).toBeGreaterThan(asked / 10);
    expect(wrong).toBe(0);
  });

  it("are kept for every body at once, and an old generation of cells is let go", () => {
    // A hundred bodies spread over the island's buildings, asked in turn again and again (a
    // server's tick): none decodes another's cell out. Then far more cells than a generation
    // holds: the memory stays bounded and the answers stay right (the test above ran first).
    const hot = (
      solid as unknown as {
        hot: { young: Map<number, Float32Array>; old: Map<number, Float32Array>; bytes: number };
      }
    ).hot;
    const spots = doors.slice(0, 100);
    const walked = () =>
      spots.slice(0, 30).map((d, k) => {
        const b = stand(d);
        for (let i = 0; i < 60; i++)
          stepBody(world, b, { forward: 1, strafe: 0, yaw: heading(k), sprint: true }, TICK_MS);
        return [b.x, b.y, b.z];
      });
    const first = walked();
    for (const d of spots) solid.blocked(d.x, d.y0, d.z, HULL, PLAYER_RADIUS);
    const held = () => new Set([...hot.young.values(), ...hot.old.values()]);
    const before = held();
    for (let round = 0; round < 5; round++)
      for (const d of spots) solid.blocked(d.x, d.y0, d.z, HULL, PLAYER_RADIUS);
    // (Nothing decoded anew: the same arrays, none added.)
    const after = held();
    expect(after.size).toBe(before.size);
    for (const a of after) expect(before.has(a)).toBe(true);
    const bytes = (m: Map<number, Float32Array>) => {
      let n = 0;
      for (const a of m.values()) n += a.byteLength;
      return n;
    };
    let most = 0;
    for (let x = -1500; x <= 1500; x += 4)
      for (let z = -1500; z <= 1500; z += 4) {
        solid.blocked(x, 0, z, HULL, PLAYER_RADIUS);
        most = Math.max(most, hot.bytes);
      }
    expect(hot.old.size).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(4 << 20);
    // The same walks after all of that end where they did before, to the bit.
    expect(walked()).toEqual(first);
    expect(bytes(hot.young) + bytes(hot.old)).toBeLessThan(10 << 20);
  });
});

describe("a body along the walls of every building model", () => {
  it("slides: no step back, no stick and slip, no way into a wall, never more than its pace", () => {
    const ticks = Math.round(3000 / TICK_MS);
    const total = { back: 0, bounce: 0, stutter: 0, inside: 0, fast: 0, ticks: 0 };
    for (const d of doors)
      for (let h = 0; h < 16; h++) {
        const yaw = heading(h);
        const hx = -Math.sin(yaw),
          hz = -Math.cos(yaw);
        const b = stand(d);
        const flips: Array<[number, number]> = [];
        let still = 0,
          moving = false;
        for (let i = 0; i < ticks; i++) {
          const x0 = b.x,
            z0 = b.z;
          stepBody(world, b, { forward: 1, strafe: 0, yaw, jump: false, sprint: true }, TICK_MS);
          const mx = b.x - x0,
            mz = b.z - z0,
            len = Math.hypot(mx, mz);
          const along = mx * hx + mz * hz,
            across = mx * hz - mz * hx;
          // (Not the first ticks: a start in a doorway's frame is put right by `unstick`.)
          if (i > 2) {
            if (along < -0.005) total.back++;
            if (world.blocked(b.x, b.y + 0.36, b.z, HULL - 0.36, PLAYER_RADIUS - 0.01))
              total.inside++;
            // (A sprint's step: the corner assist spends the step's length, never more.)
            if (len > (MOVE_SPEED * 1.5 * TICK_MS) / 1000 + 1e-6) total.fast++;
          }
          if (Math.abs(across) > 0.01) {
            const sign = Math.sign(across);
            if (!flips.length || flips[flips.length - 1]![1] !== sign) flips.push([i, sign]);
            else flips[flips.length - 1]![0] = i;
            if (flips.length >= 3 && i - flips[flips.length - 3]![0] <= 6) {
              total.bounce++;
              flips.length = 0;
            }
          }
          if (len < 1e-4) still++;
          else {
            if (moving && still > 0 && still <= 3) total.stutter++;
            still = 0;
            moving = true;
          }
          total.ticks++;
        }
      }
    expect(doors.length).toBeGreaterThan(100);
    expect(total.inside).toBe(0);
    expect(total.fast).toBe(0);
    expect(total.stutter).toBe(0);
    // (Measured: 9 ticks of 180,000 give a centimetre back as the corner assist takes a body
    // round a jamb, and two runs weave once between a pair of posts.)
    expect(total.back).toBeLessThan(total.ticks / 10_000);
    expect(total.bounce).toBeLessThan(6);
  }, 120_000);
});

describe("the first-person view along the walls of every building model", () => {
  it("does not shake or lurch, and stays within a step of the body", () => {
    const FPS = 144;
    const frameMs = 1000 / FPS;
    const zero = { x: 0, y: 0, z: 0 };
    const total = { back: 0, shake: 0, far: 0, frames: 0 };
    for (const d of doors)
      for (let h = 0; h < 16; h += 2) {
        const yaw = heading(h);
        const hx = -Math.sin(yaw),
          hz = -Math.cos(yaw);
        const input = { forward: 1, strafe: 0, yaw, jump: false, sprint: true } as DropInput;
        const body = Object.assign(newDropBody(), stand(d), { phase: "ground" as const });
        const view = new BrFrameView();
        let acc = 0,
          lx = NaN,
          lz = NaN;
        const across: number[] = [];
        for (let f = 0; f < 3 * FPS; f++) {
          acc += frameMs;
          while (acc >= TICK_MS) {
            stepDrop(world, meta, route, body, input, 0, TICK_MS);
            acc -= TICK_MS;
          }
          const v = view.sample(world, meta, route, body, input, 0, acc, frameMs, zero);
          if (f > 8 && Number.isFinite(lx)) {
            const mx = v.x - lx,
              mz = v.z - lz;
            if (mx * hx + mz * hz < -0.001) total.back++;
            across.push(mx * hz - mz * hx);
            const n = across.length;
            if (
              n >= 3 &&
              Math.abs(across[n - 1]!) > 0.0004 &&
              Math.abs(across[n - 2]!) > 0.0004 &&
              Math.abs(across[n - 3]!) > 0.0004 &&
              Math.sign(across[n - 1]!) !== Math.sign(across[n - 2]!) &&
              Math.sign(across[n - 2]!) !== Math.sign(across[n - 3]!)
            )
              total.shake++;
            // The view is where the body is or is about to be: smoothing hides nothing.
            // (A sprint's step is 0.25 m; the most measured is 0.24.)
            if (Math.hypot(v.x - body.x, v.z - body.z) > 0.3) total.far++;
            total.frames++;
          }
          lx = v.x;
          lz = v.z;
        }
      }
    expect(total.frames).toBeGreaterThan(400_000);
    expect(total.shake).toBe(0);
    expect(total.far).toBe(0);
    // (Measured: 39 frames of 423,000, where the body's own step is turned by a corner.)
    expect(total.back).toBeLessThan(total.frames / 5000);
  }, 180_000);
});

describe("a prediction along the walls of every building model, reconciled", () => {
  it("is not corrected at 50, 150 or 400 ms with jitter and lost snapshots", () => {
    // The client's loop (br-arena.ts): an input a tick, stepped at once and kept until the room
    // acknowledges it; a snapshot carries the room's body after some input, the client takes
    // it and replays what is still unacknowledged. What the view would have to glide over is
    // the distance between where the prediction stood and where the replay leaves it. The
    // steering turns and changes pace as it scrapes along the walls.
    const wire = <T>(v: T) => JSON.parse(JSON.stringify(v)) as T;
    let seed = 7;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const ticks = Math.round(3000 / TICK_MS);
    for (const latency of [50, 150, 400]) {
      let worst = 0,
        replays = 0,
        longest = 0;
      for (const d of doors)
        for (let h = 0; h < 16; h += 4) {
          const start = Object.assign(newDropBody(), stand(d), { phase: "ground" as const });
          const room = wire(start),
            mine = wire(start);
          const sent: Array<{ seq: number; input: DropInput }> = [];
          const rooms: Array<typeof room> = [];
          let yaw = heading(h),
            sprint = true,
            acknowledged = -1;
          for (let i = 0; i < ticks; i++) {
            if (i % 12 === 11) {
              yaw += (random() - 0.5) * 1.6;
              sprint = random() < 0.7;
            }
            const input = { forward: 1, strafe: 0, yaw, jump: false, sprint } as DropInput;
            sent.push({ seq: i, input });
            stepDrop(world, meta, route, mine, input, 0, TICK_MS);
            // (The room steps the same inputs in order; when it does is the latency below.)
            stepDrop(world, meta, route, room, input, 0, TICK_MS);
            rooms.push(wire(room));
            // A snapshot a round trip old, give or take a third; one in twenty is lost.
            const age = Math.round((latency * (1 + (random() - 0.5) * 0.66)) / TICK_MS);
            const seq = i - Math.max(1, age);
            if (seq <= acknowledged || random() < 0.05) continue;
            acknowledged = seq;
            const before = { x: mine.x, y: mine.y, z: mine.z };
            Object.assign(mine, wire(rooms[seq]!));
            while (sent.length && sent[0]!.seq <= seq) sent.shift();
            for (const p of sent) stepDrop(world, meta, route, mine, p.input, 0, TICK_MS);
            worst = Math.max(
              worst,
              Math.hypot(mine.x - before.x, mine.y - before.y, mine.z - before.z),
            );
            longest = Math.max(longest, sent.length);
            replays++;
          }
        }
      expect(replays).toBeGreaterThan(10_000);
      expect(longest).toBeGreaterThanOrEqual(Math.floor(latency / TICK_MS));
      expect(worst, `${latency} ms`).toBe(0);
    }
  }, 180_000);
});

describe("a wall drawn at an angle (a staircase of boxes)", () => {
  it("is run along without a tick's standing: Blackwater's quay parapet", () => {
    // The parapet runs 15° off the axes: a box every 0.75 m of it, each 0.2 m further out.
    // A sprint along it caught on every one (two ticks sideways without going, of every five).
    const poi = meta.pois.find((p) => p.id === "blackwater-prison")!;
    const x = poi.x + 24.2,
      z = poi.z + 9.2;
    const b: BrBody = {
      x,
      y: world.supportAt(x, z, PLAYER_RADIUS, poi.padHeight! + 0.4),
      z,
      velocityY: 0,
      grounded: true,
      crouched: false,
    };
    const input = { forward: 1, strafe: 0, yaw: 0.05, jump: false, sprint: true };
    const step = (MOVE_SPEED * 1.5 * TICK_MS) / 1000;
    let caught = 0,
      least = Infinity;
    for (let i = 0; i < 60; i++) {
      const x0 = b.x,
        z0 = b.z;
      stepBody(world, b, input, TICK_MS);
      const along = -(b.x - x0) * Math.sin(0.05) - (b.z - z0) * Math.cos(0.05);
      least = Math.min(least, along);
      // (The wall is met from the seventh tick on.)
      if (i > 6 && Math.hypot(b.x - x0, b.z - z0) < step * 0.6) caught++;
    }
    expect(Math.hypot(b.x - x, b.z - z)).toBeGreaterThan(11);
    expect(caught).toBe(0);
    expect(least).toBeGreaterThan(0.05);
  });
});

describe("slanted walls, rebuilt from their staircases (slants.ts)", () => {
  it("stand where they are drawn, and stop sight and shots at their faces", () => {
    // Blackwater's keep (432) and quay (12), East Works' tanks, the fortress's round towers.
    expect(solid.slantCount).toBeGreaterThan(450);
    const s = solid.slants;
    let rays = 0,
      faces = 0;
    for (let w = 0; w < solid.slantCount; w++) {
      const o = w * SLANT,
        y = (s[o + S_Y0]! + s[o + S_Y1]!) / 2;
      // The long faces (edges 0 and 2), a quarter, half and three quarters along.
      for (const e of [0, 2]) {
        const ax = s[o + S_CORNERS + e * 2]!,
          az = s[o + S_CORNERS + e * 2 + 1]!,
          bx = s[o + S_CORNERS + ((e + 1) & 3) * 2]!,
          bz = s[o + S_CORNERS + ((e + 1) & 3) * 2 + 1]!;
        const nx = s[o + S_NORMALS + e * 2]!,
          nz = s[o + S_NORMALS + e * 2 + 1]!;
        for (const f of [0.25, 0.5, 0.75]) {
          const px = ax + (bx - ax) * f,
            pz = az + (bz - az) * f;
          // A hull touching the face from outside stands; a centimetre into it does not.
          const rr = PLAYER_RADIUS * (Math.abs(nx) + Math.abs(nz));
          expect(
            prismOverlaps(
              s,
              o,
              px + nx * (rr + 0.002),
              y - 0.5,
              pz + nz * (rr + 0.002),
              1,
              PLAYER_RADIUS,
            ),
          ).toBe(false);
          expect(
            prismOverlaps(
              s,
              o,
              px + nx * (rr - 0.01),
              y - 0.5,
              pz + nz * (rr - 0.01),
              1,
              PLAYER_RADIUS,
            ),
          ).toBe(true);
          // A look at it from 1.5 m stops at the face, with the face's normal.
          const hit = world.raycast(px + nx * 1.5, y, pz + nz * 1.5, -nx, 0, -nz, 3);
          rays++;
          if (hit?.kind !== "box" || hit.box !== solid.boxCount + w) continue;
          faces++;
          expect(hit.distance).toBeCloseTo(1.5, 4);
          const [hx, hy, hz] = hitNormal(world, hit, px, y, pz);
          expect(hx * nx + hz * nz).toBeCloseTo(1, 6);
          expect(hy).toBe(0);
          expect(
            blockerDistance(
              world,
              hit.box,
              undefined,
              px + nx * 1.5,
              y,
              pz + nz * 1.5,
              -nx,
              0,
              -nz,
            ),
          ).toBeCloseTo(1.5, 6);
        }
      }
    }
    // (The rest look at another wall first: the next one round a bend, a floor, a pier.)
    expect(faces).toBeGreaterThan(rays * 0.5);
  });

  it("are slid along: no tick caught, at the speed the face leaves the step", () => {
    // Sprinting at the keep's 45° walls (its rounded ends): along x into one, along z into
    // another. On the staircase the body crept for up to a second and lurched a box along.
    const poi = meta.pois.find((p) => p.id === "blackwater-prison")!;
    for (const [gx, gy, gz, h] of [
      [-8.8, 9.2, -20.8, 8],
      [-86.8, 13.8, -14.8, 12],
    ] as const) {
      const yaw = heading(h);
      const b = stand({ x: poi.x + gx, z: poi.z + gz, y0: poi.padHeight! + gy });
      const moves: number[] = [];
      // (A second along it: then the next wall of the bend.)
      for (let i = 0; i < 30; i++) {
        const x0 = b.x,
          z0 = b.z;
        stepBody(world, b, { forward: 1, strafe: 0, yaw, jump: false, sprint: true }, TICK_MS);
        moves.push(Math.hypot(b.x - x0, b.z - z0));
      }
      // At the wall by the eighth tick; then every tick the same, the step's share along it.
      const along = moves.slice(8);
      const least = Math.min(...along),
        most = Math.max(...along);
      expect(least, `${gx}, ${gz}`).toBeGreaterThan(0.15);
      expect(most - least, `${gx}, ${gz}`).toBeLessThan(0.002);
    }
  });

  it("are bounced off by grenades at their faces", () => {
    // A grenade thrown flat at the middle of every keep wall face it can reach from 2 m: it
    // comes back off the face (mirrored in its normal), never inside the wall.
    const s = solid.slants;
    let thrown = 0;
    for (let w = 0; w < solid.slantCount && thrown < 200; w++) {
      const o = w * SLANT;
      if (s[o + S_Y1]! - s[o + S_Y0]! < 3) continue;
      const nx = s[o + S_NORMALS]!,
        nz = s[o + S_NORMALS + 1]!;
      const px = (s[o + S_CORNERS]! + s[o + S_CORNERS + 2]!) / 2,
        pz = (s[o + S_CORNERS + 1]! + s[o + S_CORNERS + 3]!) / 2,
        y = s[o + S_Y0]! + 1.5;
      const hit = world.raycast(px + nx * 2, y, pz + nz * 2, -nx, 0, -nz, 2.5);
      if (hit?.kind !== "box" || hit.box !== solid.boxCount + w) continue;
      const g = {
        x: px + nx * 2,
        y,
        z: pz + nz * 2,
        vx: -nx * 12,
        vy: 0,
        vz: -nz * 12,
        n: 0,
        rest: false,
      };
      const impacts: number[] = [];
      // (Steps of 1/128 s: 2 m at 12 m/s and back.)
      for (let k = 0; k < 40; k++) {
        brNadeAdvance(g, world, 1, (i) => impacts.push(i.t));
        const plane = s[o + S_PLANES]!;
        expect(g.x * nx + g.z * nz).toBeGreaterThan(plane);
      }
      expect(impacts.length).toBeGreaterThan(0);
      // Off the face and back the way it came (mirrored: the normal part reversed).
      expect(g.vx * nx + g.vz * nz).toBeGreaterThan(0);
      thrown++;
    }
    expect(thrown).toBeGreaterThan(50);
  });
});

describe("swimming against what stands in the water (Blackwater's moat)", () => {
  const moat = () => meta.waterBodies.find((w) => w.id === "blackwater-moat")!;

  it("goes along the quay and the keep, never into them, and is never put on the bed", () => {
    // Swimming took no notice of the world: through the quay and the keep's foundations, under
    // the keep's floor, and where the water's rectangle ends inside a wall, onto the bed inside
    // it and back, five times a second (43,016 ticks inside, 1,190 such drops on this grid).
    const w = moat(),
      [x0, z0, x1, z1] = w.bounds;
    let swims = 0,
      inside = 0,
      bed = 0;
    for (let x = x0 + 4; x < x1; x += 8)
      for (let z = z0 + 4; z < z1; z += 8) {
        const ground = world.hf.heightAt(x, z);
        if (waterSurface(meta, ground, x, z) === null || w.level - ground <= 1.5) continue;
        if (world.blocked(x, w.level - SWIM_DEEP, z, SWIM_DEEP + SWIM_HEAD, PLAYER_RADIUS))
          continue;
        for (let h = 0; h < 16; h += 2) {
          const input = { forward: 1, strafe: 0, yaw: heading(h), jump: false, sprint: true };
          const b = Object.assign(newDropBody(), { x, y: w.level, z, phase: "swim" as const });
          for (let i = 0; i < 180; i++) {
            const was = b.phase;
            stepDrop(world, meta, route, b, input, 0, TICK_MS);
            if (
              b.phase === "swim" &&
              world.blocked(b.x, b.y - SWIM_DEEP, b.z, SWIM_DEEP + SWIM_HEAD, PLAYER_RADIUS)
            )
              inside++;
            // Out of the water under the surface, inside a wall: the bed.
            if (
              was === "swim" &&
              b.phase === "ground" &&
              world.blocked(b.x, b.y + 1e-4, b.z, HULL, PLAYER_RADIUS)
            )
              bed++;
          }
          swims++;
        }
      }
    // 840 on this grid since the lakes are swum only where they are drawn (drop.ts waterSurface,
    // 2026-12-06): the ground under the keep is no longer water. It was 1,272 before.
    expect(swims).toBeGreaterThan(800);
    expect(inside).toBe(0);
    expect(bed).toBe(0);
  }, 120_000);

  it("keeps a swimmer in the water to its walls, at its diagonal corners too", () => {
    // The moat's water was drawn and swum where the land cover's blurred weight is 0.35 or
    // more, which at the ring's four diagonal corners stopped a metre or two short of the
    // walls: 25 of these 560 swims from its open water sprinted into a corner, left the water
    // and dropped 3.6 m onto the bed (water-cuts.ts WALLED_WATER, 2026-12-07). The water a
    // swimmer reaches from the north arm, on a 1 m grid; from it, sprints in eight headings.
    const w = moat(),
      [x0, z0, x1, z1] = w.bounds;
    const M = 8;
    const nx = Math.ceil(x1 - x0 + 2 * M),
      nz = Math.ceil(z1 - z0 + 2 * M);
    const px = (i: number) => x0 - M + i + 0.5,
      pz = (k: number) => z0 - M + k + 0.5;
    const swim = new Uint8Array(nx * nz);
    for (let k = 0; k < nz; k++)
      for (let i = 0; i < nx; i++) {
        const x = px(i),
          z = pz(k);
        if (waterSurface(meta, world.hf.heightAt(x, z), x, z) === null) continue;
        if (world.blocked(x, w.level - SWIM_DEEP, z, SWIM_DEEP + SWIM_HEAD, PLAYER_RADIUS))
          continue;
        swim[k * nx + i] = 1;
      }
    const reached = new Uint8Array(nx * nz);
    const seed = Math.floor(192.3 - (z0 - M)) * nx + Math.floor(-446.3 - (x0 - M));
    expect(swim[seed]).toBe(1);
    const todo = [seed];
    reached[seed] = 1;
    while (todo.length) {
      const c = todo.pop()!;
      const i = c % nx,
        k = (c - i) / nx;
      for (const [di, dk] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const a = i + di,
          b = k + dk;
        if (a < 0 || b < 0 || a >= nx || b >= nz) continue;
        const n = b * nx + a;
        if (swim[n] && !reached[n]) {
          reached[n] = 1;
          todo.push(n);
        }
      }
    }
    let swims = 0,
      sunk = 0;
    for (let x = x0 + 4; x < x1; x += 8)
      for (let z = z0 + 4; z < z1; z += 8) {
        const ground = world.hf.heightAt(x, z);
        if (waterSurface(meta, ground, x, z) === null || w.level - ground <= 1.5) continue;
        if (world.blocked(x, w.level - SWIM_DEEP, z, SWIM_DEEP + SWIM_HEAD, PLAYER_RADIUS))
          continue;
        if (!reached[Math.floor(z - (z0 - M)) * nx + Math.floor(x - (x0 - M))]) continue;
        for (let h = 0; h < 16; h += 2) {
          const input = {
            forward: 1,
            strafe: 0,
            yaw: heading(h) + 0.05,
            jump: false,
            sprint: true,
          };
          const b = Object.assign(newDropBody(), { x, y: w.level, z, phase: "swim" as const });
          for (let i = 0; i < 180; i++) {
            const was = b.phase;
            stepDrop(world, meta, route, b, input, 0, TICK_MS);
            if (was === "swim" && b.phase !== "swim" && b.y < w.level - 1.5) {
              sunk++;
              break;
            }
          }
          swims++;
        }
      }
    expect(swims).toBeGreaterThan(500);
    expect(sunk).toBe(0);
  }, 120_000);

  it("gets out on each of the quay's four flights of steps", () => {
    // The flights run down the quay's face into the water (build_blackwater.mjs quay): swum at
    // from 2 m off their low ends, a swimmer steps onto the first tread and walks up them.
    const keep = layoutOf("bw-quay");
    let out = 0;
    for (const s of [1, -1])
      for (const dir of [1, -1]) {
        const x = keep.x + dir * 16,
          z = keep.z + s * 42.75;
        const yaw = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
        const b = Object.assign(newDropBody(), { x, y: moat().level, z, phase: "swim" as const });
        let top = -Infinity;
        for (let i = 0; i < 45; i++) {
          stepDrop(
            world,
            meta,
            route,
            b,
            { forward: 1, strafe: 0, yaw, jump: false, sprint: true },
            0,
            TICK_MS,
          );
          if (b.phase === "ground") top = Math.max(top, b.y);
        }
        // Up the flight to the yard (3 m over the water).
        if (top > moat().level + 2.8) out++;
      }
    expect(out).toBe(4);
  });
});

describe("every placement of every town-kit building (new-buildings collision audit 2026-11-29)", () => {
  // The town kit's designs (art/blender/br/build_towns.mjs: the towns' houses, the school, La
  // Shopping's mall and garage) at every place they stand, every turn and terrain: two
  // standing points by a wall per placement (one on the ground floor, one on the highest floor
  // a hull fits on), sixteen headings at a sprint. The full sweep (every wall-side point on a
  // 2.5 m grid, every level, 24 headings, three paces, the view, the stances, the doorways) is
  // scripts/br/map-audit's new-buildings.
  it("slides: never inside a wall, never past its pace, no stick and slip on the ground, no step back", () => {
    const kit = JSON.parse(readFileSync("art/br/assets/kit.json", "utf8")) as {
      assets: Array<{ id: string; procedural?: string }>;
    };
    const isNew = new Set(
      kit.assets.filter((a) => a.procedural === "art/blender/br/build_towns.mjs").map((a) => a.id),
    );
    const sites = layout.filter((p) => isNew.has(p.model));
    const ticks = 40,
      pace = (MOVE_SPEED * 1.5 * TICK_MS) / 1000;
    const total = { back: 0, bounce: 0, stutter: 0, inside: 0, fast: 0, ticks: 0, spots: 0 };
    const where: string[] = [];
    for (const p of sites) {
      const box = [Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      for (const raw of collision.models[p.model] ?? []) {
        const t = turnBox(raw, p.turn);
        box[0] = Math.min(box[0]!, p.x + t[0]);
        box[1] = Math.min(box[1]!, p.z + t[2]);
        box[2] = Math.max(box[2]!, p.x + t[3]);
        box[3] = Math.max(box[3]!, p.z + t[5]);
        box[4] = Math.max(box[4]!, p.y + t[4]);
      }
      // Wall-side standing points on a 2.5 m grid, every level; the first on the ground floor
      // and the first on the highest level.
      let low: { x: number; y: number; z: number } | null = null,
        high: { x: number; y: number; z: number } | null = null;
      for (let x = box[0]! + 1.17; x < box[2]! - 0.5; x += 2.5)
        for (let z = box[1]! + 1.23; z < box[3]! - 0.5; z += 2.5) {
          let max = box[4]! + 2;
          for (let level = 0; level < 12; level++) {
            const y = world.supportAt(x, z, PLAYER_RADIUS, max);
            max = y - 2;
            if (!world.blocked(x, y, z, HULL, PLAYER_RADIUS)) {
              let near = false;
              for (let a = 0; a < 8 && !near; a++)
                near = world.blocked(
                  x + Math.cos((a * Math.PI) / 4) * 1.2,
                  y + 0.5,
                  z + Math.sin((a * Math.PI) / 4) * 1.2,
                  1,
                  PLAYER_RADIUS,
                );
              if (near) {
                if (y < p.y + 1 && !low) low = { x, y, z };
                if (y > p.y + 2 && (!high || y > high.y)) high = { x, y, z };
              }
            }
            if (y <= world.hf.heightAt(x, z) + 1e-3 || y < p.y - 3) break;
          }
        }
      for (const spot of [low, high]) {
        if (!spot) continue;
        total.spots++;
        for (let h = 0; h < 16; h++) {
          const yaw = heading(h);
          const hx = -Math.sin(yaw),
            hz = -Math.cos(yaw);
          const b = { ...newDropBody(), ...spot, grounded: true, phase: "ground" as const };
          const flips: Array<[number, number]> = [];
          let still = 0,
            stillAir = false,
            moving = false;
          for (let i = 0; i < ticks; i++) {
            const x0 = b.x,
              z0 = b.z,
              was = b.grounded;
            stepDrop(
              world,
              meta,
              route,
              b,
              { forward: 1, strafe: 0, yaw, jump: false, sprint: true },
              0,
              TICK_MS,
            );
            const mx = b.x - x0,
              mz = b.z - z0,
              len = Math.hypot(mx, mz);
            const along = mx * hx + mz * hz,
              across = mx * hz - mz * hx;
            // (On the ground: a body that runs off a roof and falls past a tree's trunk is the
            // fall's case, not a wall's; see the audit's report.)
            if (i > 2 && was && b.grounded) {
              if (along < -0.005) total.back++;
              if (world.blocked(b.x, b.y + 0.36, b.z, HULL - 0.36, PLAYER_RADIUS - 0.01)) {
                total.inside++;
                where.push(
                  `${p.model} #${layout.indexOf(p)} inside at ${b.x.toFixed(2)},${b.y.toFixed(2)},${b.z.toFixed(2)}`,
                );
              }
              if (len > pace + 1e-6) {
                total.fast++;
                where.push(
                  `${p.model} #${layout.indexOf(p)} fast at ${b.x.toFixed(2)},${b.y.toFixed(2)},${b.z.toFixed(2)}`,
                );
              }
            }
            if (Math.abs(across) > 0.01) {
              const sign = Math.sign(across);
              if (!flips.length || flips[flips.length - 1]![1] !== sign) flips.push([i, sign]);
              else flips[flips.length - 1]![0] = i;
              if (flips.length >= 3 && i - flips[flips.length - 3]![0] <= 6) {
                total.bounce++;
                flips.length = 0;
              }
            }
            if (len < 1e-4) {
              still++;
              if (!b.grounded) stillAir = true;
            } else {
              if (moving && still > 0 && still <= 3 && !stillAir) {
                total.stutter++;
                where.push(
                  `${p.model} #${layout.indexOf(p)} stutter at ${b.x.toFixed(2)},${b.y.toFixed(2)},${b.z.toFixed(2)}`,
                );
              }
              still = 0;
              stillAir = false;
              moving = true;
            }
            total.ticks++;
          }
        }
      }
    }
    expect(sites.length).toBeGreaterThan(1500);
    expect(total.spots).toBeGreaterThan(sites.length);
    expect(where).toEqual([]);
    expect(total.inside).toBe(0);
    expect(total.fast).toBe(0);
    expect(total.stutter).toBe(0);
    expect(total.back).toBeLessThan(total.ticks / 10_000);
    expect(total.bounce).toBeLessThan(total.ticks / 20_000);
  }, 180_000);
});

describe("a step down beside what blocks but is no floor (collision sweep, 2026-12-04)", () => {
  // The roadside motel by the downtown gateway: an upper-storey window's glass stands 0.227 m
  // proud of the annex roof below it (scripts/br/map-audit pane-floors). Running off the
  // motel's edge onto that roof, the step was taken at the feet's old height and the tick then
  // put the body down on the roof inside the glass; the next tick's rescue (unstick) carried it
  // out up to 0.25 m in one tick: steps back of 36 mm three ticks running, then a tick of
  // 0.40 m at a run (2.4 times the pace). Now the move into the glass is refused where the
  // body would stand, and the corner assist takes it round.
  it("never moves faster than its pace, never back, and never stands inside the glass", () => {
    const motel = layout.find(
      (p) => p.model === "roadside-motel" && Math.hypot(p.x - 951.6, p.z - 332.6) < 1,
    );
    expect(motel, "the motel by the downtown gateway").toBeDefined();
    for (const [start, yaw, pace] of [
      [[955.76, 17.329, 324.315], 4.715, 0.6],
      [[955.76, 17.329, 324.315], 4.454, 0.6],
      [[955.76, 17.329, 326.815], 5.501, 0.6],
      [[955.76, 17.329, 324.315], 4.715, 1],
    ] as const) {
      const body = Object.assign(newDropBody(), {
        x: start[0],
        y: start[1],
        z: start[2],
        grounded: true,
        phase: "ground" as const,
      });
      const input = { forward: 1, strafe: 0, yaw, jump: false, sprint: pace === 1 } as DropInput;
      const step = (pace === 1 ? MOVE_SPEED * 1.5 : MOVE_SPEED) * (TICK_MS / 1000);
      for (let i = 0; i < 45; i++) {
        const x0 = body.x,
          z0 = body.z;
        stepDrop(world, meta, route, body, input, 0, TICK_MS);
        const mx = body.x - x0,
          mz = body.z - z0;
        expect(Math.hypot(mx, mz), `tick ${i}`).toBeLessThanOrEqual(step * 1.02);
        expect(mx * -Math.sin(yaw) + mz * -Math.cos(yaw), `tick ${i}`).toBeGreaterThan(-0.005);
        if (body.grounded)
          expect(world.blocked(body.x, body.y + 1e-4, body.z, HULL, PLAYER_RADIUS)).toBe(false);
      }
    }
  });
});

describe("in the air by what blocks overhead or is no floor (collision sweep, 2026-12-04)", () => {
  const sprint = (yaw: number, jump: boolean) =>
    ({ forward: 1, strafe: 0, yaw, jump, sprint: true }) as DropInput;
  // A jump through a Northfield apartment block's stairwell door met the door's head at the top
  // of the jump and stood two ticks in the air (0 m, 0 m) before falling on through.
  it("goes on under a door's head in a jump, a sprint's step every tick", () => {
    const block = layout.find(
      (p) => p.model === "apartment" && Math.hypot(p.x - 1487.7, p.z - 2470.6 * -1) < 30,
    );
    expect(block, "the apartment block in Northfield").toBeDefined();
    const body = Object.assign(newDropBody(), {
      x: 1479.07,
      y: 37.61,
      z: -2463.37,
      grounded: true,
      phase: "ground" as const,
    });
    for (let i = 0; i < 16; i++) {
      const x0 = body.x;
      stepDrop(world, meta, route, body, sprint(1.574, i === 5), 0, TICK_MS);
      expect(x0 - body.x, `tick ${i}`).toBeGreaterThan(0.24);
      expect(world.blocked(body.x, body.y + 0.36, body.z, HULL - 0.36, PLAYER_RADIUS - 0.01)).toBe(
        false,
      );
    }
  });
  // Off the silo cluster's top, past a tree: the fall went into the trunk's top under the crown,
  // and hung inside it (every move refused) until it landed and was put out.
  it("falls past a tree's trunk, never inside it", () => {
    const body = Object.assign(newDropBody(), {
      x: 523.641,
      y: 47.819,
      z: -1002.733,
      grounded: true,
      phase: "ground" as const,
    });
    let fell = false;
    for (let i = 0; i < 70; i++) {
      stepDrop(world, meta, route, body, sprint(1.574, false), 0, TICK_MS);
      if (!body.grounded) fell = true;
      expect(
        solid.blocked(body.x, body.y + 0.36, body.z, HULL - 0.36, PLAYER_RADIUS - 0.01),
        `tick ${i} at ${body.x.toFixed(2)},${body.y.toFixed(2)},${body.z.toFixed(2)}`,
      ).toBe(false);
    }
    expect(fell).toBe(true);
  });
});

describe("pitched roofs as drawn (world pitch-v1, 2026-12-04)", () => {
  // A house's roof stood as a staircase of 30 cm voxels: up it the feet rose 0, 0.3, 0, 0.3 a
  // tick, down it they fell the same. Its slope is a ramp of 10 cm slices now
  // (art/blender/br/roof_ramps.mjs): a steady rise every tick, no tread.
  const run = (yaw: number) =>
    ({ forward: 1, strafe: 0, yaw, jump: false, sprint: false }) as DropInput;
  const walk = (start: readonly [number, number, number], yaw: number, ticks: number) => {
    const body = Object.assign(newDropBody(), {
      x: start[0],
      y: start[1],
      z: start[2],
      grounded: true,
      phase: "ground" as const,
    });
    const rises: number[] = [];
    for (let i = 0; i < ticks; i++) {
      const y0 = body.y;
      stepDrop(world, meta, route, body, run(yaw), 0, TICK_MS);
      expect(body.grounded, `tick ${i}`).toBe(true);
      rises.push(body.y - y0);
    }
    return rises;
  };
  it("walks up and down a house's roof a little every tick", () => {
    const house = layout.find((p) => p.model === "house" && Math.hypot(p.x + 764, p.z - 3772) < 15);
    expect(house, "the house by -764, 3772").toBeDefined();
    // (From the eave: its first tick is on the eave's flat.)
    const up = walk([-764.19, 15.255, 3771.046], 3.145, 12).slice(1);
    for (const [i, d] of up.entries()) {
      expect(d, `up, tick ${i}`).toBeGreaterThan(0.08);
      expect(d, `up, tick ${i}`).toBeLessThan(0.22);
    }
    const down = walk([-764.18, 17.346, 3773.4], 0.003, 13);
    for (const [i, d] of down.entries()) {
      expect(-d, `down, tick ${i}`).toBeGreaterThan(0.08);
      expect(-d, `down, tick ${i}`).toBeLessThan(0.22);
    }
  });
});
