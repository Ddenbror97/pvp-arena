import { eyeHeight } from "../map";
import type { BrAct } from "./actions";
import { activeGun, ammoFor, capacity, countOf, type Loadout } from "./inventory";
import { BR_NADE_GRAVITY, BR_NADE_TIMES, brHeDue, brThrowSpeed } from "./grenades";
import { regenActive } from "./regen";
import { fitsGun, ITEMS, magSize, type OpticDef, type WeaponDef } from "./items";
import type { WorldItem } from "./loot";
import type { LootWorld } from "./loot-world";
import { waterSurface, type DropBody } from "./drop";
import type { WorldMeta } from "./world";
import type { StaticWorld } from "./static-world";
import { vehicleGap, VEHICLES, WADE, type Vehicle } from "./vehicles";
import type { Circle } from "./zone";
import { inReach, NAV, NavSearch, navStats, walkLine } from "./bot-path";

/**
 * Bots on the ground (PLAN §6.6; owner 2026-11-04: "trained to play battle royale", mixed
 * skill). They play by the same rules as humans, through the same input and actions
 * (movement, E pickups, equip, reload, heal, weapon switch, grenades, fire), so nothing a bot
 * does is out of a player's reach.
 *
 * Each bot has a skill (0 easy … 1 strong; about half easy, a third medium, a few strong, and
 * everyone sharper in the last circles). Skill sets the reaction time, aim error and how fast
 * it settles, engagement range, burst discipline, whether it backs off to heal, throws
 * grenades at players behind cover, investigates gunfire and rotates early.
 *
 * A bot loots what it lands on (a gun first, then ammunition, armour and its upgrades, plates,
 * attachments, a second gun, healing, a bigger backpack) and fits plates and attachments from
 * its bag; it turns on whoever shoots it, remembers where an enemy went behind cover, keeps
 * ahead of the gas, and fights what it can see.
 *
 * Since 2026-12-10 (owner: bots should play "like humans", not stand still in buildings) it
 * finds its way on foot (bot-path.ts: through doors, up stairs, out of rooms), loots on the way
 * in while the circle still waits and rotates in time, moves on to the next building for what
 * it lacks, changes position while it holds, backs off into cover to heal or reload, and
 * answers fire on its way in. Decisions run at 5 Hz, staggered by seat; the
 * tuning numbers below come from bot-only matches on the real match engine
 * (scripts/br/bot-sim).
 */
export const BOT = {
  /** Global difficulty multiplier, applied to every tier and its endgame bonus. */
  skillScale: 0.5,
  decideMs: 200,
  lootRadius: 45,
  /** Without a usable gun (none, or no rounds for it): look this far for one, else sweep. */
  searchRadius: 260,
  /** Pick up from this far (horizontal m; a player's reach is 2.6 m from the eye). */
  pickupM: 2.1,
  /** From this many alive, an unarmed bot looks this far for a gun. */
  lateAlive: 25,
  lateSearchM: 1500,
  sweepM: 120,
  /** Far from the next circle (m beyond its edge): head in first, loot on the way only. */
  farM: 250,
  /** A free vehicle this close is taken for a rotation longer than `farM`. */
  rideM: 55,
  /** Where in the next circle a bot settles (share of its radius, from the centre). */
  spotIn: [0.15, 0.55] as const,
  /** Share of easy, medium and strong bots. */
  mix: [0.5, 0.35, 0.15] as const,
  /** Skill bands the mix draws from. */
  bands: [
    [0.1, 0.4],
    [0.45, 0.7],
    [0.75, 0.95],
  ] as const,
  /** Last circles: everyone left gets sharper (alive at most → skill bonus). */
  endgame: [
    [10, 0.15],
    [25, 0.08],
  ] as const,
  // Ranges below are [easy (skill 0), strong (skill 1)], interpolated by skill.
  /** Engage within this range (rifles); AWP bots engage further. */
  engageM: [45, 95] as const,
  /** …and with a sniper carrying a magnified scope (a bare one: engageM). */
  awpEngageM: [150, 260] as const,
  /** First reaction to a new target, ms (uniform between the two values at that skill). */
  reactMin: [650, 230] as const,
  reactMax: [1100, 420] as const,
  /** Aim error (radians, standard deviation) at first sight and after settling. */
  aimFirst: [0.075, 0.035] as const,
  aimSettled: [0.024, 0.007] as const,
  settleMs: [3200, 1300] as const,
  /** Ticks the trigger is held per burst, then a pause. */
  burst: [6, 11] as const,
  burstPauseMs: [520, 240] as const,
  /** Heal below this health (easy → strong: better bots top up sooner). */
  healAt: [55, 85] as const,
  /** From this skill a bot stops moving while its burst flies. */
  counterStrafeSkill: 0.4,
  /** Last players standing hunt the nearest enemy within this range. */
  huntAlive: 12,
  huntM: 350,
  /** Back off to heal below this health (skill under `retreatSkill` never backs off). */
  retreatBelow: 45,
  retreatSkill: 0.3,
  retreatMs: 2600,
  /**
   * HE grenades: from this skill, at targets this far (m), this often at most. (The battle
   * royale's throws fly twice as far as the arenas', grenades.ts BR_THROW_RANGE. Since
   * 2026-11-30 an HE bursts just after it lands, at the fuse at the earliest and 4.5 s at the
   * latest (grenades.ts brHeDue), so lobs land where they are aimed; 42 m stays the bots' reach.)
   */
  nadeSkill: 0.3,
  nadeM: [8, 42] as const,
  /**
   * Incendiaries light where they first land, so they go further than HE (an overhand lob: up
   * to ≈ 56 m, landing within its 4.5 s in the air, BR_NADE_TIMES.fireAirMs).
   */
  fireM: [8, 55] as const,
  /**
   * An enemy gone behind cover within `m` metres, beyond grenade reach: a bot of this skill and
   * health carrying HE or fire walks in on the spot until a grenade reaches, then throws.
   */
  nadePush: { skill: 0.5, hp: 60, m: 50 },
  nadeEveryMs: 7000,
  /** Chance per decision (× skill) of a grenade at a target in the open within nadeM. */
  nadeChance: 0.12,
  /** Where an enemy was last seen is worth acting on for this long. */
  seenMemoryMs: 3500,
  hurtMemoryMs: 4000,
  hearMemoryMs: 6000,
  /** Gunfire is investigated from this skill, with this much health and a vest on. */
  investigateSkill: 0.6,
  investigateHp: 70,
  /** Switch to the AWP beyond this range, back to a rifle inside the other. */
  awpBeyondM: 90,
  rifleWithinM: 45,
  /** Rotate when outside this share of the next circle (easy → strong). */
  rotateAt: [0.95, 0.7] as const,
  /**
   * Rotating in time (2026-12-10): a bot outside the next circle loots on while the gas is
   * further off than its run in (at `runMps`, plus `rotateSpareMs`) by `lootSlackMs`; a circle
   * still waiting is guessed to take `shrinkGuessMs` to close on it.
   */
  runMps: 5.5,
  rotateSpareMs: 20_000,
  lootSlackMs: 60_000,
  shrinkGuessMs: 100_000,
  /** On the way in, it fights an enemy this close (and always whoever shoots it). */
  rotateFightM: 30,
  /** Armed, nothing worth it within lootRadius: on to loot this far off (what it still lacks). */
  roamM: 160,
  /** Holding its spot: a new place every so often (ms, between the two). */
  holdMoveMs: [18_000, 40_000] as const,
  /** Reloading an empty gun mid-fight from this skill: into cover first, an enemy this far. */
  reloadCoverSkill: 0.35,
  reloadCoverM: 12,
} as const;

