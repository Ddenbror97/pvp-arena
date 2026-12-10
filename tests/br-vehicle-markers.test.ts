import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BrSeatSync,
  brViewFor,
  brViewFrame,
  createBrMatch,
  type BrSight,
} from "@/lib/fps/br/match";
import { MinimapVehicles } from "@/lib/fps/br/minimap-vehicles";
import type { StaticWorld } from "@/lib/fps/br/static-world";
import {
  AIRCRAFT_MARKER_ID,
  aircraftYaw,
  headingDeg,
  MARKER_CODE,
  MarkerSync,
  markersFor,
  markerUpdate,
  VEHICLE_MARKERS,
  type OccupiedVehicle,
} from "@/lib/fps/br/vehicle-markers";
import { spec, type Vehicle } from "@/lib/fps/br/vehicles";
import { newAircraft } from "@/lib/fps/br/aircraft";
import type { WorldMeta } from "@/lib/fps/br/world";

/**
 * Enemy vehicle markers on the minimap (owner's spec 2026-12-10): the room's occupancy decides,
 * per viewer and within the class's radius; the client plays them back smoothly.
 */
const meta = JSON.parse(readFileSync("public/fps/br/world.v7.json", "utf8")) as WorldMeta;
/** Nobody is in sight of anybody beyond the near ring (the fog of war at its strictest). */
const blind = { visible: () => false, near: () => false, smoke: () => {} } as unknown as BrSight;
const world = {} as StaticWorld;
const R = VEHICLE_MARKERS.radiusM;

const vehicle = (id: number, kind: Vehicle["kind"], x: number, z: number): Vehicle => ({
  id,
  kind,
  condition: "good",
  x,
  y: 0,
  z,
  yaw: 0,
  speed: 0,
  pitch: 0,
  roll: 0,
  health: spec(kind).health,
  maxHealth: spec(kind).health,
  driver: -1,
  destroyed: false,
});

/** Seat 0 on foot at the origin; vehicles along +x; everyone else stays in the plane. */
function match(vehicles: Vehicle[]) {
  const state = createBrMatch(meta, 7, () => 0, [], { vehicles });
  state.phase = "active";
  Object.assign(state.seats[0]!.body, { phase: "ground", x: 0, y: 0, z: 0 });
  return state;
}
function drive(state: ReturnType<typeof match>, seat: number, id: number) {
  const v = state.vehicles[id]!,
    s = state.seats[seat]!;
  v.driver = seat;
  s.vehicle = id;
  Object.assign(s.body, { phase: "ground", x: v.x, y: 0, z: v.z });
}
function getOut(state: ReturnType<typeof match>, seat: number) {
  const s = state.seats[seat]!;
  state.vehicles[s.vehicle!]!.driver = -1;
  delete s.vehicle;
}
let clock = 1000;
const view = (state: ReturnType<typeof match>, sync: BrSeatSync, seat = 0) =>
  brViewFor(state, world, blind, seat, (clock += 67), sync, brViewFrame(state)) as ReturnType<
    typeof brViewFor
  > & { vm?: number[] };
const ids = (vm: number[] | undefined) =>
  (vm ?? []).filter((_, i) => i % 5 === 0).sort((a, b) => a - b);

