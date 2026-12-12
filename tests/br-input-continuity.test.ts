import { describe, expect, it } from "vitest";
import { BrInputQueue } from "../workers/fps/br-input";
import { newDropBody, planeRoute, stepDrop } from "@/lib/fps/br/drop";
import { Heightfield } from "@/lib/fps/br/heightfield";
import { StaticWorld } from "@/lib/fps/br/static-world";
import type { WorldMeta } from "@/lib/fps/br/world";
import { MOVE_SPEED, TICK_MS } from "@/lib/fps/simulation";
import type { BrInput } from "@/lib/fps/br/match";

const move = (seq: number): BrInput => ({ seq, forward: 1, strafe: 0, yaw: 0 });
const world = new StaticWorld(
  new Heightfield(2, 2, 10000, new Float32Array(4)),
  [],
  { models: {} },
  null,
);
const meta = { waterBodies: [] } as unknown as WorldMeta;

describe("BR movement continuity after landing", () => {
  it("immediately walks at normal speed after landing despite alternate missing input ticks", () => {
    const queue = new BrInputQueue();
    const route = planeRoute(7);
    const body = {
      ...newDropBody(),
      phase: "parachute" as const,
      x: 0,
      z: 0,
      y: 0.01,
      velocityY: -5,
    };
    expect(stepDrop(world, meta, route, body, move(0), 10_000, TICK_MS)).toBe("ground");
    const z = body.z;
    const withoutContinuity = { ...body };
    for (let tick = 0; tick < 60; tick++) {
      const now = tick * TICK_MS;
      if (tick % 2 === 0) queue.push(move(tick), now);
      stepDrop(
        world,
        meta,
        route,
        withoutContinuity,
        tick % 2 === 0 ? move(tick) : null,
        10_000 + now,
        TICK_MS,
      );
      stepDrop(world, meta, route, body, queue.take(now, now) ?? null, 10_000 + now, TICK_MS);
    }
    expect(z - body.z).toBeCloseTo((MOVE_SPEED * 60 * TICK_MS) / 1000, 5);
    expect(z - withoutContinuity.z).toBeCloseTo((z - body.z) / 2, 5);
    expect(body.crouched).toBe(false);
    expect(body.grounded).toBe(true);
    expect(body.vx).toBe(0);
    expect(body.vz).toBe(0);
    // A deliberate stop replaces the held movement on its very next tick.
    queue.push({ ...move(61), forward: 0 }, 2_000);
    const stopped = body.z;
    stepDrop(world, meta, route, body, queue.take(2_000, 2_000)!, 12_000, TICK_MS);
    expect(body.z).toBe(stopped);
  });

  it("never repeats discrete combat or insertion actions during a packet gap", () => {
    const queue = new BrInputQueue();
    queue.push(
      {
        ...move(1),
        fire: true,
        jump: true,
        jumpOut: true,
        deploy: true,
        reload: true,
        slot: 1,
        sprint: true,
      },
      0,
    );
    expect(queue.take(0, 0)?.fire).toBe(true);
    const held = queue.take(TICK_MS, TICK_MS)!;
    expect(held).toMatchObject({
      seq: 1,
      forward: 1,
      sprint: true,
      fire: false,
      jump: false,
      jumpOut: false,
      deploy: false,
      reload: false,
    });
    expect(held.slot).toBeUndefined();
    // (A gap is bridged for 250 ms since 2026-11-30, was 100.)
    expect(queue.take(200, 200)?.fire).toBe(false);
    expect(queue.take(251, 251)).toBeUndefined();
  });

  it("expires stale packets on wall time even if the simulation was suspended", () => {
    const queue = new BrInputQueue();
    queue.push(move(1), 0);
    expect(queue.take(0, 201)).toBeUndefined();
    queue.push(move(2), 202);
    expect(queue.take(0, 202)?.seq).toBe(2);
    expect(queue.take(TICK_MS, 453)).toBeUndefined();
  });

  it("bridges a late packet's gap with held movement and pays it back when they arrive", () => {
    // Owner, 2026-11-30: his friend's character "was lagging". A gap of a few ticks in a
    // player's inputs (a late packet holds up the ones behind it) stopped their body for
    // everyone over 100 ms; the burst after it was cut back to time: stand, then jump ahead.
    const queue = new BrInputQueue();
    let seq = 0;
    queue.push(move(seq++), 0);
    expect(queue.take(0, 0)?.seq).toBe(0);
    // Five ticks without an input (a 170 ms stall), each bridged with the held movement.
    for (let tick = 1; tick <= 5; tick++)
      expect(queue.take(tick * TICK_MS, tick * TICK_MS)?.forward).toBe(1);
    // Then the six inputs of the stall land at once: the five bridged steps are paid back, so
    // the room has given exactly one step a tick, the player's own count.
    for (let i = 0; i < 6; i++) queue.push(move(seq++), 6 * TICK_MS);
    expect(queue.take(6 * TICK_MS, 6 * TICK_MS)?.seq).toBe(6);
    expect(queue.skipped).toBe(5);
    // On time again: the next input is applied, nothing more is skipped.
    queue.push(move(seq++), 7 * TICK_MS);
    expect(queue.take(7 * TICK_MS, 7 * TICK_MS)?.seq).toBe(7);
    expect(queue.skipped).toBe(5);
  });

  it("owes nothing after a pause: a player who stopped sending is not skipped on return", () => {
    const queue = new BrInputQueue();
    queue.push(move(0), 0);
    queue.take(0, 0);
    // Bridged for 250 ms, then nothing (a hidden tab).
    for (let tick = 1; tick < 20; tick++) queue.take(tick * TICK_MS, tick * TICK_MS);
    // Back, one input a tick: each is applied.
    for (let i = 1; i <= 5; i++) {
      const t = (20 + i) * TICK_MS;
      queue.push(move(i), t - 3);
      expect(queue.take(t, t)?.seq).toBe(i);
    }
  });

  it("bounds packet bursts without granting extra simulation steps", () => {
    const queue = new BrInputQueue();
    for (let seq = 0; seq < 20; seq++) queue.push(move(seq), 0);
    // The eight newest are kept (12–19). Still one input a tick; each tick also drops one
    // repeated-movement input while more than one waits behind it (the backlog drain).
    expect(queue.take(0, 0)?.seq).toBe(13);
    expect(queue.take(TICK_MS, TICK_MS)?.seq).toBe(15);
    expect(queue.take(2 * TICK_MS, 2 * TICK_MS)?.seq).toBe(17);
    expect(queue.take(3 * TICK_MS, 3 * TICK_MS)?.seq).toBe(18);
    expect(queue.take(4 * TICK_MS, 4 * TICK_MS)?.seq).toBe(19);
  });
});

