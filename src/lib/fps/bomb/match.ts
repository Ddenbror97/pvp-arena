import {
  advanceCombatRecoil,
  applyVestDamage,
  combatSpread,
  KNIFE,
  knifeDamage,
  isBackstab,
  recoverCombatRecoil,
  type HitZone,
} from "../combat";
import { rayBox, traceWorld, type Vector } from "../collision";
import { fullInventory } from "../grenades/rules";
import { heRawDamage, heVestDamage } from "../grenades/effects";
import {
  burnStep,
  clearGrenadeHandling,
  emptyGrenadeWorld,
  equipGrenade,
  grenadeSwitchLocked,
  launchGrenade,
  stepGrenadeHandling,
  stepGrenadeWorld,
} from "../grenades/world";
import { footstepSurface } from "../footstep-surfaces";
import { eyeHeight } from "../map";
import { combatVolumes } from "../player-volumes";
import { validateInput } from "../protocol";
import {
  breakShellReload,
  drawnGun,
  finishGunReloadStage,
  predictMovement,
  primaryStats,
  startGunReload,
  TICK_MS,
  isMovementBlocked,
} from "../simulation";
import { pelletDirections } from "../pellets";
import {
  applyPurchase,
  applySidearmPurchase,
  buyWindowOpen,
  type BuyItem,
  type BuyWindow,
} from "../buy";
import { DEAGLE, deagleSpread, giveDeagle } from "../sidearm";
import {
  awpDamage,
  awpSpeedFraction,
  awpSpread,
  HUNTING,
  MP5,
  mp5ShotAt,
  mp5Spread,
  primaryOf,
  sniperOf,
  SPAS12,
  spas12PelletDamage,
  spas12Spread,
  vestDamage,
  scopeSettled,
  updateScope,
} from "../primary";
import { bombMapOf, bombsiteIn, gameMapOf, spawnY, type BombMapId } from "./maps";
import {
  BOMB_RULES,
  defuseTime,
  gunInReach,
  SLOT_COUNT,
  groupOfSlot,
  teamOfGroup,
  type BombInput,
  type BombMatchState,
  type BombPlayer,
  type Group,
  type RoundEndReason,
  type Team,
} from "./rules";
import type { Primary } from "../primary";
import type { SkinnableGun } from "../weapon-skins";

export type BombCombatPose = {
  x: number;
  y: number;
  z: number;
  crouched?: boolean;
  stance?: number;
};
export type BombTargetPose = (shooter: number, target: number) => BombCombatPose | undefined;
export const teamOf = (state: Pick<BombMatchState, "half">, p: Pick<BombPlayer, "group">): Team =>
  teamOfGroup(p.group, state.half);
/**
 * The group a joining human takes: the one with fewer humans, and on a tie (the first player in
 * a room) a coin flip, so a lone player is not always on the Police side first.
 */
export function joinGroup(
  state: Pick<BombMatchState, "players">,
  random: () => number = Math.random,
): Group {
  const humansOn = (group: Group) =>
    state.players.filter((p) => !p.bot && p.group === group).length;
  const alpha = humansOn("alpha"),
    bravo = humansOn("bravo");
  if (alpha !== bravo) return alpha < bravo ? "alpha" : "bravo";
  return random() < 0.5 ? "alpha" : "bravo";
}
const alive = (p: BombPlayer) => p.hp > 0;
const lcg = (s: number) => (Math.imul(s, 1664525) + 1013904223) >>> 0;

/** Strict input check: the shared FPS input plus an optional boolean `use`. */
export function validateBombInput(raw: unknown): BombInput | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { use, ...rest } = raw as Record<string, unknown>;
  if (use !== undefined && typeof use !== "boolean") return null;
  const input = validateInput(rest);
  if (!input) return null;
  return use ? { ...input, use: true } : input;
}

/** Free per-round Practice equipment; no wallet or economy. */
export function equipDefuseKit(state: BombMatchState, slot: number, now: number): boolean {
  const player = state.players[slot];
  if (
    !Number.isFinite(now) ||
    state.phase !== "freeze" ||
    now >= state.phaseEndsAt ||
    !player ||
    player.bot ||
    player.hp <= 0 ||
    teamOf(state, player) !== "police"
  )
    return false;
  player.defuseKit = true;
  return true;
}

const spawnOf = (state: BombMatchState, p: BombPlayer) => bombSpawnOf(state, p);

function freshPlayer(state: BombMatchState, base: BombPlayer): BombPlayer {
  const s = spawnOf(state, base);
  // The bought primary carries over to every round (practice: no economy), with fresh ammunition.
  const stats = primaryStats(base);
  return {
    id: base.id,
    slot: base.slot,
    group: base.group,
    name: base.name,
    // Who the player is stays through the rounds: their picture and their cosmetics (owner,
    // 2026-12-02: "i died new round no skins is working").
    ...(base.avatar ? { avatar: base.avatar } : {}),
    ...(base.skin ? { skin: base.skin } : {}),
    ...(base.wskins ? { wskins: base.wskins } : {}),
    bot: base.bot,
    kills: base.kills,
    headshots: base.headshots,
    deaths: base.deaths,
    assists: base.assists,
    lastSeq: base.lastSeq,
    x: s.x,
    y: spawnY(s),
    z: s.z,
    yaw: s.yaw,
    pitch: 0,
    hp: 100,
    armor: 100,
    ammo: stats.magazine,
    reserve: stats.reserve,
    ...(primaryOf(base) !== "rifle" ? { primary: primaryOf(base) } : {}),
    weapon: "rifle",
    reloadUntil: 0,
    lastShotAt: -1e12,
    damageTo: {},
    // One HE, one smoke and one incendiary every round.
    grenades: fullInventory(),
    // A bought Desert Eagle is kept through rounds too, refilled.
    ...(base.sidearm ? fresh(giveDeagle) : {}),
  };
}

/** The fields a giver sets on an empty object (spread into a fresh player). */
function fresh(give: (p: object) => void) {
  const o = {};
  give(o);
  return o;
}

