import { describe, expect, it } from "vitest";
import { BrInputQueue } from "../workers/fps/br-input";
import type { BrInput } from "@/lib/fps/br/match";

const move = (seq: number, extra: Partial<BrInput> = {}): BrInput => ({
  seq,
  forward: 1,
  strafe: 0,
  yaw: 0,
  ...extra,
});

// Owner, 2026-11-29: "cant switch weapon from AWP to AK". A weapon switch is sent once, on the
// key press; an input the room dropped unapplied took the switch with it.
describe("BR room input queue: one-shot requests are never lost", () => {
  it("hands a switch from an input too old to apply to the next one taken", () => {
    const q = new BrInputQueue();
    q.push(move(1, { slot: 1 }), 0);
    q.push(move(2), 250);
    const got = q.take(0, 260);
    expect(got?.seq).toBe(2);
    expect(got?.slot).toBe(1);
    // Once only.
    q.push(move(3), 280);
    expect(q.take(33, 290)?.slot).toBeUndefined();
  });

  it("hands a switch from an input pushed out of a full backlog to the next one taken", () => {
    const q = new BrInputQueue();
    q.push(move(1, { slot: 1, reload: true }), 0);
    for (let i = 2; i <= 9; i++) q.push(move(i), 0);
    // (The backlog drains by skipping a held-movement input: the switch rides the next taken.)
    const got = q.take(0, 10);
    expect(got?.slot).toBe(1);
    expect(got?.reload).toBe(true);
  });

  it("lets a newer switch win over a lost one", () => {
    const q = new BrInputQueue();
    q.push(move(1, { slot: 1 }), 0);
    q.push(move(2, { slot: 0 }), 250);
    expect(q.take(0, 260)?.slot).toBe(0);
  });

  it("does not carry a lost shot or jump", () => {
    const q = new BrInputQueue();
    q.push(move(1, { fire: true, jump: true }), 0);
    q.push(move(2), 250);
    const got = q.take(0, 260);
    expect(got?.fire).toBeFalsy();
    expect(got?.jump).toBeFalsy();
  });
});
