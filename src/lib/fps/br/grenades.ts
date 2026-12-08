import { inRock, inVoid, mineSweep, rockNormal } from "./mine";
import { eyeHeight } from "../map";
import { GRENADES, type ThrowKind } from "../grenades/rules";
import { S_NORMALS, S_PLANES, S_Y0, S_Y1 } from "./slants";
import { crossesPane, wholeGlassAlong } from "./panes";
import { fenceWallBoxes, fenceWallsOf, forEachStandingWall } from "./fences";
import type { StaticWorld } from "./static-world";

/**
 * The 1v1/5v5 grenades on Project Island (owner, 2026-11-03: "add our 3 granades to the loot
 * system"). Same rules as the arenas (grenades/rules.ts: CS's throw formula, the 1/128 s fixed
 * step, gravity, restitution, fuses, HE damage and falloff, smoke and fire timings), flown
 * against the island's own collision: the terrain (bouncing off its slope) and the world boxes,
 * and with every flight twice the size (BR_THROW_RANGE below). Deterministic: the server and every client fly the same throw from the same start, so only
 * the start is sent. Shared module (no three.js).
 */
const P = GRENADES.physics;
const STEP = P.step;
const R = P.radius;

export type BrNadeSim = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  n: number;
  rest: boolean;
  /** Through a window and not yet off anything since: the next wall it meets stops it (BR_GLASS_KEEP). */
  glassed?: boolean;
};
export type BrNadeImpact = { t: number; x: number; y: number; z: number; floor: boolean };

export const nadeSteps = (seconds: number) => Math.max(0, Math.floor(seconds / STEP + 1e-9));

/**
 * Battle royale throws carry twice as far as the arenas' (owner, 2026-11-29: "increase the
 * granades throw range with 100% for battle royale. the throw is to short to be useful"). The
 * whole flight is scaled: the throw leaves BR_THROW_RANGE times faster and falls under
 * BR_THROW_RANGE times the gravity, and comes to rest below BR_THROW_RANGE times the rest speed,
 * so every arc and every hop is the arenas' one twice as long and as high, flown in the same
 * time. The fuses and timers (the HE's 1.5 s, an incendiary's 2 s in the air, the smoke's
 * 0.9–4 s) therefore keep working at the new distances: an HE bursts twice as far out, an
 * incendiary lights twice as far. On the runway an overhand lob first lands at ≈ 71 m (was 36),
 * a medium throw 32 m (16), an underhand toss 9 m (5). 1v1/5v5 keep grenades/physics.ts.
 */
export const BR_THROW_RANGE = 2;
/**
 * The battle royale's HE fuse and incendiary air time (owner, 2026-11-30: "audit so the he
 * granade dont explode to early now when we increased the throw distance"). The flights are
 * twice as long but take as long as the arenas' (above), and the arenas' fixed 1.5 s fuse is
 * shorter than every lob: an overhand throw aimed 10° up first touches the ground after 1.4 s,
 * at 20° after 2.2 s (60 m out), at 30° 2.8 s, at 45° 3.5 s; a medium throw at 20° 1.5 s. So
 * any throw meant to reach past ≈ 40 m burst in the air, halfway there, and an incendiary lobbed
 * as far went out in the air (2 s) without lighting.
 *
 * Here an HE bursts at its 1.5 s or `afterLandMs` after it first touches a floor, whichever is
 * later, and in the air at `maxMs` at the latest (a throw off a cliff). A short throw keeps the
 * arenas' timing exactly (it lands before 1.15 s); a long one bursts where it lands, as the
 * trajectory preview shows it. An incendiary may be `fireAirMs` in the air.
 */
export const BR_NADE_TIMES = {
  fuseMs: GRENADES.he.fuseMs,
  afterLandMs: 350,
  maxMs: 4500,
  fireAirMs: 4500,
} as const;
/** When an HE thrown at 0 bursts (ms): `landedMs`, when it first touched a floor (null: not yet). */
export function brHeDue(landedMs: number | null) {
  const T = BR_NADE_TIMES;
  return Math.min(T.maxMs, Math.max(T.fuseMs, (landedMs ?? Infinity) + T.afterLandMs));
}
/** The battle royale grenade's gravity (m/s²) and the speed below which it stops on a floor. */
export const BR_NADE_GRAVITY = P.gravity * BR_THROW_RANGE;
const REST_SPEED = P.restSpeed * BR_THROW_RANGE;