/**
 * A new practice match: ten slots (bots until humans take them), waiting in warm-up until the
 * room starts it. `ids`/`names`/`bots` are per slot.
 */
export function createBombMatch(
  slots: { id: string; name: string; bot: boolean }[],
  now: number,
  seed = crypto.getRandomValues(new Uint32Array(1))[0]!,
  mapId: BombMapId = "sandgate",
): BombMatchState {
  if (slots.length !== SLOT_COUNT || !Number.isFinite(now)) throw new Error("Invalid bomb match");
  const state: BombMatchState = {
    v: 1,
    mode: "bomb",
    mapId,
    phase: "warmup",
    phaseEndsAt: 0,
    round: 1,
    half: 1,
    score: { alpha: 0, bravo: 0 },
    players: [],
    bomb: { state: "carried", carrier: BOMB_RULES.teamSize },
    roundEndsAt: 0,
    winner: null,
    tick: 0,
    events: [],
    server: { lastStepAt: now, spreadSeed: seed, rng: lcg(seed ^ 0x9e3779b9) },
  };
  state.players = slots.map((s, slot) =>
    freshPlayer(state, {
      id: s.id,
      slot,
      group: groupOfSlot(slot),
      name: s.name,
      bot: s.bot,
      kills: 0,
      headshots: 0,
      deaths: 0,
      assists: 0,
      lastSeq: -1,
    } as BombPlayer),
  );
  return state;
}

/** Fresh round: everyone respawns with full health, armour and ammunition; a new bomb carrier. */
function startRound(state: BombMatchState, now: number) {
  state.players = state.players.map((p) => freshPlayer(state, p));
  // Last round's clouds, fires and grenades in the air are gone.
  state.grenades = emptyGrenadeWorld(state.grenades?.next ?? 1);
  delete state.server!.burns;
  // Last round's guns on the floor are gone (each player starts with their own again).
  state.guns = [];
  const terrorists = state.players.filter((p) => teamOf(state, p) === "terrorist");
  const humans = terrorists.filter((p) => !p.bot);
  const carriers = humans.length ? humans : terrorists;
  state.server!.rng = lcg(state.server!.rng);
  const carrier = carriers[state.server!.rng % carriers.length]!;
  state.bomb = { state: "carried", carrier: carrier.slot };
  state.phase = "freeze";
  state.phaseEndsAt = now + BOMB_RULES.freezeMs;
  state.roundEndsAt = state.phaseEndsAt + BOMB_RULES.roundMs;
  state.events.push({ type: "round-start", text: `Round ${state.round}`, slot: carrier.slot });
}

export function startBombMatch(state: BombMatchState, now: number): BombMatchState {
  if (state.phase !== "warmup") return state;
  state.server!.lastStepAt = now;
  startRound(state, now);
  return state;
}

/**
 * A frozen match goes on (workers/fps/lifecycle.ts: its last player left, and someone joined
 * within the window). Nothing stepped while it was frozen, but its clocks are wall-clock times:
 * the round in play is replayed from the spawns with the score standing (as a restarted 1v1
 * replays its round), and a break between rounds or halves simply ends at the next step.
 */
export function resumeBombMatch(state: BombMatchState, now: number): BombMatchState {
  if (!Number.isFinite(now) || state.phase === "warmup" || state.phase === "completed")
    return state;
  state.server!.lastStepAt = now;
  if (state.phase === "freeze" || state.phase === "live") startRound(state, now);
  return state;
}

/** Swap a slot controller; during freeze, let a human take the bomb from a bot. */
export function assignSlot(
  state: BombMatchState,
  slot: number,
  who: { id: string; name: string; bot: boolean; avatar?: string },
) {
  const p = state.players[slot];
  if (!p) throw new Error("No such slot");
  p.id = who.id;
  p.name = who.name;
  p.bot = who.bot;
  if (who.bot || !who.avatar) delete p.avatar;
  else p.avatar = who.avatar;
  // A skin belongs to the human: a bot taking the slot back is drawn in the default.
  if (who.bot) {
    delete p.skin;
    delete p.wskins;
  }
  // Fresh input sequence for the new controller; stats stay with the slot for this match.
  p.lastSeq = -1;
  // Bots play the side rifle: a bot taking over a human's slot hands back a bought AWP or MP5.
  if (who.bot && primaryOf(p) !== "rifle") applyPurchase(p, "rifle", primaryStats({}));
  // A joining player should not miss the first round's bomb assignment. Never teleport a
  // carried/planted bomb once play is live, or take it away from another human.
  if (
    state.phase === "freeze" &&
    state.bomb.state === "carried" &&
    state.players[state.bomb.carrier]?.bot
  ) {
    const human = state.players.find(
      (candidate) => !candidate.bot && alive(candidate) && teamOf(state, candidate) === "terrorist",
    );
    if (human) state.bomb = { state: "carried", carrier: human.slot };
  }
}

function endRound(state: BombMatchState, winner: Team, reason: RoundEndReason, now: number) {
  // The round freezes physics below. Release objective crouching before that freeze,
  // without advancing movement twice or expanding a living operator into a ceiling.
  for (const p of state.players)
    if (
      alive(p) &&
      p.crouched &&
      !p.airCrouchOffset &&
      !isMovementBlocked(p.x, p.y, p.z, false, gameMapOf(state))
    )
      p.crouched = false;
  const group = state.players.find((p) => teamOf(state, p) === winner)!.group;
  state.score[group]++;
  state.lastRound = { round: state.round, winner, group, reason };
  state.events.push({ type: "round-end", text: `${winner} win round ${state.round} (${reason})` });
  const total = state.score.alpha + state.score.bravo;
  if (state.score[group] >= BOMB_RULES.winRounds) {
    state.phase = "completed";
    state.winner = group;
    state.phaseEndsAt = 0;
  } else if (total === BOMB_RULES.roundsPerHalf && state.half === 1) {
    state.phase = "halftime";
    state.firstHalf = { ...state.score };
    state.phaseEndsAt = now + BOMB_RULES.halftimeMs;
    state.events.push({ type: "halftime", text: "Halftime · teams switch sides" });
  } else {
    state.phase = "round-end";
    state.phaseEndsAt = now + BOMB_RULES.roundEndMs;
  }
}

