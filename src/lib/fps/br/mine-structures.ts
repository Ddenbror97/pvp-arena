import type { Ladder } from "./ladders";
import { MINE_PORTALS, MINE_TUNNELS, tunnelLine } from "./mine-layout";

/**
 * Iron Peak Mines: what is built inside the voids (mine-layout.ts) and stands in their portals —
 * the main hall's steel gallery and its stairs, the service shaft's switchback stairs up to exit
 * C, the railings round the drops, the old shaft's ladder, and the bollards that keep vehicles
 * out of the portals (vehicles drive on the bare heightfield: a car in a tunnel would ride the
 * mountain over it). Each is an axis-aligned box (collision like any bridge or wall box) with a
 * finish for the renderer.
 *
 * Gameplay module (no rendering state): the server room and client prediction collide with the
 * same boxes.
 */

export type MineFinish =
  "grating" | "steel" | "rail" | "stair" | "post" | "concrete" | "timber" | "set";

export type MinePart = {
  /** x0, y0, z0, x1, y1, z1 (world). */
  box: [number, number, number, number, number, number];
  finish: MineFinish;
};

/** Stairs: rise and going of a step, thickness of a tread (m). */
const RISE = 0.2;
const GOING = 0.3;
const TREAD = 0.25;
/** Railings: height and thickness. */
const RAIL_H = 1.05;
const RAIL_T = 0.06;

const part = (
  finish: MineFinish,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
): MinePart => ({
  box: [
    +Math.min(x0, x1).toFixed(3),
    +Math.min(y0, y1).toFixed(3),
    +Math.min(z0, z1).toFixed(3),
    +Math.max(x0, x1).toFixed(3),
    +Math.max(y0, y1).toFixed(3),
    +Math.max(z0, z1).toFixed(3),
  ],
  finish,
});

/**
 * A straight flight along x (dir ±1) from x0, rising from `y` (the floor it leaves) by `steps`
 * risers, between z0 and z1: each tread a thin box (the space under a flight stays open), with
 * a railing post-and-rail per step along the sides listed in `rails` (z of the rail's face).
 */
function flightX(
  out: MinePart[],
  x0: number,
  dir: 1 | -1,
  y: number,
  steps: number,
  z0: number,
  z1: number,
  rails: number[] = [],
) {
  for (let i = 1; i <= steps; i++) {
    const a = x0 + dir * (i - 1) * GOING,
      b = x0 + dir * i * GOING;
    const top = y + i * RISE;
    out.push(part("stair", a, top - TREAD, z0, b, top, z1));
    for (const rz of rails) out.push(part("rail", a, top, rz, b, top + RAIL_H, rz + RAIL_T));
  }
}

/** The main hall's gallery level (mine-layout.ts: T8 and T10 leave the hall at it). */
export const MAIN_HALL_GALLERY = 114;

/**
 * The main hall: the steel gallery along the south wall (x 316–360) and round the west apse to
 * T10, a switchback stair up to it from the floor, and railings along every open edge.
 */