export type BotMind = {
  nextDecide: number;
  goalItem: number | null;
  target: number;
  targetSince: number;
  reactAt: number;
  burstLeft: number;
  pauseUntil: number;
  /** The trigger was pulled on the last tick (a semi-automatic gun needs it released). */
  pulled?: boolean;
  /** Stuck detection: where it was and when, and a detour until. */
  lastX: number;
  lastZ: number;
  lastAt: number;
  detourUntil: number;
  detourYaw: number;
  skipRideUntil?: number;
  /** Times in a row it found itself standing on its way (reset by 3 m of going). */
  stuckN?: number;
  /** The side its detours take until they have failed three times: -1 or 1. */
  detourSide?: number;
  slowSince?: number;
  driveCheckAt?: number;
  driveHeading?: number | null;
  scanAt?: number;
  input: BotInput;
  seed: number;
  /** 0 easy … 1 strong (fixed for the match). */
  skill: number;
  strafeDir: number;
  strafeUntil: number;
  crouchUntil: number;
  retreatUntil: number;
  nadeAt: number;
  /** Who last hurt it, and when (the match fills these in, match.ts senseBots). */
  hurtBy: number;
  hurtAt: number;
  /** Gunfire it heard last (position, when). */
  heardX: number;
  heardZ: number;
  heardAt: number;
  /** The enemy it last saw, where and when (to push or grenade cover). */
  seenSeat: number;
  seenX: number;
  seenY: number;
  seenZ: number;
  seenAt: number;
  /** Its own spot in the next circle (so bots spread out, not pile on the centre). */
  spotX: number;
  spotZ: number;
  spotFor: number;
  /** Unarmed with nothing in reach: a sweep point, until then. */
  sweepX: number;
  sweepZ: number;
  sweepUntil: number;
  /** Items it could not reach (stuck on the way, or pickups refused): left alone. */
  skip: number[];
  pickId: number;
  pickTries: number;
  /** What it decided last (debugging and the bot-only matches, scripts/br/bot-sim). */
  mode?: string;
  /**
   * Its way on foot (bot-path.ts): waypoints (x, y, z), the next one, the goal it was planned
   * for, and whether it reaches it. A straight walkable line needs none (`lineAt`: checked then).
   */
  path?: number[] | null;
  pathI?: number;
  pathGX?: number;
  pathGZ?: number;
  pathReached?: boolean;
  lineAt?: number | undefined;
  lineGX?: number;
  lineGZ?: number;
  /** The decision that last steered by the way (it is followed every tick until the next). */
  pathOn?: number;
  /** Until then, plan a way even where a straight line looks clear (it stopped on one). */
  planUntil?: number;
  /** Its search going on (bot-path.ts NavSearch, lent from the pool). */
  searchI?: number;
  /** Shut in: until then its ways may jump down further (and the match lets it off ledges). */
  escapeUntil?: number;
  /** No way found nearer its goal: no searches until then. */
  navRestUntil?: number;
  /** Holding: where it moves to next, and when it picks another place. */
  holdX?: number;
  holdZ?: number;
  holdUntil?: number;
  /** Backing off: the cover it makes for (NaN: none found), for the retreat that ends then. */
  coverX?: number;
  coverZ?: number;
  coverFor?: number;
};
export type BotInput = {
  forward: number;
  strafe: number;
  yaw: number;
  pitch: number;
  sprint: boolean;
  walk: boolean;
  crouch: boolean;
  fire: boolean;
  aim: boolean;
  reload: boolean;
  /** Wire slot: 0 / 1 the main guns, 3 the pistol (2, the knife, is never chosen). */
  slot?: 0 | 1 | 3;
  /** Shut in and finding a way down: the match lets it walk off a ledge (match.ts). */
  ledge?: boolean;
};

/** Each bot's skill, drawn from the match seed and its seat (deterministic). */
export function botSkill(seat: number, matchSeed = 0) {
  let x = (Math.imul(seat + 1, 2654435761) ^ Math.imul(matchSeed | 0, 40503)) >>> 0;
  const r = () => {
    x = (Math.imul(x ^ (x >>> 15), 2246822507) + 0x9e3779b9) >>> 0;
    return x / 4294967296;
  };
  r();
  const u = r();
  const band = u < BOT.mix[0] ? 0 : u < BOT.mix[0] + BOT.mix[1] ? 1 : 2;
  const [lo, hi] = BOT.bands[band]!;
  return Math.round((lo + (hi - lo) * r()) * 100) / 100;
}

export const newBotMind = (seat: number, matchSeed = 0): BotMind => ({
  nextDecide: (seat * 37) % BOT.decideMs,
  goalItem: null,
  target: -1,
  targetSince: 0,
  reactAt: 0,
  burstLeft: 0,
  pauseUntil: 0,
  lastX: 0,
  lastZ: 0,
  lastAt: 0,
  detourUntil: 0,
  detourYaw: 0,
  input: idle(0),
  seed: (seat * 2654435761) ^ matchSeed,
  skill: botSkill(seat, matchSeed),
  strafeDir: 0,
  strafeUntil: 0,
  crouchUntil: 0,
  retreatUntil: 0,
  nadeAt: -1e9,
  hurtBy: -1,
  hurtAt: -1e9,
  heardX: 0,
  heardZ: 0,
  heardAt: -1e9,
  seenSeat: -1,
  seenX: 0,
  seenY: 0,
  seenZ: 0,
  seenAt: -1e9,
  spotX: 0,
  spotZ: 0,
  spotFor: NaN,
  sweepX: 0,
  sweepZ: 0,
  sweepUntil: 0,
  skip: [],
  pickId: -1,
  pickTries: 0,
});
const idle = (yaw: number): BotInput => ({
  forward: 0,
  strafe: 0,
  yaw,
  pitch: 0,
  sprint: false,
  walk: false,
  crouch: false,
  fire: false,
  aim: false,
  reload: false,
});

function rand(mind: BotMind) {
  mind.seed = (Math.imul(mind.seed ^ (mind.seed >>> 15), 2246822507) + 0x9e3779b9) >>> 0;
  return mind.seed / 4294967296;
}
function gauss(mind: BotMind) {
  return (rand(mind) + rand(mind) + rand(mind) - 1.5) * 1.15;
}
const lerp = (r: readonly [number, number], k: number) => r[0] + (r[1] - r[0]) * k;

/** A bot's skill right now: its own, raised in the last circles. Older checkpoints: medium. */
export function effectiveSkill(mind: BotMind, alive: number) {
  let k = mind.skill ?? 0.55;
  for (const [n, bonus] of BOT.endgame)
    if (alive <= n) {
      k += bonus;
      break;
    }
  return Math.min(1, k) * BOT.skillScale;
}

/**
 * Pitch for an overhand throw that reaches a target `dist` metres away and `dy` higher: the
 * grenades' own throw formula (brThrowStart), best of a scan. HE bursts just after it lands
 * (brHeDue: the fuse at the earliest); an incendiary (`lands`) lights where it first touches
 * the floor (the match does not wait for it to roll to rest).
 */
export function nadePitch(dist: number, dy: number, lands = false) {
  let best = 0.3,
    bestErr = Infinity;
  // (Fine steps: at the battle royale's throw speed a 0.05 rad step moved the landing by metres.)
  for (let pitch = -0.3; pitch <= 1.2; pitch += 0.01) {
    const { speed, up } = brThrowSpeed(pitch, "over");
    const vx = Math.cos(up) * speed,
      vy = Math.sin(up) * speed;
    // Where it is when it lands at the target's height, or when the fuse runs out.
    const disc = vy * vy - 2 * BR_NADE_GRAVITY * dy;
    const tLand = disc >= 0 ? (vy + Math.sqrt(disc)) / BR_NADE_GRAVITY : Infinity;
    // (An incendiary still in the air after its time bursts without fire: not a throw to pick.)
    if (lands && tLand * 1000 > BR_NADE_TIMES.fireAirMs) continue;
    // An HE bursts at its fuse or just after it lands (grenades.ts brHeDue), rolling on a
    // little until then.
    const fuse = brHeDue(Number.isFinite(tLand) ? tLand * 1000 : null) / 1000;
    const x = lands
      ? vx * tLand
      : vx * Math.min(fuse, tLand) + (tLand < fuse ? vx * 0.35 * (fuse - tLand) : 0);
    const err = Math.abs(x - dist);
    if (err < bestErr) {
      bestErr = err;
      best = pitch;
    }
  }
  return best;
}

