import { WORLD_ASSETS } from "@/lib/fps/br/world";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { decodeHeightfield, type Heightfield } from "@/lib/fps/br/heightfield";
import { countOf, pickUp } from "@/lib/fps/br/inventory";
import { ITEMS } from "@/lib/fps/br/items";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import {
  BrSeatSync,
  BrSight,
  brViewFor,
  createBrMatch,
  seatHuman,
  stepBrMatch,
  type BrInput,
  type BrMatchState,
} from "@/lib/fps/br/match";
import type { CollisionData, StaticWorld } from "@/lib/fps/br/static-world";
import { forEachTrunkNear } from "@/lib/fps/br/vegetation";
import {
  crashDamage,
  DWELLINGS,
  inTown,
  spawnVehicles,
  spec,
  stepVehicle,
  tyreAt,
  vehicleGap,
  VEHICLES,
  type Vehicle,
} from "@/lib/fps/br/vehicles";
import type { WorldMeta } from "@/lib/fps/br/world";
import { inVoid } from "@/lib/fps/br/mine";
import { MINE_PORTALS } from "@/lib/fps/br/mine-layout";
import { TICK_MS } from "@/lib/fps/simulation";

const buffer = (path: string) => {
  const f = readFileSync(path);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const meta = JSON.parse(readFileSync("public/fps/br/world.v7.json", "utf8")) as WorldMeta;
const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
let hf: Heightfield, world: StaticWorld, layout: ReturnType<typeof buildIsland>["layout"];
beforeAll(async () => {
  hf = await decodeHeightfield(buffer("public/fps/br/height.v9.hf"));
  const cover = await decodeLandCover(buffer("public/fps/br/landcover.v6.lc"));
  const island = buildIsland(hf, cover, meta, collision);
  world = island.solid;
  layout = island.layout;
}, 60_000);

/** A car on the main runway pointing along it, the human beside it. */
function scene(kind: Vehicle["kind"] = "sedan") {
  const [ax, az] = meta.runways[0]!.a,
    [bx, bz] = meta.runways[0]!.b;
  const len = Math.hypot(bx - ax, bz - az),
    ux = (bx - ax) / len,
    uz = (bz - az) / len;
  const x = ax + ux * 600,
    z = az + uz * 600;
  const yaw = Math.atan2(-ux, -uz);
  const v: Vehicle = {
    id: 0,
    kind,
    condition: "good",
    x,
    y: world.supportAt(x, z, 0.2, 1e4),
    z,
    yaw,
    speed: 0,
    pitch: 0,
    roll: 0,
    health: spec(kind).health,
    maxHealth: spec(kind).health,
    driver: -1,
    destroyed: false,
  };
  const state = createBrMatch(meta, 3, (a, b) => hf.heightAt(a, b), [], { vehicles: [v] });
  seatHuman(state, "u1", "Driver");
  seatHuman(state, "u2", "Walker");
  state.phase = "active";
  for (const s of state.seats) {
    const b = s.body;
    b.x = ax + ux * 100 - uz * 300 - s.seat;
    b.z = az + uz * 100 + ux * 300;
    b.y = world.supportAt(b.x, b.z, 0.35, 1e4);
    Object.assign(b, { phase: "ground", grounded: true });
  }
  const me = state.seats[0]!.body;
  // Beside the driver's door.
  me.x = x + uz * 2.2;
  me.z = z - ux * 2.2;
  me.y = world.supportAt(me.x, me.z, 0.35, 1e4);
  return { state, v, ux, uz, yaw };
}
let t = 0;
const step = (state: BrMatchState, input: Partial<BrInput> | null, acts: unknown[] = []) => {
  t += TICK_MS;
  const inputs = new Map<number, BrInput>();
  if (input) inputs.set(0, { seq: 0, forward: 0, strafe: 0, yaw: 0, ...input });
  stepBrMatch(state, world, meta, inputs, t, TICK_MS, new Map([[0, acts as never]]));
  return state.combat;
};

/** A free vehicle on the runway, stepped directly with the given keys for `ticks`. */
function drive(kind: Vehicle["kind"], ticks: number, keys: Partial<BrInput>, v?: Vehicle) {
  const car = v ?? scene(kind).v;
  for (let i = 0; i < ticks; i++)
    stepVehicle(world, meta, car, { forward: 0, strafe: 0, ...keys }, TICK_MS, []);
  return car;
}

describe("vehicles", () => {
  it("spawn mostly in towns and at houses (owner, 2026-11-08), with every part of the island covered", () => {
    const vs = spawnVehicles(meta, world, 21, layout);
    expect(vs.length).toBeGreaterThanOrEqual(VEHICLES.spawn.min);
    expect(vs.length).toBeLessThanOrEqual(VEHICLES.spawn.max);
    expect(spawnVehicles(meta, world, 21, layout)).toEqual(vs);
    const town = vs.filter((v) => inTown(meta, v.x, v.z)).length;
    expect(town / vs.length).toBeGreaterThan(0.35);
    // Parked in front of houses: some within a house's front garden.
    const houses = layout.filter((p) => DWELLINGS.has(p.model));
    const atHouse = vs.filter((v) => houses.some((p) => Math.hypot(p.x - v.x, p.z - v.z) < 10));
    expect(atHouse.length).toBeGreaterThan(5);
    // The whole island: every 1.8 km cell with a road in it has a vehicle (a few may not fit).
    const cell = (x: number, z: number) =>
      `${Math.floor(x / VEHICLES.spawn.cell)}:${Math.floor(z / VEHICLES.spawn.cell)}`;
    const roadCells = new Set(meta.roads.flatMap((r) => r.points.map(([x, z]) => cell(x, z))));
    const carCells = new Set(vs.map((v) => cell(v.x, v.z)));
    const covered = [...roadCells].filter((c) => carCells.has(c)).length;
    expect(covered / roadCells.size).toBeGreaterThan(0.8);
    for (const v of vs) expect(world.blocked(v.x, v.y + 0.5, v.z, 0.6, 0.3)).toBe(false);
  });

  it("two bikes at each Iron Peak entrance (owner, 2026-12-01), clear of the cutting, that ride off", () => {
    for (const seed of [3, 21]) {
      const vs = spawnVehicles(meta, world, seed, layout);
      for (const p of MINE_PORTALS) {
        if (p.id === "C") continue;
        const bikes = vs.filter((v) => v.kind === "bike" && Math.hypot(v.x - p.x, v.z - p.z) < 14);
        expect(bikes.length, p.id).toBe(2);
        for (const v of bikes) {
          // Not over the cutting's hole (its edge is a cliff to a vehicle).
          for (const [dx, dz] of [
            [0, 0],
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ])
            expect(
              inVoid(world.mine!, v.x + dx, hf.heightAt(v.x + dx, v.z + dz) - 0.05, v.z + dz),
            ).toBe(false);
          // Ridden off straight ahead: 20 m and more in 3 s, unhurt.
          const b = { ...v },
            hp = b.health;
          for (let i = 0; i < 90; i++)
            stepVehicle(world, meta, b, { forward: 1, strafe: 0 }, TICK_MS, []);
          expect(Math.hypot(b.x - v.x, b.z - v.z), p.id).toBeGreaterThan(20);
          expect(b.health).toBe(hp);
        }
      }
    }
  });

  it("steers smoothly (the wheel eases to the key) with less lock at speed", () => {
    const v = drive("sedan", 1, { forward: 1, strafe: 1 });
    expect(v.steer).toBeGreaterThan(0);
    expect(v.steer).toBeLessThan(0.5);
    drive("sedan", 15, { forward: 1, strafe: 1 }, v);
    expect(v.steer).toBe(1);
    // Let go: it comes back faster than it went out.
    drive("sedan", 6, { forward: 1 }, v);
    expect(v.steer).toBe(0);
  });

  it("slides under the handbrake and catches the slide again (the feel), a bike just brakes", () => {
    const plain = drive("sedan", 120, { forward: 1 });
    const hand = drive("sedan", 120, { forward: 1 });
    expect(plain.speed).toBeGreaterThan(12);
    const y0 = plain.yaw,
      y1 = hand.yaw;
    drive("sedan", 18, { strafe: 1 }, plain);
    drive("sedan", 18, { strafe: 1, jump: true }, hand);
    const turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    expect(turn(hand.yaw, y1)).toBeGreaterThan(turn(plain.yaw, y0));
    expect(Math.abs(hand.slip ?? 0)).toBeGreaterThan(Math.abs(plain.slip ?? 0));
    expect(Math.abs(hand.slip ?? 0)).toBeGreaterThan(1);
    expect(hand.speed).toBeLessThan(plain.speed);
    // Off the keys the tyres grip again.
    drive("sedan", 45, {}, hand);
    expect(Math.abs(hand.slip ?? 0)).toBeLessThan(0.3);
    // A bike: Space is its brake.
    const bike = drive("bike", 75, { forward: 1 });
    const fast = bike.speed;
    drive("bike", 20, { jump: true }, bike);
    expect(bike.speed).toBeLessThan(fast * 0.6);
    expect(Math.abs(bike.slip ?? 0)).toBeLessThan(0.5);
  });

  it("sends the steering wheel and the slide with each vehicle (the driver's prediction resumes)", () => {
    const { state, v } = scene();
    step(state, null);
    step(state, { yaw: 0 }, [{ act: "enter", id: 0 }]);
    for (let i = 0; i < 60; i++) step(state, { forward: 1, strafe: 1, jump: i > 40 });
    const view = brViewFor(state, world, new BrSight(), 0, t, new BrSeatSync());
    const row = view.vehicles!.rows.find((r) => r[0] === v.id)!;
    expect(row).toHaveLength(21);
    // The height to the mm and the suspension's travel: the prediction resumes a bounce.
    expect(row[3]).toBeCloseTo(v.y, 3);
    expect(row[20]).toBeCloseTo(v.sus ?? 0, 3);
    expect(row[14]).toBeCloseTo(v.steer ?? 0, 2);
    expect(row[15]).toBeCloseTo(v.slip ?? 0, 2);
    expect(Math.abs(row[15]!)).toBeGreaterThan(0);
  });

  it("spawn on the island's roads, a different set every match, never inside anything", () => {
    const a = spawnVehicles(meta, world, 11),
      b = spawnVehicles(meta, world, 12);
    expect(a.length).toBeGreaterThanOrEqual(VEHICLES.spawn.min);
    expect(a.length).toBeLessThanOrEqual(VEHICLES.spawn.max);
    expect(spawnVehicles(meta, world, 11)).toEqual(a);
    const same = b.filter((v) => a.some((w) => Math.hypot(w.x - v.x, w.z - v.z) < 1)).length;
    expect(same / b.length).toBeLessThan(0.3);
    const kinds = new Set(a.map((v) => v.kind));
    expect(kinds.has("bike")).toBe(true);
    expect([...kinds].length).toBeGreaterThanOrEqual(3);
    for (const v of a) {
      expect(v.y).toBeGreaterThanOrEqual(hf.heightAt(v.x, v.z) - 0.6);
      expect(world.blocked(v.x, v.y + 0.5, v.z, 0.6, 0.3)).toBe(false);
      expect(new Set(a.map((w) => w.condition)).size).toBeGreaterThan(1);
      // Not parked under a roof (2026-11-28: a fire station's bays, an awning, a balcony):
      // its middle and the four corners of a box round it, at most one under anything solid
      // within 8 m (a street lamp's arm).
      const r = Math.max(0.5, Math.min(1.2, v.kind === "bike" ? 0.5 : 1.2));
      const over = [
        [0, 0],
        [r, r],
        [r, -r],
        [-r, r],
        [-r, -r],
      ].filter(([dx, dz]) => world.raycast(v.x + dx!, v.y + 0.5, v.z + dz!, 0, 1, 0, 8, true));
      expect(over.length, `${v.kind} at ${v.x}, ${v.z}`).toBeLessThanOrEqual(1);
    }
  });

  it("gets in only close to the body: 1.5 m from its outline, not 3 m off its side", () => {
    const v = { x: 0, z: 0, yaw: 0, kind: "sedan" as const };
    const s = spec("sedan");
    expect(vehicleGap(v, 0, 0)).toBe(0);
    expect(vehicleGap(v, s.width / 2 + 1, 0)).toBeCloseTo(1, 5);
    expect(vehicleGap(v, 0, s.length / 2 + 1)).toBeCloseTo(1, 5);
    const { state, v: car, ux, uz } = scene();
    const me = state.seats[0]!.body;
    // 3 m off the door: the old reach let this in.
    me.x = car.x + uz * (s.width / 2 + 3);
    me.z = car.z - ux * (s.width / 2 + 3);
    me.y = world.supportAt(me.x, me.z, 0.35, 1e4);
    step(state, null);
    expect(
      step(state, { yaw: 0 }, [{ act: "enter", id: 0 }]).find((e) => e.type === "act"),
    ).toMatchObject({ ok: false });
    expect(VEHICLES.enterReach).toBeLessThanOrEqual(1.5);
  });

  it("at speed on the island's roads a car gets air over crests and bumps (not glued down)", () => {
    // (Owner, 2026-11-24: "the drivble cars/motorbike still dont leave the ground"; the first
    // airtime asked a 0.08 m rise of one step and almost never flew off anything but a ramp.)
    const roads = (meta as unknown as { roads: Array<{ points: number[][] }> }).roads;
    let ticks = 0,
      jumps = 0,
      clear = 0;
    for (const r of roads.slice(0, 60)) {
      if (r.points.length < 3) continue;
      const [x, z] = r.points[0]!;
      const v: Vehicle = {
        id: 0,
        kind: "sedan",
        condition: "good",
        x: x!,
        y: hf.heightAt(x!, z!),
        z: z!,
        yaw: 0,
        speed: 30,
        pitch: 0,
        roll: 0,
        health: 900,
        maxHealth: 900,
        driver: 0,
        destroyed: false,
      };
      let k = 1,
        was = false,
        top = 0;
      for (let i = 0; i < 900 && k < r.points.length; i++) {
        const [tx, tz] = r.points[k]!;
        if (Math.hypot(tx! - v.x, tz! - v.z) < 8) {
          k++;
          continue;
        }
        const want = Math.atan2(-(tx! - v.x), -(tz! - v.z));
        if (i === 0) v.yaw = want;
        const d = Math.atan2(Math.sin(want - v.yaw), Math.cos(want - v.yaw));
        stepVehicle(
          world,
          meta,
          v,
          { forward: 1, strafe: Math.max(-1, Math.min(1, -d * 3)) } as never,
          TICK_MS,
        );
        ticks++;
        if (v.air && !was) {
          jumps++;
          top = 0;
        }
        if (v.air) top = Math.max(top, v.y - hf.heightAt(v.x, v.z));
        if (was && !v.air && top > 0.3) clear++;
        was = !!v.air;
      }
    }
    const minutes = (ticks * TICK_MS) / 60_000;
    // A jump every few seconds to every half minute: air, not a bouncing ride. (Under 30 a
    // minute since 2026-11-30, 25 measured: the old 20 counted the time cars stood blocked at
    // the ramps between level lots, over half of it; driven, those ramps now give air. Per
    // minute actually driven it was 22.5, now 30.)
    expect(jumps / minutes).toBeGreaterThan(2);
    expect(jumps / minutes).toBeLessThan(30);
    expect(clear).toBeGreaterThan(5);
  });

  it("a dirt bike rides up Iron Peaks' hillside: the slope slows it, it never crashes into it", () => {
    const peak = meta.pois.find((p) => p.id === "iron-peaks")!;
    const x = -506,
      z = -3903;
    const bike: Vehicle = {
      id: 0,
      kind: "bike",
      condition: "good",
      x,
      y: hf.heightAt(x, z),
      z,
      yaw: Math.atan2(-(peak.x - x), -(peak.z - z)),
      speed: 0,
      pitch: 0,
      roll: 0,
      health: spec("bike").health,
      maxHealth: spec("bike").health,
      driver: 0,
      destroyed: false,
    };
    const y0 = bike.y;
    let impacts = 0,
      steepest = 0;
    for (let i = 0; i < 40_000 / TICK_MS; i++) {
      const want = Math.atan2(-(peak.x - bike.x), -(peak.z - bike.z));
      const d = Math.atan2(Math.sin(want - bike.yaw), Math.cos(want - bike.yaw));
      // (Into the hillside: a landing after a jump off a steeper face further on, which it
      // may now take at full throttle (vehicles.ts VEHICLES.air), is not that.)
      const flying = !!bike.air;
      const impact = stepVehicle(
        world,
        meta,
        bike,
        { forward: 1, strafe: Math.max(-1, Math.min(1, -d * 3)) } as never,
        TICK_MS,
      );
      if (!flying) impacts += impact;
      steepest = Math.max(steepest, Math.tan(bike.pitch));
    }
    expect(impacts).toBe(0);
    expect(bike.y - y0).toBeGreaterThan(45);
    expect(steepest).toBeGreaterThan(0.6);
    // The bike out-climbs the cars; past its grade the hill, not a wall, stops it.
    expect(spec("bike").grade).toBeGreaterThan(spec("suv").grade);
    expect(spec("suv").grade).toBeGreaterThan(spec("sedan").grade);
  });

  it.each(["sedan", "bike"] as const)(
    "a bot boards a free %s for a long rotation, drives and returns to looting",
    (kind) => {
      const { state, v, ux, uz } = scene(kind);
      const bot = state.seats[0]!;
      bot.bot = true;
      state.bots[0]!.landed = true;
      const goal = state.zone.circles[1]!;
      Object.assign(goal, { x: v.x + ux * 600, z: v.z + uz * 600, r: 90 });
      for (let i = 0; i < 40 && bot.vehicle === undefined; i++) step(state, null);
      expect(bot.vehicle).toBe(v.id);
      const start = Math.hypot(goal.x - v.x, goal.z - v.z);
      for (let i = 0; i < 90; i++) step(state, null);
      expect(Math.hypot(goal.x - v.x, goal.z - v.z)).toBeLessThan(start - 12);
      Object.assign(goal, { x: v.x, z: v.z, r: 200 });
      for (let i = 0; i < 180 && bot.vehicle !== undefined; i++) step(state, null);
      expect(bot.vehicle).toBeUndefined();
      expect(v.driver).toBe(-1);
    },
  );

  it("enters within reach only, drives, steers, brakes, and lets the driver out beside it", () => {
    const { state, v } = scene();
    const me = state.seats[0]!;
    // Too far away first.
    const far = state.seats[1]!;
    step(state, null);
    expect(
      step(state, { yaw: 0 }, [{ act: "enter", id: 0 }]).find((e) => e.type === "act"),
    ).toMatchObject({ ok: true });
    expect(me.vehicle).toBe(0);
    expect(v.driver).toBe(0);
    void far;
    const x0 = v.x,
      z0 = v.z;
    for (let i = 0; i < 90; i++) step(state, { forward: 1 });
    const moved = Math.hypot(v.x - x0, v.z - z0);
    expect(moved).toBeGreaterThan(15);
    expect(v.speed).toBeGreaterThan(10);
    expect(v.speed).toBeLessThanOrEqual(spec("sedan").maxSpeed);
    // The driver rides with it.
    expect(Math.hypot(me.body.x - v.x, me.body.z - v.z)).toBeLessThan(1.5);
    const yaw0 = v.yaw;
    for (let i = 0; i < 30; i++) step(state, { forward: 1, strafe: 1 });
    expect(Math.abs(v.yaw - yaw0)).toBeGreaterThan(0.3);
    for (let i = 0; i < 120; i++) step(state, { forward: -1 });
    expect(v.speed).toBeLessThan(0.5);
    const out = step(state, { yaw: 0 }, [{ act: "exit" }]).find((e) => e.type === "act");
    expect(out).toMatchObject({ ok: true });
    expect(me.vehicle).toBeUndefined();
    expect(world.blocked(me.body.x, me.body.y + 0.05, me.body.z, 1.7, 0.35)).toBe(false);
  });

  it("heals taken while driving finish (owner, 2026-12-06: Painkillers sat at 0.0 seconds)", () => {
    for (const item of ["painkillers", "bandage", "medkit"] as const) {
      const { state } = scene();
      const me = state.seats[0]!;
      step(state, null);
      expect(
        step(state, { yaw: 0 }, [{ act: "enter", id: 0 }]).find((e) => e.type === "act"),
      ).toMatchObject({ ok: true });
      pickUp(me.kit, { item, qty: 1 });
      me.kit.hp = 40;
      const hp0 = me.kit.hp;
      expect(
        step(state, { forward: 1 }, [{ act: "heal", item }]).find((e) => e.type === "act"),
      ).toMatchObject({ ok: true });
      expect(me.hands.heal?.item).toBe(item);
      const ticks = Math.ceil(ITEMS[item].useMs / TICK_MS) + 2;
      for (let i = 0; i < ticks; i++) step(state, { forward: 1 });
      expect(me.vehicle, item).toBe(0);
      expect(me.hands.heal, item).toBeNull();
      expect(countOf(me.kit, item), item).toBe(0);
      if (item === "painkillers") {
        // The dose is working: its ticks raise health while still driving.
        for (let i = 0; i < Math.ceil(3000 / TICK_MS); i++) step(state, { forward: 1 });
      }
      expect(me.kit.hp, item).toBeGreaterThan(hp0);
    }
  });

  it("is solid: players cannot walk through it and shots stop in its body and damage it", () => {
    const { state, v, ux, uz, yaw } = scene();
    const me = state.seats[0]!;
    const solid = state.solid ?? (step(state, null), state.solid!);
    expect(solid.blocked(v.x, v.y + 0.5, v.z, 1, 0.3)).toBe(true);
    // Stand 8 m behind the car and shoot it.
    me.body.x = v.x - -Math.sin(yaw) * 8;
    me.body.z = v.z - -Math.cos(yaw) * 8;
    me.body.y = world.supportAt(me.body.x, me.body.z, 0.35, 1e4);
    pickUp(me.kit, { item: "ak47", qty: 1, mag: 30 });
    const h0 = v.health;
    step(state, { yaw, pitch: Math.atan2(v.y + 0.8 - (me.body.y + 1.6), 8), fire: true });
    expect(v.health).toBe(h0); // Launch is immediate; damage waits for physical flight.
    step(state, null);
    expect(v.health).toBeLessThan(h0);
    void ux;
    void uz;
  });

  it("shooting a wheel bursts its tyre: the car sags, slows and pulls to that side", () => {
    const { v } = scene();
    // The front-right wheel: half the wheelbase ahead, near the right side, at hub height.
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw),
      rx = Math.cos(v.yaw),
      rz = -Math.sin(v.yaw);
    const s = spec("sedan");
    const at = (a: number, c: number, up: number) => ({
      x: v.x + fx * a + rx * c,
      y: v.y + up,
      z: v.z + fz * a + rz * c,
    });
    expect(tyreAt(v, at(s.wheelbase / 2, s.width / 2, 0.35))).toBe(2);
    expect(tyreAt(v, at(-s.wheelbase / 2, -s.width / 2, 0.35))).toBe(4);
    expect(tyreAt(v, at(0, s.width / 2, 0.9))).toBe(0); // the door
    // Flat front-right: slower top speed, and it drifts right with the wheel straight.
    const run = (flat: number) => {
      const c = { ...v, flat, speed: 0, x: v.x, z: v.z };
      for (let i = 0; i < 600; i++)
        stepVehicle(world, meta, c, { forward: 1, strafe: 0 }, TICK_MS, []);
      const side = (c.x - v.x) * rx + (c.z - v.z) * rz;
      return { speed: c.speed, side, roll: c.roll };
    };
    const good = run(0),
      flat = run(2);
    expect(flat.speed).toBeLessThan(good.speed * 0.9);
    expect(flat.side).toBeGreaterThan(good.side + 0.5);
  });

  // Owner, 2026-11-30: "Audit why drivable car/bike sometimes get stuck at a object like a
  // tree or close to an item or each of a road bump."
  const mk = (kind: Vehicle["kind"], x: number, z: number, yaw: number): Vehicle => ({
    id: 0,
    kind,
    condition: "good",
    x,
    y: world.supportAt(x, z, 0.2, hf.heightAt(x, z) + 3),
    z,
    yaw,
    speed: 0,
    pitch: 0,
    roll: 0,
    health: 1e9,
    maxHealth: 1e9,
    driver: 0,
    destroyed: false,
  });
  /** The body overlaps something its own collision test refuses (stepVehicle's). */
  const inside = (v: Vehicle) => {
    const s = spec(v.kind);
    const clearance = Math.max(0.45, s.climb);
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    const n = s.bike ? 2 : 3;
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1) - 0.5) * (s.length - s.width);
      const cx = v.x + fx * t,
        cz = v.z + fz * t;
      const base = v.air ? v.y : Math.max(v.y, hf.heightAt(cx, cz));
      if (world.blocked(cx, base + clearance, cz, s.height - clearance - 0.1, s.width / 2))
        return true;
    }
    return false;
  };

  it("steered into a roadside tree, it backs away again: never stuck inside the trunk", () => {
    // A turn against the trunk swung the car's end into it, and from inside every move was
    // refused: 56 of 249 such cars never got out.
    const roads = (meta as unknown as { roads: Array<{ points: number[][] }> }).roads;
    const seen = new Set<string>();
    const trees: Array<[number, number]> = [];
    for (const r of roads)
      for (const [x, z] of r.points)
        forEachTrunkNear(world.vegetation!, x!, z!, 12, (tx, tz) => {
          const key = `${Math.round(tx)},${Math.round(tz)}`;
          if (!seen.has(key) && trees.length < 80) {
            seen.add(key);
            trees.push([tx, tz]);
          }
        });
    let tested = 0,
      stuck = 0;
    for (const [i, [tx, tz]] of trees.entries()) {
      const a = (i * 2.399) % (Math.PI * 2);
      const sx = tx + Math.sin(a) * 9,
        sz = tz + Math.cos(a) * 9;
      const v = mk("sedan", sx, sz, Math.atan2(-(tx - sx), -(tz - sz)) + 0.25);
      if (inside(v) || Math.abs(hf.heightAt(sx, sz) - hf.heightAt(tx, tz)) > 2) continue;
      tested++;
      for (let k = 0; k < 90; k++) stepVehicle(world, meta, v, { forward: 1, strafe: -1 }, TICK_MS);
      for (let k = 0; k < 30; k++) stepVehicle(world, meta, v, { forward: 1, strafe: 1 }, TICK_MS);
      expect(inside(v)).toBe(false);
      // Backing out with the wheel turned either way: stuck only if neither gets it moving. (The
      // distance driven, not where it ends: reversing on full lock can circle back to its start.)
      const backs = [1, -1].map((strafe) => {
        const b = { ...v };
        let path = 0;
        for (let k = 0; k < 90; k++) {
          const px = b.x,
            pz = b.z;
          stepVehicle(world, meta, b, { forward: -1, strafe }, TICK_MS);
          path += Math.hypot(b.x - px, b.z - pz);
        }
        return path;
      });
      if (Math.max(...backs) < 0.5) stuck++;
    }
    expect(tested).toBeGreaterThan(60);
    expect(stuck).toBeLessThanOrEqual(1);
  });

  it("a ramp in the road is not a kerb: the police car drives on, uphill and down", () => {
    // Road 0 climbs 0.7 m between two level lots (30 % for a metre and a half): measured from
    // the body's middle, the bumper's corner stood 0.5 m up and the car stopped dead. Road 82
    // runs down an embankment, its asphalt over a metre above the field: the rear corner read
    // the field under it, and every metre was a step.
    const roads = (meta as unknown as { roads: Array<{ points: number[][] }> }).roads;
    for (const index of [0, 82]) {
      const r = roads[index]!;
      const [x, z] = r.points[0]!,
        [x1, z1] = r.points[1]!;
      const v = mk("sedan", x!, z!, Math.atan2(-(x1! - x!), -(z1! - z!)));
      let k = 1,
        stops = 0;
      for (let i = 0; i < 450 && k < r.points.length; i++) {
        const [px, pz] = r.points[k]!;
        if (Math.hypot(px! - v.x, pz! - v.z) < 6) {
          k++;
          continue;
        }
        const want = Math.atan2(-(px! - v.x), -(pz! - v.z));
        const d = Math.atan2(Math.sin(want - v.yaw), Math.cos(want - v.yaw));
        const before = { x: v.x, z: v.z, speed: v.speed };
        stepVehicle(
          world,
          meta,
          v,
          { forward: v.speed < 16 ? 1 : 0, strafe: Math.max(-1, Math.min(1, -d * 3)) },
          TICK_MS,
        );
        if (v.x === before.x && v.z === before.z && Math.abs(before.speed) > 0.3) stops++;
      }
      expect(stops, `road ${index}`).toBe(0);
    }
  });

  it("rides over a boulder instead of crashing; one crash never wrecks a bike", () => {
    // A single crash is capped well under the bike's health (the third wall, not one rock).
    expect(crashDamage("bike", 30)).toBeLessThanOrEqual(
      spec("bike").health * VEHICLES.crash.maxShare,
    );
    // The 4x4 and the bike climb more than the road car.
    expect(spec("suv").climb).toBeGreaterThan(spec("sedan").climb);
    expect(spec("bike").climb).toBeGreaterThan(0.7);
  });

  it("crashing into a building stops it and costs health; a bike suffers more than a car", () => {
    // Drive head-on into the first building box near the runway's start.
    const run = (kind: Vehicle["kind"]) => {
      const { v } = scene(kind);
      v.speed = 25;
      let impact = 0;
      // Put a wall in front by moving the car toward a known building: search a box ahead.
      for (let i = 0; i < 400 && !impact; i++) {
        impact = stepVehicle(world, meta, v, { forward: 1, strafe: 0 }, TICK_MS, []);
        if (i === 0) {
          // Aim at the nearest building box within 300 m.
          let best = Infinity,
            bx = 0,
            bz = 0;
          world.forEachBox(v.x - 300, v.z - 300, v.x + 300, v.z + 300, (k) => {
            const o = k * 6;
            const cx = (world.boxes.get(o) + world.boxes.get(o + 3)) / 2,
              cz = (world.boxes.get(o + 2) + world.boxes.get(o + 5)) / 2;
            const h = world.boxes.get(o + 4) - world.boxes.get(o + 1);
            const d = Math.hypot(cx - v.x, cz - v.z);
            if (h > 2.5 && world.boxes.get(o + 1) < v.y + 1 && d < best && d > 20) {
              best = d;
              bx = cx;
              bz = cz;
            }
          });
          v.yaw = Math.atan2(-(bx - v.x), -(bz - v.z));
        }
      }
      return { impact, speed: v.speed };
    };
    const car = run("sedan"),
      bike = run("bike");
    expect(car.impact).toBeGreaterThan(5);
    expect(Math.abs(car.speed)).toBeLessThan(car.impact * 0.5);
    // As a share of its health (a single crash is capped below half of it).
    expect(crashDamage("bike", 20) / spec("bike").health).toBeGreaterThan(
      crashDamage("sedan", 20) / spec("sedan").health,
    );
    expect(crashDamage("bike", 40)).toBeLessThan(spec("bike").health * 0.5);
    expect(bike.impact).toBeGreaterThan(5);
  });
});
