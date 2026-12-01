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
  "grating" | "steel" | "rail" | "stair" | "post" | "concrete" | "timber" | "set" | "door";

export type MinePart = {
  /** x0, y0, z0, x1, y1, z1 (world). */
  box: [number, number, number, number, number, number];
  finish: MineFinish;
  /** Drawn only, or collides only (a flight's treads and the ramp under them); both if unset. */
  use?: "draw" | "collide";
  /**
   * Drawn turned this much (radians) about the vertical through the box's centre: the box is
   * the part's own extent before the turn (its x across, its z along a heading of (sin, cos)).
   * Only for parts drawn only (the collision's boxes are the world's own axes).
   */
  turn?: number;
  /** And pitched this much about its own x (after the turn): a slab up a slope (drawn only). */
  tilt?: number;
};

/** Stairs: rise and going of a step, thickness of a tread (m). */
const RISE = 0.2;
const GOING = 0.3;
const TREAD = 0.25;
/** Railings: height and thickness. */
const RAIL_H = 1.05;
const RAIL_T = 0.06;
/** A flight's collision: slices rising this much, each this thick (as the buildings' flights). */
const RAMP_RISE = 0.05;
const RAMP_THICK = 0.35;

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
 * The treads are drawn; the body walks a ramp of 5 cm slices under them, a quarter riser over
 * the line through the treads' backs, as the buildings' flights (stair_ramps.mjs, fort-v2): on
 * the treads as boxes the body rose a riser every other tick, 0, 0.2, 0, 0.2 m (mine collision
 * audit 2026-11-30: 12,000 tread jolts in the sweep, the main hall's stair and the shaft's).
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
  /** Where (along x) a railing is left open, and which (its z): a way off the flight's side. */
  open?: { rz: number; x0: number; x1: number },
) {
  for (let i = 1; i <= steps; i++) {
    const a = x0 + dir * (i - 1) * GOING,
      b = x0 + dir * i * GOING;
    const top = y + i * RISE;
    out.push({ ...part("stair", a, top - TREAD, z0, b, top, z1), use: "draw" });
    for (const rz of rails) {
      const gap =
        open &&
        rz === open.rz &&
        Math.max(a, b) > open.x0 + 1e-6 &&
        Math.min(a, b) < open.x1 - 1e-6;
      if (!gap) out.push(part("rail", a, top, rz, b, top + RAIL_H, rz + RAIL_T));
    }
  }
  ramp(out, "stair", "x", x0, dir, y, steps, z0, z1);
}

/**
 * A flight's collision (not drawn): from its foot at `a` on `axis` (dir ±1), rising from `y` by
 * `steps` risers of `rise` over treads of `going`, across c0..c1 on the other axis, in slices
 * rising RAMP_RISE (fort-v2's rampUnder).
 */