export type BotView = {
  seat: number;
  body: DropBody;
  kit: Loadout;
  dead: boolean;
};

const levelOf = (id: string | null | undefined) =>
  id ? ((ITEMS[id as keyof typeof ITEMS] as { level?: number }).level ?? 0) : 0;

/** One bot step: the input it sends this tick and the actions (pickup, heal, equip, throw). */
export function botThink(
  mind: BotMind,
  me: BotView,
  others: readonly BotView[],
  loot: LootWorld,
  world: StaticWorld,
  /**
   * The circle now and the next one; `leftMs`: until the wait or the shrink under way ends,
   * `shrinking`: the circle closing now (match.ts zoneAt). Without them a bot heads in at once.
   */
  zone: { now: Circle; next: Circle; leftMs?: number; shrinking?: boolean },
  healing: boolean,
  now: number,
  alive = 100,
  vehicles: readonly Vehicle[] = [],
  /** The collision world for finding ways on foot (doors left out: bots open them). */
  nav?: StaticWorld,
): { input: BotInput; acts: BrAct[] } {
  const acts: BrAct[] = [];
  const b = me.body;
  const kit = me.kit;
  const gun = activeGun(kit);
  const gd = gun ? (ITEMS[gun.item] as WeaponDef) : null;
  const eye = { x: b.x, y: b.y + eyeHeight(b), z: b.z };
  const input = mind.input;
  const k = effectiveSkill(mind, alive);
  input.fire = false;
  input.reload = false;
  delete input.slot;
  // Keep shooting between decisions (taps in bursts).
  const t = mind.target >= 0 ? others[mind.target] : undefined;
  if (t && !t.dead && gun && now >= mind.reactAt) {
    // A semi-automatic gun (the Deagle) fires on a fresh pull: release every other tick.
    const semi = !!gd?.semiAuto && mind.pulled;
    if (now >= mind.pauseUntil && gun.mag > 0 && !semi) {
      input.fire = true;
      if (--mind.burstLeft <= 0) {
        mind.burstLeft = Math.round(lerp(BOT.burst, k));
        mind.pauseUntil = now + lerp(BOT.burstPauseMs, k) + rand(mind) * 200;
      }
    }
    // Counter-strafe: better bots stand still while the burst flies (moving shots spread), and
    // move between bursts; weaker ones spray on the move.
    input.strafe = input.fire && k >= BOT.counterStrafeSkill ? 0 : mind.strafeDir;
    if (gun.mag <= 0) input.reload = true;
  }
  mind.pulled = input.fire;
  if (now < (mind.escapeUntil ?? 0)) input.ledge = true;
  else delete input.ledge;
  // A search going on: its share of this tick's work (a way found shows from the next tick).
  if (mind.searchI !== undefined && pump(mind, b, now) === "unreachable") {
    if (mind.goalItem !== null) skipItem(mind, mind.goalItem);
    mind.goalItem = null;
  }
  // On its way between decisions: steer along the planned way every tick (corners, doorways).
  if (mind.path && mind.pathOn === mind.nextDecide - BOT.decideMs && now >= mind.detourUntil) {
    const yaw = followPath(mind, b);
    if (yaw !== null) input.yaw = yaw;
  }
  if (now < mind.nextDecide) return { input, acts };
  mind.nextDecide = now + BOT.decideMs;

  // Main guns (slots 0–1): the AWP and the automatic ones; the pistol is the fallback.
  const mainSlot = (pick: (item: string) => boolean): 0 | 1 | -1 =>
    ([0, 1] as const).find((i) => !!kit.guns[i] && pick(kit.guns[i]!.item)) ?? -1;
  const awpSlot = mainSlot(isSniper);
  const rifleSlot = mainSlot((item) => !isSniper(item));
  // A sniper reaches out only through a fitted scope (owner, 2026-11-29: no gun has one of its
  // own, items.ts); a bare one is fought with at rifle range.
  const scopedSniper = awpSlot !== -1 && magnified(kit.guns[awpSlot]?.optic);
  const loaded = (i: 0 | 1 | 2) => {
    const g = kit.guns[i];
    return !!g && (g.mag > 0 || ammoFor(kit, g) > 0);
  };
  // Armed but nothing in hand: take a main gun, else the pistol. A drawn gun that is dry
  // (no rounds left at all): the next one with rounds.
  if (!gun && (awpSlot >= 0 || rifleSlot >= 0 || kit.guns[2]))
    input.slot = rifleSlot !== -1 ? rifleSlot : awpSlot !== -1 ? awpSlot : 3;
  else if (gun && gun.mag <= 0 && ammoFor(kit, gun) <= 0) {
    const next = ([0, 1, 2] as const).find((i) => i !== kit.active && loaded(i));
    if (next !== undefined) input.slot = next === 2 ? 3 : next;
  }

  const goal = zone.next;
  const dNext = Math.hypot(b.x - goal.x, b.z - goal.z);
  const outNext = dNext > goal.r * lerp(BOT.rotateAt, k);
  const outNow =
    Math.hypot(b.x - zone.now.x, b.z - zone.now.z) > zone.now.r - Math.min(30, zone.now.r * 0.1);
  // Time in hand before the gas reaches it, against the run in (owner, 2026-12-10: bots should
  // play "like humans": loot while the circle waits, then rotate in time). The gas edge comes
  // in at the shrink's pace from where the circle is now.
  const dNow = Math.hypot(b.x - zone.now.x, b.z - zone.now.z);
  const edgeShare = Math.max(0, zone.now.r - dNow) / Math.max(1, zone.now.r - goal.r);
  const gasInMs =
    zone.leftMs === undefined
      ? 0
      : zone.shrinking
        ? zone.leftMs * Math.min(1, edgeShare)
        : zone.leftMs + BOT.shrinkGuessMs * Math.min(1, edgeShare);
  const runInMs = (Math.max(0, dNext - goal.r * 0.8) / BOT.runMps) * 1000 + BOT.rotateSpareMs;
  const slack = goal.r > 0 && dNext > goal.r * 0.8 ? gasInMs - runInMs : Infinity;
  // Once the final target contracts to a point, bots still fight inside the remaining ring.
  const rotate =
    goal.r > 0 ? outNow || (dNext > goal.r && slack < BOT.lootSlackMs) : zone.now.r > 0 && outNow;
  // 1. Who to fight: whoever shot it, the current target, else the nearest; first in sight.
  const range = Math.max(lerp(BOT.engageM, k), scopedSniper ? lerp(BOT.awpEngageM, k) : 0);
  const hurt = now - mind.hurtAt < BOT.hurtMemoryMs ? mind.hurtBy : -1;
  const near: Array<{ o: BotView; d: number; pri: number }> = [];
  // On the way in, it still answers whoever shoots it and fights anyone close (not in the gas).
  if (gun || awpSlot >= 0 || rifleSlot >= 0)
    for (const o of others) {
      if (o.dead || o.seat === me.seat || o.body.phase === "plane") continue;
      const d = Math.hypot(o.body.x - b.x, o.body.z - b.z);
      if (d > (o.seat === hurt ? range * 1.6 : range)) continue;
      if (rotate && o.seat !== hurt && (outNow || d > BOT.rotateFightM)) continue;
      near.push({ o, d, pri: o.seat === hurt ? 0 : o.seat === mind.target ? 1 : 2 });
    }
  near.sort((x, y) => x.pri - y.pri || x.d - y.d);
  let best: BotView | null = null,
    bestD = 0,
    aimAt = { x: 0, y: 0, z: 0 };
  for (const c of near.slice(0, 3)) {
    // (A body lying prone, prone.ts: its chest, behind its point along the way it faces.)
    const flat = (c.o.body.proneT ?? 0) > 0.5,
      yaw = flat ? ((c.o as { yaw?: number }).yaw ?? 0) : 0;
    const tx = c.o.body.x + (flat ? Math.sin(yaw) * 0.3 : 0),
      // (A swimmer lies in the water, player-volumes.ts: the head and shoulders at its surface.)
      ty =
        c.o.body.y +
        (c.o.body.phase === "swim" ? 0.1 : flat ? 0.2 : c.o.body.crouched ? 0.85 : 1.15),
      tz = c.o.body.z + (flat ? Math.cos(yaw) * 0.3 : 0);
    const dx = tx - eye.x,
      dy = ty - eye.y,
      dz = tz - eye.z;
    const dist = Math.hypot(dx, dy, dz);
    const hit = world.raycast(eye.x, eye.y, eye.z, dx, dy, dz, dist);
    if (!hit || hit.distance >= dist - 0.4) {
      best = c.o;
      bestD = c.d;
      aimAt = { x: tx, y: ty, z: tz };
      break;
    }
  }
  const retreating = now < mind.retreatUntil;
  if (best && !retreating) {
    mind.seenSeat = best.seat;
    mind.seenX = aimAt.x;
    mind.seenY = aimAt.y;
    mind.seenZ = aimAt.z;
    mind.seenAt = now;
    // Low and holding healing: back off out of sight first (stronger bots do).
    const heals = countOf(kit, "medkit") + countOf(kit, "bandage");
    if (kit.hp < BOT.retreatBelow && heals > 0 && k >= BOT.retreatSkill && !healing) {
      mind.retreatUntil = now + BOT.retreatMs;
      mind.target = -1;
      // Cover the way out: a smoke between it and the enemy, a few metres out.
      const dx = aimAt.x - b.x,
        dz = aimAt.z - b.z,
        d = Math.max(1, Math.hypot(dx, dz));
      const at = { x: b.x + (dx / d) * 6, y: b.y + 1, z: b.z + (dz / d) * 6 };
      mind.mode = "retreat";
      if (throwAt(mind, me, at, input, acts, now, ["smoke"])) return { input, acts };
    } else {
      // The right gun for the range.
      if (awpSlot >= 0 && rifleSlot >= 0) {
        if (bestD > BOT.awpBeyondM && scopedSniper && kit.active !== awpSlot)
          input.slot = awpSlot as 0 | 1;
        else if (bestD < BOT.rifleWithinM && kit.active !== rifleSlot)
          input.slot = rifleSlot as 0 | 1;
      }
      if (mind.target !== best.seat) {
        mind.target = best.seat;
        mind.targetSince = now;
        mind.reactAt = now + lerp([lerp(BOT.reactMin, k), lerp(BOT.reactMax, k)], rand(mind));
        mind.burstLeft = Math.round(lerp(BOT.burst, k));
      }
      const settle = Math.min(1, (now - mind.targetSince) / lerp(BOT.settleMs, k));
      const err =
        lerp(BOT.aimFirst, k) + (lerp(BOT.aimSettled, k) - lerp(BOT.aimFirst, k)) * settle;
      const dx = aimAt.x - eye.x,
        dy = aimAt.y - eye.y,
        dz = aimAt.z - eye.z;
      input.yaw = Math.atan2(-dx, -dz) + gauss(mind) * err;
      input.pitch = Math.atan2(dy, Math.hypot(dx, dz)) + gauss(mind) * err * 0.6;
      // Fight movement: hold a strafe direction for a moment, then change it.
      if (now >= mind.strafeUntil) {
        const still = rand(mind) < 0.45 - 0.35 * k;
        mind.strafeDir = still ? 0 : (rand(mind) < 0.5 ? -1 : 1) * (0.5 + 0.4 * rand(mind));
        mind.strafeUntil = now + 500 + rand(mind) * 900;
        if (k > 0.55 && bestD > 25 && rand(mind) < k * 0.5) mind.crouchUntil = now + 900;
      }
      input.forward = 0;
      input.strafe = mind.strafeDir;
      input.crouch = now < mind.crouchUntil;
      input.sprint = false;
      input.walk = false;
      // Aim only with a gun in hand (unarmed, the right button would stab with the Karambit).
      input.aim = !!gun && (!gd?.recoil || (k > 0.6 && bestD > 40));
      // A grenade at a target in the open, now and then (stronger bots).
      const kinds = nadeKinds(bestD);
      if (k >= BOT.nadeSkill && kinds && rand(mind) < BOT.nadeChance * k)
        throwAt(mind, me, aimAt, input, acts, now, kinds);
      if (gun && gun.mag <= 0 && ammoFor(kit, gun) > 0) {
        input.reload = true;
        // A good player reloads out of sight: a short back-off into cover.
        if (nav && k >= BOT.reloadCoverSkill && bestD > BOT.reloadCoverM)
          mind.retreatUntil = now + 1800;
      }
      mind.mode = "fight";
      return { input, acts };
    }
  }
  mind.target = -1;
  input.fire = false;
  input.aim = false;
  input.crouch = false;
  input.pitch = 0;
  // 2. Backing off: away from the last enemy seen, then heal out of sight.
  if (retreating && !rotate) {
    const ax = b.x - mind.seenX,
      az = b.z - mind.seenZ;
    input.yaw = Math.atan2(-ax, -az) + (rand(mind) - 0.5) * 0.6;
    // Out of its sight: behind the nearest cover it can walk to (bot-path.ts), else away.
    if (nav && b.phase === "ground") {
      if (mind.coverFor !== mind.retreatUntil) {
        mind.coverFor = mind.retreatUntil;
        const c = findCover(world, nav, b, mind.seenX, mind.seenY, mind.seenZ);
        mind.coverX = c ? c.x : NaN;
        mind.coverZ = c ? c.z : NaN;
      }
      if (!Number.isNaN(mind.coverX ?? NaN)) {
        const dc = Math.hypot(mind.coverX! - b.x, mind.coverZ! - b.z);
        if (dc < 0.8) {
          // In cover: crouch there and heal or reload.
          input.forward = 0;
          input.strafe = 0;
          input.sprint = false;
          input.crouch = true;
          if (!best && !healing) heal(kit, acts, true);
          if (gun && gun.mag < magSize(gun) && ammoFor(kit, gun) > 0) input.reload = true;
          mind.mode = "cover";
          return { input, acts };
        }
        input.yaw = Math.atan2(-(mind.coverX! - b.x), -(mind.coverZ! - b.z));
      }
    }
    input.forward = 1;
    input.strafe = 0;
    input.sprint = true;
    input.walk = false;
    if (!best && !healing) heal(kit, acts, true);
    mind.mode = "retreat";
    return { input, acts };
  }
  // 3. Heal when hurt and nothing is in sight.
  if (!healing && kit.hp < lerp(BOT.healAt, k)) heal(kit, acts, false);
  // 4. Reload between fights, fit plates and attachments carried in the bag.
  if (gun && gd && gun.mag < magSize(gun) / 2 && ammoFor(kit, gun) > 0) input.reload = true;
  fitFromBag(kit, acts);
  // 5. An enemy just went behind cover: a grenade there (stronger bots), and push or hold.
  const seenRecently = now - mind.seenAt < BOT.seenMemoryMs && mind.seenSeat >= 0;
  if (!rotate && seenRecently && !others[mind.seenSeat]?.dead) {
    const d = Math.hypot(mind.seenX - b.x, mind.seenZ - b.z);
    const kinds = nadeKinds(d);
    if (k >= BOT.nadeSkill && kinds) {
      const at = { x: mind.seenX, y: mind.seenY, z: mind.seenZ };
      mind.mode = "nade";
      if (throwAt(mind, me, at, input, acts, now, kinds)) return { input, acts };
    }
    const fightNade = countOf(kit, "grenade-he") + countOf(kit, "grenade-fire") > 0;
    if (
      fightNade &&
      d >= BOT.fireM[1] - 2 &&
      d < BOT.nadePush.m &&
      k >= BOT.nadePush.skill &&
      kit.hp >= BOT.nadePush.hp &&
      now - mind.nadeAt >= BOT.nadeEveryMs
    ) {
      input.yaw = Math.atan2(-(mind.seenX - b.x), -(mind.seenZ - b.z));
      input.forward = 1;
      input.strafe = 0;
      input.sprint = false;
      input.walk = false;
      mind.mode = "push";
      return { input, acts };
    }
  }
  // 6. Shot at from out of sight: face the shooter.
  if (now - mind.hurtAt < BOT.hurtMemoryMs && mind.hurtBy >= 0) {
    const o = others[mind.hurtBy];
    if (o && !o.dead) {
      input.yaw = Math.atan2(-(o.body.x - b.x), -(o.body.z - b.z));
      input.crouch = k > 0.5;
    }
  }
  // 7. Where to go: its spot in the circle, loot, gunfire worth a look, or a search for a gun.
  const key = goal.x * 7 + goal.z * 13 + goal.r;
  if (mind.spotFor !== key) {
    // A spot of its own inside the next circle (older checkpoints: drawn on first use).
    const a = rand(mind) * Math.PI * 2,
      f = lerp(BOT.spotIn, rand(mind)) * (goal.r < 60 ? 0.6 : 1);
    mind.spotX = goal.x + Math.cos(a) * goal.r * f;
    mind.spotZ = goal.z + Math.sin(a) * goal.r * f;
    mind.spotFor = key;
  }
  const armed = kit.guns.some((g) => !!g && (g.mag > 0 || ammoFor(kit, g) > 0));
  const longRotation = dNext - goal.r > BOT.farM;
  let gx: number | null = null,
    gz: number | null = null,
    gy: number | null = null;
  // The last players standing go looking for each other (a small circle carries footsteps).
  let prey: BotView | null = null;
  if (alive <= BOT.huntAlive && armed && !outNext && !outNow) {
    let best: number = BOT.huntM;
    for (const o of others) {
      if (o.dead || o.seat === me.seat || o.body.phase === "plane") continue;
      const d = Math.hypot(o.body.x - b.x, o.body.z - b.z);
      if (d < best && Math.hypot(o.body.x - goal.x, o.body.z - goal.z) <= goal.r) {
        best = d;
        prey = o;
      }
    }
  }
  // A long way to the next circle with a free vehicle at hand: take it now and loot inside
  // the circle after (as a person would), not only once the gas makes the run urgent (since
  // the zone-time slack of 2026-12-10 bots walked past every car while time was in hand).
  let rideAt: Vehicle | null = null;
  if (longRotation && dNext > goal.r && b.phase === "ground" && now >= (mind.skipRideUntil ?? 0))
    rideAt = freeVehicleNear(vehicles, b.x, b.y, b.z, BOT.rideM);
  mind.mode = "hold";
  if (prey) {
    mind.mode = "hunt";
    gx = prey.body.x;
    gz = prey.body.z;
    mind.goalItem = null;
  } else if (
    rotate ||
    rideAt ||
    (armed && outNext && mind.goalItem === null && slack < BOT.lootSlackMs * 2)
  ) {
    // Keep advancing, even unarmed. Pick up useful gear within reach along the way.
    mind.mode = "rotate";
    loot.near(b.x, b.z, BOT.pickupM, (i) => {
      if (acts.length < 3 && Math.abs(i.y - b.y) < 1.6 && want(kit, i.item))
        acts.push({ act: "pickup", id: i.id });
    });
    gx = mind.spotX;
    gz = mind.spotZ;
    if (longRotation && b.phase === "ground" && now >= (mind.skipRideUntil ?? 0)) {
      const v = rideAt ?? freeVehicleNear(vehicles, b.x, b.y, b.z, BOT.rideM);
      if (v) {
        gx = v.x;
        gz = v.z;
        if (vehicleGap(v, b.x, b.z) <= VEHICLES.enterReach)
          acts.unshift({ act: "enter", id: v.id });
      }
    }
    mind.goalItem = null;
  } else {
    mind.skip ??= [];
    let item: WorldItem | undefined =
      mind.goalItem !== null ? loot.items.get(mind.goalItem) : undefined;
    // Loot inside the next circle; with time in hand, on its side of it too (on the way in).
    const lootable = (x: number, z: number) => {
      if (goal.r <= 0) return true;
      const dg = Math.hypot(x - goal.x, z - goal.z);
      return dg <= goal.r || (slack >= BOT.lootSlackMs && dg <= dNext + 10);
    };
    if (!item || !want(kit, item.item) || !lootable(item.x, item.z)) {
      // (The best item's id: `near` lends a compact item's object only for its visit.)
      const pick: { id?: number; score: number } = { score: 0 };
      // Unarmed: the whole circle (within reason) is worth searching for a gun; in the late
      // game, the nearest gun anywhere it can still reach.
      const reach = armed
        ? BOT.lootRadius
        : alive <= BOT.lateAlive
          ? BOT.lateSearchM
          : Math.min(600, Math.max(BOT.searchRadius, zone.now.r));
      const look = (radius: number, least: number) =>
        loot.near(b.x, b.z, radius, (i: WorldItem) => {
          if (Math.abs(i.y - b.y) > 12 || mind.skip.includes(i.id)) return;
          if (!lootable(i.x, i.z)) return;
          const w = want(kit, i.item);
          if (w < least) return;
          // (Its own floor first: a storey up or down counts as a walk round to the stair.)
          const sc = w / (1 + Math.hypot(i.x - b.x, i.z - b.z) + Math.abs(i.y - b.y) * 4);
          if (sc > pick.score) {
            pick.score = sc;
            pick.id = i.id;
          }
        });
      look(reach, 0.01);
      // Nothing worth it here: on to the next building for what it still lacks (armour,
      // ammunition, healing, a second gun), as a player moves on once a house is cleared.
      if (pick.id === undefined && armed && !prey) look(BOT.roamM, 1);
      item = pick.id === undefined ? undefined : loot.items.get(pick.id);
      mind.goalItem = item?.id ?? null;
    }
    if (item) {
      const d = Math.hypot(item.x - b.x, item.z - b.z);
      // Within a player's reach (the server checks reach and sight); refused a few times: skip.
      if (d < BOT.pickupM && Math.abs(item.y - b.y) < 1.6) {
        mind.pickTries = mind.pickId === item.id ? mind.pickTries + 1 : 1;
        mind.pickId = item.id;
        acts.push({ act: "pickup", id: item.id });
        if (mind.pickTries > 3) skipItem(mind, item.id);
        mind.goalItem = null;
      } else {
        mind.mode = "loot";
        gx = item.x;
        gz = item.z;
        gy = item.y;
      }
    } else if (!armed) {
      // Nothing in reach: sweep the circle for a gun.
      if (now >= mind.sweepUntil || Math.hypot(mind.sweepX - b.x, mind.sweepZ - b.z) < 8) {
        const a = rand(mind) * Math.PI * 2;
        let x = b.x + Math.cos(a) * BOT.sweepM,
          z = b.z + Math.sin(a) * BOT.sweepM;
        const dc = Math.hypot(x - goal.x, z - goal.z);
        if (dc > goal.r * 0.8) {
          x = goal.x + ((x - goal.x) / dc) * goal.r * 0.6;
          z = goal.z + ((z - goal.z) / dc) * goal.r * 0.6;
        }
        mind.sweepX = x;
        mind.sweepZ = z;
        mind.sweepUntil = now + 40_000;
      }
      mind.mode = "sweep";
      gx = mind.sweepX;
      gz = mind.sweepZ;
    } else if (
      k >= BOT.investigateSkill &&
      kit.hp >= BOT.investigateHp &&
      !!kit.armour.vest &&
      now - mind.heardAt < BOT.hearMemoryMs &&
      Math.hypot(mind.heardX - goal.x, mind.heardZ - goal.z) < goal.r
    ) {
      mind.mode = "investigate";
      gx = mind.heardX;
      gz = mind.heardZ;
    } else if (outNext || Math.hypot(b.x - mind.spotX, b.z - mind.spotZ) > goal.r * 0.5) {
      mind.mode = "spot";
      gx = mind.spotX;
      gz = mind.spotZ;
    } else if (now - mind.heardAt < BOT.hearMemoryMs) {
      // Holding position: look toward the gunfire.
      input.yaw = Math.atan2(-(mind.heardX - b.x), -(mind.heardZ - b.z));
    } else if (nav && now >= (mind.holdUntil ?? 0)) {
      // Holding: a new place now and then near its spot, under a roof where there is one (a
      // room with a view, not the open field), as a player moves between windows.
      mind.holdUntil = now + lerp(BOT.holdMoveMs, rand(mind));
      let pickX = NaN,
        pickZ = NaN;
      for (let i = 0; i < 6; i++) {
        const a = rand(mind) * Math.PI * 2,
          r = 6 + rand(mind) * 18;
        const x = mind.spotX + Math.cos(a) * r,
          z = mind.spotZ + Math.sin(a) * r;
        const y = nav.supportAt(x, z, 0.35, b.y + 8);
        if (nav.blocked(x, y + 0.05, z, 1.75, 0.3)) continue;
        pickX = x;
        pickZ = z;
        if (nav.raycast(x, y + 1.7, z, 0, 1, 0, 20)) break;
      }
      mind.holdX = pickX;
      mind.holdZ = pickZ;
    } else if (
      nav &&
      !Number.isNaN(mind.holdX ?? NaN) &&
      Math.hypot(mind.holdX! - b.x, mind.holdZ! - b.z) > 1.2
    ) {
      mind.mode = "reposition";
      gx = mind.holdX!;
      gz = mind.holdZ!;
    } else if (now >= (mind.scanAt ?? 0)) {
      // When holding a looted building, watch an opening instead of staring at the last pickup.
      const start = rand(mind) * Math.PI * 2;
      let longest = -1;
      for (let i = 0; i < 4; i++) {
        const yaw = start + (i * Math.PI) / 2;
        const sight = world.raycast(eye.x, eye.y, eye.z, -Math.sin(yaw), 0, -Math.cos(yaw), 18);
        const reach = sight?.distance ?? 18;
        if (reach > longest) {
          input.yaw = yaw;
          longest = reach;
        }
        if (!sight) break;
      }
      mind.scanAt = now + 3000 + rand(mind) * 2000;
    }
  }
  // Walk to the goal; when stuck against something, take a detour for a moment.
  if (gx !== null && gz !== null) {
    let yaw = Math.atan2(-(gx - b.x), -(gz - b.z));
    if (nav) {
      const way = wayTo(mind, b, gx, gy, gz, nav, now);
      if (way === "unreachable") {
        if (mind.goalItem !== null) skipItem(mind, mind.goalItem);
        mind.goalItem = null;
      } else if (way !== null) yaw = way;
    }
    // (Every 2 s, a detour that grows: 2026-11-28. #379 looked every 0.9 s and took 2 s to the
    // side it took last, if a probe a metre out was clear, else none: bots on their way to the
    // circle stood against a building four times as often (26 → 115 times a match in bot-only
    // matches, scripts/br/bot-sim; 145 on the rebuilt towns' island) and more of them died in
    // the gas. Now: one way along what is in the way for three tries, each longer (1.5 s to
    // 6 s), then the other way; every sixth, back the way it came. 22 times a match, gas
    // deaths 73 → 59 of 99, six seeds.)
    if (now - mind.lastAt > 2000) {
      const moved = Math.hypot(b.x - mind.lastX, b.z - mind.lastZ);
      if (moved > 3) mind.stuckN = 0;
      if (
        mind.lastAt &&
        moved < 0.6 &&
        now > mind.detourUntil &&
        nav &&
        !mind.path &&
        now >= (mind.planUntil ?? 0)
      ) {
        // Stopped on what looked a straight way: plan one instead (bot-path.ts), detours after.
        mind.lineAt = undefined;
        mind.planUntil = now + 5000;
      } else if (mind.lastAt && moved < 0.6 && now > mind.detourUntil) {
        const n = (mind.stuckN = (mind.stuckN ?? 0) + 1);
        mind.path = null;
        mind.lineAt = undefined;
        if (n % 3 === 1)
          mind.detourSide = n === 1 ? (rand(mind) < 0.5 ? -1 : 1) : -(mind.detourSide ?? 1);
        mind.detourYaw = n % 6 === 0 ? Math.PI : ((mind.detourSide ?? 1) * Math.PI) / 2;
        mind.detourUntil = now + 1500 * Math.min(4, n);
        if (longRotation) mind.skipRideUntil = now + 10000;
        // Stuck on the way: leave that item alone from now on.
        if (mind.goalItem !== null) skipItem(mind, mind.goalItem);
        mind.goalItem = null;
      }
      mind.lastX = b.x;
      mind.lastZ = b.z;
      mind.lastAt = now;
    }
    input.yaw = yaw + (now < mind.detourUntil ? mind.detourYaw : 0);
    const far = Math.hypot(gx - b.x, gz - b.z);
    input.forward = 1;
    input.strafe = 0;
    input.sprint = far > 25;
    input.walk = far < 3;
    input.crouch = false;
  } else {
    input.forward = 0;
    input.strafe = 0;
    input.sprint = false;
  }
  return { input, acts };
}