/** The shared Karambit reach, fan, draw time, cooldown and armour rules, against enemies only. */
function melee(
  state: BombMatchState,
  attacker: BombPlayer,
  start: BombCombatPose,
  input: BombInput,
  now: number,
  poses: Map<number, BombCombatPose>,
  targetPose?: BombTargetPose,
) {
  const attack = input.alt ? "stab" : "slash";
  const spec = KNIFE[attack];
  if (now < (attacker.weaponReadyAt ?? 0) || now < (attacker.nextAttackAt ?? 0)) return;
  attacker.nextAttackAt = now + spec.cooldownMs;
  const origin = { x: start.x, y: start.y + eyeHeight(start), z: start.z };
  state.events.push({
    type: "shot",
    slot: attacker.slot,
    text: `knife ${attack}`,
    weapon: "knife",
    attack,
    audio: { kind: "knife", position: origin },
  });
  let best: {
    victim: BombPlayer;
    pose: BombCombatPose;
    zone: HitZone;
    distance: number;
    direction: Vector;
  } | null = null;
  for (const [dyaw, dpitch] of spec.fan) {
    const yaw = input.yaw + dyaw,
      pitch = input.pitch + dpitch;
    const direction = {
      x: -Math.sin(yaw) * Math.cos(pitch),
      y: Math.sin(pitch),
      z: -Math.cos(yaw) * Math.cos(pitch),
    };
    const wall = traceWorld(origin, direction, spec.range, gameMapOf(state))?.distance ?? Infinity;
    for (const victim of state.players) {
      if (
        victim.slot === attacker.slot ||
        !alive(victim) ||
        teamOf(state, victim) === teamOf(state, attacker)
      )
        continue;
      const pose = targetPose?.(attacker.slot, victim.slot) ?? poses.get(victim.slot)!;
      for (const [zone, volume] of Object.entries(combatVolumes(pose))) {
        const distance = rayBox(origin, direction, volume.center, volume.size);
        if (distance <= spec.range && distance < wall && (!best || distance < best.distance))
          best = { victim, pose, zone: zone as HitZone, distance, direction };
      }
    }
  }
  if (!best) return;
  const { victim, pose, zone, distance, direction } = best;
  const damage = knifeDamage(victim, attack, isBackstab(start, { ...pose, yaw: victim.yaw }));
  (attacker.damageTo ??= {})[victim.slot] =
    (attacker.damageTo[victim.slot] ?? 0) + Math.min(victim.hp, damage);
  victim.hp = Math.max(0, victim.hp - damage);
  state.events.push({
    type: "hit",
    slot: attacker.slot,
    victim: victim.slot,
    zone,
    damage,
    weapon: "knife",
    attack,
    text: `Knife ${attack}`,
    direction,
    point: {
      x: origin.x + direction.x * distance,
      y: origin.y + direction.y * distance,
      z: origin.z + direction.z * distance,
    },
  });
  if (victim.hp === 0) kill(state, victim, attacker, false, now, undefined, { weapon: "knife" });
}