function mainHall(out: MinePart[]) {
  const g = MAIN_HALL_GALLERY,
    floor = 100;
  const steps = Math.round((g - floor) / 2 / RISE); // 35 risers a flight
  const landX = 318 + steps * GOING; // 328.5
  const mid = floor + steps * RISE; // 107
  // Decks: the south strip (T8 leaves its east end, x 346), the west part (T10 leaves at x 298:
  // both run on a little into the rock past the hall's curved ends), and
  // the platform over flight 1's foot where flight 2 arrives.
  out.push(part("grating", 316, g - 0.3, -3798.6, 360, g, -3795.4));
  out.push(part("grating", 294, g - 0.3, -3812, 316, g, -3795.4));
  out.push(part("grating", 316, g - 0.3, -3804.4, 318, g, -3798.6));
  // Flight 1 east along the wall to the landing, flight 2 back west beside it to the platform.
  flightX(out, 318, 1, floor, steps, -3801.6, -3799.6, [-3801.6 - RAIL_T, -3799.6]);
  out.push(part("grating", landX, mid - 0.3, -3804.4, landX + 2.4, mid, -3799.6));
  flightX(out, landX, -1, mid, steps, -3804.4, -3802.4, [-3804.4 - RAIL_T, -3802.4]);
  // Railings at the gallery's open edges (the hall side), the platform's drop and the landing's.
  out.push(part("rail", 318, g, -3798.6 - RAIL_T, 358, g + RAIL_H, -3798.6));
  out.push(part("rail", 294, g, -3812 - RAIL_T, 316, g + RAIL_H, -3812));
  out.push(part("rail", 316, g, -3812, 316 + RAIL_T, g + RAIL_H, -3804.4));
  out.push(part("rail", 318, g, -3802.4, 318 + RAIL_T, g + RAIL_H, -3798.6));
  out.push(part("rail", 316 - RAIL_T, g, -3804.4 - RAIL_T, 318, g + RAIL_H, -3804.4));
  out.push(part("rail", landX + 2.4, mid, -3804.4, landX + 2.4 + RAIL_T, mid + RAIL_H, -3799.6));
  out.push(part("rail", landX, mid, -3804.4 - RAIL_T, landX + 2.4, mid + RAIL_H, -3804.4));
  out.push(part("rail", landX, mid, -3799.6, landX + 2.4, mid + RAIL_H, -3799.6 + RAIL_T));
}

/** Exit C: the service shaft's switchback stairs from T11 (143 m) up to the collar. */
export const C_SHAFT = { x: -330, z: -3615, floor: 143 };

