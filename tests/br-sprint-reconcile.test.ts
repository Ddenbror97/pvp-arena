import { describe, expect, it } from "vitest";
import { BrInputQueue } from "../workers/fps/br-input";
import { RoomClock } from "../workers/fps/room-clock";
import {
  brFootOf,
  newDropBody,
  planeRoute,
  stepDrop,
  type DropBody,
  type DropInput,
} from "@/lib/fps/br/drop";
import { Heightfield } from "@/lib/fps/br/heightfield";
import { StaticWorld } from "@/lib/fps/br/static-world";
import type { WorldMeta } from "@/lib/fps/br/world";
import { TICK_MS } from "@/lib/fps/simulation";
import { brReplayAfter, type BrInput } from "@/lib/fps/br/match";

const world = new StaticWorld(
  new Heightfield(2, 2, 10000, new Float32Array(4)),
  [],
  { models: {} },
  null,
);
const meta = { waterBodies: [] } as unknown as WorldMeta;
const route = planeRoute(7);
const sprint = (seq: number): BrInput => ({ seq, forward: 1, strafe: 0, yaw: 0, sprint: true });

/** A seeded generator, so the jitter is the same on every run. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

/**
 * Owner, 2026-12-04: "while running (sprint) its some laggy pull/push back". The client
 * predicts its body one input a 30 Hz step and replays its unacknowledged inputs on each
 * snapshot. A late packet (TCP holds the ones behind it) leaves the room a tick without an
 * input; it bridges that tick with the held movement and skips the late input when it lands
 * (br-input.ts). Until now the snapshot between said nothing of the bridged step: the client
 * replayed every input after the acknowledged one on a body that had already taken one more
 * step, so it was put a step ahead (a sprint step is 25 cm), and pulled back when the late
 * input was skipped. `lead` says how many inputs after `seq` the room has already stood in for.
 */
function simulate(useLead: boolean) {
  const random = rng(42);
  const queue = new BrInputQueue();
  const server: DropBody = { ...newDropBody(), phase: "ground", grounded: true, y: 0 };
  const client: DropBody = { ...server };
  const pending: BrInput[] = [];
  const inbox: Array<{ at: number; input: BrInput }> = [];
  const snaps: Array<{ at: number; seq: number; lead: number; body: DropBody }> = [];
  let upArrive = 0,
    downArrive = 0,
    seq = 0,
    serverSeq = 0;
  const jumps: number[] = [];
  const ticks = 900; // 30 s of sprinting
  for (let k = 0; k < ticks; k++) {
    const t = k * TICK_MS;
    // The client's step: one input sent and predicted.
    const input = sprint(++seq);
    pending.push(input);
    stepDrop(world, meta, route, client, input, 0, TICK_MS);
    // Wi-Fi-like uplink: 40 ms, ±8 ms, and one packet in 12 held up 60–110 ms (in order).
    const late = random() < 1 / 12 ? 60 + random() * 50 : 0;
    upArrive = Math.max(upArrive, t + 40 + (random() - 0.5) * 16 + late);
    inbox.push({ at: upArrive, input });
    // The room's tick, 11 ms out of phase with the client's.
    const now = t + 11;
    while (inbox.length && inbox[0]!.at <= now) {
      const got = inbox.shift()!;
      queue.push(got.input, got.at);
    }
    const taken = queue.take(now, now);
    if (taken) serverSeq = taken.seq;
    stepDrop(world, meta, route, server, taken ?? null, 0, TICK_MS);
    downArrive = Math.max(downArrive, now + 40 + (random() - 0.5) * 16);
    snaps.push({ at: downArrive, seq: serverSeq, lead: queue.lead, body: { ...server } });
    // Snapshots that reached the client by its next step: reconcile.
    while (snaps.length && snaps[0]!.at <= t + TICK_MS) {
      const snap = snaps.shift()!;
      const before = { x: client.x, z: client.z };
      Object.assign(client, snap.body);
      while (pending.length && pending[0]!.seq <= snap.seq) pending.shift();
      const replay = brReplayAfter(
        pending.map((input) => ({ input })),
        useLead ? snap.lead : 0,
      );
      for (const p of replay) stepDrop(world, meta, route, client, p.input, 0, TICK_MS);
      if (k > 30) jumps.push(Math.hypot(client.x - before.x, client.z - before.z));
    }
  }
  return {
    max: Math.max(...jumps),
    corrections: jumps.filter((j) => j > 0.05).length,
  };
}