/** One rifle shot, resolved against every living enemy (no friendly fire), nearest hit wins. */
function shoot(
  state: BombMatchState,
  shooter: BombPlayer,
  start: { x: number; y: number; z: number; crouched: boolean },
  input: BombInput,
  now: number,
  poses: Map<number, { x: number; y: number; z: number; crouched: boolean }>,
  targetPose?: BombTargetPose,
) {
  const deagle = shooter.weapon === "sidearm" && shooter.sidearm === "deagle";
  const primary = deagle ? null : primaryOf(shooter);
  const awp = primary === "awp";
  const mp5 = primary === "mp5";
  const hunting = primary === "hunting";
  const spas = primary === "spas12";
  const sniper = primary ? sniperOf(primary) : null;
  // The trigger pulled during the SPAS-12's reload with shells in the tube: it fires (CS).
  if (spas) breakShellReload(shooter);
  const gun = drawnGun(shooter);
  if (
    shooter.reloadUntil ||
    !gun.ammo ||
    now - shooter.lastShotAt <
      (deagle
        ? DEAGLE.cycleMs
        : sniper
          ? sniper.cycleMs
          : mp5
            ? MP5.cycleMs
            : spas
              ? SPAS12.cycleMs
              : 100) ||
    // Bolt actions and the semi-automatic Deagle: one shot per trigger press.
    ((sniper || deagle) && shooter.triggerHeld)
  )
    return;
  const server = state.server!;
  const moved = Math.hypot(input.forward, input.strafe) > 0.1,
    airborne = (shooter.velocityY ?? 0) !== 0;
  const spread = sniper
    ? awpSpread(
        {
          scoped: scopeSettled(shooter, now),
          speedFraction: awpSpeedFraction(input, shooter, sniper),
          airborne,
          crouched: !!shooter.crouched,
        },
        sniper,
      )
    : deagle
      ? deagleSpread((shooter.sprayCount ?? 0) + 1, moved, airborne, !!shooter.crouched)
      : mp5
        ? mp5Spread((shooter.sprayCount ?? 0) + 1, moved, airborne, !!shooter.crouched)
        : spas
          ? spas12Spread(moved, airborne, !!shooter.crouched)
          : 0.0015 *
            combatSpread((shooter.sprayCount ?? 0) + 1, moved, airborne, !!shooter.crouched);
  if (sniper) {
    // The zoom drops with the shot; it resumes after the bolt cycle if still held.
    delete shooter.scoped;
    delete shooter.scopedAt;
  }
  gun.take();
  shooter.lastShotAt = mp5
    ? mp5ShotAt(shooter.lastShotAt, now, TICK_MS)
    : spas
      ? mp5ShotAt(shooter.lastShotAt, now, TICK_MS, SPAS12.cycleMs)
      : now;
  const hash = (server.spreadSeed = lcg(server.spreadSeed));
  const yaw = input.yaw + (shooter.recoilYaw ?? 0) + ((hash % 1001) / 500 - 1) * spread;
  const pitch =
    input.pitch + (shooter.recoilPitch ?? 0) + (((hash >>> 10) % 1001) / 500 - 1) * spread;
  const aim = {
    x: -Math.sin(yaw) * Math.cos(pitch),
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * Math.cos(pitch),
  };
  const rays = spas ? pelletDirections(aim, SPAS12.pellets, hash) : [aim];
  const origin = { x: start.x, y: start.y + eyeHeight(start), z: start.z };
  const fired = primary && primary !== "rifle" ? { primary } : {};
  state.events.push({
    type: "shot",
    slot: shooter.slot,
    text: deagle
      ? "Desert Eagle fired"
      : awp
        ? "AWP fired"
        : mp5
          ? "MP5 fired"
          : hunting
            ? "Hunting Rifle fired"
            : spas
              ? "SPAS-12 fired"
              : "rifle fired",
    ...fired,
    ...(deagle ? { weapon: "sidearm" as const } : {}),
    audio: { kind: "shot", position: origin },
  });
  if (!sniper) advanceCombatRecoil(shooter);
  const team = teamOf(state, shooter);
  // Each ray (one, or a pellet each) hits the nearest living enemy in front of a wall; a
  // shotgun's pellets on one enemy land together as one hit.
  const struck = new Map<
    number,
    {
      victim: BombPlayer;
      damage: number;
      head: boolean;
      zone: HitZone;
      distance: number;
      direction: Vector;
    }
  >();
  for (const direction of rays) {
    const worldHit = traceWorld(origin, direction, spas ? SPAS12.rangeM : 120, gameMapOf(state)),
      wall = worldHit?.distance ?? Infinity;
    let best: { victim: BombPlayer; zone: HitZone; distance: number } | null = null;
    for (const victim of state.players) {
      if (victim.slot === shooter.slot || !alive(victim) || teamOf(state, victim) === team)
        continue;
      const pose = targetPose?.(shooter.slot, victim.slot) ?? poses.get(victim.slot)!;
      for (const [zone, volume] of Object.entries(combatVolumes(pose))) {
        const d = rayBox(origin, direction, volume.center, volume.size);
        if (Number.isFinite(d) && d < wall && (!best || d < best.distance))
          best = { victim, zone: zone as HitZone, distance: d };
      }
    }
    if (!best || (spas && best.distance > SPAS12.rangeM)) {
      if (worldHit)
        state.events.push({ type: "impact", slot: shooter.slot, text: "impact", impact: worldHit });
      continue;
    }
    const { victim, zone } = best;
    // (A pellet aimed at a player already down this shot passes on.)
    if (victim.hp <= 0) continue;
    const damage = awp
      ? awpDamage(victim, zone)
      : deagle
        ? vestDamage(victim, zone, DEAGLE)
        : mp5
          ? vestDamage(victim, zone, MP5)
          : hunting
            ? vestDamage(victim, zone, HUNTING)
            : spas
              ? spas12PelletDamage(victim, zone, best.distance)
              : applyVestDamage(victim, team === "police" ? "m4a1s" : "ak47", zone);
    const dealt = Math.min(victim.hp, damage);
    victim.hp = Math.max(0, victim.hp - damage);
    (shooter.damageTo ??= {})[victim.slot] = (shooter.damageTo[victim.slot] ?? 0) + dealt;
    const was = struck.get(victim.slot);
    if (was) {
      was.damage += damage;
      if (zone === "head" && !was.head)
        Object.assign(was, { head: true, zone, distance: best.distance, direction });
    } else
      struck.set(victim.slot, {
        victim,
        damage,
        head: zone === "head",
        zone,
        distance: best.distance,
        direction,
      });
  }
  for (const { victim, damage, head, zone, distance, direction } of struck.values()) {
    const point = {
      x: origin.x + direction.x * distance,
      y: origin.y + direction.y * distance,
      z: origin.z + direction.z * distance,
    };
    state.events.push({
      type: head ? "headshot" : "hit",
      slot: shooter.slot,
      victim: victim.slot,
      zone,
      damage,
      point,
      direction,
      text: head ? "Headshot" : "Hit",
    });
    if (victim.hp === 0)
      kill(state, victim, shooter, head, now, undefined, {
        weapon: deagle ? "sidearm" : "rifle",
        ...fired,
      });
  }
}

function kill(
  state: BombMatchState,
  victim: BombPlayer,
  killer: BombPlayer | null,
  headshot: boolean,
  now: number,
  /** Who to name when there is no killer (the bomb; a player's own grenade). */
  cause = "The bomb",
  source: Pick<import("./rules").BombEvent, "weapon" | "primary" | "nade"> = {},
) {
  victim.dead = true;
  clearGrenadeHandling(victim);
  victim.deaths++;
  if (killer) {
    killer.kills++;
    if (headshot) killer.headshots++;
  }
  for (const p of state.players)
    if (
      p !== killer &&
      p.slot !== victim.slot &&
      (p.damageTo?.[victim.slot] ?? 0) >= BOMB_RULES.assistDamage &&
      teamOf(state, p) !== teamOf(state, victim)
    )
      p.assists++;
  state.events.push({
    type: "kill",
    ...source,
    ...(killer ? { slot: killer.slot } : {}),
    victim: victim.slot,
    headshot,
    text: `${killer?.name ?? cause} killed ${victim.name}`,
    at: now,
  });
  // Their primary falls where they fell (picked up with E, like the battle royale's loot).
  dropGun(state, victim);
  // The carrier drops the bomb where they fell (on the floor under them).
  const b = state.bomb;
  if ((b.state === "carried" || b.state === "planting") && b.carrier === victim.slot) {
    state.bomb = { state: "dropped", x: victim.x, y: victim.y, z: victim.z };
    state.events.push({ type: "bomb-dropped", slot: victim.slot, text: "Bomb dropped" });
  }
  if (b.state === "planted" && b.defuser === victim.slot) {
    delete b.defuser;
    delete b.defuseStartedAt;
    delete b.defuseMs;
  }
}

