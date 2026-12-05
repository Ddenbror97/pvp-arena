import { CROUCH_EYE_HEIGHT, EYE_HEIGHT, PLAYER_RADIUS, STEP_HEIGHT } from "../map";
import { GRAVITY, JUMP_SPEED, MOVE_SPEED, TICK_MS, WALK_SPEED_SCALE } from "../simulation";
import { PRONE, crawlShare, hullHeight as hullOf, lying } from "./prone";
import type { StaticWorld } from "./static-world";
import { WORLD_HALF } from "./world";

/**
 * On-foot movement on Project Island, shared by the server room and client prediction (same
 * constants as 1v1/5v5: speeds, jump, gravity, step height, hull radius). Ground is the
 * heightfield plus the tops of building/prop boxes; walls, props and trunks block.
 *
 * Deterministic for the same inputs and world: no rendering state is read (fairness boundary).
 */
export type BrBody = {
  x: number;
  y: number;
  z: number;
  velocityY: number;
  crouched: boolean;
  grounded: boolean;
  /**
   * Prone (prone.ts): lying down, or on the way there (`prone`), and how far down the body is
   * (`proneT`, 0 on the feet … 1 flat; moved by the step). Absent on a body on its feet.
   */
  prone?: boolean;
  proneT?: number;
  /** Air-duck hull contraction, replicated so reconciliation cannot apply it twice. */
  airCrouchOffset?: number;
  /** Speed (m/s, ≥ 0) of a landing made by the last step, else 0 (fall damage: match.ts). */
  impact?: number;
};

export type BrMoveInput = {
  forward: number;
  strafe: number;
  yaw: number;
  jump?: boolean;
  crouch?: boolean;
  /** Lie down / stay down (held true while the player wants to be prone; prone.ts). */
  prone?: boolean;
  sprint?: boolean;
  walk?: boolean;
  /**
   * Perks (perks.ts), set by the server from the carried tablet and by the player's own client
   * for its prediction (never read from the wire): the sprint's speed scale (Lightweight) and
   * the climbing speed scale on ladders and ropes (Quick Vault).
   */
  sprintScale?: number;
  climbScale?: number;
  /**
   * Bots (server only, never predicted): a blocked move is dropped whole, without the slide up
   * to the obstacle or the corner assist (their cost, on a hundred bots a tick, is the room's;
   * their own stuck detection steers them round).
   */
  plain?: boolean;
};

/**
 * Getting onto objects from a jump (owner, 2026-11-10): from the top of a plain jump on (rising
 * slower than AIR_STEP_RISE m/s, or falling) the feet step onto an edge up to AIR_STEP above
 * them, as they do walking up a kerb. The jump itself (impulse, gravity; apex 0.81 m at the
 * 30 Hz tick) is unchanged; pallets, crates, tables, drums and low walls (0.9–1.15 m) become
 * reachable, as cars already are by a crouch-jump (which tucks the legs instead and takes no
 * step). Only onto objects, never the terrain.
 */
export const AIR_STEP = STEP_HEIGHT;
const AIR_STEP_RISE = 0.5;
/**
 * Fall damage (owner, 2026-11-10: jumping off buildings did nothing): a landing faster than
 * `safe` m/s costs `perMs` health per m/s over it, armour aside. With gravity 14 m/s², drops
 * up to ~3.6 m are free, a 6 m roof costs ~21, 12 m ~58, and ~21 m kills. A jump lands at
 * 5 m/s. Parachute and water landings are not falls.
 */
export const FALL_DAMAGE = { safe: 10, perMs: 7 } as const;
export const fallDamage = (impact: number) =>
  impact > FALL_DAMAGE.safe
    ? Math.round((impact - FALL_DAMAGE.safe) * FALL_DAMAGE.perMs * 10) / 10
    : 0;

