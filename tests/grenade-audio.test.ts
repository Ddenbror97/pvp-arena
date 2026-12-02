import { describe, expect, it } from "vitest";
import {
  FIRE_BED,
  GRENADE_CUES,
  grenadeLevel,
  grenadeVoices,
  nearestCell,
  type GrenadeCue,
} from "../src/lib/fps/grenades/grenade-audio";

describe("grenade sounds", () => {
  it("are louder close by, fainter with distance and muffled through a wall, in every mode", () => {
    for (const kind of Object.keys(GRENADE_CUES) as GrenadeCue[]) {
      let last = Infinity;
      for (const d of [0, 1, 3, 6, 12, 24, 48]) {
        const level = grenadeLevel(kind, d);
        expect(level, `${kind} at ${d} m`).toBeLessThanOrEqual(last);
        last = level;
      }
      expect(grenadeLevel(kind, 0)).toBe(1);
      expect(grenadeLevel(kind, 300)).toBe(0);
      expect(grenadeLevel(kind, 5, true)).toBeLessThan(grenadeLevel(kind, 5));
    }
    // An HE: full within 10 m, then gently down: 57 % at 20, 42 % at 30, heard across a map.
    expect(grenadeLevel("he", 10)).toBe(1);
    expect(grenadeLevel("he", 20)).toBeCloseTo(0.574, 2);
    expect(grenadeLevel("he", 30)).toBeCloseTo(0.415, 2);
    expect(grenadeLevel("he", 60)).toBeGreaterThan(0.2);
    // Louder at every distance than the first distance model (6 m, power 1).
    for (const d of [8, 15, 30, 60, 90]) expect(grenadeLevel("he", d)).toBeGreaterThan(6 / d);
    // A bounce is a close sound; a blast carries.
    expect(grenadeLevel("bounce", 30)).toBeLessThan(grenadeLevel("he", 30) / 4);
  });

  it("plays the owner's recordings once decoded, a new stretch of the burning each time", () => {
    const none = () => false,
      all = () => true;
    expect(grenadeVoices("he", none)).toEqual([{ sample: "heBlast", gain: GRENADE_CUES.he.gain }]);
    expect(grenadeVoices("he", all)[0]!.sample).toBe("heRecorded");
    expect(grenadeVoices("fire-crackle", none)[0]!.sample).toBe("fireCrackle");
    // The smoke: the can hissing out (the recording) once, or the synthesized pop and hiss.
    expect(grenadeVoices("smoke", all)).toEqual([{ sample: "smokeRecorded", gain: 0.42 }]);
    expect(grenadeVoices("smoke", none).map((v) => v.sample)).toEqual(["smokePop", "smokeHiss"]);
    // The ignition: the whoosh and the burning at once.
    expect(grenadeVoices("fire", all).map((v) => v.sample)).toEqual(["fireBurst", "fireBed"]);
    let last = -1;
    const end = FIRE_BED.pad + FIRE_BED.count * FIRE_BED.slot;
    for (let i = 0; i < 40; i++) {
      const part = grenadeVoices("fire-crackle", all)[0]!.part!;
      expect(part.offset).not.toBe(last);
      expect(part.offset + part.duration).toBeLessThanOrEqual(end);
      const slot = (part.offset - FIRE_BED.pad) / FIRE_BED.slot;
      expect(slot).toBeCloseTo(Math.round(slot), 6);
      last = part.offset;
    }
  });

  it("hears a fire from its nearest flames", () => {
    const cells = [0, 0, 0, 0, 3, 0, 0, 400, 6, 0, 1, 900];
    expect(nearestCell(cells, { x: 5.5, y: 1.7, z: 0 })).toBe(8);
    expect(nearestCell(cells, { x: -2, y: 1.7, z: 0 })).toBe(0);
  });
});