function explode(state: BombMatchState, now: number) {
  const b = state.bomb;
  if (b.state !== "planted") return;
  state.bomb = { state: "exploded", x: b.x, y: b.y, z: b.z, site: b.site };
  state.events.push({
    type: "bomb-exploded",
    text: "Bomb exploded",
    audio: { kind: "bomb", position: { x: b.x, y: b.y, z: b.z } },
  });
  const { lethal, radius, damage } = BOMB_RULES.explosion;
  const origin = { x: b.x, y: b.y + 0.5, z: b.z };
  for (const p of state.players) {
    if (!alive(p)) continue;
    const target = { x: p.x, y: p.y + 1, z: p.z };
    const dx = target.x - origin.x,
      dy = target.y - origin.y,
      dz = target.z - origin.z,
      d = Math.hypot(dx, dy, dz);
    if (d >= radius) continue;
    // Walls shelter (the blast is traced like a bullet).
    if (d > 0.01 && traceWorld(origin, { x: dx / d, y: dy / d, z: dz / d }, d, gameMapOf(state)))
      continue;
    const hurt = d <= lethal ? damage : (damage * (radius - d)) / (radius - lethal);
    p.hp = Math.max(0, p.hp - hurt);
    if (p.hp === 0) kill(state, p, null, false, now);
  }
  endRound(state, "terrorist", "bomb", now);
}

/**
 * One authoritative tick (TICK_MS). `inputs` is keyed by slot (humans and bots alike); slots
 * without input stand still. Returns the same state.
 */
