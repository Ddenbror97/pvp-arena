import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { decodeHeightfield, type Heightfield } from "@/lib/fps/br/heightfield";
import { buildIsland, type Island } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { lifts } from "@/lib/fps/br/lifts";
import {
  createBrMatch,
  seatHuman,
  stepBrMatch,
  type BrInput,
  type BrMatchState,
} from "@/lib/fps/br/match";
import { stepBody, type BrBody } from "@/lib/fps/br/movement";
import { SKYLINE } from "@/lib/fps/br/skyline";
import { roofDeckY, SKYLINE_POI } from "@/lib/fps/br/skyline-zip";
import type { CollisionData } from "@/lib/fps/br/static-world";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";
import { ZIPLINE, ZIPLINES, zipLineAt, zipStationBoxes } from "@/lib/fps/br/zipline";
import { TICK_MS } from "@/lib/fps/simulation";

/**
 * Skyline Residences' rooftop zip-lines (owner, 2026-12-05: "add our already working zep-line to
 * the roof tops so players can ride to diffrent rooftops"): five lines between the five towers'
 * roofs, every one downhill. On the real island and through the match: each line's stand on its
 * roof, a cable clear of the towers, the ride on E and the drop onto the next roof's deck, and
 * every roof reached from the Spire's.
 */