describe("BR sprint reconciliation", () => {
  it("does not push a sprinting player forward and back when the room bridges a late packet", () => {
    const before = simulate(false);
    const after = simulate(true);
    // Without `lead`: dozens of 25 cm (one sprint step) or larger push/pull corrections.
    expect(before.corrections).toBeGreaterThan(20);
    expect(before.max).toBeGreaterThan(0.24);
    // With it, a bridged step is not replayed again.
    expect(after.corrections).toBeLessThan(before.corrections / 4);
  });

  it("replays an input that acts even inside the lead: the room never skips one", () => {
    const pending = [
      { input: sprint(5) },
      { input: { ...sprint(6), jump: true } },
      { input: sprint(7) },
      { input: sprint(8) },
    ];
    expect(brReplayAfter(pending, 0)).toBe(pending);
    expect(brReplayAfter(pending, 2).map((p) => p.input.seq)).toEqual([6, 8]);
    expect(brReplayAfter(pending, 9).map((p) => p.input.seq)).toEqual([6]);
  });
});

/**
 * Owner, 2026-12-12: running "randomly stops … like W is disconnecting, unsynced". The client
 * as it runs in a browser: animation frames of 16.7 ms (an occasional long one), the fixed
 * 30 Hz steps made up from them (br-arena.ts INPUT_CATCH_UP_MS), the room's ticks on its own
 * clock. The same Wi-Fi-like link as above. Counted: the corrections the player sees.
 */
function browserRun(o: { catchUpMs: number; hitchMs?: number; hitchEvery?: number }) {
  const random = rng(42);
  const queue = new BrInputQueue();
  const server: DropBody = { ...newDropBody(), phase: "ground", grounded: true, y: 0 };
  const client: DropBody = { ...server };
  const pending: BrInput[] = [];
  const inbox: Array<{ at: number; input: BrInput }> = [];
  const snaps: Array<{ at: number; seq: number; lead: number; body: DropBody }> = [];
  let upArrive = 0,
    downArrive = 0,
    seq = 0,
    serverSeq = 0,
    clientT = 0,
    acc = 0,
    serverT = 11,
    nextHitch = o.hitchEvery ?? Infinity;
  const jumps: number[] = [];
  while (clientT < 60_000) {
    let frame = 1000 / 60;
    if (clientT >= nextHitch) {
      frame = o.hitchMs!;
      nextHitch += o.hitchEvery!;
    }
    for (; serverT <= clientT + frame; serverT += TICK_MS) {
      while (inbox.length && inbox[0]!.at <= serverT) {
        const got = inbox.shift()!;
        queue.push(got.input, got.at);
      }
      const taken = queue.take(serverT, serverT);
      if (taken) serverSeq = taken.seq;
      stepDrop(world, meta, route, server, taken ?? null, 0, TICK_MS);
      downArrive = Math.max(downArrive, serverT + 40 + (random() - 0.5) * 16);
      snaps.push({ at: downArrive, seq: serverSeq, lead: queue.lead, body: { ...server } });
    }
    clientT += frame;
    acc += Math.min(o.catchUpMs, frame);
    for (; acc >= TICK_MS; acc -= TICK_MS) {
      const input = sprint(++seq);
      pending.push(input);
      stepDrop(world, meta, route, client, input, 0, TICK_MS);
      const late = random() < 1 / 12 ? 60 + random() * 50 : 0;
      upArrive = Math.max(upArrive, clientT + 40 + (random() - 0.5) * 16 + late);
      inbox.push({ at: upArrive, input });
    }
    while (snaps.length && snaps[0]!.at <= clientT) {
      const snap = snaps.shift()!;
      const before = { x: client.x, z: client.z };
      Object.assign(client, snap.body);
      while (pending.length && pending[0]!.seq <= snap.seq) pending.shift();
      const replay = brReplayAfter(
        pending.map((input) => ({ input })),
        snap.lead,
      );
      for (const p of replay) stepDrop(world, meta, route, client, p.input, 0, TICK_MS);
      if (clientT > 1000) jumps.push(Math.hypot(client.x - before.x, client.z - before.z));
    }
  }
  return { corrections: jumps.filter((j) => j > 0.05).length, max: Math.max(...jumps) };
}