function ramp(
  out: MinePart[],
  finish: MineFinish,
  axis: "x" | "z",
  a: number,
  dir: 1 | -1,
  y: number,
  steps: number,
  c0: number,
  c1: number,
  rise = RISE,
  going = GOING,
) {
  const height = steps * rise,
    run = steps * going;
  const count = Math.ceil(height / RAMP_RISE - 1e-9);
  const at = (d: number) => Math.min(y + height, Math.max(y, y + rise / 4 + (rise * d) / going));
  for (let i = 0; i < count; i++) {
    const d0 = (run * i) / count,
      d1 = (run * (i + 1)) / count;
    const top = at((d0 + d1) / 2);
    const p0 = a + dir * d0,
      p1 = a + dir * d1,
      bottom = Math.max(y, top - RAMP_THICK);
    out.push({
      ...(axis === "x"
        ? part(finish, p0, bottom, c0, p1, top, c1)
        : part(finish, c0, bottom, p0, c1, top, p1)),
      use: "collide",
    });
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
  // (On to the deck's end at the apse's rock, x 360: open its last 2 m, a 14 m fall to the
  // hall's floor; mine collision audit 2026-11-30.)
  out.push(part("rail", 318, g, -3798.6 - RAIL_T, 360, g + RAIL_H, -3798.6));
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
    // Railed both sides: the shaft's well is open beside the lanes (2 m to its wall) and the
    // flight beside is a storey above or below (mine collision audit 2026-11-30: a body off a
    // flight's side fell as far as the shaft's foot, 17 m).
    // (The last flight's outer side is open over its last 1.5 m: the way out onto the deck.)
    const end = x0 + (east ? -1 : 1) * steps * GOING;
    const last = y + steps * RISE >= top - 1e-6;
    const open = last
      ? { rz: z1, x0: Math.min(end, end + 1.5), x1: Math.max(end, end + 1.5) }
      : undefined;
    flightX(out, x0, east ? -1 : 1, y, steps, z0, z1, [z0 - RAIL_T, z1], open);
    // (Past its head the well drops to the landing below: railed across the lane.)
    if (last)
      out.push(
        part(
          "rail",
          end,
          y + steps * RISE,
          z0 - RAIL_T,
          end + (east ? -RAIL_T : RAIL_T),
          y + steps * RISE + RAIL_H,
          z1 + RAIL_T,
        ),
      );
    y += steps * RISE;
    head = x0 + (east ? -1 : 1) * steps * GOING;
    // The landing at the flight's end, across both lanes (not after the last), railed round its
    // three open sides.
    if (y + 1e-6 < top) {
      const far = head + (east ? -0.9 : 0.9);
      out.push(part("grating", head, y - 0.3, z - 1.05, far, y, z + 1.05));
      out.push(part("rail", head, y, z + 1.05, far, y + RAIL_H, z + 1.05 + RAIL_T));
      out.push(part("rail", head, y, z - 1.05 - RAIL_T, far, y + RAIL_H, z - 1.05));
      out.push(
        part(
          "rail",
          far,
          y,
          z - 1.05 - RAIL_T,
          far + (east ? -RAIL_T : RAIL_T),
          y + RAIL_H,
          z + 1.05 + RAIL_T,
        ),
      );
    }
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
  // The door: a steel leaf standing open against the wall inside, beside the opening (drawn
  // only: it is out of the way).
  out.push({
    ...part("door", x + 1.12, y + 0.02, z + H - 0.07, x + 2.06, y + 2.2, z + H - 0.01),
    use: "draw",
  });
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
  // And the rest of the floor round the well (the uphill side and both ends), and the corners
  // filled: the room under the house is round (mine-layout.ts "c-house"), the house square.
  out.push(part("concrete", x - H, y - 0.5, z - H, x + H, y, z - 3.4));
  out.push(part("concrete", x - H, y - 0.5, z - 3.4, x - 3.3, y, z + 3.4));
  out.push(part("concrete", x + 3.3, y - 0.5, z - 3.4, x + H, y, z + 3.4));
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const) {
    const cx = x + sx * H,
      cz = z + sz * H;
    out.push({
      ...part("concrete", cx - 1.35, y - 0.5, cz - 1.35, cx + 1.35, y + 3.6, cz + 1.35),
      use: "draw",
      turn: Math.PI / 4,
    });
  }
  // Steps down from the doorway to the slope, on until the last meets the ground (a 0.6 m drop
  // off the last of four 0.28 m steps before, the ground falling away under them), drawn as
  // steps and walked as a ramp (mine collision audit 2026-11-30).
  const z0 = z + H + T,
    rise = 0.2,
    going = 0.25;
  let treads = 1;
  while (treads < 16 && y - treads * rise > groundAt(x, z0 + treads * going) + 0.02) treads++;
  for (let i = 1; i <= treads; i++) {
    const za = z0 + (i - 1) * going,
      zb = z0 + i * going;
    const low = Math.min(groundAt(x - 1.2, zb), groundAt(x + 1.2, zb), groundAt(x, zb));
    out.push({
      ...part("concrete", x - 1.2, low - 0.5, za, x + 1.2, y - i * rise, zb),
      use: "draw",
    });
  }
  // (Its foot the last step's far edge, a riser under it: the threshold is the riser above the
  // first.)
  ramp(
    out,
    "concrete",
    "z",
    z0 + treads * going,
    -1,
    y - (treads + 1) * rise,
    treads + 1,
    x - 1.2,
    x + 1.2,
    rise,
    going,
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

type Portal = (typeof MINE_PORTALS)[number];
type Ground = (x: number, z: number) => number;

/** Each portal's own tunnel (its first metres from the mouth). */
const PORTAL_TUNNEL: Record<string, string> = { Q: "t1-q", A: "a-portal", B: "b-portal" };

/**
 * A station along a portal's bore: the bore's centre (x, z), its direction into the mountain
 * (dx, dz) and across it to the left (ax, az), its floor and half width there.
 */
type Frame = {
  x: number;
  z: number;
  dx: number;
  dz: number;
  ax: number;
  az: number;
  floor: number;
  half: number;
};

const FRAMES = new Map<string, (t: number) => Frame>();
/**
 * The frame `t` m into portal `p`'s bore from its mouth, along its tunnel's own centre line
 * (and on along its first or last segment past the line's ends). The portal's axis (MINE_PORTALS
 * x, z, dir) is the mouth's place, not the bore's line: the quarry's line runs 0.35 m off it and
 * B's at another slant, and walls set out from the axis stood in the bore on one side and off
 * its rock on the other (owner, 2026-12-01: "sloppy built").
 */
function boreFrame(p: Portal): (t: number) => Frame {
  const known = FRAMES.get(p.id);
  if (known) return known;
  const tun = MINE_TUNNELS.find((k) => k.id === PORTAL_TUNNEL[p.id])!;
  let line = tunnelLine(tun);
  // From outside in.
  const first = line[0]!,
    last = line[line.length - 1]!;
  if ((last[0] - first[0]) * p.dir[0] + (last[1] - first[1]) * p.dir[1] < 0)
    line = line.slice().reverse();
  const run: number[] = [0];
  for (let i = 1; i < line.length; i++)
    run.push(
      run[i - 1]! + Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]),
    );
  // The mouth: the line's point nearest the portal's.
  let mouth = 0,
    best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!,
      b = line[i + 1]!;
    const ex = b[0] - a[0],
      ez = b[1] - a[1],
      len2 = ex * ex + ez * ez;
    const u =
      len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a[0]) * ex + (p.z - a[1]) * ez) / len2)) : 0;
    const dd = Math.hypot(p.x - (a[0] + ex * u), p.z - (a[1] + ez * u));
    if (dd < best) {
      best = dd;
      mouth = run[i]! + Math.sqrt(len2) * u;
    }
  }
  const at = (t: number): Frame => {
    const L = mouth + t;
    let i = 0;
    while (i + 2 < line.length && run[i + 1]! < L) i++;
    const a = line[i]!,
      b = line[i + 1]!;
    const len = run[i + 1]! - run[i]! || 1;
    const u = (L - run[i]!) / len;
    const dx = (b[0] - a[0]) / len,
      dz = (b[1] - a[1]) / len;
    const uc = Math.max(0, Math.min(1, u));
    return {
      x: a[0] + (b[0] - a[0]) * u,
      z: a[1] + (b[1] - a[1]) * u,
      dx,
      dz,
      ax: -dz,
      az: dx,
      floor: a[2] + (b[2] - a[2]) * uc,
      half: a[3] + (b[3] - a[3]) * uc,
    };
  };
  FRAMES.set(p.id, at);
  return at;
}