describe("enemy vehicle markers: the room's side", () => {
  it("marks an occupied vehicle in range at once, and drops it the moment the driver gets out", () => {
    const state = match([vehicle(0, "sedan", 200, 0)]),
      sync = new BrSeatSync();
    expect(view(state, sync).vm).toBeUndefined(); // empty: nothing to say
    drive(state, 1, 0);
    const v1 = view(state, sync);
    expect(v1.vm).toEqual([0, MARKER_CODE.car, 200, 0, 0]);
    // Parked with the driver inside: stays, and nothing unchanged is sent again.
    for (let i = 0; i < 4; i++) expect(view(state, sync).vm).toBeUndefined();
    // Out: the very next view clears it, even if the car rolls on.
    getOut(state, 1);
    state.vehicles[0]!.speed = 8;
    state.vehicles[0]!.x += 2;
    expect(view(state, sync).vm).toEqual([]);
    expect(view(state, sync).vm).toBeUndefined();
  });

  it("only within each class's radius, by horizontal distance, with hysteresis at the edge", () => {
    const state = match([
      vehicle(0, "sedan", R.car + 5, 0),
      vehicle(1, "bike", 0, R.bike - 5),
      vehicle(2, "bike", -(R.bike + 5), 0),
    ]);
    const sync = new BrSeatSync();
    drive(state, 1, 0);
    drive(state, 2, 1);
    drive(state, 3, 2);
    expect(ids(view(state, sync).vm)).toEqual([1]);
    // The car comes in, then drives back out across the edge: held to radius + holdM.
    state.vehicles[0]!.x = R.car - 5;
    expect(ids(view(state, sync).vm)).toEqual([0, 1]);
    clock += 200;
    state.vehicles[0]!.x = R.car + VEHICLE_MARKERS.holdM - 2;
    const held = view(state, sync).vm;
    expect(held === undefined || ids(held).includes(0)).toBe(true);
    state.vehicles[0]!.x = R.car + VEHICLE_MARKERS.holdM + 2;
    expect(ids(view(state, sync).vm)).toEqual([1]);
    // Out of the hold, it needs the full radius again.
    state.vehicles[0]!.x = R.car + 2;
    expect(view(state, sync).vm).toBeUndefined();
  });

  it("never your own vehicle; never a wreck, a flooded car or a dead driver's", () => {
    const state = match([
      vehicle(0, "sedan", 50, 0),
      vehicle(1, "suv", 60, 0),
      vehicle(2, "pickup", 70, 0),
      vehicle(3, "bike", 80, 0),
    ]);
    const sync = new BrSeatSync();
    drive(state, 0, 0);
    for (let s = 1; s <= 3; s++) drive(state, s, s);
    expect(ids(view(state, sync).vm)).toEqual([1, 2, 3]);
    state.vehicles[1]!.destroyed = true;
    state.vehicles[2]!.drowned = true;
    state.seats[3]!.dead = true;
    expect(view(state, sync).vm).toEqual([]);
  });

  it("follows the room's positions at a capped rate, the appearing and going at once", () => {
    const state = match([vehicle(0, "sedan", 100, 0)]),
      sync = new BrSeatSync();
    drive(state, 1, 0);
    let sent = 0;
    for (let i = 0; i < 30; i++) {
      state.vehicles[0]!.x += 2; // 30 m/s
      if (view(state, sync).vm) sent++;
    }
    // 30 views at 15 a second (2 s): about every other one, never every one.
    expect(sent).toBeGreaterThanOrEqual(13);
    expect(sent).toBeLessThanOrEqual(16);
  });

  it("carries id, class, position and heading only, and no seat or health", () => {
    const state = match([vehicle(0, "bike", 120.4, -33.6)]),
      sync = new BrSeatSync();
    state.vehicles[0]!.yaw = -Math.PI / 2;
    drive(state, 5, 0);
    expect(view(state, sync).vm).toEqual([0, MARKER_CODE.bike, 120, -34, 270]);
  });

  it("hides who drives from vehicle rows beyond the marker radius, unless the driver is in view", () => {
    const far = R.car + 200;
    const state = match([vehicle(0, "sedan", far, 0), vehicle(1, "sedan", 150, 0)]);
    drive(state, 1, 0);
    drive(state, 2, 1);
    const sync = new BrSeatSync();
    const v = view(state, sync);
    const row = (id: number) => v.vehicles!.rows.find((r) => r[0] === id)!;
    // Far and not in sight: the car moves with nobody known in it, and no marker.
    expect(row(0)[11]).toBe(-1);
    expect(ids(v.vm)).toEqual([1]);
    expect(v.players.some((p) => p[0] === 1)).toBe(false);
    // Near: the driver is told (their own row goes out too, as before).
    expect(row(1)[11]).toBe(2);
    // The driver's own view keeps their seat in their car.
    const own = view(state, new BrSeatSync(), 1);
    expect(own.vehicles!.rows.find((r) => r[0] === 0)![11]).toBe(1);
    // In sight at that range: the driver's row is sent, so the vehicle row says who drives.
    const seeing = { ...blind, visible: () => true } as unknown as BrSight;
    const v2 = brViewFor(state, world, seeing, 0, (clock += 67), new BrSeatSync());
    expect(v2.vehicles!.rows.find((r) => r[0] === 0)![11]).toBe(1);
  });

  it("a spectator gets the watched player's markers, never their own body's, never their car", () => {
    const state = match([vehicle(0, "sedan", 2000, 0), vehicle(1, "sedan", 2100, 0)]);
    drive(state, 1, 0);
    drive(state, 2, 1);
    const me = state.seats[0]!;
    me.dead = true;
    // Watching nobody: nothing.
    expect(view(state, new BrSeatSync()).vm).toBeUndefined();
    // Watching seat 1 (who drives car 0): car 1 is near them; their own car is not hostile.
    me.spectate = 1;
    const sync = new BrSeatSync();
    expect(ids(view(state, sync).vm)).toEqual([1]);
    // A new target: starts over from that eye.
    me.spectate = 2;
    expect(ids(view(state, sync).vm)).toEqual([0]);
  });

  it("from the drop on (not the warm-up, nor aboard the plane), cleared when the match is over", () => {
    const state = match([vehicle(0, "sedan", 100, 0)]),
      sync = new BrSeatSync();
    drive(state, 1, 0);
    state.phase = "starting";
    expect(view(state, sync).vm).toBeUndefined();
    // Still dropping: the first down can drive, and those landed see them.
    state.phase = "plane";
    state.seats[0]!.body.phase = "plane";
    expect(view(state, sync).vm).toBeUndefined();
    state.seats[0]!.body.phase = "parachute";
    expect(ids(view(state, sync).vm)).toEqual([0]);
    state.seats[0]!.body.phase = "ground";
    state.phase = "active";
    clock += 200;
    state.vehicles[0]!.x += 5;
    expect(ids(view(state, sync).vm)).toEqual([0]);
    state.phase = "completed";
    expect(view(state, sync).vm).toEqual([]);
  });

  it("bots who drive are marked like anyone (the same occupancy)", () => {
    const state = match([vehicle(0, "pickup", 100, 0)]);
    expect(state.seats[9]!.bot).toBe(true);
    drive(state, 9, 0);
    expect(ids(view(state, new BrSeatSync()).vm)).toEqual([0]);
  });

  it("marks the aircraft by its pilot, out to the plane's radius at any height, by its heading", () => {
    const state = match([]);
    const a = newAircraft(1, 0, 0, -(R.plane - 50), 0);
    Object.assign(a, { y: 900 });
    state.aircraft = a;
    expect(view(state, new BrSeatSync()).vm).toBeUndefined();
    // Passenger only: nobody at the controls.
    a.passenger = 3;
    state.seats[3]!.cockpit = 1;
    expect(view(state, new BrSeatSync()).vm).toBeUndefined();
    a.pilot = 4;
    state.seats[4]!.cockpit = 0;
    const vm = view(state, new BrSeatSync()).vm!;
    expect(vm.slice(0, 4)).toEqual([AIRCRAFT_MARKER_ID, MARKER_CODE.plane, 0, -(R.plane - 50)]);
    // Seated beside the pilot: your own aircraft.
    const beside = brViewFor(state, world, blind, 3, (clock += 67), new BrSeatSync()) as {
      vm?: number[];
    };
    expect(beside.vm).toBeUndefined();
  });
});

