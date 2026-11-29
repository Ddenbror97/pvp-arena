import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  decodeClip,
  encodeClip,
  FRAME_FLOATS,
  OFF,
  OFF_PILLS,
  PILL_FLOATS,
  PK_FPS,
  sampleClip,
} from "@/lib/fps/br/painkiller-clip";
import {
  PAINKILLER_CUE_SECONDS,
  PAINKILLER_CUES,
  PAINKILLER_GUN,
  PAINKILLER_LID_OPEN,
  PAINKILLER_MARKS,
  PAINKILLER_SECONDS,
  painkillerHold,
} from "@/lib/fps/br/painkiller-anim";
import { ITEMS } from "@/lib/fps/br/items";

/**
 * The first-person Painkillers clip as the game ships it (owner, 2026-11-29: rebuilt from
 * scratch). The lab (scripts/br/painkiller-lab) solves and checks it on the rig; these hold the
 * shipped file to what the lab checked and to the rules a played clip must keep whatever the lab
 * did: the bottle never moves in its hand, the lid only swings on its hinge and only while a
 * fingertip is at it, the capsules lie still in the palm, nothing jumps between two frames, and
 * the sounds and other players' figures keep the same moments.
 */
const file = readFileSync("public/fps/br/models/painkillers-pov.bin");
const clip = decodeClip(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
const report = JSON.parse(readFileSync("scripts/br/painkiller-lab/report.json", "utf8")) as {
  sha256: string;
  reports: { dress: string; failures: string[]; differsFromPolice?: number }[];
};
const frame = (i: number) => clip.data.subarray(i * FRAME_FLOATS, (i + 1) * FRAME_FLOATS);
const v3 = (f: Float32Array, o: number) => new THREE.Vector3(f[o], f[o + 1], f[o + 2]);
const q4 = (f: Float32Array, o: number) => new THREE.Quaternion(f[o], f[o + 1], f[o + 2], f[o + 3]);
const deg = THREE.MathUtils.radToDeg;

describe("the baked clip", () => {
  it("is the one the lab checked, and it passed on both arm dresses", () => {
    expect(createHash("sha256").update(file).digest("hex")).toBe(report.sha256);
    expect(report.reports.map((r) => r.dress)).toEqual(["police", "jacket"]);
    for (const r of report.reports) expect(r.failures).toEqual([]);
    // One clip for both: the two rigs (the same gloves) solve to the same numbers.
    expect(report.reports[1]!.differsFromPolice).toBe(0);
  });
  it("lasts the item's use, at 60 frames a second", () => {
    expect(clip.seconds).toBe(PAINKILLER_SECONDS);
    expect(ITEMS.painkillers.useMs).toBe(PAINKILLER_SECONDS * 1000);
    expect(clip.frames).toBe(PAINKILLER_SECONDS * PK_FPS + 1);
    expect(clip.data.length).toBe(clip.frames * FRAME_FLOATS);
  });
  it("keeps the timeline the sounds and the figures use", () => {
    expect(clip.cues.length).toBe(PAINKILLER_CUE_SECONDS.length);
    clip.cues.forEach(([t, name], i) => {
      expect(name).toBe(PAINKILLER_CUE_SECONDS[i]![1]);
      expect(t).toBeCloseTo(PAINKILLER_CUE_SECONDS[i]![0], 6);
      expect(PAINKILLER_CUES[i]![0]).toBeCloseTo(t / PAINKILLER_SECONDS, 6);
    });
    for (const [name, t] of Object.entries(PAINKILLER_MARKS))
      expect(clip.marks[name]).toBeCloseTo(t, 6);
    expect(clip.gun.down).toBeCloseTo(PAINKILLER_GUN.down, 6);
    expect(clip.gun.up).toBeCloseTo(PAINKILLER_GUN.up, 6);
    // The gun is back up (0.28 s) before the use completes.
    expect(clip.gun.up + 0.28).toBeLessThan(PAINKILLER_SECONDS);
  });
  it("holds unit rotations and directions", () => {
    for (let i = 0; i < clip.frames; i++) {
      const f = frame(i);
      for (const side of ["R", "L"] as const) {
        expect(q4(f, OFF[side] + 3).length()).toBeCloseTo(1, 3);
        expect(v3(f, OFF[side] + 7).length()).toBeCloseTo(1, 3);
        for (let j = 0; j < 15; j++)
          expect(q4(f, OFF[side] + 10 + j * 4).length()).toBeCloseTo(1, 3);
      }
      expect(q4(f, OFF.bottle + 3).length()).toBeCloseTo(1, 3);
    }
  });
});

describe("the bottle, its lid and the capsules", () => {
  it("the bottle never moves in the right hand, and the hand's fingers never let go", () => {
    const inHand = (i: number) => {
      const f = frame(i);
      const hq = q4(f, OFF.R + 3)
        .normalize()
        .invert();
      return {
        p: v3(f, OFF.bottle).sub(v3(f, OFF.R)).applyQuaternion(hq),
        q: hq.multiply(q4(f, OFF.bottle + 3).normalize()),
      };
    };
    const first = inHand(0);
    for (let i = 1; i < clip.frames; i++) {
      const now = inHand(i);
      expect(now.p.distanceTo(first.p)).toBeLessThan(0.0004);
      expect(deg(now.q.angleTo(first.q))).toBeLessThan(0.2);
      for (let j = 0; j < 60; j++)
        expect(Math.abs(frame(i)[OFF.R + 10 + j]! - frame(0)[OFF.R + 10 + j]!)).toBeLessThan(1e-3);
    }
  });
  it("the lid is shut at both ends, swings only in its two windows and stands open between", () => {
    const m = PAINKILLER_MARKS;
    for (let i = 0; i < clip.frames; i++) {
      const t = i / PK_FPS,
        a = frame(i)[OFF.lid]!;
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(PAINKILLER_LID_OPEN + 1e-3);
      if (t <= m.open || t >= m.closed) expect(a).toBeCloseTo(0, 3);
      if (t >= m.opened && t <= m.close) expect(a).toBeCloseTo(PAINKILLER_LID_OPEN, 3);
    }
  });
  it("the capsules show from the shake to the swallow and lie still in the left palm", () => {
    const m = PAINKILLER_MARKS;
    for (let k = 0; k < 2; k++) {
      const o = OFF_PILLS + k * PILL_FLOATS;
      const inPalm = (i: number) => {
        const f = frame(i);
        return v3(f, o)
          .sub(v3(f, OFF.L))
          .applyQuaternion(
            q4(f, OFF.L + 3)
              .normalize()
              .invert(),
          );
      };
      const landed = Math.ceil((clip.cues.filter((c) => c[1] === "pour")[k]![0] + 0.1) * PK_FPS);
      const rest = inPalm(landed);
      // In the palm: a little above the wrist's plane, between the wrist and the knuckles.
      expect(rest.y).toBeGreaterThan(0.01);
      expect(rest.y).toBeLessThan(0.04);
      expect(rest.x).toBeGreaterThan(0.05);
      expect(rest.x).toBeLessThan(0.11);
      for (let i = 0; i < clip.frames; i++) {
        const t = i / PK_FPS,
          shown = frame(i)[o + 7]! > 0.5;
        if (t < m.tipped || t >= m.swallow) expect(shown).toBe(false);
        if (i >= landed && t < m.swallow - 0.02) {
          expect(shown).toBe(true);
          expect(inPalm(i).distanceTo(rest)).toBeLessThan(0.0004);
        }
      }
    }
  });
});

describe("the motion", () => {
  it("starts and ends with the hands out of the picture", () => {
    for (const i of [0, clip.frames - 1])
      for (const side of ["R", "L"] as const) expect(frame(i)[OFF[side] + 1]!).toBeLessThan(-0.45);
    // …and has them away before the gun comes up.
    const up = frame(Math.round(clip.gun.up * PK_FPS));
    expect(up[OFF.R + 1]!).toBeLessThan(-0.3);
    expect(up[OFF.L + 1]!).toBeLessThan(-0.3);
  });
  it("has no jump between two frames (hands, forearms, fingers)", () => {
    for (let i = 1; i < clip.frames; i++) {
      const a = frame(i - 1),
        b = frame(i);
      for (const side of ["R", "L"] as const) {
        const o = OFF[side];
        expect(v3(a, o).distanceTo(v3(b, o)) * PK_FPS).toBeLessThan(2.8);
        expect(deg(q4(a, o + 3).angleTo(q4(b, o + 3)))).toBeLessThan(9);
        expect(deg(v3(a, o + 7).angleTo(v3(b, o + 7)))).toBeLessThan(6);
        for (let j = 0; j < 15; j++)
          expect(deg(q4(a, o + 10 + j * 4).angleTo(q4(b, o + 10 + j * 4)))).toBeLessThan(14);
      }
    }
  });
  it("keeps the hands in front of the eye and inside an arm's reach", () => {
    const shoulder = {
      R: new THREE.Vector3(0.19, -0.15, 0.1),
      L: new THREE.Vector3(-0.19, -0.15, 0.1),
    };
    for (let i = 0; i < clip.frames; i++)
      for (const side of ["R", "L"] as const) {
        const w = v3(frame(i), OFF[side]);
        expect(w.z).toBeLessThan(-0.05);
        expect(w.distanceTo(shoulder[side])).toBeLessThan(0.56 + 0.05);
      }
  });
  it("samples between frames and survives a round trip", () => {
    const out = new Float32Array(FRAME_FLOATS);
    sampleClip(clip, 100 / PK_FPS, out);
    for (let j = 0; j < FRAME_FLOATS; j++) expect(out[j]).toBeCloseTo(frame(100)[j]!, 4);
    sampleClip(clip, 100.5 / PK_FPS, out);
    expect(q4(out, OFF.L + 3).length()).toBeCloseTo(1, 5);
    expect(out[OFF.L]!).toBeCloseTo((frame(100)[OFF.L]! + frame(101)[OFF.L]!) / 2, 5);
    // Past either end: the end frames.
    sampleClip(clip, -1, out);
    expect(out[OFF.R + 1]).toBeCloseTo(frame(0)[OFF.R + 1]!, 5);
    sampleClip(clip, 99, out);
    expect(out[OFF.R + 1]).toBeCloseTo(frame(clip.frames - 1)[OFF.R + 1]!, 5);
    const { data, ...header } = clip;
    const again = decodeClip(encodeClip(header, data));
    expect(again.cues).toEqual(clip.cues);
    for (let j = 0; j < data.length; j += 97) expect(again.data[j]).toBeCloseTo(data[j]!, 4);
  });
});

describe("other players' figures", () => {
  it("show the bottle, open, pour, take and close at the clip's own moments", () => {
    const at = (t: number) => painkillerHold(t / PAINKILLER_SECONDS);
    const m = PAINKILLER_MARKS;
    expect(at(0).shown).toBe(false);
    expect(at(PAINKILLER_SECONDS).shown).toBe(false);
    expect(at(1).shown).toBe(true);
    expect(at(m.open).lid).toBeCloseTo(0, 5);
    expect(at(m.opened).lid).toBeCloseTo(PAINKILLER_LID_OPEN, 5);
    expect(at(m.close).lid).toBeCloseTo(PAINKILLER_LID_OPEN, 5);
    expect(at(m.closed).lid).toBeCloseTo(0, 5);
    expect(at(m.tip).roll).toBeCloseTo(0, 5);
    expect(at(m.tipped + 0.2).roll).toBeGreaterThan(1.5);
    expect(at(m.upright).roll).toBeCloseTo(0, 5);
    // The left hand is at the mouth when the capsules are swallowed, and at the lid to close it.
    const mouth = at(m.swallow).left;
    expect(mouth[1]).toBeGreaterThan(1.45);
    const lid = at(m.close),
      d = Math.hypot(
        lid.left[0] - lid.hand[0],
        lid.left[1] - lid.hand[1],
        lid.left[2] - lid.hand[2],
      );
    expect(d).toBeLessThan(0.12);
  });
});