/** Probe the route a short way ahead, respecting bridge decks above water. */
export function botDriveHeading(
  mind: BotMind,
  v: Vehicle,
  goal: Circle,
  island: StaticWorld,
  meta: WorldMeta,
  now: number,
) {
  if (now < (mind.driveCheckAt ?? 0)) return mind.driveHeading ?? null;
  mind.driveCheckAt = now + BOT.decideMs;
  const direct = Math.atan2(v.x - goal.x, v.z - goal.z);
  const look = Math.max(6, Math.abs(v.speed) * 1.4);
  for (const offset of [0, 0.7, -0.7, 1.4, -1.4]) {
    const heading = direct + offset;
    let clear = true;
    for (const distance of [look * 0.4, look]) {
      const x = v.x - Math.sin(heading) * distance;
      const z = v.z - Math.cos(heading) * distance;
      const ground = island.supportAt(x, z, 0.4, v.y + 1.5);
      const water = waterSurface(meta, island.hf.heightAt(x, z), x, z);
      if (
        ground < v.y - distance * 0.65 ||
        (water !== null && water - ground >= WADE[v.kind]) ||
        island.blocked(x, ground + 0.35, z, 1.2, 0.7)
      ) {
        clear = false;
        break;
      }
    }
    if (clear) return (mind.driveHeading = heading);
  }
  return (mind.driveHeading = null);
}