export function stepBombMatch(
  state: BombMatchState,
  inputs: Partial<Record<number, unknown>>,
  now: number,
  targetPose?: BombTargetPose,
): BombMatchState {
  if (!Number.isFinite(now) || state.phase === "warmup" || state.phase === "completed")
    return state;
  const server = state.server!;
  if (now - server.lastStepAt < TICK_MS - 1e-6) return state;
  server.lastStepAt = now;
  state.tick++;
  state.events = [];
  // ---------------------------------------------------------------- phase clock
  if (state.phase === "halftime" && now >= state.phaseEndsAt) {
    state.half = 2;
    state.round++;
    state.events.push({ type: "second-half", text: "Second half · sides switched" });
    startRound(state, now);
    return state;
  }
  if (state.phase === "round-end" && now >= state.phaseEndsAt) {
    state.round++;
    startRound(state, now);
    return state;
  }
  if (state.phase === "halftime" || state.phase === "round-end") return state;
  if (state.phase === "freeze" && now >= state.phaseEndsAt) {
    state.phase = "live";
    state.events.push({ type: "live", text: "Round live" });
  }
  const live = state.phase === "live";
  const bomb = state.bomb;
  if (live && bomb.state === "planted" && now >= bomb.explodesAt) {
    explode(state, now);
    return state;
  }
  if (live && bomb.state !== "planted" && now >= state.roundEndsAt) {
    endRound(state, "police", "time", now);
    return state;
  }
  // ---------------------------------------------------------------- movement and weapons
  const poses = new Map(
    state.players.map((p) => [p.slot, { x: p.x, y: p.y, z: p.z, crouched: !!p.crouched }]),
  );
  const accepted = new Map<number, BombInput>();
  /** Slots whose use key went down this tick (the gun pickup takes a press, not a hold). */
  const pressed = new Set<number>();
  for (const p of state.players) {
    if (!alive(p)) continue;
    const input = validateBombInput(inputs[p.slot]);
    recoverCombatRecoil(p, now);
    // A switch cancels a reload, so a finishing reload belongs to the drawn gun.
    if (p.reloadUntil && now >= p.reloadUntil) finishGunReloadStage(p);
    if (
      !input ||
      input.seq <= p.lastSeq ||
      (input.round !== undefined && input.round !== state.round)
    ) {
      predictMovement(p, null, TICK_MS, gameMapOf(state));
      continue;
    }
    accepted.set(p.slot, input);
    const use = (server.use ??= {});
    if (input.use && !use[p.slot]?.held) pressed.add(p.slot);
    use[p.slot] = { held: !!input.use, at: now };
    p.lastSeq = input.seq;
    p.yaw = input.yaw;
    p.pitch = input.pitch;
    p.moving = Math.hypot(input.forward, input.strafe) > 0.1;
    p.sprinting = input.sprint;
    // Grenades (4): drawn only when carried; a released grenade leaves the hand first.
    if (input.weapon === "grenade") {
      if ((p.weapon !== "grenade" || input.nade !== p.nade) && !p.reloadUntil)
        equipGrenade(p, input.nade, now);
    } else if (
      p.weapon !== input.weapon &&
      (input.weapon !== "sidearm" || !!p.sidearm) &&
      !grenadeSwitchLocked(p)
    ) {
      clearGrenadeHandling(p);
      p.weapon = input.weapon;
      p.reloadUntil = 0;
      delete p.shellStage;
      p.triggerHeld = false;
      delete p.weaponReadyAt;
      if (p.weapon === "knife") p.weaponReadyAt = now + KNIFE.drawMs;
    }
    const held = drawnGun(p);
    if (
      input.reload &&
      (p.weapon === "rifle" || p.weapon === "sidearm") &&
      !p.reloadUntil &&
      held.reserve > 0 &&
      held.ammo < held.magazine
    )
      startGunReload(p, now);
    // Frozen during freeze time and while planting or defusing (looking around is allowed).
    const b = state.bomb;
    const busy =
      (b.state === "planting" && b.carrier === p.slot) ||
      (b.state === "planted" && b.defuser === p.slot);
    updateScope(p, !!input.scope && !busy, now);
    if (!live || busy) {
      // A defuser kneels (crouched, no movement): the hands reach the bomb on the ground, and a
      // defuser is the smaller target, as in Counter-Strike.
      const defusing = b.state === "planted" && b.defuser === p.slot;
      predictMovement(
        p,
        defusing && live
          ? {
              ...input,
              forward: 0,
              strafe: 0,
              jump: false,
              sprint: false,
              walk: false,
              crouch: true,
            }
          : null,
        TICK_MS,
        gameMapOf(state),
      );
      continue;
    }
    const before = { x: p.x, y: p.y, z: p.z };
    predictMovement(p, input, TICK_MS, gameMapOf(state));
    if (input.walk) p.stepDistance = 0;
    else if (p.y === before.y && !(p.velocityY ?? 0)) {
      p.stepDistance = (p.stepDistance ?? 0) + Math.hypot(p.x - before.x, p.z - before.z);
      const stride = p.crouched ? 1.25 : input.sprint ? 1.9 : 1.6;
      if (p.stepDistance >= stride) {
        p.stepDistance -= stride;
        const floor = traceWorld(
          { x: p.x, y: p.y + 0.15, z: p.z },
          { x: 0, y: -1, z: 0 },
          0.4,
          gameMapOf(state),
        );
        state.events.push({
          type: "step",
          slot: p.slot,
          text: "Footstep",
          audio: {
            kind: "step",
            position: { x: p.x, y: p.y, z: p.z },
            surface: footstepSurface(gameMapOf(state), p, floor),
            soft: !!p.crouched,
          },
        });
      }
    }
  }
  // Everyone alive at the start of the tick fires from where they stood (same temporal basis as
  // the 1v1 step): a lethal shot earlier in the slot order cannot suppress the victim's shot.
  const aliveAtStart = new Set(state.players.filter(alive).map((p) => p.slot));
  // Grenades: hold / release / leave the hand (live rounds only, never while planting or
  // defusing), then the world (flights, blasts, clouds, fire).
  if (live) {
    const b = state.bomb;
    for (const p of state.players) {
      if (p.weapon !== "grenade" || !aliveAtStart.has(p.slot)) continue;
      const input = accepted.get(p.slot);
      const busy =
        (b.state === "planting" && b.carrier === p.slot) ||
        (b.state === "planted" && b.defuser === p.slot);
      const before = poses.get(p.slot)!;
      stepGrenadeHandling(
        p,
        input && !busy ? { fire: input.fire, alt: !!input.alt } : null,
        now,
        (thrower, t) => {
          const world = (state.grenades ??= emptyGrenadeWorld());
          const projectile = launchGrenade(
            world,
            gameMapOf(state),
            p.slot,
            thrower,
            t,
            {
              x: ((thrower.x - before.x) * 1000) / TICK_MS,
              y: thrower.velocityY ?? 0,
              z: ((thrower.z - before.z) * 1000) / TICK_MS,
            },
            now,
          );
          const { sim: _s, floorN: _f, floorAt: _a, restN: _r, ...open } = projectile;
          state.events.push({
            type: "nade-throw",
            slot: p.slot,
            text: "grenade thrown",
            nade: t.type,
            projectile: open,
          });
          return projectile.id;
        },
      );
      if (input) p.triggerHeld = input.fire;
    }
  }
  if (live)
    for (const p of state.players) {
      const input = accepted.get(p.slot);
      if (!input || !aliveAtStart.has(p.slot) || p.weapon === "grenade") continue;
      if ((input.fire || (p.weapon === "knife" && input.alt)) && (!input.sprint || p.crouched)) {
        if (p.weapon === "knife")
          melee(state, p, poses.get(p.slot)!, input, now, poses, targetPose);
        else shoot(state, p, poses.get(p.slot)!, input, now, poses, targetPose);
      }
      p.triggerHeld = input.fire;
    }
  if (live) stepBombGrenades(state, now);
  if (live) objective(state, now);
  if (live) for (const slot of pressed) pickUpGun(state, state.players[slot]!, now);
  if (state.phase !== "live") return state;
  // ---------------------------------------------------------------- round result
  const livingTeam = (team: Team) =>
    state.players.some((p) => alive(p) && teamOf(state, p) === team);
  const planted = state.bomb.state === "planted";
  if (!livingTeam("terrorist") && !planted) endRound(state, "police", "elimination", now);
  else if (!livingTeam("police")) endRound(state, "terrorist", "elimination", now);
  if (state.phase === "live")
    for (const p of state.players)
      if (
        alive(p) &&
        (p.weapon === "rifle" || p.weapon === "sidearm") &&
        drawnGun(p).ammo === 0 &&
        drawnGun(p).reserve > 0 &&
        !p.reloadUntil
      ) {
        startGunReload(p, now);
        updateScope(p, false, now);
      }
  return state;
}

/**
 * Whether `slot` holds the use key: as its last input said, for BOMB_RULES.useGraceMs after it
 * came (a tick without a new input is not the key let go).
 */
function holdsUse(state: BombMatchState, slot: number, now: number) {
  const u = state.server?.use?.[slot];
  return !!u && u.held && now - u.at <= BOMB_RULES.useGraceMs;
}

/** The skin id key of a primary (the rifle is its side's: M4A1-S or AK-47). */
const skinGunOf = (primary: Primary, side: Team): SkinnableGun =>
  primary === "rifle" ? (side === "police" ? "m4" : "ak47") : primary;

/** `p`'s primary laid on the floor under them (its ammunition and skin with it). */
function dropGun(state: BombMatchState, p: BombPlayer) {
  const server = state.server!;
  const primary = primaryOf(p);
  const side = teamOf(state, p);
  const skin = p.wskins?.[skinGunOf(primary, side)];
  const guns = (state.guns ??= []);
  guns.push({
    id: (server.nextGunId = (server.nextGunId ?? 0) + 1),
    primary,
    side,
    ammo: Math.max(0, p.ammo),
    reserve: Math.max(0, p.reserve),
    ...(skin ? { skin } : {}),
    x: p.x,
    y: p.y,
    z: p.z,
    // Lying across the way they faced, a little turned each time (two drops in one spot apart).
    yaw: p.yaw + Math.PI / 2 + ((server.nextGunId * 0.7) % 1) - 0.5,
  });
  if (guns.length > BOMB_RULES.maxGroundGuns)
    guns.splice(0, guns.length - BOMB_RULES.maxGroundGuns);
}

