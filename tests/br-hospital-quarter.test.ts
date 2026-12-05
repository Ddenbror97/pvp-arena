import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { modelDoors } from "@/lib/fps/br/doors";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { buildIsland } from "@/lib/fps/br/island";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { HOSPITAL_QUARTER } from "@/lib/fps/br/layout";
import locationBuildings from "@/lib/fps/br/location-buildings.json";
import { modelLootSpots } from "@/lib/fps/br/loot";
import { PARKED_FOOT } from "@/lib/fps/br/parked-cars";
import type { CollisionData } from "@/lib/fps/br/static-world";
import { WORLD_ASSETS, type WorldMeta } from "@/lib/fps/br/world";

/**
 * The hospital quarter (owner, 2026-12-05: 20–35 new buildings round Central Hospital, "fun to
 * play around not generic and flat"; the ring on all four sides, "perfect i like it"; its gaps
 * filled, "add more of the new built buildings … just change the color/texture"): 47 town-kit
 * buildings, 29 designs and six colourways of them, on four streets ringing the campus, their
 * plots levelled to their streets, the ring's
 * streets and links in the world's roads at a drivable grade, every door at its pavement, every
 * building with loot on its floors, and the streets dressed with cover.
 */
const buffer = (path: string) => {
  const b = readFileSync(path);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};
const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
const meta = JSON.parse(readFileSync(`public${WORLD_ASSETS.meta}`, "utf8")) as WorldMeta;
const hf = await decodeHeightfield(buffer(`public${WORLD_ASSETS.height}`));
const cover = await decodeLandCover(buffer(`public${WORLD_ASSETS.landcover}`));
const island = buildIsland(hf, cover, meta, collision);
const poi = meta.pois.find((p) => p.id === "central-hospital")!;
const Q = HOSPITAL_QUARTER;
const plans = locationBuildings as Record<string, { foot: number[]; aprons: number[][] }>;
const turnXZ = (x: number, z: number, turn: number): [number, number] =>
  [
    [x, z] as [number, number],
    [z, -x] as [number, number],
    [-x, -z] as [number, number],
    [-z, x] as [number, number],
  ][turn & 3]!;
const placed = Q.lots.map((lot) => ({
  lot,
  p: island.layout.find(
    (p) =>
      p.model === lot.design &&
      Math.abs(p.x - (poi.x + lot.x)) < 0.01 &&
      Math.abs(p.z - (poi.z + lot.z)) < 0.01,
  ),
}));
/** A placement's footprint outline, every ~2 m (world x, z). */
function outline(model: string, x: number, z: number, turn: number) {
  const [fw, fd] = plans[model]!.foot as [number, number];
  const [w, d] = turn % 2 ? [fd, fw] : [fw, fd];
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= 8; i++)
    for (const s of [-1, 1]) {
      pts.push([x - w / 2 + (w * i) / 8, z + (s * d) / 2]);
      pts.push([x + (s * w) / 2, z - d / 2 + (d * i) / 8]);
    }
  return pts;
}
/** Distance from (x, z) to a polyline. */
function toLine(points: number[][], x: number, z: number) {
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1]!,
      [bx, bz] = points[i]!;
    const dx = bx! - ax!,
      dz = bz! - az!;
    const t = Math.max(0, Math.min(1, ((x - ax!) * dx + (z - az!) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - ax! - t * dx, z - az! - t * dz));
  }
  return best;
}