/**
 * The throw's speed (m/s) and its upward angle (rad) for a look pitch: CS's formula times the
 * battle royale's range (above), and any perk's range on top (`range`: Explosive Expert, its
 * speed by the square root).
 */
export function brThrowSpeed(pitch: number, kind: ThrowKind, range = 1) {
  const deg = 180 / Math.PI;
  const down = -pitch * deg;
  const biased = down < 90 ? -10 + down * (100 / 90) : down;
  const speed =
    Math.min(P.maxSpeed, ((90 - biased) * 6 * P.maxSpeed) / 750) *
    (GRENADES.strength[kind] * 0.7 + 0.3) *
    BR_THROW_RANGE *
    Math.sqrt(range);
  return { speed, up: -biased / deg };
}

/** CS's throw (grenades/physics.ts throwStart), its origin traced against the island. */
export function brThrowStart(
  eye: { x: number; y: number; z: number },
  yaw: number,
  pitch: number,
  kind: ThrowKind,
  world: StaticWorld,
  /** Explosive Expert: the throw's range scale, on top of the battle royale's. */
  range = 1,
) {
  const { speed, up } = brThrowSpeed(pitch, kind, range);
  const aim = {
    x: -Math.sin(yaw) * Math.cos(pitch),
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * Math.cos(pitch),
  };
  const hit = world.raycast(eye.x, eye.y, eye.z, aim.x, aim.y, aim.z, P.spawnAhead);
  const ahead = hit ? Math.max(0, hit.distance - 0.05) : P.spawnAhead;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  return {
    origin: {
      x: r3(eye.x + aim.x * ahead),
      y: r3(eye.y + aim.y * ahead),
      z: r3(eye.z + aim.z * ahead),
    },
    velocity: {
      x: r3(-Math.sin(yaw) * Math.cos(up) * speed),
      y: r3(Math.sin(up) * speed),
      z: r3(-Math.cos(yaw) * Math.cos(up) * speed),
    },
  };
}

export const brNadeStart = (
  o: { x: number; y: number; z: number },
  v: { x: number; y: number; z: number },
): BrNadeSim => ({ x: o.x, y: o.y, z: o.z, vx: v.x, vy: v.y, vz: v.z, n: 0, rest: false });

/** Entry time of the segment into box b grown by R, or −1. Sets the face for the bounce. */
let face = 0;

/**
 * As sweepBox for a slanted wall (slants.ts: the prism grown by R): the step's fraction where the
 * ball meets it, or -1. `face` is 3 and `slantFace` the plane (0–3 a side, 4 under, 5 top).
 */
let slantFace = 0;
function sweepSlant(
  px: number,
  py: number,
  pz: number,
  dx: number,
  dy: number,
  dz: number,
  s: Float64Array,
  o: number,
) {
  let enter = -Infinity,
    exit = Infinity,
    by = -1;
  if (Math.abs(dy) < 1e-12) {
    if (py <= s[o + S_Y0]! - R || py >= s[o + S_Y1]! + R) return -1;
  } else {
    const a = (s[o + S_Y0]! - R - py) / dy,
      c = (s[o + S_Y1]! + R - py) / dy;
    enter = Math.min(a, c);
    by = dy > 0 ? 4 : 5;
    exit = Math.max(a, c);
  }
  for (let k = 0; k < 4; k++) {
    const nx = s[o + S_NORMALS + k * 2]!,
      nz = s[o + S_NORMALS + k * 2 + 1]!;
    const den = nx * dx + nz * dz,
      num = s[o + S_PLANES + k]! + R - (nx * px + nz * pz);
    if (Math.abs(den) < 1e-12) {
      if (num <= 0) return -1;
      continue;
    }
    const t = num / den;
    if (den < 0) {
      if (t > enter) {
        enter = t;
        by = k;
      }
    } else if (t < exit) exit = t;
  }
  if (enter > exit || exit <= 0 || enter > 1 || enter < 0 || by < 0) return -1;
  face = 3;
  slantFace = by;
  return enter;
}
function sweepBox(
  px: number,
  py: number,
  pz: number,
  dx: number,
  dy: number,
  dz: number,
  b: StaticWorld["boxes"],
  o: number,
) {
  let enter = -Infinity,
    exit = Infinity,
    axis = -1;
  const lo = [b.get(o) - R, b.get(o + 1) - R, b.get(o + 2) - R],
    hi = [b.get(o + 3) + R, b.get(o + 4) + R, b.get(o + 5) + R];
  const p = [px, py, pz],
    d = [dx, dy, dz];
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]!) < 1e-12) {
      if (p[k]! <= lo[k]! || p[k]! >= hi[k]!) return -1;
      continue;
    }
    const a = (lo[k]! - p[k]!) / d[k]!,
      c = (hi[k]! - p[k]!) / d[k]!;
    const near = Math.min(a, c),
      far = Math.max(a, c);
    if (near > enter) {
      enter = near;
      axis = k;
    }
    if (far < exit) exit = far;
  }
  if (enter > exit || exit <= 0 || enter > 1 || enter < 0 || axis < 0) return -1;
  face = axis;
  return enter;
}