describe("enemy vehicle markers: shared pieces", () => {
  it("headings in whole degrees 0…359 and the aircraft's horizontal heading", () => {
    expect(headingDeg(0)).toBe(0);
    expect(headingDeg(-Math.PI / 2)).toBe(270);
    expect(headingDeg(Math.PI * 2 + 0.01)).toBe(1);
    // Level, nose to −z: yaw 0. Turned 90° left about y: yaw π/2.
    expect(aircraftYaw({ qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vz: 0 })).toBeCloseTo(0, 6);
    const h = Math.PI / 4;
    expect(
      aircraftYaw({ qx: 0, qy: Math.sin(h), qz: 0, qw: Math.cos(h), vx: 0, vz: 0 }),
    ).toBeCloseTo(Math.PI / 2, 6);
    // Climbing steeply with a little bank still reads the heading.
    const p = Math.PI / 3; // pitched 60° up about x, after a yaw of 90°
    const q1 = { x: 0, y: Math.sin(h), z: 0, w: Math.cos(h) },
      q2 = { x: Math.sin(p / 2), y: 0, z: 0, w: Math.cos(p / 2) };
    const q = {
      qw: q1.w * q2.w - q1.x * q2.x - q1.y * q2.y - q1.z * q2.z,
      qx: q1.w * q2.x + q1.x * q2.w + q1.y * q2.z - q1.z * q2.y,
      qy: q1.w * q2.y - q1.x * q2.z + q1.y * q2.w + q1.z * q2.x,
      qz: q1.w * q2.z + q1.x * q2.y - q1.y * q2.x + q1.z * q2.w,
    };
    expect(aircraftYaw({ ...q, vx: 0, vz: 0 })).toBeCloseTo(Math.PI / 2, 6);
  });

  it("markerUpdate: changes in membership at once, moves at most every sendMs, repeats never", () => {
    const sync = new MarkerSync();
    const o: OccupiedVehicle = { id: 4, cls: "car", x: 10, z: 0, h: 0, driver: 2, other: -1 };
    const at = (x: number, now: number) => {
      o.x = x;
      const rec: number[] = [];
      const got = markersFor([o], { x: 0, z: 0 }, 0, sync, rec);
      return markerUpdate(sync, got, rec, now);
    };
    expect(at(10, 0)).toEqual([4, 0, 10, 0, 0]);
    expect(at(20, 50)).toBeUndefined();
    expect(at(20, 130)).toEqual([4, 0, 20, 0, 0]);
    expect(at(20, 400)).toBeUndefined();
  });
});

