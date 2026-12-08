import { describe, expect, it } from "vitest";
import {
  newDropBody,
  planeRoute,
  stepDrop,
  type DropBody,
  type DropInput,
} from "@/lib/fps/br/drop";
import {
  BrFrameView,
  BrVehicleView,
  BrChaseLook,
  BrFollowHeight,
  CHASE_HOLD_MS,
} from "@/lib/fps/br/frame-view";
import { Heightfield } from "@/lib/fps/br/heightfield";
import { StaticWorld } from "@/lib/fps/br/static-world";
import type { BrInput } from "@/lib/fps/br/match";
import { spec, stepVehicle, type Vehicle } from "@/lib/fps/br/vehicles";
import type { WorldMeta } from "@/lib/fps/br/world";
import { MOVE_SPEED, TICK_MS } from "@/lib/fps/simulation";
import { BrInputQueue } from "../workers/fps/br-input";

const world = new StaticWorld(
  new Heightfield(2, 2, 10000, new Float32Array(4)),
  [],
  { models: {} },
  null,
);
const meta = { waterBodies: [] } as unknown as WorldMeta;
const route = planeRoute(7);
const none = { x: 0, y: 0, z: 0 };
const grounded = (): DropBody => ({
  ...newDropBody(),
  phase: "ground",
  grounded: true,
  x: 0,
  y: 0,
  z: 0,
});

/**
 * The arena's loop: fixed 30 Hz steps under a display's frames. Returns the camera position
 * each frame, with the frame view or (as before) the stepped body itself.
 */
function run(
  hz: number,
  frames: number,
  inputAt: (ms: number) => DropInput,
  smooth: boolean,
  start = grounded,
) {
  const body = start();
  const view = new BrFrameView();
  const frameMs = 1000 / hz;
  let accumulator = 0,
    now = 0;
  const out: Array<{ x: number; y: number; z: number; at: number }> = [];
  for (let f = 0; f < frames; f++) {
    now += frameMs;
    accumulator += frameMs;
    while (accumulator >= TICK_MS) {
      accumulator -= TICK_MS;
      stepDrop(world, meta, route, body, inputAt(now), 60_000 + now, TICK_MS);
    }
    const p = smooth
      ? view.sample(
          world,
          meta,
          route,
          body,
          inputAt(now),
          60_000 + now,
          accumulator,
          frameMs,
          none,
        )
      : body;
    out.push({ x: p.x, y: p.y, z: p.z, at: now });
  }
  return out;
}
const steps = (path: Array<{ x: number; z: number }>) =>
  path.slice(1).map((p, i) => Math.hypot(p.x - path[i]!.x, p.z - path[i]!.z));
const forward = (): DropInput => ({ forward: 1, strafe: 0, yaw: 0 });