/**
 * What a grenade keeps of its speed going through a whole window (owner, 2026-11-30: "when
 * aiming at windows the granade should not bounch back it should break the window and go
 * in"). It went through at full speed, crossed the room and came back off the far wall, a
 * stair or a cupboard, out of the window it broke; glass takes most of a throw's speed, and it
 * drops into the room. And the first wall it meets after the glass (a stair's side or a
 * cupboard right behind the window, a few centimetres in) takes the rest of its way across:
 * it falls there, inside, rather than back out of the window at a third of the speed.
 */
export const BR_GLASS_KEEP = 0.3;

/** A step's path: from, unit direction, length. True: it went through glass (BR_GLASS_KEEP). */
export type NadeMove = (
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  dz: number,
  l: number,
) => boolean | void;

/**
 * The whole panes a throw goes through, in order, flown against the world as it stands now
 * (its panes as withPanes has them): the room works them out as the grenade leaves the hand
 * and sends them with the throw, so every client slows it at the same glass whatever it has
 * heard of the glass by then (the throw breaks it on its way, and a client hears that after).
 */
export function brNadeGlass(
  world: StaticWorld,
  origin: { x: number; y: number; z: number },
  velocity: { x: number; y: number; z: number },
): number[] {
  const glass: number[] = [];
  brNadeAdvance(
    brNadeStart(origin, velocity),
    world,
    nadeSteps(BR_NADE_TIMES.maxMs / 1000),
    undefined,
    findGlass(world, glass),
  );
  return glass;
}

/** A NadeMove that finds the whole glass a flight crosses (adding it to `glass`). */
export function findGlass(world: StaticWorld, glass: number[]): NadeMove {
  return (x, y, z, dx, dy, dz, l) => {
    const ids = wholeGlassAlong(world, x, y, z, dx, dy, dz, l, glass);
    glass.push(...ids);
    return ids.length > 0;
  };
}

/**
 * A NadeMove through a throw's glass as the room sent it (brNadeGlass): the next of its panes,
 * when the step crosses it (`at.glassAt` counts those passed).
 */
export function followGlass(
  world: StaticWorld,
  glass: readonly number[],
  at: { glassAt?: number },
): NadeMove {
  return (x, y, z, dx, dy, dz, l) => {
    let through = false;
    for (let k = at.glassAt ?? 0; k < glass.length; k++) {
      if (!crossesPane(world, glass[k]!, x, y, z, dx, dy, dz, l)) break;
      at.glassAt = k + 1;
      through = true;
    }
    return through;
  };
}

/**
 * Advance whole fixed steps; `onImpact` hears bounces (sounds, the incendiary's floor), `onMove`
 * every step's path (from, unit direction, length: the glass it crosses breaks, match.ts), and
 * says when the step went through glass (it keeps BR_GLASS_KEEP of its speed).
 */