const buffer = (path: string) => {
  const b = readFileSync(path);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8")) as WorldMeta;
const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
let hf: Heightfield, island: Island;
beforeAll(async () => {
  hf = await decodeHeightfield(buffer(`public${WORLD_ASSETS.height}`));
  const cover = await decodeLandCover(buffer(`public${WORLD_ASSETS.landcover}`));
  island = buildIsland(hf, cover, meta, collision);
}, 120_000);
const groundAt = (x: number, z: number) => hf.heightAt(x, z);
const ROOF = ZIPLINES.filter((l) => l.id >= 2);
const centre = (id: string) => {
  const t = SKYLINE.towers.find((q) => q.id === id)!;
  return { x: SKYLINE_POI.x + t.dx, z: SKYLINE_POI.z + t.dz };
};
/** The tower whose roof a point is over (within its 32 × 26 m storey plan). */
const towerAt = (x: number, z: number) =>
  SKYLINE.towers.find((t) => {
    const c = centre(t.id);
    return Math.abs(x - c.x) < 16 && Math.abs(z - c.z) < 13;
  })?.id;
const input = (seq: number, extra: Partial<BrInput> = {}): BrInput => ({
  seq,
  forward: 0,
  strafe: 0,
  yaw: 0,
  ...extra,
});
function liveMatch(at: { x: number; y: number; z: number }) {
  const state = createBrMatch(meta, 7, groundAt);
  seatHuman(state, "rider", "Rider");
  state.phase = "active";
  state.planeAt = -600_000;
  for (const s of state.seats) {
    if (s.seat > 0) s.dead = true;
    Object.assign(s.body, { phase: "ground", grounded: true, velocityY: 0, vx: 0, vz: 0 });
  }
  Object.assign(state.seats[0]!.body, at);
  return state;
}
function tick(state: BrMatchState, now: number, seq: number, zip: boolean) {
  const acts = new Map(zip ? [[0, [{ act: "zip" as const }]]] : []);
  const inputs = new Map([[0, input(seq)]]);
  stepBrMatch(state, island.solid, meta, inputs, now, TICK_MS, acts as never);
}

describe("Skyline rooftop zip-lines", () => {
  it("joins the five roofs, every line downhill from one tower's roof to another's", () => {
    // Its pad, as the world has it.
    const poi = meta.pois.find((p) => p.id === "skyline")!;
    expect(poi.x).toBeCloseTo(SKYLINE_POI.x, 1);
    expect(poi.z).toBeCloseTo(SKYLINE_POI.z, 1);
    expect(poi.padHeight!).toBeCloseTo(SKYLINE_POI.pad, 1);
    expect(ROOF.length).toBe(5);
    for (const l of ROOF) {
      const from = towerAt(l.stand.x, l.stand.z),
        to = towerAt(l.end.x, l.end.z);
      expect(from, l.name).toBeDefined();
      expect(to, l.name).toBeDefined();
      expect(from, l.name).not.toBe(to);
      expect(l.stand.y, l.name).toBeCloseTo(roofDeckY(from!), 2);
      expect(l.landY, l.name).toBeCloseTo(roofDeckY(to!), 2);
      expect(l.start.y - l.end.y, l.name).toBeGreaterThan(8);
    }
  });

  it("reaches every roof from the Spire's: by line, or the lift up a tower", () => {
    const seen = new Set(["spire"]);
    for (let grew = true; grew;) {
      grew = false;
      for (const l of ROOF) {
        const a = towerAt(l.stand.x, l.stand.z)!,
          b = towerAt(l.end.x, l.end.z)!;
        if (seen.has(a) && !seen.has(b)) {
          seen.add(b);
          grew = true;
        }
      }
    }
    expect([...seen].sort()).toEqual(SKYLINE.towers.map((t) => t.id).sort());
    // And each tower's lift runs from its lobby to its roof (br-skyline rides them).
    const roofs = SKYLINE.towers.map((t) => roofDeckY(t.id));
    for (const l of lifts(hf).filter((q) => towerAt(q.x, q.z)))
      expect(roofs.some((y) => Math.abs(y - l.stops.at(-1)!) < 0.6)).toBe(true);
  });

  it("stands each line's rider on its roof's deck, the handle in reach", () => {
    for (const l of ROOF) {
      const y = island.solid.supportAt(l.stand.x, l.stand.z, 0.3, l.stand.y + 0.5);
      expect(y, l.name).toBeCloseTo(l.stand.y, 1);
      expect(zipLineAt(l.stand.x, l.stand.y, l.stand.z)?.id, l.name).toBe(l.id);
    }
  });

  it("keeps the hanging rider clear of the towers, their roofs and crowns all the way", () => {
    const at = { x: 0, y: 0, z: 0 };
    for (const l of ROOF) {
      for (let s = 1.2; s < l.length - 1.5; s += 0.5) {
        l.cableAt(l.uAt(s), at);
        const feet = at.y - ZIPLINE.handleDrop - ZIPLINE.armSpan;
        expect(
          island.solid.blocked(at.x, feet + 0.05, at.z, at.y - feet, 0.45),
          `${l.name}: rider blocked at ${s.toFixed(1)} m`,
        ).toBe(false);
        expect(feet - groundAt(at.x, at.z), l.name).toBeGreaterThan(20);
      }
    }
  });

  it("rides on E from each stand and drops the rider onto the next roof's deck", () => {
    for (const l of ROOF) {
      const state = liveMatch(l.stand);
      const rider = state.seats[0]!;
      let now = 0;
      tick(state, now, 0, true);
      expect(rider.body.phase, l.name).toBe("zip");
      expect(rider.body.zip?.id, l.name).toBe(l.id);
      let landedAt = -1;
      for (let seq = 1; now < l.T.done + 4_000 && landedAt < 0; seq++) {
        tick(state, (now += TICK_MS), seq, false);
        if (rider.body.phase === "ground") landedAt = now;
      }
      expect(landedAt, l.name).toBeGreaterThan(0);
      expect(landedAt / 1000, l.name).toBeCloseTo(l.T.done / 1000, 0);
      const land = l.landing(groundAt);
      expect(land.y, l.name).toBeCloseTo(l.landY!, 2);
      expect(rider.body.y, l.name).toBeCloseTo(l.landY!, 1);
      // On the deck, standing (not falling through a roof house or off the parapet), and free to
      // walk a step on.
      for (let i = 0; i < 30; i++) tick(state, (now += TICK_MS), 100 + i, false);
      expect(rider.body.phase, l.name).toBe("ground");
      expect(rider.body.y, l.name).toBeCloseTo(l.landY!, 1);
      const b: BrBody = { ...rider.body, grounded: true, crouched: false, velocityY: 0 };
      const x0 = b.x,
        z0 = b.z;
      for (let t = 0; t < 20; t++)
        stepBody(island.solid, b, { forward: 1, strafe: 0, yaw: l.heading }, TICK_MS);
      expect(Math.hypot(b.x - x0, b.z - z0), l.name).toBeGreaterThan(1);
      expect(b.y, l.name).toBeCloseTo(l.landY!, 1);
    }
  });

  it("puts the rooftop stations in the collision world", () => {
    const boxes = zipStationBoxes(groundAt);
    const near = (x: number, z: number, r: number) =>
      boxes.some((b) => Math.hypot((b[0]! + b[3]!) / 2 - x, (b[2]! + b[5]!) / 2 - z) < r);
    for (const l of ROOF) {
      expect(near(l.end.x, l.end.z, 2.5), l.name).toBe(true);
      expect(near(l.start.x, l.start.z, 2.5), l.name).toBe(true);
    }
  });
});