describe("BR frame view (2026-11-09: running felt laggy, unlike 1v1)", () => {
  it("moves the camera every frame at a steady rate instead of in 30 Hz jumps", () => {
    for (const hz of [60, 144, 240]) {
      const perFrame = (MOVE_SPEED * 1000) / hz / 1000;
      // Before: at 144 Hz the camera stood still most frames, then jumped a whole step.
      const before = steps(run(hz, hz * 2, forward, false)).slice(20);
      if (hz > 60) expect(before.filter((d) => d === 0).length).toBeGreaterThan(before.length / 2);
      expect(Math.max(...before)).toBeGreaterThan(perFrame * 1.9);
      // Now: every frame moves by the frame's share of the speed, within 2 %.
      const after = steps(run(hz, hz * 2, forward, true)).slice(20);
      for (const d of after) expect(Math.abs(d - perFrame)).toBeLessThan(perFrame * 0.02);
    }
  });

  it("covers the same ground as the fixed steps: no extra speed, no drift", () => {
    const stepped = run(144, 144 * 3, forward, false).at(-1)!;
    const seen = run(144, 144 * 3, forward, true).at(-1)!;
    // The view leads the last step by the elapsed part of the next one, never more.
    const lead = Math.hypot(seen.x - stepped.x, seen.z - stepped.z);
    expect(lead).toBeLessThanOrEqual((MOVE_SPEED * TICK_MS) / 1000 + 1e-6);
    expect(Math.abs(seen.x - stepped.x)).toBeLessThan(1e-6);
  });

  it("starts on the frame a key goes down and eases out the difference without a pop", () => {
    // Standing, then W pressed 10 ms after a fixed step (23 ms before the next one).
    const press = 500 + 10;
    const input = (ms: number): DropInput => ({ forward: ms >= press ? 1 : 0, strafe: 0, yaw: 0 });
    const path = run(240, 480, input, true);
    const first = path.findIndex((p, i) => i > 0 && p.z !== path[i - 1]!.z);
    // Moving within one frame of the press, not at the next 30 Hz step.
    expect(path[first]!.at - press).toBeLessThan(1000 / 240 + 1e-6);
    // No frame ever moves more than the speed allows plus the bounded easing (2 m/s).
    const perFrame = MOVE_SPEED / 240;
    for (const d of steps(path)) expect(d).toBeLessThanOrEqual(perFrame + 2 / 240 + 1e-6);
    // Stopping: the view settles on the body (no lasting offset).
    const stop = (ms: number): DropInput => ({ forward: ms < 700 ? 1 : 0, strafe: 0, yaw: 0 });
    const seen = run(240, 600, stop, true).at(-1)!;
    const stepped = run(240, 600, stop, false).at(-1)!;
    expect(Math.hypot(seen.x - stepped.x, seen.z - stepped.z)).toBeLessThan(0.01);
  });

  it("follows a server correction as it is smoothed, without trailing it", () => {
    // Standing still; the server moved the body 2 m and the arena decays the offset (90 ms).
    for (const hz of [144, 10]) {
      const view = new BrFrameView();
      const body = grounded();
      const frameMs = 1000 / hz;
      const idle: DropInput = { forward: 0, strafe: 0, yaw: 0 };
      const correction = { x: 0, y: 0, z: 0 };
      view.sample(world, meta, route, body, idle, 60_000, 0, frameMs, correction);
      body.x = 2; // reconciled to the server…
      correction.x = -2; // …with the offset that keeps the picture where it was
      let previous = 0;
      const frames = Math.ceil(600 / frameMs);
      for (let f = 0; f < frames; f++) {
        correction.x *= Math.exp(-Math.min(100, frameMs) / 90);
        const p = view.sample(
          world,
          meta,
          route,
          body,
          idle,
          60_000,
          0,
          Math.min(100, frameMs),
          correction,
        );
        // Monotonic toward the body: never a pop backwards, never an overshoot.
        expect(p.x).toBeGreaterThanOrEqual(previous - 1e-9);
        expect(p.x).toBeLessThanOrEqual(2 + 1e-9);
        previous = p.x;
      }
      // There within 0.6 s (the arena's own smoothing takes about 0.3 s).
      expect(2 - previous, `${hz} Hz`).toBeLessThan(0.1);
    }
  });

  it("is continuous in the air too, and snaps on a teleport instead of gliding", () => {
    const chute = (): DropBody => ({
      ...newDropBody(),
      phase: "parachute",
      x: 0,
      y: 400,
      z: 0,
      velocityY: -6,
      vx: 0,
      vz: -12,
    });
    const before = run(144, 288, forward, false, chute);
    const after = run(144, 288, forward, true, chute);
    const fall = (p: Array<{ y: number }>) => p.slice(1).map((q, i) => p[i]!.y - q.y);
    // Before: most frames did not descend at all. Now every frame does, by a similar amount.
    expect(fall(before).filter((d) => d === 0).length).toBeGreaterThan(144);
    const drops = fall(after).slice(30);
    expect(Math.min(...drops)).toBeGreaterThan(0);
    expect(Math.max(...drops) / Math.min(...drops)).toBeLessThan(1.5);
    // A correction too large to be an error (a teleport) is taken at once.
    const view = new BrFrameView();
    const body = grounded();
    view.sample(world, meta, route, body, forward(), 60_000, 0, 7, none);
    body.x = 500;
    const p = view.sample(world, meta, route, body, forward(), 60_000, 0, 7, none);
    expect(p.x).toBeCloseTo(500, 3);
    // The previewed body is a copy: the predicted body is never touched.
    expect(body.z).toBe(0);
  });
});

