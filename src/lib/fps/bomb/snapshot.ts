import { teamOf, spectateTargets } from "./match";
import { gameMapOf, type BombMapId } from "./maps";
import type { GameMap } from "../maps/types";
import {
  BOMB_RULES,
  type BombEvent,
  type BombMatchState,
  type BombPlayer,
  type Team,
} from "./rules";
import { canSee } from "./visibility";
import { revealsBody, type ViewerMotion } from "../visibility";
import { REMOTE_DELAY_MS } from "../network";
import { eyeHeight } from "../map";
import { hearingRange, distanceGain, soundOccluded } from "../spatial-audio";
import { publicGrenadeWorld, type PublicGrenadeWorld } from "../grenades/world";
import { throwKindOf, type GrenadeType, type ThrowKind } from "../grenades/rules";
import { spectatorPov, type SpectatorPov } from "./spectator";
import { drawnGun } from "../simulation";

/** An enemy stays revealed this long after the last frame in sight (no silhouette popping). */
export const BOMB_REVEAL_HOLD_MS = 200;

/** What one recipient may know about one player. */
export type PublicPlayer = Pick<
  BombPlayer,
  "slot" | "group" | "name" | "bot" | "kills" | "deaths" | "assists" | "headshots" | "primary"
> & {
  userId?: string;
  avatar?: string;
  /** The character skin (character-skins.ts); absent: the default. Cosmetic only. */
  skin?: import("../character-skins").CharacterSkinId;
  /** Weapon skins per gun (weapon-skins.ts); absent: none. Cosmetic only. */
  wskins?: Partial<
    Record<import("../weapon-skins").SkinnableGun, import("../weapon-skins").WeaponSkinId>
  >;
  team: Team;
  alive: boolean;
  /** Pose: present for teammates always, for enemies only while revealed. */
  pose?: Pick<BombPlayer, "x" | "y" | "z" | "yaw" | "pitch" | "crouched" | "velocityY" | "moving">;
  /** Teammates only (and yourself): health, armour, ammunition. */
  hp?: number;
  armor?: number;
  ammo?: number;
  reserve?: number;
  reloading?: boolean;
  /** Teammates only: carries the bomb. */
  carrier?: boolean;
  /** With the pose: a grenade in the hand, and its wind-up while the pin is out. */
  nade?: GrenadeType;
  nadeHold?: ThrowKind;
  weapon?: BombPlayer["weapon"];
};

export type BombView = {
  v: 1;
  type: "bomb-snapshot";
  /** The match's map (the client mounts this map; a new match in the room may draw another). */
  mapId: BombMapId;
  serverNow: number;
  you: number;
  /** The recipient's own full state (prediction, recoil, ammunition). Never another player's. */
  self: Omit<BombPlayer, "damageTo">;
  /** Dead recipients: the living teammate whose view is shown (null: no living teammates). */
  spectating: number | null;
  pov?: SpectatorPov;
  spectateTargets: number[];
  phase: BombMatchState["phase"];
  phaseEndsAt: number;
  roundEndsAt: number;
  round: number;
  half: 1 | 2;
  score: BombMatchState["score"];
  firstHalf?: BombMatchState["firstHalf"];
  lastRound?: BombMatchState["lastRound"];
  winner: BombMatchState["winner"];
  players: PublicPlayer[];
  /** Grenades in flight, smoke clouds and fires: public (everyone sees a grenade in the air). */
  grenades?: PublicGrenadeWorld;
  /** Primaries on the floor (dead players' guns), picked up with E. */
  guns?: import("./rules").GroundGun[];
  bomb:
    | { state: "carried" | "planting"; carrier?: number; plantStartedAt?: number }
    | { state: "dropped"; x?: number; y?: number; z?: number }
    | {
        state: "planted";
        site: "A" | "B";
        explodesAt: number;
        x?: number;
        y?: number;
        z?: number;
        defuser?: number;
        defuseStartedAt?: number;
        defuseMs?: number;
      }
    | { state: "defused" | "exploded"; site: "A" | "B"; x: number; y: number; z: number };
  events: Array<
    | (BombEvent & { slot?: number })
    | {
        type: "sound";
        id?: number;
        kind: string;
        bearing: number;
        gain: number;
        worldBearing?: number;
        distance?: number;
        occluded?: boolean;
        surface?: import("../footstep-surfaces").FootstepSurface;
        soft?: boolean;
        at?: number;
        /** An AWP report (the sound itself gives the weapon away, as in CS; never a position). */
        awp?: true;
        /** An MP5 or Desert Eagle report (likewise heard for what it is). */
        gun?: "mp5" | "deagle" | "hunting" | "spas12";
      }
  >;
};