function skipItem(mind: BotMind, id: number) {
  mind.skip ??= [];
  if (!mind.skip.includes(id)) mind.skip.push(id);
  // (Twelve let a bot in a building with more out of reach go round them again: 2026-12-10.)
  if (mind.skip.length > 40) mind.skip.shift();
}

/**
 * The nearest place within 10 m, walked to in a straight line, where a crouched body is out of
 * sight of the enemy at (ex, ey, ez): behind a wall, a car, a rock, round a corner. Not toward
 * the enemy where it can help it.
 */
function findCover(
  world: StaticWorld,
  nav: StaticWorld,
  b: DropBody,
  ex: number,
  ey: number,
  ez: number,
): { x: number; z: number } | null {
  const toEnemy = Math.hypot(ex - b.x, ez - b.z);
  for (const r of [2.5, 5, 8, 11]) {
    let best: { x: number; z: number } | null = null,
      bestCost = Infinity;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const x = b.x + Math.sin(a) * r,
        z = b.z + Math.cos(a) * r;
      const fy = walkLine(nav, b, x, z);
      if (Number.isNaN(fy)) continue;
      const cy = fy + 0.95,
        dx = ex - x,
        dy = ey - cy,
        dz = ez - z,
        d = Math.hypot(dx, dy, dz);
      const hit = world.raycast(x, cy, z, dx, dy, dz, d);
      if (!hit || hit.distance >= d - 0.6) continue;
      const cost = Math.hypot(ex - x, ez - z) < toEnemy ? 1 : 0;
      if (cost < bestCost) {
        bestCost = cost;
        best = { x, z };
      }
    }
    if (best) return best;
  }
  return null;
}