describe("The hospital quarter", () => {
  it("rings the campus with 47 new buildings, all placed, on all four sides", () => {
    expect(Q.lots.length).toBe(47);
    // 29 designs and six colourways; no design twice running along a street.
    expect(new Set(Q.lots.map((l) => l.design)).size).toBe(35);
    for (const { lot, p } of placed) expect(p, lot.design).toBeDefined();
    // Every side of the campus (the ring: north z < −200, south z > 120, west x < −150, east
    // x > 195) holds five or more.
    const sides = [
      Q.lots.filter((l) => l.z < -200).length,
      Q.lots.filter((l) => l.z > 120).length,
      Q.lots.filter((l) => l.x < -150 && l.z > -200 && l.z < 120).length,
      Q.lots.filter((l) => l.x > 195 && l.z > -200 && l.z < 120).length,
    ];
    for (const n of sides) expect(n).toBeGreaterThanOrEqual(5);
    // Not flat: heights from two storeys to six, more than one storey on most.
    const tall = placed.map(({ p }) => collision.models[p!.model]!.length);
    expect(Math.max(...tall)).toBeGreaterThan(Math.min(...tall));
  });

  it("stands every building on its level plot: never in the air, never dug in", () => {
    for (const { lot, p } of placed) {
      const hs = outline(lot.design, p!.x, p!.z, p!.turn).map(([x, z]) => hf.heightAt(x, z));
      // At the plot's low point, the plot level to within 0.6 m under it.
      expect(Math.min(...hs) - p!.y, lot.design).toBeGreaterThan(-0.05);
      expect(Math.max(...hs) - p!.y, lot.design).toBeLessThan(0.6);
    }
  });

  it("keeps every building off the roads and every door at its pavement", () => {
    for (const { lot, p } of placed) {
      for (const r of meta.roads)
        for (const [x, z] of outline(lot.design, p!.x, p!.z, p!.turn))
          expect(toLine(r.points, x, z), `${lot.design} on a road`).toBeGreaterThan(
            r.width / 2 + 1,
          );
      expect(modelDoors(collision, lot.design).length, lot.design).toBeGreaterThan(0);
      for (const [ax, az] of plans[lot.design]!.aprons) {
        const [dx, dz] = turnXZ(ax!, az!, p!.turn);
        const rise = p!.y - hf.heightAt(p!.x + dx, p!.z + dz);
        expect(rise, lot.design).toBeLessThan(0.25);
        expect(rise, lot.design).toBeGreaterThan(-0.35);
      }
    }
  });

  it("lays the ring's four streets and its links into the world's roads at a drivable grade", () => {
    for (const r of Q.roads) {
      // (The world file's roads carry no names: matched by their first and last points.)
      const [f, l] = [r.points[0]!, r.points.at(-1)!];
      const road = meta.roads.find(
        (q) =>
          Math.hypot(q.points[0]![0]! - poi.x - f[0], q.points[0]![1]! - poi.z - f[1]) < 0.2 &&
          Math.hypot(q.points.at(-1)![0]! - poi.x - l[0], q.points.at(-1)![1]! - poi.z - l[1]) <
            0.2,
      );
      expect(road, r.name).toBeDefined();
      const pts = road!.points;
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1]!,
          [bx, bz] = pts[i]!;
        const len = Math.hypot(bx! - ax!, bz! - az!);
        let prev = hf.heightAt(ax!, az!);
        for (let s = 10; s <= len; s += 10) {
          const h = hf.heightAt(ax! + ((bx! - ax!) * s) / len, az! + ((bz! - az!) * s) / len);
          expect(Math.abs(h - prev) / 10, `${r.name} at ${s.toFixed(0)} m`).toBeLessThan(0.1);
          prev = h;
        }
      }
    }
  });

  it("has loot spots on every building's floors", () => {
    for (const { lot } of placed)
      expect(modelLootSpots(collision, lot.design).length, lot.design).toBeGreaterThanOrEqual(8);
  });

  it("dresses the streets: lamps, cover between the buildings, the ambulance bay and car park", () => {
    const near = island.layout.filter(
      (p) =>
        p.x > poi.x - 200 &&
        p.x < poi.x + 245 &&
        p.z > poi.z - 260 &&
        p.z < poi.z + 175 &&
        !Q.lots.some((l) => l.design === p.model),
    );
    const count = (re: RegExp) => near.filter((p) => re.test(p.model)).length;
    expect(count(/lamp/)).toBeGreaterThan(40);
    expect(count(/civ-ambulance/)).toBeGreaterThanOrEqual(3);
    // (Parked cars, as parked-cars.ts swaps them for its own.)
    expect(near.filter((p) => p.model in PARKED_FOOT).length).toBeGreaterThan(10);
    expect(count(/jersey|dumpster|pallet|crate|hedge|bush|lot-wall/)).toBeGreaterThan(30);
  });
});