/** Per-recipient reveal memory (last time each enemy was in sight). */
export class BombReveal {
  private seenAt = new Map<string, number>();
  /** Each pair's last answer and when (the aim analysis reads what was sent: `last`). */
  private answers = new Map<string, { at: number; visible: boolean }>();
  private motion = new Map<number, { x: number; z: number; at: number; velocity: ViewerMotion }>();
  visible(
    viewer: number,
    viewerBody: BombPlayer,
    target: BombPlayer,
    now: number,
    smoke?: BombMatchState["grenades"],
    aheadMs = REMOTE_DELAY_MS,
    map: GameMap = gameMapOf({}),
  ) {
    const k = `${viewer}:${target.slot}`;
    let sample = this.motion.get(viewer);
    if (!sample || sample.at !== now) {
      const dt = sample ? now - sample.at : 0;
      const velocity = {
        vx: dt > 0 && dt < 250 ? (viewerBody.x - sample!.x) / dt : 0,
        vz: dt > 0 && dt < 250 ? (viewerBody.z - sample!.z) / dt : 0,
        aheadMs,
      };
      sample = { x: viewerBody.x, z: viewerBody.z, at: now, velocity };
      this.motion.set(viewer, sample);
    }
    let visible = true;
    if (revealsBody(map, viewerBody, target, smoke, { ...sample.velocity, aheadMs }))
      this.seenAt.set(k, now);
    else visible = now - (this.seenAt.get(k) ?? -Infinity) <= BOMB_REVEAL_HOLD_MS;
    const answer = this.answers.get(k);
    if (answer) {
      answer.at = now;
      answer.visible = visible;
    } else this.answers.set(k, { at: now, visible });
    return visible;
  }
  /**
   * Whether `target` was in the last view sent to `viewer`, if that view is at most `maxAgeMs`
   * old (undefined otherwise). The anti-cheat aim analysis uses this instead of tracing the
   * pair again: what the client was sent is what an honest client could know.
   */
  last(viewer: number, target: number, now: number, maxAgeMs = 100): boolean | undefined {
    const a = this.answers.get(`${viewer}:${target}`);
    return a && now - a.at <= maxAgeMs ? a.visible : undefined;
  }
  forget(slot: number) {
    this.motion.delete(slot);
    for (const k of [...this.seenAt.keys()])
      if (k.startsWith(`${slot}:`) || k.endsWith(`:${slot}`)) this.seenAt.delete(k);
    for (const k of [...this.answers.keys()])
      if (k.startsWith(`${slot}:`) || k.endsWith(`:${slot}`)) this.answers.delete(k);
  }
}

/** The dead player's spectate target, validated: a living teammate, else the first one, else null. */
export function resolveSpectate(state: BombMatchState, slot: number, wanted: number | null) {
  const me = state.players[slot]!;
  if (me.hp > 0) return null;
  const targets = spectateTargets(state, slot);
  if (wanted !== null && targets.includes(wanted)) return wanted;
  return targets[0] ?? null;
}

const bearing = (from: { x: number; z: number; yaw: number }, to: { x: number; z: number }) =>
  Math.atan2(
    Math.sin(Math.atan2(-(to.x - from.x), -(to.z - from.z)) - from.yaw),
    Math.cos(Math.atan2(-(to.x - from.x), -(to.z - from.z)) - from.yaw),
  );

/**
 * Everything one recipient is allowed to know this tick. Enemy poses and positions only while
 * visible (to the recipient, or to the teammate a dead recipient spectates); enemy sounds as a
 * bearing and gain only; the bomb's position to Police only once seen.
 */
