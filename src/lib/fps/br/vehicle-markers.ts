/**
 * Enemy vehicle markers on the minimap (owner, 2026-12-10: "whenever an enemy player enters and
 * controls a drivable vehicle, the vehicle should become visible as a live red vehicle marker
 * on nearby players' minimaps"). Shared by the room (who may see what) and the client (how
 * the records read); no DOM here.
 *
 * The room decides, from its own occupancy (a vehicle's `driver`, the aircraft's `pilot`), never
 * from movement: a car rolling on after its driver got out is not marked, a car standing with
 * its driver in it is. Per viewer, only the occupied vehicles within the class's radius of the
 * eye the view is built from (yours, or the watched player's while spectating) are sent, as
 * [id, class, x, z, heading]: no seat, no name, no health, no height. A vehicle leaves the list
 * the publication its driver gets out, dies, is put out or the vehicle is wrecked.
 *
 * Classes (the icon registry's keys, minimap-vehicles.ts): a new kind of vehicle needs a line
 * in MARKER_CLASS_OF (and an icon if it is none of these shapes).
 */
import type { VehicleKind } from "./vehicles";

/** Marker classes in the records (their order is the protocol: append, never reorder). */
export const MARKER_CLASSES = ["car", "bike", "plane"] as const;
export type MarkerClass = (typeof MARKER_CLASSES)[number];
export const MARKER_CODE: Record<MarkerClass, number> = { car: 0, bike: 1, plane: 2 };

/** Which marker each drivable vehicle kind shows as. */
export const MARKER_CLASS_OF: Record<VehicleKind | "aircraft", MarkerClass> = {
  sedan: "car",
  suv: "car",
  pickup: "car",
  bike: "bike",
  aircraft: "plane",
};

/**
 * Detection (owner's spec §4, adapted to the island). The spec's starting values (car 250 m,
 * bike 200 m, plane 500 m) are for a map whose minimap shows a few hundred metres; ours shows
 * 3.3 km across in 180 px (18.5 m a pixel: BrHud MINI_ZOOM), where 250 m is 13 px from you,
 * under the edge of your own arrow. Scaled by 1.6 they sit 17–43 px out, still well inside the
 * window and a small part of the 10 km island; the ratios between the classes are the spec's.
 *
 * `holdM`: hysteresis. A marker appears at `radius` and goes only past `radius + holdM`, so a
 * car driving along the edge does not blink. Horizontal distance only: a plane overhead at
 * 400 m is as near as one on the runway.
 *
 * `sendMs`: how often a moving marker's position goes out (about 7.5 a second at the room's 15
 * snapshots a second); a marker appearing or going is sent with the very next snapshot.
 */
export const VEHICLE_MARKERS = {
  radiusM: { car: 400, bike: 320, plane: 800 } satisfies Record<MarkerClass, number>,
  holdM: 30,
  sendMs: 120,
  /**
   * Match phases in which markers are sent: from take-off ("plane" lasts until the last player
   * is down, and the first to land can already drive) to the end; not the warm-up on the
   * runway. A viewer still aboard the transport plane gets none (no minimap there).
   */
  phases: ["plane", "active", "ending"] as readonly string[],
} as const;

/** The aircraft's id in the records (the cars' ids are their index, well below it). */
export const AIRCRAFT_MARKER_ID = 65535;

/** Fields per record: id, class code, x (m), z (m), heading (whole degrees, 0…359). */
export const MARKER_FIELDS = 5;

/**
 * Heading in whole degrees from a yaw in radians (yaw 0 faces −z, + turns left, as players and
 * vehicles have it; the minimap rotates by −yaw).
 */
export const headingDeg = (yaw: number) => {
  const d = Math.round((yaw * 180) / Math.PI) % 360;
  return d < 0 ? d + 360 : d;
};

/**
 * The aircraft's horizontal heading (its yaw, as a vehicle's) from its orientation: the body's
 * forward (−z) turned into the world, flattened. Pointing straight up or down it has none:
 * its track over the ground then (`vx`, `vz`), else `fallback`.
 */
export function aircraftYaw(
  a: { qx: number; qy: number; qz: number; qw: number; vx: number; vz: number },
  fallback = 0,
) {
  const { qx: x, qy: y, qz: z, qw: w } = a;
  const fx = -2 * (x * z + w * y),
    fz = -(1 - 2 * (x * x + y * y));
  if (fx * fx + fz * fz > 0.0025) return Math.atan2(-fx, -fz);
  if (a.vx * a.vx + a.vz * a.vz > 1) return Math.atan2(-a.vx, -a.vz);
  return fallback;
}

/** An occupied vehicle as every view built at one moment shares it (BrViewFrame.occupied). */
export type OccupiedVehicle = {
  id: number;
  cls: MarkerClass;
  x: number;
  z: number;
  /** Heading, whole degrees. */
  h: number;
  /** The seat at the controls, and the other occupant's seat (−1: none). */
  driver: number;
  other: number;
};

/** What the room keeps per connection for the markers (BrSeatSync.markers). */
export class MarkerSync {
  /** The ids sent last (the hysteresis keeps these out to `radius + holdM`). */
  ids: number[] = [];
  /** The record list last sent (nothing unchanged is sent again). */
  sent: number[] = [];
  /** When positions last went out (room ms). */
  at = -1e9;
  /** The seat whose eye the markers were for (a spectator who changes target starts over). */
  eye = -1;
}

/**
 * The markers one view is allowed, by the room's occupancy: `occupied` is the frame's list,
 * `eye` the viewer's (or the watched player's) position and `self` the seats of that player
 * (never their own vehicle). Fills `out` with the authorized records, flat, and returns the
 * authorized ids (for the vehicle rows' driver field, match.ts brViewFor).
 *
 * Every occupied vehicle against this one eye: a few dozen at most against one point, once
 * per view, which is far less than the vehicle rows' own walk of every vehicle per view.
 */
export function markersFor(
  occupied: readonly OccupiedVehicle[],
  eye: { x: number; z: number },
  self: number,
  sync: MarkerSync,
  out: number[],
): number[] {
  const ids: number[] = [];
  for (const o of occupied) {
    // Your own vehicle (driving it, or beside the pilot) is never hostile. Squads would test
    // their team here; Project Island is every player for themselves.
    if (o.driver === self || o.other === self) continue;
    const r = VEHICLE_MARKERS.radiusM[o.cls];
    const reach = sync.ids.includes(o.id) ? r + VEHICLE_MARKERS.holdM : r;
    const dx = o.x - eye.x,
      dz = o.z - eye.z;
    if (dx * dx + dz * dz > reach * reach) continue;
    ids.push(o.id);
    out.push(o.id, MARKER_CODE[o.cls], Math.round(o.x), Math.round(o.z), o.h);
  }
  return ids;
}

/**
 * Whether this view carries the marker list: always when a marker appeared or went (at once:
 * nobody is shown in a vehicle they left), otherwise at most every `sendMs` and only when a
 * marker moved. Updates `sync` when it does.
 */
export function markerUpdate(
  sync: MarkerSync,
  ids: readonly number[],
  records: readonly number[],
  now: number,
): number[] | undefined {
  const same = ids.length === sync.ids.length && ids.every((id, i) => sync.ids[i] === id);
  sync.ids = ids as number[];
  if (same && (!ids.length || now - sync.at < VEHICLE_MARKERS.sendMs)) return undefined;
  const last = sync.sent;
  if (records.length === last.length && records.every((n, i) => last[i] === n)) return undefined;
  sync.sent = records as number[];
  sync.at = now;
  return records as number[];
}