/** The point `s` m across (left) and `y` up at frame `f`. */
const across = (f: Frame, s: number) => [f.x + f.ax * s, f.z + f.az * s] as const;

/** The first station along a portal's bore (m from its mouth) where the ground stands over its roof (and its sides). */
function coveredAt(p: Portal, groundAt: Ground) {
  const F = boreFrame(p);
  let d = 2;
  for (; d < 40; d += 0.5) {
    const f = F(d);
    let low = Infinity;
    for (const s of [-f.half, 0, f.half]) low = Math.min(low, groundAt(...across(f, s)));
    if (low > f.floor + p.height + 0.4) break;
  }
  return d;
}

/** A portal's headwall's top at station `d`: 0.8 m over the highest ground across the cutting's walls and a metre past. */
function headwallTop(p: Portal, d: number, groundAt: Ground) {
  const F = boreFrame(p);
  let g = -Infinity;
  for (const t of [d - 0.6, d, d + 0.6]) {
    const f = F(t);
    for (let s = -(f.half + 2.6); s <= f.half + 2.6 + 1e-6; s += 0.5)
      g = Math.max(g, groundAt(...across(f, s)));
  }
  return g + 0.8;
}

/**
 * Parts of a portal set out on its bore's frames: `box` a part s0..s1 across and t0..t1 along
 * (its middle station's frame, turned with it; drawn only), `collide` the same as collision
 * boxes on the world's axes, in slices (each the box round its slice), kept `back` m behind
 * the face at |s| = `inner` where a slice's box would stand out past it at a slant.
 */