/** Bots stop short of a drop deeper than this (m): a fall from there starts to hurt. */
export const BOT_LEDGE = 4;
/**
 * Bots on foot do not walk off roofs, balconies or upper floors (with fall damage they hurt
 * themselves: ten falls and one death in a simulated match). A move whose next 0.9 m leads over
 * a drop deeper than BOT_LEDGE is cancelled; the bot's own stuck detection then takes another
 * way (the stairs). Players are not held: jumping off a building is theirs to choose.
 */
export function holdAtLedge<T extends BrMoveInput>(world: StaticWorld, p: BrBody, input: T): T {
  // Airborne too: walking down a pitched roof leaves the ground for a tick at a time.
  if (!input.forward && !input.strafe) return input;
  const len = Math.hypot(input.forward, input.strafe) || 1;
  const dx = (-Math.sin(input.yaw) * input.forward + Math.cos(input.yaw) * input.strafe) / len,
    dz = (-Math.cos(input.yaw) * input.forward - Math.sin(input.yaw) * input.strafe) / len;
  // Ahead, and ahead of each side of the body (a slanting move goes over an edge side-first).
  for (const d of [0.45, 0.9])
    for (const side of [-0.3, 0, 0.3]) {
      const x = p.x + dx * d - dz * side,
        z = p.z + dz * d + dx * side;
      if (p.y - world.supportAt(x, z, 0.05, p.y + STEP_HEIGHT) > BOT_LEDGE)
        return { ...input, forward: 0, strafe: 0 };
    }
  return input;
}

/** Steepest walkable terrain (rise over run); steeper ground cannot be climbed. */
export const MAX_SLOPE = 1.0;
/**
 * Terrain this much steeper than MAX_SLOPE (its rise over a metre each way round the feet) is
 * too steep to jump from: a margin, so a bump on walkable ground still jumps.
 */
const STEEP_JUMP = 1.15;
/** The feet count as on a surface they are within this of (box tops, landings). */
const FOOT_SKIN = 1e-4;
/**
 * A doorway or a narrow flight met off-centre: when the move along an axis is blocked by an
 * edge that a sideways shift of up to ASSIST (searched in ASSIST_STEP steps) would clear, the
 * body shifts sideways toward it (only by what is left of the tick's step: never faster than
 * walking or running) and, once clear, goes on along the blocked axis with the rest of the
 * step, as a round body glances off a corner. Smooths 0.8–1.0 m doorways (a 0.7 m hull), porch posts and the turns of stairs;
 * never lets the body through anything narrower than itself (the shift is under the hull's
 * width, so its start and end cover the way between).
 */
const ASSIST = 0.3;
/** In the air under an edge overhead: how far the body may be put down to clear it (m). */
const UNDER_EDGE = 0.4;
const UNDER_STEP = 0.05;
/** Falling into a trunk's top: how far off it sideways the body may be put (m). */
const OFF_REACH = 0.6;
const OFF_STEP = 0.05;
/** …and how far a tick: a slide off it, not a jump across (m, a run's step). */
const OFF_TICK = 0.15;
const ASSIST_STEP = 0.03;
/** Hull height above the feet (eye plus head room, as in 1v1). */
/** Scratch for StaticWorld.mineSlide (x, z). */
const SLID = new Float64Array(2);
/** Scratch for StaticWorld.slantFaces (three floats a face, up to four). */
const FACES = new Float64Array(12);
/**
 * Whether a body may lie down where it stands (prone.ts): on the ground, and where it stands on
 * the terrain itself that ground no steeper than PRONE.maxSlope (a floor, a roof or a stair is
 * as flat as its boxes).
 */
export function proneFits(world: StaticWorld, p: BrBody) {
  if (!p.grounded) return false;
  const here = world.hf.heightAt(p.x, p.z);
  if (Math.abs(p.y - here) > 0.05) return true;
  const d = 0.6;
  const gx = (world.hf.heightAt(p.x + d, p.z) - world.hf.heightAt(p.x - d, p.z)) / (2 * d),
    gz = (world.hf.heightAt(p.x, p.z + d) - world.hf.heightAt(p.x, p.z - d)) / (2 * d);
  return gx * gx + gz * gz <= PRONE.maxSlope * PRONE.maxSlope;
}
const EDGE = WORLD_HALF - 2;