/**
 * Searches lent to bots (bot-path.ts NavSearch: a few, each holds its cells), and the work all
 * bots together still have this tick (NAV.work: a long search goes on over the next ticks).
 * One set per match (botNavFor), not per isolate: rooms sharing an isolate left each other's
 * bots without a search or the tick's work, so a match did not play out the same from the
 * same inputs (br-loot-world's replay through a checkpoint, 2026-12-10). The steps remembered
 * stay the island's (bot-path.ts StepTable): what they hold changes no search's outcome.
 */
type NavPool = { searches: NavSearch[]; workTick: number; workLeft: number };
const pools = new WeakMap<object, NavPool>();
let pool: NavPool = { searches: [], workTick: -1, workLeft: 0 };
/** The match whose bots think next (match.ts, before its bots' turn). */
export function botNavFor(match: object) {
  let p = pools.get(match);
  if (!p) pools.set(match, (p = { searches: [], workTick: -1, workLeft: 0 }));
  pool = p;
}
/**
 * The match is over and its room lets it go (workers/fps/br.ts close): its searches go with it.
 * The last match to think stayed `pool` until another match's bots thought, and its searches
 * held their world view, so the ended match whole (about 4.5 MB an idle isolate kept, worker
 * memory 2026-12-12).
 */
export function botNavForget(match: object) {
  const p = pools.get(match);
  pools.delete(match);
  if (p && pool === p) pool = { searches: [], workTick: -1, workLeft: 0 };
}
/**
 * A checkpoint (match.ts checkpointBrMatch): the match's searches going on are given up, as a
 * match restored from it has none (they are not saved), so the match and one restored from the
 * checkpoint carry on alike (br-zone's restore test, 2026-12-10). Their bots search again.
 */