function portalKit(p: Portal, out: MinePart[]) {
  const F = boreFrame(p);
  const box = (
    finish: MineFinish,
    s0: number,
    s1: number,
    y0: number,
    y1: number,
    t0: number,
    t1: number,
    use: "draw" | "both" = "draw",
  ) => {
    const f = F((t0 + t1) / 2);
    const [cx, cz] = across(f, (s0 + s1) / 2);
    const hs = Math.abs(s1 - s0) / 2,
      ht = Math.abs(t1 - t0) / 2;
    out.push({
      ...part(finish, cx - hs, y0, cz - ht, cx + hs, y1, cz + ht),
      use: "draw",
      turn: Math.atan2(f.dx, f.dz),
    });
    if (use === "both") collide(s0, s1, t0, t1, y0, () => y1);
  };
  /**
   * Collision boxes (owner, 2026-12-01: "the walls around the exits should not be walk
   * through-able"): slices 0.25 m (at a slant 0.1 m: their boxes make a sawtooth, and a body
   * sliding along it snagged on each tooth at 0.25 m). At a slant a slice's box stands out
   * past its slice, and a body's own box is on the world's axes too: kept back from the face on
   * the cutting's side by 0.03 m and 1.75 m a unit of slant (B's walls: 0.9 m; the bore's own
   * wall is the collision there).
   */
  const collide = (
    s0: number,
    s1: number,
    t0: number,
    t1: number,
    y0: number,
    topAt: (t: number) => number,
    inner?: number,
  ) => {
    const slant = (t: number) => {
      const f = F(t);
      return Math.min(Math.abs(f.ax), Math.abs(f.az));
    };
    if (inner !== undefined) {
      const back = 0.03 + 1.75 * slant((t0 + t1) / 2);
      if (Math.abs(s0) < Math.abs(s1)) s0 += Math.sign(s0 || 1) * back;
      else s1 += Math.sign(s1 || 1) * back;
    }
    const alongT = Math.abs(t1 - t0) >= Math.abs(s1 - s0);
    const step = slant((t0 + t1) / 2) > 0.1 ? 0.1 : 0.25;
    const n = Math.max(1, Math.ceil((alongT ? Math.abs(t1 - t0) : Math.abs(s1 - s0)) / step));
    for (let i = 0; i < n; i++) {
      const a0 = alongT ? t0 + ((t1 - t0) * i) / n : s0 + ((s1 - s0) * i) / n,
        a1 = alongT ? t0 + ((t1 - t0) * (i + 1)) / n : s0 + ((s1 - s0) * (i + 1)) / n;
      const [ss0, ss1, tt0, tt1] = alongT ? [s0, s1, a0, a1] : [a0, a1, t0, t1];
      let x0 = Infinity,
        z0 = Infinity,
        x1 = -Infinity,
        z1 = -Infinity;
      for (const tv of [tt0, tt1]) {
        const f = F(tv);
        for (const sv of [ss0, ss1]) {
          const [x, z] = across(f, sv);
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          z0 = Math.min(z0, z);
          z1 = Math.max(z1, z);
        }
      }
      out.push({
        ...part("concrete", x0, y0, z0, x1, topAt((tt0 + tt1) / 2), z1),
        use: "collide",
      });
    }
  };
  return { F, box, collide };
}

/**
 * Bollards across each drive-in portal, a step in from the mouth (vehicles.ts also stops at the
 * cutting's edge).
 */
