import { describe, expect, it } from "vitest";
import { existsSync, statSync } from "node:fs";
import {
  MINE_SOUND,
  mineAir,
  mineCreak,
  mineDrip,
  mineHum,
  mineImpulse,
} from "../src/lib/fps/br/mine-audio";

/** Iron Peak Mines' synthesised sound (owner's spec §11): seamless loops, sane levels. */
const RATE = 48000;

const peak = (s: Float32Array) => s.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const rms = (s: Float32Array, a = 0, b = s.length) => {
  let e = 0;
  for (let i = a; i < b; i++) e += s[i]! ** 2;
  return Math.sqrt(e / Math.max(1, b - a));
};
/** The loop's join (last sample → first) against the largest step within it. */
function joinRatio(s: Float32Array) {
  let steps = 0;
  for (let i = 1; i < s.length; i++) steps += Math.abs(s[i]! - s[i - 1]!);
  return Math.abs(s[0]! - s[s.length - 1]!) / (steps / (s.length - 1));
}

describe("Iron Peak Mines' sound", () => {
  it("the loops (the air, the power station's hum) join without a click", () => {
    for (const loop of [mineAir(RATE), mineHum(RATE)]) {
      expect(Number.isFinite(rms(loop))).toBe(true);
      // The step across the join no bigger than a few of the loop's own average steps.
      expect(joinRatio(loop)).toBeLessThan(6);
      expect(peak(loop)).toBeLessThanOrEqual(0.6);
      expect(rms(loop)).toBeGreaterThan(0.05);
    }
  });

  it("the rock's reverberation dies away within its length, dark at the end", () => {
    for (const ch of mineImpulse(RATE)) {
      const head = rms(ch, 0, RATE * 0.3),
        tail = rms(ch, ch.length - RATE * 0.3);
      expect(tail).toBeLessThan(head * 0.01);
      expect(peak(ch)).toBeLessThanOrEqual(0.6 + 1e-6);
    }
    // Unit energy over both ears: the echo comes back at the return's level (owner: "to load"),
    // about 7 dB under the sound itself, not 14 dB over it as it did.
    const [l, r] = mineImpulse(RATE);
    let e = 0;
    for (const v of l) e += v * v;
    for (const v of r) e += v * v;
    expect(e).toBeCloseTo(1, 3);
    const wet = 20 * Math.log10(Math.sqrt(e / 2) * MINE_SOUND.reverb);
    expect(wet).toBeLessThan(-5);
    expect(wet).toBeGreaterThan(-12);
  });

  it("drops and creaks are short, soft at both ends, and differ by variant", () => {
    const drips = [0, 1, 2, 3].map((v) => mineDrip(RATE, v));
    const creaks = [0, 1, 2].map((v) => mineCreak(RATE, v));
    for (const s of [...drips, ...creaks]) {
      expect(s.length / RATE).toBeLessThan(1.2);
      expect(peak(s)).toBeGreaterThan(0.3);
      expect(Math.abs(s[s.length - 1]!)).toBeLessThan(0.02);
    }
    expect(rms(drips[0]!)).not.toBeCloseTo(rms(drips[1]!), 6);
    expect(rms(creaks[0]!)).not.toBeCloseTo(rms(creaks[2]!), 6);
  });

  it("the tunnels' recording is there", () => {
    const f = "public/fps/audio/br-mine-loop-v1.mp3";
    expect(existsSync(f)).toBe(true);
    // 60.5 s at 80 kb/s: about 600 KB (not the 19 MB original).
    expect(statSync(f).size).toBeLessThan(800_000);
    expect(MINE_SOUND.ambience).toBeGreaterThan(0);
  });
});