function serviceShaft(out: MinePart[], groundAt: (x: number, z: number) => number) {
  const { x, z, floor } = C_SHAFT;
  // The exit at the top: the collar's south side (downhill, toward the lake).
  const top = groundAt(x, z + 2.6);
  // Flights along x, alternating lanes south (+) and north (-) of the axis, landings at both ends
  // across both lanes. An odd number of flights, so the last comes up in the south lane beside
  // the way out (12 risers a flight, or the nearest count that gives that).
  const total = Math.ceil((top - floor) / RISE - 1e-6);
  const n = [12, 11, 13, 10, 14].find((k) => Math.ceil(total / k) % 2 === 1) ?? 12;
  const run = n * GOING;
  const lanes: Array<[number, number]> = [
    [z + 0.05, z + 1.05],
    [z - 1.05, z - 0.05],
  ];
  let y = floor,
    k = 0,
    head = x;
  // Start: from T11 (it arrives from the east, z ≈ -3615) at the east landing.
  while (y + 1e-6 < top) {
    const steps = Math.min(n, Math.ceil((top - y) / RISE - 1e-6));
    const east = k % 2 === 0;
    const x0 = east ? x + run / 2 : x - run / 2;
    const [z0, z1] = lanes[k % 2]!;
    flightX(out, x0, east ? -1 : 1, y, steps, z0, z1);
    y += steps * RISE;
    head = x0 + (east ? -1 : 1) * steps * GOING;
    // The landing at the flight's end, across both lanes (not after the last).
    if (y + 1e-6 < top)
      out.push(part("grating", head, y - 0.3, z - 1.05, head + (east ? -0.9 : 0.9), y, z + 1.05));
    k++;
  }
  // The top: a deck over the collar's south half, level with the ground at its south edge, and
  // one over its north half beyond the lanes; the stairwell between them railed but at the last
  // flight's head (south lane, going west), where the way out is.
  const R = 3.3;
  out.push(part("grating", x - R, y - 0.3, z + 1.05, x + R, y, z + 3.4));
  out.push(part("grating", x - R, y - 0.3, z - 3.4, x + R, y, z - 1.05));
  out.push(part("rail", x - R, y, z + 1.05, head, y + RAIL_H, z + 1.05 + RAIL_T));
  out.push(part("rail", head + 1.5, y, z + 1.05, x + R, y + RAIL_H, z + 1.05 + RAIL_T));
  out.push(part("rail", x - R, y, z - 1.05 - RAIL_T, x + R, y + RAIL_H, z - 1.05));
  // The headhouse round the collar: concrete walls on the slope, a door on the south side (to
  // the deck), a roof slab. Nobody walks into the shaft from the mountain but through it.
  const H = 4.6,
    T = 0.3;
  const wall = (x0: number, z0: number, x1: number, z1: number) => {
    const gs = [groundAt(x0, z0), groundAt(x1, z1), groundAt((x0 + x1) / 2, (z0 + z1) / 2)];
    out.push(part("concrete", x0, Math.min(...gs) - 0.8, z0, x1, y + 3.6, z1));
  };
  wall(x - H, z - H - T, x + H, z - H);
  wall(x - H - T, z - H - T, x - H, z + H + T);
  wall(x + H, z - H - T, x + H + T, z + H + T);
  wall(x - H, z + H, x - 1.1, z + H + T);
  wall(x + 1.1, z + H, x + H, z + H + T);
  // The lintel over the door, the door's steel frame, and the roof: a steel deck over the
  // walls with eaves (deeper over the door).
  out.push(part("concrete", x - 1.1, y + 2.3, z + H, x + 1.1, y + 3.6, z + H + T));
  for (const s of [-1, 1])
    out.push(
      part(
        "set",
        x + s * 1.1 - 0.08,
        y,
        z + H - 0.02,
        x + s * 1.1 + 0.08,
        y + 2.3,
        z + H + T + 0.06,
      ),
    );
  out.push(part("set", x - 1.18, y + 2.22, z + H - 0.02, x + 1.18, y + 2.38, z + H + T + 0.06));
  out.push(part("concrete", x - H - T, y + 3.6, z - H - T, x + H + T, y + 3.75, z + H + T));
  out.push(
    part(
      "steel",
      x - H - T - 0.3,
      y + 3.75,
      z - H - T - 0.3,
      x + H + T + 0.3,
      y + 3.95,
      z + H + T + 0.7,
    ),
  );
  // Inside, between the decks and the walls: a floor at the top's level where the ground is
  // lower (the downhill side), so the doorway steps onto it.
  out.push(part("concrete", x - H, y - 0.5, z + 3.4, x + H, y, z + H));
  // Steps down from the doorway to the slope (a step a 0.3 m drop).
  const door = groundAt(x, z + H + 1);
  const steps = Math.max(0, Math.ceil((y - door) / 0.3) - 1);
  for (let i = 1; i <= steps; i++)
    out.push(
      part(
        "concrete",
        x - 1.2,
        door - 0.5,
        z + H + T + (i - 1) * 0.35,
        x + 1.2,
        y - i * ((y - door) / (steps + 1)),
        z + H + T + i * 0.35,
      ),
    );
}

/** The old shaft between the flooded cave and the upper mine (mine-layout.ts "old-shaft"). */
const OLD_SHAFT = { x: 607, z: -3623, r: 1.8, bottom: 92, top: 130 };

function oldShaft(out: MinePart[]) {
  const { x, z, r, top } = OLD_SHAFT;
  // A railing round the hole in the upper mine's floor, open at the ladder (north side).
  const e = r + 0.2;
  out.push(part("rail", x - e, top, z + e, x + e, top + RAIL_H, z + e + RAIL_T));
  out.push(part("rail", x + e, top, z - e, x + e + RAIL_T, top + RAIL_H, z + e));
  out.push(part("rail", x - e - RAIL_T, top, z - e, x - e, top + RAIL_H, z + e));
  out.push(part("rail", x - e, top, z - e - RAIL_T, x - 0.6, top + RAIL_H, z - e));
  out.push(part("rail", x + 0.6, top, z - e - RAIL_T, x + e, top + RAIL_H, z - e));
}