function bollards(out: MinePart[]) {
  for (const p of MINE_PORTALS) {
    if (p.id === "C") continue;
    const f = boreFrame(p)(4);
    // Posts 1.5 m apart either side of a gap on the axis (the rails run through it): 1.15 m
    // between posts, a body (0.7 m) passes, a bike (1.4 m) does not; out to the bore's walls.
    for (let s = 0.75; s + 0.175 <= f.half - 0.3 + 1e-6; s += 1.5)
      for (const side of [-1, 1]) {
        const [px, pz] = across(f, s * side);
        out.push(
          part(
            "post",
            px - 0.175,
            f.floor - 0.5,
            pz - 0.175,
            px + 0.175,
            f.floor + 1.1,
            pz + 0.175,
          ),
        );
      }
  }
}

/**
 * The portals' steel frames (Q and A): two columns and a lintel where the mountain first covers
 * the whole bore, and a concrete headwall from the lintel up to the ground over it, as wide as
 * the cutting's walls and over the highest ground across them and a metre past (their copings
 * meet it; narrower and lower, a gap of rock showed at each end: owner, 2026-12-01).
 */
function portalFrames(out: MinePart[], groundAt: Ground) {
  for (const p of MINE_PORTALS) {
    if (p.id !== "Q" && p.id !== "A") continue;
    const d = coveredAt(p, groundAt);
    const { F, box } = portalKit(p, out);
    const f = F(d);
    const half = f.half;
    const top = f.floor + p.height - 0.6;
    for (const side of [-1, 1])
      box(
        "set",
        Math.min(side * (half - 0.55), side * (half - 0.15)),
        Math.max(side * (half - 0.55), side * (half - 0.15)),
        f.floor - 0.2,
        top,
        d - 0.25,
        d + 0.25,
        "both",
      );
    box("set", -(half - 0.1), half - 0.1, top, top + 0.45, d - 0.25, d + 0.25, "both");
    box(
      "concrete",
      -(half + WALL_THICK + 0.05),
      half + WALL_THICK + 0.05,
      top + 0.45,
      headwallTop(p, d, groundAt),
      d - 0.6,
      d - 0.25,
      "both",
    );
  }
}

/** The cuttings' retaining walls: thickness (m); the apron's top over the floor (m). */
const WALL_THICK = 1.6;
const APRON = 0.03;

type WallStation = { t: number; floor: number; top: number; ground: number; half: number };
type CuttingPlan = {
  d: number;
  walls: Array<{ side: 1 | -1; stations: WallStation[] }>;
  apron: { t0: number; t1: number } | null;
};

/**
 * A portal's cutting as built: each side's retaining wall as stations every 0.5 m along the
 * bore's line from the headwall's back out to where the slope has come down to the floor (its
 * top 0.6 m over the highest ground across it and a metre past, over a step: nobody walks up
 * onto it; smoothed along so it runs as one even line; its face on the bore's wall), and at A
 * and B the apron across the floor.
 */
function cuttingPlan(p: Portal, groundAt: Ground): CuttingPlan {
  const F = boreFrame(p);
  const d = coveredAt(p, groundAt);
  const walls: CuttingPlan["walls"] = [];
  let wallEnd = -Infinity;
  for (const side of [-1, 1] as const) {
    const raw: WallStation[] = [];
    for (let t = d - 0.2; t > d - 40; t -= 0.5) {
      const f = F(t);
      let g = -Infinity;
      for (const s of [
        f.half,
        f.half + WALL_THICK / 2,
        f.half + WALL_THICK,
        f.half + WALL_THICK + 1,
      ])
        g = Math.max(g, groundAt(...across(f, side * s)));
      const top = Math.max(f.floor + 0.6, g + 0.6);
      raw.push({
        t,
        floor: f.floor,
        top,
        half: f.half,
        ground: groundAt(...across(f, side * (f.half + WALL_THICK))),
      });
      if (g + 0.6 < f.floor + 0.7) break;
    }
    // (Smoothed along: a running mean of five, never far under the ground's own need.)
    const stations = raw.map((st, i) => {
      let sum = 0,
        n = 0;
      for (let k = Math.max(0, i - 2); k <= Math.min(raw.length - 1, i + 2); k++) {
        sum += raw[k]!.top;
        n++;
      }
      return { ...st, top: Math.max(st.top - 0.1, sum / n) };
    });
    if (stations.length > 1) {
      walls.push({ side, stations });
      // (The apron no further out than the shorter wall: past it, its edge stood in the open.)
      wallEnd = Math.max(wallEnd, stations[stations.length - 1]!.t);
    }
  }
  let apron: CuttingPlan["apron"] = null;
  if (p.id !== "Q" && walls.length === 2) {
    // A and B: a concrete apron across the cutting's floor, from a metre inside the mouth out
    // as far as the ground along its middle is still up at the floor (no further than the
    // walls): the ground came up to the floor there in ragged patches (owner, 2026-12-01).
    let t0 = 1;
    while (t0 - 0.5 >= wallEnd) {
      const f = F(t0 - 0.5);
      if (groundAt(f.x, f.z) < f.floor - 0.05) break;
      t0 -= 0.5;
    }
    if (t0 < 1) apron = { t0, t1: 1 };
  }
  return { d, walls, apron };
}

