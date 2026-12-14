import { CHARACTER_SKINS, skinFromCode, type CharacterSkinId } from "../character-skins";
import { knifeSkinByIndex, knifeSkinIndex, skinForGun, weaponSkinCode } from "../weapon-skins";
import { PARACHUTE_SKINS, parachuteSkinFromCode, type ParachuteSkinId } from "../parachute-skins";
import {
  BACKPACK_SKINS,
  BR_PACK_SKIN_UNIT,
  packSkinOfGear,
  type BackpackSkinId,
} from "../backpack-skins";
import { dropBotInput, planDropBots, type DropBot } from "./drop-bots";
import { BR_OCCLUDED } from "./remote-visibility";
import {
  DROP,
  newDropBody,
  planeRoute,
  routeMs,
  stepDrop,
  waterSurface,
  brFootOf,
  type BrFoot,
  type DropBody,
  type DropInput,
  type DropPhase,
  type Route,
} from "./drop";
import { fallDamage, holdAtLedge } from "./movement";
import { inVoid } from "./mine";
import { applyBrAct, layDown, type ActEvent, type BrAct } from "./actions";
import { dropFromZip, zipFree, zipLineAt } from "./zipline";
import { dropFromLadder, LADDER, ladderReachable, ropeRelease, startClimb } from "./ladders";
import {
  dropFromRappel,
  RAPPEL,
  rappelRelease,
  rappelRow,
  rappelSite,
  startRappel,
} from "./rappel";
import { liftCall, lifts, startRide } from "./lifts";
import { fencesOf, fencesUnder, isWall, SOLID_BREAK_SPEED, withFences } from "./fences";
import { panesOf, shatterAlong, shatterAround, withPanes } from "./panes";
import {
  COMBAT,
  BrProjectiles,
  fire,
  knifeSwing,
  newHands,
  PoseHistory,
  startReload,
  updateHands,
  type Fighter,
  type ShotEvent,
} from "./combat";
import { GRENADES } from "../grenades/rules";
import { navIsland } from "./bot-path";
import { AIRDROP, airdropContents, planAirdrops, type Airdrop } from "./airdrops";
import {
  botDriveHeading,
  botNavFor,
  botNavCheckpoint,
  botThink,
  newBotMind,
  type BotMind,
} from "./bots";
import {
  GAS_EXPOSURE,
  LEGACY_ZONE_PHASES,
  gasDps,
  outside,
  planZone,
  ZONE_PRESETS,
  zoneAt,
  zonePresetFor,
  type ZonePlan,
  type ZoneState,
} from "./zone";
import {
  brDriveOf,
  crashDamage,
  exitSpot,
  seatOf,
  spec,
  stepVehicle,
  invalidateVehicleQueries,
  TYRES,
  tyreAt,
  vehicleGap,
  VEHICLES,
  withVehicles,
  type BrDrive,
  type DriveInput,
  type Vehicle,
} from "./vehicles";
import {
  aircraftRow,
  impactDamage,
  seatAt,
  stepAircraft,
  toWorld as aircraftToWorld,
  type Aircraft,
  type FlightInput,
} from "./aircraft";
import {
  AIRCRAFT_HIT,
  aircraftSpawn,
  bailSpot,
  EXIT,
  exitSpots,
  insideAircraft,
  nearDoor,
  onGround,
  withAircraft,
} from "./aircraft-world";
import {
  brHeDamage,
  brNadeAdvance,
  brNadeGlass,
  followGlass,
  brNadeStart,
  brThrowStart,
  nadeSteps,
  type BrNadeSim,
  brHeDue,
  BR_NADE_TIMES,
} from "./grenades";
import {
  activeGun,
  capacity,
  countOf,
  dropAll,
  finishHeal,
  newLoadout,
  selectGun,
  perksOf,
  tabletOf,
  takeStack,
} from "./inventory";
import { eyeHeight } from "../map";
import { PRONE_BODY, endProne } from "./prone";
import { BR_PRONE } from "./remote-visibility";
import { KNIFE } from "../combat";
import { PERK_EFFECT, perkOn, type TabletState } from "./perks";
import type { Loose } from "./inventory";
import { keepsOnHit, regenOf, stepRegen } from "./regen";
import type { WorldItem } from "./loot";
import { LootSync, LootWorld, itemCode } from "./loot-world";
import { blockerDistance, type RayHit, type StaticWorld } from "./static-world";
import { smokeBlocks, type Smoke } from "../grenades/effects";
import { brFireCells, brInFire } from "./fire";
import { brSmoke } from "./smoke";
import { WORLD_ASSETS, type WorldMeta } from "./world";
import { INVENTORY, ITEMS, type ItemId, type WeaponDef } from "./items";
import { DOOR_REACH, doorsNear, doorsOf, hullOnDoor, initialDoors, withDoors } from "./doors";
import {
  AIRCRAFT_MARKER_ID,
  aircraftYaw,
  headingDeg,
  MARKER_CLASS_OF,
  MarkerSync,
  markersFor,
  markerUpdate,
  VEHICLE_MARKERS,
  type OccupiedVehicle,
} from "./vehicle-markers";

/** Level 1–3 of a worn helmet, vest or backpack (0: none). */
const wornLevel = (id: ItemId | null | undefined) =>
  id ? Math.min(3, (ITEMS[id] as { level?: number }).level ?? 0) : 0;

/**
 * A Project Island match (PLAN §7 Phase 2, §11.2 state machine), pure and deterministic for the
 * seed and inputs, run by the BrRoom Durable Object (authority) and replayed by tests.
 *
 *   waiting → starting (countdown) → plane (route flown, everyone drops) → active
 *
 * 100 seats, all bots until humans take them over (practice, PLAN §6.1). `ending` and
 * `completed` arrive with the zone and elimination in Phase 3.
 */
export const BR_RULES = {
  seats: 100,
  /**
   * Countdown once the first human is seated (owner, 2026-11-18: two minutes). Humans who join
   * meanwhile take bot seats in the same match; bots fill every seat left at take-off.
   */
  countdownMs: 120_000,
  /**
   * A human who joins during the countdown with less than this left puts the clock back to it
   * (owner, 2026-12-07): while people are arriving the match waits for them, and a late joiner
   * still gets a warm-up. The plane never waits past `countdownMaxMs` from the countdown's
   * start, a lone player waits exactly `countdownMs`, and nobody joins after take-off.
   */
  lateJoinMs: 60_000,
  countdownMaxMs: 240_000,
  /**
   * Warm-up before take-off (owner, 2026-11-04): real players and this many bots on the airfield
   * runway with a rifle and endless ammunition; hits show, nobody is hurt; everyone is reset
   * and boards the plane at take-off.
   */
  warmupBots: 24,
  warmupCentre: [3152.5, 3940.7] as const,
  /** Along the runway (unit vector) and the spread along / across it (m). */
  warmupAxis: [0.9014, -0.4329] as const,
  warmupSpread: [220, 32] as const,
  /** Interest management (PLAN §6.4). */
  alwaysSendM: 300,
  sightSendM: 1000,
  sightRecheckMs: 100,
  /**
   * A pair in sight of each other is traced again only this often (performance audit
   * 2026-11-11). A clear ray runs its whole length, up to 1 km, so these are the dear ones, and
   * waiting costs nothing a player can see: someone who steps behind cover is sent a little
   * longer (they are drawn behind that cover anyway). A hidden pair keeps `sightRecheckMs`, so
   * nobody comes into view later than before.
   */
  sightHoldMs: 300,
  /**
   * Fog of war inside the near ring (anti-wallhack, 2026-11-13). Until now every player within
   * `alwaysSendM` was on the wire whatever stood between: exactly the range fights happen at,
   * and what a modified client reads to draw enemies through walls. A viewer on foot is now
   * sent a player between `fogAlwaysM` and `alwaysSendM` only while that player is, or could
   * within a moment be, in view (BrSight.near):
   *  - within `fogAlwaysM` always: footsteps are heard to 36 m and are placed by position;
   *  - seventeen rays between the pair, not one: eye to eye, each eye to the other's feet,
   *    waist, shoulders and the top of their head, from and to `fogHighM` over the head (a
   *    jump, a step up), and either end moved `fogPeekM` to either side (a step out of cover: a
   *    sprint covers that in about 0.35 s, more than a snapshot and the 100 ms the client draws
   *    others behind together);
   *  - a hidden pair either of whom has moved is answered again every snapshot (cheap: each
   *    ray's blocker is checked again first, see BrSight.near), so nobody comes into view late;
   *  - once in view, sent for `fogHoldMs` more (no flicker at a cover's edge).
   * Viewers in the air, on a zip-line or a rope, or driving see from above or from a chase
   * camera: they keep the whole ring. So do players in vehicles as targets (their engine is
   * heard, and the vehicle itself is always sent).
   */
  fogAlwaysM: 45,
  fogPeekM: 2.4,
  fogHighM: 1.5,
  fogHoldMs: 700,
} as const;

export type BrPhase = "waiting" | "starting" | "plane" | "active" | "ending" | "completed";
/**
 * Player rows in a view: [seat, x, y, z, phase code]; phase codes follow PHASE_CODES. Code 5 is
 * "eliminated" (rows test it first), so the zip-line is 6, a ladder 7, a lift 8 and a rope down
 * a wall 9 (its row carries the wall after the usual fields: rappel.ts rappelRow).
 */
export const PHASE_CODES: readonly DropPhase[] = [
  "plane",
  "freefall",
  "parachute",
  "swim",
  "ground",
  "ground",
  "zip",
  "ladder",
  "lift",
  "rappel",
];

export type BrSeat = Fighter & {
  id: string;
  name: string;
  avatar?: string;
  /** The character skin (character-skins.ts) from the human's signed ticket; bots: none. */
  skin?: import("../character-skins").CharacterSkinId;
  /** The parachute skin (parachute-skins.ts) from the human's signed ticket; bots: none. */
  chute?: ParachuteSkinId;
  /** The backpack skin (backpack-skins.ts) from the human's signed ticket; bots: none. */
  pack?: BackpackSkinId;
  bot: boolean;
  /** Last applied input sequence (humans). */
  seq: number;
  /**
   * Ticks the room bridged with held movement past `seq`, not yet paid back (workers/fps/
   * br-input.ts lead): they stand in for the next inputs, so the owner's prediction replays
   * its unacknowledged inputs after them (sprint rubber-banding, 2026-12-04).
   */
  lead?: number;
  /**
   * The body the owner is sent while the room's guessed steps for them are still owed
   * (workers/fps/br-guessed-steps.ts): where their real inputs alone left them, with no `lead`.
   */
  ownBody?: DropBody;
  /**
   * The vehicle the driver is sent while the room's guessed steps of it are still owed
   * (workers/fps/br-guessed-drive.ts): where their real inputs alone left it, with no `lead`.
   */
  ownVehicle?: Vehicle;
  /**
   * This tick's step of the vehicle a human drives (set by stepVehicles and taken by the room
   * before the next): the input as stepped and the vehicle it ended in.
   */
  drove?: { input: DriveInput; to: BrDrive };
  /**
   * This tick's plain step on foot (a human's, set by stepBrMatch and taken by the room before
   * the next): the input as stepped and the body it ended in.
   */
  moved?: { input: DropInput; to: BrFoot };
  /** When they last stepped off a ladder (server ms): E again only after a moment. */
  ladderOffAt?: number;
  /** Last look direction (others see where a player faces). */
  yaw: number;
  pitch: number;
  /** Finishing place (1 = winner), set when eliminated or when the match ends. */
  place?: number;
  /** Server time of elimination. */
  diedAt?: number;
  /** Whom an eliminated player watches (their eliminator, then whoever is left). */
  spectate?: number;
  /** The vehicle this player drives. */
  vehicle?: number;
  /** In the aircraft: 0 the pilot's seat, 1 the passenger's (aircraft.ts SEATS). */
  cockpit?: 0 | 1;
  /** Time spent in the gas (ms, decays inside the circle): raises its damage (zone.ts). */
  gasMs?: number;
  /** When they last took damage, and last hurt someone (server ms): "in combat" for perks. */
  hurtAt?: number;
  dealtAt?: number;
  /** Sprinting on the last input (Silent Steps quiets a run, never a sprint). */
  sprinting?: boolean;
  /**
   * The input before this one sprinted: the gun is still coming up out of the sprint's carry,
   * and this tick fires nothing (owner, 2026-11-30: "Sprinting and shooting should not work").
   */
  fireBlocked?: boolean;
  /**
   * Last Stand (perks.ts): armed by an elimination (`armAt`), then a heal in pulses (`left`
   * health still to give, the next pulse at `nextAt`); `readyAt` is the cooldown's end.
   */
  stand?: { armAt?: number; readyAt: number; left?: number; nextAt?: number };
};

export type BrMatchState = {
  seed: number;
  phase: BrPhase;
  route: Route;
  /** When the current phase ends (starting) or began (plane), server ms. */
  phaseAt: number;
  /**
   * When the countdown began, server ms (the cap on late joiners holding the plane). Set at
   * "starting"; not part of a checkpoint, which only starts at take-off.
   */
  countdownFrom?: number;
  tick: number;
  seats: BrSeat[];
  bots: DropBot[];
  /** Transitions this tick, for the snapshot's event list (landing sounds, chute opening). */
  events: Array<{ seat: number; phase: DropPhase }>;
  /** Items on the island (rolled loot, drops, eliminated players' gear). */
  loot: LootWorld;
  history: PoseHistory;
  projectiles: BrProjectiles;
  /** Shots, hits, eliminations and action results this tick. */
  combat: Array<ShotEvent | ActEvent | NadeEvent>;
  /**
   * Footprints per seat for the Tracker perk, oldest first: x, y, z, yaw, server ms (five a
   * print). Seconds of history, not part of a checkpoint (a restarted room starts them over).
   */
  trails?: Map<number, number[]>;
  /** Grenades in flight or burning (the arenas' rules on the island, grenades.ts). */
  nades: BrNade[];
  nextNade: number;
  /** Seconds each seat has stood in flames (damage ramps up), and when last. */
  burning: Map<number, { since: number; last: number }>;
  /** The zone (circles and times from the seed) and when it started (the plane's take-off). */
  zone: ZonePlan;
  planeAt: number;
  /** The zone this tick (null before take-off). */
  zoneNow: ZoneState | null;
  minds: BotMind[];
  /** The warm-up runs (countdown before take-off); not checkpointed. */
  warmup?: { heightAt: (x: number, z: number) => number };
  /** The winner's seat once the match ends (−1: nobody survived). */
  winner: number;
  vehicles: Vehicle[];
  /**
   * The match's one aircraft (aircraft.ts), placed at the Island Airfield on the first step
   * (undefined: not yet; null: this map has no runway). Never respawns.
   */
  aircraft?: Aircraft | null;
  /** The pilot pressed the engine switch (an act): applied on the next flight step. */
  engineSwitch?: boolean;
  /** Supply drops (airdrops.ts), planned at take-off. */
  drops: Airdrop[];
  /** The island with this match's doors and vehicles (withDoors, withVehicles), made on first use. */
  solid: StaticWorld | null;
  /** Door states, 1 = open (doors.ts ids); made on first use from the seed. */
  doorOpen: Uint8Array | null;
  /** Door changes in order (id · 2 + open), so each connection is sent what it missed. */
  doorLog: number[];
  /** Panes broken this match (panes.ts: a byte per pane), and the order they broke in. */
  paneBroken: Uint8Array | null;
  paneLog: number[];
  /** Rail fence sections broken this match (fences.ts: a byte each), and the order they went. */
  fenceBroken?: Uint8Array | null;
  fenceLog?: number[];
  /** The hits each fence line has taken (fences.ts FENCE_HITS: a byte per line). */
  fenceHits?: Uint8Array | null;
  /** From a checkpoint: the open door ids to apply on the first tick. */
  restoredDoors?: number[];
  /** When the last rider took the zip-line's handle (server ms): the next waits (zipFree). */
  zipLastAt?: number;
  /** The same for the other lines (ZIPLINES, by id; the first line keeps zipLastAt). */
  zipLinesAt?: Record<number, number>;
};
export type BrNade = {
  id: number;
  seat: number;
  type: "he" | "smoke" | "fire";
  sim: BrNadeSim;
  /** Server time it left the hand. */
  at: number;
  /** Its flight's time (ms) when it first touched a floor (grenades.ts brHeDue). */
  landed?: number;
  /** The whole panes it goes through, in order (grenades.ts brNadeGlass), and those passed. */
  glass?: number[];
  glassAt?: number;
  /** Smoke cloud / flames: where and until when (after the pop). */
  area?: { x: number; y: number; z: number; until: number };
  /** Flames: the cells alight (fire.ts brFireCells, as the clients draw them). */
  cells?: number[];
  done?: boolean;
};
export type NadeEvent =
  | {
      type: "nade";
      id: number;
      seat: number;
      nade: "he" | "smoke" | "fire";
      o: [number, number, number];
      v: [number, number, number];
      at: number;
      /** The whole panes it goes through (brNadeGlass), when any. */
      g?: number[];
    }
  | { type: "boom"; id: number; x: number; y: number; z: number }
  | {
      type: "area";
      id: number;
      nade: "smoke" | "fire";
      x: number;
      y: number;
      z: number;
      until: number;
    }
  | {
      type: "hurt";
      seat: number;
      victim: number;
      damage: number;
      cause: "he" | "fire" | "vehicle" | "fall";
    };

export type BrInput = DropInput & {
  seq: number;
  /** The playback delay the client drew the others with (lag.ts), bounded by the room. */
  playbackMs?: number;
  /**
   * The whole lag-compensation rewind, set by the room from its own measurements when it
   * takes the input off its queue. Not an input key: validateBrInput rejects a client's.
   */
  rewindMs?: number;
  /** Look pitch (radians, up positive) for shots. */
  pitch?: number;
  fire?: boolean;
  /** Aim down sights / scope (right mouse). */
  aim?: boolean;
  reload?: boolean;
  /**
   * Weapon slot to switch to: 0 / 1 the main guns (keys 1 / 2), 3 the pistol (key 3), 2 the
   * Karambit (key 4; the wire value predates the pistol slot).
   */
  slot?: 0 | 1 | 2 | 3;
  /**
   * Flying (the pilot only, aircraft.ts FlightInput): stick pitch (+ back) and roll (+ right),
   * rudder (+ right), −1 … 1; the throttle lever 0 … 1; the flap lever. Space (jump) brakes.
   */
  elev?: number;
  ail?: number;
  rud?: number;
  thr?: number;
  flaps?: 0 | 1 | 2;
};

const BOT_NAMES = [
  "Hawk",
  "Viper",
  "Nomad",
  "Atlas",
  "Rook",
  "Sable",
  "Dune",
  "Flint",
  "Mako",
  "Onyx",
];
const botSeat = (seat: number) => ({
  id: `bot-${seat}`,
  name: `BOT ${BOT_NAMES[seat % BOT_NAMES.length]!}-${seat}`,
  bot: true,
});

export function createBrMatch(
  meta: WorldMeta,
  seed: number,
  heightAt: (x: number, z: number) => number,
  loot: readonly WorldItem[] = [],
  options: {
    zoneTimeScale?: number;
    vehicles?: Vehicle[];
    /** Open ground (not inside a building), for placing the last circles (zone.ts). */
    open?: (x: number, z: number) => boolean;
  } = {},
): BrMatchState {
  // The zone's preset follows the seat count, fixed for the whole match (zone.ts).
  const zone = planZone(meta, seed, heightAt, {
    timeScale: options.zoneTimeScale ?? 1,
    phases: ZONE_PRESETS[zonePresetFor(BR_RULES.seats)],
    open: options.open,
  });
  // The plane flies over the first circle (players and bots can drop where the match is).
  const first = zone.circles[1]!;
  const route = planeRoute(seed, [first.x, first.z]);
  return {
    seed,
    phase: "waiting",
    route,
    phaseAt: 0,
    tick: 0,
    seats: Array.from({ length: BR_RULES.seats }, (_, seat) => ({
      seat,
      ...botSeat(seat),
      body: newDropBody(),
      seq: -1,
      yaw: 0,
      pitch: 0,
      kit: newLoadout(),
      hands: newHands(),
      dead: false,
      kills: 0,
      kitVersion: 0,
      damage: 0,
    })),
    bots: planDropBots(
      meta,
      route,
      seed,
      BR_RULES.seats,
      heightAt,
      first,
      loot.filter((i) => ITEMS[i.item].category === "weapon"),
    ),
    events: [],
    loot: new LootWorld(loot),
    history: new PoseHistory(),
    projectiles: new BrProjectiles(),
    combat: [],
    nades: [],
    nextNade: 0,
    burning: new Map(),
    zone,
    planeAt: 0,
    zoneNow: null,
    minds: Array.from({ length: BR_RULES.seats }, (_, seat) => newBotMind(seat, seed)),
    winner: -1,
    vehicles: options.vehicles ?? [],
    drops: [],
    solid: null,
    doorOpen: null,
    doorLog: [],
    paneBroken: null,
    paneLog: [],
    fenceBroken: null,
    fenceLog: [],
    fenceHits: null,
  };
}

