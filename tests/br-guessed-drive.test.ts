import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { BrInputQueue } from "../workers/fps/br-input";
import { BrGuessedDrive } from "../workers/fps/br-guessed-drive";
import { RoomClock } from "../workers/fps/room-clock";
import { decodeHeightfield, Heightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import {
  BrSeatSync,
  BrSight,
  brReplayAfter,
  brViewFor,
  createBrMatch,
  seatHuman,
  stepBrMatch,
  type BrInput,
} from "@/lib/fps/br/match";
import { StaticWorld, type CollisionData } from "@/lib/fps/br/static-world";
import { brDriveOf, spec, stepVehicle, type DriveInput, type Vehicle } from "@/lib/fps/br/vehicles";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";
import { TICK_MS } from "@/lib/fps/simulation";

/**
 * A driver weaving A/D over a link that is late now and then (owner, 2026-12-14: "it feels laggy
 * driving a motorbike and going left/right"). The room bridges a late input with the keys held
 * and skips it when it lands; a guess that held the old steering swung the bike's heading back
 * on the driver's screen at the next snapshot. The room now re-steps its guesses with the real
 * inputs (workers/fps/br-guessed-drive.ts), as it does on foot (br-guessed-steps.ts).
 */
const buffer = (path: string) => {
  const f = readFileSync(path);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8")) as WorldMeta;
const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
let hf: Heightfield, island: StaticWorld;
beforeAll(async () => {
  hf = await decodeHeightfield(buffer(`public${WORLD_ASSETS.height}`));
  const cover = await decodeLandCover(buffer(`public${WORLD_ASSETS.landcover}`));
  island = buildIsland(hf, cover, meta, collision).solid;
}, 60_000);

function rng(seed: number) {
  return () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}
const KINDS = ["sedan", "suv", "pickup", "bike"] as const;
const CONDITIONS = ["good", "used", "damaged"] as const;
/** A vehicle row as the client reads it (vehicle-renderer.ts rowVehicle). */
const rowVehicle = (b: number[]): Vehicle => ({
  id: b[0]!,
  kind: KINDS[b[1]!] ?? "sedan",
  condition: CONDITIONS[b[13]!] ?? "good",
  x: b[2]!,
  y: b[3]!,
  z: b[4]!,
  yaw: b[5]!,
  pitch: b[6]!,
  roll: b[7]!,
  speed: b[8]!,
  health: b[9]!,
  maxHealth: b[10]!,
  driver: b[11]!,
  destroyed: b[12] === 1,
  steer: b[14] ?? 0,
  slip: b[15] ?? 0,
  flat: b[16] ?? 0,
  vy: b[17] ?? 0,
  air: b[18] === 1,
  drowned: b[19] === 1,
  sus: b[20] ?? 0,
});

/** 20 s of weaving on the runway; the heading swings over 0.5° a snapshot put on the driver. */
function weave(kind: Vehicle["kind"], guessed: boolean, seed = 7) {
  const random = rng(seed);
  const [ax, az] = meta.runways[0]!.a,
    [bx, bz] = meta.runways[0]!.b;
  const len = Math.hypot(bx - ax, bz - az),
    ux = (bx - ax) / len,
    uz = (bz - az) / len;
  const x = ax + ux * 300,
    z = az + uz * 300;
  const v: Vehicle = {
    id: 0,
    kind,
    condition: "good",
    x,
    y: island.supportAt(x, z, 0.2, 1e4),
    z,
    yaw: Math.atan2(-ux, -uz),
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
  state.phase = "active";
  for (const s of state.seats) {
    Object.assign(s.body, { phase: "ground", grounded: true });
    s.body.x = ax + ux * 100 - uz * 300 - s.seat;
    s.body.z = az + uz * 100 + ux * 300;
    s.body.y = island.supportAt(s.body.x, s.body.z, 0.35, 1e4);
  }
  const me = state.seats[0]!;
  me.body.x = x + uz * 2.2;
  me.body.z = z - ux * 2.2;
  me.body.y = island.supportAt(me.body.x, me.body.z, 0.35, 1e4);
  let clock = TICK_MS;
  stepBrMatch(
    state,
    island,
    meta,
    new Map([[0, { seq: 0, forward: 0, strafe: 0, yaw: 0 }]]),
    clock,
    TICK_MS,
    new Map([[0, [{ act: "enter", id: 0 } as never]]]),
  );
  expect(me.vehicle).toBe(0);
  const drive = (car: Vehicle, input: DriveInput) =>
    stepVehicle(island, meta, car, input, TICK_MS, state.vehicles);
  const queue = new BrInputQueue();
  const record = guessed ? queue.drive : new BrGuessedDrive();
  const roomClock = new RoomClock();
  let serverT = 11,
    clientT = 0,
    acc = 0,
    seq = 0,
    upArrive = 0,
    downArrive = 0,
    bridged = 0;
  const inbox: Array<{ at: number; input: BrInput }> = [];
  const snaps: Array<{ at: number; seq: number; lead?: number; row: number[] }> = [];
  let pending: BrInput[] = [];
  const swings: number[] = [];
  let car: Vehicle | null = null;
  while (clientT < 20_000) {
    const frame = 1000 / 60;
    // The room: its timer fires every ~34.7 ms (workerd), each firing runs the ticks due.
    for (; serverT <= clientT + frame; serverT += 34.7) {
      while (inbox.length && inbox[0]!.at <= serverT) {
        const got = inbox.shift()!;
        queue.push(got.input, got.at);
      }
      const n = roomClock.due(serverT);
      for (let i = 0; i < n; i++) {
        // (br.ts step, for the one human.)
        const input = queue.take(clock, serverT, n - 1 - i);
        const inputs = new Map<number, BrInput>();
        if (input) {
          inputs.set(0, input);
          if (queue.bridged) bridged++;
          if (guessed) record.before(state.vehicles[0], queue.bridged, queue.paid, drive);
        }
        clock += TICK_MS;
        stepBrMatch(state, island, meta, inputs, clock, TICK_MS);
        const drove = me.drove;
        delete me.drove;
        if (guessed)
          record.after(state.vehicles[0], !!input && queue.bridged, drove, queue.lead, drive);
        const own = guessed ? record.view : null;
        if (own) me.ownVehicle = own;
        else delete me.ownVehicle;
        me.lead = queue.lead || undefined;
      }
      if (!n) continue;
      downArrive = Math.max(downArrive, serverT + 40 + (random() - 0.5) * 30);
      const view = brViewFor(state, island, new BrSight(), 0, clock, new BrSeatSync());
      const row = view.vehicles?.rows.find((r) => r[0] === 0);
      if (row) snaps.push({ at: downArrive, seq: view.you.seq, lead: view.you.lead, row });
    }
    clientT += frame;
    // The driver's client: 30 inputs a second, weaving A/D every 0.4 s, each predicted at once.
    for (acc += frame; acc >= TICK_MS; acc -= TICK_MS) {
      const strafe = Math.floor(clientT / 400) % 2 ? 1 : -1;
      const input: BrInput = { seq: ++seq, forward: 1, strafe, yaw: 0 };
      pending.push(input);
      if (car) drive(car, input);
      // One packet in eight 60–120 ms late (in order: a later one waits for it).
      const late = random() < 1 / 8 ? 60 + random() * 60 : 0;
      upArrive = Math.max(upArrive, clientT + 40 + (random() - 0.5) * 30 + late);
      inbox.push({ at: upArrive, input });
    }
    // Reconcile (br-arena.ts): the room's vehicle, then the inputs it has not seen.
    while (snaps.length && snaps[0]!.at <= clientT) {
      const snap = snaps.shift()!;
      const was = car && { ...car };
      car = rowVehicle(snap.row);
      pending = pending.filter((p) => p.seq > snap.seq);
      for (const p of brReplayAfter(
        pending.map((input) => ({ input })),
        snap.lead,
      ))
        drive(car, p.input);
      if (was && clientT > 2000)
        swings.push(Math.abs(Math.atan2(Math.sin(car.yaw - was.yaw), Math.cos(car.yaw - was.yaw))));
    }
  }
  expect(state.vehicles[0]!.speed).toBeGreaterThan(10);
  expect(bridged).toBeGreaterThan(100);
  const deg = swings.map((r) => (r * 180) / Math.PI);
  return { swings: deg.filter((d) => d > 0.5).length, max: Math.max(...deg) };
}

describe("a driver weaving over a link with late packets", () => {
  it.each(["bike", "sedan"] as const)(
    "the %s's heading swings back only without the room's re-stepped guesses",
    (kind) => {
      const before = weave(kind, false),
        after = weave(kind, true);
      console.log(`${kind}: before`, before, "after", after);
      expect(before.swings).toBeGreaterThan(5);
      expect(after.swings).toBe(0);
      expect(after.max).toBeLessThan(0.5);
    },
    120_000,
  );

  it("lets go when something else changed the vehicle (a shot), and leaves it where it is", () => {
    const record = new BrGuessedDrive();
    const flat = (car: Vehicle, input: DriveInput) => {
      car.x += input.strafe;
      return 0;
    };
    const v = { id: 1, x: 0, health: 100 } as unknown as Vehicle;
    const step = (bridged: boolean, input: DriveInput, lead: number, paid: DriveInput[] = []) => {
      record.before(v, bridged, paid, flat);
      flat(v, input);
      record.after(v, bridged, { input, to: brDriveOf(v) }, lead, flat);
    };
    step(false, { forward: 1, strafe: -1 }, 0);
    step(true, { forward: 1, strafe: -1 }, 1);
    expect(record.view).toMatchObject({ x: -1 });
    v.health = 90;
    step(false, { forward: 1, strafe: 1 }, 0, [{ forward: 1, strafe: 1 }]);
    expect(record.view).toBeNull();
    expect(v.x).toBe(-1);
  });
});