export function bombViewFor(
  state: BombMatchState,
  slot: number,
  wantedSpectate: number | null,
  reveal: BombReveal,
  now: number,
  revealAheadMs = REMOTE_DELAY_MS,
): BombView {
  const me = state.players[slot]!;
  const team = teamOf(state, me);
  const spectating = resolveSpectate(state, slot, wantedSpectate);
  const eyes = me.hp > 0 ? me : spectating !== null ? state.players[spectating]! : null;
  const live = state.phase === "live";
  const players: PublicPlayer[] = state.players.map((p) => {
    const mate = teamOf(state, p) === team;
    const base: PublicPlayer = {
      slot: p.slot,
      group: p.group,
      name: p.name,
      ...(!p.bot ? { userId: p.id } : {}),
      ...(p.avatar ? { avatar: p.avatar } : {}),
      ...(p.skin ? { skin: p.skin } : {}),
      ...(p.wskins ? { wskins: p.wskins } : {}),
      bot: p.bot,
      kills: p.kills,
      deaths: p.deaths,
      assists: p.assists,
      headshots: p.headshots,
      // The primary is visible on the operator (and on the scoreboard), so everyone may know it.
      ...(p.primary ? { primary: p.primary } : {}),
      team: teamOf(state, p),
      alive: p.hp > 0,
    };
    const pose = {
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      pitch: p.pitch,
      crouched: !!p.crouched,
      velocityY: p.velocityY ?? 0,
      moving: !!p.moving,
    };
    // What the operator visibly holds (sent only with the pose).
    const held =
      p.weapon === "grenade" && p.nade
        ? {
            nade: p.nade,
            ...(p.nadeHold ? { nadeHold: throwKindOf(p.nadeHold.mask) } : {}),
          }
        : { weapon: p.weapon };
    if (mate) {
      const b = state.bomb;
      return {
        ...base,
        pose,
        hp: p.hp,
        armor: p.armor ?? 0,
        // The drawn gun's rounds (the sidearm keeps its own).
        ammo: drawnGun(p).ammo,
        reserve: drawnGun(p).reserve,
        reloading: !!p.reloadUntil,
        ...held,
        ...(team === "terrorist" &&
        (b.state === "carried" || b.state === "planting") &&
        b.carrier === p.slot
          ? { carrier: true }
          : {}),
      };
    }
    // Enemies: freeze time and round end show everyone (spawns are public); live rounds only what
    // the recipient's eyes see.
    const shown =
      p.hp > 0 &&
      (!live ||
        (eyes !== null &&
          reveal.visible(
            eyes.slot,
            eyes,
            p,
            now,
            state.grenades,
            revealAheadMs,
            gameMapOf(state),
          )));
    return shown ? { ...base, pose, ...held } : base;
  });
  // ---------------------------------------------------------------- bomb
  const b = state.bomb;
  const seesPoint = (pt: { x: number; y: number; z: number }) =>
    !!eyes &&
    canSee(
      gameMapOf(state),
      eyes,
      { x: pt.x, y: pt.y - 1.0, z: pt.z, crouched: true },
      state.grenades,
    );
  let bomb: BombView["bomb"];
  if (b.state === "carried" || b.state === "planting")
    bomb =
      team === "terrorist"
        ? {
            state: b.state,
            carrier: b.carrier,
            ...(b.state === "planting" ? { plantStartedAt: b.startedAt } : {}),
          }
        : { state: b.state };
  else if (b.state === "dropped")
    bomb = team === "terrorist" || seesPoint(b) ? { ...b } : { state: "dropped" };
  else if (b.state === "planted")
    bomb = {
      state: "planted",
      site: b.site,
      explodesAt: b.explodesAt,
      ...(team === "terrorist" || seesPoint(b) ? { x: b.x, y: b.y, z: b.z } : {}),
      ...(b.defuser !== undefined && (team === "police" || players[b.defuser]?.pose)
        ? {
            defuser: b.defuser,
            defuseStartedAt: b.defuseStartedAt!,
            defuseMs: b.defuseMs ?? BOMB_RULES.defuseMs,
          }
        : {}),
    };
  else bomb = { ...b };
  // ---------------------------------------------------------------- events
  const events: BombView["events"] = [];
  for (const e of state.events) {
    const actor = e.slot !== undefined ? state.players[e.slot] : undefined;
    const friendly = !actor || teamOf(state, actor) === team;
    const publicEvent = [
      "kill",
      "round-start",
      "round-end",
      "live",
      "halftime",
      "second-half",
      "bomb-planted",
      "bomb-defused",
      "bomb-exploded",
      "nade-throw",
      "nade-detonate",
    ].includes(e.type);
    if (friendly || (actor && players[actor.slot]?.pose)) {
      events.push(
        eyes && e.audio?.position
          ? {
              ...e,
              audio: {
                ...e.audio,
                occluded: soundOccluded(
                  gameMapOf(state),
                  { x: eyes.x, y: eyes.y + eyeHeight(eyes), z: eyes.z },
                  e.audio.position,
                ),
              },
            }
          : e,
      );
      continue;
    }
    if (publicEvent) {
      // Public, but never an enemy position.
      const { point: _p, direction: _d, impact: _i, audio: _a, ...rest } = e;
      events.push(rest);
      if (e.type !== "bomb-planted" && e.type !== "bomb-exploded") continue;
    }
    // Hits on the recipient's team are shown (damage direction), without the shooter's position.
    if ((e.type === "hit" || e.type === "headshot") && e.victim !== undefined) {
      const victim = state.players[e.victim]!;
      if (teamOf(state, victim) === team) {
        const { point: _p, ...rest } = e;
        events.push(rest);
        continue;
      }
    }
    // Enemy sounds within earshot: a bearing and gain only.
    const pos = e.audio?.position;
    if (pos && eyes) {
      const range = hearingRange(
        e.audio!.kind,
        e.primary === "awp",
        !!actor && teamOf(state, actor) === "police" && !e.primary && e.weapon !== "sidearm",
      );
      const d = Math.hypot(pos.x - eyes.x, pos.z - eyes.z);
      const blocked = soundOccluded(
        gameMapOf(state),
        { x: eyes.x, y: eyes.y + eyeHeight(eyes), z: eyes.z },
        pos,
      );
      if (d < range)
        events.push({
          type: "sound",
          ...(e.id !== undefined ? { id: e.id } : {}),
          kind: e.audio!.kind,
          bearing: +bearing(eyes, pos).toFixed(2),
          worldBearing:
            (Math.round((Math.atan2(pos.x - eyes.x, -(pos.z - eyes.z)) * 16) / Math.PI) * Math.PI) /
            16,
          distance: Math.round(d / 2) * 2,
          occluded: blocked,
          gain: +distanceGain(d, range, blocked).toFixed(3),
          ...(e.audio?.surface ? { surface: e.audio.surface } : {}),
          ...(e.audio?.soft ? { soft: true } : {}),
          ...(e.at !== undefined ? { at: e.at } : {}),
          ...(e.type === "shot" && e.primary === "awp" ? { awp: true as const } : {}),
          ...(e.type === "shot" && e.weapon === "sidearm"
            ? { gun: "deagle" as const }
            : e.type === "shot" &&
                (e.primary === "mp5" || e.primary === "hunting" || e.primary === "spas12")
              ? { gun: e.primary }
              : {}),
        });
    }
  }
  return {
    v: 1,
    type: "bomb-snapshot",
    mapId: state.mapId,
    serverNow: now,
    you: slot,
    self: (({ damageTo: _d, ...own }) => own)(me),
    spectating,
    ...(spectating !== null ? { pov: spectatorPov(state.players[spectating]!) } : {}),
    spectateTargets: me.hp > 0 ? [] : spectateTargets(state, slot),
    phase: state.phase,
    phaseEndsAt: state.phaseEndsAt,
    roundEndsAt: state.roundEndsAt,
    round: state.round,
    half: state.half,
    score: state.score,
    ...(state.firstHalf ? { firstHalf: state.firstHalf } : {}),
    ...(state.lastRound ? { lastRound: state.lastRound } : {}),
    winner: state.winner,
    players,
    ...(state.grenades ? { grenades: publicGrenadeWorld(state.grenades)! } : {}),
    // Guns on the floor: public (each lies where a player died, which the kill feed tells).
    ...(state.guns?.length ? { guns: state.guns } : {}),
    bomb,
    events,
  };
}