describe("BR sprint over a jittery link, as a browser runs it", () => {
  it("keeps the room's debt of bridged steps until late inputs pay it (no push, then pull)", () => {
    // Before: the debt was let go whenever the queue ran empty between two late inputs, and
    // the drain then skipped one with nothing owed: 39 corrections a minute, up to 50 cm.
    const run = browserRun({ catchUpMs: 250 });
    expect(run.corrections).toBeLessThanOrEqual(2);
  });

  it("makes up a long frame's input steps, so the room's bridged steps are paid back", () => {
    // A 150 ms frame every 5 s (a town streaming in at a sprint).
    const capped = browserRun({ catchUpMs: 100, hitchMs: 150, hitchEvery: 5000 });
    const caught = browserRun({ catchUpMs: 250, hitchMs: 150, hitchEvery: 5000 });
    expect(capped.corrections).toBeGreaterThan(100);
    expect(caught.corrections).toBeLessThanOrEqual(2);
  });
});

/**
 * Owner, 2026-12-12, after the jitter fix: sprinting still "getting interrupted". A room shares
 * its isolate with another match and the collector, and since the bots' path search its ticks
 * cost more (in workerd, p99 22 -> 32 ms, max ~85). A stall of the room's timer: it then runs the
 * ticks it owes (room-clock.ts) as workers/fps/br.ts does, the inputs that waited through the
 * stall being those ticks' own. Was: 3 ticks at most, the rest and every player's inputs for them
 * dropped, the waiting inputs drained as a backlog: each stall pulled every sprinter back.
 */
function stalledRoom(stallMs: number) {
  const random = rng(7);
  const queue = new BrInputQueue();
  const pace = new RoomClock();
  const server: DropBody = { ...newDropBody(), phase: "ground", grounded: true, y: 0 };
  const client: DropBody = { ...server };
  const pending: BrInput[] = [];
  const inbox: Array<{ at: number; input: BrInput }> = [];
  const snaps: Array<{ at: number; seq: number; lead: number; body: DropBody }> = [];
  let up = 0,
    down = 0,
    seq = 0,
    taken = 0,
    clientT = 0,
    acc = 0,
    fire = 5,
    nextStall = 5000,
    roomClock = 0;
  const jumps: number[] = [];
  while (clientT < 60_000) {
    const frame = 1000 / 60;
    for (; fire <= clientT + frame; fire += TICK_MS) {
      let now = fire,
        stalled = false;
      if (fire >= nextStall) {
        now = fire += stallMs;
        nextStall += 5000;
        stalled = true;
      }
      // (Messages that came in during a stall are handled when it ends.)
      while (inbox.length && inbox[0]!.at <= now) {
        const got = inbox.shift()!;
        queue.push(got.input, stalled ? now : got.at);
      }
      const dropped = pace.dropped;
      const steps = pace.due(now);
      if (pace.dropped > dropped) queue.lose(pace.dropped - dropped);
      for (let i = 0; i < steps; i++) {
        const input = queue.take(roomClock, now, steps - 1 - i);
        roomClock += TICK_MS;
        if (input) taken = input.seq;
        stepDrop(world, meta, route, server, input ?? null, 0, TICK_MS);
      }
      down = Math.max(down, now + 40 + (random() - 0.5) * 16);
      snaps.push({ at: down, seq: taken, lead: queue.lead, body: { ...server } });
    }
    clientT += frame;
    for (acc += frame; acc >= TICK_MS; acc -= TICK_MS) {
      const input = sprint(++seq);
      pending.push(input);
      stepDrop(world, meta, route, client, input, 0, TICK_MS);
      up = Math.max(up, clientT + 40 + (random() - 0.5) * 16);
      inbox.push({ at: up, input });
    }
    while (snaps.length && snaps[0]!.at <= clientT) {
      const snap = snaps.shift()!;
      const before = { x: client.x, z: client.z };
      Object.assign(client, snap.body);
      while (pending.length && pending[0]!.seq <= snap.seq) pending.shift();
      const replay = brReplayAfter(
        pending.map((input) => ({ input })),
        snap.lead,
      );
      for (const p of replay) stepDrop(world, meta, route, client, p.input, 0, TICK_MS);
      if (clientT > 1000) jumps.push(Math.hypot(client.x - before.x, client.z - before.z));
    }
  }
  return jumps.filter((j) => j > 0.05).length;
}

describe("BR sprint through a stall of the room", () => {
  it("loses none of a sprinter's steps when the room stalls up to 250 ms", () => {
    // Was 8, 17 and 40 corrections a minute (a stall every 5 s).
    for (const stallMs of [90, 120, 200]) expect(stalledRoom(stallMs)).toBeLessThanOrEqual(2);
  });
});