export function brNadeAdvance(
  s: BrNadeSim,
  world: StaticWorld,
  steps: number,
  onImpact?: (i: BrNadeImpact) => void,
  onMove?: NadeMove,
) {
  for (let i = 0; i < steps; i++) {
    s.n++;
    if (s.rest) continue;
    const x0 = s.x,
      y0 = s.y,
      z0 = s.z;
    const moved = () => {
      if (!onMove) return;
      const ex = s.x - x0,
        ey = s.y - y0,
        ez = s.z - z0;
      const l = Math.hypot(ex, ey, ez);
      if (l > 1e-6 && onMove(x0, y0, z0, ex / l, ey / l, ez / l, l)) {
        s.vx *= BR_GLASS_KEEP;
        s.vy *= BR_GLASS_KEEP;
        s.vz *= BR_GLASS_KEEP;
        s.glassed = true;
      }
    };
    s.vy -= BR_NADE_GRAVITY * STEP;
    const dx = s.vx * STEP,
      dy = s.vy * STEP,
      dz = s.vz * STEP;
    // Boxes: the earliest face this step crosses.
    let best = 2,
      axis = -1,
      side = 0;
    const b = world.boxes;
    const x0b = Math.min(s.x, s.x + dx) - R,
      z0b = Math.min(s.z, s.z + dz) - R,
      x1b = Math.max(s.x, s.x + dx) + R,
      z1b = Math.max(s.z, s.z + dz) + R;
    world.forEachBox(x0b, z0b, x1b, z1b, (bi) => {
      // (A slanted wall's staircase: the wall itself is swept below.)
      if (world.isSlantBox(bi)) return;
      const t = sweepBox(s.x, s.y, s.z, dx, dy, dz, b, bi * 6);
      if (t >= 0 && t < best) {
        best = t;
        axis = face;
      }
    });
    // A lot's wall of boards while it stands (fences.ts withFenceWalls): as the world's boxes.
    const walls = fenceWallsOf(world);
    if (walls) {
      const wb = fenceWallBoxes(walls.set) as StaticWorld["boxes"];
      forEachStandingWall(walls, x0b, z0b, x1b, z1b, (o) => {
        const t = sweepBox(s.x, s.y, s.z, dx, dy, dz, wb, o);
        if (t >= 0 && t < best) {
          best = t;
          axis = face;
        }
      });
    }
    let wall = 0;
    world.forEachSlant(x0b, z0b, x1b, z1b, (o) => {
      const t = sweepSlant(s.x, s.y, s.z, dx, dy, dz, world.slants, o);
      if (t >= 0 && t < best) {
        best = t;
        axis = slantFace >= 4 ? 1 : 3;
        side = slantFace;
        wall = o;
      }
    });
    if (axis >= 0) {
      const t = Math.max(0, best - 1e-4);
      s.x += dx * t;
      s.y += dy * t;
      s.z += dz * t;
      const into = axis === 0 ? s.vx : axis === 1 ? s.vy : s.vz;
      if (axis === 3) {
        // Off a slanted wall's face: mirrored in its normal.
        const nx = world.slants[wall + S_NORMALS + side * 2]!,
          nz = world.slants[wall + S_NORMALS + side * 2 + 1]!;
        const vn = s.vx * nx + s.vz * nz;
        s.vx -= 2 * vn * nx;
        s.vz -= 2 * vn * nz;
      } else if (axis === 0) s.vx = -s.vx;
      else if (axis === 1) s.vy = -s.vy;
      else s.vz = -s.vz;
      s.vx *= P.restitution;
      s.vy *= P.restitution;
      s.vz *= P.restitution;
      const floor = axis === 1 && into < 0;
      moved();
      // (Just through a window, in this step or since: a wall stops it, and it falls there.)
      if (s.glassed && axis !== 1) s.vx = s.vz = 0;
      s.glassed = false;
      onImpact?.({ t: s.n * STEP, x: s.x, y: s.y, z: s.z, floor });
      if (floor && Math.hypot(s.vx, s.vy, s.vz) < REST_SPEED) {
        s.vx = s.vy = s.vz = 0;
        s.rest = true;
      }
      continue;
    }
    // The mine (mine.ts): in a void, its rock is the ground, the walls and the roof.
    const m = world.mine;
    if (m && (inVoid(m, s.x, s.y, s.z) || inVoid(m, s.x + dx, s.y + dy, s.z + dz))) {
      const t = mineSweep(m, world.hf, s.x, s.y, s.z, dx, dy, dz, R);
      if (t < 0) {
        s.x += dx;
        s.y += dy;
        s.z += dz;
        moved();
        continue;
      }
      s.x += dx * t;
      s.y += dy * t;
      s.z += dz * t;
      moved();
      // The face it met: the floor under it, or the wall or arch ahead.
      const l = Math.hypot(dx, dy, dz) || 1;
      const below = inRock(m, world.hf, s.x, s.y - R - 0.02, s.z);
      const [ux, uy, uz] = below
        ? ([0, 1, 0] as const)
        : rockNormal(m, s.x + (dx / l) * R, s.y + (dy / l) * R, s.z + (dz / l) * R);
      const vn = s.vx * ux + s.vy * uy + s.vz * uz;
      if (vn < 0) {
        s.vx = (s.vx - 2 * vn * ux) * P.restitution;
        s.vy = (s.vy - 2 * vn * uy) * P.restitution;
        s.vz = (s.vz - 2 * vn * uz) * P.restitution;
      }
      const floor = uy > 0.7;
      onImpact?.({ t: s.n * STEP, x: s.x, y: s.y, z: s.z, floor });
      if (floor && Math.hypot(s.vx, s.vy, s.vz) < REST_SPEED) {
        s.vx = s.vy = s.vz = 0;
        s.rest = true;
      }
      continue;
    }
    s.x += dx;
    s.y += dy;
    s.z += dz;
    moved();
    // Terrain: bounce off the slope's normal (central differences of the heightfield).
    const h = world.hf.heightAt(s.x, s.z);
    if (s.y - R < h) {
      const e = 0.5;
      const nx = world.hf.heightAt(s.x - e, s.z) - world.hf.heightAt(s.x + e, s.z),
        nz = world.hf.heightAt(s.x, s.z - e) - world.hf.heightAt(s.x, s.z + e),
        ny = 2 * e;
      const len = Math.hypot(nx, ny, nz);
      const ux = nx / len,
        uy = ny / len,
        uz = nz / len;
      s.y = h + R;
      const vn = s.vx * ux + s.vy * uy + s.vz * uz;
      if (vn < 0) {
        s.vx = (s.vx - 2 * vn * ux) * P.restitution;
        s.vy = (s.vy - 2 * vn * uy) * P.restitution;
        s.vz = (s.vz - 2 * vn * uz) * P.restitution;
      }
      const floor = uy > 0.7;
      s.glassed = false;
      onImpact?.({ t: s.n * STEP, x: s.x, y: s.y, z: s.z, floor });
      if (floor && Math.hypot(s.vx, s.vy, s.vz) < REST_SPEED) {
        s.vx = s.vy = s.vz = 0;
        s.rest = true;
      }
    }
  }
  return s;
}

/**
 * HE damage to a player (feet at `target`) before armour: the arenas' falloff, scaled by how
 * much of the body the blast can see (three sample heights traced against the island).
 */
export function brHeDamage(
  center: { x: number; y: number; z: number },
  target: { x: number; y: number; z: number; crouched?: boolean },
  world: StaticWorld,
) {
  const HE = GRENADES.he;
  const eye = eyeHeight(target);
  const chest = { x: target.x, y: target.y + eye - 0.55, z: target.z };
  const d = Math.hypot(chest.x - center.x, chest.y - center.y, chest.z - center.z);
  if (d >= HE.radius) return 0;
  let exposed = 0;
  for (const [height, share] of [
    [0.2, 0.25],
    [eye - 0.55, 0.5],
    [eye, 0.25],
  ] as const) {
    const px = target.x - center.x,
      py = target.y + height - center.y,
      pz = target.z - center.z;
    const dist = Math.hypot(px, py, pz);
    const hit = world.raycast(center.x, center.y, center.z, px, py, pz, dist);
    if (!hit || hit.distance >= dist - 0.05) exposed += share;
  }
  return HE.damage * Math.pow(1 - d / HE.radius, HE.falloff) * exposed;
}