describe("enemy vehicle markers: the client's playback", () => {
  const sampleAt = (m: MinimapVehicles, t: number) => {
    m.sample(t + 90);
    return m.live[0]!;
  };

  it("interpolates between the room's samples, the heading the short way round", () => {
    const m = new MinimapVehicles();
    m.receive([7, 0, 0, 0, 350], 1000);
    m.receive([7, 0, 10, 0, 10], 1133);
    const mid = sampleAt(m, 1066.5);
    expect(mid.x).toBeCloseTo(5, 1);
    // 350° → 10° passes through 0°, not 180°.
    const deg = ((mid.yaw * 180) / Math.PI + 360) % 360;
    expect(Math.min(deg, 360 - deg)).toBeLessThan(1);
  });

  it("never moves backwards, holds (no running on) when samples stop, and never creeps after a stop", () => {
    const m = new MinimapVehicles();
    let last = -Infinity;
    for (let i = 0; i <= 10; i++) m.receive([1, 0, i * 4, 0, 0], 1000 + i * 133);
    for (let t = 1000; t <= 1000 + 10 * 133 + 500; t += 16) {
      const x = sampleAt(m, t).x;
      expect(x).toBeGreaterThanOrEqual(last - 1e-9);
      last = x;
    }
    // Packet loss: held at the last word, not extrapolated.
    expect(sampleAt(m, 1000 + 10 * 133 + 2000).x).toBe(40);
    // Stood still (nothing sent) for 3 s, then drives off: still there until one interval before.
    m.receive([1, 0, 44, 0, 0], 1000 + 10 * 133 + 3000);
    expect(sampleAt(m, 1000 + 10 * 133 + 2500).x).toBe(40);
  });

  it("drops a marker the room no longer lists, and starts over when the room's clock goes back", () => {
    const m = new MinimapVehicles();
    m.receive([1, 0, 0, 0, 0, 2, 1, 5, 5, 90], 1000);
    expect(m.size).toBe(2);
    m.receive([2, 1, 6, 5, 90], 1133);
    expect(m.size).toBe(1);
    expect(m.live.map((d) => d.id)).toEqual([2]);
    m.receive(undefined, 1200); // no list: unchanged
    expect(m.size).toBe(1);
    m.receive([], 1266);
    expect(m.size).toBe(0);
    m.receive([3, 2, 0, 0, 0], 50_000);
    m.receive(undefined, 1000); // a restarted room
    expect(m.size).toBe(0);
  });
});