/**
 * Seat a human: their own seat back if they reconnect, otherwise a bot's seat. Only allowed
 * before the plane takes off (a seat taken mid-air would teleport someone into a bot's body).
 * Given the room's clock, a newcomer seated during the countdown holds the plane for a warm-up
 * (`BR_RULES.lateJoinMs`). The room seats a player as their page opens, while the island is
 * still loading, so a click in the last seconds still makes the plane.
 */
export function seatHuman(state: BrMatchState, id: string, name: string, now?: number): number {
  const own = state.seats.findIndex((s) => !s.bot && s.id === id);
  if (own >= 0) return own;
  if (state.phase !== "waiting" && state.phase !== "starting") return -1;
  const seat = state.seats.findIndex((s) => s.bot);
  if (seat < 0) return -1;
  Object.assign(state.seats[seat]!, { id, name, bot: false, seq: -1 });
  if (state.warmup) toWarmup(state, state.seats[seat]!, state.warmup);
  if (now !== undefined) holdTakeoff(state, now);
  return seat;
}

/**
 * A newcomer during the countdown: the take-off moves to `lateJoinMs` from now if it was
 * sooner, but never past `countdownMaxMs` from the countdown's start.
 */
function holdTakeoff(state: BrMatchState, now: number) {
  if (state.phase !== "starting" || state.countdownFrom === undefined) return;
  const at = Math.min(now + BR_RULES.lateJoinMs, state.countdownFrom + BR_RULES.countdownMaxMs);
  if (at > state.phaseAt) state.phaseAt = at;
}

// ------------------------------------------------------------------ warm-up (before take-off)

const NO_LOOT = new LootWorld([]);

/** A warm-up spot on the runway for a seat (deterministic, spread along and across it). */
function warmupSpot(seat: number, seed: number, heightAt: (x: number, z: number) => number) {
  const r = (n: number) => {
    const x = Math.sin((seat + 1) * 12.9898 + (seed % 1000) * 78.233 + n * 37.719) * 43758.5453;
    return x - Math.floor(x);
  };
  const [cx, cz] = BR_RULES.warmupCentre;
  const [ax, az] = BR_RULES.warmupAxis;
  const along = (r(1) - 0.5) * 2 * BR_RULES.warmupSpread[0],
    across = (r(2) - 0.5) * 2 * BR_RULES.warmupSpread[1];
  const x = cx + ax * along - az * across,
    z = cz + az * along + ax * across;
  return { x, y: heightAt(x, z) + 0.05, z, yaw: r(3) * Math.PI * 2 };
}

/** On the warm-up ground with a rifle (AK or M4) and plenty of rounds. */
function toWarmup(
  state: BrMatchState,
  s: BrSeat,
  warm: { heightAt: (x: number, z: number) => number },
) {
  const at = warmupSpot(s.seat, state.seed, warm.heightAt);
  s.body = { ...newDropBody(), x: at.x, y: at.y, z: at.z, phase: "ground", grounded: true };
  s.yaw = at.yaw;
  s.kit = newLoadout();
  const warmGun = s.seat % 2 ? "m4" : "ak47";
  const warmSkin = weaponSkinCode(skinForGun(s.wskins, warmGun));
  s.kit.guns[0] = {
    item: warmGun,
    mag: 30,
    optic: null,
    muzzle: null,
    ...(warmSkin ? { skin: warmSkin } : {}),
  };
  s.kit.active = 0;
  s.kit.bag.push({ item: "ammo-rifle", qty: 240 });
  s.hands = newHands();
  s.dead = false;
  s.kitVersion++;
}

/** The countdown starts: the warm-up opens with the humans and some bots. */
function startWarmup(state: BrMatchState, heightAt: (x: number, z: number) => number) {
  state.warmup = { heightAt };
  let bots = 0;
  for (const s of state.seats)
    if (!s.bot || (bots < BR_RULES.warmupBots && ++bots)) toWarmup(state, s, state.warmup);
}

/**
 * One warm-up step: movement, aiming and firing as in the match (hits and markers show), but
 * nobody loses health or dies, rounds never run out, and nothing is picked up or entered.
 */
/** In the warm-up a bot fires only this long after a human shot it. */
const WARMUP_ANSWER_MS = 3000;

function stepWarmup(
  state: BrMatchState,
  world: StaticWorld,
  meta: WorldMeta,
  inputs: ReadonlyMap<number, BrInput>,
  now: number,
  dtMs: number,
  acts: ReadonlyMap<number, readonly BrAct[]>,
) {
  const [cx, cz] = BR_RULES.warmupCentre;
  const area = { now: { x: cx, z: cz, r: 260 }, next: { x: cx, z: cz, r: 200 } };
  const used = new Map<number, BrInput | undefined>();
  // A quiet warm-up (owner, 2026-11-05: "the bots use the AK too much"): bots see only human
  // players (to each other they are not there, so no bot-vs-bot firefights) and fire only to
  // answer a human who shot them in the last WARMUP_ANSWER_MS.
  const humansOnly = state.seats.map((o) => (o.bot ? { ...o, dead: true } : o));
  for (const s of state.seats) {
    if (s.body.phase !== "ground" && s.body.phase !== "swim") continue;
    let input = s.bot ? undefined : inputs.get(s.seat);
    if (s.bot) {
      const mind = state.minds[s.seat]!;
      const think = botThink(mind, s, humansOnly, NO_LOOT, world, area, false, now);
      const by = mind.hurtBy >= 0 ? state.seats[mind.hurtBy] : undefined;
      const answering = !!by && !by.bot && now - mind.hurtAt < WARMUP_ANSWER_MS;
      // Bots move plainly (movement.ts `plain`: no corner assist; nobody predicts them).
      input = { seq: 0, ...think.input, plain: true, ...(answering ? {} : { fire: false }) };
    }
    if (input) {
      s.yaw = input.yaw;
      s.pitch = input.pitch ?? 0;
    }
    const onFoot = s.body.phase === "ground";
    // Humans walk the match's world (matchWorld: doors, glass, fences, cars) by the match's rules
    // (brFootInput), as their client predicts them; bots keep to the island as built, as they
    // always have here.
    const foot = input && !s.bot ? brFootInput(s, input, !!input.fire) : input;
    const change = stepDrop(
      s.bot ? world : (state.solid ?? world),
      meta,
      state.route,
      s.body,
      foot ?? null,
      0,
      dtMs,
    );
    // (A human's plain step on foot, as in the match: the room re-steps its guesses with the
    // real inputs here too, br-guessed-steps.ts. Nobody is hurt by a fall in the warm-up.)
    if (!s.bot && foot && onFoot && !change) s.moved = { input: foot, to: brFootOf(s.body) };
    used.set(s.seat, input);
  }
  // E at a door works here as in the match, once everyone has moved (the client opens it at
  // once, br-arena.ts doorGuesses, and is answered); nothing else is used in the warm-up.
  for (const [seat, list] of acts) {
    const s = state.seats[seat];
    if (!s || s.bot || s.body.phase !== "ground") continue;
    for (const a of list.slice(0, 4))
      if (a.act === "door") state.combat.push(doorAct(state, world, s, a));
  }
  // Nobody can be hurt: health stays far above any hit during the shots, then back to full.
  state.history.record(now, state.seats);
  for (const seat of used.keys()) state.seats[seat]!.kit.hp = 1e6;
  for (const [seat, input] of used)
    stepHands(state, world, meta, state.seats[seat]!, input, [], now);
  state.combat.push(...state.projectiles.advance(state.seats, world, state.history, now, () => {}));
  for (const seat of used.keys()) {
    const s = state.seats[seat]!;
    s.kit.hp = INVENTORY.maxHealth;
    const ammo = s.kit.bag.find((b) => b.item === "ammo-rifle");
    if (ammo && ammo.qty < 120) {
      ammo.qty = 240;
      s.kitVersion++;
    }
  }
  state.combat = state.combat.filter((e) => e.type !== "elim");
  senseBots(state, now);
}

/**
 * The match's own world (doors, glass, the lots' board fences, vehicles, the aircraft), made once
 * and kept as `state.solid`, and the island with its glass and fences (`glazed`, what the bots
 * read). The countdown's warm-up walks the players on it too (owner, 2026-12-14: the sprint
 * "randomly stops" in the warm-up): it stepped them on the island as built, where no door, pane,
 * fence or car stands, while their own client walked them into those and stopped them there, and
 * the room's snapshots carried them on through. The aircraft is parked in it at take-off only
 * (`spawnAircraft`), as before.
 */
function matchWorld(
  state: BrMatchState,
  island: StaticWorld,
  meta: WorldMeta,
  spawnAircraft: boolean,
): { glazed: StaticWorld } {
  const doors = doorsOf(island);
  if (doors && !state.doorOpen) {
    state.doorOpen = initialDoors(state.seed, doors.doors.length);
    if (state.restoredDoors) {
      state.doorOpen.fill(0);
      for (const id of state.restoredDoors) if (id < state.doorOpen.length) state.doorOpen[id] = 1;
      delete state.restoredDoors;
    }
  }
  const panes = panesOf(island);
  if (panes && !state.paneBroken) state.paneBroken = new Uint8Array(panes.count);
  const paned =
    panes && state.paneBroken
      ? withPanes(island, panes, state.paneBroken, (id) => state.paneLog.push(id))
      : island;
  // The rail fences break where the glass does (shots, thrown grenades, blasts, knives).
  const fences = fencesOf(island);
  if (fences && !state.fenceBroken) state.fenceBroken = new Uint8Array(fences.count);
  const fenceLog = (state.fenceLog ??= []);
  const glazed =
    fences && state.fenceBroken
      ? withFences(
          paned,
          fences,
          state.fenceBroken,
          (id) => fenceLog.push(id),
          (state.fenceHits ??= new Uint8Array(fences.lines.length)),
        )
      : paned;
  if (spawnAircraft && state.aircraft === undefined) state.aircraft = aircraftSpawn(meta, glazed);
  state.solid ??= withAircraft(
    withVehicles(
      doors && state.doorOpen ? withDoors(glazed, doors, state.doorOpen) : glazed,
      () => state.vehicles,
      () => state.tick,
    ),
    () => state.aircraft ?? null,
  );
  return { glazed };
}

/** Take-off: everyone back to an empty loadout and a seat on the plane. */
function endWarmup(state: BrMatchState) {
  state.projectiles.clear();
  state.history.clear();
  delete state.warmup;
  for (const s of state.seats) {
    Object.assign(s, {
      body: newDropBody(),
      kit: newLoadout(),
      hands: newHands(),
      dead: false,
      kills: 0,
      damage: 0,
      pitch: 0,
    });
    s.kitVersion++;
    state.minds[s.seat] = newBotMind(s.seat, state.seed);
  }
  state.nades = [];
  state.burning.clear();
}

/** A human who left: back to a bot (its body, phase and position stay as they are). */
export function releaseSeat(state: BrMatchState, seat: number) {
  const s = state.seats[seat];
  if (!s || s.bot) return;
  leaveVehicle(state, s, null);
  Object.assign(s, botSeat(seat), { seq: -1 });
}

/** Strict schema for client inputs: anything else closes the socket (as in 1v1/5v5). */
const INPUT_KEYS = [
  "v",
  "type",
  "seq",
  "forward",
  "strafe",
  "yaw",
  "jump",
  "crouch",
  "prone",
  "sprint",
  "walk",
  "jumpOut",
  "deploy",
  "dive",
  "canopyYaw",
  "playbackMs",
  "pitch",
  "fire",
  "aim",
  "reload",
  "slot",
  "elev",
  "ail",
  "rud",
  "thr",
  "flaps",
] as const;
const ALLOWED = new Set<string>(INPUT_KEYS);

export function validateBrInput(raw: unknown): BrInput | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  if (Object.keys(raw).some((k) => !ALLOWED.has(k))) return null;
  const r = raw as Partial<Record<(typeof INPUT_KEYS)[number], unknown>>;
  if (r.v !== 1 || r.type !== "br-input") return null;
  const num = (v: unknown, lo: number, hi: number) =>
    typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
  if (!num(r.seq, 0, 2 ** 31) || !Number.isInteger(r.seq)) return null;
  if (!num(r.forward, -1, 1) || !num(r.strafe, -1, 1) || !num(r.yaw, -1e3, 1e3)) return null;
  for (const k of [
    "jump",
    "crouch",
    "prone",
    "sprint",
    "walk",
    "jumpOut",
    "deploy",
    "dive",
    "fire",
    "aim",
    "reload",
  ] as const)
    if (r[k] !== undefined && typeof r[k] !== "boolean") return null;
  if (r.playbackMs !== undefined && !num(r.playbackMs, 0, 1000)) return null;
  if (r.pitch !== undefined && !num(r.pitch, -1.6, 1.6)) return null;
  if (r.canopyYaw !== undefined && !num(r.canopyYaw, -Math.PI, Math.PI)) return null;
  if (r.slot !== undefined && r.slot !== 0 && r.slot !== 1 && r.slot !== 2 && r.slot !== 3)
    return null;
  for (const k of ["elev", "ail", "rud"] as const)
    if (r[k] !== undefined && !num(r[k], -1, 1)) return null;
  if (r.thr !== undefined && !num(r.thr, 0, 1)) return null;
  if (r.flaps !== undefined && r.flaps !== 0 && r.flaps !== 1 && r.flaps !== 2) return null;
  return {
    seq: r.seq as number,
    forward: r.forward as number,
    strafe: r.strafe as number,
    yaw: r.yaw as number,
    jump: r.jump === true,
    crouch: r.crouch === true,
    // (Only when asked: every input without it is as it was before prone existed.)
    ...(r.prone === true ? { prone: true } : {}),
    sprint: r.sprint === true,
    walk: r.walk === true,
    jumpOut: r.jumpOut === true,
    deploy: r.deploy === true,
    dive: r.dive === true,
    ...(r.canopyYaw !== undefined ? { canopyYaw: r.canopyYaw as number } : {}),
    ...(r.playbackMs !== undefined ? { playbackMs: r.playbackMs as number } : {}),
    pitch: (r.pitch as number | undefined) ?? 0,
    fire: r.fire === true,
    aim: r.aim === true,
    reload: r.reload === true,
    ...(r.slot !== undefined ? { slot: r.slot as 0 | 1 | 2 | 3 } : {}),
    ...(r.elev !== undefined ? { elev: r.elev as number } : {}),
    ...(r.ail !== undefined ? { ail: r.ail as number } : {}),
    ...(r.rud !== undefined ? { rud: r.rud as number } : {}),
    ...(r.thr !== undefined ? { thr: r.thr as number } : {}),
    ...(r.flaps !== undefined ? { flaps: r.flaps as 0 | 1 | 2 } : {}),
  };
}

export { aircraftFromRow, aircraftRow } from "./aircraft";
/** In a seat (a vehicle's or the aircraft's): no walking, no weapons, no doors. */
export function seated(s: Pick<BrSeat, "vehicle" | "cockpit">) {
  return s.vehicle !== undefined || s.cockpit !== undefined;
}

/**
 * What bots notice this tick (bots.ts): who hurt them (shots and grenades), and gunfire within
 * earshot (a silenced shot carries less than half as far), as a player would.
 */
function senseBots(state: BrMatchState, now: number) {
  for (const e of state.combat) {
    if (e.type === "hit" || e.type === "hurt") {
      const v = state.seats[e.victim];
      if (v?.bot && !v.dead && e.seat !== e.victim) {
        const m = state.minds[e.victim]!;
        m.hurtBy = e.seat;
        m.hurtAt = now;
      }
    } else if (e.type === "shot") {
      const reach = e.hearM * (e.silenced ? 0.4 : 1);
      for (const s of state.seats) {
        if (!s.bot || s.dead || s.seat === e.seat || s.body.phase === "plane") continue;
        if (Math.hypot(s.body.x - e.origin[0], s.body.z - e.origin[2]) > reach) continue;
        const m = state.minds[s.seat]!;
        m.heardX = e.origin[0];
        m.heardZ = e.origin[2];
        m.heardAt = now;
      }
    }
  }
}

/**
 * One 30 Hz step. `inputs` holds this tick's input for human seats (bots decide here). The plane
 * clock is the time since the plane phase began.
 */