describe("lying down in the frame view (owner, 2026-11-29: the weapon lagged lying down)", () => {
  it("moves the way down every frame, not in 30 Hz steps", () => {
    const body = grounded();
    const view = new BrFrameView();
    const hz = 144,
      frameMs = 1000 / hz;
    let accumulator = 0,
      now = 0;
    const lie = (): DropInput => ({ forward: 0, strafe: 0, yaw: 0, prone: true });
    const ts: number[] = [];
    for (let f = 0; f < hz; f++) {
      now += frameMs;
      accumulator += frameMs;
      while (accumulator >= TICK_MS) {
        accumulator -= TICK_MS;
        stepDrop(world, meta, route, body, lie(), 60_000 + now, TICK_MS);
      }
      const p = view.sample(
        world,
        meta,
        route,
        body,
        lie(),
        60_000 + now,
        accumulator,
        frameMs,
        none,
      );
      ts.push(p.body.proneT ?? 0);
    }
    // On the way down (not yet flat): every frame a little further, never held for a frame.
    const going = ts.findIndex((t) => t > 0);
    const flat = ts.findIndex((t) => t >= 1);
    expect(going).toBeGreaterThanOrEqual(0);
    expect(flat).toBeGreaterThan(going + 10);
    for (let i = going + 1; i < flat; i++) expect(ts[i]!, `frame ${i}`).toBeGreaterThan(ts[i - 1]!);
  });
});

describe("the frame view on a staircase", () => {
  // A flight like Blackwater Prison's: 5 cm risers, 46 % up along -z, 3 m wide, with a landing.
  const RISE = 0.05,
    RUN = 0.108,
    STEPS = 97;
  const boxes: number[][] = [];
  for (let i = 0; i < STEPS; i++)
    boxes.push([-1.5, 0, -(i + 1) * RUN, 1.5, (i + 1) * RISE, -i * RUN]);
  boxes.push([-1.5, 0, -STEPS * RUN - 4, 1.5, STEPS * RISE, -STEPS * RUN]);
  const stairs = new StaticWorld(
    new Heightfield(2, 2, 10000, new Float32Array(4)),
    [{ model: "flight", x: 0, y: 0, z: 0, turn: 0, poi: "test" }],
    { models: { flight: boxes } },
    null,
  );
  const climb = (down: boolean, hz: number) => {
    const top = STEPS * RISE;
    const body: DropBody = {
      ...newDropBody(),
      phase: "ground",
      grounded: true,
      x: 0,
      y: down ? top : 0,
      z: down ? -STEPS * RUN - 1.5 : 1.5,
    };
    // Forward is -z at yaw 0: up the flight; half a turn walks back down it.
    const input: DropInput = { forward: 1, strafe: 0, yaw: down ? Math.PI : 0, sprint: true };
    const view = new BrFrameView();
    const frameMs = 1000 / hz;
    let acc = 0,
      back = 0,
      apart = 0,
      highest = body.y,
      last: number | null = null;
    // (Until the far end of the flight: 12 m at a sprint.)
    for (let f = 0; f < hz * 1.8; f++) {
      acc += frameMs;
      while (acc >= TICK_MS) {
        acc -= TICK_MS;
        stepDrop(stairs, meta, route, body, input, 60_000, TICK_MS);
      }
      const p = view.sample(stairs, meta, route, body, input, 60_000, acc, frameMs, none);
      const along = down ? p.z : -p.z;
      if (last !== null && along < last - 0.002) back++;
      last = along;
      apart = Math.max(apart, Math.hypot(p.x - body.x, p.z - body.z));
      highest = Math.max(highest, body.y);
    }
    return { back, apart, y: body.y, highest };
  };

  it("follows the body up and down the flight without stalling or stepping back", () => {
    for (const hz of [60, 144]) {
      const up = climb(false, hz);
      expect(up.highest, `up ${hz}`).toBeGreaterThan(STEPS * RISE - 0.01);
      expect(up.back, `up ${hz}`).toBe(0);
      expect(up.apart, `up ${hz}`).toBeLessThan(0.6);
      // Going down, the view's own body used to start inside the flight, stand still and jump:
      // half the frames moved backwards and the camera trailed by up to 2.5 m.
      const down = climb(true, hz);
      expect(down.y, `down ${hz}`).toBeLessThan(0.06);
      expect(down.back, `down ${hz}`).toBe(0);
      expect(down.apart, `down ${hz}`).toBeLessThan(0.6);
    }
  });
});