/**
 * E pressed: the nearest gun on the floor in reach, swapped for the player's own primary (left
 * where the taken one lay), with the ammunition it had. The bomb comes first: a carrier inside
 * a bombsite plants and a Police player in reach of the planted bomb defuses instead.
 */
function pickUpGun(state: BombMatchState, p: BombPlayer, now: number) {
  // (Bots keep their own guns: their use key is for the bomb.)
  if (p.bot || !alive(p) || p.weapon === "grenade") return;
  const b = state.bomb;
  const team = teamOf(state, p);
  if ((b.state === "carried" || b.state === "planting") && b.carrier === p.slot) {
    if (bombsiteIn(bombMapOf(state), p.x, p.y, p.z)) return;
  }
  if (
    b.state === "planted" &&
    team === "police" &&
    (b.defuser === p.slot ||
      (Math.hypot(p.x - b.x, p.z - b.z) <= BOMB_RULES.defuseRadius && Math.abs(p.y - b.y) < 1.5))
  )
    return;
  const gun = gunInReach(state.guns, p);
  if (!gun) return;
  const guns = state.guns!;
  guns.splice(guns.indexOf(gun), 1);
  dropGun(state, p);
  const own = guns[guns.length - 1]!;
  // The player's own gun lies where the taken one was.
  own.x = gun.x;
  own.y = gun.y;
  own.z = gun.z;
  own.yaw = gun.yaw;
  applyPurchase(p, gun.primary, { magazine: gun.ammo, reserve: gun.reserve });
  // (applyPurchase leaves the primary unchanged when it already matches with that ammunition.)
  p.ammo = gun.ammo;
  p.reserve = gun.reserve;
  updateScope(p, false, now);
  state.events.push({
    type: "gun-picked",
    slot: p.slot,
    text: `${p.name} picked up ${PRIMARY_NAMES[gun.primary === "rifle" ? (gun.side === "police" ? "m4" : "ak") : gun.primary]}`,
  });
}

const PRIMARY_NAMES = {
  ak: "an AK-47",
  m4: "an M4A1-S",
  awp: "an AWP",
  mp5: "an MP5",
  hunting: "a Hunting Rifle",
  spas12: "a SPAS-12",
} as const;

/** Pickup, planting and defusing (the use key), resolved after combat. */
function objective(state: BombMatchState, now: number) {
  const b = state.bomb;
  if (b.state === "dropped") {
    const candidates = state.players.filter(
      (p) =>
        alive(p) &&
        teamOf(state, p) === "terrorist" &&
        Math.hypot(p.x - b.x, p.z - b.z) <= BOMB_RULES.pickupRadius &&
        Math.abs(p.y - b.y) < 1.2,
    );
    const taker = candidates.find((p) => !p.bot) ?? candidates[0];
    if (taker) {
      state.bomb = { state: "carried", carrier: taker.slot };
      state.events.push({
        type: "bomb-picked",
        slot: taker.slot,
        text: `${taker.name} has the bomb`,
      });
    }
    return;
  }
  if (b.state === "carried" || b.state === "planting") {
    const p = state.players[b.carrier]!;
    const use = holdsUse(state, p.slot, now);
    const grounded = (p.velocityY ?? 0) === 0;
    const site = bombsiteIn(bombMapOf(state), p.x, p.y, p.z);
    if (b.state === "carried") {
      if (use && site && grounded && alive(p)) {
        state.bomb = { state: "planting", carrier: p.slot, site, startedAt: now };
        state.events.push({ type: "plant-start", slot: p.slot, text: "Planting" });
      }
      return;
    }
    if (!use || !alive(p) || site !== b.site) {
      state.bomb = { state: "carried", carrier: p.slot };
      state.events.push({ type: "plant-abort", slot: p.slot, text: "Planting interrupted" });
      return;
    }
    if (now - b.startedAt >= BOMB_RULES.plantMs) {
      state.bomb = {
        state: "planted",
        x: p.x,
        y: p.y,
        z: p.z,
        site: b.site,
        plantedAt: now,
        explodesAt: now + BOMB_RULES.bombMs,
      };
      state.events.push({
        type: "bomb-planted",
        slot: p.slot,
        text: `Bomb planted at ${b.site}`,
        audio: { kind: "bomb", position: { x: p.x, y: p.y, z: p.z } },
      });
    }
    return;
  }
  if (b.state !== "planted") return;
  const inReach = (p: BombPlayer) =>
    alive(p) &&
    teamOf(state, p) === "police" &&
    Math.hypot(p.x - b.x, p.z - b.z) <= BOMB_RULES.defuseRadius &&
    Math.abs(p.y - b.y) < 1.5;
  if (b.defuser !== undefined) {
    const d = state.players[b.defuser]!;
    if (!inReach(d) || !holdsUse(state, d.slot, now)) {
      delete b.defuser;
      delete b.defuseStartedAt;
      delete b.defuseMs;
      state.events.push({ type: "defuse-abort", slot: d.slot, text: "Defuse interrupted" });
    } else if (now - b.defuseStartedAt! >= (b.defuseMs ?? BOMB_RULES.defuseMs)) {
      if (now < b.explodesAt) {
        state.bomb = { state: "defused", x: b.x, y: b.y, z: b.z, site: b.site };
        state.events.push({
          type: "bomb-defused",
          slot: d.slot,
          text: `${d.name} defused the bomb`,
        });
        endRound(state, "police", "defuse", now);
      }
      return;
    } else return;
  }
  // One defuser at a time: the first Police player in reach holding use (lowest slot on ties).
  const next = state.players.find((p) => inReach(p) && holdsUse(state, p.slot, now));
  if (next) {
    b.defuser = next.slot;
    b.defuseStartedAt = now;
    b.defuseMs = defuseTime(next);
    state.events.push({ type: "defuse-start", slot: next.slot, text: `${next.name} is defusing` });
  }
}