export function stepBrMatch(
  state: BrMatchState,
  world: StaticWorld,
  meta: WorldMeta,
  inputs: ReadonlyMap<number, BrInput>,
  now: number,
  dtMs: number,
  acts: ReadonlyMap<number, readonly BrAct[]> = new Map(),
) {
  state.tick++;
  state.events = [];
  state.combat = [];
  // This match's searches and work for its bots' ways (bots.ts): its own, whatever else the
  // isolate runs.
  botNavFor(state);
  // Acknowledge humans' inputs in every phase (the client drops what the server has seen, so
  // nothing piles up during the countdown); they move nobody before the plane takes off.
  for (const [seat, input] of inputs) {
    const s = state.seats[seat];
    if (s && !s.bot) s.seq = input.seq;
  }
  const humans = state.seats.some((s) => !s.bot);
  if (state.phase === "waiting") {
    if (!humans) return;
    state.phase = "starting";
    state.countdownFrom = now;
    state.phaseAt = now + BR_RULES.countdownMs;
    startWarmup(state, (x, z) => world.hf.heightAt(x, z));
    return;
  }
  if (state.phase === "starting") {
    if (now < state.phaseAt) {
      if (state.warmup) {
        if (!state.solid) matchWorld(state, world, meta, false);
        stepWarmup(state, world, meta, inputs, now, dtMs, acts);
      }
      return;
    }
    endWarmup(state);
    state.phase = "plane";
    state.phaseAt = now;
    state.planeAt = now;
    state.drops = planAirdrops(state.zone, world, meta, state.seed, now, routeMs(state.route));
  }
  if (state.phase === "completed") {
    state.projectiles.clear();
    return;
  }
  const island = world;
  // The bots' remembered steps are worked out on the island as built (bot-path.ts).
  navIsland(island);
  const { glazed } = matchWorld(state, island, meta, true);
  world = state.solid!;
  const planeMs = now - state.planeAt;
  // The zone runs from the take-off (RESEARCH.md: PUBG's first circle 120 s after the start).
  const zone = (state.zoneNow = zoneAt(state.zone, now - state.planeAt));
  // What the bots read of it: the circles, and how long the wait or the shrink still runs.
  const botZone = {
    now: zone.now,
    next: zone.next,
    leftMs: zone.until - (now - state.planeAt),
    shrinking: zone.shrinking,
  };
  const botActs = new Map<number, BrAct[]>();
  const botInputs = new Map<number, BrInput>();
  const alive = state.seats.reduce((n, s) => n + (s.dead ? 0 : 1), 0);
  const heightAt = (x: number, z: number) => world.hf.heightAt(x, z);
  for (const s of state.seats) {
    if (s.dead) continue;
    if (s.vehicle !== undefined) {
      if (s.bot) {
        const v = state.vehicles[s.vehicle];
        if (!v || v.driver !== s.seat) {
          delete s.vehicle;
          s.body.crouched = false;
          endProne(s.body);
          continue;
        }
        const mind = state.minds[s.seat]!;
        const goal = zone.next;
        const arrived = Math.hypot(v.x - goal.x, v.z - goal.z) <= goal.r * 0.85;
        const heading = arrived ? null : botDriveHeading(mind, v, goal, island, meta, now);
        const brake = heading === null;
        if (Math.abs(v.speed) > 2) delete mind.slowSince;
        else mind.slowSince ??= now;
        const stalled = now - (mind.slowSince ?? now) > 4000;
        if ((arrived || stalled) && Math.abs(v.speed) < 3 && leaveVehicle(state, s, world)) {
          delete mind.slowSince;
          mind.skipRideUntil = now + 15000;
        } else {
          const difference = v.yaw - (heading ?? v.yaw);
          const turn = Math.atan2(Math.sin(difference), Math.cos(difference));
          botInputs.set(s.seat, {
            seq: 0,
            jump: brake,
            yaw: v.yaw,
            forward: brake || v.speed > (Math.abs(turn) > 0.65 ? 8 : 23) ? 0 : 1,
            strafe: Math.max(-1, Math.min(1, turn * 2)),
          });
        }
      }
      continue; // driven below
    }
    if (s.cockpit !== undefined) {
      // A bot in the cockpit (its human left): out at once.
      if (s.bot) leaveAircraft(state, world, meta, s);
      continue; // flown below
    }
    let human = s.bot ? undefined : inputs.get(s.seat);
    // Landed bots play like everyone else (bots.ts): the same input and actions.
    if (
      s.bot &&
      (s.body.phase === "ground" || s.body.phase === "swim") &&
      state.bots[s.seat]!.landed
    ) {
      const think = botThink(
        state.minds[s.seat]!,
        s,
        state.seats,
        state.loot,
        world,
        botZone,
        !!s.hands.heal,
        now,
        alive,
        state.vehicles,
        glazed,
      );
      human = { seq: 0, ...think.input };
      botInputs.set(s.seat, human);
      if (think.acts.length) botActs.set(s.seat, think.acts);
    }
    let input: DropInput | null =
      s.bot && !human
        ? dropBotInput(state.bots[s.seat]!, s.body, state.route, planeMs, heightAt)
        : (human ?? null);
    if (human) {
      s.yaw = human.yaw;
      s.pitch = human.pitch ?? 0;
    }
    // Healing: walk only (LOOT-SPEC §10: the player keeps moving, slowly). Painkillers are put
    // away instead (owner's spec: "cancel when the player starts sprinting, jumps … starts
    // swimming"), with nothing used up.
    if (input && s.hands.heal && regenOf(s.hands.heal.item)) {
      const moving = Math.hypot(input.forward, input.strafe) > 0.1;
      if ((input.sprint && moving) || input.jump || s.body.phase === "swim") {
        s.hands.heal = null;
        s.kitVersion++;
      }
    }
    if (input) input = brFootInput(s, input, !!(human as BrInput | undefined)?.fire);
    const wasSprinting = !!s.sprinting;
    s.sprinting = !!input?.sprint;
    s.fireBlocked = wasSprinting;
    // Bots on foot (just landed or playing) stop at ledges a fall would hurt from.
    // (A bot shut in on a roof with no way down jumps: bots.ts NAV.escapeDrop.)
    if (s.bot && input && s.body.phase === "ground")
      input = {
        ...((human as { ledge?: boolean } | undefined)?.ledge
          ? input
          : holdAtLedge(world, s.body, input)),
        plain: true,
      };
    const climbing = s.body.phase === "ladder" || s.body.phase === "rappel";
    const onFoot = s.body.phase === "ground";
    const change = stepDrop(world, meta, state.route, s.body, input, planeMs, dtMs);
    if (!s.bot && input && onFoot && !change && !(s.body.impact && fallDamage(s.body.impact) > 0))
      s.moved = { input, to: brFootOf(s.body) };
    if (change) state.events.push({ seat: s.seat, phase: change });
    if (climbing && change) s.ladderOffAt = now;
    // A hard landing on foot (movement.ts FALL_DAMAGE): the player's own, armour aside.
    if (s.body.phase === "ground" && s.body.impact) {
      const damage = fallDamage(s.body.impact);
      if (damage > 0) nadeDamage(state, world, s, s, damage, "fall");
    }
  }
  stepVehicles(state, island, world, meta, inputs, botInputs, now, dtMs);
  stepFlight(state, island, world, meta, inputs, now, dtMs);
  botDoors(state, world);
  state.history.record(now, state.seats);
  for (const s of state.seats) {
    if (s.dead) continue;
    if (s.bot && !botInputs.has(s.seat)) continue;
    stepHands(
      state,
      world,
      meta,
      s,
      s.bot ? botInputs.get(s.seat) : inputs.get(s.seat),
      (s.bot ? botActs.get(s.seat) : acts.get(s.seat)) ?? [],
      now,
    );
  }
  if (state.phase === "active" || state.phase === "plane") {
    const impacts = state.projectiles.advance(
      state.seats,
      world,
      state.history,
      now,
      (victim) => dropGear(state, world, victim as BrSeat),
      (id, damage, at, by) =>
        id === AIRCRAFT_HIT
          ? hurtAircraft(state, world, damage, by as BrSeat | undefined)
          : hurtVehicle(state, world, id, damage, at),
      (x, z, groundY) => waterSurface(meta, groundY, x, z),
    );
    for (const e of impacts)
      if (e.type === "elim") {
        e.name = state.seats[e.seat]!.name;
        e.byName = state.seats[e.by]!.name;
      }
    state.combat.push(...impacts);
  } else state.projectiles.clear();
  stepNades(state, world, now);
  senseBots(state, now);
  // Supply drops: when a crate lands, its loot is inside it (owner, 2026-11-14: "the airdrop
  // comes with the loot outside the box it should be opened and player can take the items they
  // want"). The items lie at the crate's middle, where the client hides them and lists them
  // when the crate is opened (E); they are ordinary loot to the pickup's reach check.
  for (const d of state.drops)
    if (!d.landed && now >= d.landAt) {
      d.landed = true;
      const y = world.supportAt(d.x, d.z, 0.15, d.ground + 0.6);
      d.items = airdropContents(state.seed, d.id).map((it) => state.loot.add(it, d.x, y, d.z).id);
    } else if (d.landed && !d.looted && d.items?.some((id) => !state.loot.items.has(id)))
      // Someone took something from it: the marker smoke stops.
      d.looted = true;
  // Gas: outside the circle, the phase's damage per second (armour does not stop it), raised by
  // the time already spent in it (capped, zone.ts); inside, that exposure decays. Server time
  // only (dtMs is the fixed tick), so frame rate and latency never change the damage.
  for (const s of state.seats) {
    if (s.dead || s.body.phase === "plane") continue;
    const out = outside(zone.now, s.body.x, s.body.z);
    if (!out || zone.dps <= 0) {
      if (s.gasMs) s.gasMs = Math.max(0, s.gasMs - dtMs * GAS_EXPOSURE.decay);
      continue;
    }
    s.gasMs = Math.min(GAS_EXPOSURE.rampMs, (s.gasMs ?? 0) + dtMs);
    s.hurtAt = now;
    s.kit.hp = Math.max(0, s.kit.hp - (gasDps(zone.dps, s.gasMs) * dtMs) / 1000);
    s.kitVersion++;
    if (s.kit.hp <= 0) {
      s.dead = true;
      state.combat.push({
        type: "elim",
        seat: s.seat,
        by: s.seat,
        gun: "gas",
        name: s.name,
        byName: "the gas",
      });
      dropGear(state, world, s);
    }
  }
  // Painkillers (regen.ts): every dose's ticks due by now, after all of this tick's damage
  // (shots, grenades, the gas above), so a lethal hit is never outrun by a heal; an eliminated
  // player's dose ends with them.
  for (const s of state.seats)
    if (s.kit.regen) {
      const was = s.kit.hp;
      stepRegen(s.kit, now, s.dead);
      if (s.kit.hp !== was || !s.kit.regen) s.kitVersion++;
    }
  perkEvents(state, now);
  settle(state, now);
  stampKillDistances(state);
  if ((state.phase as BrPhase) === "ending" || (state.phase as BrPhase) === "completed")
    state.projectiles.clear();
  // Everyone off the plane and down: the match is live.
  if (
    state.phase === "plane" &&
    planeMs > routeMs(state.route) &&
    state.seats.every(
      (s) =>
        s.dead ||
        s.body.phase === "ground" ||
        s.body.phase === "swim" ||
        s.body.phase === "zip" ||
        s.body.phase === "ladder" ||
        s.body.phase === "rappel" ||
        s.body.phase === "lift",
    )
  )
    state.phase = "active";
}

/**
 * An input that does something once: the room's queue never skips one (workers/fps/br-input.ts),
 * and the owner's replay never counts one as stood in for by a bridged step (brReplayAfter).
 * Held movement and aim are continuous.
 */
export function brInputActs(input: Partial<BrInput>) {
  return !!(
    input.fire ||
    input.jump ||
    input.jumpOut ||
    input.deploy ||
    input.reload ||
    input.dive ||
    input.slot !== undefined
  );
}

/**
 * The input a human's step on foot is taken with, from the input they sent: the room's rules on
 * top of the wire (also for a late input the room steps in place of a guess, br-guessed-steps.ts).
 */
export function brFootInput<T extends DropInput>(s: BrSeat, input: T, fire: boolean): T {
  // Healing: walk only (the painkillers' cancel on a sprint or jump is stepBrMatch's).
  if (s.hands.heal) input = { ...input, sprint: false, walk: true };
  // Lightweight and Quick Vault: the scales come from the carried tablet here, never from
  // the wire (parseInput builds its own object), so a client cannot grant itself either.
  if (!s.bot) input = perkInput(input, perksOf(s.kit));
  // No shooting on the run (owner, 2026-11-30: "Sprinting and shooting should not work, looks
  // really strange"): the trigger stops the sprint, and a tick that follows a sprinting one
  // fires nothing (stepHands), so the shot comes once the gun is up. The client holds its
  // shot for the gun's rise (br-arena.ts SPRINT_RAISE_MS) and never asks for both.
  if (fire && input.sprint && s.body.phase === "ground") input = { ...input, sprint: false };
  return input;
}

/**
 * The unacknowledged inputs to replay on the room's state: all of them but the first `lead`
 * that only repeat movement, which the room has already stood in for with held movement and
 * skips when they land (br-input.ts, which never skips an input that acts).
 */
export function brReplayAfter<T extends { input: Partial<BrInput> }>(
  pending: readonly T[],
  lead: number | undefined,
): readonly T[] {
  if (!lead) return pending;
  let left = lead;
  return pending.filter((p) => !(left > 0 && !brInputActs(p.input) && left-- > 0));
}

/** The movement scales a carried tablet gives (the server's step and the owner's prediction). */
export function perkInput<T extends DropInput>(
  input: T,
  tablet: TabletState | null | undefined,
): T {
  const sprint = perkOn(tablet, "lightweight"),
    climb = perkOn(tablet, "quick-vault");
  if (!sprint && !climb) return input;
  return {
    ...input,
    ...(sprint ? { sprintScale: PERK_EFFECT.sprint } : {}),
    ...(climb ? { climbScale: PERK_EFFECT.climb } : {}),
  };
}

/**
 * Perk bookkeeping each tick: who is in combat, Last Stand's heal and everyone's footprints
 * (for the Tracker perk).
 */
function perkEvents(state: BrMatchState, now: number) {
  const L = PERK_EFFECT.lastStand,
    T = PERK_EFFECT.tracker;
  for (const e of state.combat) {
    if (e.type === "hit" || e.type === "hurt") {
      const v = state.seats[e.victim],
        by = state.seats[e.seat];
      if (v) v.hurtAt = now;
      if (by && e.seat !== e.victim) by.dealtAt = now;
    }
    if (e.type === "elim" && e.by !== e.seat) {
      const by = state.seats[e.by]!;
      // Last Stand: armed by the elimination, at most once a cooldown.
      if (perkOn(perksOf(by.kit), "last-stand") && !by.dead && now >= (by.stand?.readyAt ?? 0))
        by.stand = { armAt: now, readyAt: now + L.cooldownMs };
    }
  }
  for (const s of state.seats) {
    const st = s.stand;
    if (st && (st.armAt !== undefined || st.left !== undefined)) {
      const fought = Math.max(s.hurtAt ?? -1e9, s.dealtAt ?? -1e9);
      if (s.dead || !perkOn(perksOf(s.kit), "last-stand")) {
        // Eliminated, or the tablet dropped or the perk taken out: nothing pending survives.
        delete st.armAt;
        delete st.left;
      } else if (st.left !== undefined) {
        // Healing: damage ends it; otherwise a pulse every half second, never over the maximum.
        if ((s.hurtAt ?? -1e9) >= (st.nextAt ?? 0) - L.pulseMs) delete st.left;
        else if (now >= (st.nextAt ?? 0)) {
          const give = Math.min(st.left, L.heal / (L.overMs / L.pulseMs));
          const hp = Math.min(INVENTORY.maxHealth, s.kit.hp + give);
          if (hp > s.kit.hp) {
            s.kit.hp = hp;
            s.kitVersion++;
          }
          st.left -= give;
          st.nextAt = now + L.pulseMs;
          if (st.left <= 1e-6 || s.kit.hp >= INVENTORY.maxHealth) delete st.left;
        }
      } else if (now - st.armAt! > L.expireMs) delete st.armAt;
      else if (now - Math.max(st.armAt!, fought) >= L.delayMs) {
        // Out of combat long enough: the heal starts (nothing at once).
        delete st.armAt;
        if (s.kit.hp < INVENTORY.maxHealth) {
          st.left = L.heal;
          st.nextAt = now + L.pulseMs;
        }
      }
    }
    // Footprints: a print each stride on foot, the last few kept, the old ones dropped.
    if (s.dead || s.body.phase !== "ground" || !s.body.grounded || seated(s)) continue;
    const trails = (state.trails ??= new Map<number, number[]>());
    let tr = trails.get(s.seat);
    if (!tr) trails.set(s.seat, (tr = []));
    const n = tr.length;
    if (n && (s.body.x - tr[n - 5]!) ** 2 + (s.body.z - tr[n - 3]!) ** 2 < T.strideM ** 2) continue;
    tr.push(cm(s.body.x), cm(s.body.y), cm(s.body.z), Math.round(s.yaw * 100) / 100, now);
    while (tr.length > T.keep * 5 || (tr.length && now - tr[4]! > T.lifeMs)) tr.splice(0, 5);
  }
}

/**
 * The footprints a Tracker sees: other players' prints within its radius, at least a second old
 * (never where someone stands now) and at most its lifetime (half of it for a Ghost Protocol
 * holder), the newest first, capped. Flat: x, y, z, yaw, age in tenths of a second.
 */
export function trackerPrints(state: BrMatchState, me: BrSeat, now: number): number[] {
  const T = PERK_EFFECT.tracker;
  const found: Array<[number, number, number, number, number]> = [];
  for (const s of state.seats) {
    const tr = state.trails?.get(s.seat);
    if (s === me || !tr?.length) continue;
    // (Nobody within reach of the trail's newest print: skip the seat.)
    const n = tr.length;
    if (Math.abs(tr[n - 5]! - me.body.x) > T.radiusM + T.keep * T.strideM * 2) continue;
    const life = T.lifeMs * (perkOn(perksOf(s.kit), "ghost-protocol") ? PERK_EFFECT.ghostTrack : 1);
    for (let i = 0; i < n; i += 5) {
      const age = now - tr[i + 4]!;
      if (age < T.minAgeMs || age > life) continue;
      const dx = tr[i]! - me.body.x,
        dz = tr[i + 2]! - me.body.z;
      if (dx * dx + dz * dz > T.radiusM ** 2 || Math.abs(tr[i + 1]! - me.body.y) > 6) continue;
      found.push([tr[i]!, tr[i + 1]!, tr[i + 2]!, tr[i + 3]!, age]);
    }
  }
  found.sort((a, b) => a[4] - b[4]);
  const out: number[] = [];
  for (const [x, y, z, yaw, age] of found.slice(0, T.max))
    out.push(x, y, z, yaw, Math.round(age / 100));
  return out;
}

/** How long the result shows before the room closes the match. */
export const ENDING_MS = 15_000;

/**
 * Places for this tick's eliminations (those eliminated together share the place), whom they
 * watch, and the end: one player (or nobody) left → `ending`, then `completed`.
 */
function settle(state: BrMatchState, now: number) {
  const alive = state.seats.filter((s) => !s.dead);
  // Everyone eliminated this tick shares the places below those still in, ranked by kills,
  // then damage dealt, then seat (deterministic): two players killed by the same gas tick, or
  // by each other's last shots, never tie. If nobody is left, the best of them wins.
  const fallen = state.seats
    .filter((s) => s.dead && s.place === undefined)
    .sort((a, b) => b.kills - a.kills || b.damage - a.damage || a.seat - b.seat);
  fallen.forEach((s, i) => (s.place = alive.length + 1 + i));
  for (const s of fallen) {
    s.diedAt = now;
    // Watch the eliminator if still standing.
    const by = [...state.combat].reverse().find((e) => e.type === "elim" && e.seat === s.seat);
    const killer = by && by.type === "elim" ? state.seats[by.by] : undefined;
    if (killer && !killer.dead) s.spectate = killer.seat;
  }
  // Spectators of someone eliminated move on to whoever is still in.
  for (const s of state.seats)
    if (s.dead && (s.spectate === undefined || state.seats[s.spectate]!.dead)) {
      const next = alive.find((a) => !a.bot)?.seat ?? alive[0]?.seat;
      if (next !== undefined) s.spectate = next;
      else delete s.spectate;
    }
  if ((state.phase === "active" || state.phase === "plane") && alive.length <= 1 && state.planeAt) {
    state.phase = "ending";
    state.phaseAt = now;
    // The last one standing, or (everyone down at once) the best of the last to fall.
    const top = alive[0] ?? fallen[0];
    state.winner = top?.seat ?? -1;
    if (top) top.place = 1;
  } else if (state.phase === "ending" && now - state.phaseAt >= ENDING_MS)
    state.phase = "completed";
}

/** The match's result rows (written once by the room when it ends). */
export function brResult(state: BrMatchState) {
  return {
    winner: state.winner,
    players: state.seats.map((s) => ({
      seat: s.seat,
      id: s.id,
      name: s.name,
      bot: s.bot,
      place: s.place ?? 1,
      kills: s.kills,
      damage: Math.round(s.damage),
      // Whole milliseconds: the room's clock steps by TICK_MS (33.333…), and the database's
      // br_record_result reads survived_ms as a bigint, so every match's result was refused
      // (HTTP 400, "invalid input syntax for type bigint") and none was ever stored (production
      // logs, 2026-11-30: br_result_not_recorded).
      survivedMs: Math.max(0, Math.round((s.diedAt ?? state.phaseAt) - state.planeAt)),
    })),
  };
}

/** Actions, healing, weapon switch, aim, reload and fire for one human seat on foot. */
function stepHands(
  state: BrMatchState,
  world: StaticWorld,
  meta: WorldMeta,
  s: BrSeat,
  input: BrInput | undefined,
  acts: readonly BrAct[],
  now: number,
) {
  if (state.phase === "ending" || state.phase === "completed") return;
  // E on the climbing rope: step off at an end, let go anywhere else (ladders.ts ropeRelease).
  if (s.body.phase === "ladder" && acts.some((a) => a.act === "ladder"))
    state.combat.push(ropeLetGo(state, world, s, now));
  // E on a rope down a wall: let go where that is safe (rappel.ts rappelRelease).
  if (s.body.phase === "rappel" && acts.some((a) => a.act === "rappel"))
    state.combat.push(rappelLetGo(s));
  // On the zip-line both hands hold the handle, on a ladder the rungs, on a rope the rope; in a
  // lift the doors are shut: no actions until off.
  if (
    s.body.phase === "zip" ||
    s.body.phase === "ladder" ||
    s.body.phase === "rappel" ||
    s.body.phase === "lift"
  )
    return;
  for (const a of acts.slice(0, 4))
    state.combat.push(
      a.act === "throw"
        ? throwNade(state, world, s, a, now)
        : a.act === "board" ||
            a.act === "seat" ||
            a.act === "engine" ||
            (a.act === "exit" && s.cockpit !== undefined)
          ? aircraftAct(state, world, meta, s, a.act)
          : a.act === "enter" || a.act === "exit"
            ? vehicleAct(state, world, s, a)
            : a.act === "door"
              ? doorAct(state, world, s, a)
              : a.act === "zip"
                ? zipAct(state, s, now)
                : a.act === "ladder"
                  ? ladderAct(state, world, s, now)
                  : a.act === "rappel"
                    ? rappelAct(state, world, s, now)
                    : a.act === "lift"
                      ? liftAct(state, world, s, a)
                      : applyBrAct(s, a, state.loot, world, now),
    );
  // Took the handle (or a ladder, a lift) this tick: nothing else (no shot or reload as it
  // starts).
  const took = s.body.phase as DropPhase;
  if (took === "zip" || took === "ladder" || took === "rappel" || took === "lift") return;
  // A heal taken in a vehicle or aircraft finishes there too (owner, 2026-12-06: Painkillers
  // used while driving counted down and sat at 0.0 seconds until the player got out).
  if (s.hands.heal && now >= s.hands.heal.until) {
    finishHeal(s.kit, s.hands.heal.item, now);
    s.hands.heal = null;
    s.kitVersion++;
  }
  if (seated(s)) return; // driving or flying: no weapons until out
  const onFoot = s.body.phase === "ground" || s.body.phase === "swim";
  if (!onFoot) return;
  const h = s.hands;
  updateHands(s, now);
  if (!input) return;
  // Switch: a main gun (0, 1), the pistol (3: guns[2]), or the Karambit (2), which is in the
  // hand whenever no gun is drawn.
  const switched =
    input.slot === 2
      ? s.kit.active !== -1 && ((s.kit.active = -1), true)
      : input.slot !== undefined && selectGun(s.kit, input.slot === 3 ? 2 : input.slot);
  if (switched) {
    h.recoilPitch = h.recoilYaw = h.sprayCount = 0;
    h.recoilUpdatedAt = now;
    h.drawUntil =
      now +
      (input.slot === 2 ? KNIFE.drawMs : COMBAT.drawMs) *
        (perkOn(perksOf(s.kit), "combat-ready") ? PERK_EFFECT.switch : 1);
    h.reloadUntil = 0;
    h.aimSince = 0;
    h.heal = null;
    s.kitVersion++;
  }
  // Straight out of a sprint: nothing fires this tick (the seat's step above).
  if (input.fire && s.fireBlocked) input = { ...input, fire: false };
  // The Karambit: left mouse slashes, right mouse stabs (held buttons repeat at its cooldown).
  if (s.kit.active === -1 && (input.fire || input.aim) && s.body.phase === "ground") {
    const events = knifeSwing(
      s,
      { ...input, pitch: input.pitch ?? 0 },
      state.seats,
      world,
      state.history,
      now,
      input.fire ? "slash" : "stab",
      (victim) => dropGear(state, world, victim as BrSeat),
    );
    for (const e of events)
      if (e.type === "elim") {
        e.name = state.seats[e.seat]!.name;
        e.byName = state.seats[e.by]!.name;
      }
    state.combat.push(...events);
    return;
  }
  const gun = activeGun(s.kit);
  // Aim down sights: on foot, gun up, not reloading or healing.
  const canAim = !!gun && input.aim && !h.reloadUntil && !h.heal && s.body.phase === "ground";
  if (!canAim) h.aimSince = 0;
  else if (!h.aimSince) h.aimSince = Math.max(now, h.drawUntil);
  if (input.reload && startReload(s, now)) s.kitVersion++;
  // Semi-automatic guns (the Deagle) fire once per trigger pull: a held button is one shot.
  const pull = !!input.fire && !h.triggerDown;
  h.triggerDown = !!input.fire;
  const semi = !!gun && (ITEMS[gun.item] as WeaponDef).semiAuto;
  if (input.fire && gun && s.body.phase === "ground" && (!semi || pull)) {
    if (h.heal) {
      h.heal = null; // firing interrupts healing (nothing is used up)
      s.kitVersion++;
    }
    const events = fire(
      s,
      { ...input, pitch: input.pitch ?? 0 },
      state.seats,
      world,
      state.history,
      now,
      state.tick,
      (victim) => dropGear(state, world, victim as BrSeat),
      (id, damage, at) =>
        id === AIRCRAFT_HIT
          ? hurtAircraft(state, world, damage, s)
          : hurtVehicle(state, world, id, damage, at),
      state.projectiles,
    );
    for (const e of events)
      if (e.type === "elim") {
        e.name = state.seats[e.seat]!.name;
        e.byName = state.seats[e.by]!.name;
      }
    state.combat.push(...events);
  }
}