describe("the eye on a flight of tall steps (owner, 2026-11-11: stairs feel laggy)", () => {
  // The superstore's mezzanine flights: 0.29 m risers on 0.9 m treads.
  const RISE = 0.29,
    RUN = 0.9,
    STEPS = 16;
  const boxes: number[][] = [];
  for (let i = 0; i < STEPS; i++) boxes.push([-1, 0, -(i + 1) * RUN, 1, (i + 1) * RISE, -i * RUN]);
  boxes.push([-1, 0, -STEPS * RUN - 6, 1, STEPS * RISE, -STEPS * RUN]);
  const flight = new StaticWorld(
    new Heightfield(2, 2, 10000, new Float32Array(4)),
    [{ model: "flight", x: 0, y: 0, z: 0, turn: 0, poi: "test" }],
    { models: { flight: boxes } },
    null,
  );
  const walk = (w: StaticWorld, hz: number, seconds: number, start: number) => {
    const body: DropBody = {
      ...newDropBody(),
      phase: "ground",
      grounded: true,
      x: 0,
      y: start,
      z: 1,
    };
    const input: DropInput = { forward: 1, strafe: 0, yaw: 0 };
    const view = new BrFrameView();
    const frameMs = 1000 / hz;
    let acc = 0;
    const eye: number[] = [],
      feet: number[] = [];
    for (let f = 0; f < hz * seconds; f++) {
      acc += frameMs;
      while (acc >= TICK_MS) {
        acc -= TICK_MS;
        stepDrop(w, meta, route, body, input, 60_000, TICK_MS);
      }
      eye.push(view.sample(w, meta, route, body, input, 60_000, acc, frameMs, none).y);
      feet.push(body.y);
    }
    return { eye, feet };
  };
  const jumps = (ys: number[]) => ys.slice(1).map((y, i) => Math.abs(y - ys[i]!));

  it("glides up the flight instead of hopping a riser at a time, then settles on the deck", () => {
    for (const hz of [60, 144]) {
      const { eye, feet } = walk(flight, hz, 4, 0);
      // Before: the camera rose a whole riser (0.29 m) in one frame, then stood still.
      expect(Math.max(...jumps(feet)), `${hz} Hz feet`).toBeGreaterThan(0.25);
      expect(Math.max(...jumps(eye)), `${hz} Hz eye`).toBeLessThan(0.12);
      // Never far below the body, and on the deck at the end.
      for (let i = 0; i < eye.length; i++) expect(feet[i]! - eye[i]!).toBeLessThan(0.46);
      expect(feet.at(-1)!).toBeCloseTo(STEPS * RISE, 3);
      expect(Math.abs(eye.at(-1)! - feet.at(-1)!)).toBeLessThan(0.005);
    }
  });

  it("follows a hill exactly (only steps are eased)", () => {
    // 1 m up per 10 m along -z.
    const hill = new StaticWorld(
      new Heightfield(2, 2, 10000, new Float32Array([1000, 1000, 0, 0])),
      [],
      { models: {} },
      null,
    );
    const { eye, feet } = walk(hill, 144, 2, hill.supportAt(0, 1, 0.35, 1e9));
    for (let i = 1; i < eye.length; i++) expect(Math.abs(eye[i]! - feet[i]!)).toBeLessThan(0.05);
  });
});