/**
 * The cuttings' walls and aprons, and the quarry's ramp, as meshes (world positions, three a
 * vertex, triangles; each face turned outward): one closed piece a wall, no blocks, no joints,
 * no slabs at an angle (owner, 2026-12-01: "things sticking out from the walls", "unevenly
 * built").
 */
export function mineCuttingMeshes(groundAt: Ground): Float32Array[] {
  const out: Float32Array[] = [];
  for (const p of MINE_PORTALS) {
    if (p.id === "C") continue;
    const F = boreFrame(p);
    const plan = cuttingPlan(p, groundAt);
    const tris: number[] = [];
    const pt = (t: number, s: number, y: number) => {
      const [x, z] = across(F(t), s);
      return [x, y, z];
    };
    // A quad a b c d, turned so its normal points along `want`.
    const quad = (a: number[], b: number[], c: number[], d: number[], want: readonly number[]) => {
      const u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!],
        v = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
      const n = [
        u[1]! * v[2]! - u[2]! * v[1]!,
        u[2]! * v[0]! - u[0]! * v[2]!,
        u[0]! * v[1]! - u[1]! * v[0]!,
      ];
      const flip = n[0]! * want[0]! + n[1]! * want[1]! + n[2]! * want[2]! < 0;
      const vs = flip ? [a, d, c, b] : [a, b, c, d];
      for (const k of [0, 1, 2, 0, 2, 3]) tris.push(...vs[k]!);
    };
    for (const w of plan.walls) {
      const S = w.stations;
      const si = (st: WallStation) => w.side * st.half,
        so = (st: WallStation) => w.side * (st.half + WALL_THICK);
      const bottom = (st: WallStation) => Math.min(st.ground, st.floor) - 0.6;
      for (let i = 0; i + 1 < S.length; i++) {
        const a = S[i]!,
          b = S[i + 1]!;
        const f = F((a.t + b.t) / 2);
        const inward = [-f.ax * w.side, 0, -f.az * w.side],
          outward = [f.ax * w.side, 0, f.az * w.side];
        quad(
          pt(a.t, si(a), a.floor - 0.4),
          pt(b.t, si(b), b.floor - 0.4),
          pt(b.t, si(b), b.top),
          pt(a.t, si(a), a.top),
          inward,
        );
        quad(
          pt(a.t, si(a), a.top),
          pt(b.t, si(b), b.top),
          pt(b.t, so(b), b.top),
          pt(a.t, so(a), a.top),
          [0, 1, 0],
        );
        quad(
          pt(a.t, so(a), a.top),
          pt(b.t, so(b), b.top),
          pt(b.t, so(b), bottom(b)),
          pt(a.t, so(a), bottom(a)),
          outward,
        );
      }
      // The ends.
      for (const [st, sgn] of [
        [S[0]!, 1],
        [S[S.length - 1]!, -1],
      ] as const) {
        const f = F(st.t);
        quad(
          pt(st.t, si(st), st.floor - 0.4),
          pt(st.t, si(st), st.top),
          pt(st.t, so(st), st.top),
          pt(st.t, so(st), bottom(st)),
          [f.dx * sgn, 0, f.dz * sgn],
        );
      }
    }
    if (plan.apron) {
      const { t0, t1 } = plan.apron;
      for (let t = t0; t < t1 - 1e-6; t += 0.5) {
        const a = F(t),
          b = F(Math.min(t1, t + 0.5));
        const ya = a.floor + APRON,
          yb = b.floor + APRON;
        quad(
          pt(t, -a.half, ya),
          pt(t, a.half, ya),
          pt(t + 0.5, b.half, yb),
          pt(t + 0.5, -b.half, yb),
          [0, 1, 0],
        );
      }
      const f = F(t0);
      quad(
        pt(t0, -f.half, f.floor - 0.3),
        pt(t0, f.half, f.floor - 0.3),
        pt(t0, f.half, f.floor + APRON),
        pt(t0, -f.half, f.floor + APRON),
        [-f.dx, 0, -f.dz],
      );
    }
    if (p.id === "Q") {
      // The quarry's ramp (quarryRamp): its top and its two sides and foot.
      const r = quarryRamp(p, groundAt);
      for (let t = r.t0; t < r.t1 - 1e-6; t += 0.5) {
        const a = F(t),
          b = F(t + 0.5);
        quad(
          pt(t, -a.half, r.y(t)),
          pt(t, a.half, r.y(t)),
          pt(t + 0.5, b.half, r.y(t + 0.5)),
          pt(t + 0.5, -b.half, r.y(t + 0.5)),
          [0, 1, 0],
        );
        for (const side of [-1, 1])
          quad(
            pt(t, side * a.half, r.y(t)),
            pt(t + 0.5, side * b.half, r.y(t + 0.5)),
            pt(t + 0.5, side * b.half, r.y0 - 0.6),
            pt(t, side * a.half, r.y0 - 0.6),
            [a.ax * side, 0, a.az * side],
          );
      }
    }
    out.push(new Float32Array(tris));
  }
  return out;
}