/** Living teammates a dead player may spectate (never enemies). */
export function spectateTargets(state: BombMatchState, slot: number): number[] {
  const me = state.players[slot];
  if (!me) return [];
  const team = teamOf(state, me);
  return state.players
    .filter((p) => p.slot !== slot && alive(p) && teamOf(state, p) === team)
    .map((p) => p.slot);
}

export type { Group };

/**
 * Spawn buy (B): swap a slot's primary between the side's rifle, the AWP and the MP5, or buy the
 * Desert Eagle for the sidearm slot (kept through rounds). Allowed during
 * freeze time, and in the first BUY_TIME_MS of the live round within the buy radius of the
 * player's team spawn. Returns true when applied.
 */
/** Spawn point of a player (by group and slot) for the current half. */
export function bombSpawnOf(
  state: Pick<BombMatchState, "half" | "mapId">,
  p: Pick<BombPlayer, "group" | "slot">,
) {
  const spawns = bombMapOf(state).spawns;
  const list = teamOf(state, p) === "police" ? spawns.police : spawns.terrorist;
  return list[p.slot % BOMB_RULES.teamSize]!;
}

/** The Bomb Defusal buy window for a player at server time `now` (also the client's hint). */
export function bombBuyWindow(
  state: Pick<BombMatchState, "half" | "phase" | "roundEndsAt" | "mapId">,
  p: Pick<BombPlayer, "group" | "slot" | "x" | "z" | "hp">,
  now: number,
): BuyWindow {
  const s = bombSpawnOf(state, p);
  return {
    preRound: state.phase === "freeze",
    live: state.phase === "live",
    sinceLiveMs: now - (state.roundEndsAt - BOMB_RULES.roundMs),
    fromSpawn: Math.hypot(p.x - s.x, p.z - s.z),
    alive: p.hp > 0,
  };
}

export function buyBombPrimary(
  state: BombMatchState,
  slot: number,
  item: BuyItem,
  now: number,
): boolean {
  const p = state.players[slot];
  if (!p || (state.phase !== "freeze" && state.phase !== "live")) return false;
  if (!buyWindowOpen(bombBuyWindow(state, p, now))) return false;
  // The Desert Eagle (owner, 2026-11-09: bought at the B station in 5v5) for the sidearm slot.
  if (item === "deagle") return applySidearmPurchase(p);
  return applyPurchase(p, item, primaryStats(item === "rifle" ? {} : { primary: item }));
}

/**
 * Bomb Defusal's grenades this tick: flights and detonations, the HE blast's damage and the fire's
 * burn. Teammates are never hurt (this mode has no friendly fire); the thrower can hurt
 * themselves, as in CS. Kills and assists credit the thrower.
 */
function stepBombGrenades(state: BombMatchState, now: number) {
  const world = state.grenades;
  if (!world) return;
  const hurt = (
    ownerSlot: number,
    victim: BombPlayer,
    damage: number,
    from: Vector,
    nade: "he" | "fire",
  ) => {
    if (damage <= 0 || !alive(victim)) return;
    const owner = state.players[ownerSlot];
    const self = !owner || owner.slot === victim.slot;
    if (!self && teamOf(state, owner) === teamOf(state, victim)) return;
    const dealt = Math.min(victim.hp, damage);
    victim.hp = Math.max(0, victim.hp - damage);
    if (owner && !self)
      (owner.damageTo ??= {})[victim.slot] = (owner.damageTo[victim.slot] ?? 0) + dealt;
    const chest = { x: victim.x, y: victim.y + eyeHeight(victim) - 0.55, z: victim.z };
    const dx = chest.x - from.x,
      dy = chest.y - from.y,
      dz = chest.z - from.z,
      length = Math.hypot(dx, dy, dz) || 1;
    state.events.push({
      type: "hit",
      slot: ownerSlot,
      victim: victim.slot,
      zone: "chest",
      damage,
      nade,
      point: chest,
      direction: { x: dx / length, y: dy / length, z: dz / length },
      text: nade === "he" ? "HE damage" : "Fire damage",
    });
    if (victim.hp === 0)
      kill(
        state,
        victim,
        self ? null : owner,
        false,
        now,
        nade === "he" ? "An HE grenade" : "Fire",
        { nade },
      );
  };
  for (const det of stepGrenadeWorld(world, gameMapOf(state), now)) {
    state.events.push({
      type: "nade-detonate",
      slot: det.owner,
      text: det.type + " detonated",
      nade: det.type,
      detonation: det,
    });
    if (det.type !== "he") continue;
    const center = { x: det.x, y: det.y + 0.1, z: det.z };
    for (const victim of state.players) {
      if (!alive(victim)) continue;
      const raw = heRawDamage(center, victim, gameMapOf(state));
      if (raw <= 0) continue;
      const owner = state.players[det.owner];
      // Teammates are spared before the vest is touched.
      if (owner && owner.slot !== victim.slot && teamOf(state, owner) === teamOf(state, victim))
        continue;
      hurt(det.owner, victim, heVestDamage(raw, victim), center, "he");
    }
  }
  const server = state.server!;
  if (!world.fires.length && !server.burns) return;
  const burns = (server.burns ??= {});
  for (const victim of state.players) {
    if (!alive(victim)) continue;
    const r = burnStep(victim, burns[victim.slot], world.fires, now);
    if (r.burn) burns[victim.slot] = r.burn;
    else delete burns[victim.slot];
    if (r.damage > 0)
      hurt(r.owner, victim, r.damage, { x: victim.x, y: victim.y, z: victim.z }, "fire");
  }
}