/** An eliminated player's gear falls where they stood (LOOT-SPEC §18). */
function dropGear(state: BrMatchState, world: StaticWorld, victim: BrSeat) {
  leaveVehicle(state, victim, null);
  // Eliminated in the aircraft: out of the seat, the body (and gear) on the ground below.
  if (victim.cockpit !== undefined) {
    clearCockpit(state, victim);
    const b = victim.body;
    b.y = world.supportAt(b.x, b.z, 0.35, b.y);
    b.vx = b.vz = b.velocityY = 0;
    b.phase = "ground";
    b.grounded = true;
  }
  // Eliminated on the zip-line: off the cable, down to the ground below (gear and body there).
  if (victim.body.phase === "zip") {
    dropFromZip(world, victim.body);
    victim.body.phase = "ground";
    victim.body.grounded = true;
  }
  // Eliminated in a lift: on the floor of the stop it was leaving or nearest below the cab.
  if (victim.body.phase === "lift") {
    const st = victim.body.lift;
    const l = st && lifts(world.hf)[st.id];
    if (l) {
      const below = l.stops.filter((y) => y <= victim.body.y + 0.01);
      victim.body.y = below.length ? below[below.length - 1]! : l.stops[0]!;
    }
    delete victim.body.lift;
    victim.body.phase = "ground";
    victim.body.grounded = true;
  }
  // Eliminated on a ladder: down to the foot of it (or the floor below).
  if (victim.body.phase === "ladder") {
    dropFromLadder(world, victim.body);
    victim.body.phase = "ground";
    victim.body.grounded = true;
  }
  // On a rope down a wall: to the floor under it.
  if (victim.body.phase === "rappel") {
    dropFromRappel(world, victim.body);
    victim.body.phase = "ground";
    victim.body.grounded = true;
  }
  layDown(state.loot, world, victim, dropAll(victim.kit));
  victim.hands = newHands();
  victim.kitVersion++;
}

// ------------------------------------------------------------------ vehicles (LOOT-SPEC §19–33)

/** Leave the driver's seat (on foot at a free spot; `world` null: where the vehicle is). */
function leaveVehicle(state: BrMatchState, s: BrSeat, world: StaticWorld | null) {
  if (s.vehicle === undefined) return true;
  const v = state.vehicles[s.vehicle];
  if (v) {
    const spot = world ? exitSpot(world, v) : { x: s.body.x, y: s.body.y, z: s.body.z };
    if (!spot) return false;
    Object.assign(s.body, {
      x: spot.x,
      y: spot.y,
      z: spot.z,
      velocityY: 0,
      vx: 0,
      vz: 0,
      grounded: true,
    });
    if (v.driver === s.seat) v.driver = -1;
  }
  s.body.crouched = false;
  endProne(s.body);
  delete s.vehicle;
  return true;
}

/** Set a door open or closed and log the change for the snapshots. */
function setDoor(state: BrMatchState, id: number, open: boolean) {
  if (!state.doorOpen || state.doorOpen[id] === (open ? 1 : 0)) return;
  state.doorOpen[id] = open ? 1 : 0;
  state.doorLog.push(id * 2 + (open ? 1 : 0));
}

/** E at a door: open or close it (validated: on foot, within reach, nobody in the doorway). */
function doorAct(
  state: BrMatchState,
  world: StaticWorld,
  s: BrSeat,
  a: Extract<BrAct, { act: "door" }>,
): ActEvent {
  const res = (ok: boolean, reason?: string): ActEvent => ({
    type: "act",
    seat: s.seat,
    act: "door",
    ok,
    ...(reason ? { reason } : {}),
  });
  const set = doorsOf(world);
  const d = set?.doors[a.id];
  if (!d || !state.doorOpen) return res(false, "Gone");
  if (seated(s) || s.body.phase !== "ground") return res(false, "Not here");
  const b = s.body;
  if (Math.hypot(d.x - b.x, d.z - b.z) > DOOR_REACH + 0.5 || b.y > d.y1 || b.y < d.y0 - 1.5)
    return res(false, "Too far");
  const open = state.doorOpen[a.id] === 1;
  if (open)
    for (const o of state.seats)
      if (!o.dead && hullOnDoor(d, o.body.x, o.body.y, o.body.z, eyeHeight(o.body) + 0.2, 0.35))
        return res(false, "Blocked");
  setDoor(state, a.id, !open);
  return res(true);
}

/** Bots open a closed door they walk into (they have no use key; never stuck at a door). */
const botDoorIds: number[] = [];
function botDoors(state: BrMatchState, world: StaticWorld) {
  const set = doorsOf(world);
  if (!set || !state.doorOpen) return;
  for (const s of state.seats) {
    if (!s.bot || s.dead || s.body.phase !== "ground" || seated(s)) continue;
    for (const id of doorsNear(set, s.body.x, s.body.z, 1.2, botDoorIds))
      if (!state.doorOpen[id] && Math.abs(set.doors[id]!.y0 - s.body.y) < 1.5)
        setDoor(state, id, true);
  }
}

/**
 * E at a zip-line's handle (the Iron Peaks watchtower's deck, the broadcast tower's platform):
 * validated here from the server's own
 * state (alive, on foot, not driving, at the stand, the line free), then the ride is the body's
 * (drop.ts phase "zip", zipline.ts). Healing, reloading and aiming stop; the gun stays as it is.
 */
function zipAct(state: BrMatchState, s: BrSeat, now: number): ActEvent {
  const res = (ok: boolean, reason?: string): ActEvent => ({
    type: "act",
    seat: s.seat,
    act: "zip",
    ok,
    ...(reason ? { reason } : {}),
  });
  if (s.dead || seated(s) || s.body.phase !== "ground") return res(false, "Not here");
  // Whichever line's stand they are at (each line keeps its own spacing between riders).
  const line = zipLineAt(s.body.x, s.body.y, s.body.z);
  if (!line) return res(false, "Too far");
  const last = line.id === 0 ? state.zipLastAt : state.zipLinesAt?.[line.id];
  if (!zipFree(now, last)) return res(false, "Busy");
  if (line.id === 0) state.zipLastAt = now;
  else (state.zipLinesAt ??= {})[line.id] = now;
  const b = s.body;
  b.phase = "zip";
  b.zip = line.id === 0 ? { ms: 0 } : { ms: 0, id: line.id };
  b.grounded = false;
  b.crouched = false;
  endProne(b);
  b.velocityY = b.vx = b.vz = 0;
  const h = s.hands;
  h.heal = null;
  h.reloadUntil = 0;
  h.aimSince = 0;
  h.triggerDown = false;
  s.kitVersion++;
  state.events.push({ seat: s.seat, phase: "zip" });
  return res(true);
}

/**
 * A floor button in a lift's cab (lifts.ts): validated from the server's own state (alive, on
 * foot, not driving, standing in a cab, a stop of that lift other than this one), then the ride
 * is the body's (drop.ts phase "lift"). Healing, reloading and aiming stop.
 */
function liftAct(
  state: BrMatchState,
  world: StaticWorld,
  s: BrSeat,
  a: Extract<BrAct, { act: "lift" }>,
): ActEvent {
  const res = (ok: boolean, reason?: string): ActEvent => ({
    type: "act",
    seat: s.seat,
    act: "lift",
    ok,
    ...(reason ? { reason } : {}),
  });
  if (s.dead || seated(s) || s.body.phase !== "ground") return res(false, "Not here");
  // In the cab, or at its door on the landing (the call: you step in as the doors close).
  const at = liftCall(lifts(world.hf), s.body.x, s.body.y, s.body.z);
  if (!at) return res(false, "Too far");
  if (a.floor < 0 || a.floor >= at.lift.stops.length || a.floor === at.stop)
    return res(false, "Not a floor");
  const b = s.body;
  startRide(b, at.lift, at.stop, a.floor);
  b.phase = "lift";
  b.crouched = false;
  endProne(b);
  const h = s.hands;
  h.heal = null;
  h.reloadUntil = 0;
  h.aimSince = 0;
  h.triggerDown = false;
  s.kitVersion++;
  state.events.push({ seat: s.seat, phase: "lift" });
  return res(true);
}

/**
 * E at a ladder (its foot on the ground, its exit at the top, or anywhere along a rope): validated from the server's own
 * state (alive, on foot, not driving, within reach), then the climb is the body's (drop.ts phase
 * "ladder", ladders.ts). Healing, reloading and aiming stop; the gun goes on the back.
 */
function ladderAct(state: BrMatchState, world: StaticWorld, s: BrSeat, now: number): ActEvent {
  const res = (ok: boolean, reason?: string): ActEvent => ({
    type: "act",
    seat: s.seat,
    act: "ladder",
    ok,
    ...(reason ? { reason } : {}),
  });
  if (s.dead || seated(s) || s.body.phase !== "ground") return res(false, "Not here");
  const at = ladderReachable(world.hf, s.body.x, s.body.y, s.body.z);
  if (!at) return res(false, "Too far");
  // Just off one: a held or repeated E does not put you straight back on.
  if (now - (s.ladderOffAt ?? -Infinity) < LADDER.againMs) return res(false, "Not yet");
  const b = s.body;
  startClimb(b, at.ladder, at.end, at.s);
  b.phase = "ladder";
  b.grounded = false;
  b.crouched = false;
  endProne(b);
  b.velocityY = b.vx = b.vz = 0;
  const h = s.hands;
  h.heal = null;
  h.reloadUntil = 0;
  h.aimSince = 0;
  h.triggerDown = false;
  s.kitVersion++;
  state.events.push({ seat: s.seat, phase: "ladder" });
  return res(true);
}

/**
 * E while on the climbing rope (owner's spec: "E while climbing: detach where safe"): within a
 * stride of an end the climber steps off there; anywhere else lets go and falls (fall damage as
 * any fall). A ladder's E is not a release (jump lets go of a ladder).
 */
function ropeLetGo(state: BrMatchState, world: StaticWorld, s: BrSeat, now: number): ActEvent {
  const res = (ok: boolean, reason?: string): ActEvent => ({
    type: "act",
    seat: s.seat,
    act: "ladder",
    ok,
    ...(reason ? { reason } : {}),
  });
  if (s.dead) return res(false, "Not here");
  const out = ropeRelease(world.hf, s.body);
  if (!out) return res(false, "Not here");
  if (out === "ground") {
    s.body.phase = "ground";
    s.body.airCrouchOffset = 0;
    s.ladderOffAt = now;
    state.events.push({ seat: s.seat, phase: "ground" });
  }
  return res(true);
}

/**
 * E at a roof's edge (owner, 2026-11-15: "close to the wall the interact window pops up … and
 * the descend start"): a rope is thrown where the player stands when the server's own state has
 * them alive, on foot on a roof, facing an edge within reach with a clear wall under it
 * (rappel.ts rappelSite: the same function the client's prompt asks). The descent is the body's
 * (drop.ts phase "rappel"). Healing, reloading and aiming stop; the gun goes on the back.
 */
function rappelAct(state: BrMatchState, world: StaticWorld, s: BrSeat, now: number): ActEvent {
  const res = (ok: boolean, reason?: string): ActEvent => ({
    type: "act",
    seat: s.seat,
    act: "rappel",
    ok,
    ...(reason ? { reason } : {}),
  });
  const b = s.body;
  if (s.dead || seated(s) || b.phase !== "ground" || !b.grounded) return res(false, "Not here");
  // Just off one: a held or repeated E does not put you straight back on.
  if (now - (s.ladderOffAt ?? -Infinity) < RAPPEL.againMs) return res(false, "Not yet");
  const site = rappelSite(world, b.x, b.y, b.z, s.yaw);
  if (!site) return res(false, "No clear wall");
  startRappel(b, site);
  b.phase = "rappel";
  b.grounded = false;
  b.crouched = false;
  endProne(b);
  b.velocityY = b.vx = b.vz = 0;
  const h = s.hands;
  h.heal = null;
  h.reloadUntil = 0;
  h.aimSince = 0;
  h.triggerDown = false;
  s.kitVersion++;
  state.events.push({ seat: s.seat, phase: "rappel" });
  return res(true);
}

/** E on the rope: onto the floor near the bottom, back over the edge at the top, else no. */
function rappelLetGo(s: BrSeat): ActEvent {
  const ok = !s.dead && rappelRelease(s.body) !== null;
  return { type: "act", seat: s.seat, act: "rappel", ok, ...(ok ? {} : { reason: "Not safe" }) };
}

/** E at a vehicle: in (validated: near, alive, free seat, not destroyed) or out (a free spot). */
function vehicleAct(
  state: BrMatchState,
  world: StaticWorld,
  s: BrSeat,
  a: Extract<BrAct, { act: "enter" } | { act: "exit" }>,
): ActEvent {
  const res = (ok: boolean, reason?: string): ActEvent => ({
    type: "act",
    seat: s.seat,
    act: a.act,
    ok,
    ...(reason ? { reason } : {}),
  });
  if (a.act === "exit") {
    if (s.vehicle === undefined) return res(false, "Not in a vehicle");
    return leaveVehicle(state, s, world) ? res(true) : res(false, "No room to get out");
  }
  if (seated(s)) return res(false, "Already driving");
  if (s.body.phase !== "ground") return res(false, "Land first");
  const v = state.vehicles[a.id];
  if (!v) return res(false, "Gone");
  if (v.destroyed) return res(false, "Destroyed");
  if (v.drowned) return res(false, "Flooded");
  if (v.driver >= 0) return res(false, "Occupied");
  if (vehicleGap(v, s.body.x, s.body.z) > VEHICLES.enterReach + VEHICLES.enterSlack)
    return res(false, "Too far");
  if (Math.abs(v.y - s.body.y) > 2) return res(false, "Too far");
  v.driver = s.seat;
  s.vehicle = v.id;
  s.hands.heal = null;
  s.hands.reloadUntil = 0;
  s.hands.aimSince = 0;
  s.kitVersion++;
  placeDriver(s, v);
  return res(true);
}

function placeDriver(s: BrSeat, v: Vehicle) {
  const seat = seatOf(v);
  Object.assign(s.body, {
    x: seat.x,
    y: seat.y,
    z: seat.z,
    vx: 0,
    vz: 0,
    velocityY: 0,
    grounded: true,
    crouched: true, // seated: the lower hit volumes
    phase: "ground" as const,
  });
  endProne(s.body);
}

function hurtVehicle(
  state: BrMatchState,
  world: StaticWorld,
  id: number,
  damage: number,
  /** Where a shot hit it: on a wheel, the tyre bursts (and the body takes less). */
  at?: { x: number; y: number; z: number },
) {
  const v = state.vehicles[id];
  if (!v || v.destroyed || damage <= 0) return;
  const tyre = at ? tyreAt(v, at) : 0;
  if (tyre && !((v.flat ?? 0) & tyre)) {
    v.flat = (v.flat ?? 0) | tyre;
    damage *= TYRES.bodyShare;
  }
  v.health = Math.max(0, v.health - damage);
  if (v.health > 0) return;
  // Destroyed: it stops for good and the driver is put out beside it (no blast).
  v.destroyed = true;
  v.speed = 0;
  state.combat.push({ type: "boom", id: -1 - v.id, x: v.x, y: v.y + 0.8, z: v.z });
  const d = v.driver >= 0 ? state.seats[v.driver] : undefined;
  if (d && !leaveVehicle(state, d, world)) leaveVehicle(state, d, null);
}

const heldInputs = new Map<number, { input: BrInput; at: number }>();
/** Drive every vehicle one step; crashes cost health; running into players hurts them. */
/** A vehicle breaks the rail fence sections it runs into above this speed (m/s). */
const FENCE_BREAK_SPEED = 1.5;

function stepVehicles(
  state: BrMatchState,
  island: StaticWorld,
  world: StaticWorld,
  meta: WorldMeta,
  inputs: ReadonlyMap<number, BrInput>,
  botInputs: ReadonlyMap<number, BrInput>,
  now: number,
  dtMs: number,
) {
  for (const v of state.vehicles) {
    if (v.destroyed) continue;
    const driver = v.driver >= 0 ? state.seats[v.driver] : undefined;
    if (driver && (driver.dead || driver.vehicle !== v.id)) v.driver = -1;
    // (A vehicle in the air or sinking keeps moving with nobody at the wheel.)
    if (v.driver < 0 && v.speed === 0 && !v.slip && !v.air && !v.vy) continue;
    // A tick without the driver's input (network jitter) keeps the last one for a moment,
    // as the client predicted, instead of braking.
    let input =
      driver && v.driver >= 0 ? ((driver.bot ? botInputs : inputs).get(driver.seat) ?? null) : null;
    if (input) heldInputs.set(v.id, { input, at: now });
    else if (driver && v.driver >= 0) {
      const held = heldInputs.get(v.id);
      if (held && now - held.at <= 250) input = held.input;
      else input = { seq: 0, forward: 0, strafe: 0, yaw: driver.yaw };
    }
    const impact = stepVehicle(island, meta, v, input, dtMs, state.vehicles);
    // (A human's own input, stepped without a crash: the room re-steps its guesses of it with
    // the real inputs, workers/fps/br-guessed-drive.ts.)
    if (driver && !driver.bot && input && inputs.has(driver.seat) && !impact)
      driver.drove = { input, to: brDriveOf(v) };
    invalidateVehicleQueries(world);
    if (impact) hurtVehicle(state, world, v.id, crashDamage(v.kind, impact));
    // Flooded (VEHICLES.water): the driver is put out to swim.
    if (v.drowned && driver && driver.vehicle === v.id) {
      if (!leaveVehicle(state, driver, world)) leaveVehicle(state, driver, null);
      continue;
    }
    if (driver && driver.vehicle === v.id) {
      placeDriver(driver, v);
      if (input) {
        driver.yaw = input.yaw;
        driver.pitch = input.pitch ?? 0;
      }
    }
    // Driving into a fence (fences.ts): the sections in the way go, the car drives on (a rail
    // never stopped it; a lot's wall of boards is not in the world a vehicle drives in, and
    // goes as it is touched, at any speed over SOLID_BREAK_SPEED).
    const speed = Math.abs(v.speed);
    const fences = state.fenceBroken ? fencesOf(island) : undefined;
    if (fences && speed > Math.min(FENCE_BREAK_SPEED, SOLID_BREAK_SPEED)) {
      const s = spec(v.kind);
      for (const id of fencesUnder(
        fences,
        state.fenceBroken!,
        v.x,
        v.y,
        v.z,
        v.yaw,
        s.width,
        s.length,
      )) {
        if (speed <= (isWall(fences, id) ? SOLID_BREAK_SPEED : FENCE_BREAK_SPEED)) continue;
        state.fenceBroken![id] = 1;
        (state.fenceLog ??= []).push(id);
      }
    }
    // Running into someone on foot.
    if (speed > VEHICLES.crash.playerThreshold) {
      const s = spec(v.kind);
      for (const p of state.seats) {
        if (p.dead || seated(p) || p.body.phase !== "ground") continue;
        const dx = p.body.x - v.x,
          dz = p.body.z - v.z;
        if (dx * dx + dz * dz > (s.length / 2 + 0.6) ** 2 || Math.abs(p.body.y - v.y) > 1.5)
          continue;
        // Inside the footprint (vehicle frame).
        const c = Math.cos(v.yaw),
          sn = Math.sin(v.yaw);
        const lx = dx * c - dz * sn,
          lz = dx * sn + dz * c;
        if (Math.abs(lx) > s.width / 2 + 0.35 || Math.abs(lz) > s.length / 2 + 0.35) continue;
        const by = driver ?? p;
        nadeDamage(
          state,
          world,
          p,
          by,
          (speed - VEHICLES.crash.playerThreshold) * VEHICLES.crash.playerPerMs,
          "vehicle",
        );
        // Knocked aside out of the vehicle's path.
        const push = Math.sign(lx || 1) * (s.width / 2 + 0.5);
        p.body.x = v.x + push * Math.cos(v.yaw);
        p.body.z = v.z - push * Math.sin(v.yaw);
        hurtVehicle(state, world, v.id, speed * 2);
      }
    }
  }
}