/**
 * The quarry's mouth: its floor is 1.4 m over the quarry's, the bore's floor ran out over it and
 * a body climbed the bank of loose ground at the mouth or stuck at it (owner, 2026-12-01: "gap
 * and sticking out rail at the only entrance quarry"). A concrete ramp across the cutting from
 * the quarry's floor 8 m out up to the bore's 2 m in.
 */
function quarryRamp(p: Portal, groundAt: Ground) {
  const F = boreFrame(p);
  const t0 = -8,
    t1 = 2;
  const f0 = F(t0);
  const y0 = groundAt(f0.x, f0.z),
    y1 = F(t1).floor;
  return { t0, t1, y0, y: (t: number) => y0 + ((y1 - y0) * (t - t0)) / (t1 - t0) };
}

/**
 * The portals' cuttings finished (owner, 2026-12-01: "poolish the exits to look proper … no
 * gaps"; "sloppy built"): concrete retaining walls line both sides of each cutting (Q, A, B)
 * from the headwall out to where the cutting runs out on the slope, drawn as one piece each
 * (mineCuttingMeshes), their faces on the bore's walls, their tops over the ground behind them,
 * so the cut's edge is a wall's coping and not the rock's; solid. An apron across the floor at
 * A and B, the ramp at the quarry. Exit B (a cave mouth on a slope, at a slant) gets a timber
 * portal set into the rock round its mouth and a concrete headwall over it.
 */