/**
 * Bollards across each drive-in portal, a step in from the mouth (vehicles.ts also stops at the
 * cutting's edge).
 */
function bollards(out: MinePart[]) {
  for (const p of MINE_PORTALS) {
    if (p.id === "C") continue;
    const [dx, dz] = p.dir;
    const cx = p.x + dx * 4,
      cz = p.z + dz * 4;
    // Across the bore.
    const ax = -dz,
      az = dx;
    // Posts 1.5 m apart either side of a gap on the axis (the rails run through it): 1.15 m
    // between posts, a body (0.7 m) passes, a bike (1.4 m) does not; out to the bore's walls.
    const half = p.width / 2;
    for (let s = 0.75; s + 0.175 <= half - 0.3 + 1e-6; s += 1.5)
      for (const side of [-1, 1]) {
        const px = cx + ax * s * side,
          pz = cz + az * s * side;
        out.push(
          part(
            "post",
            px - 0.175,
            p.floor - 0.5,
            pz - 0.175,
            px + 0.175,
            p.floor + 1.1,
            pz + 0.175,
          ),
        );
      }
  }
}

/**
 * The portals' steel frames (Q and A): two columns and a lintel where the mountain first covers
 * the whole bore, and a concrete headwall from the lintel up to the ground over it.
 */
function portalFrames(out: MinePart[], groundAt: (x: number, z: number) => number) {
  for (const p of MINE_PORTALS) {
    if (p.id !== "Q" && p.id !== "A") continue;
    const [dx, dz] = p.dir;
    const ax = -dz,
      az = dx;
    const half = p.width / 2;
    // The first station along the bore where the ground stands over its roof (and its sides).
    let d = 2;
    for (; d < 40; d += 0.5) {
      const cx = p.x + dx * d,
        cz = p.z + dz * d;
      const low = Math.min(
        groundAt(cx, cz),
        groundAt(cx + ax * half, cz + az * half),
        groundAt(cx - ax * half, cz - az * half),
      );
      if (low > p.floor + p.height + 0.4) break;
    }
    const cx = p.x + dx * d,
      cz = p.z + dz * d;
    const top = p.floor + p.height - 0.6;
    // Axis-aligned portals only (Q runs along x, A along z).
    const alongX = Math.abs(dx) > Math.abs(dz);
    const box = (
      finish: MineFinish,
      s0: number,
      s1: number,
      y0: number,
      y1: number,
      t0: number,
      t1: number,
    ) => {
      // s across the bore, t along it (into the mountain).
      const xs = alongX ? [cx + dx * t0, cx + dx * t1] : [cx + ax * s0, cx + ax * s1];
      const zs = alongX ? [cz + az * s0, cz + az * s1] : [cz + dz * t0, cz + dz * t1];
      out.push(part(finish, xs[0]!, y0, zs[0]!, xs[1]!, y1, zs[1]!));
    };
    for (const side of [-1, 1])
      box("set", side * (half - 0.55), side * (half - 0.15), p.floor - 0.2, top, -0.25, 0.25);
    box("set", -(half - 0.1), half - 0.1, top, top + 0.45, -0.25, 0.25);
    // The headwall over the lintel, to the ground above (a little proud of it).
    const ground = Math.max(
      groundAt(cx, cz),
      groundAt(cx + ax * (half + 1), cz + az * (half + 1)),
      groundAt(cx - ax * (half + 1), cz - az * (half + 1)),
    );
    box("concrete", -(half + 1.2), half + 1.2, top + 0.45, ground + 0.8, -0.6, -0.25);
  }
}

/**
 * Supports along the tunnels: steel sets every 4 m through the portals' first 28 m, timber sets
 * (two posts and a cap) every 3 m along the drifts of the maintenance way and the collapsed
 * crosscut. Each post stands 0.2 m inside the wall.
 */