// ------------------------------------------------------------------ the aircraft (aircraft.ts)

/** Out of the aircraft's seat (the seat's record only; the body is the caller's). */
function clearCockpit(state: BrMatchState, s: BrSeat) {
  const a = state.aircraft;
  if (a) {
    if (a.pilot === s.seat) a.pilot = -1;
    if (a.passenger === s.seat) a.passenger = -1;
  }
  delete s.cockpit;
  s.body.crouched = false;
  endProne(s.body);
}

/** Seated in the aircraft: the body rides the seat (lower hit volumes, as in a car). */
function placeOccupant(a: Aircraft, s: BrSeat) {
  const p = seatAt(a, s.cockpit ?? 0);
  Object.assign(s.body, {
    x: p.x,
    y: p.y,
    z: p.z,
    vx: a.vx,
    vz: a.vz,
    velocityY: 0,
    grounded: true,
    crouched: true,
    phase: "ground" as const,
  });
}

/**
 * Get out (E), at any time (owner, 2026-12-03: "make it possible to exit the airplane any time,
 * remove the not safe to exit"): on the ground beside the door, whatever the speed; in the water
 * into it; in the air, however low, with the parachute open at once (as on leaving the drop
 * plane; the canopy's flare sets a low bail-out down gently). Refused only when every spot
 * beside the door on the ground is walled in. Returns the refusal (null: out).
 */
function leaveAircraft(
  state: BrMatchState,
  world: StaticWorld,
  meta: WorldMeta,
  s: BrSeat,
): string | null {
  const a = state.aircraft;
  if (!a || s.cockpit === undefined) {
    delete s.cockpit;
    return null;
  }
  const seat = s.cockpit;
  const b = s.body;
  if (a.wet) {
    const p = bailSpot(a, seat);
    const bottom = world.hf.heightAt(p.x, p.z);
    const surface = waterSurface(meta, bottom, p.x, p.z) ?? bottom;
    clearCockpit(state, s);
    Object.assign(b, { x: p.x, y: surface, z: p.z, vx: 0, vz: 0, velocityY: 0 });
    b.phase = "swim";
    b.grounded = false;
    state.events.push({ seat: s.seat, phase: "swim" });
    return null;
  }
  if (onGround(world, a)) {
    for (const p of exitSpots(a, seat)) {
      const y = world.supportAt(p.x, p.z, 0.35, p.y + 1.2);
      if (Math.abs(y - p.y) > 1.5 || world.blocked(p.x, y, p.z, 1.8, 0.35)) continue;
      clearCockpit(state, s);
      Object.assign(b, { x: p.x, y, z: p.z, vx: 0, vz: 0, velocityY: 0, grounded: true });
      b.phase = "ground";
      return null;
    }
    return "No room to get out";
  }
  // Bail out: off the wing's edge with the aircraft's own speed, under the canopy at once,
  // as on leaving the drop plane (owner, 2026-11-27: "the parachute sometimes fails to
  // deploy immediately, causing the character to appear to run in mid-air": above
  // DROP.autoDeployAgl this was a freefall, which has neither a canopy nor a pose of its
  // own, down to 300 m over the ground). The opening canopy brakes the fall and the
  // aircraft's speed (drop.ts vertEase, ease).
  const p = bailSpot(a, seat);
  p.y = Math.max(p.y, world.supportAt(p.x, p.z, 0.35, p.y + 1.2));
  const sink = Math.max(DROP.parachute.exitDown, Math.min(DROP.parachute.diveDown, -a.vy));
  clearCockpit(state, s);
  Object.assign(b, { x: p.x, y: p.y, z: p.z, vx: a.vx, vz: a.vz, velocityY: -sink });
  b.phase = "parachute";
  b.grounded = false;
  state.events.push({ seat: s.seat, phase: "parachute" });
  return null;
}

/** The aircraft's acts: board (E), move over (F as passenger), the engine (F), get out (E). */
function aircraftAct(
  state: BrMatchState,
  world: StaticWorld,
  meta: WorldMeta,
  s: BrSeat,
  act: "board" | "seat" | "engine" | "exit",
): ActEvent {
  const res = (ok: boolean, reason?: string): ActEvent => ({
    type: "act",
    seat: s.seat,
    act,
    ok,
    ...(reason ? { reason } : {}),
  });
  const a = state.aircraft;
  if (!a) return res(false, "Gone");
  if (act === "exit") {
    const why = leaveAircraft(state, world, meta, s);
    return why ? res(false, why) : res(true);
  }
  if (act === "board") {
    if (seated(s)) return res(false, "Already seated");
    if (s.dead || s.body.phase !== "ground") return res(false, "Land first");
    if (a.destroyed) return res(false, "Destroyed");
    if (!nearDoor(a, s.body.x, s.body.y + 0.9, s.body.z)) return res(false, "Too far");
    if (!onGround(world, a) || Math.hypot(a.vx, a.vy, a.vz) > EXIT.groundSpeed)
      return res(false, "Moving");
    const seat = a.pilot < 0 ? 0 : a.passenger < 0 ? 1 : null;
    if (seat === null) return res(false, "Full");
    if (seat === 0) a.pilot = s.seat;
    else a.passenger = s.seat;
    s.cockpit = seat;
    s.hands.heal = null;
    s.hands.reloadUntil = 0;
    s.hands.aimSince = 0;
    s.kitVersion++;
    placeOccupant(a, s);
    return res(true);
  }
  if (act === "seat") {
    if (s.cockpit !== 1) return res(false, "Not the passenger");
    if (a.pilot >= 0) return res(false, "Pilot's seat taken");
    a.passenger = -1;
    a.pilot = s.seat;
    s.cockpit = 0;
    placeOccupant(a, s);
    return res(true);
  }
  // The engine switch.
  if (s.cockpit !== 0) return res(false, "Not the pilot");
  if (a.destroyed || a.wet || a.engine === "dead") return res(false, "Engine dead");
  if (a.engine === "off" && a.fuel <= 0) return res(false, "No fuel");
  state.engineSwitch = true;
  return res(true);
}

/** Harm to the aircraft from a shot or a crash; at none left it explodes. */
function hurtAircraft(state: BrMatchState, world: StaticWorld, damage: number, by?: BrSeat) {
  const a = state.aircraft;
  if (!a || a.destroyed || !(damage > 0)) return;
  a.health = Math.max(0, a.health - damage);
  if (a.health > 0) return;
  a.destroyed = true;
  a.engine = "dead";
  state.combat.push({ type: "boom", id: AIRCRAFT_BOOM, x: a.x, y: a.y, z: a.z });
  // Nobody survives the fire inside; the blast reaches those near it.
  for (const o of state.seats) {
    if (o.dead) continue;
    const inside = o.cockpit !== undefined;
    const d = Math.hypot(o.body.x - a.x, o.body.y + 0.9 - a.y, o.body.z - a.z);
    const raw = inside
      ? 500
      : d < AIRCRAFT_BLAST.radius
        ? AIRCRAFT_BLAST.damage * (1 - d / AIRCRAFT_BLAST.radius)
        : 0;
    if (raw > 0) nadeDamage(state, world, o, by ?? o, raw, inside ? "vehicle" : "he");
  }
}
/** The explosion's id in the combat events (vehicles use −1 − id; airdrops their own). */
export const AIRCRAFT_BOOM = -1000;
const AIRCRAFT_BLAST = { radius: 10, damage: 90 } as const;
/** Harm to the occupants from an impact (m/s): none in a hard landing, death at ~21 m/s. */
export function occupantHarm(impact: number) {
  return impact < 10 ? 0 : (impact - 10) * 9.5;
}

const heldFlight = new WeakMap<BrMatchState, { input: BrInput; at: number }>();
/** Fly the aircraft one step: the pilot's controls, crashes, the occupants in their seats. */
function stepFlight(
  state: BrMatchState,
  island: StaticWorld,
  world: StaticWorld,
  meta: WorldMeta,
  inputs: ReadonlyMap<number, BrInput>,
  now: number,
  dtMs: number,
) {
  const a = state.aircraft;
  if (!a) return;
  // Seats whose occupant died or left another way.
  for (const role of ["pilot", "passenger"] as const) {
    const o = a[role] >= 0 ? state.seats[a[role]] : undefined;
    if (!o || o.dead || o.cockpit !== (role === "pilot" ? 0 : 1)) a[role] = -1;
  }
  const pilot = a.pilot >= 0 ? state.seats[a.pilot]! : undefined;
  const switched = !!state.engineSwitch;
  state.engineSwitch = false;
  const moving =
    !a.grounded ||
    a.vx * a.vx + a.vy * a.vy + a.vz * a.vz > 1e-4 ||
    a.wx * a.wx + a.wy * a.wy + a.wz * a.wz > 1e-4 ||
    a.rpm > 0.003 ||
    a.engine === "starting" ||
    a.engine === "running";
  if (!pilot && !moving && !switched) {
    for (const role of ["passenger"] as const)
      if (a[role] >= 0) placeOccupant(a, state.seats[a[role]]!);
    return; // parked: nothing to step
  }
  // The pilot's last input carries a short gap (network jitter), as the client predicted.
  let raw = pilot && !pilot.bot ? inputs.get(pilot.seat) : undefined;
  if (raw) heldFlight.set(state, { input: raw, at: now });
  else if (pilot && !pilot.bot) {
    const held = heldFlight.get(state);
    if (held && now - held.at <= 250) raw = held.input;
  }
  const input: FlightInput | null =
    raw || switched
      ? {
          elev: raw?.elev ?? 0,
          ail: raw?.ail ?? 0,
          rud: raw?.rud ?? 0,
          thr: raw?.thr ?? a.throttle,
          flaps: raw?.flaps ?? a.flaps,
          engine: switched,
          brake: !!raw?.jump,
        }
      : null;
  // Nobody flying it (bailed out, or killed at the controls): it comes down (ABANDONED).
  const impact = stepAircraft(island, meta, a, input, now, dtMs, !pilot);
  if (impact) {
    hurtAircraft(state, world, impactDamage(impact), pilot);
    const harm = occupantHarm(impact);
    if (harm > 0)
      for (const role of ["pilot", "passenger"] as const) {
        const o = a[role] >= 0 ? state.seats[a[role]] : undefined;
        if (o && !o.dead) nadeDamage(state, world, o, pilot ?? o, harm, "vehicle");
      }
  }
  for (const role of ["pilot", "passenger"] as const) {
    const o = a[role] >= 0 ? state.seats[a[role]] : undefined;
    if (!o || o.dead) continue;
    placeOccupant(a, o);
    const own = o.bot ? undefined : inputs.get(o.seat);
    if (own) {
      // Free look: where the occupant's head turns (others see it).
      o.yaw = own.yaw;
      o.pitch = own.pitch ?? 0;
    }
  }
  // On the ground at speed: anyone on foot in its way is struck (the propeller worst).
  const speed = Math.hypot(a.vx, a.vz);
  if (a.grounded && (speed > 3 || a.rpm > 0.2)) {
    const nose = noseAt(a);
    for (const p of state.seats) {
      if (p.dead || seated(p) || p.body.phase !== "ground") continue;
      const b = p.body;
      if (Math.abs(b.x - a.x) > 7 || Math.abs(b.z - a.z) > 7) continue;
      const atProp = a.rpm > 0.2 && Math.hypot(b.x - nose.x, b.y + 1 - nose.y, b.z - nose.z) < 1.2;
      const struck = speed > 5 && insideAircraft(a, b.x, b.y + 0.9, b.z, 0.45);
      if (!atProp && !struck) continue;
      nadeDamage(state, world, p, pilot ?? p, atProp ? 120 : (speed - 5) * 4, "vehicle");
      // Knocked aside, off the aircraft's track.
      const side = Math.sign((b.x - a.x) * a.vz - (b.z - a.z) * a.vx) || 1;
      const k = 1 / Math.max(0.1, speed);
      b.x += -a.vz * k * side * 1.8;
      b.z += a.vx * k * side * 1.8;
      if (struck) hurtAircraft(state, world, speed * 3, pilot);
    }
  }
}

/** The propeller's hub in the world (aircraft.ts plane-c172: 2.26 m ahead of the CG). */
function noseAt(a: Aircraft) {
  const c = aircraftToWorld(a, [0, 0.13, -2.26]);
  return { x: a.x + c[0], y: a.y + c[1], z: a.z + c[2] };
}

/**
 * Damage from a grenade (blast or flames), a vehicle or a fall: kevlar absorbs half of a blast
 * (arena rule).
 */
function nadeDamage(
  state: BrMatchState,
  world: StaticWorld,
  victim: BrSeat,
  by: BrSeat,
  raw: number,
  cause: "he" | "fire" | "vehicle" | "fall",
) {
  if (victim.dead || raw <= 0) return;
  let damage = raw;
  // Explosive Expert: less from your own grenades (blast and flames), never more to others.
  if (
    victim === by &&
    (cause === "he" || cause === "fire") &&
    perkOn(perksOf(victim.kit), "explosive-expert")
  )
    damage *= PERK_EFFECT.selfBlast;
  // Battle Hardened: less from another player's grenades (blast and flames).
  if (
    victim !== by &&
    (cause === "he" || cause === "fire") &&
    perkOn(perksOf(victim.kit), "battle-hardened")
  )
    damage *= PERK_EFFECT.enemyBlast;
  const vest = victim.kit.armour.vest;
  if (cause === "he" && vest && vest.durability > 0) {
    const absorbed = Math.min(damage * GRENADES.he.vestAbsorb, vest.durability);
    vest.durability -= absorbed;
    if (vest.durability <= 1e-6) victim.kit.armour.vest = null;
    damage -= absorbed;
  }
  damage = Math.round(damage * 10) / 10;
  victim.kit.hp = Math.max(0, victim.kit.hp - damage);
  victim.kitVersion++;
  if (victim.hands.heal && !keepsOnHit(victim.hands.heal.item)) victim.hands.heal = null;
  state.combat.push({ type: "hurt", seat: by.seat, victim: victim.seat, damage, cause });
  if (victim.kit.hp <= 0) {
    victim.dead = true;
    if (by !== victim) by.kills++;
    state.combat.push({
      type: "elim",
      seat: victim.seat,
      by: by.seat,
      gun: cause,
      name: victim.name,
      byName: by.name,
    });
    dropGear(state, world, victim);
  }
}

/** A throw (the 1v1/5v5 rules): one grenade from the bag, from the eye along the look. */
function throwNade(
  state: BrMatchState,
  world: StaticWorld,
  s: BrSeat,
  a: Extract<BrAct, { act: "throw" }>,
  now: number,
): ActEvent {
  const res = (ok: boolean, reason?: string): ActEvent => ({
    type: "act",
    seat: s.seat,
    act: "throw",
    ok,
    ...(reason ? { reason } : {}),
    item: `grenade-${a.nade}`,
  });
  if (s.body.phase !== "ground") return res(false, "Land first");
  if (s.hands.heal) return res(false, "Healing");
  if (
    s.hands.throwAt !== undefined &&
    now - s.hands.throwAt < GRENADES.recoverMs + GRENADES.equipMs
  )
    return res(false, "Not ready");
  const id = `grenade-${a.nade}` as const;
  if (countOf(s.kit, id) <= 0) return res(false, "No grenade");
  if (
    state.nades.filter((n) => n.seat === s.seat && !n.done).length >=
    GRENADES.maxProjectilesPerPlayer
  )
    return res(false, "Not ready");
  takeStack(s.kit, id, 1);
  s.kitVersion++;
  s.hands.throwAt = now;
  s.hands.reloadUntil = 0;
  const eye = { x: s.body.x, y: s.body.y + eyeHeight(s.body), z: s.body.z };
  const { origin, velocity } = brThrowStart(
    eye,
    s.yaw,
    s.pitch,
    a.kind,
    world,
    perkOn(perksOf(s.kit), "explosive-expert") ? PERK_EFFECT.throwRange : 1,
  );
  // The windows it goes through (they slow it: grenades.ts BR_GLASS_KEEP), sent with it.
  const glass = brNadeGlass(world, origin, velocity);
  const nade: BrNade = {
    id: state.nextNade++,
    seat: s.seat,
    type: a.nade,
    sim: brNadeStart(origin, velocity),
    at: now,
    ...(glass.length ? { glass } : {}),
  };
  state.nades.push(nade);
  state.combat.push({
    type: "nade",
    id: nade.id,
    seat: s.seat,
    nade: a.nade,
    o: [origin.x, origin.y, origin.z],
    v: [velocity.x, velocity.y, velocity.z],
    at: now,
    ...(glass.length ? { g: glass } : {}),
  });
  return res(true);
}

/** Fly every grenade to now; detonate, pop smoke, light and burn fires. */
function stepNades(state: BrMatchState, world: StaticWorld, now: number) {
  const F = GRENADES.fire,
    S = GRENADES.smoke;
  for (const n of state.nades) {
    if (n.done) continue;
    const by = state.seats[n.seat]!;
    if (!n.area) {
      let floorHit: { x: number; y: number; z: number } | null = null;
      const through = n.glass ? followGlass(world, n.glass, n) : null;
      brNadeAdvance(
        n.sim,
        world,
        nadeSteps((now - n.at) / 1000) - n.sim.n,
        (i) => {
          if (i.floor && !floorHit) floorHit = { x: i.x, y: i.y, z: i.z };
          if (i.floor && n.landed === undefined) n.landed = i.t * 1000;
        },
        // A grenade thrown through a window breaks it and goes on into the room, slowed by the
        // glass it was thrown at (the panes sent with it: the clients slow it at the same).
        (x, y, z, dx, dy, dz, l) => {
          shatterAlong(world, x, y, z, dx, dy, dz, l);
          return through ? through(x, y, z, dx, dy, dz, l) : false;
        },
      );
      const age = now - n.at;
      if (n.type === "he" && age >= brHeDue(n.landed ?? null)) {
        n.done = true;
        const c = { x: n.sim.x, y: n.sim.y, z: n.sim.z };
        state.combat.push({ type: "boom", id: n.id, x: c.x, y: c.y, z: c.z });
        // The blast breaks the glass it reaches.
        shatterAround(world, c.x, c.y, c.z, GRENADES.he.radius);
        for (const v of state.seats)
          if (!v.dead && v.body.phase !== "plane")
            nadeDamage(state, world, v, by, brHeDamage(c, v.body, world), "he");
      } else if (n.type === "smoke" && ((n.sim.rest && age >= S.minMs) || age >= S.maxMs)) {
        n.area = { x: n.sim.x, y: n.sim.y, z: n.sim.z, until: now + S.durationMs };
      } else if (n.type === "fire") {
        const hit = floorHit as { x: number; y: number; z: number } | null;
        if (hit) n.area = { ...hit, until: now + F.durationMs };
        else if (age >= BR_NADE_TIMES.fireAirMs) {
          n.done = true; // burst in the air: no fire
          state.combat.push({ type: "boom", id: n.id, x: n.sim.x, y: n.sim.y, z: n.sim.z });
        }
      }
      if (n.area)
        state.combat.push({
          type: "area",
          id: n.id,
          nade: n.type as "smoke" | "fire",
          x: Math.round(n.area.x * 100) / 100,
          y: Math.round(n.area.y * 100) / 100,
          z: Math.round(n.area.z * 100) / 100,
          until: n.area.until,
        });
      continue;
    }
    if (now >= n.area.until) {
      n.done = true;
      continue;
    }
    if (n.type !== "fire") continue;
    // Flames: standing in a cell alight burns, ramping up with time. The cells spread out from
    // the burst as the clients draw them: from the position the area event gave them (to the
    // centimetre), so both make the same cells.
    const cm = (v: number) => Math.round(v * 100) / 100;
    const cells = (n.cells ??= brFireCells(cm(n.area.x), cm(n.area.y), cm(n.area.z), world));
    const burning = now - (n.area.until - F.durationMs);
    for (const v of state.seats) {
      if (v.dead || v.body.phase !== "ground") continue;
      const d = Math.hypot(v.body.x - n.area.x, v.body.z - n.area.z);
      if (d > F.radius + F.reach || Math.abs(v.body.y - n.area.y) > 4) continue;
      if (!brInFire(cells, burning, v.body.x, v.body.y, v.body.z)) continue;
      const b = state.burning.get(v.seat);
      const since = b && now - b.last <= F.resetMs ? b.since : now;
      state.burning.set(v.seat, { since, last: now });
      const dps = Math.min(F.maxDps, F.dps + (F.ramp * (now - since)) / 1000);
      nadeDamage(state, world, v, by, (dps * 1000) / 30 / 1000, "fire");
    }
  }
  if (state.nades.length > 64) state.nades = state.nades.filter((n) => !n.done);
}

const PHASE_CODE: Record<DropPhase, number> = {
  plane: 0,
  freefall: 1,
  parachute: 2,
  swim: 3,
  ground: 4,
  zip: 6,
  ladder: 7,
  lift: 8,
  rappel: 9,
};

/**
 * Line-of-sight cache for interest management (PLAN §6.4): pairs between 300 m and 1 km are
 * re-checked at most every 100 ms against the terrain and buildings.
 */