describe("the driven vehicle's view over server corrections (owner, 2026-11-14)", () => {
  const sedan = (): Vehicle => ({
    id: 1,
    kind: "sedan",
    condition: "good",
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    speed: 0,
    pitch: 0,
    roll: 0,
    health: spec("sedan").health,
    maxHealth: spec("sedan").health,
    driver: 0,
    destroyed: false,
  });
  /** As the room sends a vehicle (match.ts vehicleRow): centimetres, milliradians. */
  const sent = (v: Vehicle): Vehicle => {
    const r = (n: number, k = 100) => Math.round(n * k) / k;
    return {
      ...v,
      x: r(v.x),
      y: r(v.y),
      z: r(v.z),
      yaw: r(v.yaw, 1000),
      speed: r(v.speed),
      steer: r(v.steer ?? 0, 1000),
      slip: r(v.slip ?? 0, 1000),
    };
  };
  /**
   * The arena's driving loop against the room's (br.ts: BrInputQueue, one input a tick, the
   * last one repeated through a gap, one skipped to drain a backlog; match.ts stepVehicles),
   * over a connection whose packets arrive `base` to `base + jitter` ms later, in order, and
   * whose uplink stalls for `spike` ms every 1.7 s (Wi-Fi). Returns each frame's move along
   * the road less speed × frame time (m), once the car is at speed.
   */
  function drive(glide: boolean, jitter: number, spike = 110, seconds = 16, hz = 60) {
    let seed = 99;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    const base = 30;
    const input: BrInput = { seq: 0, forward: 1, strafe: 0, yaw: 0 } as BrInput;
    // Room.
    const server = sedan(),
      queue = new BrInputQueue();
    let serverSeq = 0,
      held: BrInput | null = null,
      nextTick = 7;
    // Wires (in order).
    const up: Array<{ at: number; input: BrInput }> = [],
      down: Array<{ at: number; seq: number; car: Vehicle }> = [];
    let upAt = 0,
      downAt = 0;
    // Client.
    let car = sedan();
    const pending: BrInput[] = [];
    const view = new BrVehicleView();
    const frameMs = 1000 / hz;
    let accumulator = 0,
      seq = 0,
      last = NaN;
    const off: number[] = [];
    for (let now = 0; now < seconds * 1000; now += frameMs) {
      // The room's ticks up to now.
      for (; nextTick <= now; nextTick += TICK_MS) {
        while (up.length && up[0]!.at <= nextTick) queue.push(up.shift()!.input, nextTick);
        const taken = queue.take(nextTick, nextTick);
        if (taken) {
          serverSeq = Math.max(serverSeq, taken.seq);
          held = taken;
        }
        stepVehicle(world, meta, server, taken ?? held, TICK_MS, []);
        downAt = Math.max(downAt, nextTick + base + rand() * jitter);
        down.push({ at: downAt, seq: serverSeq, car: sent(server) });
      }
      // Snapshots that have arrived: the server's car, the unacknowledged inputs replayed.
      while (down.length && down[0]!.at <= now) {
        const snap = down.shift()!;
        const was = car;
        car = { ...snap.car };
        while (pending.length && pending[0]!.seq <= snap.seq) pending.shift();
        for (const p of pending) stepVehicle(world, meta, car, p, TICK_MS, []);
        if (glide) view.reconciled(was, car);
      }
      // Fixed steps: one input sent and predicted each.
      accumulator += frameMs;
      while (accumulator >= TICK_MS) {
        accumulator -= TICK_MS;
        const sentInput = { ...input, seq: ++seq };
        const stall = spike && Math.floor(now / 1700) !== Math.floor((now - TICK_MS) / 1700);
        upAt = Math.max(upAt, now + base + rand() * jitter + (stall ? spike : 0));
        up.push({ at: upAt, input: sentInput });
        pending.push(sentInput);
        stepVehicle(world, meta, car, sentInput, TICK_MS, []);
      }
      const pose = view.sample(world, meta, car, input, accumulator, [], frameMs);
      // (Heading 0 drives along −z.)
      if (now > 9000 && Number.isFinite(last))
        off.push(last - pose.z - (Math.abs(pose.speed) * frameMs) / 1000);
      last = pose.z;
    }
    return off.map(Math.abs);
  }

  it("without the glide the car jumped a whole step with a late input (the fault)", () => {
    const off = drive(false, 20);
    // A tick at ~25 m/s is ~0.8 m: the world jumps by it under the chase camera.
    expect(Math.max(...off)).toBeGreaterThan(0.5);
    expect(off.filter((d) => d > 0.3).length).toBeGreaterThan(3);
  });

  it("glides over them: no frame moves more than a few centimetres off speed × time", () => {
    // (The last: a bad connection, several steps lost at once, repaid faster.)
    for (const [jitter, spike, most] of [
      [0, 0, 0.03],
      [20, 110, 0.12],
      [40, 110, 0.12],
      [80, 200, 0.3],
    ] as const) {
      const off = drive(true, jitter, spike);
      expect(Math.max(...off), `jitter ${jitter}, stalls ${spike}`).toBeLessThan(most);
    }
    // At a 144 Hz display too.
    expect(Math.max(...drive(true, 20, 110, 16, 144))).toBeLessThan(0.06);
  });

  it("repays the offset within a second, the heading with it", () => {
    const view = new BrVehicleView();
    const car = { ...sedan(), speed: 25 };
    view.reconciled({ x: 0, y: 0, z: 0.8, yaw: 0.03 }, { x: 0, y: 0, z: 0, yaw: 0 });
    const first = { ...view.sample(world, meta, car, null, 0, [], 1000 / 60) };
    // The first frame gives back a few centimetres, not the whole step.
    expect(first.z).toBeGreaterThan(0.72);
    expect(first.z).toBeLessThan(0.8);
    expect(first.yaw).toBeGreaterThan(0.02);
    let pose = first;
    for (let f = 0; f < 60; f++) pose = view.sample(world, meta, car, null, 0, [], 1000 / 60);
    expect(Math.abs(pose.z)).toBeLessThan(0.02);
    expect(Math.abs(pose.yaw)).toBeLessThan(0.003);
  });

  it("does not glide across a teleport, another vehicle or a spin", () => {
    const view = new BrVehicleView();
    const car = sedan();
    view.reconciled({ x: 0, y: 0, z: 9, yaw: 0 }, car);
    expect(view.sample(world, meta, car, null, 0, [], 16).z).toBe(0);
    view.reconciled({ x: 0, y: 0, z: 0, yaw: 1.2 }, car);
    expect(view.sample(world, meta, car, null, 0, [], 16).yaw).toBe(0);
    view.reconciled({ x: 0, y: 0, z: 0.5, yaw: 0 }, car);
    view.reset();
    expect(view.sample(world, meta, car, null, 0, [], 16).z).toBe(0);
  });
});