function portalCuttings(out: MinePart[], groundAt: Ground) {
  for (const p of MINE_PORTALS) {
    if (p.id === "C") continue;
    const { F, box, collide } = portalKit(p, out);
    const plan = cuttingPlan(p, groundAt);
    for (const w of plan.walls)
      for (let i = 0; i + 1 < w.stations.length; i++) {
        const a = w.stations[i]!,
          b = w.stations[i + 1]!;
        const inner = w.side * a.half,
          outer = w.side * (a.half + WALL_THICK);
        collide(
          Math.min(inner, outer),
          Math.max(inner, outer),
          b.t,
          a.t,
          Math.min(a.floor, b.floor) - 0.4,
          (tt) => b.top + ((a.top - b.top) * (tt - b.t)) / (a.t - b.t) - 0.02,
          a.half,
        );
      }
    // (The apron lies flush with the floor, 3 cm over it: walked on as the floor, no step. Its
    // box tells the grass not to grow through it.)
    if (plan.apron) {
      const { t0, t1 } = plan.apron;
      const half = F(t0).half;
      collide(-half, half, t0, t1, F(t0).floor - 0.3, (t) => F(t).floor + APRON);
    }
    if (p.id === "Q") {
      const r = quarryRamp(p, groundAt);
      const half = F(r.t0).half;
      collide(-half, half, r.t0, r.t1, r.y0 - 0.6, (t) => r.y(t) - 0.01);
    }
    if (p.id !== "B") continue;
    // Exit B: a timber portal set into the rock round the mouth (its posts just outside the
    // bore's walls, its cap over the crown), and a concrete headwall from the cap to over the
    // ground above.
    const d = plan.d;
    const f = F(d);
    const half = f.half;
    const crown = f.floor + p.height;
    for (const side of [-1, 1])
      box(
        "timber",
        Math.min(side * (half - 0.02), side * (half + 0.34)),
        Math.max(side * (half - 0.02), side * (half + 0.34)),
        f.floor - 0.2,
        crown + 0.05,
        d - 0.2,
        d + 0.2,
      );
    box("timber", -(half + 0.5), half + 0.5, crown - 0.02, crown + 0.4, d - 0.22, d + 0.22);
    const head = headwallTop(p, d, groundAt);
    box(
      "concrete",
      -(half + WALL_THICK + 0.05),
      half + WALL_THICK + 0.05,
      crown + 0.4,
      head,
      d - 0.5,
      d - 0.2,
    );
    collide(-(half + WALL_THICK), half + WALL_THICK, d - 0.5, d - 0.2, crown + 0.4, () => head);
  }
}

/**
 * Supports along the tunnels: steel sets every 4 m through the portals' first 28 m, timber sets
 * (two posts and a cap) every 3 m along the drifts of the maintenance way and the collapsed
 * crosscut. Each post stands 0.2 m inside the wall.
 */
/** A set's legs: how far the nearest corner stands proud of the wall (under ASSIST, 0.3 m). */
const SET_PROUD = 0.24;
/** The lowest springing a set stands under (its cap across at it; a standing head is 1.8 m). */
const SET_MIN_K = 1.85;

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
        // None where the roof has come down (the crawl), nor where the cap across would come
        // lower than a standing body's head (a set at 1.6–1.8 m was a beam to duck under).
        if (k < SET_MIN_K) continue;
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
        const s = steel ? 0.16 : 0.13;
        // The legs against the rock: a box's corner nearest the bore SET_PROUD off the wall,
        // the rest into the rock. They stood 0.2 m off it, 0.46–0.64 m proud: a body sliding
        // along the wall was stopped dead by every one (more than the corner assist's 0.3 m),
        // a set every 3 m (mine collision audit 2026-11-30: a third of the sweep's snags).
        const off = w - SET_PROUD + s * (Math.abs(ux) + Math.abs(uz));
        for (const side of [-1, 1]) {
          const px = x - uz * side * off,
            pz = z + ux * side * off;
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
  portalCuttings(out, groundAt);
  supports(out, groundAt);
  return out;
}

/**
 * The parts as collision boxes (StaticWorld's extra boxes): the railings stop bodies only (a
 * shot or a look passes between their bars, as through a fence; they are drawn as bars).
 */
/** The support sets' legs (x, z, half width), for the movement's fairings round them (mine.ts). */
export const mineSetLegs = (groundAt: (x: number, z: number) => number) =>
  mineParts(groundAt)
    .filter((p) => {
      const [x0, y0, z0, x1, y1, z1] = p.box;
      return (
        p.use !== "draw" &&
        (p.finish === "timber" || p.finish === "set") &&
        x1 - x0 < 0.45 &&
        z1 - z0 < 0.45 &&
        y1 - y0 > 1
      );
    })
    .map(({ box: [x0, , z0, x1, , z1] }) => [(x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2] as const);

export const mineBoxes = (groundAt: (x: number, z: number) => number): number[][] =>
  mineParts(groundAt)
    .filter((p) => p.use !== "draw")
    .map((p) => (p.finish === "rail" ? [...p.box, 1] : [...p.box]));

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