export function botNavCheckpoint(match: object, minds: Iterable<BotMind | undefined>) {
  const p = pools.get(match);
  if (p) for (const s of p.searches) s.done = true;
  for (const m of minds) if (m) delete m.searchI;
}
function workNow(now: number) {
  if (pool.workTick !== now) {
    pool.workTick = now;
    pool.workLeft = NAV.work;
  }
  return Math.min(pool.workLeft, NAV.workPerBot);
}

/** The way to the next waypoint of its planned way (passing those it has reached), or null at its end. */
function followPath(mind: BotMind, b: DropBody): number | null {
  const p = mind.path;
  if (!p) return null;
  let i = mind.pathI ?? 0;
  for (; i * 3 < p.length; i++) {
    const dx = p[i * 3]! - b.x,
      dz = p[i * 3 + 2]! - b.z;
    if (Math.hypot(dx, dz) > 0.7 || Math.abs(p[i * 3 + 1]! - b.y) > 1.6) break;
  }
  mind.pathI = i;
  if (i * 3 >= p.length) return null;
  return Math.atan2(-(p[i * 3]! - b.x), -(p[i * 3 + 2]! - b.z));
}

/** Its search in the pool, if it still has one going. */
const searchOf = (mind: BotMind) => {
  const s = mind.searchI !== undefined ? pool.searches[mind.searchI] : undefined;
  return s && s.owner === mind && !s.done ? s : undefined;
};

/**
 * Its search goes on (this tick's share of the work); once over, the way is taken (or, for loot
 * it cannot get to, "unreachable").
 */
function pump(mind: BotMind, b: DropBody, now: number): "unreachable" | "planned" | null {
  const s = searchOf(mind);
  if (!s) return null;
  const work = workNow(now);
  if (work <= 0) return null;
  s.touched = now;
  const t0 = performance.now(),
    c0 = navStats.cells,
    l0 = navStats.lines;
  const plan = s.run(work);
  pool.workLeft -= (navStats.cells - c0) * NAV.cellWork + (navStats.lines - l0) * 2;
  navStats.ms += performance.now() - t0;
  if (!plan) return null;
  delete mind.searchI;
  {
    const key = `${mind.mode}${plan.reached ? "" : "-x"}`;
    const r = (navStats.by[key] ??= [0, 0, 0]);
    r[0]++;
  }
  const far = Math.hypot(s.gx - b.x, s.gz - b.z);
  if (!plan.reached && s.gy === null) {
    // No nearer to a far goal: shut in (a roof, a balcony). Once, a way down that jumps a
    // little further than it likes (some fall damage, NAV.escapeDrop); then a rest from
    // searching, and its detours take over.
    const n = plan.pts.length;
    const end = n ? Math.hypot(plan.pts[n - 3]! - s.gx, plan.pts[n - 1]! - s.gz) : far;
    if (end > far - 3) {
      if (plan.exhausted && now >= (mind.escapeUntil ?? 0) + 30_000)
        mind.escapeUntil = now + 12_000;
      else mind.navRestUntil = now + 4000;
      return null;
    }
  }
  if (!plan.reached && s.gy !== null && far < NAV.half) return "unreachable";
  if (!plan.pts.length) return s.gy !== null ? "unreachable" : null;
  mind.path = plan.pts;
  mind.pathI = 0;
  mind.pathGX = s.gx;
  mind.pathGZ = s.gz;
  mind.pathReached = plan.reached;
  return "planned";
}

/**
 * Which way to walk toward (gx, gz) (`gy`: the floor the goal lies on, for loot; null: any):
 * straight where a straight walk gets there (bot-path.ts walkLine), else along a planned way.
 * "unreachable": no way to a goal within the plan's square (loot on a floor it cannot get to);
 * null: no way yet (the search goes on, or none could start this tick): straight on, as before.
 */
function wayTo(
  mind: BotMind,
  b: DropBody,
  gx: number,
  gy: number | null,
  gz: number,
  nav: StaticWorld,
  now: number,
): number | "unreachable" | null {
  mind.pathOn = now;
  const far = Math.hypot(gx - b.x, gz - b.z);
  const straight = Math.atan2(-(gx - b.x), -(gz - b.z));
  const same = (x: number, z: number) => Math.hypot(gx - x, gz - z) < Math.max(2.5, far * 0.1);
  if (mind.path && same(mind.pathGX!, mind.pathGZ!)) {
    const yaw = followPath(mind, b);
    if (yaw !== null) return yaw;
    // At its end: the goal, or as near as the last plan got (plan on from here).
    const reached = mind.pathReached;
    mind.path = null;
    if (reached) return straight;
  } else mind.path = null;
  if (
    mind.lineAt !== undefined &&
    now - mind.lineAt < 600 &&
    Math.hypot(gx - mind.lineGX!, gz - mind.lineGZ!) < 2.5
  )
    return straight;
  workNow(now);
  const l0 = navStats.lines;
  const fy = now < (mind.planUntil ?? 0) ? NaN : walkLine(nav, b, gx, gz, NAV.line);
  pool.workLeft -= (navStats.lines - l0) * 2;
  if (!Number.isNaN(fy) && (far > NAV.line || gy === null || inReach(gy - fy))) {
    mind.lineAt = now;
    mind.lineGX = gx;
    mind.lineGZ = gz;
    return straight;
  }
  mind.lineAt = undefined;
  if (now < (mind.navRestUntil ?? 0)) return null;
  let s = searchOf(mind);
  if (s && !same(s.gx, s.gz)) {
    s.done = true;
    s = undefined;
  }
  if (!s) {
    // A search to lend: a finished one, or one its bot has left alone for a second.
    let i = pool.searches.findIndex((p) => p.done || now - p.touched > 1000);
    if (i < 0 && pool.searches.length < NAV.searches) i = pool.searches.push(new NavSearch()) - 1;
    if (i < 0) return null;
    s = pool.searches[i]!;
    // (A near goal gets a smaller search, more for one on another floor.)
    const budget = Math.min(
      NAV.maxNodes,
      (far < NAV.half ? 300 + far * 45 : 2400) + (gy === null ? 0 : Math.abs(gy - b.y) * 600),
    );
    s.start(
      nav,
      b,
      gx,
      gy,
      gz,
      gy === null ? 1.5 : 1.7,
      (x, y, z) => !nav.raycast(x, y + 1.7, z, 0, 1, 0, 30),
      budget,
      now < (mind.escapeUntil ?? 0) ? NAV.escapeDrop : NAV.drop,
    );
    s.owner = mind;
    s.touched = now;
    mind.searchI = i;
  }
  const r = pump(mind, b, now);
  if (r === "unreachable") return r;
  if (r === "planned") return followPath(mind, b) ?? straight;
  return null;
}