/**
 * A body that ends up inside solid geometry (a parachute landing on a tree trunk or a box edge)
 * steps to the nearest free spot within 4 m, searched in rings (deterministic: the same world
 * and position give the same spot on the server and in client prediction). Without this every
 * move from inside an overlap is refused and the player is stuck for good.
 */
export function unstick(world: StaticWorld, p: BrBody) {
  const height = hullOf(p);
  const r = PLAYER_RADIUS;
  if (!world.blocked(p.x, p.y + FOOT_SKIN, p.z, height, r)) return false;
  for (let ring = 1; ring <= 16; ring++) {
    const d = ring * 0.25;
    const steps = 8 + ring * 2;
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * Math.PI * 2;
      const x = Math.max(-EDGE, Math.min(EDGE, p.x + Math.cos(a) * d)),
        z = Math.max(-EDGE, Math.min(EDGE, p.z + Math.sin(a) * d));
      const y = world.supportAt(x, z, r, p.y + STEP_HEIGHT);
      if (y < p.y - 3) continue; // not over a drop
      if (world.blocked(x, y + FOOT_SKIN, z, height, r)) continue;
      p.x = x;
      p.z = z;
      p.y = y;
      return true;
    }
  }
  return false;
}

export function stepBody(world: StaticWorld, p: BrBody, input: BrMoveInput | null, dt: number) {
  if (!Number.isFinite(dt) || dt <= 0) return;
  const seconds = Math.min(dt, TICK_MS) / 1000;
  const r = PLAYER_RADIUS;
  if (p.grounded) unstick(world, p);
  p.impact = 0;
  if (input) {
    const grounded = p.grounded;
    // Prone (prone.ts). Down: from the ground, where it may be lain on. Up: to a crouch if
    // that is asked or there is no room to stand, and not at all where a crouch does not fit
    // either (under a truck, a table, a low beam: the body stays down).
    if (input.prone && !p.prone) {
      if (proneFits(world, p)) p.prone = true;
    } else if (!input.prone && p.prone) {
      const y = p.y + FOOT_SKIN;
      const toCrouch = !!input.crouch || world.blocked(p.x, y, p.z, EYE_HEIGHT + 0.2, r);
      if (!toCrouch || !world.blocked(p.x, y, p.z, CROUCH_EYE_HEIGHT + 0.2, r)) {
        delete p.prone;
        p.crouched = toCrouch;
      }
    }
    if (lying(p)) {
      // The way down keeps the stance left (its hull, to the last moment; from a crouch it is
      // shorter), the way up has the stance taken from its first.
      const ms = p.prone
        ? p.crouched
          ? PRONE.crouchDownMs
          : PRONE.downMs
        : p.crouched
          ? PRONE.crouchUpMs
          : PRONE.upMs;
      const t = (p.proneT ?? 0) + ((p.prone ? 1 : -1) * seconds * 1000) / ms;
      if (t >= 1) {
        p.proneT = 1;
        p.crouched = false;
      } else if (t > 0) p.proneT = t;
      else delete p.proneT;
    }
    const down = lying(p);
    // No jump off terrain steeper than MAX_SLOPE (the feet slip): from one, each jump landed a
    // little higher up it, and holding jump climbed any mountain face (owner, 2026-12-01).
    const groundHere = world.hf.heightAt(p.x, p.z);
    const onSteep =
      grounded &&
      Math.abs(p.y - groundHere) < 0.05 &&
      Math.hypot(
        world.hf.heightAt(p.x + 0.5, p.z) - world.hf.heightAt(p.x - 0.5, p.z),
        world.hf.heightAt(p.x, p.z + 0.5) - world.hf.heightAt(p.x, p.z - 0.5),
      ) >
        MAX_SLOPE * STEEP_JUMP;
    if (input.jump && grounded && !down && !onSteep) {
      p.velocityY = JUMP_SPEED;
      p.grounded = false;
    }
    // Match arena crouch-jumps: tuck the feet toward the head without adding jump impulse.
    const wantsCrouch = !!input.crouch;
    const tuck = wantsCrouch && (!grounded || input.jump) ? EYE_HEIGHT - CROUCH_EYE_HEIGHT : 0;
    const stanceY = p.y + tuck - (p.airCrouchOffset ?? 0);
    // (Lying, or on the way down or up, the stance is the prone's own.)
    if (!down && (wantsCrouch !== p.crouched || tuck !== (p.airCrouchOffset ?? 0))) {
      if (
        !world.blocked(
          p.x,
          stanceY + FOOT_SKIN,
          p.z,
          (wantsCrouch ? CROUCH_EYE_HEIGHT : EYE_HEIGHT) + 0.2,
          r,
        )
      ) {
        p.y = stanceY;
        p.crouched = wantsCrouch;
        p.airCrouchOffset = tuck;
      } else p.crouched = true;
    }
    const length = Math.max(1, Math.hypot(input.forward, input.strafe));
    const scale = input.walk
      ? WALK_SPEED_SCALE
      : p.crouched
        ? 0.48
        : input.sprint
          ? // Lightweight: on the ground only (an air strafe keeps the plain sprint's speed).
            1.5 * (p.grounded ? (input.sprintScale ?? 1) : 1)
          : 1;
    // Crawling: its own pace along the body and across it, each below every pace on the feet;
    // on the way down or up, between the two (never above the one on the feet).
    const crawl = down ? crawlShare(p) : 0;
    let dx: number, dz: number;
    if (crawl) {
      const along =
        scale + ((input.forward >= 0 ? PRONE.forward : PRONE.back) / MOVE_SPEED - scale) * crawl;
      const across = scale + (PRONE.side / MOVE_SPEED - scale) * crawl;
      const pace = (MOVE_SPEED * seconds) / length;
      const fwd = input.forward * Math.min(scale, along) * pace,
        side = input.strafe * Math.min(scale, across) * pace;
      dx = -Math.sin(input.yaw) * fwd + Math.cos(input.yaw) * side;
      dz = -Math.cos(input.yaw) * fwd - Math.sin(input.yaw) * side;
    } else {
      const speed = (MOVE_SPEED * scale * seconds) / length;
      dx = (-Math.sin(input.yaw) * input.forward + Math.cos(input.yaw) * input.strafe) * speed;
      dz = (-Math.cos(input.yaw) * input.forward - Math.sin(input.yaw) * input.strafe) * speed;
    }
    const height = hullOf(p);
    // (Flat on the ground a steep bank is a wall sooner than on the feet.)
    const flat = (p.proneT ?? 0) >= 1;
    const steepest = flat ? PRONE.maxSlope : MAX_SLOPE;
    // Stairs, kerbs and slopes: rise onto anything up to one step under the new position.
    // In the air, from a plain jump's top on: onto an object's edge within AIR_STEP.
    const airStep =
      !p.grounded && !p.crouched && !(p.airCrouchOffset ?? 0) && p.velocityY <= AIR_STEP_RISE;
    const clampEdge = (v: number) => Math.max(-EDGE, Math.min(EDGE, v));
    /** Where the body stands at (nx, nz) after a move of `length` m, or null if it may not. */
    const attempt = (nx: number, nz: number, length: number) => {
      const support = world.supportAt(
        nx,
        nz,
        r,
        p.y + (p.grounded ? STEP_HEIGHT : airStep ? AIR_STEP : 0),
      );
      const rise = support - p.y;
      const onObject = rise > 0 && support > world.hf.heightAt(nx, nz) + 0.05;
      // Too steep: terrain climbing faster than MAX_SLOPE along the move is a wall (only while
      // standing on the terrain itself, not on a deck, roof or box above it).
      const here = world.hf.heightAt(p.x, p.z);
      const there = world.hf.heightAt(nx, nz);
      const terrainRise = there - here;
      // (In the air over the terrain, a move onto ground as high as the feet is a landing on
      // it: up a face steeper than MAX_SLOPE that is a wall too, or a jump into a mountain
      // face from its foot came down a little up it every time.)
      const landing = !p.grounded && p.y >= here - 0.05 && there > p.y - 0.05;
      if (
        (Math.abs(p.y - here) < 0.05 || landing) &&
        terrainRise > length * steepest + 1e-6 &&
        // (On the feet a rise under 2 cm is a bump, whatever its pitch. A crawl's whole step
        // is 3 cm: with that allowance every bank was crawled up in half steps.)
        (flat || terrainRise > 0.02)
      )
        return null;
      const climbs = rise > 0 && (p.grounded || (airStep && onObject));
      const footY = climbs ? support : p.y;
      if (world.blocked(nx, footY + FOOT_SKIN, nz, height, r)) {
        // In the air under an edge overhead (a door's head, a beam, a ceiling's lip): the body
        // goes under it, its head bumped down, as far as UNDER_EDGE and never below what it
        // would land on. It stopped dead instead, two ticks in the air at every doorway a jump
        // went through (final collision sweep 2026-12-04: one snag in 2,027 ticks of jumps in
        // Northfield's older buildings, the door heads of the apartments' stairwells).
        if (p.grounded || climbs || input.plain) return null;
        for (let drop = UNDER_STEP; drop <= UNDER_EDGE + 1e-9; drop += UNDER_STEP) {
          const y = footY - drop;
          if (y < support) return null;
          if (!world.blocked(nx, y + FOOT_SKIN, nz, height, r))
            return { climbs, support, under: y };
        }
        return null;
      }
      // In the air, a move over the top of something that blocks but is no floor (a trunk under
      // its crown) is refused if this tick's fall would take the body down into it: it goes
      // round it or falls beside it, rather than into its top and out again sideways.
      if (!p.grounded && !climbs && !input.plain) {
        const fallY = p.y + (p.velocityY - GRAVITY * seconds) * seconds;
        if (
          fallY < p.y &&
          fallY > support &&
          world.blocked(nx, fallY + FOOT_SKIN, nz, height, r) &&
          !world.blocked(p.x, fallY + FOOT_SKIN, p.z, height, r)
        )
          return null;
      }
      // A step down on the feet: the tick's vertical part puts the body down on `support` (the
      // walk-downhill snap below, up to STEP_HEIGHT + 0.25 m). Where the hull would then stand
      // in something that blocks but is no floor (glass standing proud of a roof, a trunk, a
      // door leaf), the move is refused here: taken, the next tick's rescue (unstick) carried
      // the body out of it, up to a ring of 0.25 m in one tick (final collision sweep
      // 2026-12-04: the roadside motel, "faster than the pace" and steps back off its annex roof).
      if (
        p.grounded &&
        rise < 0 &&
        -rise <= STEP_HEIGHT + 0.25 &&
        world.blocked(nx, support + FOOT_SKIN, nz, height, r)
      )
        return null;
      return { climbs, support };
    };
    const apply = (
      nx: number,
      nz: number,
      to: { climbs: boolean; support: number; under?: number },
    ) => {
      p.x = nx;
      p.z = nz;
      if (to.under !== undefined) {
        // Under the edge: down to where the head clears it, and no further up this jump.
        p.y = to.under;
        p.velocityY = Math.min(p.velocityY, 0);
      }
      if (to.climbs) {
        p.y = to.support;
        // Onto the edge from the air: the jump ends there (no extra height from the step).
        if (!p.grounded) p.velocityY = Math.min(p.velocityY, 0);
      }
    };
    const x0 = p.x,
      z0 = p.z;
    const stepLength = Math.hypot(dx, dz);
    // A slanted wall in the way (slants.ts: Blackwater's keep and quay, the round tanks and
    // towers): up to its face and the rest of the step along it, as along any wall. The per-axis
    // moves below are exact for walls along x or z and for nothing else: at a wall at 45° they
    // took a body along x one tick and along z the next, and on a wall's staircase of boxes
    // into every notch (collision audit 2026-11-27, owner: "the building inside prison").
    let slid = false;
    // (Whether the whole step is free: null until tried.)
    let whole: boolean | null = null;
    if (!input.plain && world.slantCount && stepLength > 0) {
      const ex = clampEdge(p.x + dx),
        ez = clampEdge(p.z + dz);
      whole = !!attempt(ex, ez, stepLength);
      if (!whole) {
        const faces = world.slantFaces(ex, p.y + FOOT_SKIN, ez, height, r, FACES);
        for (let k = 0; k < faces && !slid; k++) {
          const nx = FACES[k * 3]!,
            nz = FACES[k * 3 + 1]!,
            plane = FACES[k * 3 + 2]!;
          const into = dx * nx + dz * nz;
          if (!(into < 0)) continue;
          // Into the face by the gap there is now, no further; along it by all the step has.
          const gap = Math.max(0, p.x * nx + p.z * nz - r * (Math.abs(nx) + Math.abs(nz)) - plane);
          const cut = into + Math.min(gap, -into);
          // (A face the whole step stays short of is not what stopped it.)
          if (!(cut < 0)) continue;
          const mx = dx - nx * cut,
            mz = dz - nz * cut;
          const moveLength = Math.hypot(mx, mz);
          // Pressed square into it (a doorway's jamb beside, perhaps): the corner assist's case.
          if (moveLength < stepLength * 0.05) continue;
          const at = (f: number) => [clampEdge(p.x + mx * f), clampEdge(p.z + mz * f)] as const;
          let to = attempt(...at(1), moveLength),
            f = 1;
          // Something else further on (the next wall of a corner, a box): as far as it lets.
          if (!to) {
            let lo = 0,
              hi = 1;
            for (let b = 0; b < 5; b++) {
              const mid = (lo + hi) / 2;
              const t = attempt(...at(mid), moveLength * mid);
              if (t) {
                lo = mid;
                to = t;
              } else hi = mid;
            }
            f = lo;
          }
          if (to && f > 0) {
            const [ax, az] = at(f);
            apply(ax, az, to);
            slid = true;
          }
        }
      }
    }
    // The mine's rock (mine.ts mineSlide): out of the wall the step ran into along its own
    // facing, round the support sets' legs on it. The per-axis moves below are exact for walls
    // along x or z only: along a drift at a slant they took the body along x one tick and along
    // z the next (mine collision audit 2026-11-30). Not the rock that stopped it (a prop, a
    // crate): the per-axis moves and the corner assist as anywhere.
    if (!slid && !input.plain && world.mine && stepLength > 0) {
      const ex = clampEdge(p.x + dx),
        ez = clampEdge(p.z + dz);
      if (whole === null) whole = !!attempt(ex, ez, stepLength);
      // (A free step too where a set's leg is near: its fairing steers the body round the leg
      // before the leg's corner stops it.)
      if (
        (!whole || world.nearMinePosts(ex, ez)) &&
        world.mineSlide(ex, p.y + FOOT_SKIN, ez, height, r, SLID)
      ) {
        let mx = SLID[0]! - p.x,
          mz = SLID[1]! - p.z,
          length = Math.hypot(mx, mz);
        if (length > stepLength) {
          mx *= stepLength / length;
          mz *= stepLength / length;
          length = stepLength;
        }
        // Into the rock square (no way along it, or only back): the body holds (a free step
        // into a fairing: the step as it is).
        if (!(mx * dx + mz * dz > stepLength * stepLength * 1e-3)) slid = !whole;
        else {
          const qx = clampEdge(p.x + mx),
            qz = clampEdge(p.z + mz);
          const to = attempt(qx, qz, length);
          if (to) {
            apply(qx, qz, to);
            slid = true;
          }
        }
      }
    }
    /** Axes whose move an obstacle cut short (for the corner assist below). */
    const blockedAxes: Array<{ axis: "x" | "z"; delta: number }> = [];
    for (const axis of slid ? [] : (["x", "z"] as const)) {
      const delta = axis === "x" ? dx : dz;
      if (delta === 0) continue;
      const along = (f: number) =>
        axis === "x"
          ? ([clampEdge(p.x + delta * f), p.z] as const)
          : ([p.x, clampEdge(p.z + delta * f)] as const);
      const [fx, fz] = along(1);
      const full = attempt(fx, fz, Math.abs(delta));
      if (full) {
        apply(fx, fz, full);
        continue;
      }
      if (input.plain) continue;
      blockedAxes.push({ axis, delta });
      // Up to the obstacle (not stopped short of it by up to a whole step).
      let lo = 0,
        hi = 1,
        best: { x: number; z: number; to: { climbs: boolean; support: number } } | null = null;
      for (let k = 0; k < 5; k++) {
        const mid = (lo + hi) / 2;
        const [mx, mz] = along(mid);
        const to = attempt(mx, mz, Math.abs(delta) * mid);
        if (to) {
          lo = mid;
          best = { x: mx, z: mz, to };
        } else hi = mid;
      }
      if (best) apply(best.x, best.z, best.to);
    }
    // An edge in the way (a door jamb, a newel post, the turn of a stair): the least sideways
    // shift that would free the blocked move (the side the input leans to first) is taken, as
    // a round body glances off a corner, within what is left of this tick's step (never faster
    // than the input's speed).
    for (const { axis, delta } of blockedAxes) {
      const left = stepLength - Math.hypot(p.x - x0, p.z - z0);
      if (left < ASSIST_STEP / 2) break;
      const lean = axis === "x" ? dz : dx;
      const sides = lean < 0 ? [-1, 1] : [1, -1];
      // Sliding along a wall (the move slants into it): only the way the body already goes.
      // The other side is backward along the wall, and taking it whenever the forward side was
      // shut (a pilaster, a frame, a corner) made the body jerk back and forth against walls
      // (owner, 2026-11-25: lag running close to walls and edges inside buildings). Met
      // nearly head-on (a doorway off-centre) either side may still free the way.
      const tries = Math.abs(lean) > Math.abs(delta) * 0.25 ? 1 : 2;
      const shifted = (o: number) =>
        axis === "x" ? ([p.x, clampEdge(p.z + o)] as const) : ([clampEdge(p.x + o), p.z] as const);
      const ahead = (x: number, z: number) =>
        axis === "x" ? ([clampEdge(x + delta), z] as const) : ([x, clampEdge(z + delta)] as const);
      // A side whose sideways shift is blocked stays blocked further out (that is a wall).
      const open = [true, true];
      let done = false;
      for (
        let s = ASSIST_STEP;
        s <= ASSIST + 1e-9 && !done && (open[0] || (tries > 1 && open[1]));
        s += ASSIST_STEP
      )
        for (let k = 0; k < tries; k++) {
          if (!open[k]) continue;
          const side = sides[k]!;
          const [sx, sz] = shifted(s * side);
          // The sideways shift itself must be free (no slipping through a thin wall).
          if (world.blocked(sx, p.y + FOOT_SKIN, sz, height, r)) {
            open[k] = false;
            continue;
          }
          const [ax, az] = ahead(sx, sz);
          // Only onto the same floor or a step (never round a post and off a stair's side).
          if (!attempt(ax, az, Math.abs(delta))) continue;
          if (world.supportAt(ax, az, r, p.y + STEP_HEIGHT) < p.y - STEP_HEIGHT) {
            open[k] = false;
            continue;
          }
          // As far round it as the step still reaches, and once round it on along the blocked
          // axis with what then remains: the step's length is spent on its way, none of it on
          // standing. (It was eased at seven tenths of the pace and the tick ended there: two
          // ticks without going at a 20 cm edge. A wall drawn at an angle stands as a staircase
          // of boxes, an edge every 40–75 cm of it, and a sprint along Blackwater's keep and
          // quay went, caught, went: collision audit 2026-11-27, owner: "a lot laggy running
          // with the walls and corners … the building inside prison".)
          const a = Math.min(s, left);
          const [ex, ez] = shifted(a * side);
          const to = attempt(ex, ez, a);
          if (to) {
            apply(ex, ez, to);
            const gone = Math.abs(axis === "x" ? p.x - x0 : p.z - z0);
            const rest = Math.min(Math.abs(delta) - gone, left - a);
            if (a >= s - 1e-9 && rest > 1e-4) {
              const f = rest / Math.abs(delta);
              const on = (k: number) =>
                axis === "x"
                  ? ([clampEdge(p.x + delta * f * k), p.z] as const)
                  : ([p.x, clampEdge(p.z + delta * f * k)] as const);
              for (const k of [1, 0.5, 0.25]) {
                const [gx, gz] = on(k);
                const go = attempt(gx, gz, rest * k);
                if (!go) continue;
                apply(gx, gz, go);
                break;
              }
            }
          }
          done = true;
          break;
        }
    }
  }
  // Vertical: gravity, landing on the highest support not above the feet.
  const previousY = p.y;
  p.velocityY -= GRAVITY * seconds;
  let nextY = p.y + p.velocityY * seconds;
  const support = world.supportAt(
    p.x,
    p.z,
    r,
    Math.max(previousY, nextY) + (p.grounded ? STEP_HEIGHT : 0),
  );
  // Walking downhill keeps the feet on the ground (snap down up to one step per tick).
  if (p.grounded && p.velocityY <= 0 && support < p.y && p.y - support <= STEP_HEIGHT + 0.25)
    nextY = support;
  if (nextY <= support) {
    nextY = support;
    if (!p.grounded) p.impact = Math.max(0, -p.velocityY);
    p.velocityY = 0;
    p.grounded = true;
    p.airCrouchOffset = 0;
  } else p.grounded = false;
  // Head bumps: rising into a box stops the jump.
  if (nextY > previousY && world.blocked(p.x, nextY, p.z, hullOf(p), r)) {
    nextY = previousY;
    p.velocityY = 0;
  }
  // Falling into the top of something that blocks but is no floor (a tree's trunk under its
  // crown): off it sideways, to the nearest place the hull is clear at this height. The fall
  // went on inside the trunk and every move from there was refused, so the body hung against
  // it until it landed and the landing's rescue moved it out (final collision sweep
  // 2026-12-04: all 55 mid-air "inside a wall" ticks of 91 M, falls off roofs past trees).
  if (
    !p.grounded &&
    nextY < previousY &&
    world.blocked(p.x, nextY + FOOT_SKIN, p.z, hullOf(p), r) &&
    !world.blocked(p.x, previousY + FOOT_SKIN, p.z, hullOf(p), r)
  ) {
    out: for (let d = OFF_STEP; d <= OFF_REACH + 1e-9; d += OFF_STEP)
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const x = Math.max(-EDGE, Math.min(EDGE, p.x + Math.cos(a) * d)),
          z = Math.max(-EDGE, Math.min(EDGE, p.z + Math.sin(a) * d));
        if (world.blocked(x, nextY + FOOT_SKIN, z, hullOf(p), r)) continue;
        // (Not through anything: the way out at the height it fell from is clear too.)
        if (world.blocked(x, previousY + FOOT_SKIN, z, hullOf(p), r)) continue;
        if (d <= OFF_TICK + 1e-9) {
          p.x = x;
          p.z = z;
        } else {
          // Further than a tick's slide: off it at OFF_TICK a tick, held at the height it
          // came down to (sliding off the top as off a post), never put a long way over in
          // one tick.
          const sx = Math.max(-EDGE, Math.min(EDGE, p.x + Math.cos(a) * OFF_TICK)),
            sz = Math.max(-EDGE, Math.min(EDGE, p.z + Math.sin(a) * OFF_TICK));
          if (!world.blocked(sx, previousY + FOOT_SKIN, sz, hullOf(p), r)) {
            p.x = sx;
            p.z = sz;
          }
          // (The fall's speed is kept: a trunk is no way to land softer.)
          nextY = previousY;
        }
        break out;
      }
  }
  p.y = nextY;
}