/**
 * Strafing A, then D, then A (owner, 2026-12-12: "Going A/D still pushes and gives a lagg
 * swing"), as a browser runs it over a link with `jitterMs` of spread and a `late` share of
 * packets 60 to 110 ms behind. `guessed`: the room replaces its guessed steps with the real
 * inputs when they land, and sends the owner the body their real inputs left
 * (br-guessed-steps.ts); without it, the old skip count (`lead`) alone.
 */
function strafeRun(o: { switchMs: number; jitterMs: number; late: number; guessed: boolean }) {
  const random = rng(42);
  const queue = new BrInputQueue();
  const server: DropBody = { ...newDropBody(), phase: "ground", grounded: true, y: 0 };
  const client: DropBody = { ...server };
  const pending: BrInput[] = [];
  const inbox: Array<{ at: number; input: BrInput }> = [];
  const snaps: Array<{ at: number; seq: number; lead: number; body: DropBody }> = [];
  const step = (body: DropBody, input: DropInput) =>
    stepDrop(world, meta, route, body, input, 0, TICK_MS);
  let upArrive = 0,
    downArrive = 0,
    seq = 0,
    serverSeq = 0,
    clientT = 0,
    acc = 0,
    serverT = 11;
  const jumps: number[] = [];
  while (clientT < 60_000) {
    const frame = 1000 / 60;
    for (; serverT <= clientT + frame; serverT += TICK_MS) {
      while (inbox.length && inbox[0]!.at <= serverT) {
        const got = inbox.shift()!;
        queue.push(got.input, got.at);
      }
      const taken = queue.take(serverT, serverT);
      if (taken) serverSeq = taken.seq;
      if (o.guessed && taken) queue.guessed.before(server, queue.bridged, queue.paid, step);
      stepDrop(world, meta, route, server, taken ?? null, 0, TICK_MS);
      if (o.guessed)
        queue.guessed.after(
          server,
          !!taken && queue.bridged,
          taken ? { input: taken, to: brFootOf(server) } : undefined,
          queue.lead,
          step,
        );
      const own = o.guessed ? queue.guessed.view : null;
      downArrive = Math.max(downArrive, serverT + 40 + (random() - 0.5) * o.jitterMs);
      snaps.push({
        at: downArrive,
        seq: serverSeq,
        lead: own ? 0 : queue.lead,
        body: { ...(own ?? server) },
      });
    }
    clientT += frame;
    for (acc += frame; acc >= TICK_MS; acc -= TICK_MS) {
      const strafe = Math.floor(clientT / o.switchMs) % 2 ? 1 : -1;
      const input: BrInput = { seq: ++seq, forward: 0, strafe, yaw: 0, sprint: false };
      pending.push(input);
      stepDrop(world, meta, route, client, input, 0, TICK_MS);
      const late = random() < o.late ? 60 + random() * 50 : 0;
      upArrive = Math.max(upArrive, clientT + 40 + (random() - 0.5) * o.jitterMs + late);
      inbox.push({ at: upArrive, input });
    }
    while (snaps.length && snaps[0]!.at <= clientT) {
      const snap = snaps.shift()!;
      const before = { x: client.x, z: client.z };
      Object.assign(client, snap.body);
      while (pending.length && pending[0]!.seq <= snap.seq) pending.shift();
      const replay = brReplayAfter(
        pending.map((input) => ({ input })),
        snap.lead,
      );
      for (const p of replay) stepDrop(world, meta, route, client, p.input, 0, TICK_MS);
      if (clientT > 1000) jumps.push(Math.hypot(client.x - before.x, client.z - before.z));
    }
  }
  return { corrections: jumps.filter((j) => j > 0.05).length, max: Math.max(...jumps) };
}

describe("BR strafing A/D over a jittery link", () => {
  const links = [
    { jitterMs: 16, late: 0 },
    { jitterMs: 16, late: 1 / 12 },
    { jitterMs: 40, late: 1 / 6 },
  ];
  it("pulled a strafing player sideways when the room's guess at a late input was the old key", () => {
    for (const link of links) {
      const run = strafeRun({ switchMs: 400, ...link, guessed: false });
      expect(run.corrections).toBeGreaterThan(20);
      expect(run.max).toBeGreaterThan(0.3);
    }
  });

  it("never pulls them when the room re-steps its guesses with the real inputs", () => {
    for (const switchMs of [250, 400, 700])
      for (const link of links) {
        const run = strafeRun({ switchMs, ...link, guessed: true });
        expect(run.corrections, `${switchMs} ms ${JSON.stringify(link)}`).toBe(0);
      }
  });
});