describe("BR input backlog", () => {
  const input = (seq: number, extra: Partial<BrInput> = {}): BrInput => ({
    ...move(seq),
    ...extra,
  });
  it("drains a burst's backlog one repeated-movement input a tick, and stays on time after", () => {
    const queue = new BrInputQueue();
    let clock = 0,
      seq = 0;
    // A burst: five inputs land at once (a stalled connection catching up).
    for (let i = 0; i < 5; i++) queue.push(input(seq++), clock);
    const waits: number[] = [];
    for (let tick = 0; tick < 40; tick++) {
      clock += TICK_MS;
      // The client keeps sending one a tick, just before the room's tick.
      queue.push(input(seq++), clock - 5);
      expect(queue.take(clock, clock)).toBeDefined();
      waits.push(queue.lastWaitMs);
    }
    // Before: every later input waited ~170 ms for the rest of the match.
    expect(Math.max(...waits.slice(0, 3))).toBeGreaterThan(60);
    expect(Math.max(...waits.slice(8))).toBeLessThan(TICK_MS + 6);
    expect(queue.skipped).toBe(4);
  });
  it("never skips an input that does something once", () => {
    const queue = new BrInputQueue();
    const sent = [
      input(1, { fire: true }),
      input(2, { jump: true }),
      input(3, { reload: true }),
      input(4, { slot: 1 }),
      input(5, { jumpOut: true }),
      input(6, { deploy: true }),
      input(7),
      input(8),
      input(9),
    ];
    // (Eight is the queue's cap; the first seven are the actions and one movement.)
    for (const i of sent.slice(0, 8)) queue.push(i, 0);
    const taken: number[] = [];
    for (let tick = 1; tick <= 8; tick++) {
      const got = queue.take(tick * TICK_MS, 10);
      if (got) taken.push(got.seq);
    }
    for (const seq of [1, 2, 3, 4, 5, 6]) expect(taken).toContain(seq);
    expect(queue.skipped).toBe(0);
  });

  it("does not drain the inputs a room's catch-up ticks are owed", () => {
    // The room stalled 160 ms: five inputs waited, and it now runs the five ticks it owes.
    const queue = new BrInputQueue();
    for (let seq = 1; seq <= 5; seq++) queue.push(move(seq), 160);
    const taken = [4, 3, 2, 1, 0].map((left, i) => queue.take(i * TICK_MS, 160, left)?.seq);
    expect(taken).toEqual([1, 2, 3, 4, 5]);
    expect(queue.skipped).toBe(0);
  });

  it("drops the inputs of ticks the room let go, keeping their one-shot requests", () => {
    const queue = new BrInputQueue();
    queue.push({ ...move(1), slot: 2 }, 0);
    for (let seq = 2; seq <= 4; seq++) queue.push(move(seq), 0);
    queue.lose(2);
    const next = queue.take(0, 0);
    expect(next?.seq).toBe(3);
    expect(next?.slot).toBe(2);
  });
});