/** A pair that has not moved this far (m, summed over the axes) keeps its sight answer… */
const SIGHT_STILL_M = 0.1;
/** …for this many recheck intervals (0.5 s), then it is traced again whatever happened. */
const SIGHT_STILL_CHECKS = 5;
/** Half the stretch traced first for a pair that was hidden (m, either side of the last stop). */
const SIGHT_PROBE_M = 15;
/** Rays `BrSight.near` traces for a hidden pair. */
const FOG_RAYS = 17;
/** A hidden answer for a pair neither of whom has moved stands this long (ms), then is traced again. */
const FOG_STILL_MS = 1000;
/**
 * How far under the ground a ray's old entry point must now lie for the ground to count as
 * still in the way (m). Both grounds are asked (the server's bilinear one and the triangles the
 * client draws, up to 0.6 m apart on the roughest faces), so a hill the client draws lower
 * never hides a player the client would see over it.
 */
const FOG_GROUND_DEPTH_M = 0.1;
/** Half a body's width at the shoulders, for the rays to either shoulder (m). */
const FOG_SHOULDER_M = 0.35;
const WITNESS_GROUND = 1,
  WITNESS_BOX = 2,
  WITNESS_TRUNK = 3;
const MESH_AT = { y: 0, ny: 1 };
/** One pair of the near ring: its answer, and what stopped each of its rays. */
type NearPair = {
  /** Last asked (snapshot time) and last traced or witnessed (ms). */
  at: number;
  checked: number;
  visible: boolean;
  /** Where the two were when it was last traced. */
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  /** Per ray: what stopped it (WITNESS_*, 0 = nothing or not traced), its box or trunk, and where. */
  kind: Uint8Array;
  box: Int32Array;
  /** Where it stopped (m along it, -1 = clear) and the ray's length then. */
  stop: Float32Array;
  len: Float32Array;
  /** Trunks: x, z, radius, bottom, top. */
  trunk: Float32Array;
  /** The last answer was hidden only by smoke on some ray (smoke moves: no still answer). */
  smoked: boolean;
};
/**
 * Iron Peak Mines: two players underground this far apart in height are on different levels
 * (rock between: the fog of war's rays decide, not the always-sent ring).
 */
const MINE_LEVEL_M = 8;

export class BrSight {
  private cache = new Map<
    number,
    {
      at: number;
      visible: boolean;
      /** When the ray last found the pair in sight (−∞: never). */
      seenAt: number;
      ax: number;
      ay: number;
      az: number;
      bx: number;
      by: number;
      bz: number;
      /** Hidden pairs: where the ray was stopped (world). */
      hx: number;
      hy: number;
      hz: number;
    }
  >();
  visible(world: StaticWorld, a: DropBody, b: DropBody, ia: number, ib: number, now: number) {
    const key = Math.min(ia, ib) * 1000 + Math.max(ia, ib);
    const hit = this.cache.get(key);
    // Once in sight, a pair stays sent for `fogHoldMs` after the ray last found it, as in the
    // near ring (owner, 2026-11-16: bots "flicker/gets invisible"). One eye-to-eye ray over a
    // crest or along a cover's edge goes in and out of sight as the player bobs and strafes: the
    // player was sent for 300 ms, left out for 100 ms, sent again, and so on. Real players took
    // the same path; only bots move often enough there to show it.
    const held = (h: { visible: boolean; seenAt: number }) =>
      h.visible || now - h.seenAt < BR_RULES.fogHoldMs;
    if (hit) {
      const age = now - hit.at;
      if (age < (hit.visible ? BR_RULES.sightHoldMs : BR_RULES.sightRecheckMs)) return held(hit);
      // Two players who have both stayed where they were (camping, looting, a bot holding an
      // angle) give the same ray against the same world: the answer stands a while longer
      // (performance audit 2026-11-11; these rays were 28 % of a full room's CPU time).
      if (age < BR_RULES.sightRecheckMs * SIGHT_STILL_CHECKS) {
        // The pair is keyed without order: compare each end with the nearer stored end.
        const same = (p: DropBody, x: number, y: number, z: number) =>
          Math.abs(p.x - x) + Math.abs(p.y - y) + Math.abs(p.z - z) < SIGHT_STILL_M;
        if (
          (same(a, hit.ax, hit.ay, hit.az) && same(b, hit.bx, hit.by, hit.bz)) ||
          (same(a, hit.bx, hit.by, hit.bz) && same(b, hit.ax, hit.ay, hit.az))
        )
          return held(hit);
      }
    }
    const eye = 1.6;
    const dx = b.x - a.x,
      dy = b.y + eye - (a.y + eye),
      dz = b.z - a.z;
    const dist = Math.hypot(dx, dy, dz);
    const ux = dx / dist,
      uy = dy / dist,
      uz = dz / dist;
    let stop = -1;
    // A pair that was hidden is usually still hidden by the same hill or building. The stretch
    // of the new ray beside where the last one stopped is traced first: a hit there is a hit on
    // the whole ray (the answer is exactly "hidden"), found in 30 m instead of up to 1 km. No
    // hit says nothing, and the whole ray is traced as before.
    if (hit && !hit.visible && dist > 0) {
      const t = (hit.hx - a.x) * ux + (hit.hy - (a.y + eye)) * uy + (hit.hz - a.z) * uz;
      const t0 = Math.max(0, t - SIGHT_PROBE_M),
        t1 = Math.min(dist - 0.5, t + SIGHT_PROBE_M);
      if (t1 > t0) {
        const probe = world.raycast(
          a.x + ux * t0,
          a.y + eye + uy * t0,
          a.z + uz * t0,
          ux,
          uy,
          uz,
          t1 - t0,
        );
        if (probe) stop = t0 + probe.distance;
      }
    }
    if (stop < 0) {
      const ray = world.raycast(a.x, a.y + eye, a.z, dx, dy, dz, dist);
      if (ray && ray.distance < dist - 0.5) stop = ray.distance;
    }
    const visible = stop < 0;
    const hx = a.x + ux * stop,
      hy = a.y + eye + uy * stop,
      hz = a.z + uz * stop;
    if (hit) {
      hit.at = now;
      hit.visible = visible;
      if (visible) hit.seenAt = now;
      hit.hx = hx;
      hit.hy = hy;
      hit.hz = hz;
      hit.ax = a.x;
      hit.ay = a.y;
      hit.az = a.z;
      hit.bx = b.x;
      hit.by = b.y;
      hit.bz = b.z;
    } else
      this.cache.set(key, {
        at: now,
        visible,
        seenAt: visible ? now : -Infinity,
        ax: a.x,
        ay: a.y,
        az: a.z,
        bx: b.x,
        by: b.y,
        bz: b.z,
        hx,
        hy,
        hz,
      });
    return visible || (hit !== undefined && now - hit.seenAt < BR_RULES.fogHoldMs);
  }
  private nearCache = new Map<number, NearPair>();
  /**
   * Smoke clouds in play, as the clients draw them, for `near` (2026-11-14: a client that
   * simply does not draw smoke saw through it in the battle royale; 1v1 and 5v5 already hide
   * players behind smoke on the server). Rebuilt once a snapshot by `smoke`.
   */
  private smokes: Smoke[] = [];
  private smokesAt = NaN;
  private puffs = new Map<number, number[]>();
  smoke(state: Pick<BrMatchState, "nades">, world: StaticWorld, now: number) {
    if (this.smokesAt === now) return;
    this.smokesAt = now;
    this.smokes.length = 0;
    for (const n of state.nades)
      if (n.type === "smoke" && n.area && !n.done && now < n.area.until)
        this.smokes.push(brSmoke(n.id, n.area, world, this.puffs));
    if (this.puffs.size > this.smokes.length + 32)
      for (const id of [...this.puffs.keys()])
        if (!this.smokes.some((s) => s.id === id)) this.puffs.delete(id);
  }
  /** Since the room started (profiling): rays traced by `near`, its answers, and the hidden. */
  nearRays = 0;
  nearAsked = 0;
  nearHidden = 0;
  /** …and of the rays, those settled by their witness (one test) and by the short probe. */
  nearWitnessed = 0;
  nearProbed = 0;
  /**
   * Fog of war in the near ring (BR_RULES.fogAlwaysM … alwaysSendM): whether `b` is, or could
   * within a moment be, in `a`'s view. Conservative: any one clear ray of the seventeen reveals.
   * The same answer for both of a pair (one cache entry).
   */
  near(world: StaticWorld, a: DropBody, b: DropBody, ia: number, ib: number, now: number) {
    const visible = this.nearNow(world, a, b, ia, ib, now);
    this.nearAsked++;
    if (!visible) this.nearHidden++;
    return visible;
  }
  private nearNow(
    world: StaticWorld,
    a: DropBody,
    b: DropBody,
    ia: number,
    ib: number,
    now: number,
  ) {
    // (The pair in seat order whoever asks: the rays, and what stopped each, are the pair's.)
    if (ia > ib) {
      [a, b] = [b, a];
      [ia, ib] = [ib, ia];
    }
    const key = ia * 1000 + ib;
    let p = this.nearCache.get(key);
    if (p) {
      // Asked again for the same snapshot (the other of the pair): the same answer.
      if (p.at === now) return p.visible;
      p.at = now;
      const age = now - p.checked;
      // Once in view, sent a while longer (no flicker at a cover's edge).
      if (p.visible && age < BR_RULES.fogHoldMs) return true;
      // The world is static: a hidden pair neither of whom has moved is hidden still. (The
      // answer is traced again now and then whatever happened.)
      if (
        !p.visible &&
        !p.smoked &&
        age < FOG_STILL_MS &&
        Math.abs(a.x - p.ax) + Math.abs(a.y - p.ay) + Math.abs(a.z - p.az) < SIGHT_STILL_M &&
        Math.abs(b.x - p.bx) + Math.abs(b.y - p.by) + Math.abs(b.z - p.bz) < SIGHT_STILL_M
      )
        return false;
    } else {
      p = {
        at: now,
        checked: now,
        visible: false,
        ax: 0,
        ay: 0,
        az: 0,
        bx: 0,
        by: 0,
        bz: 0,
        kind: new Uint8Array(FOG_RAYS),
        box: new Int32Array(FOG_RAYS),
        stop: new Float32Array(FOG_RAYS).fill(-1),
        len: new Float32Array(FOG_RAYS),
        trunk: new Float32Array(FOG_RAYS * 5),
        smoked: false,
      };
      this.nearCache.set(key, p);
    }
    // A hidden pair moving is checked every snapshot (the late pop-in of 2026-11-13 was half
    // stale answers). That is cheap because of witnesses: each ray keeps what stopped it (a
    // box, a trunk, or the point where it went into the ground), and a pair hidden a moment ago
    // is almost always hidden by the same things. One test per ray says so exactly: a ray that
    // still meets its blocker is stopped there or earlier, whatever else lies along it. Only a
    // ray whose blocker no longer stands in its way is traced: first beside where it stopped
    // last time, then whole.
    const pair = p;
    pair.smoked = false;
    const smokes = this.smokes;
    const eye = 1.6,
      low = 0.15,
      mid = 1.0,
      chest = 1.4,
      top = 1.95,
      high = eye + BR_RULES.fogHighM;
    const hx = b.x - a.x,
      hz = b.z - a.z;
    const flat = Math.hypot(hx, hz) || 1;
    // Sideways of the line between them (unit, horizontal): a peek, and a shoulder.
    const px = (-hz / flat) * BR_RULES.fogPeekM,
      pz = (hx / flat) * BR_RULES.fogPeekM,
      sx = (-hz / flat) * FOG_SHOULDER_M,
      sz = (hx / flat) * FOG_SHOULDER_M;
    let index = 0;
    const clear = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
      const i = index++;
      const dx = x1 - x0,
        dy = y1 - y0,
        dz = z1 - z0;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (!(dist > 0.5)) return true;
      const ux = dx / dist,
        uy = dy / dist,
        uz = dz / dist;
      this.nearRays++;
      const kind = pair.kind[i]!,
        last = pair.stop[i]!;
      if (kind !== 0 && last >= 0) {
        if (kind === WITNESS_GROUND) {
          // Where it went into the ground last time, as a share of the ray (the ends of a pair
          // move a little; the hill between stays put): that point of the new ray under both
          // the ground the server uses and the ground the client draws, by a margin.
          const f = Math.min(last / (pair.len[i]! || dist), 1);
          const t = f * dist;
          if (t < dist - 0.5) {
            const x = x0 + ux * t,
              z = z0 + uz * t;
            const ground = Math.min(world.hf.heightAt(x, z), world.hf.meshAt(x, z, MESH_AT).y);
            const y = y0 + uy * t;
            // (In the mine the ground is far over both ends: only the rock under it counts.)
            if (y < ground - FOG_GROUND_DEPTH_M && !(world.mine && inVoid(world.mine, x, y, z))) {
              this.nearWitnessed++;
              pair.stop[i] = t;
              pair.len[i] = dist;
              return false;
            }
          }
        } else {
          const t = blockerDistance(
            world,
            kind === WITNESS_BOX ? pair.box[i]! : -1,
            kind === WITNESS_TRUNK ? pair.trunk.subarray(i * 5, i * 5 + 5) : undefined,
            x0,
            y0,
            z0,
            ux,
            uy,
            uz,
          );
          if (t < dist - 0.5) {
            this.nearWitnessed++;
            pair.stop[i] = t;
            pair.len[i] = dist;
            return false;
          }
        }
      }
      let hit: RayHit | null = null,
        from = 0;
      if (last >= 0) {
        const t0 = Math.max(0, last - SIGHT_PROBE_M),
          t1 = Math.min(dist - 0.5, last + SIGHT_PROBE_M);
        if (t1 > t0) {
          hit = world.raycast(x0 + ux * t0, y0 + uy * t0, z0 + uz * t0, ux, uy, uz, t1 - t0);
          from = t0;
          if (hit) this.nearProbed++;
        }
      }
      if (!hit) {
        from = 0;
        hit = world.raycast(x0, y0, z0, ux, uy, uz, dist);
        if (hit && hit.distance >= dist - 0.5) hit = null;
      }
      if (!hit) {
        pair.kind[i] = 0;
        pair.stop[i] = -1;
        // Clear of the world; through a cloud thick enough to hide a player (the 1v1/5v5 rule)?
        if (
          smokes.length &&
          smokeBlocks({ x: x0, y: y0, z: z0 }, { x: x1, y: y1, z: z1 }, smokes, now)
        ) {
          pair.smoked = true;
          return false;
        }
        return true;
      }
      pair.stop[i] = from + hit.distance;
      pair.len[i] = dist;
      if (hit.kind === "box" && hit.box !== undefined) {
        pair.kind[i] = WITNESS_BOX;
        pair.box[i] = hit.box;
      } else if (hit.kind === "trunk" && hit.trunk) {
        pair.kind[i] = WITNESS_TRUNK;
        pair.trunk.set(hit.trunk, i * 5);
      } else pair.kind[i] = WITNESS_GROUND;
      return false;
    };
    // (Both ways round: the answer is kept for the pair, and one may see the other's feet or
    // the top of their head from where the other's eye sees nothing.)
    const visible =
      clear(a.x, a.y + eye, a.z, b.x, b.y + eye, b.z) ||
      clear(a.x, a.y + eye, a.z, b.x, b.y + top, b.z) ||
      clear(a.x, a.y + eye, a.z, b.x, b.y + low, b.z) ||
      clear(a.x, a.y + eye, a.z, b.x, b.y + mid, b.z) ||
      clear(b.x, b.y + eye, b.z, a.x, a.y + top, a.z) ||
      clear(b.x, b.y + eye, b.z, a.x, a.y + mid, a.z) ||
      clear(b.x, b.y + eye, b.z, a.x, a.y + low, a.z) ||
      // A shoulder past a corner's edge, the head still behind it (most of what the thirteen
      // rays missed, 2026-11-14).
      clear(a.x, a.y + eye, a.z, b.x + sx, b.y + chest, b.z + sz) ||
      clear(a.x, a.y + eye, a.z, b.x - sx, b.y + chest, b.z - sz) ||
      clear(b.x, b.y + eye, b.z, a.x + sx, a.y + chest, a.z + sz) ||
      clear(b.x, b.y + eye, b.z, a.x - sx, a.y + chest, a.z - sz) ||
      clear(a.x + px, a.y + eye, a.z + pz, b.x, b.y + eye, b.z) ||
      clear(a.x - px, a.y + eye, a.z - pz, b.x, b.y + eye, b.z) ||
      clear(a.x, a.y + eye, a.z, b.x + px, b.y + eye, b.z + pz) ||
      clear(a.x, a.y + eye, a.z, b.x - px, b.y + eye, b.z - pz) ||
      clear(a.x, a.y + high, a.z, b.x, b.y + eye, b.z) ||
      clear(a.x, a.y + eye, a.z, b.x, b.y + high, b.z);
    // Rays after the clear one were not traced: what stopped them last time says nothing now.
    for (let i = index; i < FOG_RAYS; i++) {
      pair.kind[i] = 0;
      pair.stop[i] = -1;
    }
    pair.checked = now;
    pair.visible = visible;
    pair.ax = a.x;
    pair.ay = a.y;
    pair.az = a.z;
    pair.bx = b.x;
    pair.by = b.y;
    pair.bz = b.z;
    return visible;
  }
  forget() {
    this.cache.clear();
    this.nearCache.clear();
  }
}

/**
 * The view one seat receives: its own full state and the other participants it may know about
 * (PLAN §6.4): everyone within 300 m; from 300 m to 1 km with a clear line of sight; everyone
 * in the plane or in the air (seen against the sky from anywhere). Hidden players never leave
 * the server. Compact rows: [seat, x, y, z, phase].
 */
/** The zone for the client: the circle now, the next one, and when this step ends (server ms). */
function zoneView(state: BrMatchState, z: ZoneState) {
  const r = (v: number) => Math.round(v * 10) / 10;
  return {
    phase: z.phase,
    shrinking: z.shrinking,
    x: r(z.now.x),
    z: r(z.now.z),
    r: r(z.now.r),
    nx: z.next.x,
    nz: z.next.z,
    nr: z.next.r,
    until: Number.isFinite(z.until) ? state.planeAt + z.until : null,
    dps: z.dps,
    /** Phases in the plan (the last one is the final circle). */
    of: z.phases,
  };
}
export type BrZoneView = ReturnType<typeof zoneView>;

/** What one connection has been sent: loot it knows and the loadout version it has. */
export class BrSeatSync {
  readonly loot = new LootSync();
  kitVersion = -1;
  routeSent = false;
  /**
   * Vehicles: the row last sent, by vehicle id (only changes are sent again; undefined: not
   * with this connection). An array, not a Map: every view walks all ~185 vehicles for every
   * recipient, and the Map's lookups and deletes were 40 % of a view's own time (performance
   * audit 2026-11-14). Vehicle ids are their index in the match's list.
   */
  readonly vehicles: Array<string | undefined> = [];
  /** The aircraft's row last sent (undefined: none yet), and the tick it went out. */
  aircraftKey?: string;
  aircraftTick = -1;
  /** Doors: how much of the match's door log this connection has (−1: nothing yet). */
  doorsSent = -1;
  /** Panes: how much of the match's broken-pane log this connection has (−1: nothing yet). */
  panesSent = -1;
  /** Fences: how much of the match's broken-fence log this connection has (−1: nothing yet). */
  fencesSent = -1;
  /**
   * Half rate for far players (off unless the room turns it on): a player beyond the
   * always-send range goes out in every other view, the views in between name them in `held`
   * and the client carries them forward. A change of stance, weapon or state is never held.
   */
  farHalf = false;
  /** Views built for this connection (far players alternate on it, staggered by seat). */
  round = 0;
  /** The row last sent per far player. */
  readonly farSent = new Map<number, number[]>();
  /** Combat events this connection already has (sent at once, brFastEvents): not sent again. */
  readonly early = new WeakSet<object>();
  /** Tracker: the tick the footprints were last sent on, and whether any were. */
  tracksTick = -1e9;
  tracksShown = false;
  /** Enemy vehicle markers on the minimap (vehicle-markers.ts). */
  readonly markers = new MarkerSync();
}

/**
 * The occupied vehicles of this publication (vehicle-markers.ts): who is at the controls, by
 * the room's occupancy, not by movement. Wrecked, flooded and empty vehicles are not in it.
 */
function occupiedOf(state: BrMatchState, frame: BrViewFrame): OccupiedVehicle[] {
  if (frame.occupied) return frame.occupied;
  const list: OccupiedVehicle[] = [];
  for (const v of state.vehicles) {
    if (v.driver < 0 || v.destroyed || v.drowned) continue;
    const d = state.seats[v.driver];
    if (!d || d.dead || d.vehicle !== v.id) continue;
    list.push({
      id: v.id,
      cls: MARKER_CLASS_OF[v.kind],
      x: v.x,
      z: v.z,
      h: headingDeg(v.yaw),
      driver: v.driver,
      other: -1,
    });
  }
  const a = state.aircraft;
  if (a && !a.destroyed && a.pilot >= 0 && !state.seats[a.pilot]?.dead)
    list.push({
      id: AIRCRAFT_MARKER_ID,
      cls: MARKER_CLASS_OF.aircraft,
      x: a.x,
      z: a.z,
      h: headingDeg(aircraftYaw(a)),
      driver: a.pilot,
      other: a.passenger,
    });
  return (frame.occupied = list);
}

