import { describe, expect, it } from "vitest";
import {
  brFlierLead,
  brPlayAt,
  EXTRAPOLATE_MS,
  type BrPlaySnap,
} from "../src/lib/fps/br/flier-playback";

/** Snapshots 67 ms apart of seat 7 moving at (vx, vy, vz) m/s in `phase` (match.ts PHASE_CODE). */
const snaps = (n: number, v: [number, number, number], phase: number): BrPlaySnap[] =>
  Array.from({ length: n }, (_, i) => {
    const at = 1000 + i * 67;
    const s = (at - 1000) / 1000;
    return { at, rows: new Map([[7, [7, v[0] * s, 600 + v[1] * s, v[2] * s, phase]]]) };
  });
const at = (buffer: BrPlaySnap[], t: number, extrapolate = true) => {
  const out: [number, number, number] = [0, 0, 0];
  expect(brPlayAt(buffer, 7, t, extrapolate, out)).toBe(true);
  return out;
};

describe("BR others in the air past the newest snapshot (flier-playback.ts)", () => {
  const v: [number, number, number] = [15, -4.5, 0];

  it("carries a canopy on along its glide instead of standing it still", () => {
    const buffer = snaps(6, v, 2);
    const newest = buffer.at(-1)!.at;
    const p = at(buffer, newest + 150);
    const truth = ((newest + 150 - 1000) / 1000) * 15;
    expect(p[0]).toBeCloseTo(truth, 3);
    expect(p[1]).toBeCloseTo(600 - 4.5 * ((newest + 150 - 1000) / 1000), 3);
    // (Before: stood on the newest snapshot, 2.25 m behind.)
    expect(at(buffer, newest + 150, false)[0]).toBeCloseTo(((newest - 1000) / 1000) * 15, 3);
  });

  it("never past EXTRAPOLATE_MS, and never on the ground", () => {
    const buffer = snaps(6, v, 2);
    const newest = buffer.at(-1)!.at;
    const far = at(buffer, newest + 5000);
    expect(far[0]).toBeCloseTo(((newest - 1000 + EXTRAPOLATE_MS) / 1000) * 15, 3);
    const walking = snaps(6, [6, 0, 0], 4);
    const vel: [number, number, number] = [0, 0, 0];
    expect(brFlierLead(walking, 7, walking.at(-1)!.at + 150, vel)).toBe(0);
    expect(at(walking, walking.at(-1)!.at + 150)[0]).toBeCloseTo(
      ((walking.at(-1)!.at - 1000) / 1000) * 6,
      3,
    );
  });

  it("hands over to the next snapshot without a step", () => {
    const all = snaps(8, v, 2);
    const late = all.slice(0, 6);
    const t = late.at(-1)!.at + 100;
    const before = at(late, t);
    const after = at(all, t);
    expect(
      Math.hypot(after[0] - before[0], after[1] - before[1], after[2] - before[2]),
    ).toBeLessThan(0.01);
  });

  it("leaves a flier that just left the ground (or a gap in its rows) where it is", () => {
    const buffer = snaps(6, v, 2);
    buffer[4]!.rows!.set(7, [7, 0, 0, 0, 4]);
    const vel: [number, number, number] = [0, 0, 0];
    expect(brFlierLead(buffer, 7, buffer.at(-1)!.at + 100, vel)).toBe(0);
  });
});