describe("the driven vehicle into another (vehicle audit, 2026-12-08)", () => {
  /**
   * A police car at speed into a pickup parked across its way, at 144 Hz: the arena's fixed
   * steps and, each frame, the view of the car. Returns each frame's move along its way (m,
   * + forward). `partial`: the view as it was, the car stepped by the part of a step that had
   * passed (a shorter move goes on past where the whole step is stopped).
   */
  function crash(partial: boolean) {
    const car: Vehicle = {
      id: 1,
      kind: "sedan",
      condition: "good",
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      speed: 24,
      pitch: 0,
      roll: 0,
      health: spec("sedan").health,
      maxHealth: spec("sedan").health,
      driver: 0,
      destroyed: false,
    };
    const pickup: Vehicle = {
      ...car,
      id: 2,
      kind: "pickup",
      z: -40.3,
      yaw: Math.PI / 2,
      speed: 0,
      driver: -1,
      health: spec("pickup").health,
      maxHealth: spec("pickup").health,
    };
    const input = { forward: 1, strafe: 0 };
    const view = new BrVehicleView();
    const frameMs = 1000 / 144;
    let accumulator = 0,
      last = NaN;
    const moves: number[] = [];
    for (let f = 0; f < 144 * 3; f++) {
      accumulator += frameMs;
      while (accumulator >= TICK_MS) {
        accumulator -= TICK_MS;
        stepVehicle(world, meta, car, input, TICK_MS, [pickup]);
      }
      let z: number;
      if (partial) {
        const pose = { ...car };
        stepVehicle(world, meta, pose, input, accumulator, [pickup]);
        z = pose.z;
      } else z = view.sample(world, meta, car, input, accumulator, [pickup], frameMs).z;
      if (Number.isFinite(last)) moves.push(last - z);
      last = z;
    }
    return moves;
  }
  it("draws it up to where it is stopped, never a step past it and back", () => {
    // (Heading 0 drives along −z; a frame at 24 m/s is 17 cm.)
    const was = crash(true),
      now = crash(false);
    // As it was: drawn on into the pickup by most of a step, then pulled back in one frame.
    expect(Math.min(...was)).toBeLessThan(-0.3);
    // Now: no frame moves back more than the rebound allows (15 % of the speed: 2.5 cm a frame).
    expect(Math.min(...now)).toBeGreaterThan(-0.04);
    expect(Math.max(...now)).toBeLessThan(0.2);
  });
});