/**
 * The kill confirmation's distance (owner, 2026-11-27: "the distance of the kill in meters ...
 * from authoritative game events"): on every elimination by another player this tick (a shot,
 * the Karambit, a grenade, a vehicle), the straight line from the killer to the victim in whole
 * metres, from the server's own positions as the step ends. The gas, a fall and a player's own
 * grenade get none.
 */
export function stampKillDistances(state: BrMatchState) {
  for (const e of state.combat) {
    if (e.type !== "elim" || e.by === e.seat || e.m !== undefined) continue;
    const by = state.seats[e.by]?.body,
      victim = state.seats[e.seat]?.body;
    if (!by || !victim) continue;
    e.m = Math.round(Math.hypot(by.x - victim.x, by.y - victim.y, by.z - victim.z));
  }
}

/**
 * The combat events a player should not wait up to a snapshot interval (67 ms) for: their own
 * hits and the hits on them, and their own eliminations (netcode audit 2026-11-11). By seat;
 * the room sends each list at once and the next view leaves those events out (BrSeatSync.early).
 * Everything else, and everyone else's copy of these, goes out with the snapshot as before.
 */
export function brFastEvents(events: readonly BrMatchState["combat"][number][]) {
  const bySeat = new Map<number, BrMatchState["combat"][number][]>();
  const add = (seat: number, e: BrMatchState["combat"][number]) => {
    const list = bySeat.get(seat);
    if (list) list.push(e);
    else bySeat.set(seat, [e]);
  };
  for (const e of events) {
    if (e.type === "hit" || e.type === "hurt") {
      add(e.seat, e);
      if (e.victim !== e.seat) add(e.victim, e);
    } else if (e.type === "elim" && e.by !== e.seat) add(e.by, e);
  }
  return bySeat;
}

/** How far from a player the bullets' marks on the world are sent (m). */
export const MARK_SEND_M = 120;

/** The parts of a player row that are not position or facing: a change is sent at once. */
const ROW_STATE = [4, 6, 7, 8, 9, 10, 11, 12] as const;

const VEHICLE_KINDS = ["sedan", "suv", "pickup", "bike"] as const;
/**
 * Vehicle rows: [id, kind (0 sedan, 1 suv, 2 pickup, 3 bike), x, y, z, yaw, pitch, roll,
 * speed, health, max health, driver seat or −1, destroyed 0/1, condition (0 good, 1 used, 2 damaged),
 * steering wheel (−1…1), sideways slide (m/s), flat tyres (bits, vehicles.ts TYRES), vertical
 * speed (m/s), in the air 0/1, flooded 0/1, the suspension's travel (m, vehicles.ts
 * VEHICLES.suspension)]: the wheel, slide, vertical speed and travel let the driver's prediction
 * resume a slide, a jump or a bounce exactly where the server has it (the height to the mm), and
 * the springs drawn on everyone's screen.
 */
function vehicleRow(v: Vehicle) {
  const r = (n: number, k = 100) => Math.round(n * k) / k;
  return [
    v.id,
    VEHICLE_KINDS.indexOf(v.kind),
    r(v.x),
    r(v.y, 1000),
    r(v.z),
    r(v.yaw, 1000),
    r(v.pitch, 1000),
    r(v.roll, 1000),
    r(v.speed),
    Math.round(v.health),
    v.maxHealth,
    v.driver,
    v.destroyed ? 1 : 0,
    ["good", "used", "damaged"].indexOf(v.condition),
    r(v.steer ?? 0, 1000),
    r(v.slip ?? 0, 1000),
    v.flat ?? 0,
    r(v.vy ?? 0, 1000),
    v.air ? 1 : 0,
    v.drowned ? 1 : 0,
    r(v.sus ?? 0, 1000),
  ];
}

/** The loadout as the owner sees it (inventory screen, HUD, hotbar). */
export function kitView(s: BrSeat) {
  const k = s.kit,
    h = s.hands;
  const worn = (w: { item: string; durability: number } | null) =>
    w && { item: w.item, durability: Math.round(w.durability * 10) / 10 };
  return {
    hp: Math.round(k.hp * 10) / 10,
    active: k.active,
    guns: k.guns.map((g) => g && { ...g }),
    helmet: worn(k.armour.helmet),
    vest: worn(k.armour.vest),
    plates: k.armour.plates.map(worn),
    backpack: k.backpack,
    capacity: capacity(k),
    bag: k.bag.map((b) => ({ ...b })),
    heal: h.heal && { ...h.heal },
    reloadUntil: h.reloadUntil,
    // A tube magazine being loaded: the stage and when it began (the client's reload clip).
    ...(h.reloadUntil && h.shells ? { shells: { ...h.shells } } : {}),
    drawUntil: h.drawUntil,
    kills: s.kills,
    dead: s.dead,
    tablet: tabletOf(k),
    /** What a used-up tablet locked in (shown while no tablet is carried). */
    perks: k.perks ?? null,
    /** The Laser Sight switched off (L). */
    laserOff: !!k.laserOff,
    /** Painkillers working: the dose (when taken, on the server's clock, and ticks given). */
    regen: k.regen ? { ...k.regen } : null,
  };
}
export type BrKitView = ReturnType<typeof kitView>;

/**
 * What every view built at one moment shares (performance audit 2026-11-11): a player's row,
 * a vehicle's row and the head counts are the same for all hundred recipients, and building
 * them per recipient was a third of a full room's snapshot time. The room makes one frame per
 * publication and passes it to each brViewFor; nothing may step the match in between. Without
 * a frame every view builds its own (the same values).
 */
export type BrViewFrame = {
  rows: Array<number[] | undefined>;
  /** By vehicle id. */
  vehicles: Array<{ row: number[]; key: string } | undefined>;
  aircraft?: { row: number[]; key: string };
  /**
   * The occupied vehicles (and the aircraft with a pilot) for the minimap's enemy markers
   * (vehicle-markers.ts), built on the first view that asks: the same for every recipient.
   */
  occupied?: OccupiedVehicle[];
  /** Vehicle rows with the driver left out (−1), for viewers not allowed to know it, by id. */
  masked?: Array<{ row: number[]; key: string } | undefined>;
  aboard: number;
  alive: number;
  humans: number;
};
export function brViewFrame(state: BrMatchState): BrViewFrame {
  let aboard = 0,
    alive = 0,
    humans = 0;
  for (const s of state.seats) {
    if (s.body.phase === "plane") aboard++;
    if (!s.dead) alive++;
    if (!s.bot) humans++;
  }
  return { rows: [], vehicles: [], aboard, alive, humans };
}
/**
 * A body lying prone reaches 1.75 m behind its point (prone.ts PRONE_BODY), and the fog of war's
 * rays (BrSight.near) go to that point: a body whose head and shoulders are behind a corner
 * with its legs out in the open would be kept off the wire while it can be seen. One more ray,
 * from the eye to the middle of the legs, only for a lying body the fog has just called hidden.
 */
function proneSeen(world: StaticWorld, eye: DropBody, s: BrSeat) {
  const b = s.body;
  if (!b.prone && !b.proneT) return false;
  const [from, to] = PRONE_BODY.legs.span;
  const mid = (from + to) / 2;
  const x = b.x - Math.sin(s.yaw) * mid,
    y = b.y + 0.15,
    z = b.z - Math.cos(s.yaw) * mid;
  const ey = eye.y + eyeHeight(eye);
  const dx = x - eye.x,
    dy = y - ey,
    dz = z - eye.z;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (!(dist > 0.5)) return true;
  const hit = world.raycast(eye.x, ey, eye.z, dx, dy, dz, dist);
  return !hit || hit.distance >= dist - 0.3;
}
const cm = (v: number) => Math.round(v * 100) / 100;
/** A seat's row in this publication (built once, shared by every view that carries it). */
export function brFrameRow(state: BrMatchState, frame: BrViewFrame, seat: number) {
  return (frame.rows[seat] ??= playerRow(state.seats[seat]!));
}
/** One player as others see them (see the row layout at ROW_STATE and the client's reader). */
function playerRow(s: BrSeat) {
  const b = s.body;
  const gun = activeGun(s.kit);
  return [
    s.seat,
    cm(b.x),
    cm(b.y),
    cm(b.z),
    s.dead ? 5 : PHASE_CODE[b.phase],
    Math.round(s.yaw * 1000) / 1000,
    gun ? itemCode(gun.item) : -1,
    // Bit 1: crouched. Bit 2: Silent Steps on a run (the client hears it less far). Bit 4 is
    // the viewer's own (BR_OCCLUDED, set per view). Bit 8: lying prone or going down
    // (BR_PRONE; the way down and up is drawn by the client from when the bit changes).
    (b.crouched ? 1 : 0) +
      (!s.sprinting && perkOn(perksOf(s.kit), "silent-steps") ? 2 : 0) +
      (b.prone ? BR_PRONE : 0),
    // The vehicle driven, or the aircraft's seat as −2 (pilot) / −3 (passenger).
    s.vehicle ?? (s.cockpit !== undefined ? -2 - s.cockpit : -1),
    // Attachments are visible on other players' guns (a scope or a silencer is information
    // everyone gets the same way).
    gun?.optic ? itemCode(gun.optic) : -1,
    gun?.muzzle ? itemCode(gun.muzzle) : -1,
    // Worn gear shown on the character: helmet + 4 × vest + 16 × backpack level (0 = none),
    // 64 × the laser on the gun in hand (laserRow, 0–128), and 16384 while taking Painkillers
    // (nearby players hear it: the client plays its sounds from when the bit appears).
    // 32768 × the character skin's code's low three bits (character-skins.ts; bits 15–17, 0 =
    // the default), its fourth bit at 33554432 (bit 25: codes 8–15, from Whiskey Rose on):
    // cosmetic, sent with the gear so it arrives with the player and on a change only.
    // 262144 × the parachute skin's code (parachute-skins.ts; bits 18–19) the same way.
    wornLevel(s.kit.armour.helmet?.item) +
      4 * wornLevel(s.kit.armour.vest?.item) +
      16 * wornLevel(s.kit.backpack) +
      64 * laserRow(s) +
      (s.hands.heal?.item === "painkillers" && !s.dead ? 16384 : 0) +
      brSkinBits(skinCode(s)) +
      BR_CHUTE_UNIT * chuteCode(s) +
      // 1048576 × the gun in hand's weapon skin code (weapon-skins.ts; bits 20–22, 0 = none).
      BR_WEAPON_SKIN_UNIT * ((gun?.skin ?? 0) & 7) +
      // 8388608 × the player's Karambit skin (knifeSkinIndex; bits 23–24, 0 = the standard knife).
      BR_KNIFE_SKIN_UNIT * knifeCode(s) +
      // 67108864 × the backpack skin's code (backpack-skins.ts; bits 26–27, 0 = as modelled),
      // drawn on whichever level of pack is worn: cosmetic, on a change only like the others.
      BR_PACK_SKIN_UNIT * packCode(s),
    // The guns carried but not in hand, drawn on the back (owner, 2026-11-17: others must see
    // the shotgun on the back of a player holding the sniper): carriedRow.
    s.dead ? 0 : carriedRow(s.kit),
    // On a rope down a wall: the wall and how far into the stage or the hop (rappel.ts).
    ...(!s.dead && b.phase === "rappel" && b.rappel ? rappelRow(b.rappel) : []),
  ];
}
/**
 * The two main gun slots as worn on the back, the ones not in hand: (slot 1's item code + 1)
 * + 256 × (slot 2's + 1), 0 for an empty slot or the gun in hand. The pistol slot is left out
 * (the operator's thigh holster shows one). Read by the client's `readCarried`.
 */
/**
 * The Laser Sight on the gun in hand, as others see it (the gear field's bits from 6 up): 0 none,
 * 1 fitted with its beam off (switched off, or the gun lowered: healing, in a vehicle, on a
 * rope, swimming), 2 + q its beam on, q the player's view pitch in 127 steps over ±1.5 rad: the
 * one figure the beam needs that the row has not (the client draws it from the gun's emitter to
 * where it meets the world). Sent only in rows the viewer already gets, so it reveals nobody the
 * fog of war hides; the beam itself the viewer works out alone.
 */
export function laserRow(
  s: Pick<BrSeat, "kit" | "hands" | "body" | "dead" | "pitch"> & {
    vehicle?: number | null;
    cockpit?: number;
  },
) {
  const gun = activeGun(s.kit);
  if (!gun?.laser || s.dead) return 0;
  const on =
    !s.kit.laserOff &&
    (s.body.phase === "ground" || s.body.phase === "lift") &&
    (s.vehicle ?? null) === null &&
    s.cockpit === undefined &&
    !s.hands.heal;
  if (!on) return 1;
  const q = Math.round(((Math.max(-1.5, Math.min(1.5, s.pitch || 0)) + 1.5) / 3) * 126);
  return 2 + q;
}
/** The view pitch a laserRow code carries (radians), or null with the beam off. */
export function laserPitch(code: number) {
  return code >= 2 ? ((code - 2) / 126) * 3 - 1.5 : null;
}

/**
 * The gear field's skin bits (playerRow): the code's low three bits × BR_SKIN_UNIT (bits 15–17),
 * its fourth × BR_SKIN_HI_UNIT (bit 25, above the Karambit's bits 23–24), read with `brSkinOf`.
 * Codes 0–7 read exactly as before the fourth bit was added.
 */
export const BR_SKIN_UNIT = 32768;
export const BR_SKIN_HI_UNIT = 33554432;
/** A skin code (0–15) as the gear field carries it. */
export const brSkinBits = (code: number) =>
  BR_SKIN_UNIT * (code & 7) + BR_SKIN_HI_UNIT * ((code >> 3) & 1);
/** The gear field's weapon skin bits (the gun in hand), read with `brWeaponSkinOf`. */
export const BR_WEAPON_SKIN_UNIT = 1048576;
/** The gear field's Karambit skin bits (playerRow, bits 23–24), read with `brKnifeSkinOf`. */
export const BR_KNIFE_SKIN_UNIT = 8388608;
function knifeCode(s: Pick<BrSeat, "wskins" | "bot">) {
  return s.bot ? 0 : knifeSkinIndex(skinForGun(s.wskins, "karambit")) & 3;
}
/** The Karambit skin a player row's gear field carries (null: the standard knife). */
export const brKnifeSkinOf = (gear: number | undefined) =>
  knifeSkinByIndex(Math.floor((gear ?? 0) / BR_KNIFE_SKIN_UNIT) & 3);
/** The weapon skin code a player row's gear field carries for the gun in hand (0: none). */
export const brWeaponSkinOf = (gear: number | undefined) =>
  Math.floor((gear ?? 0) / BR_WEAPON_SKIN_UNIT) & 7;
function skinCode(s: Pick<BrSeat, "skin" | "bot">) {
  return s.bot || !s.skin ? 0 : (CHARACTER_SKINS[s.skin]?.code ?? 0) & 15;
}
/** The skin a player row's gear field carries. */
export function brSkinOf(gear: number | undefined): CharacterSkinId {
  const g = gear ?? 0;
  return skinFromCode(
    (Math.floor(g / BR_SKIN_UNIT) & 7) + 8 * (Math.floor(g / BR_SKIN_HI_UNIT) & 1),
  );
}
/** The gear field's parachute skin bits (playerRow, bits 18–19), read with `brChuteOf`. */
export const BR_CHUTE_UNIT = 262144;
function chuteCode(s: Pick<BrSeat, "chute" | "bot">) {
  return s.bot || !s.chute ? 0 : (PARACHUTE_SKINS[s.chute]?.code ?? 0) & 3;
}
function packCode(s: Pick<BrSeat, "pack" | "bot">) {
  return s.bot || !s.pack ? 0 : (BACKPACK_SKINS[s.pack]?.code ?? 0) & 3;
}
/** The backpack skin a player row's gear field carries (bits 26–27). */
export const brPackOf = packSkinOfGear;
export { BR_PACK_SKIN_UNIT };
/** The parachute skin a player row's gear field carries. */
export function brChuteOf(gear: number | undefined): ParachuteSkinId {
  return parachuteSkinFromCode(Math.floor((gear ?? 0) / BR_CHUTE_UNIT) & 3);
}

export function carriedRow(kit: BrSeat["kit"]) {
  const back = (i: 0 | 1) => {
    const g = kit.guns[i];
    return g && kit.active !== i ? g : null;
  };
  const code = (i: 0 | 1) => {
    const g = back(i);
    return g ? itemCode(g.item) + 1 : 0;
  };
  // Each back gun's weapon skin code (weapon-skins.ts, 0 none; bits 16–18 and 19–21): everyone
  // sees the skins on the guns worn on the back too (owner, 2026-12-02), read by `carriedSkins`.
  const skin = (i: 0 | 1) => (back(i)?.skin ?? 0) & 7;
  // And their attachments (owner, 2026-12-14: the AWP's scope was gone on a motorbike, where
  // the gun is on the back), 6 bits each from bit 22: carriedFits.
  const fit = (i: 0 | 1) => {
    const g = back(i);
    if (!g) return 0;
    return (
      Math.max(0, CARRIED_OPTICS.indexOf(g.optic as never) + 1) +
      8 * Math.max(0, CARRIED_MUZZLES.indexOf(g.muzzle as never) + 1) +
      (g.laser ? 32 : 0)
    );
  };
  return (
    code(0) +
    256 * code(1) +
    BR_CARRIED_SKIN_UNIT * (skin(0) + 8 * skin(1)) +
    BR_CARRIED_FIT_UNIT * (fit(0) + 64 * fit(1))
  );
}
/** The optics and muzzle devices a carried field names (by place, from 1; 0 none). */
const CARRIED_OPTICS = ["sight-red", "scope-4x", "scope-6x", "scope-15x"] as const;
const CARRIED_MUZZLES = ["silencer", "compensator", "flash-hider"] as const;
/** The carried field's first attachment bit (carriedRow): 2^22. */
export const BR_CARRIED_FIT_UNIT = 4194304;
/** The attachments on the two guns a carried field wears on the back. */
export function carriedFits(carried: number) {
  const k = Math.floor((carried || 0) / BR_CARRIED_FIT_UNIT);
  const one = (b: number) => ({
    optic: (CARRIED_OPTICS[(b & 7) - 1] ?? null) as ItemId | null,
    muzzle: (CARRIED_MUZZLES[((b >> 3) & 3) - 1] ?? null) as ItemId | null,
    laser: b & 32 ? ("laser" as ItemId) : null,
  });
  return [one(k & 63), one(Math.floor(k / 64) & 63)] as const;
}
/** The carried field's first skin bit (carriedRow). */
export const BR_CARRIED_SKIN_UNIT = 65536;
/** The weapon skin codes of the two guns a carried field wears on the back. */
export function carriedSkins(carried: number): [number, number] {
  const k = Math.floor((carried || 0) / BR_CARRIED_SKIN_UNIT);
  return [k & 7, (k >> 3) & 7];
}

/** Per-seat stamps of the view being built (brViewFor): seat → the view that carries them. */
let rowMark = new Int32Array(128),
  viewMarks = 0;
