import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FENCE_BREAKS, fenceBreak } from "@/lib/fps/br/br-audio";

/**
 * A rail fence section breaking is the owner's recording (2026-12-08): two breaks in one file
 * (scripts/fps/build-br-fence-audio.mjs), one or the other played per section.
 */
describe("the fence recording (owner, 2026-12-08)", () => {
  it("holds its two breaks back to back, each from its first crack", () => {
    const wav = readFileSync("public/fps/audio/br-fence-break-v2.wav");
    const rate = wav.readUInt32LE(24),
      samples = wav.readUInt32LE(40) / 2;
    const at = (s: number) => Math.round(s * rate);
    expect(wav.readUInt16LE(22)).toBe(1); // (Mono: the 3D panner's.)
    expect(FENCE_BREAKS[0].offset).toBe(0);
    expect(at(FENCE_BREAKS[1].offset)).toBe(at(FENCE_BREAKS[0].duration));
    expect(at(FENCE_BREAKS[1].offset + FENCE_BREAKS[1].duration)).toBe(samples);
    for (const b of FENCE_BREAKS) {
      // Loud within 15 ms of its start (a section goes the moment it is hit), quiet at its end.
      let early = 0,
        late = 0;
      for (let i = 0; i < at(0.015); i++) {
        early = Math.max(early, Math.abs(wav.readInt16LE(44 + (at(b.offset) + i) * 2)));
        late = Math.max(
          late,
          Math.abs(wav.readInt16LE(44 + (at(b.offset + b.duration) - 1 - i) * 2)),
        );
      }
      expect(early).toBeGreaterThan(0.05 * 32767);
      expect(late).toBeLessThan(0.01 * 32767);
    }
  });
  it("gives a section the same break for everyone, and both breaks along a fence", () => {
    expect(fenceBreak([10.2, 0.6, -3.7])).toBe(fenceBreak([10.9, 1.1, -3.1]));
    const heard = new Set<unknown>();
    for (let k = 0; k < 20; k++) heard.add(fenceBreak([100 + k * 2.2, 0.6, 40]));
    expect(heard.size).toBe(2);
  });
});
