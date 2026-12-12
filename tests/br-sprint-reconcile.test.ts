import { describe, expect, it } from "vitest";
import { BrInputQueue } from "../workers/fps/br-input";
import { newDropBody, planeRoute, stepDrop, type DropBody } from "@/lib/fps/br/drop";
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