export function brViewFor(
  state: BrMatchState,
  world: StaticWorld,
  sight: BrSight,
  seat: number,
  now: number,
  sync?: BrSeatSync,
  frame: BrViewFrame = brViewFrame(state),
  maskHiddenNear = false,
) {
  sight.smoke(state, world, now);
  const me = state.seats[seat]!;
  const own = me.ownBody ?? me.body;
  // An eliminated player sees what the player they watch sees (spectating).
  const watched = me.dead && me.spectate !== undefined ? state.seats[me.spectate]! : me;
  const eye = watched.body;
  // Fog of war applies to a viewer on foot (BR_RULES.fogAlwaysM): from the air, a line or a
  // rope, or a vehicle's chase camera, the whole near ring can be in view.
  const onFoot =
    !seated(watched) && (eye.phase === "ground" || eye.phase === "swim" || eye.phase === "lift");
  // Iron Peak Mines: a player in the mine and one on the mountain over it (or on another level
  // of it) are not in the always-sent ring however close their plans are: the rock between
  // them decides, by the rays (owner's spec §12: nobody seen through the mountain).
  const mine = world.mine;
  const under = (p: DropBody) =>
    !!mine && p.y < world.hf.heightAt(p.x, p.z) - 0.5 && inVoid(mine, p.x, p.y + 0.3, p.z);
  const eyeUnder = under(eye);
  const ring = (b: DropBody, d: number) => {
    if (d > BR_RULES.fogAlwaysM) return false;
    if (!mine) return true;
    const bUnder = under(b);
    return bUnder === eyeUnder && (!bUnder || Math.abs(b.y - eye.y) < MINE_LEVEL_M);
  };
  const rows: number[][] = [];
  // Which seats this view carries (rows or held), for the vehicle rows' driver field below:
  // a stamp per seat instead of a set per view.
  const viewMark = (viewMarks = (viewMarks + 1) | 0 || 1);
  if (rowMark.length < state.seats.length) rowMark = new Int32Array(state.seats.length + 16);
  /** Far players this view (half rate on), and those of them left out of it. */
  const far = new Set<number>(),
    held: number[] = [];
  for (const s of state.seats) {
    if (s.seat === seat) continue;
    const b = s.body;
    // (Math.sqrt, not Math.hypot: this runs seats × recipients a snapshot, and hypot is slow.)
    const d = Math.sqrt((b.x - eye.x) ** 2 + (b.z - eye.z) ** 2);
    // Riders on the zip-line hang high over the valley, seen against the sky like fliers.
    const airborne =
      b.phase === "plane" ||
      b.phase === "freefall" ||
      b.phase === "parachute" ||
      b.phase === "zip" ||
      s.cockpit !== undefined;
    const send =
      s === watched ||
      airborne ||
      (d <= BR_RULES.alwaysSendM
        ? ring(b, d) ||
          !onFoot ||
          seated(s) ||
          state.phase !== "active" ||
          sight.near(world, eye, b, watched.seat, s.seat, now) ||
          proneSeen(world, eye, s)
        : d <= BR_RULES.sightSendM && sight.visible(world, eye, b, watched.seat, s.seat, now));
    // In the plane only the plane matters: aboard players are not drawn individually.
    if (!send || b.phase === "plane") continue;
    let row = (frame.rows[s.seat] ??= playerRow(s));
    // With canaries enabled, real nearby campers also have audio-only rows. The client must
    // not identify a synthetic player merely because it is not allowed to draw that row.
    // Copy per viewer: the shared frame must never hide this player from a different viewer.
    if (
      maskHiddenNear &&
      onFoot &&
      state.phase === "active" &&
      s !== watched &&
      !airborne &&
      !seated(s) &&
      ring(b, d) &&
      !sight.near(world, eye, b, watched.seat, s.seat, now) &&
      !proneSeen(world, eye, s)
    ) {
      row = row.slice();
      row[7] = (row[7] ?? 0) | BR_OCCLUDED;
    }
    if (sync?.farHalf && s !== watched && !airborne && d > BR_RULES.alwaysSendM) {
      far.add(s.seat);
      const last = sync.farSent.get(s.seat);
      if (last && (sync.round + s.seat) % 2 !== 0 && ROW_STATE.every((i) => last[i] === row[i])) {
        held.push(s.seat);
        rowMark[s.seat] = viewMark;
        continue;
      }
      sync.farSent.set(s.seat, row);
    }
    rows.push(row);
    rowMark[s.seat] = viewMark;
  }
  if (sync) {
    sync.round++;
    // A player who left the far range (or sight) starts over: their next far row is sent.
    for (const known of sync.farSent.keys()) if (!far.has(known)) sync.farSent.delete(known);
  }
  // Who this view shows (its rows and the far players held this round), for the events below:
  // built only when there is an event to ask about (most views have none).
  let shown: Set<number> | undefined;
  const seen = {
    has(s: number) {
      if (!shown) {
        shown = new Set(held);
        for (const r of rows) shown.add(r[0]!);
      }
      return shown.has(s);
    },
  };
  const combat = state.combat.filter((e) => {
    if (sync?.early.has(e)) return false;
    if (e.type === "act") return e.seat === seat;
    if (e.type === "elim") return true;
    if (e.type === "hit") return e.seat === seat || e.victim === seat || seen.has(e.victim);
    if (e.type === "hurt") return e.seat === seat || e.victim === seat;
    // Grenades: their flight and effects are public within the interest range.
    if (e.type === "nade") return Math.hypot(e.o[0] - eye.x, e.o[2] - eye.z) <= BR_RULES.sightSendM;
    if (e.type === "boom" || e.type === "area")
      return Math.hypot(e.x - eye.x, e.z - eye.z) <= BR_RULES.sightSendM;
    // Bullet marks: holes and rings are only seen up close.
    if (e.type === "mark") return Math.hypot(e.p[0] - eye.x, e.p[2] - eye.z) <= MARK_SEND_M;
    return (
      e.seat === seat ||
      Math.hypot(e.origin[0] - eye.x, e.origin[2] - eye.z) <= e.hearM ||
      seen.has(e.seat)
    );
  });
  const areas = state.nades
    .filter(
      (n) =>
        n.area && !n.done && Math.hypot(n.area.x - eye.x, n.area.z - eye.z) <= BR_RULES.sightSendM,
    )
    .map((n) => [n.id, n.type === "smoke" ? 0 : 1, n.area!.x, n.area!.y, n.area!.z, n.area!.until]);
  const withRoute = !sync?.routeSent;
  if (sync) sync.routeSent = true;
  let loot: { add: unknown[]; del: number[] } | undefined;
  let vehicles: { rows: number[][]; gone: number[] } | undefined;
  let aircraft: number[] | undefined;
  let markers: number[] | undefined;
  let doors: { open?: number[]; changes?: number[] } | undefined;
  let panes: { broken: number[]; fresh?: boolean } | undefined;
  let fences: { broken: number[]; fresh?: boolean } | undefined;
  let kit: BrKitView | undefined;
  let tracks: number[] | undefined;
  if (sync) {
    loot = sync.loot.diff(state.loot, eye.x, eye.z);
    // Enemy vehicle markers (vehicle-markers.ts): from the eye this view is built from, so a
    // spectator gets the watched player's and nobody else's; none for the dead who watch nobody.
    const ms = sync.markers;
    if (ms.eye !== watched.seat) {
      ms.eye = watched.seat;
      ms.ids = [];
    }
    let marked: readonly number[] = [];
    if (
      VEHICLE_MARKERS.phases.includes(state.phase) &&
      eye.phase !== "plane" &&
      !(watched.dead && watched === me)
    ) {
      const records: number[] = [];
      marked = markersFor(occupiedOf(state, frame), eye, watched.seat, ms, records);
      markers = markerUpdate(ms, marked, records, now);
    } else markers = markerUpdate(ms, marked, marked, now);
    const rows: number[][] = [],
      gone: number[] = [];
    const reach2 = (BR_RULES.sightSendM + 100) ** 2;
    for (const v of state.vehicles) {
      const known = sync.vehicles[v.id];
      if ((v.x - eye.x) ** 2 + (v.z - eye.z) ** 2 > reach2) {
        if (known !== undefined) {
          sync.vehicles[v.id] = undefined;
          gone.push(v.id);
        }
        continue;
      }
      let shared = frame.vehicles[v.id];
      if (!shared) {
        const row = vehicleRow(v);
        frame.vehicles[v.id] = shared = { row, key: row.join(",") };
      }
      // Who drives is told only to those already allowed to know it (anti-cheat, 2026-12-10):
      // the driver, a spectator watching them, a viewer the driver's own row goes to, and one
      // within the minimap marker's reach. To anyone else out to the row's 1.1 km the vehicle
      // moves with nobody known in it, so its row reveals no one the fog of war hides.
      if (
        v.driver >= 0 &&
        v.driver !== seat &&
        v.driver !== watched.seat &&
        rowMark[v.driver] !== viewMark &&
        !marked.includes(v.id)
      ) {
        const masked = (frame.masked ??= []);
        shared = masked[v.id] ??= (() => {
          const row = shared.row.slice();
          row[11] = -1;
          return { row, key: row.join(",") };
        })();
      }
      // The driver's own vehicle while the room's guesses of it are owed: as their real inputs
      // alone left it (workers/fps/br-guessed-drive.ts), with no `lead` to skip.
      if (me.ownVehicle && me.ownVehicle.id === v.id && v.driver === seat) {
        const row = vehicleRow(me.ownVehicle);
        shared = { row, key: row.join(",") };
      }
      const { row, key } = shared;
      if (key !== known) {
        sync.vehicles[v.id] = key;
        rows.push(row);
      }
    }
    if (rows.length || gone.length) vehicles = { rows, gone };
    // The aircraft: every change near (it is seen across the island), every third tick far.
    const a = state.aircraft;
    if (a) {
      const shared = (frame.aircraft ??= (() => {
        const row = aircraftRow(a);
        return { row, key: row.join(",") };
      })());
      const near = (a.x - eye.x) ** 2 + (a.z - eye.z) ** 2 < 1500 ** 2 || me.cockpit !== undefined;
      if (
        shared.key !== sync.aircraftKey &&
        (near || sync.aircraftTick < 0 || state.tick - sync.aircraftTick >= 3 || a.destroyed)
      ) {
        sync.aircraftKey = shared.key;
        sync.aircraftTick = state.tick;
        aircraft = shared.row;
      }
    }
    // Doors: every open door on the first view, then only the changes (id · 2 + open).
    if (state.doorOpen) {
      if (sync.doorsSent < 0) {
        const open: number[] = [];
        state.doorOpen.forEach((o, id) => o && open.push(id));
        doors = { open };
      } else if (state.doorLog.length > sync.doorsSent)
        doors = { changes: state.doorLog.slice(sync.doorsSent) };
      sync.doorsSent = state.doorLog.length;
    }
    // Panes: every broken one on the first view (if any), then the newly broken.
    if (state.paneBroken) {
      if (sync.panesSent < 0) {
        if (state.paneLog.length) panes = { broken: [...state.paneLog] };
      } else if (state.paneLog.length > sync.panesSent)
        panes = { broken: state.paneLog.slice(sync.panesSent), fresh: true };
      sync.panesSent = state.paneLog.length;
    }
    // Fences: as the panes.
    if (state.fenceBroken && state.fenceLog) {
      if (sync.fencesSent < 0) {
        if (state.fenceLog.length) fences = { broken: [...state.fenceLog] };
      } else if (state.fenceLog.length > sync.fencesSent)
        fences = { broken: state.fenceLog.slice(sync.fencesSent), fresh: true };
      sync.fencesSent = state.fenceLog.length;
    }
    if (sync.kitVersion !== me.kitVersion) {
      sync.kitVersion = me.kitVersion;
      kit = kitView(me);
    }
    // Tracker: the footprints near the carrier, a few times a second (never every tick); one
    // empty list when the perk stops or nothing is left, so the client clears its marks.
    if (state.tick - sync.tracksTick >= PERK_EFFECT.tracker.everyTicks) {
      sync.tracksTick = state.tick;
      const on = !me.dead && me.body.phase === "ground" && perkOn(perksOf(me.kit), "tracker");
      const prints = on ? trackerPrints(state, me, now) : [];
      if (prints.length || sync.tracksShown) tracks = prints;
      sync.tracksShown = prints.length > 0;
    }
  }
  const watchGun = watched.kit.active === -1 ? null : watched.kit.guns[watched.kit.active];
  return {
    v: 1,
    type: "br-snapshot",
    tick: state.tick,
    phase: state.phase,
    phaseAt: state.phaseAt,
    // The route never changes: sent once per connection.
    ...(withRoute ? { route: state.route } : {}),
    you: {
      seat,
      // Your own body exactly as the room keeps it (owner, 2026-11-12: "stairs in tight spaces
      // feel laggy"): the client replays its unacknowledged inputs from this state, and from
      // millimetres the replay drifted from the room's wherever the feet stood exactly on a
      // tread or the hull touched a wall (the rounded copy half a millimetre inside it, unstuck
      // a quarter metre sideways, corrected back every snapshot). Other players' rows stay mm.
      // (While the room still owes guessed steps for you, the body your real inputs alone left:
      // br-guessed-steps.ts. Then there are none to skip.)
      x: own.x,
      y: own.y,
      z: own.z,
      vy: own.velocityY,
      vx: own.vx,
      vz: own.vz,
      grounded: own.grounded,
      airCrouchOffset: own.airCrouchOffset ?? 0,
      crouched: own.crouched,
      ...(own.prone ? { prone: true } : {}),
      ...(own.proneT ? { proneT: own.proneT } : {}),
      phase: own.phase,
      ...(me.body.zip ? { zip: me.body.zip.ms } : {}),
      ...(me.body.zip?.id ? { zipLine: me.body.zip.id } : {}),
      ...(me.body.ladder ? { ladder: { ...me.body.ladder } } : {}),
      ...(me.body.rappel ? { rappel: { ...me.body.rappel } } : {}),
      ...(me.body.lift ? { lift: { ...me.body.lift } } : {}),
      seq: me.seq,
      ...(me.lead && !me.ownBody && !me.ownVehicle ? { lead: me.lead } : {}),
      recoil: {
        pitch: me.hands.recoilPitch,
        yaw: me.hands.recoilYaw,
        spray: me.hands.sprayCount,
        shotAt: me.hands.lastShotAt,
        updatedAt: me.hands.recoilUpdatedAt ?? now,
        shots: me.hands.shotsFired ?? 0,
      },
    },
    aboard: frame.aboard,
    // Before take-off: real players seated (the rest of the 100 are bots).
    ...(state.phase === "waiting" || state.phase === "starting" ? { humans: frame.humans } : {}),
    players: rows,
    ...(held.length ? { held } : {}),
    events: state.events.filter((e) => e.seat === seat || seen.has(e.seat)),
    now,
    combat,
    ...(loot && (loot.add.length || loot.del.length) ? { loot } : {}),
    alive: frame.alive,
    // Announced supply drops (everyone sees them on the map, warned AIRDROP.warnMs before the
    // crate appears): [id, x, z, ground, at, landAt, looted, ...the loot ids still in it].
    ...(state.drops.some((d) => now >= d.at - AIRDROP.warnMs)
      ? {
          drops: state.drops
            .filter((d) => now >= d.at - AIRDROP.warnMs)
            .map((d) => [
              d.id,
              d.x,
              d.z,
              d.ground,
              d.at,
              d.landAt,
              d.looted ? 1 : 0,
              ...(d.items ?? []).filter((id) => state.loot.items.has(id)),
            ]),
        }
      : {}),
    ...(vehicles ? { vehicles } : {}),
    // Enemy vehicle markers: the whole authorized list, flat (vehicle-markers.ts), only when it
    // changed; [] when the last one went.
    ...(markers ? { vm: markers } : {}),
    ...(aircraft ? { aircraft } : {}),
    ...(me.cockpit !== undefined ? { flying: me.cockpit } : {}),
    ...(doors ? { doors } : {}),
    ...(panes ? { panes } : {}),
    ...(fences ? { fences } : {}),
    ...(me.vehicle !== undefined ? { driving: me.vehicle } : {}),
    ...(state.zoneNow && now - state.planeAt >= routeMs(state.route)
      ? {
          zone: {
            ...zoneView(state, state.zoneNow),
            // This player's gas damage per second now (the exposure bonus included).
            hurt: Math.round(gasDps(state.zoneNow.dps, me.gasMs ?? 0) * 10) / 10,
          },
        }
      : {}),
    // Spectating in first person, as in 5v5 (owner, 2026-11-17: "look correct POV view just like
    // 5v5"): where the watched player looks, whether they aim, and their reload (server ms).
    ...(me.dead && me.spectate !== undefined
      ? {
          watch: {
            seat: watched.seat,
            ...(!watched.bot ? { userId: watched.id } : {}),
            name: watched.name,
            kills: watched.kills,
            pitch: Math.round((watched.pitch ?? 0) * 1000) / 1000,
            ...(watched.hands.aimSince && now >= watched.hands.aimSince ? { aim: 1 } : {}),
            ...(watched.hands.reloadUntil ? { reload: watched.hands.reloadUntil } : {}),
            bot: watched.bot,
            ...(watched.avatar ? { avatar: watched.avatar } : {}),
            hp: Math.round(watched.kit.hp),
            weapon: watchGun?.item ?? "knife",
            ...(watchGun ? { ammo: watchGun.mag } : {}),
          },
        }
      : {}),
    // The placement card (owner, 2026-11-16): the place an eliminated player finished in.
    ...(me.dead && me.place !== undefined
      ? { placed: { place: me.place, of: state.seats.length, damage: Math.round(me.damage) } }
      : {}),
    ...(state.phase === "ending" || state.phase === "completed"
      ? {
          result: {
            winner: state.winner,
            winnerName: state.winner >= 0 ? state.seats[state.winner]!.name : null,
            place: me.place ?? 1,
            of: state.seats.length,
            kills: me.kills,
            damage: Math.round(me.damage),
          },
        }
      : {}),
    // Smoke and flames burning now (so a reconnecting player sees them too).
    ...(areas.length ? { areas } : {}),
    ...(kit ? { kit } : {}),
    ...(tracks ? { tracks } : {}),
  };
}

// ------------------------------------------------------------------ checkpoints (PLAN §11.2)

/**
 * A checkpoint of a running match for Durable Object storage, so a restarted room resumes the
 * same match (positions, health, loadouts, loot on the ground, vehicles, zone, drops). The
 * route and zone plan are stored so pacing changes cannot retime running matches; bot landing targets are
 * retained because regenerating them from the remaining loot can redirect swimmers after a restart. Short-lived
 * state (grenades/projectiles in flight, lag-compensation history, bot decisions) starts fresh.
 */
export function checkpointBrMatch(state: BrMatchState, includeLoot = true) {
  // Searches going on are not saved: given up here too, so the match plays on as a restored one.
  botNavCheckpoint(state, state.minds);
  return {
    v: 1 as const,
    worldRevision: WORLD_ASSETS.revision,
    seed: state.seed,
    phase: state.phase,
    phaseAt: state.phaseAt,
    planeAt: state.planeAt,
    route: { ...state.route, durationMs: routeMs(state.route) },
    zone: state.zone,
    tick: state.tick,
    winner: state.winner,
    // (A body sent to its owner only while the room's guesses are owed: the room's, not kept.)
    seats: state.seats.map((s) => {
      if (!s.ownBody && !s.ownVehicle) return s;
      const copy = { ...s };
      delete copy.ownBody;
      delete copy.ownVehicle;
      return copy;
    }),
    landed: state.bots.map((b) => b.landed),
    bots: state.bots,
    /**
     * Ground loot as rows [id, x, y, z, rest] (2026-11-08: ~15k items; the per-item key names
     * alone took ~0.3 MB of the 2 MB Durable Object value).
     */
    // The room stores loot in separate chunks. When those chunks are unchanged,
    // avoid copying the whole island merely to discard it in splitCheckpoint.
    lootRows: includeLoot ? state.loot.checkpointRows() : [],
    vehicles: state.vehicles,
    /** The aircraft (null: none on this map; absent: not placed yet). */
    ...(state.aircraft !== undefined ? { aircraft: state.aircraft } : {}),
    drops: state.drops,
    minds: state.minds,
    /** Open door ids (null before the first tick made the door states). */
    doors: state.doorOpen ? [...state.doorOpen.keys()].filter((i) => state.doorOpen![i]) : null,
  };
}
export type BrCheckpoint = Omit<
  ReturnType<typeof checkpointBrMatch>,
  "route" | "zone" | "lootRows"
> & {
  route?: Route;
  zone?: ZonePlan;
  lootRows?: Array<[number, number, number, number, Loose]>;
  /** Checkpoints before 2026-11-08 kept whole item objects. */
  loot?: WorldItem[];
};

/** The checkpoint's ground loot, from either format. */
function checkpointLoot(c: BrCheckpoint): WorldItem[] {
  if (c.lootRows) return c.lootRows.map(([id, x, y, z, rest]) => ({ ...rest, id, x, y, z }));
  return c.loot ?? [];
}

export function restoreBrMatch(
  meta: WorldMeta,
  heightAt: (x: number, z: number) => number,
  c: BrCheckpoint,
  options: { zoneTimeScale?: number; open?: (x: number, z: number) => boolean } = {},
): BrMatchState {
  const loot = checkpointLoot(c);
  const state = createBrMatch(meta, c.seed, heightAt, loot, {
    ...options,
    vehicles: c.vehicles,
  });
  // Checkpoints predating saved plans used a 30 s flight and the 1,330 s full schedule.
  state.zone =
    c.zone ??
    planZone(meta, c.seed, heightAt, {
      timeScale: options.zoneTimeScale ?? 1,
      phases: LEGACY_ZONE_PHASES,
      open: options.open,
    });
  const first = state.zone.circles[1]!;
  state.route = c.route
    ? { ...c.route, durationMs: c.route.durationMs ?? 30_000 }
    : { ...planeRoute(c.seed, [first.x, first.z]), durationMs: 30_000 };
  if (!c.bots)
    state.bots = planDropBots(
      meta,
      state.route,
      c.seed,
      BR_RULES.seats,
      heightAt,
      first,
      loot.filter((i) => ITEMS[i.item].category === "weapon"),
    );
  Object.assign(state, {
    phase: c.phase,
    phaseAt: c.phaseAt,
    planeAt: c.planeAt,
    tick: c.tick,
    winner: c.winner,
    drops: c.drops,
    minds: c.minds,
  });
  if (c.aircraft !== undefined) state.aircraft = c.aircraft;
  c.seats.forEach((s, i) => Object.assign(state.seats[i]!, s));
  c.landed.forEach((l, i) => {
    if (state.bots[i]) state.bots[i]!.landed = l;
  });
  // Older checkpoints have only `landed`; new ones retain the original target even if a
  // weapon used to select it has since been picked up. Swimmers still steer toward it.
  if (c.bots)
    c.bots.forEach((bot, i) => {
      if (state.bots[i]) Object.assign(state.bots[i]!, bot);
    });
  // Doors: the open set is applied when the first tick knows how many doors there are.
  if (c.worldRevision === WORLD_ASSETS.revision && c.doors) state.restoredDoors = c.doors;
  return state;
}