/**
 * Bandages top up, a medkit when low (or when backing off with nothing else), Painkillers when
 * a little hurt with no dose working (they take a while to pay off: not in the thick of it).
 */
function heal(kit: Loadout, acts: BrAct[], backingOff: boolean) {
  const medkits = countOf(kit, "medkit"),
    bandages = countOf(kit, "bandage"),
    pills = countOf(kit, "painkillers");
  if (medkits > 0 && (kit.hp < 40 || (backingOff && bandages === 0)))
    acts.push({ act: "heal", item: "medkit" });
  else if (pills > 0 && kit.hp < 70 && !backingOff && !regenActive(kit.regen))
    acts.push({ act: "heal", item: "painkillers" });
  else if (bandages > 0 && kit.hp < 75) acts.push({ act: "heal", item: "bandage" });
}

/** Plates into free plate slots, attachments onto guns that lack them. */
function fitFromBag(kit: Loadout, acts: BrAct[]) {
  for (let i = 0; i < kit.bag.length; i++) {
    const s = kit.bag[i]!;
    const c = ITEMS[s.item].category;
    if (c === "plate") {
      const free = kit.armour.plates.findIndex((p) => !p);
      if (free >= 0) {
        acts.push({ act: "equip", index: i, target: free });
        return; // indexes shift after an equip: one per decision
      }
    }
    if (c === "optic" || c === "muzzle" || c === "magazine" || c === "laser") {
      const key = c === "magazine" ? "extMag" : c;
      const g = kit.guns.findIndex((g) => !!g && !g[key] && fitsGun(g.item, s.item));
      if (g >= 0) {
        acts.push({ act: "equip", index: i, target: g });
        return;
      }
    }
  }
}

/** A magnified optic (4× and up): what a sniper needs to reach out. */
const magnified = (optic: string | null | undefined) =>
  !!optic && ((ITEMS[optic as keyof typeof ITEMS] as OpticDef | undefined)?.zoom ?? 0) >= 4;

/** A bolt-action sniper (AWP, Hunting Rifle): kept for range, scoped, swapped to far out. */
const isSniper = (item: string) => {
  const d = ITEMS[item as keyof typeof ITEMS] as WeaponDef | undefined;
  return d?.category === "weapon" && !d.recoil;
};

/** Rounds a bot wants to carry for each gun's ammunition before it stops picking it up. */
const BOT_AMMO = {
  "ammo-rifle": 90,
  "ammo-sniper": 20,
  "ammo-9mm": 90,
  "ammo-50ae": 21,
  "ammo-12g": 24,
} as const;

/** How much a bot wants an item (0: not at all). A gun first, then what keeps it alive. */
function want(kit: Loadout, id: string): number {
  const d = ITEMS[id as keyof typeof ITEMS];
  const gun = activeGun(kit);
  const guns = kit.guns.filter(Boolean);
  if (!guns.length) return d.category === "weapon" ? 3 : 0;
  const free = kit.bag.length < capacity(kit);
  switch (d.category) {
    case "weapon": {
      // A pistol for the empty pistol slot (a sidearm when the main gun runs dry).
      if ((d as WeaponDef).slot === "pistol") return kit.guns[2] ? 0 : 1;
      // A main gun first; a second only where it adds something: an AWP beside a rifle or
      // SMG, one of those beside an AWP (another automatic would only take one from a bot
      // that has none).
      const mains = [kit.guns[0], kit.guns[1]].filter(Boolean);
      if (!mains.length) return 3;
      if (mains.length >= 2) return 0;
      const hasAwp = mains.some((g) => isSniper(g!.item));
      return isSniper(id) ? (hasAwp ? 0 : id === "awp" ? 1.6 : 1.4) : hasAwp ? 1.2 : 0;
    }
    case "ammo": {
      let w = 0;
      for (const g of guns) {
        const gd = ITEMS[g!.item] as WeaponDef;
        if (gd.ammo === id)
          w = Math.max(w, ammoFor(kit, g!) < BOT_AMMO[id as keyof typeof BOT_AMMO] ? 2 : 0);
      }
      return free ? w : 0;
    }
    case "helmet":
      return levelOf(id) > levelOf(kit.armour.helmet?.item) ? 2 : 0;
    case "vest":
      return levelOf(id) > levelOf(kit.armour.vest?.item) ? 2 : 0;
    case "backpack":
      return levelOf(id) > levelOf(kit.backpack) ? 1.2 : 0;
    case "plate": {
      if (kit.armour.plates.some((p) => !p)) return 1.5;
      return free && countOf(kit, "plate") < 2 ? 0.6 : 0;
    }
    case "heal":
      return free &&
        countOf(kit, "bandage") + countOf(kit, "medkit") + countOf(kit, "painkillers") < 5
        ? 1
        : 0;
    case "grenade":
      // Grenades that hurt (HE and incendiary): up to two; one smoke to cover a retreat.
      if (!free) return 0;
      if (id === "grenade-smoke") return countOf(kit, "grenade-smoke") < 1 ? 0.7 : 0;
      return countOf(kit, "grenade-he") + countOf(kit, "grenade-fire") < 2 ? 1.6 : 0;
    case "optic":
      // Scopes suit the AWP, sights the rifles (where it fits: the Deagle takes a red dot).
      return kit.guns.some((g) => g && !g.optic && fitsGun(g.item, id as keyof typeof ITEMS))
        ? (!!gun && isSniper(gun.item)) === id.startsWith("scope")
          ? 0.8
          : 0.5
        : 0;
    case "muzzle":
      return kit.guns.some((g) => g && !g.muzzle && fitsGun(g.item, id as keyof typeof ITEMS))
        ? 0.6
        : 0;
    case "magazine":
      return kit.guns.some((g) => g && !g.extMag) ? 0.7 : 0;
    case "laser":
      return kit.guns.some((g) => g && !g.laser) ? 0.55 : 0;
    default:
      return 0;
  }
}

/** Which grenades reach an enemy this far away: HE or fire up close, fire only further out. */
function nadeKinds(d: number): ReadonlyArray<"he" | "fire"> | null {
  if (d > BOT.nadeM[0] && d < BOT.nadeM[1]) return ["he", "fire"];
  if (d > BOT.fireM[0] && d < BOT.fireM[1]) return ["fire"];
  return null;
}

/** A grenade at a spot (HE or incendiary at an enemy, smoke to cover a retreat): face it, pitch for the distance. */
function throwAt(
  mind: BotMind,
  me: BotView,
  at: { x: number; y: number; z: number },
  input: BotInput,
  acts: BrAct[],
  now: number,
  kinds: ReadonlyArray<"he" | "fire" | "smoke"> = ["he", "fire"],
) {
  const nade = kinds.find((n) => countOf(me.kit, `grenade-${n}`) > 0) ?? null;
  if (now - mind.nadeAt < BOT.nadeEveryMs || !nade) return false;
  const b = me.body;
  const eyeY = b.y + eyeHeight(b);
  const dist = Math.hypot(at.x - b.x, at.z - b.z);
  input.yaw = Math.atan2(-(at.x - b.x), -(at.z - b.z)) + gauss(mind) * 0.05;
  input.pitch = nadePitch(dist * (0.92 + 0.16 * rand(mind)), at.y - 1 - eyeY, nade === "fire");
  input.fire = false;
  acts.push({ act: "throw", nade, kind: "over" });
  mind.nadeAt = now;
  return true;
}

/** The nearest free, drivable vehicle within `reach` m on about this level, or null. */
function freeVehicleNear(
  vehicles: readonly Vehicle[],
  x: number,
  y: number,
  z: number,
  reach: number,
): Vehicle | null {
  let best: Vehicle | null = null,
    closest = reach;
  for (const v of vehicles) {
    if (v.driver >= 0 || v.destroyed || v.drowned || Math.abs(v.y - y) > 2) continue;
    const d = Math.hypot(v.x - x, v.z - z);
    if (d < closest) {
      closest = d;
      best = v;
    }
  }
  return best;
}
