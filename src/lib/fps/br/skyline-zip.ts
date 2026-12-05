import { SKYLINE } from "./skyline";
import skylinePlan from "./skyline-plan.json";
import type { ZipLineDef } from "./zipline";

/**
 * Skyline Residences' rooftop zip-lines (owner, 2026-12-05: "add our already working zep-line to
 * the roof tops so players can ride to diffrent rooftops"). Five lines, every one downhill, join
 * the five towers' roofs: from the Spire (the island's highest deck) to the Terrace and the
 * Basalt towers, from those to the first two towers, and from tower A to tower B. The lifts take
 * you up a tower; the lines take you across.
 *
 * Each line starts at a steel gantry on its tower's parapet (the stand on the deck, the cable's
 * first point just outside the parapet, 3 m up) and ends at an A-frame on the next roof, the
 * rider dropping onto that roof's deck (`landY`). The ride itself is the zip-line's own code
 * (zipline.ts): the same timing curve, pose, camera and network as the Iron Peaks lines.
 *
 * Model points are on each tower's storey plan (x across, z toward its south front), chosen clear
 * of the roofs' houses, crowns, gardens and furniture (art/blender/br/towns/skytower.py; the
 * condo roofs' helipad and pool). Frames: world metres (x east, y up, z south).
 */

/** The Skyline Residences POI (world.v7.json): its centre and pad. */
export const SKYLINE_POI = { x: 3470.3, z: -1699.2, pad: 51.33 } as const;

const FL = skylinePlan.floor;
/** A tower's roof deck (its walking level), world y. */
export function roofDeckY(id: string): number {
  const t = SKYLINE.towers.find((q) => q.id === id)!;
  return SKYLINE_POI.pad + (t.floors + 1) * SKYLINE.storey + FL;
}
const centre = (id: string) => {
  const t = SKYLINE.towers.find((q) => q.id === id)!;
  return { x: SKYLINE_POI.x + t.dx, z: SKYLINE_POI.z + t.dz };
};

/** The cable's first point: this far past the stand (m, horizontally) and this high over the deck. */
const START_OUT = 1.7;
const START_UP = 3.0;
/** The cable's last point over the landing roof's deck (as the Pine Ridge station's, 3.4 m). */
const END_UP = 3.4;

type RoofLine = {
  name: string;
  from: string;
  /** The stand on the start roof (model x, z). */
  stand: [number, number];
  to: string;
  /** The cable's end over the landing roof (model x, z). */
  end: [number, number];
};

const LINES: RoofLine[] = [
  { name: "Spire → Terrace", from: "spire", stand: [11.8, 2.0], to: "terrace", end: [-9.0, -5.0] },
  { name: "Spire → Basalt", from: "spire", stand: [-7.0, 9.8], to: "basalt", end: [8.5, -5.0] },
  { name: "Terrace → Tower A", from: "terrace", stand: [-13.6, 9.0], to: "a", end: [9.0, -2.0] },
  { name: "Basalt → Tower B", from: "basalt", stand: [11.8, 5.0], to: "b", end: [-8.5, -1.0] },
  { name: "Tower A → Tower B", from: "a", stand: [11.6, 10.0], to: "b", end: [-9.0, -6.2] },
];

/** The rooftop lines' definitions (ids follow the Iron Peaks lines'). */
export function skylineZipDefs(firstId: number): ZipLineDef[] {
  return LINES.map((l, i) => {
    const a = centre(l.from),
      b = centre(l.to);
    const stand = { x: a.x + l.stand[0], z: a.z + l.stand[1] };
    const endXZ = { x: b.x + l.end[0], z: b.z + l.end[1] };
    const dx = endXZ.x - stand.x,
      dz = endXZ.z - stand.z;
    const d = Math.hypot(dx, dz);
    const start = {
      x: +(stand.x + (dx / d) * START_OUT).toFixed(3),
      y: +(roofDeckY(l.from) + START_UP).toFixed(3),
      z: +(stand.z + (dz / d) * START_OUT).toFixed(3),
    };
    const span = Math.hypot(endXZ.x - start.x, endXZ.z - start.z);
    // A rooftop hop: a short push and brake, cruising near 14 m/s (50 km/h).
    const accelMs = 1_500,
      brakeMs = 2_000;
    const rideMs = Math.round((span / 14 + (accelMs + brakeMs) / 2000) * 10) * 100;
    return {
      id: firstId + i,
      name: l.name,
      start,
      stand: { x: +stand.x.toFixed(3), y: +roofDeckY(l.from).toFixed(3), z: +stand.z.toFixed(3) },
      end: {
        x: +endXZ.x.toFixed(3),
        y: +(roofDeckY(l.to) + END_UP).toFixed(3),
        z: +endXZ.z.toFixed(3),
      },
      sag: 0.022,
      rideMs,
      accelMs,
      brakeMs,
      endSpeed: 2.2,
      // Over the parapet's glass (1.15 m), as over the broadcast tower's rail.
      pullLift: 1.15,
      landY: +roofDeckY(l.to).toFixed(3),
    };
  });
}