function supports(out: MinePart[], groundAt: (x: number, z: number) => number) {
  for (const t of MINE_TUNNELS) {
    const steel = t.id === "t1-q" || t.id === "a-portal";
    const timber = t.id === "maintenance" || t.id === "collapsed" || t.id === "t1-deadend";
    if (!steel && !timber) continue;
    const every = steel ? 4 : 3;
    const line = tunnelLine(t);
    // From the portal's end in (the a-portal line runs outward: walked backwards).
    const pts = t.id === "a-portal" ? [...line].reverse() : line;
    let run = 0,
      next = 2,
      sets = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!,
        b = pts[i + 1]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      while (next <= run + len) {
        const f = (next - run) / len;
        const x = a[0] + (b[0] - a[0]) * f,
          z = a[1] + (b[1] - a[1]) * f,
          floor = a[2] + (b[2] - a[2]) * f,
          w = a[3] + (b[3] - a[3]) * f,
          crown = a[4] + (b[4] - a[4]) * f,
          k = a[5] + (b[5] - a[5]) * f;
        next += every;
        // None where the roof has come down (the crawl).
        if (k < 1.6) continue;
        const ux = (b[0] - a[0]) / len,
          uz = (b[1] - a[1]) / len;
        // The steel sets: the first 28 m under cover, from the portal's face in (none out in
        // the open cutting or on the quarry floor past the mouth).
        if (steel) {
          const low = Math.min(
            groundAt(x, z),
            groundAt(x - uz * w, z + ux * w),
            groundAt(x + uz * w, z - ux * w),
          );
          if (low < floor + crown + 1 || sets >= 7) continue;
          sets++;
        }
        const finish: MineFinish = steel ? "set" : "timber";
        const s = steel ? 0.22 : 0.13;
        for (const side of [-1, 1]) {
          const px = x - uz * side * (w - 0.2 - s),
            pz = z + ux * side * (w - 0.2 - s);
          out.push(part(finish, px - s, floor - 0.1, pz - s, px + s, floor + k, pz + s));
        }
        // The cap across (axis-aligned: a short box per metre across the bore).
        const across = Math.max(1, Math.round(w * 2));
        for (let c = 0; c < across; c++) {
          const s0 = -(w - 0.2) + ((c + 0.5) * 2 * (w - 0.2)) / across;
          const px = x - uz * s0,
            pz = z + ux * s0;
          const r = (w - 0.2) / across + 0.02;
          out.push(part(finish, px - r, floor + k, pz - r, px + r, floor + k + 0.22, pz + r));
        }
      }
      run += len;
    }
  }
}

/** Every built part of the mine. `groundAt`: the terrain (the service shaft's exit height). */
export function mineParts(groundAt: (x: number, z: number) => number): MinePart[] {
  const out: MinePart[] = [];
  mainHall(out);
  serviceShaft(out, groundAt);
  oldShaft(out);
  bollards(out);
  portalFrames(out, groundAt);
  supports(out, groundAt);
  return out;
}

/**
 * The parts as collision boxes (StaticWorld's extra boxes): the railings stop bodies only (a
 * shot or a look passes between their bars, as through a fence; they are drawn as bars).
 */
export const mineBoxes = (groundAt: (x: number, z: number) => number): number[][] =>
  mineParts(groundAt).map((p) => (p.finish === "rail" ? [...p.box, 1] : [...p.box]));

/** The old shaft's ladder: up its north wall from the flooded cave to the upper mine. */
export function mineLadders(): Array<Omit<Ladder, "id">> {
  const { x, z, r, bottom, top } = OLD_SHAFT;
  return [
    {
      x,
      z: z - r + 0.2,
      // Facing north, toward the wall (forward = (−sin yaw, −cos yaw) = (0, −1)).
      yaw: 0,
      bottom,
      top,
      exit: { x, z: z - r - 1.4 },
      rail: 0,
    },
  ];
}