describe("the vehicle camera", () => {
  it("leaves the free look where the mouse put it, then eases back behind the vehicle", () => {
    // Owner, 2026-11-15: "the free camera angel looking around … audit and fix". The pull back
    // used to act while the mouse moved and the moment it stopped.
    const look = new BrChaseLook();
    let yaw = 0;
    // Swing a quarter turn to the side over half a second, driving straight on (heading 0).
    for (let t = 0; t < 500; t += 1000 / 60) {
      yaw += (Math.PI / 2) * (1000 / 60 / 500);
      look.moved();
      yaw = look.step(yaw, 0, true, 1000 / 60);
    }
    const swung = yaw;
    expect(swung).toBeGreaterThan(Math.PI / 2 - 0.02);
    // Let go: nothing moves for CHASE_HOLD_MS.
    let elapsed = 0;
    const run = (ms: number) => {
      for (let t = 0; t < ms; t += 1000 / 60) yaw = look.step(yaw, 0, true, 1000 / 60);
      elapsed += ms;
    };
    run(CHASE_HOLD_MS - 50);
    expect(yaw).toBe(swung);
    // Then it comes back without a start: slower in the first tenth of a second than later.
    const before = yaw;
    run(150);
    const first = before - yaw;
    const mid = yaw;
    run(150);
    expect(first).toBeLessThan(0.02);
    expect(mid - yaw).toBeGreaterThan(first);
    run(6000);
    expect(Math.abs(yaw)).toBeLessThan(0.03);
    expect(elapsed).toBeGreaterThan(0);
    // Standing still the view is yours for as long as you like.
    const parked = new BrChaseLook();
    expect(parked.step(1.2, 0, false, 5000)).toBe(1.2);
  });

  it("follows the vehicle's height without taking the ground's kinks", () => {
    // A road whose slope changes every 3.9 m (the height lattice), driven at 30 m/s.
    const ground = (x: number) => {
      const cell = Math.floor(x / 3.9);
      const h = (i: number) =>
        ((((Math.sin(i * 127.1) * 43758.5453) % 1) + 1) % 1) * 0.2 + i * 0.05;
      const t = x / 3.9 - cell;
      return h(cell) * (1 - t) + h(cell + 1) * t;
    };
    const follow = new BrFollowHeight();
    const dt = 1000 / 60;
    let worstRaw = 0,
      worstSeen = 0,
      worstLag = 0;
    let rawV = 0,
      seenV = 0,
      lastRaw = ground(0),
      lastSeen = follow.sample(lastRaw, dt);
    for (let f = 1; f < 600; f++) {
      const raw = ground((30 * f) / 60);
      const seen = follow.sample(raw, dt);
      const rv = (raw - lastRaw) / (dt / 1000),
        sv = (seen - lastSeen) / (dt / 1000);
      if (f > 30) {
        worstRaw = Math.max(worstRaw, Math.abs(rv - rawV) / (dt / 1000));
        worstSeen = Math.max(worstSeen, Math.abs(sv - seenV) / (dt / 1000));
        worstLag = Math.max(worstLag, Math.abs(seen - raw));
      }
      [rawV, seenV, lastRaw, lastSeen] = [rv, sv, raw, seen];
    }
    // The ground jolts the vehicle; the view takes a fraction of it and stays close.
    expect(worstRaw).toBeGreaterThan(40);
    expect(worstSeen).toBeLessThan(worstRaw / 4);
    expect(worstLag).toBeLessThan(0.45);
    // Whatever the frame rate, it arrives: a step is followed, never overshot.
    for (const ms of [4, 16.7, 50]) {
      const f = new BrFollowHeight();
      f.sample(0, ms);
      let y = 0,
        most = 0;
      for (let t = 0; t < 1500; t += ms) most = Math.max(most, (y = f.sample(1, ms)));
      expect(y).toBeGreaterThan(0.99);
      expect(most).toBeLessThanOrEqual(1);
    }
  });
});
