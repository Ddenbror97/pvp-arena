import { disposeFirstPersonSkins, setFirstPersonSkin } from "../first-person-skin";
import {
  brChuteOf,
  brKnifeSkinOf,
  brPackOf,
  brSkinOf,
  brWeaponSkinOf,
  carriedFits,
  carriedSkins,
} from "./match";
import {
  BACKPACK_SKIN_IDS,
  parseBackpackSkinId,
  withPackSkin,
  type BackpackSkinId,
} from "../backpack-skins";
import {
  isWeaponSkinId,
  WEAPON_SKINS,
  weaponSkinByCode,
  type SkinnableGun,
  type WeaponSkinId,
} from "../weapon-skins";
import { CHARACTER_SKINS, type CharacterSkinId } from "../character-skins";
import { prefetchSkinAssets } from "../character-skin-mesh";
import { skipWhileEmpty } from "../empty-pool";
import { inVoid, voidSector } from "./mine";
import { MINE_SECTORS } from "./mine-layout";
import { MINE_WATER } from "./mine-surface";
import { seagullAreas, seagullPresence } from "./seagulls";
import { clampPitch, mouseLook, moveAxes } from "@/lib/fps/look";
import { isMacOS, MouseResampler } from "@/lib/fps/mouse-resample";
import { BrAimRecoil, type BrRecoilState } from "./aim-recoil";
import { NEAR_MISS_M, passBy, SHOT_AT_GAP_MS } from "../shot-awareness";
import * as THREE from "three";
import { orderOpaqueByProgram } from "./draw-order";
import { provokeByFirstVertex } from "./provoking-vertex";
import { OWN_MATRICES, updateSceneRoots } from "./scene-transforms";
import type { ActEvent, BrAct } from "./actions";
import { AIRDROP } from "./airdrops";
import { createAtmosphere } from "./atmosphere";
import { sunLook } from "./sun";
import { GRASS_RANGE } from "./grass";
import { setTextureQuality, worldTextureScale } from "./texture-quality";
import { setGroundFootprint } from "./terrain";
import {
  dedicatedGpu,
  detectBrTier,
  gpuFellBackFrom,
  gpuLabel,
  recordBrSession,
  fairGrassTier,
  ROOMY_GPU_MS,
  tierLabel,
  tierPixelRatio,
} from "./quality-tier";
import { BrChaseLook, BrFollowHeight, BrFrameView, BrVehicleView } from "./frame-view";
import { capturePointer } from "../pointer-capture";
import {
  createSceneTarget,
  reversedDepthOptIn,
  STEADY,
  steadyWanted,
  type SteadyArgs,
  wantReversedDepth,
} from "./scene-target";
import { createSharpen, SHARPEN, sharpenWanted } from "./sharpen";
import { createBrAudio, SPAS12_CUE_LEAD_MS } from "./br-audio";
import { CanopyLook } from "./canopy-look";
import { BrStrides } from "./footsteps";
import { CRAWL_SOUND, STEP_RANGE_MAX, stepPace } from "./spatial-audio";
import type { EngineSource } from "./vehicle-audio";
import { brVisibleRows, brActorPriority, brRowRenderable, HeldRows } from "./remote-visibility";
import { setLowViewmodelPack } from "../authored-assets";
import { createBrViewmodel } from "./br-viewmodel";
import type { ShotEvent } from "./combat";
import { watchContextLoss } from "./context-loss";
import { DevOverlay, GpuTimer } from "./dev-overlay";
import { FramePacer, paceWanted } from "./frame-pacer";
import {
  DROP,
  newDropBody,
  planeAt,
  routeMs,
  STILL_WATER,
  waterBodyAt,
  waterSurface,
  stepDrop,
  type DropBody,
  type DropInput,
  type DropPhase,
  type Route,
} from "./drop";
import type { Gun } from "./inventory";
import {
  INVENTORY,
  ITEMS,
  magSize,
  type ItemId,
  type OpticDef,
  type WeaponDef,
  type WeaponId,
} from "./items";
import { loadIslandScene, type IslandScene } from "./island-scene";
import {
  defaultBinds,
  keyLabel,
  VIEW_RANGE,
  viewParams,
  type BrBinds,
  brResolutionScale,
} from "./br-settings";
import type { SoundMix } from "../settings";
import {
  COLLAPSE_S,
  createCanopy,
  createFarCanopies,
  DEPLOY_S,
  HARNESS_Y,
  DIVE_SWING,
  hangCanopy,
  landingSeen,
  hangPilot,
  loadCanopy,
  swingStep,
  type Canopy,
  type CanopyTemplate,
  type Swing,
} from "./canopy";
import { createCanopySmoke, LOW_AGL, type CanopySmoke } from "./canopy-smoke";
import { PARACHUTE_SKINS, parseParachuteSkinId, type ParachuteSkinId } from "../parachute-skins";
import { BrRemoteTimeline } from "./lag";
import { SnapshotClock } from "../network";
import { reloadLengthMs, reloadProgress, shellStage } from "./reload-progress";
import { SPAS12_RELOAD, spas12ClipTime } from "../spas12-animation";
import { createLootRenderer, type LootClient } from "./loot-renderer";
import { createNadeRenderer } from "./nade-renderer";
import { createTorchFlames } from "./torch-flames";
import { createAirdropSmoke } from "./airdrop-smoke";
import { createVehicleRenderer, kindOfRow } from "./vehicle-renderer";
import {
  ZIPLINE,
  ZIPLINES,
  zipLanding,
  zipLineAt,
  zipLineOf,
  zipRiderAt,
  type ZipLine,
  type ZipPose,
} from "./zipline";
import { createZiplineRenderer, type ZipRiderView } from "./zipline-renderer";
import { createRopeRenderer, type RopeClimberView } from "./rope-renderer";
import {
  rappelDrop,
  rappelNormal,
  rappelSeen,
  rappelSite,
  readRappelRow,
  type RappelSeen,
  type RappelSite,
  type RappelState,
} from "./rappel";
import { createRappelRopes } from "./rappel-rope";
import { poseRappelFigure, rappelFigure } from "./rappel-view";
import { loadRappelClip } from "../rappel-clip";
import { CrawlCycle, loadProneClip, proneDeathMs } from "../prone-clip";
import { crouchPressed, newStanceKeys, pronePressed, stanceCleared } from "./stance-keys";
import { PRONE, lying } from "./prone";
import { proneFits } from "./movement";
import { BR_PRONE } from "./remote-visibility";
import { eyeHeight as eyeOver } from "../map";
import { ROPE, ropeS, ropeTangent } from "./rope";
import { ROPE_CLIMB } from "../rope-climb";
import {
  climbAt,
  LADDER,
  LADDER_CYCLE,
  ladderHeight,
  ladderReachable,
  ladders,
  type LadderState,
} from "./ladders";
import {
  buttonAt,
  floorPassing,
  LIFT,
  liftCall,
  lifts,
  liftTarget,
  stopLabel,
  type LiftState,
} from "./lifts";
import { createLiftRenderer } from "./lift-renderer";
import { paneOwners, withPanes } from "./panes";
import { createFenceRenderer } from "./fence-renderer";
import { nearestBreaks, withFenceWalls } from "./fences";
import { createPaneRenderer } from "./pane-renderer";
import {
  spec,
  stepVehicle,
  vehicleGap,
  VEHICLES,
  withVehicles,
  type Vehicle,
  type VehicleKind,
} from "./vehicles";
import type { NadeEvent } from "./match";
import {
  AircraftClient,
  boardable,
  flightHud,
  type FlightHud,
  type FlightKeys,
  type FlightWire,
} from "./aircraft-client";
import { createAircraftRenderer } from "./aircraft-renderer";
import { withAircraft } from "./aircraft-world";
import { aero } from "./aircraft";
import type { AircraftSound } from "./aircraft-audio";
import { LOOT_GRAB_HEIGHT, lootInSight } from "./loot-reach";
import type { LootRow } from "./loot-world";
import { itemFromCode } from "./loot-world";
import {
  bareSnipers,
  fitCarriedGuns,
  fitCharacterGun,
  loadAttachmentParts,
  type AttachmentParts,
  type GunAttachments,
} from "./attachment-fit";
import {
  fitCharacterGear,
  gearModelObjects,
  gearModelsReady,
  loadGearModels,
  resetCharacterGearFits,
} from "./character-gear";
import { createOperatorFigure } from "./operator-figure";
import { createOperatorGunBatch } from "../operator-gun-batch";
import { createDoorRenderer } from "./door-renderer";
import { DOOR_REACH, doorOwners, hullOnDoor, rayDoor, withDoors } from "./doors";
import type { StaticWorld } from "./static-world";
import {
  brReplayAfter,
  perkInput,
  PHASE_CODES,
  type BrKitView,
  type BrPhase,
  type BrZoneView,
} from "./match";
import { PERK_EFFECT, perkOn } from "./perks";
import { createNadePreview } from "./nade-preview";
import { createTrackerRenderer } from "./tracker-renderer";
import { WORLD_HALF } from "./world";
import { warmPrograms } from "../program-warmup";
import { gridRefAt, MAP_SIZE, tacticalMapBuilder } from "./tactical-map";
import { MinimapVehicles, type DrawnMarker } from "./minimap-vehicles";
import { createCharacter, type CarryGun } from "../character";
import { SWIM_EYE } from "../swim-stroke";
import { createSwimSplash } from "./swim-splash";
import { createDamageFeedback } from "../damage-feedback";
import { anchorHit, createImpactEffects } from "../impacts";
import { createLaserBeams, laserBodyHit, lookDirection, type LaserBody } from "./laser-beam";
import { TREE_SNAP } from "./vegetation-renderer";
import { createMoverMask, markPlayers } from "./mover-mask";
import { characterLaserEmitter } from "./attachment-fit";
import { brFlierLead } from "./flier-playback";
import { laserPitch } from "./match";
import { regenOf } from "./regen";
import { PAINKILLER_CUES, PAINKILLER_SECONDS, painkillerProp } from "./painkiller-anim";
import { PAINKILLER_RANGE_M } from "./painkiller-audio";
import { EYE_HEIGHT, CROUCH_EYE_HEIGHT } from "../map";
import { pullDepth } from "./depth-bias";

/** The guns worn on the back (the Desert Eagle has the thigh holster). */
const CARRY_GUNS = new Set<string>(["ak47", "m4", "awp", "hunting", "mp5", "spas12"]);
/**
 * Guns lying near you whose pictures and weapon skin are readied before they are picked up
 * (br-arena gunsToReady): the nearest two kinds within 15 m, looked for every 300 ms. A gun's
 * pictures are about 100 MB on the GPU at the balanced tier, so not every kind on the island.
 */
const READY_GUNS_NEAR = 2;
const READY_GUNS_M = 15;
const GUNS_READIED_EVERY_MS = 300;
import { BrRenderBudget, LOW_TIER_SLOW_MS } from "./render-budget";
import { deathPose } from "../death-presentation";
import { LocalGrenadeHands } from "../grenades/grenade-timeline";
import { createWeaponKit } from "../weapon";
import { TICK_MS } from "../simulation";
import { KNIFE } from "../combat";
import { releaseSharedRifleTextures } from "../rifle-materials";
import { preloadWeaponSkin, releaseWeaponSkins } from "../weapon-skin-material";
import { startSkinPipeline } from "../skin-pipeline";
import {
  applyBackpackSkin,
  backpackSkinTier,
  preloadBackpackSkin,
  releaseBackpackSkins,
} from "./backpack-skin-material";
import { litLookup } from "../shared-release";
import { releaseSightLook } from "./sight-reticle";
import { setInstanceMatrix } from "../matrix-floats";

/**
 * The battle royale client (PLAN §7 Phase 2, LOOT-SPEC): Project Island, the plane, the local
 * player predicted with the shared drop simulation and reconciled to the server, the other
 * participants interpolated 110 ms behind (as in 1v1/5v5), loot on the ground, the first-person
 * guns with their attachments, shots, hits and pickups. The React page owns the socket, the
 * HUD and the inventory screen; this module owns the canvas and the loop (no per-frame React
 * state). Everything the player owns comes from the server (`kit`); the client only predicts
 * its own shots' sound and flash so firing feels immediate.
 */
export type CombatEvent = ShotEvent | ActEvent | NadeEvent;
export type BrView = {
  v: 1;
  type: "br-snapshot";
  tick: number;
  phase: BrPhase;
  phaseAt: number;
  /** Sent once per connection (it never changes). */
  route?: Route;
  you: {
    seat: number;
    x: number;
    y: number;
    z: number;
    vy: number;
    vx: number;
    vz: number;
    grounded: boolean;
    airCrouchOffset?: number;
    crouched: boolean;
    /** Lying prone or on the way down, and how far down (prone.ts; absent on the feet). */
    prone?: boolean;
    proneT?: number;
    phase: DropPhase;
    /** On the zip-line: the ride's elapsed time (ms; zipline.ts). */
    zip?: number;
    /** Which zip-line (absent: the first). */
    zipLine?: number;
    /** On a ladder: how far up and any step on or off (ladders.ts). */
    ladder?: LadderState;
    /** On a rope down a wall: the wall and how far down it (rappel.ts). */
    rappel?: RappelState;
    /** In a lift: which, between which stops, how far into the ride (lifts.ts). */
    lift?: LiftState;
    seq: number;
    /** Inputs after `seq` the room already stood in for with held movement (match.ts BrSeat). */
    lead?: number;
    recoil?: BrRecoilState;
  };
  aboard: number;
  /** Before take-off: real players seated (the rest of the 100 seats are bots). */
  humans?: number;
  /**
   * [seat, x, y, z, phase code (5: eliminated), yaw, gun item code or −1, crouched, vehicle or −1,
   * optic code or −1, muzzle code or −1].
   */
  players: number[][];
  /** Far players left out of this view at half rate (the room's BR_FAR_HALF_RATE). */
  held?: number[];
  events: Array<{ seat: number; phase: DropPhase }>;
  now?: number;
  combat?: CombatEvent[];
  loot?: { add: LootRow[]; del: number[] };
  kit?: BrKitView;
  /** Tracker perk: enemy footprints near you (x, y, z, yaw, age in tenths of a second each). */
  tracks?: number[];
  /** Smoke (0) and flames (1) burning now: [id, kind, x, y, z, until]. */
  areas?: number[][];
  alive?: number;
  /** The zone, with this player's gas damage per second now (exposure included). */
  zone?: BrZoneView & { hurt?: number };
  /** Eliminated: the player being watched. */
  watch?: {
    userId?: string;
    seat: number;
    name: string;
    kills: number;
    /** First-person spectating: their view's pitch, aiming (1), reload end (server ms). */
    pitch?: number;
    aim?: 1;
    reload?: number;
    avatar?: string;
    bot?: boolean;
    hp?: number;
    weapon?: string;
    ammo?: number;
  };
  /** An eliminated player's place, of how many started, and the damage they dealt. */
  placed?: { place: number; of: number; damage: number };
  result?: {
    winner: number;
    winnerName: string | null;
    place: number;
    /** How many started the match (players and bots). */
    of?: number;
    kills: number;
    damage: number;
  };
  /** Vehicles that changed or came into range (vehicle-renderer.ts rows), and those that left. */
  vehicles?: { rows: number[][]; gone: number[] };
  /**
   * Enemy vehicle markers for the minimap (vehicle-markers.ts): the whole authorized list,
   * [id, class, x, z, heading°] flat, sent only when it changed ([] when the last one went).
   */
  vm?: number[];
  /** The vehicle you drive. */
  driving?: number;
  /** The aircraft's row when it changed (aircraft.ts aircraftRow), and your seat in it. */
  aircraft?: number[];
  flying?: 0 | 1;
  /** Announced supply drops: [id, x, z, ground, at, landAt, looted, ...loot ids inside]. */
  drops?: number[][];
  /** Doors: every open id on the first view, then changes (id · 2 + open). */
  doors?: { open?: number[]; changes?: number[] };
  /** Broken window panes (panes.ts ids): all of them on the first view, then the new ones. */
  panes?: { broken: number[]; fresh?: boolean };
  /** Broken rail fence sections (fences.ts ids): as the panes. */
  fences?: { broken: number[]; fresh?: boolean };
};

export type BrPrompt = {
  /**
   * What E does: pick an item up, get into a vehicle, get out, open or close a door, take the
   * zip-line at Iron Peaks, get on a ladder, throw a rope down a wall from its roof's edge.
   */
  kind?:
    "item" | "enter" | "exit" | "door" | "zip" | "ladder" | "lift" | "crate" | "rappel" | "board";
  id: number;
  name: string;
  rarity: string;
  color: string;
  detail: string;
};
export type BrHud = {
  phase: BrPhase;
  myPhase: DropPhase;
  /** On the Iron Peaks climbing rope (myPhase "ladder"). */
  onRope?: boolean;
  /** Which zip-line you are riding (myPhase "zip"; zipline.ts ZIPLINES). */
  zipLine?: number;
  /** Riding a lift (myPhase "lift"): the floor passing, where it is going, which way. */
  lift?: { at: string; to: string; up: boolean } | null;
  /** Under the canopy: height above the ground below (m) and airspeed (km/h), for the gauges. */
  canopy: { agl: number; kmh: number } | null;
  /** Seconds until take-off (starting) or until the jump window opens / the plane ejects you. */
  countdown: number | null;
  jumpOpen: boolean;
  /** Before take-off: real players in this match (the other seats are bots). */
  humans: number | null;
  altitude: number;
  agl: number;
  speedKmh: number;
  kit: BrKitView | null;
  /** Rounds in the magazine (predicted between server updates). */
  mag: number | null;
  /** Aim-down-sights amount 0..1, and the full-screen scope while it is up. */
  aim: number;
  scope: { zoom: number; reticle: OpticDef["reticle"] | "awp" } | null;
  /** 0..1 progress of the reload or heal in hand, with its remaining seconds. */
  reload: { progress: number; left: number } | null;
  heal: {
    item: string;
    progress: number;
    left: number;
    /** The item's icon id and how to stop (Painkillers: "Taking Painkillers…", X). */
    icon?: string;
    cancel?: string;
  } | null;
  /** Painkillers working: seconds left of the dose (0–30), and whether a tick just healed. */
  regen?: { left: number; pulse: boolean } | null;
  prompt: BrPrompt | null;
  /** The player is on foot and may act (inventory, pickups). */
  onFoot: boolean;
  /** The gun in hand has its Laser Sight on: the hip-fire crosshair draws tighter. */
  laser?: boolean;
  /** Grenade in hand (key 4; left mouse overhand, right mouse underhand). */
  nade: "he" | "smoke" | "fire" | null;
  alive: number | null;
  zone: (BrZoneView & { hurt?: number; left: number | null; outside: boolean }) | null;
  /** Position and facing for the minimap (world metres; yaw radians). */
  me: { x: number; z: number; yaw: number };
  watch: BrView["watch"] | null;
  placed: BrView["placed"] | null;
  result: BrView["result"] | null;
  vehicle: {
    name: string;
    kmh: number;
    /** Top speed (km/h), for the speedometer's arc. */
    top: number;
    /** Which vehicle (the key hints show again for each one you get into). */
    id: number;
    health: number;
    max: number;
    bike: boolean;
    /** Tyres shot out. */
    flats: number;
  } | null;
  /** In the aircraft: its instruments, your seat and what E / F would do (aircraft-client.ts). */
  flight: FlightHud | null;
  /** Supply drops for the map: position and whether still falling. */
  drops: Array<{ x: number; z: number; falling: boolean }>;
  /**
   * The on-screen supply drop alert: a crate about to appear (`incoming`, seconds until its
   * fall starts), falling (seconds until it lands) or just landed; where (map grid) and how far.
   */
  airdrop: {
    stage: "incoming" | "falling" | "landed";
    seconds: number;
    /** How far through its stage (0 → 1): the warning, then the fall. */
    progress: number;
    grid: string;
    dist: number;
  } | null;
  /** The waypoint: distance (m) and bearing from the view (radians, clockwise). */
  waypoint: { dist: number; angle: number } | null;
  /** Items within reach (nearest first; only while the inventory is open). */
  nearby: BrNearby[];
  /** Compass heading of the view (radians, 0 north, clockwise). */
  heading: number;
};
export type BrKillWeapon =
  | "ak"
  | "m4"
  | "awp"
  | "hunting"
  | "mp5"
  | "deagle"
  | "spas12"
  | "knife"
  | "he"
  | "fire"
  | "gas"
  | "vehicle"
  | "fall";
/** An item within reach, for the inventory's nearby list. */
export type BrNearby = {
  id: number;
  item: ItemId;
  name: string;
  detail: string;
  color: string;
  rarity: string;
  category: string;
  qty: number;
  dist: number;
  /** Inside a supply crate (listed under the crate when it is opened). */
  crate?: boolean;
};
export type BrMapState = {
  me: { x: number; z: number; yaw: number; phase: DropPhase };
  zone: {
    x: number;
    z: number;
    r: number;
    nx: number;
    nz: number;
    nr: number;
    phase: number;
    of: number;
    shrinking: boolean;
    left: number | null;
  } | null;
  plane: { a: [number, number]; b: [number, number] } | null;
  drops: Array<{ x: number; z: number; falling: boolean }>;
  /** Enemy vehicles the room lets you see (minimap-vehicles.ts), as drawn this frame. */
  vehicles: readonly DrawnMarker[];
  waypoint: [number, number] | null;
  /** In Iron Peak Mines: on which level (1 the lower workings, 2 the upper); null outside. */
  mine: { level: 1 | 2 } | null;
};
export type BrFeed =
  | { kind: "toast"; text: string; tone: "ok" | "warn" }
  | { kind: "hit"; head: boolean; kill: boolean }
  | {
      kind: "kill";
      text: string;
      mine: boolean;
      /** Structured row (null killer: the gas). */
      killer: string | null;
      victim: string;
      weapon: BrKillWeapon;
      self: boolean;
      /** Killer to victim (m) from the server's elimination event; null: none (gas, a fall). */
      m: number | null;
    }
  /**
   * The local player eliminated another (the KILLED confirmation): once per victim seat, from
   * the server's elimination event (its name, weapon and distance).
   */
  | { kind: "confirm"; seat: number; victim: string; weapon: BrKillWeapon; m: number | null }
  | { kind: "eliminated"; by: string };

/**
 * The browser dropped the graphics context under a running match (a driver reset or a crash of
 * its graphics process: owner, 2026-11-15, "randomly the screen turned white"). The canvas is
 * blank until the context is offered back; the match itself keeps running.
 */
export type BrGraphics = {
  /** `stuck`: not offered back in time; only reloading the page can help. */
  state: "lost" | "restored" | "stuck";
  /** The GPU in use, as a name for people (after `restored`: the one it came back on). */
  gpu: string;
  /** The dedicated card the browser stopped using when it came back on a lesser GPU. */
  fellBackFrom: string | null;
};

export type BrArenaControls = {
  ready: Promise<void>;
  /** A small top-down picture of the island (data URL) for the minimap, once loaded. */
  mapImage(): string | null;
  /**
   * Your operator for the inventory's equipment panel, as you are kitted out now (helmet, vest,
   * backpack, the gun in hand with its attachments, or the Karambit): a PNG data URL, refreshed
   * while the inventory is open; null until it is ready.
   */
  operatorFigure(): string | null;
  /** The tactical map's base picture (tactical-map.ts), finished on first use. */
  tacticalMap(): HTMLCanvasElement | null;
  /** What the tactical map draws over its picture, at this instant (no React state). */
  mapState(): BrMapState;
  /**
   * The minimap's layer for the enemy vehicle markers (a callback ref: BrZone), drawn into by
   * the frame loop, never by React.
   */
  minimapLayer(layer: SVGGElement | null): void;
  /** The player's waypoint (world metres), or null to clear it. */
  setWaypoint(p: [number, number] | null): void;
  /** Take the pointer back after an overlay closes (from a key or click: a user gesture). */
  relock(): void;
  snapshot(view: BrView): void;
  /** Combat events sent ahead of the next snapshot (`br-fast`: your hits, hits on you). */
  fast(combat: NonNullable<BrView["combat"]>): void;
  setSender(send: ((message: string) => void) | null): void;
  onHud(listener: (hud: BrHud) => void): void;
  onFeed(listener: (event: BrFeed) => void): void;
  /** E on a supply crate: open the inventory, which lists what is in it. */
  onOpenCrate(listener: () => void): void;
  /** The browser took the graphics away mid-match, gave them back, or never did. */
  onGraphics(listener: (graphics: BrGraphics) => void): void;
  setSensitivity(value: number): void;
  /** Rebound keys (br-settings.ts). */
  setBinds(binds: BrBinds): void;
  /** View distance in metres: fog, far scenery, building detail, ground textures (br-settings.ts). */
  setViewDistance(metres: number): void;
  setVolume(value: number): void;
  /** Each kind of sound's level (settings.ts SoundMix: Esc → Audio). */
  setSoundMix(mix: SoundMix): void;
  /** The site's sound switch (lib/sound.ts), as in the 1v1 and Defuse the Bomb. */
  setMuted(muted: boolean): void;
  setScenePresented(presented: boolean): void;
  /** Your own character skin, as the server admitted you (br.functions brAdmission `skin`). */
  setOwnSkin(skin: unknown): void;
  /** Your own parachute skin, as the server admitted you (brAdmission `chute`). */
  setOwnChute(chute: unknown): void;
  /** Your backpack's skin (the ticket's, backpack-skins.ts): on whichever level you wear. */
  setOwnPack(pack: unknown): void;
  /** Your Karambit's weapon skin (from the admission; null: the standard knife). */
  setOwnKnife(skin: unknown): void;
  /**
   * Your weapon skins by gun (from the admission): readied while a gun of that kind lies near
   * you, before you pick it up and it takes your skin.
   */
  setOwnWeaponSkins(skins: unknown): void;
  /** Inventory screen open: the cursor is free and the gun is lowered (movement continues). */
  setInventoryOpen(open: boolean): void;
  /** Send an inventory action (equip, drop, heal…) to the server. */
  act(action: BrAct): void;
  /**
   * The scene's roots and how many objects each holds (performance checks: every object under
   * a visible root that does not keep its own matrices is recomposed every frame).
   */
  debugRoots(): Array<{ name: string; visible: boolean; objects: number; own: boolean }>;
  /** The predicted local body and unacknowledged inputs (tests and the dev overlay). */
  debug(): {
    body: DropBody;
    /** Where the camera is (headless checks of the chase camera), and where your body is drawn. */
    camera: [number, number, number];
    /** Which way the camera faces (unit vector). */
    facing: [number, number, number];
    shown: [number, number, number];
    /** Your own figure and canopy as drawn, and your view's heading (parachute-lab.mjs). */
    figure: THREE.Object3D;
    canopy: THREE.Object3D | null;
    yaw: number;
    pending: number;
    loot: number;
    geometries: number;
    textures: number;
    programs: number;
    /** Your canopy's skin as drawn, whether it is open, and its smoke so far (parachute-lab). */
    chute: { skin: string; open: boolean; nozzles: number; smoke: Record<string, unknown> | null };
    /** Hardware tier this arena was created with, why, and the GPU's name (quality-tier.ts). */
    tier: string;
    tierReason: string;
    /** Frame pacing (frame-pacer.ts): refreshes a frame, the refresh interval (ms), and why. */
    pace: { n: number; refresh: number; reason: string; enabled: boolean };
    gpu: string;
    visibleRemotes: number;
    fullActors: number;
    standIns: number;
    renderer: unknown;
    /** Spectating: the watched seat as drawn this frame (null: not spectating). */
    watch: {
      seat: number;
      pov: boolean;
      phase: string | null;
      pos: [number, number, number] | null;
      yaw: number;
      vehicle: number;
      vehiclePos: [number, number, number] | null;
      vehicleYaw: number;
      aircraft: [number, number, number] | null;
    } | null;
    /** The view camera and your own character's root (diagnostics). */
    view?: {
      camera: unknown;
      me: unknown;
      zipBlend: number;
      ropeBlend: number;
      rappelBlend: number;
      rappelRopes: number;
      others: unknown[];
    };
    scene: unknown;
  };
  /** Point the camera (headless checks). */
  look(yaw: number, pitch: number): void;
  /** Frame pacing on or off (frame-pacer.ts; tools: the perf lab's before and after). */
  pace(on: boolean): void;
  /** Tears everything down; returns the renderer's geometry/texture counts left after it. */
  dispose(): { geometries: number; textures: number };
};

/**
 * Ambience: measured every AMBIENCE_MS over a 5 × 5 grid AMBIENCE_STEP metres apart (an 80 m
 * square of land cover); the snowfall fades in as the ground climbs from the mountain's upper
 * slopes to the snow line (terrain.ts paints snow from 395 m).
 */
const AMBIENCE_MS = 250;
/** The vehicle camera: how close it may come in (m), and how far it keeps from a wall. */
const CHASE_MIN_BOOM = 1.2,
  CHASE_WALL_GAP = 0.35;
/**
 * The longest frame whose time the fixed 30 Hz input steps make up (ms): the gap in a player's
 * inputs the room bridges with held movement (workers/fps/br-input.ts HOLD_MS). Longer (a hidden
 * tab), the rest is dropped.
 */
const INPUT_CATCH_UP_MS = 250;
/** A weapon switch the room's kit has not shown yet is sent again after this long (ms). */
const SWITCH_RESEND_MS = 450;
/** The waves' sound: full within SHORE_NEAR_M of the water, gone at SHORE_FAR_M (15 yards). */
const SHORE_NEAR_M = 2;
const SHORE_FAR_M = 13.7;
const AMBIENCE_STEP = 20;
const SNOW_AMBIENCE = [320, 390] as const;
/** The jungle's sound fades out over this far beyond Forgotten Ruins' radius. */
const JUNGLE_FADE_M = 90;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** First person under the canopy: the canopy sits this much higher (its lines above the view). */
const FP_LIFT = 1;
/** Full animated characters for the nearest players; the rest are cheap stand-ins (PLAN §7). */
const CHARACTERS = 16;
const MAX_PLAYERS = 100;
const BASE_FOV = 75;
/** The time constant (ms) of the driving view's widening with the speed (see `driveFov`). */
const DRIVE_FOV_MS = 250;
/**
 * Spectating: a change of view of the same player (into a vehicle, out of it, off the ground)
 * is eased over this long, and their view's heading and pitch follow the snapshots' with this
 * time constant (ms).
 */
const WATCH_BLEND_MS = 380;
const WATCH_VIEW_MS = 35;
/**
 * Spectating: a cut to another player lands on ground whose grass is not scattered yet, and
 * the grass scatters all of it before that frame is drawn (grass.ts: "never growing in"): one
 * frame of 42–111 ms on every change of player (measured 2026-11-28). The grass round the next
 * player is scattered beforehand instead, this much of each frame's time (ms), and the cut
 * waits for it, at most this long (ms) from the change: whatever is still missing then is
 * scattered on the cut, as before.
 */
const WATCH_PREPARE_MS = 5;
const WATCH_HOLD_MS = 700;
/**
 * Phases a watched player is seen from their own eyes: the ones they see from their own eyes
 * themselves. On the zip-line, a climbing rope and a rope down a wall their own view is from
 * behind (owner's specs), and from their eyes a spectator rode a line with no hands, no handle
 * and no trolley, looking wherever the rider's camera pointed (spectator audit 2026-11-27):
 * those are watched from behind too, the body, the trolley and the rope in the picture.
 */
const POV_PHASES = new Set(["ground", "swim", "ladder", "lift"]);

function detailOf(item: {
  item: ItemId;
  qty: number;
  durability?: number;
  mag?: number;
  extMag?: ItemId | null;
}) {
  const d = ITEMS[item.item];
  switch (d.category) {
    case "weapon":
      return `${d.short} · ${item.mag ?? 0}/${magSize({ item: item.item as WeaponId, extMag: item.extMag ?? null })}`;
    case "ammo":
    case "heal":
    case "grenade":
      return `${d.short} · ×${item.qty}`;
    case "helmet":
    case "vest":
      return `Level ${d.level} · ${Math.round(item.durability ?? d.durability)}/${d.durability}`;
    case "plate":
      return `Durability ${Math.round(item.durability ?? d.durability)}/${d.durability}`;
    case "backpack":
      return `${d.slots} slots`;
    default:
      return d.short;
  }
}

/** A 256 px top-down map of the island from the heightfield (land shaded by height, water). */
/** Why this graphics mode was chosen, for the F3 window (quality-tier.ts reasons). */
function tierWhy(reason: string) {
  return reason === "gpu name"
    ? "picked from the graphics card"
    : reason === "override"
      ? "set by you"
      : reason === "probe"
        ? "picked by a speed test"
        : reason === "slow last session"
          ? "lowered: the last match ran slowly"
          : reason === "fast last sessions"
            ? "raised: recent matches had room to spare"
            : reason === "memory"
              ? "limited by this computer's memory"
              : reason === "processor"
                ? "limited by this computer's processor"
                : reason === "default"
                  ? "default"
                  : reason;
}

function drawMap(island: IslandScene) {
  const N = 256;
  const c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d")!;
  const img = g.createImageData(N, N),
    px = img.data;
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = -WORLD_HALF + ((i + 0.5) / N) * 2 * WORLD_HALF,
        zz = -WORLD_HALF + ((j + 0.5) / N) * 2 * WORLD_HALF;
      const h = island.hf.heightAt(x, zz);
      const o = (j * N + i) * 4;
      const k = Math.min(1, h / 260),
        land = h >= 0.5;
      px[o] = land ? 92 + k * 70 : 38;
      px[o + 1] = land ? 112 + k * 50 : 72;
      px[o + 2] = land ? 70 + k * 60 : 98;
      px[o + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  g.strokeStyle = "rgba(220,214,190,0.55)";
  g.lineWidth = 1;
  for (const r of island.meta.roads) {
    if (!r.points.length) continue;
    g.beginPath();
    r.points.forEach(([x, zz], i) => {
      const px = ((x + WORLD_HALF) / (2 * WORLD_HALF)) * N,
        pz = ((zz + WORLD_HALF) / (2 * WORLD_HALF)) * N;
      if (i) g.lineTo(px, pz);
      else g.moveTo(px, pz);
    });
    g.stroke();
  }
  return c.toDataURL("image/png");
}

/**
 * The low tier's anti-aliasing (2026-11-24): without any, Intel UHD's picture crawled and
 * blinked at edges, roof lines and the ground as the camera moved. "fxaa" (default): FXAA in
 * the present pass (scene-target.ts FXAA_LOW_GLSL); "msaa2" / "msaa4": 2× / 4× MSAA; "off": none, as before.
 * localStorage "br-low-aa" picks one (comparisons).
 *
 * The balanced tier too since the medium audit (2026-11-25), with the lite steadying pass:
 * measured at its 1600 × 900, with 4× MSAA the ground and the trees crawled more (the
 * sharpening pushes every sample apart, and alpha-tested leaves get no MSAA), the steadying
 * pass needed a depth resolve of the four samples (3 ms on Intel UHD), and the frame cost
 * 4–9 ms more on Intel; with FXAA the same views crawled about half as much and looked as
 * sharp (claude/final-medium-graphics-render-performance-audit.md). localStorage "br-mid-aa"
 * picks another for it.
 */
function lowTierAa(key = "br-low-aa"): "fxaa" | "msaa2" | "msaa4" | "off" {
  try {
    const v = localStorage.getItem(key);
    if (v === "msaa2" || v === "msaa4" || v === "off") return v;
  } catch {
    // storage blocked: the default
  }
  return "fxaa";
}

/** Whether three reads each program's link and compile logs at its first draw (see its use). */
function shaderLogWanted(): boolean {
  if (import.meta.env?.DEV === true) return true;
  try {
    return localStorage.getItem("br-shader-log") === "on";
  } catch {
    return false;
  }
}

export function createBrArena(
  host: HTMLElement,
  base: string,
  progress: (value: number, label: string) => void,
): BrArenaControls {
  // A 14 km world and a 10 cm near plane exhaust ordinary depth precision at aerial distances.
  // Reversed-Z into a float depth target where the browser supports it (scene-target.ts, the
  // default since 2026-11-16: it keeps the GPU's early depth test); logarithmic depth on the
  // canvas elsewhere, or with localStorage "br-depth" = "log".
  const reversedDepth = wantReversedDepth(reversedDepthOptIn());
  // The hardware tier decides what cannot change later: canvas MSAA and texture sizes
  // (quality-tier.ts). Nothing that hides or reveals a player depends on it.
  const tier = detectBrTier();
  // F3: which graphics mode and GPU this is (the first question when the picture looks coarse).
  const tierRows: ReadonlyArray<readonly [string, string]> = [
    ["Quality", `${tierLabel(tier.tier)} (${tierWhy(tier.reason)})`],
    ...(tier.choice === "auto"
      ? []
      : [
          ["Auto would be", `${tierLabel(tier.auto.tier)} (${tierWhy(tier.auto.reason)})`] as const,
        ]),
    ["Card", gpuLabel(tier.gpu) || "unknown"],
  ];
  const renderer = new THREE.WebGLRenderer({
    antialias: !reversedDepth && tier.tier !== "low",
    powerPreference: "high-performance",
    reversedDepthBuffer: reversedDepth,
    logarithmicDepthBuffer: !reversedDepth,
    // The foliage's mark for the sharpening (sharpen.ts markFoliage).
    stencil: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  // A program's first draw without reading its link and compile logs (vehicle audit,
  // 2026-12-08). three reads them (`checkShaderErrors`) with synchronous GL calls, and each
  // waits for the GPU process to finish everything queued before it: on the owner's Intel UHD
  // in play that is 7–35 ms a call (measured in Chrome 158 there, against nothing for a
  // compiled program's uniform and attribute tables, which the browser has cached). Driving
  // into Downtown, the eight new programs of a streamed near LOD made a frame of 124 ms, 109 of
  // them in those reads; into Crossroads 67 ms, 54. The logs only print an error, and a program
  // that does not link draws nothing either way. Read in development, or with localStorage
  // "br-shader-log" = "on".
  renderer.debug.checkShaderErrors = shaderLogWanted();
  // Opaque draws by program, then material (draw-order.ts).
  const drawOrder = orderOpaqueByProgram(renderer);
  // Flat varyings from a triangle's first vertex: no geometry shader behind the trees' programs
  // on Windows (provoking-vertex.ts).
  const provoking = provokeByFirstVertex(renderer);
  setTextureQuality(renderer, tier.tier);
  // The first-person pictures at half size where the world's are (authored-assets.ts): one
  // pack is fetched and decoded, the one this tier draws.
  setLowViewmodelPack(worldTextureScale() < 1);
  // The low and balanced tiers' anti-aliasing (lowTierAa): FXAA in the present pass by default.
  const lowAa =
    tier.tier === "low" ? lowTierAa() : tier.tier === "balanced" ? lowTierAa("br-mid-aa") : null;
  const sceneTarget = renderer.capabilities.reversedDepthBuffer
    ? createSceneTarget(renderer, lowAa === "msaa2" ? 2 : lowAa && lowAa !== "msaa4" ? 0 : 4, {
        fxaa: lowAa === "fxaa",
      })
    : null;
  // Sharpening over the finished scene (sharpen.ts). Not on the low tier, where a fullscreen
  // pass is not free, and not with the offscreen scene target (its own present pass).
  const sharpen =
    !sceneTarget && tier.tier !== "low" && sharpenWanted() ? createSharpen(renderer) : null;
  // EXPERIMENTAL: on the reversed-Z path the same sharpening is done in its present pass.
  const sharpenPresent = () =>
    tier.tier !== "low" && sharpenWanted()
      ? brResolutionScale(budget.scale) < 1
        ? SHARPEN.scaledStrength
        : SHARPEN.strength
      : 0;
  const sharpenScene = () =>
    sharpen?.apply(brResolutionScale(budget.scale) < 1 ? SHARPEN.scaledStrength : SHARPEN.strength);
  // The steadying pass (scene-target.ts STEADY): in the air, where a town, a forest and the
  // ground are a pixel a piece and sparkle as you move. Eased in and out over a few frames, so
  // the picture does not change at once as you jump or land. Also on the low tier since
  // 2026-11-24: its 720p made the towns below the plane and the parachute blink like fairy
  // lights on Intel UHD (owner), and in the air the GPU has room for the pass (the plane and
  // the canopy drew in 9–12 ms there, against 15–22 ms on the ground).
  // On foot too (2026-11-24, owner: the airfield's apron from eye height "blurry and flicker"):
  // from STEADY.foot.near metres on, only the shimmer, run before the weapon pass.
  // The low tier runs the cheaper pass (STEADY_LITE), on foot too since the release audit
  // (2026-11-24, Intel UHD at 720p): the full pass cost 1.6–2.4 ms there, the lite one 0.5–0.8
  // ms, and it held the buildings' flicker as well (Bauhaus facade −79 %, the ruins −89 %; the
  // ground's FXAA picture as before). One variant in the air and on foot: no shader to compile
  // as you land.
  const steadyOn = !!sceneTarget && steadyWanted();
  // (The balanced tier too: it draws with FXAA, and the lite pass needs no depth resolve.)
  // The lite pass also holds the standing world's edges from frame to frame (STEADY.edge,
  // 2026-12-06, owner on Intel UHD: "edges of the specific items that flimmer when character
  // is walking, looking around"): without MSAA a window frame, a roof line or a tower was a
  // jump too big for the pass's shimmer rule and shown as drawn, a pixel on and a pixel off
  // as the view moved. What moves on its own is marked first (`movers` below, mover-mask.ts).
  const steadyLite = tier.tier === "low" || tier.tier === "balanced";
  let steadyNow = 0;
  const steadyArgs = (aloft: boolean, dtMs: number): SteadyArgs | null => {
    if (!steadyOn) return null;
    // Not in or beside a smoke cloud (nade-renderer.ts smokeNear): eased out before you reach it.
    const to = nadeFx.smokeNear() ? 0 : STEADY.strength;
    steadyNow += (to - steadyNow) * Math.min(1, dtMs / 250);
    if (Math.abs(to - steadyNow) < 0.01) steadyNow = to;
    if (steadyNow <= 0) return null;
    // (The edge hold eases out and in with the rest of the pass.)
    const hold = STEADY.edge.strength * (steadyNow / STEADY.strength);
    return aloft
      ? { camera, strength: steadyNow, lite: steadyLite, hold }
      : {
          camera,
          strength: steadyNow,
          ...STEADY.foot,
          lite: steadyLite,
          hold,
        };
  };
  renderer.domElement.style.cssText = "display:block;width:100%;height:100%";
  host.appendChild(renderer.domElement);
  // Being shot, on your own screen (damage-feedback.ts): the direction crescents, the red edge
  // flash and the low-health blood, in a layer over the canvas and under the HUD.
  const damageFx = createDamageFeedback(host, {
    reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
  });
  // A steady beat where the machine cannot draw every refresh (frame-pacer.ts).
  const pacer = new FramePacer(paceWanted());
  // The adaptive resolution (render-budget.ts): lowered only where the GPU is the bottleneck.
  // The low tier keeps its 720p unless the game would fall under 30 fps (LOW_TIER_SLOW_MS).
  const budget = new BrRenderBudget({
    resolution: brResolutionScale,
    slowMs: tier.tier === "low" ? LOW_TIER_SLOW_MS : undefined,
    probe: tier.tier === "low",
  });
  /** The drawing buffer's size, each frame (the ground's filter footprint: setGroundFootprint). */
  const drawSize = new THREE.Vector2();
  /** When the match left the lobby (frame clock), for the budget's warm-up; null in the lobby. */
  let playingSince: number | null = null;
  /** For the next session's tier: time played, and time at the budget's floor (ms). */
  let playedMs = 0,
    floorMs = 0,
    /** Time with room to spare (quality-tier.ts recordBrSession): may raise Auto a step. */
    roomyMs = 0;
  const gpu = new GpuTimer(renderer.getContext() as WebGL2RenderingContext);
  const overlay = new DevOverlay(host, false);
  const scene = new THREE.Scene();
  // Players, vehicles, canopies and falling crates, marked for the lite steadying pass's edge
  // hold: nothing that moves on its own is held (mover-mask.ts).
  const movers = steadyOn && steadyLite ? createMoverMask(scene) : null;
  const camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.1, 14000);
  const hemisphere = new THREE.HemisphereLight(0xc9dcf0, 0x5a5040, 1.15);
  scene.add(hemisphere);
  // The sun (sun.ts): the light, the sky and the water's mirror image all follow it.
  const sunNow = sunLook();
  const sun = new THREE.DirectionalLight(sunNow.light, sunNow.intensity);
  sun.position.copy(sunNow.direction).multiplyScalar(1000);
  scene.add(sun);
  // Gradient sky and distant ranges; the fog fades the island into the same horizon haze.
  const atmosphere = createAtmosphere(sunNow);
  scene.add(atmosphere.root);
  scene.background = atmosphere.haze;
  scene.fog = new THREE.Fog(atmosphere.haze, 1800, 9500);
  /**
   * Iron Peak Mines (mine-renderer.ts): with no way out in view the sky is not drawn, and the
   * daylight on bodies, guns and loot fades with the distance from the portals (the rock's own
   * light is baked; the lamps' warmth stays as a low fill).
   */
  const mineDark = new THREE.Color(0.012, 0.013, 0.016);
  const applyMineView = () => {
    const v = island?.mineView();
    if (!v) return;
    atmosphere.root.visible = v.outdoor;
    // (A far way out in view, the island not drawn: its opening shows the sky's colour.)
    scene.background = v.outdoor || v.sky ? atmosphere.haze : mineDark;
    hemisphere.intensity = 1.15 * (0.32 + 0.68 * v.daylight);
    sun.intensity = sunNow.intensity * v.daylight;
  };
  // Character skins (skin-pipeline.ts): kept for the match, readied a frame at a time before
  // they are first drawn, put on one a frame. The pooled bodies hand skins from player to player:
  // before, each time a skin's last wearer left view it was disposed, then parsed and uploaded
  // again when the next came near (Intel UHD: frames of 200–500 ms, cosmetics audit 2026-12-05).
  const skins = startSkinPipeline({
    renderer,
    camera,
    scene,
    lost: () => context.lost,
    views: () => (viewmodel ? { scene: viewmodel.viewScene, camera: viewmodel.viewCamera } : null),
  });
  // As in 1v1/5v5, do not repeat a whole-scene walk in every render pass.
  scene.updateMatrixWorld(true);
  scene.matrixWorldAutoUpdate = false;
  // The card this match started on is remembered, so the settings can say when the browser has
  // since stopped using it (quality-tier.ts gpuFellBackFrom).
  gpuFellBackFrom(tier.gpu);
  const gpuNow = () => {
    try {
      const gl = renderer.getContext();
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      return String(
        (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) ?? "",
      );
    } catch {
      return "";
    }
  };
  const startedOn = gpuLabel(tier.gpu);
  let graphicsListener: ((graphics: BrGraphics) => void) | null = null;
  /** A match that lost its graphics says nothing about what this hardware holds. */
  let graphicsLost = false;
  const context = watchContextLoss(renderer, {
    scene,
    camera,
    onLost: () => {
      graphicsLost = true;
      // The one place this is ever diagnosed from: what the renderer held when it went.
      console.warn("[br] graphics context lost", {
        gpu: startedOn,
        ...renderer.info.memory,
        programs: renderer.info.programs?.length ?? 0,
        seconds: Math.round(performance.now() / 1000),
      });
      graphicsListener?.({ state: "lost", gpu: startedOn, fellBackFrom: null });
    },
    onRestored: () => {
      gpu.reset();
      const now = gpuLabel(gpuNow());
      const fellBack = dedicatedGpu(startedOn) && !!now && !dedicatedGpu(now);
      console.warn("[br] graphics context restored", { was: startedOn, now });
      graphicsListener?.({
        state: "restored",
        gpu: now || startedOn,
        fellBackFrom: fellBack ? startedOn : null,
      });
    },
    onStuck: () => graphicsListener?.({ state: "stuck", gpu: startedOn, fellBackFrom: null }),
  });
  const audio = createBrAudio(base);
  const strides = new BrStrides();
  /** The camera's direction for the listener, and others' engines as heard (reused). */
  const listenAt = new THREE.Vector3();
  const engineSources: EngineSource[] = [];

  const resize = () => {
    const w = host.clientWidth || innerWidth,
      h = host.clientHeight || innerHeight;
    const scale = brResolutionScale(budget.scale);
    renderer.setPixelRatio(tierPixelRatio(tier.tier, w, h, devicePixelRatio, scale));
    renderer.setSize(w, h, false);
    sceneTarget?.resize();
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(host);
  resize();

  // ------------------------------------------------------------------ state
  let island: IslandScene | null = null;
  let loot: LootClient | null = null;
  let viewmodel: ReturnType<typeof createBrViewmodel> | null = null;
  /** The attachment pack (other players' guns; the viewmodel loads the same file). */
  let attachmentParts: AttachmentParts | null = null;
  let vehiclesFx: ReturnType<typeof createVehicleRenderer> | null = null;
  let doorsFx: ReturnType<typeof createDoorRenderer> | null = null;
  /** The zip-line (zipline-renderer.ts) and its landing platform's top. */
  let zipFx: ReturnType<typeof createZiplineRenderer> | null = null;
  /** The lifts drawn: cabs, doors, call panels and displays (lift-renderer.ts). */
  let liftFx: ReturnType<typeof createLiftRenderer> | null = null;
  /** The breakable panorama glass (pane-renderer.ts; its broken flags feed the physics view). */
  let paneFx: ReturnType<typeof createPaneRenderer> | null = null;
  /** The countryside's rail fences breaking (fence-renderer.ts: hidden sections, planks). */
  let fenceFx: ReturnType<typeof createFenceRenderer> | null = null;
  let trackFx: ReturnType<typeof createTrackerRenderer> | null = null;
  let zipLandY = 0;
  /**
   * The zip-line camera: 0 first person … 1 the elevated follow view (eased in on taking hold,
   * out after the landing), its damped offset from the rider, and the ride's start (client).
   */
  let zipBlend = 0;
  let zipCamSet = false;
  const zipCam = new THREE.Vector3();
  let zipRiding = false;
  /** The ride's clock as drawn (ms; -1 off the line). */
  let zipShownMs = -1;
  /** Where your body was drawn this frame (debug). */
  const shown = new THREE.Vector3();
  /** The Iron Peaks climbing rope (rope-renderer.ts). */
  let ropeFx: ReturnType<typeof createRopeRenderer> | null = null;
  let torchFx: ReturnType<typeof createTorchFlames> | null = null;
  const ropeClimbers: RopeClimberView[] = [];
  /**
   * The rope's third-person camera (owner's spec §4): 0 first person … 1 the orbit view (eased in
   * on taking hold, out once off the rope), its damped offset from the climber, and the view as
   * first person had it (blended from).
   */
  let ropeBlend = 0;
  let ropeCamSet = false;
  /**
   * The rappel (rappel.ts): the same blend for its camera (above you and out from the wall,
   * looking down the descent), your figure on the wall, the ropes drawn (yours and others'),
   * and the roof's edge the prompt found (asked a few times a second, not every frame).
   */
  let rappelBlend = 0;
  let rappelCamSet = false;
  let rappelAt = 0;
  const rappelCam = new THREE.Vector3();
  const rappelLook = new THREE.Vector3();
  const myRappel = rappelFigure();
  const myRappelMotion = {
    rappel: myRappel.motion,
    primary: "none" as const,
    weapon: "rifle" as const,
    back: undefined as readonly [CarryGun | null, CarryGun | null] | undefined,
    pack: 0,
    vest: 0,
  };
  const mySeen = {} as RappelSeen;
  let rappelRopes: ReturnType<typeof createRappelRopes> | null = null;
  let rappelHere: RappelSite | null = null;
  let rappelAsked = 0;
  const rappelAskedAt: [number, number, number, number] = [NaN, 0, 0, 0];
  /** Each rappel as last heard (seat, −1 yours): the stage, how far into it, and the height
   * the last boot went on the wall at. Its sounds play once each as the descent passes them. */
  const rappelHeard = new Map<number, { stage: string; of: number; y: number }>();
  const rappelAtBuf: [number, number, number] = [0, 0, 0];
  const myHeard = {} as RappelSeen;
  const ropeCam = new THREE.Vector3();
  const ropeFpPos = new THREE.Vector3();
  const ropeFpQ = new THREE.Quaternion();
  const ropeUp = new THREE.Quaternion();
  const ropePivot = new THREE.Vector3();
  /** When you took hold of a ladder (ms; 0 off it). */
  let ladderAt = 0;
  /** First person on a ladder: the head leaned back off the rungs (m), and which way. */
  let ladderLean = 0;
  let ladderLeanYaw = 0;
  /** The last rung each climber passed (seat; -1 you), for the steps' sound. */
  const rungSeen = new Map<number, number>();
  /** When each climber's hand last took the rope (ms): the grab's level follows the pace. */
  const ropeGrabAt = new Map<number, number>();
  let zipStartedAt = 0;
  let zipPrevSpeed = 0;
  const zipSwing = { angle: 0, rate: 0 };
  const zipPoseMe = {} as ZipPose;
  const zipPoseOther = {} as ZipPose;
  /** Others' rides seen on the deck (seat → client time first seen), for the reach and pull. */
  const zipSeen = new Map<number, number>();
  const zipRiders: ZipRiderView[] = [];
  const zipEuler = new THREE.Euler(0, 0, 0, "YXZ");
  const zipLocal = new THREE.Vector3();
  const zipFpPos = new THREE.Vector3();
  const zipFpQ = new THREE.Quaternion();
  /** Door states as the server sent them, and the island with them closed (prediction, rays). */
  let doorOpen = new Uint8Array(0);
  /**
   * Doors this player has just used, open or shut here before the server says so (owner,
   * 2026-11-10: "opening doors sometimes pushes the character"). The door used to stay shut
   * in the prediction for a round trip, the body stopped against it, and when the server's
   * door arrived the replayed inputs carried it through in one lunge. The use request reaches
   * the server ahead of every later input, so opening it here at once is what the server
   * will do; `seq` is the last input sent before it (those are replayed with the door as it
   * was), `id` −1 a request nothing was guessed for.
   */
  const doorGuesses: Array<{ id: number; was: number; seq: number; at: number }> = [];
  const setDoorHere = (id: number, open: number) =>
    doorsFx?.apply({ changes: [id * 2 + open] }, doorOpen);
  let solidView: StaticWorld | null = null;
  const solid = () => solidView ?? island!.island.solid;
  // Placed sounds are muffled through the world (spatial-audio.ts): one ray from the camera as
  // a sound starts, through the island as it stands (doors as they are), never continuously.
  audio.setOccluder((ax, ay, az, bx, by, bz) => {
    if (!island) return false;
    const dx = bx - ax,
      dy = by - ay,
      dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    return len > 1 && solid().raycast(ax, ay, az, dx, dy, dz, len - 0.6, true) !== null;
  });
  // Iron Peak Mines: which side of the mountain's rock a sound is on (br-audio.ts hears one
  // on the other side through it).
  audio.setUnderTest((x, y, z) => {
    const m = island ? solid().mine : null;
    return !!m && y < solid().hf.heightAt(x, z) && inVoid(m, x, y, z);
  });
  /** The flooded cave's water over the point's floor (its level), or null (mine-surface.ts). */
  const mineWaterAt = (x: number, y: number, z: number) => {
    const m = island ? solid().mine : null;
    if (!m || y >= MINE_WATER.level) return null;
    return MINE_SECTORS[voidSector(m, x, y + 0.3, z)] === MINE_WATER.sector
      ? MINE_WATER.level
      : null;
  };
  /** The vehicle you drive, predicted like your body (vehicles.ts runs here too). */
  let car: Vehicle | null = null;
  /** The Island Airfield's aircraft: rows, your seat, the pilot's prediction and cameras. */
  const flight = new AircraftClient();
  const planeSound = { stallWarn: false } as AircraftSound;
  let aircraftFx: ReturnType<typeof createAircraftRenderer> | null = null;
  /** In a seat (a vehicle's or the aircraft's): no walking, no weapons. */
  const seatedMe = () => !!car || flight.seat !== null;
  const nadeFx = createNadeRenderer(scene, (cue, at) => audio.grenade(cue, at));
  // A landed supply crate's green marker smoke, until someone takes from it (airdrop-smoke.ts).
  const dropSmoke = createAirdropSmoke(scene);
  /** Grenade in hand: key 4 draws one (again: the next type carried); 1/2 back to the guns. */
  let nadeHand: "he" | "smoke" | "fire" | null = null;
  let send: ((message: string) => void) | null = null;
  let hudListener: ((hud: BrHud) => void) | null = null;
  let feedListener: ((event: BrFeed) => void) | null = null;
  let openCrateListener: (() => void) | null = null;
  /** Loot ids inside landed supply crates (from the snapshot's drop rows). */
  const crateLoot = new Set<number>();
  const feed = (e: BrFeed) => feedListener?.(e);
  let latest: BrView | null = null;
  let route: Route | null = null;
  let kit: BrKitView | null = null;
  let mySeat = -1;
  const body: DropBody = newDropBody();
  const aimRecoil = new BrAimRecoil();
  let seq = 0;
  const pending: Array<{ seq: number; input: DropInput; clock: number }> = [];
  /** Visual offset after a correction, decayed toward zero (no camera pops). */
  const correction = new THREE.Vector3();
  /** In the air a correction up to this far is eased, not snapped (reconcile). */
  const AIR_EASED_M = 90;
  /**
   * How much later than you send it the room applies an input, on its own clock as this client
   * reads it (a round trip and the wait for a tick): the least of the last snapshots' "your
   * input `seq` was in by now" against when that input was made. NaN before the first.
   */
  const inputLag = { samples: [] as number[], ms: NaN };
  /**
   * Where the server put you against where you predicted you were, on foot (F3 window): the
   * times (performance.now) and sizes of the last 10 s of corrections over 5 cm. One sprint
   * step is 25 cm: a run of them is the room losing or repeating your steps (owner,
   * 2026-12-12: sprinting "getting interrupted"), none is a smooth link.
   */
  const footCorrections: Array<{ at: number; m: number }> = [];
  /**
   * Out of the drop plane: how far along its track the room lets you go beyond where you
   * pressed (the plane flies 225 m/s for that input lag: 20 to 45 m). The prediction leaves
   * the plane there too, so the first snapshot after the jump has nothing to move, and you are
   * drawn from the door to it over a quarter of a second, as the plane's speed carrying you on
   * while the canopy opens. Kept while the jump's input may still be replayed.
   */
  const exitCarry = { x: 0, z: 0, set: false };
  /**
   * The vehicles in view, solid to your own body as they are on the server (vehicles.ts
   * withVehicles). Without them a parked car was walked into here and the room's correction
   * pushed you back out (owner, 2026-11-29: "its like bouncing the player back"). Rebuilt when a
   * snapshot moves them (vehicleGen), never per query.
   */
  let vehicleGen = 0,
    footVehiclesGen = -1,
    footVehicles: readonly Vehicle[] = [];
  let walkView: StaticWorld | null = null;
  const walkSolid = () => walkView ?? solid();
  /** One step of your own prediction on foot or in the air (live, and replayed in reconcile). */
  const stepOwn = (input: DropInput, planeMs: number) => {
    const aboard = body.phase === "plane";
    const change = stepDrop(walkSolid(), island!.meta, route!, body, input, planeMs, TICK_MS);
    if (aboard && change === "parachute" && exitCarry.set) {
      body.x += exitCarry.x;
      body.z += exitCarry.z;
    }
    return aboard && change === "parachute";
  };
  /** Where you and your vehicle are drawn this frame, between the 30 Hz steps (frame-view.ts). */
  const frameView = new BrFrameView();
  const vehicleView = new BrVehicleView();
  /** The driving view's widening with the speed (degrees), eased (DRIVE_FOV_MS). */
  let driveFov = 0;
  /** The movement keys held now, for the frame view: no key edges are consumed. */
  const heldInput: DropInput = { forward: 0, strafe: 0, yaw: 0 };
  /** Eye height, eased (a crouch does not snap the camera 65 cm in one frame). */
  const swimSplash = createSwimSplash(scene);
  // The held grenade's arc and where it comes down (nade-preview.ts).
  const nadePreview = createNadePreview(scene);
  // Bullets' marks on the world (impacts.ts): holes, debris, sparks, rings on the water. The
  // server finds the water (combat.ts bulletMark); the holes are pulled toward the eye, which
  // works in every depth mode here (depth-bias.ts).
  const impacts = createImpactEffects(scene, {
    marks: 160,
    decalDepth: (m) => pullDepth(m, 2e-4),
    waterAt: () => null,
  });
  const MARK_SURFACE = ["concrete", "wood", "ground", "water", "metal"] as const;
  // Laser Sight beams and dots (laser-beam.ts): yours, and the nearest others' with theirs on.
  // The performance tier draws fewer of the others' and not as far.
  const LASER_RANGE = (ITEMS.laser as { rangeM: number }).rangeM;
  const laserFx = createLaserBeams(scene, tier.tier === "low" ? 5 : 9);
  const LASER_OTHERS = tier.tier === "low" ? 4 : 8;
  const LASER_SEEN_M = tier.tier === "low" ? 80 : 120;
  laserFx.range = LASER_SEEN_M;
  const splash = (x: number, y: number, z: number, strength: number) =>
    swimSplash.add(x, y, z, strength);
  let parachuteLandingArmed = false;
  let parachuteLandedAt = -Infinity;
  /** The first frame on foot's pictures are all on the GPU (viewmodel.warmTextures). */
  let footPicturesSent = false;
  /** The guns whose pictures and skins are readied (gunsToReady), as a key, and when. */
  let warmGunsKey = "",
    gunsReadiedAt = -Infinity;
  const gunsReadied: Pick<Gun, "item" | "optic" | "muzzle" | "skin" | "laser">[] = [];
  const warmItems: string[] = [];
  /**
   * The guns to have ready before they come into the hand: the ones carried, and on foot the
   * nearest READY_GUNS_NEAR guns lying within READY_GUNS_M of you (not ones of a kind already
   * carried). Fills gunsReadied.
   */
  function gunsToReady(air: boolean) {
    gunsReadied.length = 0;
    for (const g of kit?.guns ?? []) if (g) gunsReadied.push(g);
    if (air || !loot) return gunsReadied;
    const near: { g: Pick<Gun, "item" | "optic" | "muzzle" | "skin" | "laser">; d: number }[] = [];
    for (const i of loot.items.values()) {
      if (ITEMS[i.item]?.category !== "weapon") continue;
      if (gunsReadied.some((g) => g.item === i.item)) continue;
      const d = Math.hypot(i.x - body.x, i.z - body.z);
      if (d > READY_GUNS_M || Math.abs(i.y - body.y) > READY_GUNS_M) continue;
      const g = {
        item: i.item as Gun["item"],
        optic: (i.optic ?? null) as Gun["optic"],
        muzzle: (i.muzzle ?? null) as Gun["muzzle"],
        ...(i.laser ? { laser: i.laser as NonNullable<Gun["laser"]> } : {}),
        ...(i.skin ? { skin: i.skin } : {}),
      };
      near.push({ g, d });
    }
    near.sort((a, b) => a.d - b.d);
    for (const n of near) {
      if (gunsReadied.length >= (kit?.guns.filter(Boolean).length ?? 0) + READY_GUNS_NEAR) break;
      if (!gunsReadied.some((g) => g.item === n.g.item)) gunsReadied.push(n.g);
    }
    return gunsReadied;
  }
  let eyeHeight = 1.6;
  // The swim/ground flip the eyes last saw, and the body height then (see the camera).
  let eyeSwam = false,
    eyePy = 0,
    eyeAt = -1e9;
  /** Other players' rows per snapshot, stamped with the snapshot's server time (lag.ts). */
  const buffer: Array<{
    at: number;
    rows: Map<number, number[]>;
    watchSeat: number;
    watchPitch: number;
  }> = [];
  const remoteTimeline = new BrRemoteTimeline();
  /** Enemy vehicle markers (minimap-vehicles.ts), on the same playback clock as the vehicles. */
  const vehicleMarkers = new MinimapVehicles();
  /** A flier's velocity from its last two snapshots (flier-playback.ts; no garbage a frame). */
  const flierVelocity: [number, number, number] = [0, 0, 0];
  const heldRows = new HeldRows();
  let yaw = 0,
    pitch = 0,
    sensitivity = 0.0022,
    lookX = 0,
    lookY = 0;
  const keys = new Set<string>();
  const edges = new Set<string>();
  /**
   * Prone (prone.ts): what the prone key last asked for (a press lies down, a second gets up;
   * Space and Crouch get up). Sent with every input while it stands; the room decides. `denied`:
   * steps the room's rules have not let the body down for (a steep bank, deep water, the air):
   * the wish is dropped, not kept until it happens somewhere else. `known`: taken from the
   * room's own state once (a reconnect finds you as you were).
   */
  /** What the stance keys ask for (stance-keys.ts): Crouch and Prone are pressed, not held. */
  const stance = newStanceKeys();
  const proneKey = { denied: 0, known: false };
  /** Crouch as the room is asked for it: pressed on the feet (stance-keys.ts), held anywhere
   * else (the water, a seat), where the key means what it did. */
  const crouchAsked = () =>
    body.phase === "ground" && !seatedMe() ? stance.crouch : keys.has(binds.crouch);
  /** Your own crawl's cycle (first person: the gun moves with it, and its sound). */
  const myCrawl = new CrawlCycle();
  let myCrawlPulls = 0;
  /** How far down each other player is drawn (0 … 1), eased from their row's bit at the room's pace. */
  const proneShown = new Map<number, number>();
  /** Each drawn character's lean with the ground it lies on, and where that was worked out. */
  const proneLean = new Map<
    number,
    {
      pitch: number;
      roll: number;
      x: number;
      z: number;
      yaw: number;
      toPitch: number;
      toRoll: number;
      pulls: number;
    }
  >();
  let binds: BrBinds = defaultBinds();
  /**
   * The view distance's ground-texture range, shortened on slow frames but never off (owner,
   * 2026-11-09: with the range at 0 the whole ground and the airfield asphalt fell back to the
   * blurry aerial albedo for the rest of the match).
   */
  /**
   * In the plane, in free fall or under the canopy. The lite ground shading is never the
   * budget's choice there (owner, 2026-11-11: "still blurry … at 500 meters, it only gets
   * crispy when the character has landed"): lite drops exactly the detail the ground has from
   * the air, and the budget's first step turned it on whenever a few frames of the drop ran
   * late (the whole island streaming in), for the rest of the descent. The near textures it
   * exists to save are not on screen from the air anyway.
   */
  let aloft = false;
  let groundLite = false;
  function applyGroundRange() {
    island?.setGroundRange(budget.scale >= 0.8 ? view.ground : Math.min(80, view.ground));
    groundLite = tier.tier === "low" || (budget.scale < 1 && !aloft);
    island?.setGroundLite(groundLite);
    island?.setGroundSoft(tier.tier === "low");
    // Ground grass (grass.ts): by the graphics tier only. It is part of the map: never cut
    // back when the frame budget steps down (owner, 2026-11-13).
    // A lower setting than this machine's Auto never draws less grass (grass can hide a lying
    // player): the higher of the two (quality-tier.ts fairGrassTier).
    island?.setGrassRange(GRASS_RANGE[fairGrassTier(tier)]);
  }
  let view = viewParams(VIEW_RANGE.default);
  /** 0 on the ground, 1 in the air: how far the fog has opened up (see the frame loop). */
  let airClear = 0;
  /** Trees and building detail follow the slider once it rests (each change rebuilds far trees). */
  let viewTimer: ReturnType<typeof setTimeout> | undefined;
  /** A click always fires at least once, even if released between two frames. */
  // Grenade handling as in 1v1/5v5: hold to pull the pin, release to throw (left overhand,
  // right underhand, both medium); the throw goes to the server when it leaves the hand.
  const nadeHands = new LocalGrenadeHands();
  const nadeButtons = { left: false, right: false, tapLeft: false, tapRight: false };
  function putAwayNade() {
    nadeHand = null;
    nadeHands.clear();
  }
  let fireTapped = false,
    predictTap = false,
    // A right click with the Karambit out: a stab even if the button is up before the next
    // sample or frame (like fireTapped/predictTap for the left button).
    stabTapped = false,
    predictStab = false;
  let fireHeld = false,
    aimHeld = false,
    inventoryOpen = false;
  let disposed = false;
  /** The scene pass of the last frame (debug, the profiling harness). */
  const drawn = { calls: 0, triangles: 0 };
  let scenePresented = false;
  /**
   * The SPAS-12's shell-by-shell reload on this client: whether the gun was empty when it
   * started, the stage (by its `reloadUntil`) whose sound has played, and when a reload was
   * cut short (ms, frame clock).
   */
  const shellReload = { empty: false, cueFor: 0, brokenAt: -Infinity };
  /** The reload as first seen: its end (server) and its span on the frame clock (ms). */
  const reloadSeen = { until: 0, from: 0, to: 0 };
  /** Own shots predicted since the last loadout from the server. */
  /** First-person spectating: the watched seat (−1: none), its gun and its view's pitch. */
  let povSeat = -1,
    povGunNow: Gun | null = null,
    povPitch = 0,
    povKnife = false;
  const povMoved = { x: 0, z: 0, speed: 0 };
  /** Where the watched body was drawn last frame (the eased change of view is taken from it). */
  const watchAnchor = new THREE.Vector3();
  /** The watched player's view pitch at the moment drawn (the buffer's, between snapshots). */
  let watchPitchAt = 0;
  /**
   * The spectator's camera (spectator audit 2026-11-27): whom it shows and how (their eyes, a
   * vehicle's chase view, the aircraft's, the air's), where it was last frame against the
   * watched body, and the change of view being eased (`blend` 1 → 0).
   */
  const watchCam = {
    seat: -1,
    mode: "" as "" | "pov" | "car" | "plane" | "air" | "body",
    pos: new THREE.Vector3(),
    quat: new THREE.Quaternion(),
    fromOffset: new THREE.Vector3(),
    fromQuat: new THREE.Quaternion(),
    blend: 0,
    /** Their view's heading and pitch, eased a little (the rows are 15 a second). */
    yaw: 0,
    pitch: 0,
    set: false,
  };
  /** The watched seat a cut is being prepared for (−1: none) and since when (frame clock). */
  const watchHold = { seat: -1, since: 0 };
  /** The aircraft as drawn this frame (debug()). */
  let debugPlane: { x: number; y: number; z: number } | null = null;
  let predictedShots = 0,
    lastShotAt = -1e9;
  /** The AWP's own scope was up last frame (its zoom clicks). */
  let awpScopeUp = false;
  /** Local Karambit swing presentation, gated like the server (draw time, shared cooldown). */
  let knifeReadyAt = 0;
  let prompt: BrPrompt | null = null;

  /**
   * The server's clock (ms), for our own timers (reload, draw, heal, grenades). It was re-anchored
   * to each snapshot's arrival, 15 times a second: every late or early packet moved it back or
   * forward by the network's jitter, and the reload clips (driven by it) stepped and stuttered
   * (owner, 2026-11-11: "reload animation is laggy compared to 1v1/5v5"). The least-delayed
   * snapshot of the last 5 s sets it instead (as the 1v1/5v5 clock settles on a smoothed offset),
   * and it never runs backwards.
   */
  const ownClock = new SnapshotClock();
  let clockFloor = -Infinity;
  const serverClock = () => (clockFloor = Math.max(clockFloor, ownClock.now(performance.now())));

  // ------------------------------------------------------------------ meshes
  const plane = new THREE.Group();
  plane.visible = false;
  scene.add(plane);
  const stand = new THREE.InstancedMesh(
    new THREE.CapsuleGeometry(0.35, 1.1, 4, 8).translate(0, 0.9, 0),
    new THREE.MeshStandardMaterial({ color: 0x3d4a3a, roughness: 0.9 }),
    MAX_PLAYERS,
  );
  stand.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  stand.count = 0;
  stand.frustumCulled = false;
  skipWhileEmpty(stand);
  scene.add(stand);
  /** Supply drops keep the round cargo canopy; players fly the ram-air wing (canopy.ts). */
  let chuteTemplate: THREE.Object3D | null = null;
  let crateTemplate: THREE.Object3D | null = null;
  /**
   * Your own canopy, those of the nearest others (full) and the rest (one instanced draw per
   * canopy skin). Parachute skins (parachute-skins.ts) load when a flier wearing one is first
   * seen (yours at once): their shaders are compiled off the frame, and until then the default
   * canopy stands in. Cosmetic: the canopy is drawn on the same motion whatever its skin.
   */
  let myCanopy: Canopy | null = null;
  let myChute: ParachuteSkinId = "default";
  // Your backpack skin (backpack-skins.ts): others see it from your row's gear field.
  let myPack: BackpackSkinId = "default";
  /** Your weapon skins by gun (setOwnWeaponSkins): a gun you pick up without one takes yours. */
  let ownWeaponSkins: Partial<Record<SkinnableGun, WeaponSkinId>> = {};
  /** Your Karambit's skin (setOwnKnife). */
  let ownKnife: WeaponSkinId | null = null;
  /** Which skin myCanopy was made of. */
  let myCanopyChute: ParachuteSkinId = "default";
  const wingTemplates = new Map<ParachuteSkinId, CanopyTemplate>();
  const wingLoading = new Set<ParachuteSkinId>();
  let islandBase: URL | null = null;
  const canopyPools = new Map<ParachuteSkinId, { list: Canopy[]; used: number }>();
  const farCanopies = new Map<ParachuteSkinId, ReturnType<typeof createFarCanopies>>();
  /** Coloured smoke, one instanced draw per smoke colour (canopy-smoke.ts). */
  const smokes = new Map<ParachuteSkinId, CanopySmoke>();
  const smokeQuality = tier.tier === "low" ? "low" : tier.tier === "balanced" ? "balanced" : "high";
  /** A skin's template when it is ready; else it starts loading and the default stands in. */
  const wingFor = (id: ParachuteSkinId): { id: ParachuteSkinId; t: CanopyTemplate } | null => {
    const t = wingTemplates.get(id);
    if (t) return { id, t };
    const asset = PARACHUTE_SKINS[id].asset;
    if (asset && !wingLoading.has(id) && island && islandBase) {
      wingLoading.add(id);
      void loadCanopy(island.loader, new URL(asset.replace(/^\//, ""), islandBase).href)
        .then(async (template) => {
          if (disposed) return;
          // Its materials compiled before it is first drawn (no hitch as it comes into view).
          const probe = createCanopy(template);
          scene.add(probe.root);
          await renderer.compileAsync(probe.root, camera, scene).catch(() => {});
          scene.remove(probe.root);
          if (disposed) return;
          const smoke = PARACHUTE_SKINS[id].smoke;
          if (smoke && !smokes.has(id)) {
            const fx = createCanopySmoke(smokeQuality, smoke);
            scene.add(fx.mesh);
            smokes.set(id, fx);
          }
          const far = createFarCanopies(template, MAX_PLAYERS);
          scene.add(far.mesh);
          farCanopies.set(id, far);
          wingTemplates.set(id, template);
        })
        .catch(() => {});
    }
    const d = wingTemplates.get("default");
    return d ? { id: "default", t: d } : null;
  };
  /** A pooled full canopy of this skin for this frame (the pools are reset each frame). */
  const pooledCanopy = (id: ParachuteSkinId, t: CanopyTemplate) => {
    let pool = canopyPools.get(id);
    if (!pool) canopyPools.set(id, (pool = { list: [], used: 0 }));
    let c = pool.list[pool.used];
    if (!c) {
      c = createCanopy(t);
      pool.list.push(c);
      scene.add(c.root);
    }
    pool.used++;
    return c;
  };
  const smokeAt = new THREE.Vector3();
  /** The smoke from an open canopy's nozzles (a skin that has them), above LOW_AGL. */
  const canopySmoke = (c: Canopy, id: ParachuteSkinId, key: number, now: number) => {
    const fx = smokes.get(id);
    if (!fx || !c.open || !c.root.visible || !c.nozzles.length) return;
    c.root.updateMatrixWorld(true);
    for (let i = 0; i < c.nozzles.length; i++) {
      c.nozzles[i]!.getWorldPosition(smokeAt);
      const agl = smokeAt.y - solid().hf.heightAt(smokeAt.x, smokeAt.z);
      if (agl < LOW_AGL) continue;
      fx.emit(key * 2 + i, smokeAt, camera.position.distanceTo(smokeAt), now / 1000);
    }
  };
  /**
   * Each flier's canopy, read from their synced motion: when it began to open and when they
   * landed (for the deploy and collapse animations), heading, turn rate and sink rate (steering,
   * bank and dive), and where they landed (the collapse stays there).
   */
  type ChuteTrack = {
    x: number;
    y: number;
    z: number;
    h: number;
    turn: number;
    sink: number;
    since: number;
    landedAt: number;
    flying: boolean;
    /** When they were last seen flying (landingSeen: a stale track never plays a collapse). */
    seenAt: number;
    /** The pilot-and-wing pendulum (as your own: dive forward, flare back). */
    swing: Swing;
    /** Bank into turns (system roll), smoothed. */
    roll: number;
  };
  /** Supply crates (airdrops.ts): the crate and its canopy while it falls. */
  const crates = new Map<number, { crate: THREE.Object3D; chute: THREE.Object3D | null }>();
  const chuteTrack = new Map<number, ChuteTrack>();
  /** Full canopies drawn for others (the nearest fliers and fresh landings), at most. */
  const NEAR_CANOPIES = 12;
  // The 1v1/5v5 operators (police "A", terrorist "B"), pooled as in the 5v5 renderer.
  const weaponKit = createWeaponKit();
  const plain = new THREE.MeshStandardMaterial({ color: 0x3a3833, roughness: 0.8 });
  const actors = Array.from({ length: CHARACTERS }, (_, i) => {
    // (Checks only: `__brActorsFrom = "B"` gives the first other player the terrorist.)
    const first = (globalThis as { __brActorsFrom?: string }).__brActorsFrom === "B" ? 1 : 0;
    const a = createCharacter((i + first) % 2 ? "B" : "A", plain, weaponKit, {
      worldRifle: true,
      bothRifles: true,
      // Helmets are loot in the battle royale: the officer's own one is left off.
      bareHead: true,
      quietHidden: true,
    });
    a.root.visible = false;
    scene.add(a.root);
    const rappel = rappelFigure();
    return {
      actor: a,
      seat: -1,
      deadAt: 0,
      rappel,
      rappelMotion: {
        rappel: rappel.motion,
        primary: "none" as const,
        weapon: "rifle" as const,
        back: undefined as readonly [CarryGun | null, CarryGun | null] | undefined,
        pack: 0,
        vest: 0,
      },
      /** The guns this player wears on the back this frame (carriedFor). */
      back: [null, null] as [CarryGun | null, CarryGun | null],
    };
  });
  // Your own operator, seen from behind in freefall (and under the canopy in the third-person
  // view, V); first person on foot and, by default, under the canopy.
  const me = createCharacter("A", plain, weaponKit, {
    worldRifle: true,
    // Either rifle on your own back (an AK and an M4 can both be carried).
    bothRifles: true,
    bareHead: true,
    quietHidden: true,
  });
  // The inventory's picture of you (operator-figure.ts): its own officer, never in the world.
  const figureActor = createCharacter("A", plain, weaponKit, {
    worldRifle: true,
    bothRifles: true,
    bareHead: true,
    quietHidden: true,
  });
  // The shader warm-up's stand-ins for the worn gear and the gun attachments (see "Preparing
  // shaders"). Their materials are the templates' own, which outlive the arena.
  const warmGear = new THREE.Group(),
    warmParts = new THREE.Group();
  let figure: ReturnType<typeof createOperatorFigure> | null = null,
    figureUrl: string | null = null,
    figureKey = "",
    figureOpenedAt = 0,
    figureSecond = -1;
  /**
   * The guns a player wears on the back, from their row (match.ts carriedRow): [right of the
   * backpack, left of it]. A main gun whose hands are busy (swimming, climbing, a rope, driving)
   * goes on the back too, on the side left free.
   */
  /** Weapon skin codes as { gun: skin } (each code names its own gun; 0: none). */
  function gunSkins(...codes: number[]) {
    const out: Partial<Record<SkinnableGun, WeaponSkinId>> = {};
    for (const c of codes) {
      const skin = c ? weaponSkinByCode(c) : null;
      if (skin && !out[skin.gun]) out[skin.gun] = skin.id;
    }
    return out;
  }
  /**
   * The attachments on every long gun a player carries, each fitted on its own gun wherever it
   * is (attachment-fit.ts fitCarriedGuns): on a bike, a rope or the zip-line all of them are on
   * the back (owner, 2026-12-14: "when i drive a motorbike it looks that the awp do not have a
   * scope on"). Yours from the kit; another player's from their row: the gun in hand's own
   * fields and the back guns' from the carried field (match.ts carriedFits).
   */
  const carriedFitBuf: [CarryGun, GunAttachments][] = [];
  function myGunFits(k: BrKitView | null | undefined) {
    carriedFitBuf.length = 0;
    if (!k || k.dead) return carriedFitBuf;
    for (const g of k.guns) {
      if (!g || !CARRY_GUNS.has(g.item)) continue;
      carriedFitBuf.push([
        g.item as CarryGun,
        {
          optic: g.optic ?? null,
          muzzle: g.muzzle ?? null,
          laser: g.laser ?? null,
          skin: weaponSkinByCode(g.skin ?? 0)?.id ?? null,
        },
      ]);
    }
    return carriedFitBuf;
  }
  function othersGunFits(o: {
    carried: number;
    gun: number;
    optic: number;
    muzzle: number;
    laser: number;
    wskin: number;
  }) {
    carriedFitBuf.length = 0;
    const worn = (code: number): CarryGun | null => {
      const id = code >= 0 ? itemFromCode(code) : undefined;
      return id && CARRY_GUNS.has(id) ? (id as CarryGun) : null;
    };
    const fits = carriedFits(o.carried),
      skins = carriedSkins(o.carried);
    for (const i of [0, 1] as const) {
      const id = worn(((o.carried / (i ? 256 : 1)) & 255) - 1);
      if (id)
        carriedFitBuf.push([id, { ...fits[i], skin: weaponSkinByCode(skins[i])?.id ?? null }]);
    }
    const held = worn(o.gun);
    if (held)
      carriedFitBuf.push([
        held,
        {
          optic: itemFromCode(o.optic) ?? null,
          muzzle: itemFromCode(o.muzzle) ?? null,
          laser: o.laser > 0 ? "laser" : null,
          skin: weaponSkinByCode(o.wskin)?.id ?? null,
        },
      ]);
    return carriedFitBuf;
  }
  function carriedFor(
    o: { carried: number; gun: number; phase: string; vehicle: number },
    out: [CarryGun | null, CarryGun | null],
  ) {
    const worn = (code: number): CarryGun | null => {
      const id = code > 0 ? itemFromCode(code - 1) : undefined;
      return id && CARRY_GUNS.has(id) ? (id as CarryGun) : null;
    };
    out[0] = worn(o.carried & 255);
    out[1] = worn((o.carried >> 8) & 255);
    const busy = o.phase !== "ground" || o.vehicle !== -1;
    const held = busy ? worn(o.gun + 1) : null;
    if (held) {
      if (!out[0]) out[0] = held;
      else if (!out[1]) out[1] = held;
    }
    return out;
  }
  function poseFigure(
    gear: number,
    primary: "ak47" | "m4" | "awp" | "hunting" | "mp5" | "deagle" | "spas12" | "none",
    optic: ItemId | null,
    muzzle: ItemId | null,
    laser: ItemId | null = null,
    skinCode = 0,
  ) {
    // Settled at the ready (the same pose as the old picture), the knife when no gun.
    for (let i = 0; i < 40; i++)
      figureActor.update(16, 10_000 + i * 16, 0, true, false, {
        primary,
        weapon: primary === "none" ? "knife" : "rifle",
      });
    // The gun's weapon skin, on the gun and its Silencer and scopes.
    const skin = weaponSkinByCode(skinCode);
    figureActor.setWeaponSkins(
      { ...(skin ? { [skin.gun]: skin.id } : {}), ...(ownKnife ? { karambit: ownKnife } : {}) },
      { attachments: true },
    );
    fitCharacterGun(figureActor, attachmentParts, optic, muzzle, laser, skin?.id ?? null);
    bareSnipers(figureActor);
    fitCharacterGear(figureActor, gear);
    figureActor.root.updateMatrixWorld(true);
  }
  /**
   * Your own figure with its hands busy (a seat, the zip-line, a rope, the rappel): the guns
   * worn on the back as everyone else sees them (carriedFor, from the kit instead of a row),
   * and the backpack and vest they sit beside (owner, 2026-11-25: no weapons shown while
   * driving the motorbike, rappelling or on the zip-line).
   */
  const myBackBuf: [CarryGun | null, CarryGun | null] = [null, null];
  function myBackGear(k: BrKitView | null | undefined) {
    if (!k || k.dead) return { back: undefined, pack: 0, vest: 0 };
    // Your own guns' skins on your figure too (owner, 2026-12-02: none showed on the guns on
    // your back while driving).
    me.setWeaponSkins(
      {
        ...gunSkins(k.guns[0]?.skin ?? 0, k.guns[1]?.skin ?? 0, k.guns[2]?.skin ?? 0),
        ...(ownKnife ? { karambit: ownKnife } : {}),
      },
      { attachments: true },
    );
    const worn = (g: { item: string } | null | undefined): CarryGun | null =>
      g && CARRY_GUNS.has(g.item) ? (g.item as CarryGun) : null;
    myBackBuf[0] = k.active === 0 ? null : worn(k.guns[0]);
    myBackBuf[1] = k.active === 1 ? null : worn(k.guns[1]);
    const held = k.active === 0 || k.active === 1 ? worn(k.guns[k.active]) : null;
    if (held) {
      if (!myBackBuf[0]) myBackBuf[0] = held;
      else if (!myBackBuf[1]) myBackBuf[1] = held;
    }
    const gear = figureState(k).gear;
    return { back: myBackBuf, pack: (gear >> 4) & 3, vest: (gear >> 2) & 3 };
  }
  /** Pose the figure as the kit is: what is worn, and the gun in hand (or the Karambit). */
  function figureState(k: BrKitView) {
    const level = (id: string | null | undefined) =>
      id ? Math.min(3, (ITEMS[id as ItemId] as { level?: number } | undefined)?.level ?? 0) : 0;
    const gear = withPackSkin(
      level(k.helmet?.item) + 4 * level(k.vest?.item) + 16 * level(k.backpack),
      myPack,
    );
    const gun =
      (k.active >= 0 ? k.guns[k.active] : null) ?? k.guns[0] ?? k.guns[1] ?? k.guns[2] ?? null;
    return { gear, gun };
  }
  me.root.visible = false;
  scene.add(me.root);
  // The guns in the operators' hands, one instanced draw per part for all of them, as in 5v5
  // (operator-gun-batch.ts; performance audit 2026-11-14: a world rifle is 6 to 11 meshes, so
  // sixteen operators in view were over a hundred draw calls of guns alone). Not the
  // inventory's figure: it is drawn into its own picture.
  const gunBatch = createOperatorGunBatch(scene, CHARACTERS + 1);
  // First-person canopy (owner's parachute spec §5): gloved hands on the steering toggles,
  // risers up to the canopy, following the canopy's heading (right-drag looks around freely);
  // the hand on the side you turn pulls down. Cheap boxes and lines, built once.
  const harness = new THREE.Group();
  harness.visible = false;
  scene.add(harness);
  const glove = new THREE.MeshLambertMaterial({ color: 0x2a2c2f }),
    sleeve = new THREE.MeshLambertMaterial({ color: 0x4b5340 }),
    toggleMat = new THREE.MeshLambertMaterial({ color: 0xd9b23a });
  const handRig = [-1, 1].map((side) => {
    const g = new THREE.Group();
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.07), glove);
    const toggle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.025, 0.025), toggleMat);
    toggle.position.y = 0.055;
    g.add(hand, toggle);
    harness.add(g);
    // The forearm: a thin sleeve from the shoulder up to the hand (re-aimed every frame).
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.042, 1, 6), sleeve);
    harness.add(arm);
    return { side, g, arm };
  });
  const armFrom = new THREE.Vector3(),
    armTo = new THREE.Vector3(),
    armDir = new THREE.Vector3(),
    up = new THREE.Vector3(0, 1, 0);
  const riserPos = new Float32Array(4 * 3);
  const risers = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(riserPos, 3)),
    new THREE.LineBasicMaterial({ color: 0xd8d4c8, transparent: true, opacity: 0.85 }),
  );
  risers.frustumCulled = false;
  harness.add(risers);
  /**
   * Canopy camera: behind and above (default, PUBG-style: you, the whole canopy and the ground
   * below) or first person (V); bank and landing dip, smoothed. Your canopy's deploy and landing
   * times drive its animations.
   */
  let myDeployAt = -1,
    myHeading = 0,
    diveEase = 0,
    myLanded: { at: number; x: number; y: number; z: number; h: number } | null = null;
  /** The pilot-and-wing pendulum (dive swing forward, flare and brake swing back). */
  const mySwing: Swing = { angle: 0, rate: 0 };
  const canopyLook = new CanopyLook();
  const chuteHarness = new THREE.Vector3();
  let previousCanopyHeading: number | null = null;
  /** The canopy's heading as drawn last frame (null: not flying). */
  let drawnHeading: number | null = null;
  const flightHeading = () =>
    Math.hypot(body.vx, body.vz) > 0.5 ? Math.atan2(-body.vx, -body.vz) : yaw;
  const syncCanopyLook = () => canopyLook.sync(body.phase === "parachute", flightHeading(), pitch);
  /**
   * An orbit camera's offset from its pivot, into `out` (the climbing rope's and the rappel's
   * cameras, and a spectator's view of someone on a line or a rope): `dist` out behind the
   * view and `tilt` up, drawn in (by `shrink` a step, to `least`) until clear of walls and the
   * ground, then raised (by `liftBy` to `most`, `lifts` times) where there is no room.
   */
  const orbitOffset = (
    out: THREE.Vector3,
    pivot: { x: number; y: number; z: number },
    viewYaw: number,
    tilt: number,
    dist: number,
    least: number,
    shrink: number,
    lifts: number,
    liftBy: number,
    most: number,
  ) => {
    const world = solid();
    for (let lift = 0; lift < lifts; lift++) {
      for (let r = dist; r >= least; r *= shrink) {
        out.set(
          Math.sin(viewYaw) * Math.cos(tilt) * r,
          Math.sin(tilt) * r,
          Math.cos(viewYaw) * Math.cos(tilt) * r,
        );
        const x = pivot.x + out.x,
          y = pivot.y + out.y,
          z = pivot.z + out.z;
        if (y > world.hf.heightAt(x, z) + 0.6 && !world.blocked(x, y - 0.25, z, 0.5, 0.25))
          return out;
      }
      // No room at this height: higher, over whatever is behind.
      tilt = Math.min(most, tilt + liftBy);
    }
    return out;
  };
  /** A spectator's orbit round someone on a line or a rope: the pivot (eased) and the offset. */
  const watchPivot = new THREE.Vector3(),
    watchOrbit = new THREE.Vector3(),
    watchWant = new THREE.Vector3();
  /** The chase camera's offset from the pilot (damped). */
  const newChaseRig = () => ({
    cam: new THREE.Vector3(),
    /** Share of the boom kept clear of walls and ceilings (vehicleChase), 0 … 1. */
    boom: 1,
    set: false,
    height: new BrFollowHeight(),
    lift: new BrFollowHeight(140, 4),
  });
  type ChaseRig = ReturnType<typeof newChaseRig>;
  /** Yours, and the one a spectator's view of a driver or a flier uses (the same cameras). */
  const myChase = newChaseRig(),
    watchChase = newChaseRig();
  const chaseLook = new BrChaseLook();
  /**
   * Your own view from one frame to the next (parachute audit 2026-11-27): which it is (the
   * drop plane's, the aircraft's, behind the canopy, hanging under it, your eyes), where the
   * camera was, and a change of view being eased (`blend` 1 → 0 over `ms`). Out of the plane
   * the camera was cut from 70 m behind it to 10 m behind you, bailing out of the aircraft from
   * its chase view to yours, and on touching down from behind you into your head, each in one
   * frame.
   */
  const ownView = {
    kind: "" as "" | "plane" | "flight" | "air" | "hang" | "foot",
    set: false,
    pos: new THREE.Vector3(),
    /** How far the camera moved last frame (a change of view carries on from it). */
    step: new THREE.Vector3(),
    quat: new THREE.Quaternion(),
    fromOffset: new THREE.Vector3(),
    fromQuat: new THREE.Quaternion(),
    blend: 0,
    ms: 1,
  };
  const OWN_VIEW_MS = { exit: 600, land: 300, eye: 260 } as const;
  /** The camera's turn the frame before touchdown (your eyes keep it). */
  const landEuler = new THREE.Euler(0, 0, 0, "YXZ");
  let chuteFirstPerson = false,
    bank = 0,
    chutePitch = 0,
    wasAirborne = false,
    landedAt = -1e9,
    pull = 0;
  // The zone: the gas wall at the current circle. (The next circle is on the map and the
  // minimap only: drawn in the world it was a flat ring at your height, a long white line through
  // the trees and the hills, owner 2026-11-11.)
  const wallMat = new THREE.MeshBasicMaterial({
    color: 0xd9663d,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    depthWrite: false,
    // One pass for both sides (see blended-once.ts): two passes cost a program lookup each.
    forceSinglePass: true,
  });
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 128, 1, true), wallMat);
  wall.visible = false;
  wall.frustumCulled = false;
  scene.add(wall);
  // The waypoint (set on the tactical map): a tall light beam where it stands in the world.
  let waypoint: [number, number] | null = null;
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 1, 12, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xffd34d,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    }),
  );
  beam.visible = false;
  beam.frustumCulled = false;
  scene.add(beam);
  // The tactical map's base picture, built in slices once the island is loaded (tactical-map.ts).
  let mapBuild: ReturnType<typeof tacticalMapBuilder> | null = null,
    mapDone = false;
  function buildMapSlice(deadline: number) {
    if (!mapBuild || mapDone) return;
    // The terrain is drawn by a worker (tactical-map.ts); frames only poll for it. Where no
    // worker runs, or the map is opened before it is ready (no deadline), it is rasterised
    // here two rows at a time (about a millisecond), so a slice keeps to its deadline.
    const wait = Number.isFinite(deadline);
    while (performance.now() < deadline) {
      if ((mapDone = mapBuild.step(wait ? 2 : 64, wait))) break;
      if (mapBuild.waiting()) break;
    }
    // The minimap takes the finished picture (the same terrain, roads and buildings). Encoded
    // off the frame: toDataURL draws everything still pending on both canvases, reads the
    // picture back and encodes it before it returns, one long frame early in every match.
    (mapDone ? mapBuild.minimap() : null)?.toBlob(
      (blob) => {
        if (!blob || disposed) return;
        mapUrl = mapBlobUrl = URL.createObjectURL(blob);
      },
      "image/jpeg",
      0.9,
    );
  }
  /** The zone now, between snapshots: the shrink is linear on the server clock (zone.ts). */
  let zoneSnapAt = 0;
  function zoneLive(server: number) {
    const z = latest?.zone;
    if (!z || body.phase === "plane") return null;
    if (!z.shrinking || z.until === null || z.until <= zoneSnapAt) return z;
    const k = Math.max(0, Math.min(1, (server - zoneSnapAt) / (z.until - zoneSnapAt)));
    return {
      ...z,
      x: z.x + (z.nx - z.x) * k,
      z: z.z + (z.nz - z.z) * k,
      r: z.r + (z.nr - z.r) * k,
    };
  }
  let mapUrl: string | null = null,
    mapBlobUrl: string | null = null;
  /** Facing per seat from the server; death times for the fall animation. */
  const deathAt = new Map<number, number>();
  /** When the server said each seat was eliminated (the elim event), for deathAt below. */
  const killedAt = new Map<number, number>();
  /** The seats whose elimination the feed has already told (each is told once). */
  const elimSeen = new Set<number>();
  /**
   * Another rider's time into their ride: from where they are on the cable (the views carry
   * positions, not ride clocks), or, still on the deck taking hold, from when we first saw it
   * (their taking-hold sound plays then, at them).
   */
  const othersZipMs = (seat: number, x: number, z: number, now: number) => {
    // Which line they are on (the nearest cable or start), and how far along it.
    const { line, ms: along } = zipRiderAt(x, z);
    othersZipLine = line;
    if (along !== null) {
      if (!zipSeen.has(seat)) zipSeen.set(seat, now - along);
      return along;
    }
    let seen = zipSeen.get(seat);
    if (seen === undefined) {
      seen = now;
      zipSeen.set(seat, now);
      audio.zipEnter([x, line.start.y - 2, z]);
    }
    return Math.min(line.T.ride, now - seen);
  };
  /** The line of the rider othersZipMs last looked at. */
  let othersZipLine: ZipLine = ZIPLINES[0]!;
  /** Each line's landing platform's top (zipline.ts landing). */
  let zipLandYs: number[] = [];

  const downloads = new AbortController();
  // The rappel's animation (rappel-clip.ts): in before the first rope is thrown.
  void loadRappelClip();
  void loadProneClip();
  const ready = (async () => {
    // The props' near LODs (53 MB) are not waited for: they load during the flight, below.
    // (Without MSAA, the buildings' trim is never drawn under a pixel wide: thin-bars.ts.)
    const loaded = await loadIslandScene(base, progress, downloads.signal, {
      streamNear: true,
      thinBars: steadyLite,
    });
    if (disposed) {
      loaded.dispose();
      return;
    }
    island = loaded;
    scene.add(island.root);
    island.root.updateMatrixWorld(true);
    // The mine's rock takes a grenade's flash and fire from the grenades' light.
    island.setMineFlash(nadeFx.light);
    // On the reversed-Z path (the default where supported), the draw order its early depth
    // test needs.
    // (The sky stays last: a group's order comes before its meshes' own.)
    if (sceneTarget) {
      island.setEarlyDepthOrder(true);
      atmosphere.root.renderOrder = 1000;
    }
    island.setViewDistance(view.trees, view.detail);
    applyGroundRange();
    // Loot lies on the floor as drawn (a floor patch, the terrain's triangles), not under it.
    // On bare terrain it lies along the slope.
    const { drawnFloor, groundNormal } = island;
    loot = createLootRenderer(scene, island.loader, base, drawnFloor, groundNormal);
    vehiclesFx = createVehicleRenderer(scene, island.loader, island.manifest, base);
    aircraftFx = createAircraftRenderer(scene, island.loader, base);
    doorOpen = new Uint8Array(island.island.doors.doors.length);
    // (The buildings' windows go with their buildings' near LODs.)
    const nearDrawn = island.nearDrawn;
    // (And the towers' panes with their near and middle ones: the far LOD has its glass.)
    // (In the frame their building changes LOD: follow(), after the LODs are chosen.)
    paneFx = createPaneRenderer(
      scene,
      island.island.panes,
      nearDrawn,
      { owner: paneOwners(island.island.layout), drawn: island.closeDrawn },
      island.lodChanges,
      // (And fade in and out with them: lod-fade.ts.)
      { clock: island.fadeClock, code: island.paneFade, pin: island.fadePin },
    );
    // The rail fences: a broken section's placement hidden, its planks one instanced draw,
    // compiled now (never mid-fight).
    const isl = island;
    fenceFx = createFenceRenderer(scene, isl.island.fences, (at) => isl.setGone(at));
    void renderer.compileAsync(fenceFx.mesh, camera, scene).catch(() => {});
    // The Tracker perk's footprints: one instanced draw, compiled now (never mid-fight).
    trackFx = createTrackerRenderer(scene);
    void renderer.compileAsync(trackFx.mesh, camera, scene).catch(() => {});
    // The aircraft is solid to you on foot (as on the server); seated, your own prediction and
    // chase camera fly without it, and so does a spectator's view of its pilot (the camera's
    // way out of walls met the aircraft itself, where the room has it by now, and jumped in
    // to 3.5 m and out again whenever a late snapshot put that on the one drawn).
    solidView = withAircraft(
      withDoors(
        // (And the lots' walls of boards while they stand, as the server has them: fences.ts.)
        withFenceWalls(
          withPanes(island.island.solid, island.island.panes, paneFx.broken),
          isl.island.fences,
          fenceFx.broken,
        ),
        island.island.doors,
        doorOpen,
      ),
      () =>
        flight.seat === null && !(watchCam.set && watchCam.mode === "plane") ? flight.server : null,
    );
    walkView = withVehicles(
      solidView,
      () => {
        if (footVehiclesGen !== vehicleGen) {
          footVehiclesGen = vehicleGen;
          footVehicles = vehiclesFx?.asVehicles() ?? [];
        }
        return footVehicles;
      },
      () => vehicleGen,
    );
    // (A door's lining goes with its building's near LOD, as its windows do: door-renderer.ts.)
    doorsFx = createDoorRenderer(scene, island.island.doors, island.doorLook, {
      owner: doorOwners(island.island.layout, island.island.doors),
      near: nearDrawn,
      changes: island.lodChanges,
    });
    zipFx = createZiplineRenderer(scene, (x, z) => island!.hf.heightAt(x, z));
    liftFx = createLiftRenderer(scene, island.loader, base, lifts(island.hf));
    ropeFx = createRopeRenderer(scene, island.hf);
    // The torches', braziers' and campfires' fire (Forgotten Ruins' temples); its light only
    // where the device has room for another light in every lit material.
    torchFx = createTorchFlames(scene, island.island.layout, { light: tier.tier !== "low" });
    zipLandY = zipLanding((x, z) => island!.hf.heightAt(x, z)).y;
    zipLandYs = ZIPLINES.map((l) => l.landing((x, z) => island!.hf.heightAt(x, z)).y);
    mapUrl = drawMap(island);
    // Twice the detail where memory allows (houses legible zoomed in; the map view scales the
    // picture to MAP_SIZE, so the resolution is free to differ).
    mapBuild = tacticalMapBuilder(
      {
        hf: island.hf,
        cover: island.island.vegetation.cover,
        meta: island.meta,
        layout: island.island.layout,
        manifest: island.manifest,
      },
      tier.tier === "low" ? MAP_SIZE : MAP_SIZE * 2,
    );
    viewmodel = createBrViewmodel(renderer, island.loader, base);
    viewmodel.setKnifeSkin(ownKnife);
    viewmodel.onGrenadeCue = (cue) => audio.grenade(cue);
    viewmodel.onKnifeCue = (cue) => audio.knifeCue(cue);
    // Both are waited for below (they catch their own failures): their materials are compiled
    // with everything else before "Ready".
    const attachmentsLoaded = loadAttachmentParts(
      island.loader,
      new URL("fps/br/models/attachments.glb", base).href,
    ).then((p) => (attachmentParts = p));
    // The Painkillers' bottle in every character's hand set (setProp): a clone each, shown only
    // while a player is seen taking them.
    void island.loader
      .loadAsync(new URL("fps/br/models/painkillers.glb", base).href)
      .then((g) => {
        if (disposed) return;
        const kit = () => {
          const made = painkillerProp(g.scene)!;
          // (Held at its middle: the fist round the label.)
          made.body.position.set(0, -0.045, 0);
          made.body.traverse((m) => {
            if (m instanceof THREE.Mesh) m.castShadow = true;
          });
          return made;
        };
        if (!painkillerProp(g.scene)) return;
        for (const slot of actors) slot.actor.setProp(kit());
        me.setProp(kit());
      })
      .catch(() => {});
    // Worn helmets, vests and packs (CC BY models; the procedural pieces stand in until then).
    const gearLoaded = loadGearModels(island.loader, new URL("fps/br/models/gear.glb", base).href);
    const model = async (id: string) => {
      const m = island!.manifest.models[id];
      if (!m) return null;
      return (await island!.loader.loadAsync(m.lods[0]!.file)).scene;
    };
    progress(0.92, "Loading weapons");
    const [yc130, chute, crate, wing] = await Promise.all([
      model("yc130"),
      model("parachute"),
      model("airdrop-crate"),
      loadCanopy(island.loader, new URL("fps/br/models/canopy.glb", base).href).catch(() => null),
      loot.ready,
      viewmodel.ready,
      audio.prepare(),
      vehiclesFx.ready,
      aircraftFx.ready,
      attachmentsLoaded,
      gearLoaded,
      me.ready,
    ]);
    if (disposed) return;
    if (yc130) plane.add(yc130);
    chuteTemplate = chute;
    crateTemplate = crate;
    if (wing) {
      wingTemplates.set("default", wing);
      islandBase = new URL(base);
      myCanopy = createCanopy(wing);
      myCanopy.root.visible = false;
      scene.add(myCanopy.root);
      const far = createFarCanopies(wing, MAX_PLAYERS);
      farCanopies.set("default", far);
      scene.add(far.mesh);
      // Your own skin's canopy loads now (it is drawn the moment you jump).
      if (myChute !== "default") wingFor(myChute);
    }
    progress(0.96, "Preparing shaders");
    camera.position.set(0, 900, 0);
    island.update(camera, true); // every LOD selected, so compileAsync sees every material
    // What is first put on later in a match joins the scene for the compile, hidden (compile
    // prepares hidden meshes too): the worn gear and the officer's hat, and the gun attachments.
    // Wearers and guns get clones, which share these materials. Left out, each stalled the frame
    // it first showed in (scripts/br/client-sim/programs.mjs lists what is built after Ready).
    warmGear.visible = warmParts.visible = false;
    for (const o of gearModelObjects()) warmGear.add(o.clone(true));
    // The backpack skins' programs too (three, at this machine's tier), on stand-in packs: a
    // player in a skinned pack coming into view, or picking up a bigger pack, never waits for a
    // shader. Nothing is downloaded for them until somebody wears one.
    for (const o of gearModelObjects()) {
      const lv = /^backpack-([123])$/.exec(o.name)?.[1];
      if (!lv) continue;
      for (const id of BACKPACK_SKIN_IDS) {
        if (id === "default") continue;
        const pack = o.clone(true);
        applyBackpackSkin(pack, Number(lv) as 1 | 2 | 3, id, backpackSkinTier(), true);
        warmGear.add(pack);
      }
    }
    for (const o of (await attachmentsLoaded).values()) warmParts.add(o.clone(true));
    scene.add(warmGear, warmParts);
    await Promise.all(actors.map((slot) => slot.actor.ready));
    if (disposed) return;
    for (const actor of [...actors.map((slot) => slot.actor), me])
      for (const gun of actor.guns()) gunBatch.add(gun);
    // (One instance of each part, so the instanced programs are compiled with the rest.)
    gunBatch.prime();
    try {
      await renderer.compileAsync(scene, camera);
      // The buildings' fading twins (lod-fade.ts): sent to the driver now, compiled in the
      // background while the match starts; the LODs fade from when they are ready (until
      // then a change is at once, as before). Not waited for: ~120 programs.
      void island.compileFades(renderer, camera, scene).catch(() => {});
    } finally {
      gunBatch.update();
    }
    // The props' near LODs, nearest the plane first while it flies (frontend audit H2): each is
    // compiled before it is drawn, its middle LOD standing in until then.
    void island.streamNear(renderer, camera, scene).catch(() => {});
    scene.remove(warmGear, warmParts);
    if (disposed) return;
    // The inventory figure: its off-screen target needs its own shader variants.
    await figureActor.ready;
    if (disposed) return;
    figure = createOperatorFigure(renderer, figureActor.root);
    // Kitted for the compile at every gear level and with every gun (hidden pieces are
    // skipped, and each level's helmet, vest and pack are their own models). With level 3 only,
    // the level 1 and 2 pieces' figure variants compiled on the first opening of the
    // inventory: a 1.7 s stall in the performance audit's check (2026-11-24), the inventory's
    // opening hitch. Cache hits cost next to nothing.
    for (const [gear, gun] of [
      [21, "ak47"],
      [42, "awp"],
      [63, "m4"],
      [63, "mp5"],
      [63, "hunting"],
      [63, "spas12"],
      [63, "deagle"],
      [0, "none"],
    ] as const) {
      poseFigure(gear, gun, null, null);
      await figure.prepare();
      if (disposed) return;
    }
    figureKey = "";
    if (disposed) return;
    // Everyone's worn gear is fitted now, not on the frame a character first comes into view:
    // measuring a body for it takes 25 to 60 ms (character-gear.ts). The officer's was
    // measured on the figure above; a kind not measured yet (the fighter) is measured here in
    // the same stance (at the ready), and every other character of a kind wears copies of the
    // first one's pieces.
    const firsts = [actors[0]?.actor, actors[1]?.actor].filter((a) => !!a);
    for (const first of firsts) {
      for (let i = 0; i < 40; i++)
        first.update(16, 10_000 + i * 16, 0, true, false, { primary: "m4", weapon: "rifle" });
      first.root.updateMatrixWorld(true);
    }
    for (const actor of [...firsts, ...actors.map((slot) => slot.actor), me])
      fitCharacterGear(actor, 0);
    // The Karambit hands are hidden until drawn: show them for this compile too.
    viewmodel.prepareCompile(true);
    // The attachments again under the view scene's lights (optics and muzzles on your own gun).
    viewmodel.viewScene.add(warmParts);
    const viewCompiled = renderer.compileAsync(viewmodel.viewScene, viewmodel.viewCamera);
    viewmodel.prepareCompile(false);
    await viewCompiled;
    viewmodel.viewScene.remove(warmParts);
    await viewmodel.prepareAttachments();
    if (disposed) return;
    // Link logs and uniform tables are read on a program's first draw otherwise (a stall on the
    // frame the first enemy, vehicle or explosion comes into view): read them all now.
    warmPrograms(renderer);
    progress(1, "Ready");
  })();

  // ------------------------------------------------------------------ input
  const onKey = (down: boolean) => (e: KeyboardEvent) => {
    if (down && e.isTrusted) {
      audio.unlock();
      // Back in the game with the mouse free (after the loading screen, or a screen closed with
      // Escape): the first key press takes the mouse again (owner, 2026-11-16: "user have to
      // click in to play the game"). A key press counts as the gesture the browser asks for;
      // Escape does not, and the screen keys open their screens instead.
      if (
        !e.repeat &&
        e.code !== "Escape" &&
        e.code !== binds.inventory &&
        e.code !== binds.map &&
        e.code !== binds.tablet &&
        e.code !== "KeyI" &&
        !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
      )
        takeMouse();
    }
    if (e.code === "F3" && down) {
      e.preventDefault();
      overlay.toggle();
      return;
    }
    if (e.code === "Tab" || e.code === binds.walk || e.code === "AltLeft") e.preventDefault();
    if (
      flight.seat === 0 &&
      locked() &&
      !inventoryOpen &&
      (e.code === "ArrowUp" || e.code === "ArrowDown")
    )
      e.preventDefault();
    if (down && !keys.has(e.code)) {
      edges.add(e.code);
      // Crouch and Prone are pressed, not held (stance-keys.ts): a press of Crouch crouches or
      // gets up; a press of Prone lies down (where the room will let it) or gets up; Space gets
      // up (there is no jump from the ground).
      if (!inventoryOpen && onFoot() && body.phase === "ground" && !seatedMe() && !kit?.dead) {
        if (e.code === binds.prone) pronePressed(stance, proneFits(solid(), body));
        else if (e.code === binds.crouch) crouchPressed(stance);
        else if (e.code === binds.jump) stanceCleared(stance);
        // (A sprint is on the feet: it gets up from a crouch, not from the ground.)
        else if (e.code === binds.sprint) stance.crouch = false;
        proneKey.denied = 0;
      }
      // The hand changes at once (a click right after 4 throws, it never fires the gun).
      if (e.code === binds.camera && !inventoryOpen) chuteFirstPerson = !chuteFirstPerson;
      if (!inventoryOpen) {
        if (
          (e.code === binds.primary ||
            e.code === binds.secondary ||
            e.code === binds.pistol ||
            e.code === binds.knife) &&
          !nadeHands.busy
        )
          putAwayNade();
        if (e.code === binds.grenade) selectNade();
        // F: inspect the Karambit, or look the SPAS-12 over (cosmetic; the other guns and the
        // grenades have no inspection).
        if (e.code === binds.inspect && !e.repeat) {
          if (knifeDrawn()) viewmodel?.knifeInspect();
          else if (onFoot() && !seatedMe()) viewmodel?.gunInspect(performance.now());
        }
      }
    }
    if (down) keys.add(e.code);
    else keys.delete(e.code);
  };
  const keyDown = onKey(true),
    keyUp = onKey(false);
  // Headless checks (scripts/br/client-sim) cannot take the pointer: they set this flag.
  const locked = () =>
    document.pointerLockElement === renderer.domElement ||
    (globalThis as { __brAssumeLock?: boolean }).__brAssumeLock === true;
  // The mouse's reports are spread evenly over the frames (mouse-resample.ts, as in 1v1/5v5: a
  // Mac's 120 Hz screen against a ~125 Hz mouse or trackpad turned the view in uneven steps).
  const looker = new MouseResampler();
  const onMouse = (e: MouseEvent) => {
    if (!locked() || inventoryOpen) return;
    // Under the canopy too (parachute audit 2026-11-27): its view was turned by each report
    // as it came, so a 125 Hz mouse against a 60 or 144 Hz screen turned it by none, one or
    // two reports a frame ("stiff, jittery … when looking around while gliding").
    looker.push(e.movementX, e.movementY, e.timeStamp);
    syncCanopyLook();
    if (!canopyLook.active) chaseLook.moved();
  };
  /** Turn the view by this frame's share of the mouse's movement. */
  const applyLook = (now: number) => {
    const { dx, dy } = looker.take(now);
    if (!dx && !dy) return;
    if (!locked() || inventoryOpen) return looker.reset();
    syncCanopyLook();
    if (canopyLook.active) {
      // The canopy's course (or, right button held, the free look round it).
      canopyLook.mouse(dx, dy, sensitivity);
      return;
    }
    if (flight.seat !== null) {
      // In the aircraft: the stick (the pilot) or the free look (Alt, or the passenger's).
      if (flight.seat === 1) flight.look.held = true;
      flight.mouse(dx, dy, sensitivity);
      return;
    }
    const scale = 1 / Math.max(1, currentZoom());
    // (No yaw wrap here: the island's prediction and the canopy camera follow yaw as it turns.)
    ({ yaw, pitch } = mouseLook(yaw, pitch, dx, dy, sensitivity * scale));
    lookX += dx;
    lookY += dy;
  };
  // A Mac trackpad (owner, 2026-11-17: on a Mac a player "cant scope with sniper and shoot").
  // Its right click is a two-finger click or Ctrl+click, and neither can be held while the other
  // finger clicks to fire. So on a Mac: Ctrl+click is the right button, and a quick right click
  // (under MAC_AIM_TAP_MS) toggles the aim on until the next right click; held longer, it aims
  // while held, as everywhere else.
  const macButtons = isMacOS();
  const MAC_AIM_TAP_MS = 250;
  let ctrlClick = false,
    aimPressedAt = 0,
    aimToggled = false;
  const buttonOf = (e: MouseEvent, down: boolean) => {
    if (!macButtons || e.button !== 0) return e.button;
    if (down) ctrlClick = e.ctrlKey;
    return ctrlClick ? 2 : 0;
  };
  const onDown = (e: MouseEvent) => {
    if (!locked() || inventoryOpen) return;
    if (e.isTrusted) audio.unlock();
    const button = buttonOf(e, true);
    syncCanopyLook();
    if (canopyLook.active) {
      if (button === 2) canopyLook.dragging = true;
      e.preventDefault();
      return;
    }
    if (flight.seat !== null) {
      // In the cockpit LMB holds the pitch stick; it never latches the gun trigger.
      if (button === 0) flight.holdPitch(true);
      e.preventDefault();
      return;
    }
    if (nadeHand) {
      // Grenade in hand: the buttons throw (left overhand, right underhand, both medium).
      if (button === 0) nadeButtons.left = nadeButtons.tapLeft = true;
      if (button === 2) nadeButtons.right = nadeButtons.tapRight = true;
      return;
    }
    // Driving or flying: the mouse steers the view (or the aircraft) only.
    if (seatedMe()) return;
    if (button === 0) fireHeld = fireTapped = predictTap = true;
    if (button === 2) {
      if (macButtons && aimToggled && aimHeld) {
        // The second click of a toggled aim lowers it.
        aimHeld = aimToggled = false;
        aimPressedAt = -Infinity;
        return;
      }
      aimHeld = true;
      aimToggled = false;
      aimPressedAt = performance.now();
      if (knifeDrawn()) stabTapped = predictStab = true;
    }
  };
  const onUp = (e: MouseEvent) => {
    const button = buttonOf(e, false);
    if (button === 0) flight.holdPitch(false);
    if (e.button === 0) ctrlClick = false;
    if (button === 2) canopyLook.release();
    if (button === 0) fireHeld = nadeButtons.left = false;
    if (button === 2) {
      nadeButtons.right = false;
      // A Mac's quick right click keeps the aim up (see macButtons).
      if (macButtons && aimHeld && performance.now() - aimPressedAt < MAC_AIM_TAP_MS)
        aimToggled = true;
      else aimHeld = aimToggled = false;
    }
  };
  // The mouse wheel walks the hands through what is carried, as in 1v1/5v5 (owner,
  // 2026-11-11): the main guns, the pistol, the Karambit, then each grenade type held; wheel down
  // is the next one, up the one before. Bounded so a trackpad burst is one switch.
  let wheelSlot: 0 | 1 | 2 | 3 | undefined;
  let lastWheel = -Infinity;
  const onWheel = (e: WheelEvent) => {
    if (!locked() || inventoryOpen || !Number.isFinite(e.deltaY) || e.deltaY === 0) return;
    e.preventDefault();
    const now = performance.now();
    // Scoped through a variable scope (the 15×): the wheel zooms, up in and down out, a step a
    // notch (bounded as the switching is), and does not change the gun.
    const steps = scopedSteps();
    if (steps) {
      if (now - lastWheel < 90) return;
      lastWheel = now;
      const i = steps.indexOf(zoomStep.target);
      const at = i < 0 ? steps.length - 1 : i;
      const to = steps[Math.max(0, Math.min(steps.length - 1, at + (e.deltaY < 0 ? 1 : -1)))]!;
      if (to !== zoomStep.target) {
        zoomStep.target = to;
        audio.zoom(e.deltaY < 0);
      }
      return;
    }
    if (now - lastWheel < 150 || !kit || kit.dead || seatedMe() || !onFoot() || nadeHands.busy)
      return;
    lastWheel = now;
    const order: Array<0 | 1 | 2 | 3 | "he" | "smoke" | "fire"> = [
      ...(kit.guns[0] ? ([0] as const) : []),
      ...(kit.guns[1] ? ([1] as const) : []),
      ...(kit.guns[2] ? ([3] as const) : []),
      2,
      ...(["he", "smoke", "fire"] as const).filter((t) =>
        kit!.bag.some((b) => b.item === `grenade-${t}` && b.qty > 0),
      ),
    ];
    // Where the hands are now (wire slots: 0 / 1 the main guns, 3 the pistol, 2 the Karambit).
    const here = nadeHand ?? (kit.active === -1 ? 2 : kit.active === 2 ? 3 : (kit.active as 0 | 1));
    const i = Math.max(0, order.indexOf(here));
    const next = order[(i + (e.deltaY < 0 ? -1 : 1) + order.length) % order.length]!;
    if (next === here) return;
    if (typeof next === "number") {
      putAwayNade();
      wheelSlot = next;
    } else {
      nadeHand = next;
      fireHeld = aimHeld = false;
      nadeHands.equip(next, now);
    }
  };
  const noMenu = (e: Event) => e.preventDefault();
  const lock = () => {
    audio.unlock();
    // Raw mouse deltas where the browser has them (no OS pointer acceleration), as in 1v1.
    if (!inventoryOpen) void capturePointer(renderer.domElement).catch(() => {});
  };
  // In play with no screen open and the mouse free: take it (a key press or a click anywhere on
  // the game that is not a button or a screen of its own).
  const takeMouse = () => {
    if (disposed || inventoryOpen || !scenePresented || kit?.dead || locked()) return;
    lock();
  };
  const onPress = (e: MouseEvent) => {
    if (!e.isTrusted || e.button !== 0 || locked()) return;
    const at = e.target instanceof Element ? e.target : null;
    if (!at || at === renderer.domElement) return; // the canvas's own click listener locks
    if (!at.closest(".duel-game")) return;
    if (at.closest("button,a,input,select,textarea,label,[role='dialog'],.br-inventory-layer"))
      return;
    takeMouse();
  };
  const clearHeldControls = () => {
    flight.holdPitch(false);
    canopyLook.release();
    keys.clear();
    edges.clear();
    fireHeld = fireTapped = predictTap = aimHeld = stabTapped = predictStab = false;
    nadeButtons.left = nadeButtons.right = nadeButtons.tapLeft = nadeButtons.tapRight = false;
    putAwayNade();
  };
  const onLockChange = () => {
    if (!locked()) clearHeldControls();
  };
  const onVisibility = () => {
    if (document.visibilityState !== "visible") clearHeldControls();
  };
  addEventListener("keydown", keyDown);
  addEventListener("keyup", keyUp);
  addEventListener("mousemove", onMouse);
  addEventListener("mousedown", onDown);
  addEventListener("mousedown", onPress);
  addEventListener("mouseup", onUp);
  addEventListener("wheel", onWheel, { passive: false });
  addEventListener("blur", clearHeldControls);
  // A match in progress asks before the tab closes or reloads (a stray browser shortcut, the
  // close button): the browser shows its own "leave site?" prompt instead of dropping the match.
  const confirmLeave = (e: BeforeUnloadEvent) => {
    const phase = latest?.phase;
    if ((phase !== "plane" && phase !== "active") || kit?.dead) return;
    e.preventDefault();
    e.returnValue = "";
  };
  addEventListener("beforeunload", confirmLeave);
  document.addEventListener("visibilitychange", onVisibility);
  document.addEventListener("pointerlockchange", onLockChange);
  renderer.domElement.addEventListener("contextmenu", noMenu);
  renderer.domElement.addEventListener("click", lock);

  const activeGun = (): Gun | null =>
    kit && kit.active >= 0 && !kit.dead ? (kit.guns[kit.active] as Gun | null) : null;
  function currentZoom() {
    const g = povGunNow ?? activeGun();
    if (!g || !viewmodel || viewmodel.aim < 0.5) return 1;
    // No gun has a scope of its own (items.ts): without an optic, the iron/rail view's 1.1×.
    if (!g.optic) return 1.1;
    const optic = ITEMS[g.optic] as OpticDef;
    // A variable scope at the setting the wheel chose (yours; a watched player's at its highest:
    // their setting is not sent).
    return optic.zoomSteps && !povGunNow ? zoomStep.now : optic.zoom;
  }
  /**
   * The variable scope's setting (items.ts zoomSteps): the one chosen, and the one drawn, which
   * eases to it over about a tenth of a second. Kept per optic for as long as it is on the gun
   * in hand; a new one starts at its highest.
   */
  const zoomStep = { optic: "" as string, target: 0, now: 0 };
  /**
   * Riding a lift, the view turns to the cab's door while the doors close (owner, 2026-11-30:
   * "make sure the character is facing the door exit now player have to spin around"): you walk
   * in facing the back wall and the panel, and stepped out at the other end facing it. Eased
   * over the doors' second, once per ride; the mouse still turns the view meanwhile.
   */
  const liftTurn = { ride: "", until: 0 };
  function faceLiftDoor(dtMs: number) {
    const st = body.lift;
    if (body.phase !== "lift" || !st || !island || !kit || kit.dead) {
      liftTurn.ride = "";
      return;
    }
    const l = lifts(island.hf)[st.id];
    if (!l) return;
    const ride = `${st.id}:${st.from}:${st.to}`;
    const now = performance.now();
    if (ride !== liftTurn.ride) {
      liftTurn.ride = ride;
      liftTurn.until = now + LIFT.closeMs;
    }
    if (now > liftTurn.until) return;
    // The shortest way round, a quarter of what is left every 60 ms or so.
    const off = Math.atan2(Math.sin(l.yaw - yaw), Math.cos(l.yaw - yaw));
    const k = Math.abs(off) < 0.002 ? 1 : 1 - Math.exp(-dtMs / 220);
    yaw += off * k;
  }
  /** The variable scope's settings while scoped through one, else null. */
  function scopedSteps(): readonly number[] | null {
    const g = activeGun();
    if (povGunNow || !g?.optic || !viewmodel || viewmodel.aim < 0.5 || !onFoot()) return null;
    return (ITEMS[g.optic] as OpticDef).zoomSteps ?? null;
  }
  function easeZoom(dt: number) {
    const g = activeGun();
    const optic = g?.optic ? (ITEMS[g.optic] as OpticDef) : null;
    if (!optic?.zoomSteps) {
      zoomStep.optic = "";
      return;
    }
    if (zoomStep.optic !== g!.optic) {
      zoomStep.optic = g!.optic!;
      zoomStep.target = zoomStep.now = optic.zoom;
    }
    // (Eased in the zoom's log: each step looks the same size.)
    const k = 1 - Math.exp(-dt / 0.06);
    zoomStep.now = Math.exp(
      Math.log(zoomStep.now) + (Math.log(zoomStep.target) - Math.log(zoomStep.now)) * k,
    );
    if (Math.abs(zoomStep.now - zoomStep.target) < 0.01) zoomStep.now = zoomStep.target;
  }
  /**
   * No shooting on the run (owner, 2026-11-30: "Sprinting and shooting should not work, looks
   * really strange"): the trigger stops the sprint, and the shot waits until the gun is up out
   * of the sprint's carry, SPRINT_RAISE_MS after the last sprinting step (the carry blends out
   * at 16/s: viewmodel-motion.ts sprintOut). The room refuses a shot straight out of a sprint
   * (match.ts fireBlocked). A click meanwhile is kept and fires when the gun is up.
   */
  const SPRINT_RAISE_MS = 160;
  let sprintedAt = -Infinity;
  /** The trigger (or the Karambit's slash) asked for, on foot. */
  const triggerAsked = () =>
    (fireHeld || fireTapped || predictTap) &&
    !inventoryOpen &&
    locked() &&
    body.phase === "ground" &&
    !seatedMe();
  /** The sprint key as it counts: not while aiming, healing or pulling the trigger. */
  const sprintHeld = () => keys.has(binds.sprint) && !aimHeld && !kit?.heal && !triggerAsked();
  /** The gun is up: no sprinting step for SPRINT_RAISE_MS. */
  const gunUp = (now: number) => now - sprintedAt >= SPRINT_RAISE_MS;
  /** The watched player's gun as a Gun (from their row's codes), kept while it is the same. */
  const povGunCache = { key: "", gun: null as Gun | null };
  function povGunFor(gun: number, optic: number, muzzle: number, laser = 0): Gun | null {
    const key = `${gun}/${optic}/${muzzle}/${laser > 0}`;
    if (key !== povGunCache.key) {
      const item = itemFromCode(gun);
      povGunCache.key = key;
      povGunCache.gun =
        item && ITEMS[item]?.category === "weapon"
          ? {
              item: item as WeaponId,
              mag: 1,
              optic: optic >= 0 ? (itemFromCode(optic) ?? null) : null,
              muzzle: muzzle >= 0 ? (itemFromCode(muzzle) ?? null) : null,
              ...(laser > 0 ? { laser: "laser" as const } : {}),
            }
          : null;
    }
    return povGunCache.gun;
  }
  /**
   * This frame's Laser Sight beams (laser-beam.ts). Yours (or, spectating in first person, the
   * watched player's): from the lens on the gun as drawn (the viewmodel's own camera, carried
   * over to the scene camera at the same depth and place on the screen) to where the middle of
   * the screen meets the world, as the hip-fire cone is centred there. Others': from the lens on
   * the gun their character holds to where their view (their heading, the pitch in their row)
   * meets the world. A beam stops at the first wall, the ground, a tree or a body in its way.
   */
  const laserView = new THREE.Vector3(),
    laserBarrel = new THREE.Vector3(),
    laserAim = new THREE.Vector3(),
    laserFrom = new THREE.Vector3(),
    laserTo = new THREE.Vector3(),
    laserDir = new THREE.Vector3(),
    laserEye = new THREE.Vector3();
  const laserBodies: LaserBody[] = [];
  const laserNear: OtherPose[] = [];
  let laserViewSeen = false;
  /** drawLasers' time, summed since the arena began (debug(): the cost a frame). */
  const laserCost = { ms: 0, frames: 0 };
  function laserEnd(origin: THREE.Vector3, dir: THREE.Vector3, skip: number, out: THREE.Vector3) {
    const hit = solid().raycast(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, LASER_RANGE);
    const t = laserBodyHit(origin, dir, hit ? hit.distance : LASER_RANGE, laserBodies, skip);
    out.copy(origin).addScaledVector(dir, t);
    return t < LASER_RANGE - 0.01;
  }
  function drawLasers(pov: OtherPose | null) {
    laserFx.begin();
    // The bodies a beam can stop on: those drawn near, and you.
    laserBodies.length = 0;
    for (const o of others)
      if (!o.occluded && o.phase !== "dead" && o.d < LASER_RANGE * LASER_RANGE)
        laserBodies.push({
          x: o.pos.x,
          y: o.pos.y,
          z: o.pos.z,
          height: o.crouched ? 1.2 : 1.8,
          seat: o.seat,
        });
    if (kit && !kit.dead && body.phase !== "plane")
      laserBodies.push({
        x: body.x,
        y: body.y,
        z: body.z,
        height: body.crouched ? 1.2 : 1.8,
        seat: mySeat,
      });
    const g = activeGun();
    const mine = pov
      ? !!povGunNow && pov.laser >= 2
      : !!kit &&
        !kit.dead &&
        !!g?.laser &&
        !laserOff() &&
        (body.phase === "ground" || body.phase === "lift") &&
        !seatedMe() &&
        !nadeHand &&
        !knifeDrawn() &&
        !kit.heal &&
        rappelBlend < 0.05;
    if (mine && viewmodel) {
      // The lens as drawn; the last place seen while the gun is out of view (a scope's view).
      if (viewmodel.laserEmitter(laserView, laserBarrel)) laserViewSeen = true;
      if (laserViewSeen) {
        const k =
          Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) /
          Math.tan(THREE.MathUtils.degToRad(viewmodel.viewFov) / 2);
        laserFrom
          .set(laserView.x * k, laserView.y * k, laserView.z)
          .applyMatrix4(camera.matrixWorld);
        camera.getWorldDirection(laserDir);
        const seat = pov ? pov.seat : mySeat;
        let lit = laserEnd(camera.position, laserDir, seat, laserTo);
        // Sprinting or reloading, the gun is turned aside: the beam leaves the lens along the
        // barrel (owner, 2026-11-29), blended in and out with the gun's move. The barrel is the
        // view's (drawn at its own field of view): x and y scale as the lens point's.
        const follow = viewmodel.laserFollow;
        if (follow > 0.002) {
          laserBarrel.set(laserBarrel.x * k, laserBarrel.y * k, laserBarrel.z).normalize();
          laserBarrel.transformDirection(camera.matrixWorld);
          laserAim.subVectors(laserTo, laserFrom).normalize().lerp(laserBarrel, follow).normalize();
          lit = laserEnd(laserFrom, laserAim, seat, laserTo);
        }
        laserFx.add(laserFrom, laserTo, 0.5, lit);
      }
    } else laserViewSeen = false;
    // Others', nearest first. Through a scope, as far as they look (their distance over the
    // zoom): a beam is seen as far off as the scope brings it.
    laserNear.length = 0;
    const zoom = Math.max(
      1,
      Math.tan(THREE.MathUtils.degToRad(BASE_FOV) / 2) /
        Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2),
    );
    const seenM = LASER_SEEN_M * zoom;
    const seen = seenM * seenM;
    for (const o of others)
      if (o.laser >= 2 && !o.occluded && o.seat !== povSeat && o.phase === "ground" && o.d < seen)
        laserNear.push(o);
    laserNear.sort((a, b) => a.d - b.d);
    let drawnOthers = 0;
    for (const o of laserNear) {
      if (drawnOthers >= LASER_OTHERS) break;
      const slot = actors.find((s) => s.seat === o.seat);
      const emitter = slot && slot.actor.root.visible ? characterLaserEmitter(slot.actor) : null;
      if (!emitter) continue;
      emitter.getWorldPosition(laserFrom);
      const pitch = laserPitch(o.laser) ?? 0;
      lookDirection(o.yaw, pitch, laserDir);
      laserEye.set(o.pos.x, o.pos.y + (o.crouched ? CROUCH_EYE_HEIGHT : EYE_HEIGHT), o.pos.z);
      let lit = laserEnd(laserEye, laserDir, o.seat, laserTo);
      // Their gun turned well away from where they look (a sprint's carry, a reload): the beam
      // along its barrel, as yours (the lens looks down the device's −Z).
      emitter.getWorldDirection(laserBarrel).negate();
      const off = laserBarrel.dot(laserDir);
      const follow = 1 - THREE.MathUtils.smoothstep(off, Math.cos(0.36), Math.cos(0.18));
      if (follow > 0.002) {
        laserAim.subVectors(laserTo, laserFrom).normalize().lerp(laserBarrel, follow).normalize();
        lit = laserEnd(laserFrom, laserAim, o.seat, laserTo);
      }
      // From the lens towards where they look (the beam bends nowhere: it leaves the lens for
      // that point).
      const dist = Math.sqrt(o.d);
      const fade = 1 - Math.max(0, Math.min(1, (dist - seenM * 0.75) / (seenM * 0.25)));
      laserFx.add(laserFrom, laserTo, 0.42 * fade, lit);
      drawnOthers++;
    }
    laserFx.end(camera, drawSize.y, zoom);
  }
  const onFoot = () => flight.seat === null && (body.phase === "ground" || body.phase === "swim");
  /** On the climbing rope (a "ladder" whose climb is the rope's: ladders.ts). */
  const onRope = () =>
    body.phase === "ladder" && !!island && !!ladders(island.hf)[body.ladder?.id ?? -1]?.rope;
  const sendAct = (a: BrAct) => send?.(JSON.stringify({ v: 1, type: "br-act", ...a }));
  /** When a Painkillers tick last raised your health (frame clock): the health bar pulses. */
  let regenPulseAt = -1e9;
  /** A use of Painkillers lasts (ms): Field Medic shortens it, as on the server. */
  const pillsMs = (k: BrKitView | null | undefined) =>
    (ITEMS.painkillers as { useMs: number }).useMs *
    (k && perkOn(k.tablet, "field-medic") ? PERK_EFFECT.heal : 1);
  /** Your own use: its share (0–1) from the kit's end time, or null when not taking them. */
  const ownPillsShare = (server: number) =>
    kit && !kit.dead && kit.heal?.item === "painkillers"
      ? Math.min(0.999, Math.max(0, 1 - (kit.heal.until - server) / pillsMs(kit)))
      : null;
  /** Others taking Painkillers: when each was first seen doing it (frame clock). */
  const pillsSeenAt = new Map<number, number>();
  /** How far into each use the sounds have played (seat; −1: yours). */
  const pillsHeard = new Map<number, number>();
  /**
   * The use's sounds as its timeline crosses them (PAINKILLER_CUES): yours (or the watched
   * player's) unplaced; others' at them, close by only (br-audio.ts painkiller). Only players
   * whose rows this client has: nothing the server withheld.
   */
  function pillsSounds(pov: OtherPose | null, own: number | null, now: number) {
    const cue = (key: number, u: number | null, at: [number, number, number] | null) => {
      if (u === null) {
        pillsHeard.delete(key);
        return;
      }
      const was = pillsHeard.get(key) ?? 0;
      for (const [t, c] of PAINKILLER_CUES) if (t > was && t <= u) audio.painkiller(c, at);
      pillsHeard.set(key, u);
    };
    cue(-1, own, null);
    for (const o of others) {
      if (pov && o.seat === pov.seat) continue;
      const u = pillsShare(o.seat, o.pills > 0 && o.phase === "ground", now);
      const near = o.d < PAINKILLER_RANGE_M * PAINKILLER_RANGE_M;
      cue(o.seat, near ? u : null, near ? [o.pos.x, o.pos.y + 1.2, o.pos.z] : null);
    }
  }
  /** Another player's use: its share from when their row first showed it (null: not now). */
  function pillsShare(seat: number, on: boolean, now: number) {
    if (!on) {
      pillsSeenAt.delete(seat);
      return null;
    }
    let at = pillsSeenAt.get(seat);
    if (at === undefined) pillsSeenAt.set(seat, (at = now));
    return Math.min(0.999, (now - at) / pillsMs(null));
  }
  /** The Laser Sight's switch as just pressed, until the kit carries it (or 1.5 s pass). */
  const laserSwitch = { off: false, until: 0 };
  const laserOff = () =>
    performance.now() < laserSwitch.until && laserSwitch.off !== !!kit?.laserOff
      ? laserSwitch.off
      : !!kit?.laserOff;
  const myRopeHeard = () =>
    body.phase === "rappel" && body.rappel && !kit?.dead ? rappelSeen(body.rappel, myHeard) : null;
  /** A rappel's sounds as its descent passes them (`at` null: yours, centred). */
  const rappelSound = (
    key: number,
    seen: RappelSeen | null,
    at: [number, number, number] | null,
    y: number,
  ) => {
    if (!seen) {
      if (rappelHeard.has(key)) rappelHeard.delete(key);
      return;
    }
    let h = rappelHeard.get(key);
    if (!h) {
      h = { stage: seen.stage, of: seen.of, y };
      rappelHeard.set(key, h);
      return;
    }
    const from = h.stage === seen.stage && seen.of >= h.of ? h.of : 0;
    const passed = (mark: number) => from < mark && seen.of >= mark;
    const boot = () => {
      if (!island) return;
      if (at) audio.step(island.footstepSurface(at[0], at[1], at[2]), at);
      else audio.step(island.footstepSurface(body.x, body.y, body.z), null);
    };
    if (seen.stage === "on") {
      if (passed(0.36)) audio.ropeGrab(at, 0.6);
      if (passed(0.66) || passed(0.92)) boot();
    } else if (seen.stage === "up") {
      if (passed(0.2) || passed(0.55)) boot();
    } else if (seen.stage === "land") {
      if (passed(0.6)) boot();
    } else if (seen.of > 0) {
      if (passed(0.15)) audio.rappelZip(at);
      if (passed(0.8)) boot();
      h.y = y;
    } else if (Math.abs(y - h.y) > RAPPEL_STEP_M) {
      // Walking on the wall (up it, or the last of the rope down): a boot every step.
      h.y = y;
      boot();
      audio.ropeGrab(at, 0.4);
    }
    h.stage = seen.stage;
    h.of = seen.of;
  };

  function selectNade() {
    if (!onFoot()) return;
    const carried = (["he", "smoke", "fire"] as const).filter((t) =>
      kit?.bag.some((b) => b.item === `grenade-${t}` && b.qty > 0),
    );
    if (nadeHands.busy) return; // mid-throw: the hand is not free
    const i = nadeHand ? carried.indexOf(nadeHand) : -1;
    nadeHand = carried.length ? carried[(i + 1) % carried.length]! : null;
    if (nadeHand) {
      fireHeld = aimHeld = false;
      nadeHands.equip(nadeHand, performance.now());
    } else nadeHands.clear();
    if (!carried.length) feed({ kind: "toast", text: "NO GRENADES", tone: "warn" });
  }

  /** The input for this 30 Hz step, from the keys and the camera direction. */
  /** The aircraft's controls as the keys hold them now (none while an overlay is open). */
  const heldFlightKeys: FlightKeys = {
    throttleUp: false,
    throttleDown: false,
    rollLeft: false,
    rollRight: false,
    rudderLeft: false,
    rudderRight: false,
    brake: false,
    pitchUp: false,
    pitchDown: false,
  };
  function flightKeys(): FlightKeys {
    const k = heldFlightKeys,
      on = !inventoryOpen;
    k.throttleUp = on && keys.has(binds.forward);
    k.throttleDown = on && keys.has(binds.back);
    k.rollLeft = on && keys.has(binds.left);
    k.rollRight = on && keys.has(binds.right);
    k.rudderLeft = on && keys.has(binds.dive);
    k.rudderRight = on && keys.has(binds.reload);
    k.brake = on && keys.has(binds.jump);
    k.pitchUp = on && keys.has("ArrowUp");
    k.pitchDown = on && keys.has("ArrowDown");
    return k;
  }
  /** The flight preview's input this frame (one object, refilled). */
  const aheadWire: Partial<FlightWire> & { jump?: boolean } = {};
  function sample(): DropInput & {
    pitch: number;
    fire: boolean;
    aim: boolean;
    reload: boolean;
    slot?: 0 | 1 | 2 | 3;
  } {
    const f = Number(keys.has(binds.forward)) - Number(keys.has(binds.back)),
      s = Number(keys.has(binds.right)) - Number(keys.has(binds.left));
    syncCanopyLook();
    // (The heading as last drawn: letting go of A/D holds the course the view shows.)
    canopyLook.keyboard(drawnHeading ?? flightHeading(), s !== 0);
    const edge = (code: string) => {
      const had = edges.has(code);
      edges.delete(code);
      return had;
    };
    // An overlay (inventory, map, tablet) is open: no discrete actions leak from the keys
    // (movement continues, as in PUBG: the match never pauses). The weapon keys still switch
    // guns (owner, 2026-11-29: with the inventory open, 2 did nothing and the AWP stayed in
    // the hand: "cant switch weapon from AWP to AK").
    if (inventoryOpen)
      for (const c of [
        binds.interact,
        binds.reload,
        binds.cancel,
        binds.bandage,
        binds.painkillers,
        binds.medkit,
        binds.laser,
      ])
        edges.delete(c);
    const space = edge(binds.jump);
    // Wire slots: 0 / 1 the main guns, 3 the pistol, 2 the Karambit.
    const wheeled = inventoryOpen ? undefined : wheelSlot;
    wheelSlot = undefined;
    const asked = edge(binds.primary)
      ? 0
      : edge(binds.secondary)
        ? 1
        : edge(binds.pistol)
          ? 3
          : edge(binds.knife)
            ? 2
            : wheeled;
    const slot = switchRequest(asked);
    if (nadeHand) {
      const carried = () =>
        kit?.bag.reduce((n, b) => n + (b.item === `grenade-${nadeHand}` ? b.qty : 0), 0) ?? 0;
      if (!onFoot() || kit?.dead) putAwayNade();
      else {
        const t = performance.now();
        const step = nadeHands.step(
          nadeButtons.left || nadeButtons.tapLeft,
          nadeButtons.right || nadeButtons.tapRight,
          t,
          !body.grounded,
        );
        if (step === "spawn" && nadeHands.throwing)
          sendAct({ act: "throw", nade: nadeHand, kind: nadeHands.throwing.kind });
        // The next grenade of the type comes up after the throw, or the hand empties.
        if (step === "done") {
          if (carried() > 0) nadeHands.equip(nadeHand, t);
          else putAwayNade();
        } else if (!nadeHands.busy && carried() === 0) putAwayNade();
      }
    }
    nadeButtons.tapLeft = nadeButtons.tapRight = false;
    // In the aircraft (aircraft-client.ts): the keys are its controls. E gets out (at any time:
    // with the parachute in the air), F the engine (or, as the passenger with the pilot's seat empty,
    // moving over to it), G the flaps, C the camera, Alt held looks around.
    if (flight.seat !== null) {
      for (const c of [binds.primary, binds.secondary, binds.pistol, binds.knife, binds.grenade])
        edges.delete(c);
      if (edge(binds.interact)) sendAct({ act: "exit" });
      if (edge(binds.inspect)) {
        if (flight.seat === 0) sendAct({ act: "engine" });
        else if (flight.server && flight.server.pilot < 0) sendAct({ act: "seat" });
      }
      if (edge(binds.flaps) && flight.seat === 0) flight.nextFlaps();
      if (edge(binds.crouch)) flight.camera = (flight.camera + 1) % 3;
      edges.delete(binds.reload);
      edges.delete(binds.jump);
      flight.look.held = flight.seat === 1 || (keys.has(binds.walk) && !inventoryOpen);
      const wire = flight.seat === 0 ? flight.steer(flightKeys(), TICK_MS / 1000) : null;
      return {
        forward: 0,
        strafe: 0,
        yaw,
        pitch,
        jump: flight.seat === 0 && keys.has(binds.jump) && !inventoryOpen,
        crouch: false,
        sprint: false,
        walk: false,
        jumpOut: false,
        dive: false,
        fire: false,
        aim: false,
        reload: false,
        ...(wire ?? {}),
      };
    }
    const reload = edge(binds.reload);
    // Discrete actions: E picks up what the prompt shows; 5 medkit, 6 bandage (hotbar).
    const interactPressed = edge(binds.interact);
    // On the climbing rope E lets go (stepping off within a stride of either end): the server
    // decides (ladders.ts ropeRelease).
    if (interactPressed && body.phase === "ladder" && onRope()) sendAct({ act: "ladder" });
    // On a rope down a wall E lets go where that is safe (a short drop from the floor, or
    // back over the edge at the top): the server decides (rappel.ts rappelRelease).
    else if (interactPressed && body.phase === "rappel") sendAct({ act: "rappel" });
    else if (interactPressed && prompt) {
      if (prompt.kind === "exit") sendAct({ act: "exit" });
      else if (prompt.kind === "board") sendAct({ act: "board" });
      else if (prompt.kind === "enter") sendAct({ act: "enter", id: prompt.id });
      else if (prompt.kind === "zip") {
        // Once per press: the server validates and starts the ride (a held key does not repeat).
        if (onFoot() && body.phase === "ground") sendAct({ act: "zip" });
      } else if (prompt.kind === "ladder") {
        if (onFoot() && body.phase === "ground") sendAct({ act: "ladder" });
      } else if (prompt.kind === "rappel") {
        // Once per press: the server finds the edge again itself and starts the descent.
        if (onFoot() && body.phase === "ground") sendAct({ act: "rappel" });
      } else if (prompt.kind === "lift") {
        // The server checks you stand in the cab or at its door and starts the ride.
        if (onFoot() && body.phase === "ground" && prompt.id >= 0)
          sendAct({ act: "lift", floor: prompt.id });
      } else if (prompt.kind === "door") {
        if (onFoot()) {
          const d = island?.island.doors.doors[prompt.id];
          const was = doorOpen[prompt.id] ?? 0;
          // (Shutting a door you stand in is refused by the server: nothing to guess.)
          const guess =
            !!d && !(was === 1 && hullOnDoor(d, body.x, body.y, body.z, eyeHeight + 0.2, 0.35));
          doorGuesses.push({ id: guess ? prompt.id : -1, was, seq, at: performance.now() });
          if (guess) setDoorHere(prompt.id, was ? 0 : 1);
          sendAct({ act: "door", id: prompt.id });
        }
      } else if (prompt.kind === "crate") {
        if (onFoot()) openCrateListener?.();
      } else if (onFoot()) sendAct({ act: "pickup", id: prompt.id });
    }
    if (edge(binds.bandage) && onFoot()) sendAct({ act: "heal", item: "bandage" });
    if (edge(binds.painkillers) && onFoot()) sendAct({ act: "heal", item: "painkillers" });
    if (edge(binds.medkit) && onFoot()) sendAct({ act: "heal", item: "medkit" });
    if (edge(binds.cancel) && kit?.heal) sendAct({ act: "cancel" });
    // The Laser Sight's switch: shown at once (the server's answer confirms it in the kit).
    if (edge(binds.laser) && kit && !kit.dead) {
      if (kit.guns.some((g) => g?.laser)) {
        laserSwitch.off = !laserOff();
        laserSwitch.until = performance.now() + 1500;
        audio.zoom(!laserSwitch.off);
        feed({ kind: "toast", text: laserSwitch.off ? "Laser off" : "Laser on", tone: "ok" });
        sendAct({ act: "laser" });
      } else {
        audio.denied();
        feed({ kind: "toast", text: "NO LASER SIGHT FITTED", tone: "warn" });
      }
    }
    const armed = !inventoryOpen && locked();
    // (A sprinting step: the gun is in the sprint's carry until SPRINT_RAISE_MS after it.)
    const tNow = performance.now();
    const sprintNow = sprintHeld() && (f !== 0 || s !== 0) && body.phase === "ground";
    if (sprintNow) sprintedAt = tNow;
    const ready = gunUp(tNow);
    const tapped = fireTapped,
      stab = stabTapped;
    // (A click while the gun comes up is kept for the step it is up.)
    fireTapped = tapped && !ready;
    stabTapped = false;
    return {
      forward: f,
      strafe: s,
      yaw,
      pitch,
      // (Getting up from prone is not a jump: Space held through it jumps only once up.)
      jump: body.phase === "ground" && keys.has(binds.jump) && !lying(body),
      crouch: crouchAsked(),
      ...(stance.prone && body.phase === "ground" ? { prone: true } : {}),
      sprint: sprintHeld(),
      walk: keys.has(binds.walk),
      // Space: leave the plane (the canopy opens at once); the dive key (Q) under it: dive.
      jumpOut: body.phase === "plane" && space,
      dive: body.phase === "parachute" && keys.has(binds.dive),
      ...(canopyLook.active ? { canopyYaw: canopyLook.course } : {}),
      // Never from the driver's seat (the server refuses it too; owner, 2026-11-11: shots and
      // tracers came out of a car while driving).
      fire: armed && (fireHeld || tapped) && onFoot() && !seatedMe() && ready,
      aim: armed && (aimHeld || stab) && body.phase === "ground" && !seatedMe(),
      reload,
      ...(slot !== undefined ? { slot } : {}),
    };
  }

  /**
   * A weapon switch is sent once, on the key press. Until the room's kit shows that weapon in
   * the hand, it is sent again every SWITCH_RESEND_MS (a few times at most): a lost or dropped
   * packet otherwise lost the switch for good (owner, 2026-11-29). Sending it again is harmless:
   * the room ignores a switch to the weapon already in the hand.
   */
  let switchAsk: { slot: 0 | 1 | 2 | 3; at: number; tries: number } | null = null;
  function switchRequest(asked: 0 | 1 | 2 | 3 | undefined) {
    const t = performance.now();
    if (asked !== undefined) {
      switchAsk = { slot: asked, at: t, tries: 0 };
      return asked;
    }
    if (!switchAsk) return undefined;
    const want = switchAsk.slot === 3 ? 2 : switchAsk.slot === 2 ? -1 : switchAsk.slot;
    if (!kit || kit.dead || kit.active === want || (want >= 0 && !kit.guns[want])) {
      switchAsk = null;
      return undefined;
    }
    if (t - switchAsk.at < SWITCH_RESEND_MS) return undefined;
    if (switchAsk.tries >= 3 || !onFoot() || seatedMe()) {
      switchAsk = null;
      return undefined;
    }
    switchAsk.at = t;
    switchAsk.tries++;
    return switchAsk.slot;
  }

  /** The Karambit is in the hand: on foot, alive, no gun drawn, no grenade up, not driving. */
  function knifeDrawn() {
    return !!kit && !kit.dead && kit.active === -1 && onFoot() && !nadeHand && !seatedMe();
  }
  /** Our own swing at once (animation and sound); the server decides the hit, same gates. */
  function predictKnife(server: number, attack: "slash" | "stab") {
    if (!kit || !viewmodel || !knifeDrawn() || body.phase !== "ground") return;
    if (server < kit.drawUntil || server < knifeReadyAt) return;
    knifeReadyAt = server + KNIFE[attack].cooldownMs;
    viewmodel.knifeAttack(attack);
  }

  /** Predict our own shot for immediate sound, flash and kick (the server decides the hit). */
  function predictShot(now: number, server: number, pull: boolean) {
    const g = activeGun();
    if (!g || !kit || !viewmodel) return;
    const d = ITEMS[g.item] as WeaponDef;
    // Semi-automatic (the Deagle): one shot per press, as the server counts trigger pulls.
    if (d.semiAuto && !pull) return;
    const mag = g.mag - predictedShots;
    if (mag <= 0 || kit.heal || (kit.reloadUntil && server < kit.reloadUntil)) return;
    if (server < kit.drawUntil || now - lastShotAt < d.intervalMs) return;
    lastShotAt = now;
    predictedShots++;
    aimRecoil.shot(
      server,
      !!d.recoil,
      (g.muzzle ? (ITEMS[g.muzzle] as { recoilScale?: number }).recoilScale : 1) ?? 1,
      d.recoil ?? "rifle",
    );
    viewmodel.shot(now);
    audio.shot(d.model, g.muzzle === "silencer", null, d.hearM);
  }

  // ------------------------------------------------------------------ snapshots
  let aimed = false;
  /** When the last "being shot at" cue played (shot-awareness.ts). */
  let shotAtAt = -Infinity;
  /** When the ambience was last measured (ms, frame clock). */
  let ambienceAt = -Infinity;
  /** The seagull towns' areas, measured from the layout once the island is in. */
  let seagulls: ReturnType<typeof seagullAreas> | null = null;
  /** Last frame's position, for the swimming sound's stroke. */
  let swimFromX = 0,
    swimFromZ = 0;
  /** Who hit this player, and when (ms, local). */
  const hitMeAt = new Map<number, number>();
  /** The last hit or hurt event on this player (ms, local): health lost without one is the gas. */
  let damageEventAt = -Infinity;
  /** Victims that already had their mist in this batch (a shotgun's pellets land together). */
  const mistGiven = new Set<number>();
  const woundAt = { x: 0, y: 0, z: 0 },
    woundHit = {
      point: woundAt,
      direction: { x: 0, y: 0, z: 0 },
      zone: "chest" as string,
      light: false,
    },
    damageFrom = { key: 0, x: 0, z: 0 },
    lookDir = new THREE.Vector3();
  function onCombat(view: BrView, now: number) {
    // Shooters that hit this player in this batch: their shots sound as damage, not near misses.
    // (A hit can arrive ahead of its shot now, in a `br-fast` message: remembered briefly.)
    const hitMeBy = new Set<number>();
    for (const e of view.combat ?? [])
      if (e.type === "hit" && e.victim === mySeat) {
        hitMeBy.add(e.seat);
        hitMeAt.set(e.seat, now);
      }
    for (const [seat, at] of hitMeAt) {
      if (now - at > 400) hitMeAt.delete(seat);
      else hitMeBy.add(seat);
    }
    mistGiven.clear();
    let ownHitShown = false;
    const ownHitHead = (view.combat ?? []).some(
      (e) => e.type === "hit" && e.seat === mySeat && e.zone === "head",
    );
    for (const e of view.combat ?? []) {
      if (e.type === "act") {
        // The answer to a door request: a refusal puts the guessed door back.
        if (e.act === "door" && e.seat === mySeat) {
          const g = doorGuesses.shift();
          if (g && g.id >= 0 && !e.ok) setDoorHere(g.id, g.was);
        }
        if (e.ok && e.act === "pickup") {
          // The sound only (owner, 2026-11-30: remove texts like "you picked up red dot sight";
          // the item is in the hotbar or the inventory).
          if (e.item === "tablet") audio.tabletLoot();
          else audio.pickup();
        } else if (e.ok && e.act === "perk" && e.used) {
          feed({
            kind: "toast",
            text: "Perks locked in · the Tactical Tablet is used up",
            tone: "ok",
          });
        } else if (!e.ok && e.reason) {
          audio.denied();
          feed({ kind: "toast", text: e.reason.toUpperCase(), tone: "warn" });
        }
        continue;
      }
      if (e.type === "mark") {
        impacts.emit(
          {
            point: { x: e.p[0], y: e.p[1], z: e.p[2] },
            normal: { x: e.n[0], y: e.n[1], z: e.n[2] },
            surface: MARK_SURFACE[e.s] ?? "concrete",
          },
          performance.now(),
        );
        continue;
      }
      if (e.type === "melee") {
        if (e.seat !== mySeat) {
          audio.knifeSwing(e.attack, e.origin, e.hearM);
          actors.find((a) => a.seat === e.seat)?.actor.shot(now, e.attack);
        }
        continue;
      }
      if (e.type === "shot") {
        // Spectating in first person: their shot kicks the gun in view, as one's own does.
        if (e.seat === povSeat) viewmodel?.shot(now);
        if (e.seat !== mySeat) {
          audio.shot(e.gun, e.silenced, e.origin, e.hearM);
          const slot = actors.find((a) => a.seat === e.seat);
          slot?.actor.shot(now);
          // A bullet going close by without hitting: "you are being shot at".
          const end: [number, number, number] = e.impact ?? [
            e.origin[0] + e.dir[0] * 600,
            e.origin[1] + e.dir[1] * 600,
            e.origin[2] + e.dir[2] * 600,
          ];
          if (
            !hitMeBy.has(e.seat) &&
            kit &&
            !kit.dead &&
            now - shotAtAt > SHOT_AT_GAP_MS &&
            passBy(e.origin, end, [body.x, body.y + eyeHeight, body.z]) < NEAR_MISS_M
          ) {
            shotAtAt = now;
            audio.shotAt();
          }
        }
        continue;
      }
      if (e.type === "hit") {
        // (A shotgun's pellets land together: one marker and one sound for the lot, a
        // headshot's if any of them was one.)
        if (e.seat === mySeat && !ownHitShown) {
          ownHitShown = true;
          audio.hit(ownHitHead);
          if (kit?.active === -1) audio.knifeHit();
          feed({ kind: "hit", head: ownHitHead, kill: false });
        }
        if (e.victim === mySeat) {
          // Where it came from (the shooter's place now; the crescent is turned to the camera
          // every frame) and what took it: the helmet or the vest, or the body.
          const src = latest?.players.find((r) => r[0] === e.seat);
          const armoured =
            e.broke.length > 0 ||
            (e.zone === "head"
              ? !!kit?.helmet
              : e.zone !== "legs" && (!!kit?.vest || !!kit?.plates.some(Boolean)));
          damageEventAt = now;
          if (src) {
            damageFrom.key = e.seat;
            damageFrom.x = src[1]!;
            damageFrom.z = src[3]!;
          }
          damageFx.hit(src ? damageFrom : null, e.damage, armoured, now);
          if (e.broke.length) audio.armourBreak();
        } else if (e.victim !== povSeat) {
          // The red mist on a body in view (impacts.ts `flesh`): never the one the camera is
          // in. On the body as it is drawn, carried on the way the bullet went (from the
          // shooter: your own eye, or their head as last drawn).
          const seen = others.find((o) => o.seat === e.victim);
          woundAt.x = e.point[0];
          woundAt.y = e.point[1];
          woundAt.z = e.point[2];
          anchorHit(woundAt, seen?.pos, woundAt);
          const by = e.seat === mySeat ? null : others.find((o) => o.seat === e.seat);
          const d = woundHit.direction;
          if (e.seat === mySeat) {
            d.x = woundAt.x - camera.position.x;
            d.y = woundAt.y - camera.position.y;
            d.z = woundAt.z - camera.position.z;
          } else if (by) {
            d.x = woundAt.x - by.pos.x;
            d.y = woundAt.y - (by.pos.y + 1.5);
            d.z = woundAt.z - by.pos.z;
          } else d.x = d.y = d.z = 0;
          woundHit.zone = e.zone;
          woundHit.light = mistGiven.has(e.victim);
          mistGiven.add(e.victim);
          impacts.flesh(woundHit, performance.now());
        }
        continue;
      }
      if (e.type === "nade") {
        nadeFx.thrown(e.id, e.nade, e.o, e.v, e.at, e.g);
        continue;
      }
      if (e.type === "boom") {
        nadeFx.boom(e.id, e.x, e.y, e.z, now);
        if (e.id >= 0) audio.grenade("he", [e.x, e.y, e.z]);
        else audio.boom([e.x, e.y, e.z]);
        continue;
      }
      if (e.type === "area") {
        const total = e.nade === "smoke" ? 18_000 : 7000;
        nadeFx.area(e.id, e.nade, e.x, e.y, e.z, e.until - total, e.until, serverClock());
        continue;
      }
      if (e.type === "hurt") {
        // (A blast, a fire, a fall, a vehicle: the edge flash, no direction.)
        if (e.victim === mySeat) {
          damageEventAt = now;
          damageFx.hit(null, e.damage, false, now);
        } else if (e.seat === mySeat) feed({ kind: "hit", head: false, kill: false });
        continue;
      }
      if (e.type === "elim") {
        // Once per victim: a seat is eliminated once a match, and the same event can arrive
        // twice (the fast path and a view, a reconnect replaying a tick).
        if (elimSeen.has(e.seat)) continue;
        elimSeen.add(e.seat);
        // The kill feed's row: who, with what, whom (gas and self-eliminations told apart).
        const weapon: BrKillWeapon =
          e.gun === "m4a1s"
            ? "m4"
            : e.gun === "ak47"
              ? "ak"
              : e.gun === "awp" ||
                  e.gun === "hunting" ||
                  e.gun === "mp5" ||
                  e.gun === "deagle" ||
                  e.gun === "spas12"
                ? e.gun
                : e.gun === "he" ||
                    e.gun === "fire" ||
                    e.gun === "gas" ||
                    e.gun === "vehicle" ||
                    e.gun === "fall"
                  ? e.gun
                  : "knife";
        feed({
          kind: "kill",
          text: `${e.byName ?? "?"} [${weapon}] ${e.name ?? "?"}`,
          killer: e.gun === "gas" || e.gun === "fall" ? null : (e.byName ?? "?"),
          victim: e.name ?? "?",
          weapon,
          self: e.by === e.seat && e.gun !== "gas" && e.gun !== "fall",
          mine: e.by === mySeat || e.seat === mySeat,
          m: e.m ?? null,
        });
        if (e.by === mySeat) feed({ kind: "hit", head: false, kill: true });
        if (e.by === mySeat && e.seat !== mySeat)
          feed({ kind: "confirm", seat: e.seat, victim: e.name ?? "?", weapon, m: e.m ?? null });
        if (e.seat === mySeat)
          feed({ kind: "eliminated", by: e.gun === "fall" ? "a fall" : (e.byName ?? "?") });
        killedAt.set(e.seat, now);
      }
    }
  }

  function snapshot(view: BrView) {
    // A reconnect can replay the current tick with fresh one-time baselines. The
    // transport already rejects callbacks from the replaced socket; consume these
    // even if that tick was drawn before (otherwise kit/loot/door sync is lost).
    if (latest && view.phaseAt === latest.phaseAt && view.tick <= latest.tick && !view.route)
      return;
    const now = performance.now();
    // First view: face the plane's direction of travel, looking a little down at the island.
    if (!aimed) {
      aimed = true;
      const r = view.route ?? route;
      if (r) yaw = Math.atan2(-r.dir[0], -r.dir[1]);
      pitch = -0.3;
    }
    if (view.you.seat !== mySeat) damageFx.reset();
    mySeat = view.you.seat;
    const previousGun = kit?.guns[kit.active]?.item;
    latest = view;
    if (view.you.recoil) aimRecoil.sync(view.you.recoil);
    if (view.kit && (view.kit.dead || view.kit.guns[view.kit.active]?.item !== previousGun))
      aimRecoil.reset();
    zoneSnapAt = view.tick * TICK_MS;
    route = view.route ?? route;
    {
      const sent = view.tick * TICK_MS;
      // A new room (or a long stall): start the clock over rather than wait 5 s for it.
      if (Math.abs(sent - ownClock.now(now)) > 2000) {
        ownClock.clear();
        clockFloor = -Infinity;
      }
      ownClock.observe(sent, now);
    }
    if (view.kit) {
      const before = kit;
      kit = view.kit;
      predictedShots = 0;
      // Health lost with no hit or blast reported for it (the gas, drowning): the edge flash.
      // Back from the dead (a new match on this page): nothing of the last one stays.
      if (before && !before.dead && kit.hp < before.hp && now - damageEventAt > 300)
        damageFx.hit(null, before.hp - kit.hp, false, now);
      if (before?.dead && !kit.dead) damageFx.reset();
      // Reload sound when a reload starts; heal done chime.
      const g = activeGun();
      // Broken off before its end (a switch, a drop): the reload's sound stops too.
      if (before?.reloadUntil && !kit.reloadUntil && serverClock() < before.reloadUntil - 150)
        audio.stopReload();
      if (g && kit.reloadUntil && kit.reloadUntil !== before?.reloadUntil) {
        if (g.item === "spas12") {
          // Shell by shell: each stage is its own `reloadUntil`. The first one starts the
          // reload (whether the gun was empty then decides the clip to its end).
          if (!before?.shells) {
            shellReload.empty = g.mag <= 0;
            audio.shellReload("start");
          }
        } else audio.reload(g.item, g.mag <= 0);
        // The AWP as in 1v1/5v5 (and the Hunting Rifle, its bolt): a reload takes you out of
        // the scope; scope again afterwards. (The SPAS-12 has a recoil pattern.)
        if (!(ITEMS[g.item] as WeaponDef).recoil) aimHeld = false;
      }
      // A shell-by-shell reload cut short (a shot asked for with shells in the gun): the gun
      // comes back up over the server's break time instead of snapping to rest.
      const tube = g ? (ITEMS[g.item] as WeaponDef).shells : undefined;
      if (
        tube &&
        before?.shells &&
        before.shells.stage !== 2 &&
        !kit.reloadUntil &&
        g!.item === before.guns[before.active]?.item
      )
        shellReload.brokenAt = now;
      // (Not for Painkillers: only the owner's recording plays for them, owner 2026-11-30.)
      if (before?.heal && !kit.heal && kit.hp > before.hp && before.heal.item !== "painkillers")
        audio.healed();
      // A Painkillers tick landed (health up with a dose working): the health bar's pulse.
      if (kit.regen && before && kit.hp > before.hp && !kit.heal) regenPulseAt = now;
    }
    loot?.apply(view.loot);
    vehiclesFx?.apply(view.vehicles, view.tick * TICK_MS);
    if (view.vehicles) vehicleGen++;
    vehicleMarkers.receive(view.vm, view.tick * TICK_MS);
    {
      const was = flight.seat;
      flight.apply(view.aircraft, view.flying, view.tick * TICK_MS);
      if (was === null && flight.seat !== null) {
        // In: nothing held over from on foot; the pilot's engine starts on boarding (owner,
        // 2026-11-17: the start-up "when player have just entered the airplane"). F turns it
        // off and on again after.
        fireHeld = fireTapped = predictTap = aimHeld = false;
        putAwayNade();
        const a = flight.server;
        if (flight.seat === 0 && a && a.engine === "off" && a.fuel > 0 && !flight.autoStarted) {
          flight.autoStarted = true;
          sendAct({ act: "engine" });
        }
      }
    }
    doorsFx?.apply(view.doors, doorOpen);
    // Panes shot out (all broken ones on the first view; new breaks with shards and the sound).
    if (view.tracks) trackFx?.apply(view.tracks, now);
    if (view.panes) paneFx?.apply(view.panes.broken, !!view.panes.fresh, (at) => audio.glass(at));
    if (view.fences) {
      // (A whole line falling, fences.ts FENCE_HITS, is heard as its nearest three sections.)
      const cracks: Array<[number, number, number]> = [];
      fenceFx?.apply(view.fences.broken, !!view.fences.fresh, (at) => cracks.push(at));
      const ear = camera.position;
      for (const at of nearestBreaks(cracks, ear.x, ear.y, ear.z)) audio.fence(at);
    }
    // Each door that opens or closes (anyone's, the first view excepted) sounds at the door.
    if (island)
      for (const c of view.doors?.changes ?? []) {
        const d = island.island.doors.doors[c >> 1];
        if (d) audio.door([d.x, (d.y0 + d.y1) / 2, d.z]);
      }
    // The car as predicted until now (the server's state replaces it below).
    const carWas = car;
    if (view.driving === undefined) car = null;
    else {
      const was = car;
      const row = vehiclesFx?.row(view.driving);
      if (row) car = vehiclesFx!.vehicle(view.driving);
      // A trigger held while getting in must not fire on the way out.
      if (car) fireHeld = fireTapped = predictTap = aimHeld = false;
      // Just got in: look the way it points (the chase camera starts behind it).
      if (!was && car) {
        yaw = car.yaw;
        pitch = -0.15;
      }
    }
    // Authoritative entry starts the ignition; exit/death also stops it in hidden tabs.
    audio.engine(
      car && !car.destroyed && !kit?.dead ? car : null,
      Number(keys.has(binds.forward)) - Number(keys.has(binds.back)),
    );
    for (const a of view.areas ?? [])
      nadeFx.area(
        a[0]!,
        a[1] ? "fire" : "smoke",
        a[2]!,
        a[3]!,
        a[4]!,
        a[5]! - (a[1] ? 7000 : 18_000),
        a[5]!,
        serverClock(),
      );
    onCombat(view, now);
    const rows = new Map<number, number[]>();
    for (const r of view.players) {
      rows.set(r[0]!, r);
      heldRows.sent(r[0]!, r, now);
    }
    // Far players the room sends at half rate: carried forward in the views between.
    for (const seat of view.held ?? []) {
      const row = heldRows.held(seat, now);
      if (row) rows.set(seat, row);
    }
    heldRows.keep(rows);
    // On the server's clock: a late packet takes its own place in the motion.
    if (view.tick * TICK_MS < (buffer.at(-1)?.at ?? -Infinity) - 2000) buffer.length = 0;
    if (remoteTimeline.observe(view.tick * TICK_MS, now)) {
      buffer.push({
        at: view.tick * TICK_MS,
        rows,
        // (The watched player's view with their row: drawn at the same moment of theirs.)
        watchSeat: view.watch?.seat ?? -1,
        watchPitch: view.watch?.pitch ?? 0,
      });
      while (buffer.length > 30) buffer.shift();
    }
    // (A door request never answered within two seconds is forgotten: the server's doors rule.)
    while (doorGuesses.length && performance.now() - doorGuesses[0]!.at > 2000) doorGuesses.shift();
    // Reconcile: server state as of its last applied input, then replay the newer ones.
    const before = new THREE.Vector3(body.x, body.y, body.z);
    const wasRiding = body.phase === "lift";
    const y = view.you;
    Object.assign(body, {
      x: y.x,
      y: y.y,
      z: y.z,
      vx: y.vx,
      vz: y.vz,
      velocityY: y.vy,
      phase: y.phase,
      grounded: y.grounded,
      airCrouchOffset: y.airCrouchOffset ?? 0,
      crouched: y.crouched,
    });
    if (y.prone) body.prone = true;
    else delete body.prone;
    if (y.proneT) body.proneT = y.proneT;
    else delete body.proneT;
    if (!proneKey.known) {
      proneKey.known = true;
      // (A reconnect: as the room has the body, not standing up out of it.)
      stance.prone = !!y.prone;
      stance.crouch = !y.prone && !!y.crouched && y.phase === "ground";
    }
    if (y.zip !== undefined) body.zip = { ms: y.zip, ...(y.zipLine ? { id: y.zipLine } : {}) };
    else delete body.zip;
    if (y.ladder)
      body.ladder = {
        ...y.ladder,
        ...(y.ladder.from ? { from: [...y.ladder.from] as [number, number, number] } : {}),
      };
    else delete body.ladder;
    if (y.rappel)
      body.rappel = {
        ...y.rappel,
        ...(y.rappel.stood ? { stood: [...y.rappel.stood] as [number, number, number] } : {}),
      };
    else delete body.rappel;
    if (y.lift) body.lift = { ...y.lift };
    else delete body.lift;
    for (const p of pending) {
      if (p.seq > y.seq) break;
      if (p.seq !== y.seq) continue;
      // (This input was in by this snapshot: at most a snapshot's interval before it.)
      inputLag.samples.push(view.tick * TICK_MS - p.clock);
      if (inputLag.samples.length > 32) inputLag.samples.shift();
      inputLag.ms = Math.max(0, Math.min(400, Math.min(...inputLag.samples)));
    }
    while (pending.length && pending[0]!.seq <= y.seq) pending.shift();
    // The room bridged a late packet's gap with held movement: those steps stand in for the next
    // inputs (it skips them when they land, br-input.ts), so they are not replayed again. Until
    // 2026-12-04 they were: every late packet put you a step ahead, then pulled you back when it
    // was paid off (owner: "while running (sprint) its some laggy pull/push back").
    const replay = brReplayAfter(pending, y.lead);
    // (Out of the plane for the room too: nothing left to replay the jump for.)
    if (y.phase !== "plane") exitCarry.set = false;
    if (flight.seat !== null && island) {
      // Flying: the pilot replays the unacknowledged inputs on the server's aircraft.
      flight.reconcile(solid(), island.meta, replay as never);
    } else if (car && island) {
      // Driving: replay the unacknowledged inputs on the server's vehicle state.
      const others = vehiclesFx!.asVehicles();
      for (const p of replay) stepVehicle(solid(), island.meta, car, p.input, TICK_MS, others);
      // Where the prediction now stands against where it stood: the view glides over the
      // difference (frame-view.ts BrVehicleView) instead of jumping with it.
      if (carWas && carWas.id === car.id) vehicleView.reconciled(carWas, car);
      else vehicleView.reset();
    } else if (
      island &&
      ((view.phase !== "waiting" && view.phase !== "starting") ||
        y.phase === "ground" ||
        y.phase === "swim")
    )
      // (Before take-off only the warm-up's players are on the ground.)
      for (const p of replay) {
        // Inputs sent before a door request met that door as it was.
        for (const g of doorGuesses)
          if (g.id >= 0) doorOpen[g.id] = p.seq <= g.seq ? g.was : g.was ? 0 : 1;
        stepOwn(healingInput(p.input), p.clock - view.phaseAt);
      }
    for (const g of doorGuesses) if (g.id >= 0) doorOpen[g.id] = g.was ? 0 : 1;
    const jump = before.distanceTo(new THREE.Vector3(body.x, body.y, body.z));
    if (jump > 0.05 && !car && flight.seat === null && body.phase === "ground") {
      const at = performance.now();
      footCorrections.push({ at, m: jump });
      while (footCorrections.length && at - footCorrections[0]!.at > 10_000)
        footCorrections.shift();
    }
    // Snapshot delivery continues in hidden tabs where animation frames may be paused.
    // A server-confirmed landing/elimination must still stop airborne ambience immediately.
    if (body.phase !== "parachute" || kit?.dead) audio.setParachuteOpen(false);
    // Small differences are smoothed out; large ones (teleport, plane) snap. In a lift nothing
    // is: the ride is a function of its clock, so the view and the cab stay together (owner,
    // 2026-11-14: "when arriving at the top floor, the floor in the elevator shifts": the eased
    // offset moved the eye against the cab's floor, most of all as the ride ended).
    // In the air a larger one is eased too (parachute audit 2026-11-27). Out of the drop plane
    // the room lets you go a round trip and a tick later than you pressed, and the plane flies
    // 225 m/s: the first snapshot after the jump put you, your canopy and the camera 20 to
    // 45 m further along its track in one frame. Eased, it is the plane's speed carrying you
    // on for a moment as the canopy opens.
    const flying = body.phase === "parachute" || body.phase === "freefall";
    if (wasRiding || body.phase === "lift") correction.set(0, 0, 0);
    else if (jump < 3 || (flying && jump < AIR_EASED_M))
      correction.add(before.sub(new THREE.Vector3(body.x, body.y, body.z)));
    else correction.set(0, 0, 0);
  }
  /** Items within pickup reach of the eye and in sight: a crate's contents first, then the nearest. */
  function nearbyLoot(): BrNearby[] {
    if (!loot) return [];
    const ex = body.x,
      ey = body.y + eyeOver(body),
      ez = body.z;
    const out: BrNearby[] = [];
    for (const i of loot.items.values()) {
      const d = Math.hypot(i.x - ex, i.y + LOOT_GRAB_HEIGHT - ey, i.z - ez);
      if (d > INVENTORY.reachM) continue;
      if (!lootInSight(solid(), ex, ey, ez, i, d)) continue;
      const def = ITEMS[i.item];
      out.push({
        id: i.id,
        item: i.item,
        name: def.name,
        detail: detailOf(i),
        // Name only: no rarity word or colour (owner, 2026-11-29).
        color: "",
        rarity: "",
        category: def.category,
        qty: i.qty,
        dist: d,
        ...(crateLoot.has(i.id) ? { crate: true } : {}),
      });
    }
    // A crate's whole contents (up to ten) come first, then the nearest ground loot.
    return out
      .sort((a, b) => Number(!!b.crate) - Number(!!a.crate) || a.dist - b.dist)
      .slice(0, 24);
  }
  /** While healing the server walks the player (match.ts); predict the same. */
  // (And the carried tablet's movement perks, as the server applies them: match.ts perkInput.)
  const healingInput = (input: DropInput): DropInput =>
    perkInput(kit?.heal ? { ...input, sprint: false, walk: true } : input, kit?.tablet);

  // ------------------------------------------------------------------ loop
  let last = performance.now(),
    accumulator = 0,
    lastHud = 0;
  const m4 = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    one = new THREE.Vector3(1, 1, 1),
    eye = new THREE.Vector3(),
    forward = new THREE.Vector3();
  type OtherPose = {
    seat: number;
    pos: THREE.Vector3;
    phase: DropPhase | "dead";
    yaw: number;
    gun: number;
    crouched: boolean;
    occluded: boolean;
    /** Silent Steps: their run carries less far. */
    soft?: boolean;
    stance: number;
    /** Lying prone: how far down they are drawn (0 on the feet … 1 flat; prone.ts). */
    prone: number;
    optic: number;
    muzzle: number;
    gear: number;
    /** The character skin (match.ts brSkinOf: the gear field's bits 15–17 and 25). */
    skin: CharacterSkinId;
    /** The gun in hand's weapon skin code (match.ts brWeaponSkinOf: bits 20–22; 0 none). */
    wskin: number;
    /** The parachute skin (match.ts brChuteOf: bits 18–19). */
    chute: ParachuteSkinId;
    /** Their Karambit's skin (match.ts brKnifeSkinOf: bits 23–24). */
    kskin: WeaponSkinId | null;
    /** The Laser Sight on the gun in hand (match.ts laserRow): 0 none, 1 off, 2+ on. */
    laser: number;
    /** Taking Painkillers (1). */
    pills: number;
    /** The main guns worn on the back (match.ts carriedRow). */
    carried: number;
    /** The vehicle they drive, or −1. */
    vehicle: number;
    /** On a rope down a wall (phase "rappel"): the wall and the stage, from their row. */
    rappel: RappelSeen | null;
    rappelSeen: RappelSeen;
    d: number;
    priority: number;
  };
  const posePool: OtherPose[] = [];
  const others: OtherPose[] = [];
  /**
   * Aboard the plane, the character skins the players have on are loaded and readied (the
   * commonest first, as many as the match keeps): an outfit met after landing then goes on
   * without its download and upload on the spot. Every 2 s while aboard.
   */
  let skinPrefetchAt = 0;
  function prefetchFlightSkins(now: number) {
    if (now < skinPrefetchAt) return;
    skinPrefetchAt = now + 2000;
    const counts = new Map<string, number>();
    for (const o of others) {
      const asset = CHARACTER_SKINS[o.skin]?.asset;
      if (asset) counts.set(asset, (counts.get(asset) ?? 0) + 1);
    }
    if (counts.size)
      prefetchSkinAssets([...counts].sort((x, y) => y[1] - x[1]).map(([url]) => url));
  }
  const near = new Set<number>();
  const presentedRows = new Map<number, number[]>();
  const actorForward = new THREE.Vector3();
  const horizontalAxis = new THREE.Vector3(1, 0, 0);
  const standEuler = new THREE.Euler(),
    standAt = new THREE.Vector3();
  /**
   * The chase camera above and behind a vehicle as it is drawn this frame (owner, 2026-11-08:
   * "not FPS while driving", "camera angle above the car and bike"): `viewYaw` swings it round
   * the vehicle and `viewPitch` tilts it, within limits; it pulls back a little with the speed.
   * Yours when you drive, and a spectator's view of a driver (their view's heading and pitch).
   */
  function vehicleChase(
    rig: ChaseRig,
    v: { x: number; y: number; z: number; kind: VehicleKind; speed: number },
    viewYaw: number,
    viewPitch: number,
    dtMs: number,
  ) {
    const s = spec(v.kind);
    const fast = Math.min(1, Math.abs(v.speed) / s.maxSpeed);
    const dist = (s.bike ? 4.3 : 5.4 + 0.2 * (s.length - 4.5)) + (s.bike ? 1 : 1.4) * fast;
    // Pitch below the horizon: 0.36 rad looks down on the roof; the mouse adds or takes some.
    const tilt = Math.max(0.14, Math.min(0.8, 0.36 - viewPitch * 0.5));
    const ox = Math.sin(viewYaw) * Math.cos(tilt) * dist,
      oz = Math.cos(viewYaw) * Math.cos(tilt) * dist,
      oy = Math.sin(tilt) * dist;
    if (!rig.set) {
      rig.cam.set(ox, oy, oz);
      rig.height.reset();
      rig.lift.reset();
      rig.boom = 1;
    }
    rig.set = true;
    rig.cam.lerp(forward.set(ox, oy, oz), 1 - Math.exp(-dtMs / 70));
    // The height the view turns about follows the vehicle's smoothly: the vehicle rides every
    // change of the ground's slope, the view does not (frame-view.ts BrFollowHeight).
    const pivotY = rig.height.sample(v.y + (s.bike ? 1.1 : s.height * 0.75), dtMs);
    const cx = v.x + rig.cam.x,
      cz = v.z + rig.cam.z;
    // Kept above the ground behind the vehicle (a bank, a hillside): lifted smoothly too.
    const ground = solid().hf.heightAt(cx, cz);
    const lift = rig.lift.sample(Math.max(0, ground + 1 - (pivotY + rig.cam.y)), dtMs);
    const cy = Math.max(pivotY + rig.cam.y + lift, ground + 0.4);
    // In a tight space (a car park's decks, the fortress's tunnels, a garage) the boom from the
    // vehicle to the camera stops short of the ceiling or wall it would pass through: the
    // camera sat inside the ramp or the deck above and looked through it (owner, 2026-11-29:
    // "in tight spaces eg garage, the fortress underground, driving there makes the camera
    // angel incorrect"). In at once, out again eased, so it does not pump at every pillar.
    const bx = cx - v.x,
      by = cy - pivotY,
      bz = cz - v.z;
    const len = Math.hypot(bx, by, bz);
    let reach = 1;
    if (len > 0.5) {
      const hit = solid().raycast(v.x, pivotY, v.z, bx / len, by / len, bz / len, len + 0.3, true);
      if (hit) reach = Math.max(CHASE_MIN_BOOM, hit.distance - CHASE_WALL_GAP) / len;
    }
    rig.boom =
      reach < rig.boom ? reach : rig.boom + (reach - rig.boom) * (1 - Math.exp(-dtMs / 260));
    camera.position.set(v.x + bx * rig.boom, pivotY + by * rig.boom, v.z + bz * rig.boom);
    // Aim just ahead of the vehicle so the road in front is in view.
    camera.lookAt(v.x - Math.sin(viewYaw) * 2.5, pivotY, v.z - Math.cos(viewYaw) * 2.5);
  }
  /**
   * Behind and above someone in the air (owner's parachute spec §4): the view orbits the pilot
   * (it never steers), the whole canopy and the ground below in view; pulled back while the
   * canopy opens (`opening` 1 → 0), damped, never into the ground. The view's pitch is held
   * between looking well down and a little up, so the camera never sits inside the canopy.
   * Yours in the air, and a spectator's view of a flier.
   *
   * Under a canopy (`canopy` 0 → 1 as it fills) the view rises over it and looks down on its
   * top, where a canopy skin is seen (owner, 2026-12-01: "more from above … i will build skins
   * to the parachute and needs to be displayed"), with the pilot below its back edge.
   */
  function airChase(
    rig: ChaseRig,
    px: number,
    py: number,
    pz: number,
    viewYaw: number,
    viewPitch: number,
    heading: number,
    opening: number,
    canopy: number,
    diving: number,
    roll: number,
    dtMs: number,
  ) {
    // Free fall: 8.4 m back, a little above, looking a little down. Under the canopy: as far
    // back, 31° above the canopy's middle (4.5 m over the feet), so the camera is about 8.9 m
    // up, over the canopy's top (7.3 m), and looks down on it: the wing fills the middle of
    // the view, the pilot below its back edge.
    const dist = 8.4 + 3.5 * opening + 0.9 * diving;
    const tilt = 0.14 + 0.41 * canopy;
    const camPitch = Math.max(-0.75, Math.min(0.3, viewPitch)) - tilt - 0.22 * diving;
    const lead = 2.2 * diving;
    const rise = 3 + 1.5 * canopy;
    const pivotY = py + rise - 1.2 * diving;
    // The offset from the pilot is what is damped (no snapping), not the camera's place in
    // the world: the camera moves with them at any speed, only its orbit eases.
    const ox = Math.sin(viewYaw) * Math.cos(camPitch) * dist,
      oz = Math.cos(viewYaw) * Math.cos(camPitch) * dist,
      oy = rise - Math.sin(camPitch) * dist;
    if (!rig.set) rig.cam.set(ox, oy, oz);
    rig.set = true;
    rig.cam.lerp(forward.set(ox, oy, oz), 1 - Math.exp(-dtMs / 90));
    const cx = px + rig.cam.x,
      cz = pz + rig.cam.z;
    camera.position.set(cx, Math.max(py + rig.cam.y, solid().hf.heightAt(cx, cz) + 1.2), cz);
    camera.lookAt(px - Math.sin(heading) * lead, pivotY, pz - Math.cos(heading) * lead);
    // A little roll with the canopy's bank.
    camera.rotateZ(roll * 0.5);
  }
  /** The F3 window's corrections line: the last 10 s on foot (footCorrections). */
  function correctionsRow(now: number) {
    while (footCorrections.length && now - footCorrections[0]!.at > 10_000) footCorrections.shift();
    if (!footCorrections.length) return "none in the last 10 s (on foot)";
    const largest = Math.max(...footCorrections.map((c) => c.m));
    return `${footCorrections.length} in the last 10 s, largest ${Math.round(largest * 100)} cm`;
  }
  function frame(now: number) {
    if (disposed) return;
    requestAnimationFrame(frame);
    // Not every refresh where the machine cannot keep that up: every `n`th, evenly
    // (frame-pacer.ts). The beat is learnt only in play, as the adaptive resolution is.
    if (!pacer.due(now, playingSince !== null && now - playingSince > 2500)) return;
    const frameBegan = performance.now();
    const dtMs = Math.min(100, now - last);
    // The fixed steps catch up on a long frame as far as the room bridges a gap in your inputs
    // (workers/fps/br-input.ts HOLD_MS): a frame of 100 ms or more used to send fewer inputs
    // than the time it took, the room stood in for the rest with held movement that no input
    // ever paid back, and you were put forward, then the snapshot's lead fell out of step with
    // what you had sent (owner, 2026-12-12: running "randomly stops … unsynced").
    const stepMs = Math.min(INPUT_CATCH_UP_MS, now - last);
    last = now;
    drawOrder.frame();
    applyLook(now);
    if (!island || !latest || !route) {
      if (island && !context.lost) {
        renderer.getDrawingBufferSize(drawSize);
        setGroundFootprint(camera, drawSize.x, drawSize.y);
        island.update(camera);
        paneFx?.follow();
        doorsFx?.follow();
        applyMineView();
        updateSceneRoots(scene, island.root);
        skins.step();
        renderer.render(scene, camera);
        sharpenScene();
        sceneTarget?.present(sharpenPresent());
      }
      return;
    }
    // Like the 1v1 and Bomb renderers: adapt only once the match is in play and warmed up. The
    // lobby is when the island streams in; its loading hitches are not the GPU's speed.
    if (latest.phase !== "waiting" && latest.phase !== "starting") playingSince ??= now;
    else playingSince = null;
    if (playingSince !== null && now - playingSince > 2500) {
      playedMs += dtMs;
      if (budget.scale <= 0.6001) floorMs += dtMs;
      else if (
        budget.scale >= 1 &&
        gpu.supported &&
        gpu.last !== null &&
        gpu.last <= ROOMY_GPU_MS &&
        dtMs <= 1000 / 55
      )
        roomyMs += dtMs;
    }
    // Lower resolution only buys time when the GPU is what is slow (owner, 2026-11-09: no
    // frame-rate problem, but a soft, low-resolution island). The budget weighs each frame
    // against the GPU's own time where the browser measures it (render-budget.ts).
    if (
      playingSince !== null &&
      now - playingSince > 2500 &&
      budget.update(dtMs, gpu.supported ? gpu.last : null)
    ) {
      resize();
      applyGroundRange();
    }
    const server = serverClock();
    // Fixed 30 Hz: one input per step, sent and predicted (as the server will apply it).
    accumulator += stepMs;
    while (accumulator >= TICK_MS) {
      accumulator -= TICK_MS;
      const input = sample();
      const clock = serverClock();
      seq++;
      send?.(
        JSON.stringify({
          v: 1,
          type: "br-input",
          seq,
          ...input,
          // The delay the others are drawn with now: the room rewinds a shot by it.
          playbackMs: remoteTimeline.playbackMs,
        }),
      );
      pending.push({ seq, input, clock });
      while (pending.length > 90) pending.shift();
      if (flight.seat !== null) flight.predict(solid(), island.meta, input as never, clock);
      else if (car)
        stepVehicle(solid(), island.meta, car, input, TICK_MS, vehiclesFx?.asVehicles() ?? []);
      else if (
        (latest.phase !== "waiting" && latest.phase !== "starting") ||
        body.phase === "ground" ||
        body.phase === "swim"
      ) {
        const planeMs = clock - latest.phaseAt;
        if (body.phase === "plane" && Number.isFinite(inputLag.ms)) {
          // (Not at the route's end: everyone left aboard is let go at that one place.)
          const lagMs = Math.min(inputLag.ms, Math.max(0, routeMs(route) - planeMs));
          const [ax, , az] = planeAt(route, planeMs),
            [bx, , bz] = planeAt(route, planeMs + lagMs);
          exitCarry.x = bx - ax;
          exitCarry.z = bz - az;
          exitCarry.set = true;
          if (stepOwn(healingInput(input), planeMs)) {
            // Drawn from the door: the view glides the carry (reconcile's eased correction).
            correction.x -= exitCarry.x;
            correction.z -= exitCarry.z;
          } else exitCarry.set = false;
        } else stepOwn(healingInput(input), planeMs);
      }
    }
    // A wish to lie down that the room's rules do not grant (a steep bank, deep water, the
    // air) is dropped after a moment; off the ground it ends with the prone itself.
    if (body.phase !== "ground" || seatedMe() || kit?.dead) stanceCleared(stance);
    else if (stance.prone && !body.prone) {
      if (++proneKey.denied > 20) stance.prone = false;
    } else proneKey.denied = 0;
    // Observe the final predicted body once per frame. Reconciliation replays never emit audio.
    if (body.phase === "parachute" && !kit?.dead) parachuteLandingArmed = true;
    else if (body.phase === "ground" && body.grounded && parachuteLandingArmed) {
      if (!kit?.dead && now - parachuteLandedAt > 2000) {
        audio.parachuteLand();
        parachuteLandedAt = now;
      }
      parachuteLandingArmed = false;
    } else if (body.phase === "swim" || body.phase === "plane" || kit?.dead) {
      parachuteLandingArmed = false;
    }
    audio.setParachuteOpen(body.phase === "parachute" && !kit?.dead);
    // In the air, the pictures of the hands and of the guns carried go up to the GPU one a
    // frame, so the frame you land in has none left to send (viewmodel.warmTextures). On foot,
    // those of the guns lying nearest you too, and their weapon skins (the one they wear, or
    // yours for their kind, which they take when picked up): the frame a gun first came into
    // the hand sent all of its pictures, about 20 megapixels for the AK-47, and its skin's, at
    // once (owner, 2026-12-14: "when picking up first weapon with skin the game freezes").
    if (viewmodel && !kit?.dead) {
      const air = body.phase === "plane" || body.phase === "freefall" || body.phase === "parachute";
      if ((air || body.phase === "ground") && now - gunsReadiedAt > GUNS_READIED_EVERY_MS) {
        gunsReadiedAt = now;
        const guns = gunsToReady(air);
        // The guns and the attachments fitted to them (their parts' pictures).
        warmItems.length = 0;
        for (const g of guns)
          for (const x of [g.item, g.optic, g.muzzle, g.laser])
            if (x && !warmItems.includes(x)) warmItems.push(x);
        const key = warmItems.join();
        if (key !== warmGunsKey) {
          warmGunsKey = key;
          footPicturesSent = false;
        }
        for (const g of guns)
          void viewmodel
            .prepareSkin(g, ownWeaponSkins[g.item as SkinnableGun] ?? null)
            .catch(() => {});
      }
      if (!footPicturesSent && (air || body.phase === "ground"))
        footPicturesSent = viewmodel.warmTextures(warmItems, 1);
    }
    // Swimming: the water loop, louder with the stroke (horizontal speed this frame).
    {
      const swimming = body.phase === "swim" && !kit?.dead;
      const moved = (Math.hypot(body.x - swimFromX, body.z - swimFromZ) / Math.max(1, dtMs)) * 1000;
      swimFromX = body.x;
      swimFromZ = body.z;
      // Wading counts too (owner, 2026-11-10: "the water sound is a bit late"): it used to
      // start only once the water was deep enough to swim (1.4 m), a few steps in. Now from
      // the ankles, louder with the depth and with how fast the legs push through it.
      let wade = 0;
      if (!swimming && island && body.phase === "ground" && body.grounded && !kit?.dead) {
        // (Or the flooded cave's, in Iron Peak Mines: wading through it is heard the same.)
        const surface =
          mineWaterAt(body.x, body.y, body.z) ??
          waterSurface(island.meta, solid().hf.heightAt(body.x, body.z), body.x, body.z);
        if (surface !== null) wade = Math.min(1, Math.max(0, (surface - body.y - 0.1) / 0.8));
      }
      audio.setSwimming(
        swimming || wade > 0,
        swimming ? Math.min(1, moved / DROP.swimSpeed) : wade * Math.min(1, moved / 4),
        swimming ? 0.12 : 0,
      );
    }
    audio.setPlaneAboard(latest.phase === "plane" && body.phase === "plane" && !kit?.dead);
    // Ambience (owner, 2026-11-10: forest sounds in the forests across the map, snowfall on the
    // big snow mountain): a few times a second, how much forest is round you and how high the
    // ground under you climbs towards the snow, both only near the ground (not from the plane
    // or high under the canopy).
    if (now - ambienceAt > AMBIENCE_MS) {
      ambienceAt = now;
      const cover = island.island.vegetation.cover,
        hf = solid().hf;
      seagulls ??= seagullAreas(island.island.layout);
      let trees = 0;
      for (let i = -2; i <= 2; i++)
        for (let j = -2; j <= 2; j++)
          if (cover.classAt(body.x + i * AMBIENCE_STEP, body.z + j * AMBIENCE_STEP) === "forest")
            trees++;
      const ground = hf.heightAt(body.x, body.z);
      const near = 1 - smooth(25, 90, body.y - ground);
      const plane = body.phase === "plane";
      // Forgotten Ruins' jungle (owner, 2026-11-17: "use this audio to be played while
      // enter/close to the location"): full inside the ruins' jungle, fading out over the
      // JUNGLE_FADE_M beyond it; it takes the forest loop's place there.
      const ruins = island.meta.pois.find((p) => p.id === "forgotten-ruins");
      const jungle = ruins
        ? 1 -
          smooth(
            ruins.radius,
            ruins.radius + JUNGLE_FADE_M,
            Math.hypot(body.x - ruins.x, body.z - ruins.z),
          )
        : 0;
      // Iron Peak Mines (the camera's place, as the picture's): the island's ambience fades out
      // from a portal's mouth inward, the mine's sound in (br-audio.ts setUnderground).
      const mv = island.mineView();
      const underground = mv.inside ? 1 - mv.daylight : 0;
      audio.setUnderground(underground, mv.inside);
      const above = 1 - underground;
      audio.setAmbience(
        plane ? 0 : above * near * smooth(0.12, 0.6, trees / 25),
        plane ? 0 : above * near * smooth(SNOW_AMBIENCE[0], SNOW_AMBIENCE[1], ground),
        plane ? 0 : above * (1 - smooth(40, 120, body.y - ground)) * jungle,
        // (Over the rooftops too: gulls are heard from higher up than the forest.)
        plane
          ? 0
          : above *
              (1 - smooth(40, 120, body.y - ground)) *
              seagullPresence(seagulls, body.x, body.z),
      );
      // Waves on the shore (owner, 2026-11-12: "should hear it when getting 10-15 yards away
      // from any water with waves, light sound"): the nearest water, looked for along eight
      // bearings out to fifteen yards; full at the water's edge and in it, nothing from
      // SHORE_FAR_M. Inland water is calmer, so a little quieter. On the ground only.
      let shoreAt = Infinity,
        inland = false;
      if (!plane && body.y - ground < 8)
        search: for (let d = 0; d <= SHORE_FAR_M; d += 1.5)
          for (let k = 0; k < (d === 0 ? 1 : 8); k++) {
            const x = body.x + Math.sin((k * Math.PI) / 4) * d,
              z = body.z + Math.cos((k * Math.PI) / 4) * d;
            const level = waterSurface(island.meta, hf.heightAt(x, z), x, z);
            // (Water you are well above, a lake under a cliff, is not at your feet; still water,
            // the prison's moat, has no waves.)
            if (level === null || body.y - level > 6) continue;
            const id = waterBodyAt(island.meta, hf.heightAt(x, z), x, z);
            if (id && STILL_WATER.has(id)) continue;
            shoreAt = d;
            inland = level !== 0;
            break search;
          }
      audio.setShore(above * (1 - smooth(SHORE_NEAR_M, SHORE_FAR_M, shoreAt)) * (inland ? 0.7 : 1));
    }
    // (Out of a sprint, nothing fires until the gun is up: a click meanwhile waits.)
    const gunReady = gunUp(performance.now());
    if (
      (fireHeld || predictTap) &&
      gunReady &&
      !inventoryOpen &&
      locked() &&
      body.phase === "ground" &&
      !seatedMe()
    )
      predictShot(now, server, predictTap);
    // Karambit: left slashes, right stabs; held buttons repeat at the cooldown, as on the server.
    if (
      (((fireHeld || predictTap) && gunReady) || aimHeld || predictStab) &&
      !inventoryOpen &&
      locked()
    )
      predictKnife(server, fireHeld || predictTap ? "slash" : "stab");
    if (gunReady) predictTap = false;
    predictStab = false;
    // (A large one, only ever kept in the air, over a quarter of a second, not a tenth.)
    correction.multiplyScalar(Math.exp(-dtMs / (correction.lengthSq() > 9 ? 240 : 90)));
    if (context.lost) return;

    // The plane, from the shared route and the server clock.
    const planeMs = server - latest.phaseAt;
    plane.visible = latest.phase === "plane" && planeMs <= routeMs(route) + 5000;
    if (plane.visible) {
      const [px, py, pz] = planeAt(route, planeMs);
      plane.position.set(px, py + 6, pz);
      // The YC-130's nose points along −z (its tail fin is at +z): turn it to face the route.
      plane.rotation.set(0, Math.atan2(route.dir[0], route.dir[1]) + Math.PI, 0);
    }

    // The keys held now drive this frame's view of you (or your vehicle) between fixed steps.
    heldInput.forward = Number(keys.has(binds.forward)) - Number(keys.has(binds.back));
    heldInput.strafe = Number(keys.has(binds.right)) - Number(keys.has(binds.left));
    heldInput.yaw = yaw;
    heldInput.jump = body.phase === "ground" && keys.has(binds.jump) && !lying(body);
    heldInput.crouch = crouchAsked();
    heldInput.prone = stance.prone && body.phase === "ground";
    heldInput.sprint = sprintHeld();
    heldInput.walk = keys.has(binds.walk) || !!kit?.heal; // healing walks you (healingInput)
    heldInput.dive = body.phase === "parachute" && keys.has(binds.dive);
    if (canopyLook.active) heldInput.canopyYaw = canopyLook.course;
    else delete heldInput.canopyYaw;
    const carPose = car
      ? vehicleView.sample(
          solid(),
          island.meta,
          car,
          heldInput,
          accumulator,
          vehiclesFx?.asVehicles() ?? [],
          dtMs,
        )
      : null;
    // Others, interpolated on the server's clock, behind it by this connection's delay (a
    // spectator's covers every recent gap: nothing is aimed by that picture).
    const t = remoteTimeline.sample(now, dtMs, !!kit?.dead);
    // Vehicles first, on that clock too: drivers are sat in them as they are drawn this frame.
    vehiclesFx?.update(now, carPose, dtMs, camera.position, t);
    vehicleMarkers.sample(t);
    vehicleMarkers.draw();
    paneFx?.update(dtMs);
    fenceFx?.update(dtMs);
    trackFx?.update(now);
    // The aircraft: the pilot's prediction, or everyone else's interpolation on the same clock.
    // Your aircraft's next tick with the keys held now: the view is drawn up to it (aircraft-
    // client.ts preview), so it moves on every frame and a key shows at once.
    if (flight.seat === 0 && flight.predicted) {
      Object.assign(aheadWire, flight.steerAhead(flightKeys(), TICK_MS / 1000));
      aheadWire.jump = keys.has(binds.jump) && !inventoryOpen;
      flight.preview(solid(), island.meta, aheadWire, serverClock());
    }
    const plane3d = flight.sample(t, accumulator, dtMs);
    aircraftFx?.update(plane3d, dtMs, camera.position, now);
    debugPlane = plane3d;
    if (plane3d)
      // (The stall horn sounds only inside; one shared object, no garbage each frame.)
      planeSound.stallWarn = flight.seat !== null && !plane3d.grounded && aero(plane3d).warn;
    audio.aircraft(
      plane3d ? Object.assign(planeSound, plane3d) : null,
      flight.seat !== null && !kit?.dead,
      serverClock(),
    );
    let a = buffer[0],
      b = buffer[buffer.length - 1];
    for (let i = 0; i + 1 < buffer.length; i++)
      if (buffer[i]!.at <= t && buffer[i + 1]!.at >= t) {
        a = buffer[i];
        b = buffer[i + 1];
        break;
      }
    let ground = 0,
      visible = 0;
    others.length = 0;
    camera.getWorldDirection(actorForward);
    if (a && b) {
      const k = b.at > a.at ? Math.min(1, Math.max(0, (t - a.at) / (b.at - a.at))) : 1;
      // The watched player's pitch at that moment (it used to be the newest snapshot's, a
      // playback delay ahead of their heading and their place).
      watchPitchAt =
        a.watchSeat === b.watchSeat
          ? a.watchPitch + (b.watchPitch - a.watchPitch) * k
          : b.watchPitch;
      brVisibleRows(a, b, t, presentedRows);
      if (proneShown.size)
        for (const seat of proneShown.keys()) if (!presentedRows.has(seat)) proneShown.delete(seat);
      for (const [seat, rb] of presentedRows) {
        const ra = a.rows.get(seat) ?? rb;
        const index = others.length;
        let pose = posePool[index];
        if (!pose) {
          pose = {
            seat,
            pos: new THREE.Vector3(),
            phase: "ground",
            yaw: 0,
            gun: -1,
            crouched: false,
            occluded: false,
            stance: 0,
            prone: 0,
            optic: -1,
            muzzle: -1,
            gear: 0,
            skin: "default",
            wskin: 0,
            chute: "default",
            kskin: null,
            laser: 0,
            pills: 0,
            carried: 0,
            vehicle: -1,
            rappel: null,
            rappelSeen: {} as RappelSeen,
            d: 0,
            priority: 0,
          };
          posePool.push(pose);
        }
        const pos = pose.pos.set(
          ra[1]! + (rb[1]! - ra[1]!) * k,
          ra[2]! + (rb[2]! - ra[2]!) * k,
          ra[3]! + (rb[3]! - ra[3]!) * k,
        );
        // Past the newest snapshot (a late packet, a held tick) a flier carries on along its
        // glide instead of standing still and leaping on (flier-playback.ts; owner, 2026-11-29:
        // "the entire parachute is lagging out").
        if (t > b.at) {
          const lead = brFlierLead(buffer, seat, t, flierVelocity);
          if (lead > 0)
            pos.set(
              pos.x + flierVelocity[0] * lead,
              pos.y + flierVelocity[1] * lead,
              pos.z + flierVelocity[2] * lead,
            );
        }
        // Shortest-way yaw interpolation.
        const ya = ra[5] ?? 0,
          yb = rb[5] ?? 0;
        const dy = Math.atan2(Math.sin(yb - ya), Math.cos(yb - ya));
        pose.seat = seat;
        const state = t < b.at ? ra : rb;
        // Conservative across the interpolation boundary: never draw a hidden endpoint.
        // Rows remain available below for real positional footsteps; crouched canaries are silent.
        pose.occluded = !brRowRenderable(rb) || (t < b.at && !brRowRenderable(ra));
        pose.phase = state[4] === 5 ? "dead" : PHASE_CODES[state[4]!]!;
        pose.yaw = ya + dy * k;
        pose.gun = state[6] ?? -1;
        // Bit 1: crouched. Bit 2: Silent Steps on a run (heard less far).
        pose.crouched = ((state[7] ?? 0) & 1) === 1;
        pose.soft = ((state[7] ?? 0) & 2) !== 0;
        pose.stance = ((ra[7] ?? 0) & 1) + (((rb[7] ?? 0) & 1) - ((ra[7] ?? 0) & 1)) * k;
        {
          // Prone (prone.ts): the row says down or up; the way there is drawn at the room's own
          // pace from when the bit changes (a body first seen is as its row says).
          const down = ((state[7] ?? 0) & BR_PRONE) !== 0;
          const was = proneShown.get(seat);
          const ms = down
            ? pose.crouched
              ? PRONE.crouchDownMs
              : PRONE.downMs
            : pose.crouched
              ? PRONE.crouchUpMs
              : PRONE.upMs;
          let shown = was ?? (down ? 1 : 0);
          // (Dead where they lay: left as they were.)
          if (pose.phase !== "dead")
            shown = Math.max(0, Math.min(1, shown + ((down ? 1 : -1) * dtMs) / ms));
          // (Kept while it is shown, on its feet too: only a body first seen starts as its row.)
          if (shown !== was) proneShown.set(seat, shown);
          pose.prone = shown;
        }
        pose.optic = state[9] ?? -1;
        pose.muzzle = state[10] ?? -1;
        // Worn gear in the low six bits; the laser above them (match.ts laserRow), and the
        // Painkillers being taken (bit 14).
        // (and the backpack's skin, bits 26–27, drawn on the worn pack: character-gear.ts).
        pose.gear = withPackSkin((state[11] ?? 0) & 63, brPackOf(state[11]));
        pose.laser = ((state[11] ?? 0) >> 6) & 255;
        pose.pills = ((state[11] ?? 0) >> 14) & 1;
        pose.skin = brSkinOf(state[11]);
        pose.wskin = brWeaponSkinOf(state[11]);
        pose.chute = brChuteOf(state[11]);
        pose.kskin = brKnifeSkinOf(state[11]);
        pose.carried = state[12] ?? 0;
        pose.vehicle = state[8] ?? -1;
        pose.rappel = pose.phase === "rappel" ? readRappelRow(state, 13, pose.rappelSeen) : null;
        if (pose.rappel && t < b.at) {
          // Between two rows of the same stage the hop (or the stage) runs on smoothly.
          const cb = rb[18],
            ca = ra[18];
          if (
            cb !== undefined &&
            ca !== undefined &&
            Math.floor(cb / 1000) === Math.floor(ca / 1000)
          ) {
            const fa = (ca % 1000) / 999,
              fb = (cb % 1000) / 999;
            if (fb >= fa && (fa > 0 || pose.rappel.stage !== "hang"))
              pose.rappel.of = fa + (fb - fa) * k;
          }
        }
        pose.d = pos.distanceToSquared(camera.position);
        const facing =
          pose.d > 0
            ? ((pos.x - camera.position.x) * actorForward.x +
                (pos.y - camera.position.y) * actorForward.y +
                (pos.z - camera.position.z) * actorForward.z) /
              Math.sqrt(pose.d)
            : 1;
        pose.priority = brActorPriority(pose.d, facing, near.has(seat), pose.phase !== "dead");
        others.push(pose);
      }
    }
    // First-person spectating, as in 5v5 (owner, 2026-11-17): the watched player is the camera,
    // not a body in front of it. (In a vehicle, the plane or the air, the chase view stays.)
    povSeat = -1;
    // A cut to another player ahead: the grass round them first (WATCH_PREPARE_MS), where
    // they are drawn or, before their rows reach the moment drawn, where they were last sent.
    let watchHeld = false;
    {
      const seat = kit?.dead ? latest?.watch?.seat : undefined;
      const w = seat !== undefined ? others.find((o) => o.seat === seat) : undefined;
      if (seat === undefined || (watchCam.set && watchCam.seat === seat)) watchHold.seat = -1;
      else {
        if (watchHold.seat !== seat) {
          watchHold.seat = seat;
          watchHold.since = now;
        }
        const row = w ? undefined : buffer[buffer.length - 1]?.rows.get(seat);
        const ready = w
          ? island?.prepareView(w.pos.x, w.pos.y, w.pos.z, WATCH_PREPARE_MS)
          : row && island?.prepareView(row[1]!, row[2]!, row[3]!, WATCH_PREPARE_MS);
        watchHeld = ready === false && now - watchHold.since < WATCH_HOLD_MS;
      }
      if (
        // (Until the cut the view is the last one: nobody's eyes yet.)
        !watchHeld &&
        w &&
        w.vehicle === -1 &&
        POV_PHASES.has(w.phase) &&
        // (A ladder's rungs are climbed in first person, a rope from behind.)
        !(
          w.phase === "ladder" &&
          island &&
          climbAt(island.hf, w.pos.x, w.pos.y, w.pos.z)?.ladder.rope
        )
      ) {
        povSeat = w.seat;
        // Swimming: their arms stay drawn, stroking in front of the camera.
        w.occluded = w.phase !== "swim";
      } else if (
        w &&
        w.phase === "dead" &&
        watchCam.set &&
        watchCam.seat === w.seat &&
        watchCam.mode === "pov"
      )
        // Watched through their eyes as they die: the view stays where their eyes were until the
        // next player is named, and their body stays undrawn, or the camera sat inside their head
        // looking out through the eyes (owner, 2026-11-30: his friend, spectating him, "saw the
        // eye balls like a weird render" when he died).
        w.occluded = true;
    }
    // (−1, 0 or 1, not the difference: a comparator's fractional result goes onto the heap for
    // every comparison, every frame.)
    others.sort((x, y) => (x.priority < y.priority ? -1 : x.priority > y.priority ? 1 : 0));
    visible = 0;
    // Characters for the nearest; a seat keeps its actor while it stays near (no flicker).
    near.clear();
    for (const o of others) {
      if (o.occluded) continue;
      visible++;
      if (near.size < CHARACTERS) near.add(o.seat);
    }
    for (const slot of actors) if (!near.has(slot.seat)) slot.seat = -1;
    if (body.phase === "plane") prefetchFlightSkins(now);
    // Canopies: track every flier (deploy, steering, sink, landing) from their motion.
    for (const far of farCanopies.values()) far.begin();
    for (const pool of canopyPools.values()) pool.used = 0;
    let fullCanopies = 0;
    const sec = dtMs / 1000;
    for (const o of others) {
      const flying = o.phase === "parachute";
      if (o.occluded) continue;
      let tr = chuteTrack.get(o.seat);
      if (flying) {
        if (!tr || !tr.flying) {
          tr = {
            x: o.pos.x,
            y: o.pos.y,
            z: o.pos.z,
            h: o.yaw,
            turn: 0,
            sink: 4,
            since: now,
            landedAt: -1,
            flying: true,
            seenAt: now,
            swing: { angle: 0, rate: 0 },
            roll: 0,
          };
          chuteTrack.set(o.seat, tr);
        }
        // Others' canopies face the way they drift (from their interpolated motion), not
        // where the pilot looks; smoothed so a glance never spins a canopy.
        const dx = o.pos.x - tr.x,
          dz = o.pos.z - tr.z;
        let turnNow = 0;
        if (Math.hypot(dx, dz) > 0.05 && sec > 0) {
          const target = Math.atan2(-dx, -dz);
          // (By the time passed, not by the frame: 0.15 of the way a frame turned a canopy
          // 2.4 times as fast at 144 fps as at 60.)
          const d =
            Math.atan2(Math.sin(target - tr.h), Math.cos(target - tr.h)) *
            (1 - Math.exp(-dtMs / 103));
          tr.h += d;
          turnNow = d / sec;
        }
        tr.turn += (turnNow - tr.turn) * Math.min(1, sec * 3);
        if (sec > 0) tr.sink += ((tr.y - o.pos.y) / sec - tr.sink) * Math.min(1, sec * 2);
        tr.x = o.pos.x;
        tr.y = o.pos.y;
        tr.z = o.pos.z;
        tr.seenAt = now;
      } else if (tr?.flying) {
        tr.flying = false;
        if (landingSeen(tr.seenAt, now)) {
          // Just landed: the canopy collapses where they touched down.
          tr.landedAt = now;
          tr.x = o.pos.x;
          tr.y = o.pos.y;
          tr.z = o.pos.z;
        } else {
          // They landed out of sight (a flier is always sent, a player on foot only when seen):
          // their canopy went then. Collapsing it now, at the last place they were seen in the
          // air, dropped a parachute into the ground out of nowhere (owner, 2026-12-05).
          chuteTrack.delete(o.seat);
          tr = undefined;
        }
      }
      if (!tr || (!flying && now - tr.landedAt > COLLAPSE_S * 1000)) continue;
      const brakeR = Math.min(1, Math.max(0, -tr.turn / 0.8)),
        brakeL = Math.min(1, Math.max(0, tr.turn / 0.8));
      const dive = Math.min(1, Math.max(0, (tr.sink - 7) / 10));
      const trFlare = flying
        ? Math.min(1, Math.max(0, 1 - (tr.y - solid().hf.heightAt(tr.x, tr.z) - 1.5) / 6))
        : 0;
      swingStep(tr.swing, flying ? DIVE_SWING * dive * (1 - trFlare) - 0.22 * trFlare : 0, dtMs);
      tr.roll +=
        ((flying ? Math.max(-1, Math.min(1, tr.turn / DROP.parachute.turnRate)) * 0.21 : 0) -
          tr.roll) *
        (1 - Math.exp(-dtMs / 180));
      const wing = wingFor(o.chute);
      if (fullCanopies < NEAR_CANOPIES && (near.has(o.seat) || o.d < 400 * 400) && wing) {
        const c = pooledCanopy(wing.id, wing.t);
        fullCanopies++;
        chuteHarness.set(tr.x, tr.y + HARNESS_Y, tr.z);
        hangCanopy(c.root, chuteHarness, tr.h, tr.swing.angle, tr.roll);
        c.setLines(o.d < 120 * 120);
        c.pose({
          deploy: (now - tr.since) / 1000,
          landed: flying ? -1 : (now - tr.landedAt) / 1000,
          brakeL,
          brakeR,
          dive,
          time: now / 1000 + o.seat,
        });
        canopySmoke(c, wing.id, o.seat, now);
      } else if (flying && wing)
        farCanopies.get(wing.id)?.add(o.pos, tr.h, (brakeL - brakeR) * 0.16, 1);
    }
    for (const pool of canopyPools.values())
      for (let i = pool.used; i < pool.list.length; i++) pool.list[i]!.root.visible = false;
    for (const far of farCanopies.values()) far.end();
    rappelRopes?.begin();
    for (const o of others) {
      let slot = near.has(o.seat) ? actors.find((s) => s.seat === o.seat) : undefined;
      if (o.occluded) continue;
      if (!slot && near.has(o.seat)) {
        slot = actors.find((s) => s.seat === -1);
        if (slot) {
          slot.seat = o.seat;
          slot.rappel.on = false;
          slot.actor.resetMotion();
        }
      }
      if (slot) {
        const root = slot.actor.root;
        root.visible = true;
        // Their character skin (cheap when unchanged; a pooled body takes the new player's).
        slot.actor.setSkin(o.skin);
        // The weapon skin of the gun in their hands (cheap when unchanged).
        // The weapon skins of the gun in their hands and of the guns on their back (cheap when
        // unchanged): seen in their hands, on their back, on a bike or a rope alike.
        const [backA, backB] = carriedSkins(o.carried);
        slot.actor.setWeaponSkins(
          { ...gunSkins(o.wskin, backA, backB), ...(o.kskin ? { karambit: o.kskin } : {}) },
          { attachments: true },
        );
        if (!o.rappel) slot.rappel.on = false;
        const back = carriedFor(o, slot.back),
          pack = (o.gear >> 4) & 3,
          vest = (o.gear >> 2) & 3;
        slot.rappelMotion.back = back;
        // Each gun's attachments on it, in the hands or on the back (a bike, a rope).
        if (o.phase !== "dead") fitCarriedGuns(slot.actor, attachmentParts, othersGunFits(o));
        slot.rappelMotion.pack = pack;
        slot.rappelMotion.vest = vest;
        // Driving: sat in the seat, hands on the wheel or the bars (no gun).
        const seated =
          o.vehicle >= 0 && o.phase === "ground"
            ? vehiclesFx?.seatRider(o.vehicle, root)
            : o.vehicle <= -2 && o.phase === "ground"
              ? aircraftFx?.seatRider((-2 - o.vehicle) as 0 | 1, root)
              : null;
        if (seated) {
          slot.actor.update(dtMs, now, 0, true, false, {
            seated,
            primary: "none",
            weapon: "rifle",
            back,
            pack,
            vest,
          });
          fitCharacterGear(slot.actor, o.gear);
          continue;
        }
        // On the zip-line: hanging under their trolley, both hands on its handle, facing down
        // the cable; the reach, pull-up and landing tuck from their place along it.
        if (o.phase === "zip") {
          const ms = othersZipMs(o.seat, o.pos.x, o.pos.z, now);
          const line = othersZipLine;
          line.pose(ms, zipLandYs[line.id] ?? zipLandY, zipPoseOther);
          root.position.copy(o.pos);
          root.quaternion.setFromEuler(zipEuler.set(0.08, line.heading, 0, "YXZ"));
          root.updateMatrixWorld(true);
          root.worldToLocal(zipLocal.set(zipPoseOther.hx, zipPoseOther.hy, zipPoseOther.hz));
          slot.actor.update(dtMs, now, 0, true, false, {
            zip: {
              handle: [zipLocal.x, zipLocal.y, zipLocal.z],
              reach: zipPoseOther.reach,
              tuck: zipPoseOther.tuck,
            },
            primary: "none",
            weapon: "rifle",
            back,
            pack,
            vest,
          });
          fitCharacterGear(slot.actor, o.gear);
          continue;
        }
        // On a rope down a wall: over the edge, braced on it, hopping down it, landing
        // (rappel-view.ts), and their rope.
        if (o.rappel) {
          poseRappelFigure(
            slot.rappel,
            o.rappel,
            o.pos.x,
            o.pos.y,
            o.pos.z,
            o.yaw,
            now,
            dtMs,
            root,
            island ? solid() : null,
          );
          slot.actor.update(dtMs, now, 0, true, false, slot.rappelMotion);
          fitCharacterGear(slot.actor, o.gear);
          rappelRopes ??= createRappelRopes(scene);
          if (o.d < 220 * 220) rappelRopes.draw(slot.rappel, slot.actor.rappelRope, now);
          continue;
        }
        // On a ladder: the climb (ladder-clip.ts), its phase the height they have climbed; stepping
        // on or off, standing (below).
        const climb =
          o.phase === "ladder" && island ? climbAt(island.hf, o.pos.x, o.pos.y, o.pos.z) : null;
        if (climb?.ladder.rope) {
          // On the climbing rope: hand over hand up its line, leaning with the face.
          root.position.copy(o.pos);
          ropeFrame(climb.ladder.rope, climb.s, climb.ladder.yaw, 1, root.quaternion);
          slot.actor.update(dtMs, now, 0, true, false, {
            rope: {
              cycles: climb.s / ROPE_CLIMB.cycle,
              wall: ropeWall(island!.hf, root.position, root.quaternion),
            },
            primary: "none",
            weapon: "rifle",
            back,
            pack,
            vest,
          });
          fitCharacterGear(slot.actor, o.gear);
          continue;
        }
        if (climb) {
          root.position.copy(o.pos);
          root.rotation.set(0, climb.ladder.yaw + Math.PI, 0);
          slot.actor.update(dtMs, now, 0, true, false, {
            ladder: { cycles: climb.s / LADDER_CYCLE, standOff: LADDER.standOff },
            primary: "none",
            weapon: "rifle",
            back,
            pack,
            vest,
          });
          fitCharacterGear(slot.actor, o.gear);
          continue;
        }
        const tr = chuteTrack.get(o.seat);
        const hanging = o.phase === "parachute" && !!tr;
        // Under a canopy the body faces where it flies, hung from the harness (swing, bank).
        if (hanging) {
          chuteHarness.set(o.pos.x, o.pos.y + HARNESS_Y, o.pos.z);
          hangPilot(root, chuteHarness, tr.h, tr.swing.angle, tr.roll);
        } else {
          root.position.copy(o.pos);
          root.rotation.set(o.phase === "freefall" ? -Math.PI / 2.2 : 0, o.yaw, 0);
        }
        // Swimming: in the water's surface there, and how deep it is under them. (Between the
        // snapshot that walked on the bottom and the one that swims, the height sent is on its
        // way up; the swimmer is not drawn rising out of the bottom.)
        let swimDepth = 0;
        if (o.phase === "swim") {
          const bottom = solid().hf.heightAt(o.pos.x, o.pos.z);
          const surface = waterSurface(island.meta, bottom, o.pos.x, o.pos.z);
          if (surface !== null) root.position.y = surface;
          swimDepth = root.position.y - bottom;
        }
        const gun = itemFromCode(o.gun);
        const dead = o.phase === "dead";
        // The death animation from when the body is first drawn dead (owner, 2026-11-25: the
        // 1v1/5v5 death animation was missing in the battle royale). The others are drawn a
        // little behind the server, so the elim event comes before the row that shows them
        // dead: it used to start the clock, the still-alive row then cleared it, and the dead
        // row found none and took one 5 s old (already lying down). A body first seen dead
        // long after its kill (coming into view) is still shown lying.
        if (dead && !deathAt.has(o.seat)) {
          const killed = killedAt.get(o.seat);
          deathAt.set(o.seat, killed !== undefined && now - killed < 4000 ? now : now - 5000);
        }
        if (!dead) deathAt.delete(o.seat);
        // Falling when killed, as in 1v1/5v5 (owner, 2026-11-09): the shared collapse (an
        // accelerating fall backwards that settles, a little roll) onto the floor under him.
        // Cosmetic only; the eliminated player's position is the server's.
        // (Killed lying prone: it lies where it lay, gone limp; nothing to fall from.)
        const flatDead = dead && o.prone > 0.5;
        const collapse =
          dead && !hanging && !flatDead
            ? deathPose(
                now - deathAt.get(o.seat)!,
                o.pos.y,
                Math.min(o.pos.y, solid().supportAt(o.pos.x, o.pos.z, 0.15, o.pos.y + 0.4)),
                slot.actor.deathClipMs,
              )
            : null;
        if (collapse) {
          root.rotation.set(collapse.pitch, o.yaw, collapse.roll);
          root.position.y = collapse.height;
          root.position.x += Math.sin(o.yaw) * collapse.backward;
          root.position.z += Math.cos(o.yaw) * collapse.backward;
        }
        const agl = hanging ? o.pos.y - solid().hf.heightAt(o.pos.x, o.pos.z) : 99;
        // Lying prone (prone.ts): leant with the ground it lies on, about the body's point: its
        // length from the ground under the shoulders to the ground under the knees, its width
        // across the hips. Worked out again only when it has moved or turned.
        if (o.prone > 0 && o.phase !== "swim") {
          let lean = proneLean.get(o.seat);
          if (!lean)
            proneLean.set(
              o.seat,
              (lean = { pitch: 0, roll: 0, x: 1e9, z: 0, yaw: 0, toPitch: 0, toRoll: 0, pulls: 0 }),
            );
          if (
            Math.abs(lean.x - o.pos.x) + Math.abs(lean.z - o.pos.z) > 0.12 ||
            Math.abs(lean.yaw - o.yaw) > 0.08
          ) {
            const world = solid();
            const fx = -Math.sin(o.yaw),
              fz = -Math.cos(o.yaw);
            const top = o.pos.y + 0.5;
            const at = (along: number, across: number) =>
              world.supportAt(
                o.pos.x + fx * along - fz * across,
                o.pos.z + fz * along + fx * across,
                0.1,
                top,
              );
            const back = at(-1.2, 0);
            // (Over an edge behind it, a roof's or a kerb's: level, not hanging down it.)
            lean.toPitch =
              o.pos.y - back > 0.9
                ? 0
                : Math.max(-0.7, Math.min(0.7, Math.atan2(o.pos.y - back, 1.2)));
            const right = at(-0.6, 0.3),
              left = at(-0.6, -0.3);
            lean.toRoll =
              Math.abs(right - left) > 0.5
                ? 0
                : Math.max(-0.5, Math.min(0.5, Math.atan2(right - left, 0.6)));
            lean.x = o.pos.x;
            lean.z = o.pos.z;
            lean.yaw = o.yaw;
          }
          const ease = 1 - Math.exp(-dtMs / 110);
          lean.pitch += (lean.toPitch - lean.pitch) * ease;
          lean.roll += (lean.toRoll - lean.roll) * ease;
          const flat = Math.min(1, o.prone);
          root.rotation.set(lean.pitch * flat, o.yaw, lean.roll * flat);
        } else if (proneLean.size) proneLean.delete(o.seat);
        slot.actor.update(dtMs, now, o.seat === povSeat ? povPitch : 0, !dead, o.crouched, {
          stance: o.stance,
          ...(o.prone > 0 && (o.phase === "ground" || dead) ? { prone: { t: o.prone } } : {}),
          // Off the ground on foot (a jump, off a roof or a ledge): the legs hang, never the
          // run cycle (owner: "the legs are running in the air"). Half a metre over the floor
          // under them, so stairs and slopes stay a walk.
          airborne:
            o.phase === "freefall" ||
            o.phase === "parachute" ||
            (o.phase === "ground" &&
              !dead &&
              o.prone <= 0 &&
              o.pos.y - solid().supportAt(o.pos.x, o.pos.z, 0.15, o.pos.y + 0.1) > 0.45),
          // In the water: the swimming stroke instead of the run.
          // How deep it is there: upright where the feet reach the bottom, the crawl beyond.
          // Watched in first person: only their arms, as they see them (swim-stroke.ts).
          ...(o.phase === "swim" && !dead
            ? {
                swim: {
                  depth: swimDepth,
                  view: o.seat === povSeat,
                },
              }
            : {}),
          ...(hanging
            ? {
                canopy: {
                  pullR: Math.min(1, Math.max(0, -tr.turn / 0.8)),
                  pullL: Math.min(1, Math.max(0, tr.turn / 0.8)),
                  flare: Math.min(1, Math.max(0, 1 - (agl - 1.5) / 6)),
                  toggleY: HARNESS_Y + 0.42,
                  dive: Math.max(0, Math.min(1, tr.swing.angle / DIVE_SWING)),
                },
              }
            : {}),
          primary:
            o.phase !== "swim" &&
            (gun === "awp" ||
              gun === "hunting" ||
              gun === "ak47" ||
              gun === "m4" ||
              gun === "mp5" ||
              gun === "deagle" ||
              gun === "spas12")
              ? gun
              : "none",
          // No gun drawn on foot: the Karambit in the hand (swings from "melee" events).
          weapon: !gun && o.phase === "ground" ? "knife" : "rifle",
          // Taking Painkillers: the bottle in the hands, at the same moments as their own view
          // (painkiller-anim.ts), from when their row first showed it; not in a seat (the hands
          // are on the wheel or the bars).
          ...(o.pills > 0 && o.phase === "ground" && o.vehicle === -1 && !dead
            ? { pills: pillsShare(o.seat, true, now) ?? 0 }
            : {}),
          // Dead: the guns went to the loot.
          back: dead ? undefined : back,
          pack,
          vest,
          silenced: o.muzzle >= 0 && itemFromCode(o.muzzle) === "silencer",
          // Collapse progress 0–1 (the limbs relax with it), not the time of death.
          ...(collapse
            ? { death: collapse.progress }
            : flatDead
              ? {
                  death: Math.max(1e-3, Math.min(1, (now - deathAt.get(o.seat)!) / proneDeathMs())),
                }
              : {}),
        });
        // (Through a swimmer's eyes only the arms are drawn: nothing to fit.)
        if (o.seat !== povSeat) {
          // An AWP or Hunting Rifle in the hands or on the back: without its own scope.
          bareSnipers(slot.actor);
          fitCharacterGun(
            slot.actor,
            attachmentParts,
            itemFromCode(o.optic) ?? null,
            itemFromCode(o.muzzle) ?? null,
            o.laser > 0 ? "laser" : null,
            // The held gun's weapon skin on its Silencer and scope too.
            weaponSkinByCode(o.wskin)?.id ?? null,
          );
          fitCharacterGear(slot.actor, o.gear);
        }
        // A crawl's pulls, as its cycle begins them (the owner's recording): heard close by.
        if (o.prone >= 1 && !dead) {
          const lean = proneLean.get(o.seat);
          const pulls = slot.actor.crawlPulls;
          if (lean && pulls !== lean.pulls) {
            if (lean.pulls && o.d < CRAWL_SOUND.range * CRAWL_SOUND.range)
              audio.crawl([o.pos.x, o.pos.y + 0.15, o.pos.z], 1);
            lean.pulls = pulls;
          }
        }
        continue;
      }
      // Far away in a vehicle: inside it, nothing to draw.
      if (ground < MAX_PLAYERS && o.vehicle === -1) {
        if (o.prone > 0.5 && o.phase !== "dead") {
          // Lying prone (prone.ts): along the ground behind its point, the way it faces.
          q.setFromEuler(standEuler.set(Math.PI / 2, o.yaw, 0, "YXZ"));
          standAt.set(
            o.pos.x - Math.sin(o.yaw) * 0.25,
            o.pos.y + 0.3,
            o.pos.z - Math.cos(o.yaw) * 0.25,
          );
          m4.compose(standAt, q, one);
        } else {
          const lying = o.phase === "freefall" || o.phase === "dead";
          q.setFromAxisAngle(horizontalAxis, lying ? -Math.PI / 2 : 0);
          m4.compose(o.pos, q, one);
        }
        setInstanceMatrix(stand, ground++, m4);
      }
    }
    for (const slot of actors)
      if (slot.seat === -1) slot.actor.root.visible = false;
      // Swimmers' hands through the water: the splashes (swim-splash.ts).
      else slot.actor.swimSplashes(splash);
    stand.count = ground;
    stand.instanceMatrix.needsUpdate = true;
    swimSplash.update(dtMs);
    impacts.update(dtMs, performance.now());
    // Camera: chase the plane, third person in the air, first person on the ground.
    // You, as drawn this frame: the predicted body plus the elapsed part of the next step.
    // (The same condition as the fixed step: before take-off only the warm-up walks.)
    const stepping =
      !seatedMe() &&
      ((latest.phase !== "waiting" && latest.phase !== "starting") ||
        body.phase === "ground" ||
        body.phase === "swim");
    const viewPose = frameView.sample(
      solid(),
      island.meta,
      route,
      body,
      stepping ? heldInput : null,
      server - latest.phaseAt,
      accumulator,
      dtMs,
      correction,
    );
    let px = viewPose.x,
      py = viewPose.y,
      pz = viewPose.z;
    syncCanopyLook();
    const underCanopy = body.phase === "parachute";
    // The way the canopy flies, as drawn this frame: from the body stepped on to now (the
    // part of a step the view is ahead by), not the one of the last whole step. That one
    // turns 30 times a second, so the wing, the pilot under it and, steering with A/D, the
    // camera behind them turned in steps of 2.7° on a screen drawing 60 to 144 frames
    // (parachute audit 2026-11-27).
    const flown = viewPose.body.phase === "parachute" ? viewPose.body : body;
    const flying = underCanopy && Math.hypot(flown.vx, flown.vz) > 0.5;
    const flownHeading = flying ? Math.atan2(-flown.vx, -flown.vz) : 0;
    drawnHeading = flying ? flownHeading : null;
    if (canopyLook.active) {
      if (flying && keys.has(binds.left) !== keys.has(binds.right))
        canopyLook.keyboard(flownHeading, true);
      const view = canopyLook.view(dtMs);
      yaw = view.yaw;
      pitch = view.pitch;
    }
    // Touchdown (owner, 2026-12-06: landing "makes the camera angle push up"): the view behind
    // you looks down on the canopy, about 43° below the aim it orbits on, and hanging under it
    // the view tips with the swing. On the ground your eyes took that aim, so the view swung
    // ~30° up as you landed. Your eyes now take the way the camera looked the frame before.
    if (
      (ownView.kind === "air" || ownView.kind === "hang") &&
      ownView.set &&
      (body.phase === "ground" || body.phase === "swim") &&
      !car &&
      flight.seat === null &&
      !kit?.dead
    ) {
      landEuler.setFromQuaternion(ownView.quat, "YXZ");
      yaw += Math.atan2(Math.sin(landEuler.y - yaw), Math.cos(landEuler.y - yaw));
      pitch = clampPitch(landEuler.x);
    }
    const fx = -Math.sin(yaw) * Math.cos(pitch),
      fy = Math.sin(pitch),
      fz = -Math.cos(yaw) * Math.cos(pitch);
    // The canopy (and the body under it) faces where it flies, not where you look.
    const chuteHeading = flying ? flownHeading : yaw;
    if (underCanopy && myDeployAt < 0) myDeployAt = now;
    if (!underCanopy && myDeployAt >= 0) {
      // Touched down: the canopy collapses where you landed.
      myDeployAt = -1;
      myLanded = { at: now, x: px, y: py, z: pz, h: myHeading };
    }
    if (underCanopy) myHeading = chuteHeading;
    const airborne = body.phase === "freefall" || underCanopy;
    // Clear air while flying (owner, 2026-11-08: see the map from the plane and the canopy to
    // pick a landing): the haze starts later and thins toward the far plane, easing back on
    // the ground. Only the fog moves — nothing more is drawn, so it costs no frame time — and
    // everyone in the air sees the same.
    {
      const up = body.phase === "plane" || airborne ? 1 : 0;
      if (aloft !== !!up) {
        aloft = !!up;
        applyGroundRange();
      }
      airClear += (up - airClear) * Math.min(1, (dtMs / 1000) * (up ? 1.5 : 0.6));
      const fog = scene.fog as THREE.Fog;
      // Moderate: buildings end at 4 km and far forests at the tree ring, and a fog much
      // clearer than this would show them stop.
      fog.near = view.fog[0] + view.fog[0] * 0.8 * airClear;
      fog.far =
        view.fog[1] + (Math.min(view.far * 0.97, view.fog[1] * 1.3) - view.fog[1]) * airClear;
    }
    const canopyFp = underCanopy && chuteFirstPerson && !seatedMe();
    const groundBelow = solid().hf.heightAt(px, pz);
    const agl = py - groundBelow;
    // Toggles: the turning side pulled, both half down braking (S), both for the landing flare.
    const flare = underCanopy ? Math.min(1, Math.max(0, 1 - (agl - 1.5) / 6)) : 0;
    const braking = underCanopy && keys.has(binds.back) ? 0.5 : 0;
    const actualDive = underCanopy
      ? Math.max(
          0,
          Math.min(
            1,
            (-body.velocityY - DROP.parachute.brakeDown) /
              (DROP.parachute.diveDown - DROP.parachute.brakeDown),
          ),
        )
      : 0;
    diveEase += (actualDive - diveEase) * (1 - Math.exp(-dtMs / 180));
    const brakeR = Math.min(1, Math.max(0, pull) + braking + flare),
      brakeL = Math.min(1, Math.max(0, -pull) + braking + flare);
    // The pendulum: a dive swings pilot and wing forward together (the wing ahead and below),
    // pushing on (W) a little; braking (S) and the landing flare swing them back.
    const throttle = Number(keys.has(binds.forward)) - Number(keys.has(binds.back));
    const swing = swingStep(
      mySwing,
      underCanopy
        ? DIVE_SWING * actualDive * (1 - flare) +
            (throttle > 0 ? 0.05 : throttle < 0 ? -0.08 : 0) -
            0.22 * flare
        : 0,
      dtMs,
    );
    // Into a turn the system banks (the pilot swings out under the wing).
    const systemRoll = underCanopy ? bank * 1.5 : 0;
    // Your canopy in your skin once it is ready (the default until then).
    if (myCanopy && myCanopyChute !== myChute) {
      const mine = wingFor(myChute);
      if (mine && mine.id !== myCanopyChute) {
        scene.remove(myCanopy.root);
        myCanopy = createCanopy(mine.t);
        myCanopy.root.visible = false;
        scene.add(myCanopy.root);
        myCanopyChute = mine.id;
      }
    }
    if (myCanopy) {
      if (underCanopy) {
        // In first person the lines meet a metre higher, above the view (never across it), and
        // the wing swings half as far (it stays above the view in a dive).
        chuteHarness.set(px, py + HARNESS_Y + (canopyFp ? FP_LIFT : 0), pz);
        hangCanopy(
          myCanopy.root,
          chuteHarness,
          chuteHeading,
          canopyFp ? swing * 0.5 : swing,
          systemRoll,
        );
        myCanopy.pose({
          deploy: (now - myDeployAt) / 1000,
          landed: -1,
          brakeL,
          brakeR,
          dive: diveEase,
          time: now / 1000,
        });
        canopySmoke(myCanopy, myCanopyChute, 1000, now);
      } else if (myLanded && now - myLanded.at < COLLAPSE_S * 1000) {
        chuteHarness.set(myLanded.x, myLanded.y + HARNESS_Y, myLanded.z);
        hangCanopy(myCanopy.root, chuteHarness, myLanded.h, 0, 0);
        myCanopy.pose({
          deploy: 99,
          landed: (now - myLanded.at) / 1000,
          brakeL: 0,
          brakeR: 0,
          dive: 0,
          time: now / 1000,
        });
      } else myCanopy.root.visible = false;
    }
    // This frame's new smoke puffs (yours and the others' canopies above) up to the GPU.
    for (const fx of smokes.values()) fx.end(now / 1000);
    // The zip-line (zipline.ts): your ride as drawn this frame, on the preview's sub-step clock.
    const riding = body.phase === "zip" && !kit?.dead;
    if (riding && !zipRiding) {
      zipStartedAt = now;
      zipCamSet = false;
      zipPrevSpeed = 0;
      zipSwing.angle = zipSwing.rate = 0;
      audio.zipEnter(null);
    }
    zipRiding = riding;
    // On a ladder: the view turns to face it as you take hold (then the mouse looks round freely).
    const onLadder = body.phase === "ladder" && !kit?.dead;
    if (onLadder && !ladderAt) ladderAt = now;
    if (!onLadder) ladderAt = 0;
    const held0 = onLadder && island ? ladders(island.hf)[body.ladder?.id ?? 0] : null;
    if (held0 && now - ladderAt < (held0.rope ? 1200 : 450)) {
      const l = held0;
      {
        const e = 1 - Math.exp(-dtMs / 140);
        yaw += Math.atan2(Math.sin(l.yaw - yaw), Math.cos(l.yaw - yaw)) * e;
        // On the rope the camera swings round behind you: level the view, so the orbit settles
        // on its default, above and behind, looking down at you (the mouse moves it after).
        if (l.rope) pitch += (0 - pitch) * e;
      }
    }
    // The ride as shown: its own clock running with the frame, eased onto the predicted one (a
    // server correction never snaps the rider along the cable), and the body drawn, the camera
    // and the trolley all from that one pose (hands always on the handle).
    const predictedZipMs = riding ? (viewPose.body.zip?.ms ?? body.zip?.ms ?? 0) : 0;
    // Your line (ZIPLINES): its shape, timing and landing.
    const myLine = zipLineOf(viewPose.body.zip ?? body.zip);
    if (!riding) zipShownMs = -1;
    else if (zipShownMs < 0 || Math.abs(predictedZipMs - zipShownMs) > 1500)
      zipShownMs = predictedZipMs;
    else {
      zipShownMs += dtMs;
      zipShownMs += (predictedZipMs - zipShownMs) * (1 - Math.exp(-dtMs / 220));
    }
    const myZipMs = riding ? Math.max(0, zipShownMs) : 0;
    if (riding) {
      myLine.pose(myZipMs, zipLandYs[myLine.id] ?? zipLandY, zipPoseMe);
      px = zipPoseMe.x;
      py = zipPoseMe.y;
      pz = zipPoseMe.z;
      // Taking hold: the view turns to look down the line (the mouse still moves it).
      if (now - zipStartedAt < 1200) {
        const e = 1 - Math.exp(-dtMs / 300);
        yaw += Math.atan2(Math.sin(myLine.heading - yaw), Math.cos(myLine.heading - yaw)) * e;
        pitch += (-0.12 - pitch) * e;
      }
    }
    // Third person on the line, first person again by the time the feet are on the platform
    // (both eased, never a cut). The view starts back into the rider's head as they come off
    // the end of the cable, and the figure is only ever drawn riding: it used to come back
    // after the landing, with the rider drawn standing there empty-handed for half a second
    // (owner, 2026-11-12: "a view of the character standing still … looks weird").
    const zipLeaving = riding && myZipMs >= myLine.T.done - ZIP_VIEW_BACK_MS;
    zipBlend =
      riding && !zipLeaving
        ? Math.min(1, zipBlend + dtMs / 700)
        : Math.max(0, zipBlend - dtMs / (riding ? ZIP_VIEW_BACK_MS : 450));
    const zipShow = riding && zipBlend > 0.3;
    audio.zipRide(riding && myZipMs >= myLine.T.ride ? zipPoseMe.speed / myLine.cruise : null);
    // Your own crawl's cycle, from the way you go over the ground (prone-clip.ts): the gun in
    // your hands moves with it, and each pull is heard as it begins.
    if ((viewPose.body.proneT ?? 0) >= 1 && body.phase === "ground" && !kit?.dead && !seatedMe()) {
      const dx = px - shown.x,
        dz = pz - shown.z;
      if (dx * dx + dz * dz < 1)
        myCrawl.step(
          -Math.sin(yaw) * dx - Math.cos(yaw) * dz,
          Math.cos(yaw) * dx - Math.sin(yaw) * dz,
          dtMs / 1000,
        );
      if (myCrawl.pulls !== myCrawlPulls) {
        myCrawlPulls = myCrawl.pulls;
        audio.crawl(null, myCrawl.moving);
      }
    } else if (myCrawl.moving) myCrawl.reset();
    shown.set(px, py, pz);
    // On the climbing rope: third person while you hold it (eased in on taking hold, out once
    // you have stepped off or let go; never first person on the rope).
    // As on the zip-line, the view is back in first person by the time you stand on the ground
    // again: it starts back while you step off (over the edge or onto the slope at the foot),
    // so the figure is not seen standing there. (Let go of mid-rope, the view comes back
    // during the fall, and the figure is drawn falling until the camera is close.)
    const roping = onRope() && !kit?.dead;
    const ropeSt = roping ? viewPose.body.ladder : undefined;
    const ropeLeaving =
      ropeSt?.stage === "off" && ropeSt.t >= (ropeSt.low ? 520 : 1100) - ROPE_VIEW_BACK_MS;
    ropeBlend =
      roping && !ropeLeaving
        ? Math.min(1, ropeBlend + dtMs / 450)
        : Math.max(0, ropeBlend - dtMs / ROPE_VIEW_BACK_MS);
    if (!roping && ropeBlend === 0) ropeCamSet = false;
    const ropeShow = ropeBlend > 0.25 && !zipShow;
    // On a rope down a wall: third person from above (owner, 2026-11-15: "the view should be
    // above the player character to see the descent"), eased in as you take the rope and back
    // to your own eyes once you stand on the floor (or on the roof again).
    const myRope = body.phase === "rappel" && !kit?.dead ? viewPose.body.rappel : undefined;
    if (myRope && !rappelAt) rappelAt = now;
    if (!myRope) rappelAt = 0;
    rappelBlend = myRope
      ? Math.min(1, rappelBlend + dtMs / 500)
      : Math.max(0, rappelBlend - dtMs / RAPPEL_VIEW_BACK_MS);
    if (!myRope && rappelBlend === 0) {
      rappelCamSet = false;
      myRappel.on = false;
    }
    const rappelShow = (!!myRope || (myRappel.on && rappelBlend > 0.25)) && !airborne;
    if (myRope && now - rappelAt < 1300) {
      // Taking the rope: the view swings round behind you (out from the wall) and levels, so
      // the orbit settles on its default, above you looking down the wall (the mouse moves it).
      const [wx, wz] = rappelNormal(myRope.dir);
      const wallYaw = Math.atan2(wx, wz);
      const e = 1 - Math.exp(-dtMs / 160);
      yaw += Math.atan2(Math.sin(wallYaw - yaw), Math.cos(wallYaw - yaw)) * e;
      pitch += (0 - pitch) * e;
    }
    // Leaving the rope (down onto the floor, or back over the edge): the view levels out, so
    // your own eyes come back looking straight ahead (owner, 2026-11-16: "when animation done
    // from desend the rope … the POV view is pointing up in the sky"). On the rope the mouse's
    // up and down is the orbit's height: raised to bring the camera lower, it was still raised
    // when first person came back.
    if (
      (myRope && (myRope.stage === "land" || myRope.stage === "up")) ||
      (!myRope && rappelBlend > 0)
    )
      pitch += (0 - pitch) * (1 - Math.exp(-dtMs / 110));
    // Driving: your operator sat in the seat (the camera is always third person there).
    const mySeated = car
      ? (vehiclesFx?.seatRider(car.id, me.root) ?? null)
      : flight.seat !== null && !kit?.dead
        ? (aircraftFx?.seatRider(flight.seat, me.root) ?? null)
        : null;
    // Swimming in first person: your own arms doing the crawl (swim-stroke.ts), the body under
    // the camera where the server has it, in the water's surface.
    const swimShow = body.phase === "swim" && !mySeated && !kit?.dead;
    me.root.visible =
      (airborne && !canopyFp) || !!mySeated || zipShow || ropeShow || rappelShow || swimShow;
    // (Your slung AWP or Hunting Rifle without its own scope: attachment-fit.ts bareSnipers.)
    bareSnipers(me);
    // Your guns' attachments on them, on your back too (a bike, a rope, the zip-line).
    if (me.root.visible) fitCarriedGuns(me, attachmentParts, myGunFits(kit));
    if (swimShow) {
      me.root.position.set(px, py, pz);
      me.root.rotation.set(0, yaw, 0);
      me.update(dtMs, now, pitch, true, false, {
        swim: { view: true, depth: py - solid().hf.heightAt(px, pz) },
        primary: "none",
        weapon: "rifle",
      });
      me.swimSplashes(splash);
    } else if (mySeated) {
      me.update(dtMs, now, 0, true, false, {
        seated: mySeated,
        primary: "none",
        weapon: "rifle",
        ...myBackGear(kit),
      });
      if (kit) fitCharacterGear(me, figureState(kit).gear);
    } else if (zipShow && !airborne) {
      me.root.position.set(px, py, pz);
      if (riding) {
        // A damped pendulum: the legs trail on the push and run ahead into the brake.
        const accel = dtMs > 0 ? (zipPoseMe.speed - zipPrevSpeed) / (dtMs / 1000) : 0;
        zipPrevSpeed = zipPoseMe.speed;
        swingStep(zipSwing, Math.max(-0.2, Math.min(0.2, -accel * 0.012)), dtMs);
        me.root.quaternion.setFromEuler(
          zipEuler.set(0.08 + zipSwing.angle, myLine.heading, 0, "YXZ"),
        );
        me.root.updateMatrixWorld(true);
        me.root.worldToLocal(zipLocal.set(zipPoseMe.hx, zipPoseMe.hy, zipPoseMe.hz));
        me.update(dtMs, now, 0, true, false, {
          zip: {
            handle: [zipLocal.x, zipLocal.y, zipLocal.z],
            reach: zipPoseMe.reach,
            tuck: zipPoseMe.tuck,
          },
          primary: "none",
          weapon: "rifle",
          ...myBackGear(kit),
        });
      }
      if (kit) fitCharacterGear(me, figureState(kit).gear);
    } else if (rappelShow) {
      // Yours: the same figure others see of you, from your own predicted place. After the
      // landing (and back on the roof) it stands as the clip left it while the view comes in.
      if (myRope) {
        poseRappelFigure(
          myRappel,
          rappelSeen(myRope, mySeen),
          px,
          py,
          pz,
          myRappel.on ? myRappel.startYaw : yaw,
          now,
          dtMs,
          me.root,
          island ? solid() : null,
        );
      } else me.root.position.set(px, py, pz);
      Object.assign(myRappelMotion, myBackGear(kit));
      me.update(dtMs, now, 0, true, false, myRappelMotion);
      me.root.updateMatrixWorld(true);
      if (kit) fitCharacterGear(me, figureState(kit).gear);
      if (myRope) {
        rappelRopes ??= createRappelRopes(scene);
        rappelRopes.draw(myRappel, me.rappelRope, now);
      }
    } else if (ropeShow && !airborne) {
      me.root.position.set(px, py, pz);
      const st = viewPose.body.ladder;
      const l = roping && st && island ? ladders(island.hf)[st.id] : null;
      if (l?.rope && st) {
        // Leaning with the face once on it; upright stepping on from the slope and off over the
        // edge (or back onto the slope at the foot).
        const k =
          st.stage === "climb"
            ? 1
            : st.stage === "on"
              ? st.top
                ? Math.min(1, st.t / 1100)
                : Math.min(1, st.t / 700)
              : 1 - Math.min(1, st.t / (st.low ? 520 : 1100));
        const w = k * k * (3 - 2 * k);
        // (The climb's phase from where the body is drawn, between the server's steps.)
        const s = st.stage === "climb" ? (ropeS(l.rope, px, py, pz, 0.5) ?? st.s) : st.s;
        ropeFrame(l.rope, s, l.yaw, w, me.root.quaternion);
        me.update(dtMs, now, 0, true, false, {
          rope: {
            cycles: s / ROPE_CLIMB.cycle,
            wall: ropeWall(island!.hf, me.root.position, me.root.quaternion),
          },
          primary: "none",
          weapon: "rifle",
          ...myBackGear(kit),
        });
      } else {
        // Let go of the rope: falling beside it while the view comes back to first person.
        me.root.quaternion.setFromEuler(zipEuler.set(0, yaw, 0, "YXZ"));
        me.update(dtMs, now, 0, true, false, {
          airborne: true,
          primary: "none",
          weapon: "rifle",
          ...myBackGear(kit),
        });
      }
      me.root.updateMatrixWorld(true);
      if (kit) fitCharacterGear(me, figureState(kit).gear);
    } else if (me.root.visible) {
      // Leaving the plane: a short tumble upright as the lines pay out and the canopy fills.
      const tumble = underCanopy ? Math.max(0, 1 - (now - myDeployAt) / (DEPLOY_S * 1000)) : 0;
      if (underCanopy) {
        // Hung from the harness: swings and banks with the wing above it.
        chuteHarness.set(px, py + HARNESS_Y, pz);
        hangPilot(me.root, chuteHarness, chuteHeading, swing, systemRoll, -0.9 * tumble * tumble);
      } else {
        me.root.position.set(px, py, pz);
        me.root.rotation.set(body.phase === "freefall" ? -Math.PI / 2.2 : 0, yaw, 0);
      }
      me.update(dtMs, now, 0, true, false, {
        airborne: true,
        ...(underCanopy
          ? {
              canopy: {
                pullL: brakeL,
                pullR: brakeR,
                flare,
                toggleY: HARNESS_Y + 0.42,
                dive: Math.max(0, Math.min(1, swing / DIVE_SWING)),
              },
            }
          : {}),
      });
      // What you wear, on the figure seen from behind in the air (owner, 2026-11-11: the
      // officer's cap was missing under the parachute). It was fitted only in a car seat.
      // Before you have a kit (the plane and the drop): nothing looted, so the officer's cap.
      fitCharacterGear(me, kit ? figureState(kit).gear : 0);
    }
    // Steering feel: bank into the turn, nose up a touch when braking (smoothed, small).
    const headingDelta =
      previousCanopyHeading === null
        ? 0
        : Math.atan2(
            Math.sin(chuteHeading - previousCanopyHeading),
            Math.cos(chuteHeading - previousCanopyHeading),
          );
    const turnKey = underCanopy
      ? Math.max(
          -1,
          Math.min(1, -headingDelta / ((DROP.parachute.turnRate * Math.max(dtMs, 1)) / 1000)),
        )
      : 0;
    previousCanopyHeading = underCanopy ? chuteHeading : null;
    const throttleKey = Number(keys.has(binds.forward)) - Number(keys.has(binds.back));
    const k = 1 - Math.exp(-dtMs / 180);
    bank += ((underCanopy ? -turnKey * (0.14 + 0.04 * diveEase) : 0) - bank) * k;
    // First person: the view tips down with the pendulum (into the dive, back in the flare).
    chutePitch += ((underCanopy ? -0.45 * swing - throttleKey * 0.035 : 0) - chutePitch) * k;
    pull += ((underCanopy ? turnKey : 0) - pull) * Math.min(1, dtMs / 150);
    if (wasAirborne && (body.phase === "ground" || body.phase === "swim")) landedAt = now;
    wasAirborne = airborne;
    harness.visible = canopyFp && !inventoryOpen;
    if (harness.visible) {
      harness.position.set(px, py, pz);
      harness.rotation.y = chuteHeading;
      // Hands at the toggles just above eye level; the turning side pulls down.
      // Resting, the hands sit just above the view; the turning side pulls into it.
      for (const { side, g, arm } of handRig) {
        const down = Math.max(0, side * pull) * 0.26 - Math.max(0, -side * pull) * 0.04;
        g.position.set(side * 0.34, 1.88 - down, -0.42);
        g.rotation.z = side * -0.15;
        armFrom.set(side * 0.24, 1.25, 0.08);
        armTo.copy(g.position);
        armDir.subVectors(armTo, armFrom);
        arm.position.copy(armFrom).addScaledVector(armDir, 0.5);
        arm.scale.set(1, armDir.length(), 1);
        arm.quaternion.setFromUnitVectors(up, armDir.normalize());
      }
      // Risers: from each toggle up to the canopy's lines (meeting above the shoulders).
      for (let i = 0; i < 2; i++) {
        const { g } = handRig[i]!;
        riserPos.set([g.position.x, g.position.y + 0.07, g.position.z], i * 6);
        riserPos.set([(i ? 1 : -1) * 0.24, HARNESS_Y + FP_LIFT + 0.5, 0], i * 6 + 3);
      }
      risers.geometry.attributes["position"]!.needsUpdate = true;
    }
    if (flight.seat !== null && plane3d && !kit?.dead) {
      // Flying (owner's spec, 2026-11-17): third person only, a chase camera behind and above
      // the aircraft (C: chase, wide, close), Alt to look around it, out of walls and the ground.
      const c = flight.chase(solid(), plane3d, dtMs);
      camera.position.set(c.x, c.y, c.z);
      camera.lookAt(c.lookX, c.lookY, c.lookZ);
      // The head turns where the view looks (others see it), the shots stay off.
      yaw = c.yaw;
      myChase.set = false;
    } else if (car && carPose) {
      // Driving (owner, 2026-11-08: "not FPS while driving", "camera angle above the car and
      // bike"): always third person, a chase camera above and behind looking down on the
      // vehicle, as in PUBG/Warzone. The mouse swings it around (and tilts it, within limits);
      // it settles back behind while you move and pulls back a little with the speed.
      // (It stays where the mouse put it for a moment first: frame-view.ts BrChaseLook.)
      yaw = chaseLook.step(yaw, carPose.yaw, Math.abs(carPose.speed) > 2, dtMs);
      vehicleChase(myChase, carPose, yaw, pitch, dtMs);
    } else if (body.phase === "plane" && plane.visible) {
      camera.position.set(
        plane.position.x - fx * 70,
        plane.position.y + 18 - fy * 70,
        plane.position.z - fz * 70,
      );
      camera.lookAt(plane.position);
    } else if (canopyFp) {
      // Hanging under the canopy: eye just below the risers, free look, a little bank.
      camera.position.set(px, py + 1.5, pz);
      camera.rotation.set(pitch + chutePitch, yaw, bank, "YXZ");
    } else if (airborne) {
      // Behind and above (owner's parachute spec §4): orbit the pilot with the mouse (it never
      // steers), the whole canopy and the ground below in view; pulled back while the canopy
      // opens, damped, never into the ground. The view's pitch is held between looking well
      // down and a little up, so the camera never sits inside the canopy.
      const opening = underCanopy ? Math.max(0, 1 - (now - myDeployAt) / (DEPLOY_S * 1000)) : 0;
      // Diving (owner, 2026-11-08): the camera rises behind and looks down the dive, a little
      // further back, its aim led ahead along the way the pilot and wing swing, so you see the
      // pilot, the whole wing out in front and the ground coming up.
      const diving = underCanopy ? Math.max(0, Math.min(1, mySwing.angle / DIVE_SWING)) : 0;
      const canopy = underCanopy ? 1 - opening : 0;
      airChase(myChase, px, py, pz, yaw, pitch, chuteHeading, opening, canopy, diving, bank, dtMs);
    } else {
      myChase.set = false;
      const seen = viewPose.body;
      // (Prone, prone.ts: down with the body, eased at both ends of the way.)
      const lie = seen.proneT ?? 0;
      const eyeUp = seen.crouched ? 0.95 : 1.6;
      const eyeTarget =
        seen.phase === "swim"
          ? SWIM_EYE
          : lie
            ? eyeUp + (PRONE.eye - eyeUp) * (lie * lie * (3 - 2 * lie))
            : eyeUp;
      // Into and out of the water the server moves the body between the bottom and the surface
      // in one step (drop.ts). The eyes do not jump with it: they keep their height in the world
      // at that moment and ease to the new stance from there.
      const swam = seen.phase === "swim";
      if (swam !== eyeSwam && now - eyeAt < 1000 && Math.abs(eyePy - py) < 2.5)
        eyeHeight = Math.max(-0.2, Math.min(2, eyeHeight + eyePy - py));
      eyeSwam = swam;
      eyePy = py;
      eyeAt = now;
      // As in 1v1 (CameraStance): the stance changes at 10 m/s, not in one frame.
      const eyeStep = Math.min(100, dtMs) * 0.01;
      eyeHeight += Math.max(-eyeStep, Math.min(eyeStep, eyeTarget - eyeHeight));
      const eyeH = eyeHeight;
      // Landing: a short knee bend (0.3 m, gone in 0.35 s), nothing that locks you in place.
      const dip = 0.3 * Math.max(0, 1 - (now - landedAt) / 350);
      // On a ladder the head leans back off the rungs (they are a hand's length from the face).
      const held =
        seen.phase === "ladder" && island ? ladders(island.hf)[seen.ladder?.id ?? 0] : null;
      const rungs = held?.rope ? null : held;
      ladderLean += ((rungs ? 0.2 : 0) - ladderLean) * (1 - Math.exp(-dtMs / 120));
      const out = rungs?.yaw ?? ladderLeanYaw;
      if (rungs) ladderLeanYaw = rungs.yaw;
      camera.position.set(
        px + Math.sin(out) * ladderLean,
        // (Swimming, the eyes ride the water with the stroke, as the head others see does.)
        py + eyeH - dip + (swimShow ? me.swimBob : 0),
        pz + Math.cos(out) * ladderLean,
      );
      const recoil = aimRecoil.sample(server, dtMs);
      camera.rotation.set(clampPitch(pitch + recoil.pitch), yaw + recoil.yaw, 0, "YXZ");
    }
    {
      // A change of your own view in the drop is eased, never cut: out of the plane (the
      // camera swings in from behind the plane to behind you while the canopy opens), the
      // touchdown (from behind you into your eyes) and the C key under the canopy.
      const kind = kit?.dead
        ? ""
        : flight.seat !== null
          ? "flight"
          : car
            ? ""
            : body.phase === "plane" && plane.visible
              ? "plane"
              : canopyFp
                ? "hang"
                : airborne
                  ? "air"
                  : "foot";
      if (kind !== ownView.kind) {
        const was = ownView.kind;
        const ms =
          !ownView.set || !kind || !was
            ? 0
            : (was === "plane" || was === "flight") && (kind === "air" || kind === "hang")
              ? OWN_VIEW_MS.exit
              : (was === "air" || was === "hang") && kind === "foot"
                ? OWN_VIEW_MS.land
                : (was === "air" && kind === "hang") || (was === "hang" && kind === "air")
                  ? OWN_VIEW_MS.eye
                  : 0;
        ownView.kind = kind;
        ownView.blend = ms ? 1 : 0;
        ownView.ms = ms || 1;
        if (ms) {
          // From where the camera would have been this frame (on at last frame's pace),
          // against your body as it is now: nothing steps, whatever the old view hung on
          // (the plane, the aircraft as predicted, your body).
          ownView.fromOffset.copy(ownView.pos).add(ownView.step).sub(shown);
          ownView.fromQuat.copy(ownView.quat);
        }
      }
      if (ownView.blend > 0) {
        ownView.blend = Math.max(0, ownView.blend - dtMs / ownView.ms);
        const k = ownView.blend * ownView.blend * (3 - 2 * ownView.blend);
        forward.copy(ownView.fromOffset).add(shown);
        camera.position.lerp(forward, k);
        camera.quaternion.slerp(ownView.fromQuat, k);
      }
      if (ownView.set && kind) ownView.step.copy(camera.position).sub(ownView.pos);
      else ownView.step.set(0, 0, 0);
      ownView.set = !!kind;
      ownView.pos.copy(camera.position);
      ownView.quat.copy(camera.quaternion);
    }
    if (zipBlend > 0 && !seatedMe()) {
      // The zip-line's elevated follow view (owner's spec §5): above and behind the rider, looking
      // down at them and the line ahead; the mouse orbits it (the ride never changes). Further
      // back with the speed, closer for the landing; pulled in where the ground or a structure
      // is in the way. Blended with the first-person view in and out (position and rotation).
      const k = zipBlend * zipBlend * (3 - 2 * zipBlend);
      zipFpPos.copy(camera.position);
      zipFpQ.copy(camera.quaternion);
      const fast = riding ? Math.max(0, Math.min(1, zipPoseMe.speed / myLine.cruise)) : 0;
      const ending = riding
        ? Math.max(0, Math.min(1, (myZipMs - (myLine.T.drop - 2500)) / 2500))
        : 1;
      const dist = 4.0 + 0.9 * fast - 0.6 * ending;
      const tilt = Math.max(0.12, Math.min(1.05, 0.5 - pitch * 0.7));
      // Pivot at the hanging rider's chest; a little off to the right of the line, so the cable
      // runs past the camera into the shot instead of across the lens.
      const pivotY = py + 1.6;
      const side = 0.95;
      let ox = Math.sin(yaw) * Math.cos(tilt) * dist + Math.cos(yaw) * side,
        oy = Math.sin(tilt) * dist,
        oz = Math.cos(yaw) * Math.cos(tilt) * dist - Math.sin(yaw) * side;
      for (let i = 0; i < 6; i++) {
        const cx = px + ox,
          cy = pivotY + oy,
          cz = pz + oz;
        if (
          cy > solid().hf.heightAt(cx, cz) + 0.8 &&
          !solid().blocked(cx, cy - 0.25, cz, 0.5, 0.25)
        )
          break;
        ox *= 0.78;
        oy *= 0.85;
        oz *= 0.78;
      }
      // The orbit's offset is damped (it starts at your eye: the view pulls out of your head).
      if (!zipCamSet) zipCam.set(0, 0.05, 0);
      zipCamSet = true;
      zipCam.lerp(forward.set(ox, oy, oz), 1 - Math.exp(-dtMs / 160));
      const cx = px + zipCam.x,
        cz = pz + zipCam.z;
      camera.position.set(cx, Math.max(pivotY + zipCam.y, solid().hf.heightAt(cx, cz) + 0.8), cz);
      // Down past the rider (in the lower middle, boots to the trolley in frame) to the line
      // ahead, so the valley and Pine Ridge fill the upper part of the view.
      camera.lookAt(px - Math.sin(yaw) * 3.5, py + 0.9, pz - Math.cos(yaw) * 3.5);
      // (Not slerpQuaternions(fp, camera.quaternion): it copies its first argument over the
      // second before reading it, so the follow view's rotation would be lost.)
      camera.position.lerpVectors(zipFpPos, camera.position, k);
      camera.quaternion.copy(zipFpQ.slerp(camera.quaternion, k));
    }
    if (ropeBlend > 0 && !seatedMe() && zipBlend === 0 && island) {
      // The climbing rope's orbit camera (owner's spec §4): one smooth third-person controller
      // round the climber. By default above and behind, out from the rock (3.2 m back, 2.3 m
      // up, looking down 35° at you, the rope and the face above); the mouse orbits it all the
      // way round (the sides, the front where the face leaves room) and from low behind
      // (looking up the rope) to high overhead (looking down past you to the slope below). It
      // never changes the climb. Where the rock is in the way the camera comes in, then rises
      // where the face lies back; never into the ground. Blended from and back to first person.
      const k = ropeBlend * ropeBlend * (3 - 2 * ropeBlend);
      ropeFpPos.copy(camera.position);
      ropeFpQ.copy(camera.quaternion);
      // Pivot at the chest: up the rope's line from the feet (or upright, stepping on or off).
      ropeUp.copy(me.root.quaternion);
      ropePivot.set(0, 1.25, 0.05).applyQuaternion(ropeUp).add(shown);
      // (No room at a height, the rock in front: higher, where the face lies back.)
      const tilt = Math.max(-0.3, Math.min(1.38, 0.62 - pitch * 0.9));
      orbitOffset(forward, ropePivot, yaw, tilt, 3.9, 1.2, 0.82, 6, 0.18, 1.38);
      // The offset is damped (from your eye on taking hold: the view pulls out of your head).
      if (!ropeCamSet) ropeCam.set(0, 0.35, 0);
      ropeCamSet = true;
      ropeCam.lerp(forward, 1 - Math.exp(-dtMs / 140));
      const cx = ropePivot.x + ropeCam.x,
        cz = ropePivot.z + ropeCam.z;
      camera.position.set(
        cx,
        Math.max(ropePivot.y + ropeCam.y, solid().hf.heightAt(cx, cz) + 0.6),
        cz,
      );
      // At the chest (a touch up the rope): the climber in the middle, the way up above.
      camera.lookAt(forward.set(0, 0.2, 0).applyQuaternion(ropeUp).add(ropePivot));
      camera.position.lerpVectors(ropeFpPos, camera.position, k);
      camera.quaternion.copy(ropeFpQ.slerp(camera.quaternion, k));
    }
    rappelRopes?.end();
    if (rappelBlend > 0 && !seatedMe() && island && myRappel.on) {
      // The rappel's camera: above you and out from the wall, looking down past you at the
      // wall below and the floor you are going to (2.4 m out, 3.1 m up by default). The mouse
      // orbits it (round to either side, lower behind you, or right overhead); it never
      // changes the descent. It follows each hop with a little give, comes in where a wall or
      // a neighbouring building is in the way, and blends from and back to your own eyes.
      const k = rappelBlend * rappelBlend * (3 - 2 * rappelBlend);
      ropeFpPos.copy(camera.position);
      ropeFpQ.copy(camera.quaternion);
      ropePivot.set(shown.x, shown.y + 1.15, shown.z);
      const tilt = Math.max(0.12, Math.min(1.42, 0.9 - pitch * 0.9));
      orbitOffset(forward, ropePivot, yaw, tilt, 3.9, 1.4, 0.84, 5, 0.16, 1.42);
      if (!rappelCamSet) {
        rappelCam.set(0, 0.45, 0);
        rappelLook.copy(ropePivot);
      }
      rappelCamSet = true;
      rappelCam.lerp(forward, 1 - Math.exp(-dtMs / 150));
      // The point looked at is the body itself, frame for frame, down the wall and along it
      // (as on the climbing rope: nothing trails). Only a hop's swing out from the wall is
      // eased, so the body is seen leaving the wall and meeting it and the view does not
      // bob in and out with it.
      const swingNow = ropePivot.x * myRappel.nx + ropePivot.z * myRappel.nz,
        swingWas = rappelLook.x * myRappel.nx + rappelLook.z * myRappel.nz;
      const held = (swingWas - swingNow) * Math.exp(-dtMs / 120);
      rappelLook.set(
        ropePivot.x + myRappel.nx * held,
        ropePivot.y,
        ropePivot.z + myRappel.nz * held,
      );
      const cx = rappelLook.x + rappelCam.x,
        cz = rappelLook.z + rappelCam.z;
      camera.position.set(
        cx,
        Math.max(rappelLook.y + rappelCam.y, solid().hf.heightAt(cx, cz) + 0.6),
        cz,
      );
      // Past the body, down the wall: you in the upper middle, the way down below you.
      camera.lookAt(forward.set(rappelLook.x, rappelLook.y - 0.55, rappelLook.z));
      camera.position.lerpVectors(ropeFpPos, camera.position, k);
      camera.quaternion.copy(ropeFpQ.slerp(camera.quaternion, k));
    }
    if (zipFx) {
      // Trolleys: one under each rider (yours and others'), and the parked one at Iron Peaks
      // unless someone there is holding it.
      zipRiders.length = 0;
      const parked = ZIPLINES.map(() => true);
      const add = (line: ZipLine, p: ZipPose, swing: number) => {
        if (p.stage === "reach" || p.stage === "pull") parked[line.id] = false;
        const along = (p.hx - line.start.x) * line.dir[0] + (p.hz - line.start.z) * line.dir[1];
        zipRiders.push({
          x: p.hx,
          y: p.hy + ZIPLINE.handleDrop,
          z: p.hz,
          u: Math.max(0, Math.min(1, along / line.span)),
          swing,
          line: line.id,
        });
      };
      if (riding) add(myLine, zipPoseMe, -zipSwing.angle * 0.6);
      for (const o of others)
        if (!o.occluded && o.phase === "zip") {
          const ms = othersZipMs(o.seat, o.pos.x, o.pos.z, now);
          const line = othersZipLine;
          line.pose(ms, zipLandYs[line.id] ?? zipLandY, zipPoseOther);
          add(line, zipPoseOther, 0);
        }
      if (zipSeen.size)
        for (const seat of zipSeen.keys())
          if (!others.some((o) => o.seat === seat && o.phase === "zip")) zipSeen.delete(seat);
      zipFx.update(zipRiders, parked);
    }
    if (ropeFx && island) {
      // The rope sways a little round whoever is on it (you and others in view).
      ropeClimbers.length = 0;
      if (roping) ropeClimbers.push({ x: shown.x, y: shown.y, z: shown.z });
      for (const o of others)
        // (Stepping on or off too: the rope eases out to them as they come near its line.)
        if (!o.occluded && o.phase === "ladder" && ropeClimbers.length < 4 && o.d < 150 * 150)
          ropeClimbers.push({ x: o.pos.x, y: o.pos.y, z: o.pos.z });
      ropeFx.update(ropeClimbers, now / 1000, camera.position);
    }
    // The lifts: the cab and its doors from your ride or where you stand (lift-renderer.ts).
    liftFx?.update(
      camera.position,
      // The ride as drawn this frame (the preview's copy, a partial step ahead): the cab moves
      // with the camera, not in 30 Hz steps under it.
      body.phase === "lift" && body.lift ? (viewPose.body.lift ?? body.lift) : null,
      // (Where you stand now: the prompt's copy is a frame old, and on the frame a ride ends it
      // would close the doors you are about to walk out of.)
      body.phase === "ground" && island
        ? (() => {
            const c = liftCall(lifts(island.hf), body.x, body.y, body.z);
            return c ? { id: c.lift.id, stop: c.stop } : null;
          })()
        : null,
      dtMs,
      // Your own cab is drawn under your feet as the view has them this frame.
      body.phase === "lift" ? py : null,
    );
    nadeFx.update(solid(), server, now, camera);
    torchFx?.update(now, camera);
    doorsFx?.update(dtMs, now, camera.position);
    const smoking: Array<[number, number, number, number]> = [];
    // The loot inside each landed crate (sent after the drop's fields).
    crateLoot.clear();
    for (const d of latest.drops ?? []) for (let k = 7; k < d.length; k++) crateLoot.add(d[k]!);
    loot?.hide(crateLoot);
    for (const d of latest.drops ?? []) {
      // Announced ahead (the warning): nothing in the sky until the crate's fall starts.
      if (server < d[4]!) continue;
      if (server >= d[5]! && !d[6]) smoking.push([d[1]!, d[3]!, d[2]!, d[5]!]);
      let c = crates.get(d[0]!);
      if (!c && crateTemplate) {
        const crate = crateTemplate.clone();
        const chuteObj = chuteTemplate ? chuteTemplate.clone() : null;
        scene.add(crate);
        if (chuteObj) scene.add(chuteObj);
        c = { crate, chute: chuteObj };
        crates.set(d[0]!, c);
      }
      if (!c) continue;
      const y = d[3]! + Math.max(0, ((d[5]! - server) / 1000) * AIRDROP.fallSpeed);
      c.crate.position.set(d[1]!, y, d[2]!);
      if (c.chute) {
        c.chute.visible = server < d[5]!;
        c.chute.position.set(d[1]!, y + 1.6, d[2]!);
      }
    }
    dropSmoke.update(smoking, server, camera.position);
    audio.engine(
      car && !car.destroyed && !kit?.dead ? car : null,
      Number(keys.has(binds.forward)) - Number(keys.has(binds.back)),
    );
    const z = zoneLive(server);
    wall.visible = !!z && z.r < 7000;
    if (z) {
      wall.position.set(z.x, 300, z.z);
      wall.scale.set(Math.max(0.5, z.r), 900, Math.max(0.5, z.r));
    }
    beam.visible = !!waypoint;
    if (waypoint) {
      // Thin up close, wider far away (always a few pixels on screen), 600 m tall.
      const d = Math.hypot(waypoint[0] - camera.position.x, waypoint[1] - camera.position.z);
      const w = Math.max(0.6, d * 0.004);
      const g = island.hf.heightAt(waypoint[0], waypoint[1]);
      beam.position.set(waypoint[0], g + 300, waypoint[1]);
      beam.scale.set(w, 600, w);
    }
    // Spare frame time builds the tactical map (a few ms a frame until done).
    if (!mapDone) buildMapSlice(performance.now() + 2);
    // Eliminated: see through the eyes of the player being watched, as in 5v5 (their pitch comes
    // with each snapshot and is eased between them); in a vehicle or the air, from behind.
    const watchSeat = kit?.dead ? latest.watch?.seat : undefined;
    const watched = watchSeat !== undefined ? others.find((o) => o.seat === watchSeat) : undefined;
    const pov = watched && watched.seat === povSeat ? watched : null;
    if (watchSeat === undefined) watchCam.set = false;
    else if (!watched || watched.phase === "dead" || watchHeld) {
      // Not drawn yet (the snapshot that named them is newer than the moment drawn), just
      // eliminated, or the ground round them not ready (WATCH_PREPARE_MS): the view stays
      // where it was instead of showing your own body for a moment.
      if (watchCam.set) {
        camera.position.copy(watchCam.pos);
        camera.quaternion.copy(watchCam.quat);
      }
    } else {
      const fresh = !watchCam.set || watchCam.seat !== watched.seat;
      // Their view's heading and pitch, as drawn at this moment of theirs: eased over a couple
      // of frames, so a turn does not change its speed in steps at each snapshot.
      const ease = fresh ? 1 : 1 - Math.exp(-Math.min(100, dtMs) / WATCH_VIEW_MS);
      watchCam.yaw +=
        Math.atan2(Math.sin(watched.yaw - watchCam.yaw), Math.cos(watched.yaw - watchCam.yaw)) *
        ease;
      watchCam.pitch += (watchPitchAt - watchCam.pitch) * ease;
      povPitch = watchCam.pitch;
      const driven = watched.vehicle >= 0 ? vehiclesFx?.pose(watched.vehicle) : undefined;
      const flown = watched.vehicle <= -2 ? plane3d : null;
      const flying = watched.phase === "freefall" || watched.phase === "parachute";
      const mode = pov ? "pov" : driven ? "car" : flown ? "plane" : flying ? "air" : "body";
      if (fresh || mode !== watchCam.mode) {
        // Another view of them (into a car, out of it, off the ground): eased from the last
        // one, both taken against their body. Another player: a cut.
        watchCam.blend = fresh ? 0 : 1;
        watchCam.fromOffset.copy(watchCam.pos).sub(watchAnchor);
        watchCam.fromQuat.copy(watchCam.quat);
        watchChase.set = false;
        if (fresh) flight.resetChase();
      }
      watchCam.seat = watched.seat;
      watchCam.mode = mode;
      watchCam.set = true;
      if (pov) {
        const povUp = 1.6 - (1.6 - 0.95) * pov.stance,
          povLie = pov.prone * pov.prone * (3 - 2 * pov.prone);
        const eyeH = pov.phase === "swim" ? SWIM_EYE : povUp + (PRONE.eye - povUp) * povLie;
        const bob =
          pov.phase === "swim" ? (actors.find((s) => s.seat === pov.seat)?.actor.swimBob ?? 0) : 0;
        camera.position.set(pov.pos.x, pov.pos.y + eyeH + bob, pov.pos.z);
        camera.rotation.set(watchCam.pitch, watchCam.yaw, 0, "YXZ");
        // How fast they move (the gun's walk and sprint), from where they were last frame.
        const sp = Math.hypot(pov.pos.x - povMoved.x, pov.pos.z - povMoved.z) / Math.max(1, dtMs);
        povMoved.speed += (sp * 1000 - povMoved.speed) * (1 - Math.exp(-Math.min(100, dtMs) / 120));
        povMoved.x = pov.pos.x;
        povMoved.z = pov.pos.z;
      } else if (driven) {
        // The driver's own view: the chase camera about the vehicle as it is drawn (it was a
        // fixed arm from the driver's row, drawn at another moment than the vehicle).
        vehicleChase(watchChase, driven, watchCam.yaw, watchCam.pitch, dtMs);
      } else if (flown) {
        const c = flight.chase(solid(), flown, dtMs);
        camera.position.set(c.x, c.y, c.z);
        camera.lookAt(c.lookX, c.lookY, c.lookZ);
      } else if (flying) {
        // As the flier sees it: behind and above, the canopy as it is drawn for them.
        const tr = chuteTrack.get(watched.seat);
        const under = watched.phase === "parachute" && tr?.flying;
        airChase(
          watchChase,
          watched.pos.x,
          watched.pos.y,
          watched.pos.z,
          watchCam.yaw,
          watchCam.pitch,
          under ? tr.h : watchCam.yaw,
          under ? Math.max(0, 1 - (now - tr.since) / (DEPLOY_S * 1000)) : 0,
          under ? Math.min(1, (now - tr.since) / (DEPLOY_S * 1000)) : 0,
          under ? Math.max(0, Math.min(1, tr.swing.angle / DIVE_SWING)) : 0,
          under ? tr.roll : 0,
          dtMs,
        );
      } else {
        // On a line or a rope (and anything else): the orbit their own view of it is (the
        // zip-line's, the climbing rope's, the rappel's: the same distances and tilts, drawn
        // in and raised where a wall is in the way by the same search), on their view's
        // heading. The offset is damped as theirs is, so a wall's edge passing behind them
        // slides the view in over a few frames instead of flicking it; on the rappel where
        // they are along the ground is eased a little too (a hop's swing out from the wall
        // and back; never on the zip-line, where 120 ms is 5 m of the ride).
        const { x, y, z } = watched.pos;
        const rappelling = watched.phase === "rappel",
          riding = watched.phase === "zip";
        const up = riding ? 1.6 : rappelling ? 1.15 : 1.25;
        const started = !watchChase.set;
        watchChase.set = true;
        if (started || !rappelling) watchPivot.set(x, y + up, z);
        else {
          const held = Math.exp(-dtMs / 120);
          watchPivot.set(x + (watchPivot.x - x) * held, y + up, z + (watchPivot.z - z) * held);
        }
        const p = watchCam.pitch;
        if (riding)
          orbitOffset(
            watchWant,
            watchPivot,
            watchCam.yaw,
            Math.max(0.12, Math.min(1.05, 0.5 - p * 0.7)),
            4.4,
            1.2,
            0.78,
            2,
            0.16,
            1.05,
          );
        else if (rappelling)
          orbitOffset(
            watchWant,
            watchPivot,
            watchCam.yaw,
            Math.max(0.12, Math.min(1.42, 0.9 - p * 0.9)),
            3.9,
            1.4,
            0.84,
            5,
            0.16,
            1.42,
          );
        else
          orbitOffset(
            watchWant,
            watchPivot,
            watchCam.yaw,
            Math.max(-0.3, Math.min(1.38, 0.62 - p * 0.9)),
            3.9,
            1.2,
            0.82,
            6,
            0.18,
            1.38,
          );
        if (started) watchOrbit.copy(watchWant);
        else watchOrbit.lerp(watchWant, 1 - Math.exp(-dtMs / 150));
        const cx = watchPivot.x + watchOrbit.x,
          cz = watchPivot.z + watchOrbit.z;
        camera.position.set(
          cx,
          Math.max(watchPivot.y + watchOrbit.y, solid().hf.heightAt(cx, cz) + 0.6),
          cz,
        );
        if (riding)
          // Down past the rider to the line ahead.
          camera.lookAt(
            watchPivot.x - Math.sin(watchCam.yaw) * 3.5,
            y + 0.9,
            watchPivot.z - Math.cos(watchCam.yaw) * 3.5,
          );
        else camera.lookAt(watchPivot.x, watchPivot.y + (rappelling ? -0.55 : 0.2), watchPivot.z);
      }
      if (watchCam.blend > 0) {
        watchCam.blend = Math.max(0, watchCam.blend - dtMs / WATCH_BLEND_MS);
        const k = watchCam.blend * watchCam.blend * (3 - 2 * watchCam.blend);
        forward.copy(watchCam.fromOffset).add(watched.pos);
        camera.position.lerp(forward, k);
        camera.quaternion.slerp(watchCam.fromQuat, k);
      }
      watchAnchor.copy(watched.pos);
      watchCam.pos.copy(camera.position);
      watchCam.quat.copy(camera.quaternion);
    }
    // First-person gun, aim and zoom (lowered while a grenade is in hand). Spectating in first
    // person: the watched player's gun, their aim and their reload.
    povGunNow =
      // (Swimming, the hands are busy: no gun in view, theirs or yours.)
      pov && pov.phase === "ground" && pov.gun >= 0
        ? povGunFor(pov.gun, pov.optic, pov.muzzle, pov.laser)
        : null;
    povKnife = !!pov && pov.gun < 0 && pov.phase === "ground";
    const gun = pov
      ? povGunNow
      : body.phase === "ground" && flight.seat === null && !nadeHand && !seatedMe()
        ? activeGun()
        : null;
    const reloadUntil = pov ? (latest.watch?.reload ?? 0) : (kit?.reloadUntil ?? 0);
    const aiming = pov
      ? !!gun && latest.watch?.aim === 1 && pov.phase === "ground"
      : !!gun &&
        aimHeld &&
        !inventoryOpen &&
        locked() &&
        body.phase === "ground" &&
        !kit?.heal &&
        !(kit?.reloadUntil && server < kit.reloadUntil) &&
        server >= (kit?.drawUntil ?? 0) &&
        // The AWP as in 1v1/5v5: a shot drops the scope while the bolt is worked; it comes back
        // afterwards if aim is still held (the server restarts the scope's settle the same way).
        !(
          !(ITEMS[gun.item] as WeaponDef).recoil &&
          now - lastShotAt < (ITEMS[gun.item] as WeaponDef).intervalMs
        );
    const reloadLeft = reloadUntil ? Math.max(0, reloadUntil - server) : 0;
    const gunDef = gun ? (ITEMS[gun.item] as WeaponDef) : null;
    // Against the reload's real length (the Quick Hands perk shortens it; against the full
    // length the clip started part-way through and jumped at the end).
    let reloadP = gunDef
      ? reloadProgress(
          reloadUntil,
          server,
          reloadLengthMs(gunDef.reloadMs, pov ? undefined : kit?.tablet),
        )
      : 0;
    // On the frame clock from the moment the reload is seen (owner, 2026-11-14: "the reload
    // animation is not smooth as 1v1/5v5", the AWP): against the estimated server clock the clip
    // started part-way in (the snapshot's age) and moved with every correction of the estimate.
    // Here it starts at its first pose when the reload shows (with its sound) and ends with the
    // server's reload, at an even pace in between.
    if (reloadP > 0 && reloadUntil) {
      if (reloadSeen.until !== reloadUntil) {
        reloadSeen.until = reloadUntil;
        reloadSeen.from = now;
        reloadSeen.to = now + Math.max(150, reloadUntil - server);
      }
      reloadP = Math.min(
        0.999,
        Math.max(0.001, (now - reloadSeen.from) / (reloadSeen.to - reloadSeen.from)),
      );
    } else reloadSeen.until = 0;
    // The SPAS-12, shell by shell: the server's stage picks the part of the clip (the start,
    // one shell's pass, the end), and the cues sound where the clip makes them.
    let shellsEmpty: boolean | null = null;
    if (gunDef?.shells && !pov) {
      reloadP = 0;
      if (kit?.shells && kit.reloadUntil) {
        const { stage } = kit.shells;
        const { ms, progress } = shellStage(
          gunDef.shells,
          kit.shells,
          kit.reloadUntil,
          server,
          kit.tablet,
        );
        reloadP = spas12ClipTime(stage, progress);
        shellsEmpty = shellReload.empty;
        if (shellReload.cueFor !== kit.reloadUntil) {
          const cue =
            stage === 1
              ? progress >= SPAS12_RELOAD.seatAt - SPAS12_CUE_LEAD_MS.shell / ms
                ? "shell"
                : null
              : stage === 2 && shellReload.empty
                ? progress >= SPAS12_RELOAD.boltHomeAt - SPAS12_CUE_LEAD_MS.bolt / ms
                  ? "bolt"
                  : null
                : null;
          if (cue) {
            shellReload.cueFor = kit.reloadUntil;
            audio.shellReload(cue);
          }
        }
      } else if (now - shellReload.brokenAt < gunDef.shells.breakMs) {
        reloadP = spas12ClipTime(2, (now - shellReload.brokenAt) / gunDef.shells.breakMs);
        shellsEmpty = false;
      }
    }
    faceLiftDoor(dtMs);
    // A grenade held to throw: its arc (yours, on foot).
    const holding =
      !pov && nadeHand && onFoot() && body.phase === "ground" ? nadeHands.holdKind : null;
    nadePreview.update(
      performance.now(),
      solid(),
      holding && kit && !kit.dead
        ? {
            eye: { x: body.x, y: body.y + eyeOver(body), z: body.z },
            yaw,
            pitch,
            kind: holding,
            range: perkOn(kit.tablet, "explosive-expert") ? PERK_EFFECT.throwRange : 1,
          }
        : null,
    );
    let scopeUp = false;
    // (Through a scope the trees change form at one distance, with no cross-fade:
    // vegetation-renderer.ts TREE_SNAP. Set again below while scoped.)
    TREE_SNAP.value = 0;
    if (viewmodel) {
      viewmodel.grenade(
        dtMs,
        !pov && nadeHand && body.phase === "ground" && flight.seat === null && !seatedMe()
          ? nadeHands.view(
              performance.now(),
              keys.has(binds.sprint)
                ? 2
                : [binds.forward, binds.left, binds.back, binds.right].some((k) => keys.has(k))
                  ? 1
                  : 0,
            )
          : { kind: "hidden" },
      );
      // Taking Painkillers (painkiller-anim.ts): your own use from the kit's, a watched player's
      // from when their row first showed it; on foot only (the use stops anywhere else).
      const pillsU = pov
        ? pillsShare(pov.seat, pov.pills > 0 && pov.phase === "ground", now)
        : body.phase === "ground" && flight.seat === null && !seatedMe()
          ? ownPillsShare(server)
          : null;
      viewmodel.painkillers(pillsU === null ? null : pillsU * PAINKILLER_SECONDS);
      viewmodel.setGun(gun);
      viewmodel.update(
        dtMs,
        now,
        pov
          ? {
              gun,
              aiming,
              reload: reloadP,
              empty: false,
              moving: povMoved.speed > 1,
              sprinting: povMoved.speed > 6.2,
              airborne: false,
              lookX: 0,
              lookY: 0,
              silenced: gun?.muzzle === "silencer",
              flash: !gun?.muzzle || !(ITEMS[gun.muzzle] as { hideFlash?: boolean }).hideFlash,
              knife: pov.gun < 0 && pov.phase === "ground",
              aimSway: 1,
              walking: pov.crouched,
              backward: false,
              strafe: 0,
              ...(pov.prone > 0
                ? {
                    prone: {
                      t: pov.prone,
                      phase: now / 560,
                      moving: Math.min(1, povMoved.speed / 0.5),
                    },
                  }
                : {}),
            }
          : {
              gun,
              aiming,
              reload: reloadP,
              empty: shellsEmpty ?? (!!gun && gun.mag - predictedShots <= 0),
              moving: [binds.forward, binds.left, binds.back, binds.right].some((k) => keys.has(k)),
              sprinting: sprintHeld(),
              airborne: !body.grounded,
              lookX,
              lookY,
              silenced: gun?.muzzle === "silencer",
              flash: !gun?.muzzle || !(ITEMS[gun.muzzle] as { hideFlash?: boolean }).hideFlash,
              knife: knifeDrawn() && body.phase === "ground",
              aimSway: perkOn(kit?.tablet, "steady-aim") ? PERK_EFFECT.aimSway : 1,
              walking: keys.has(binds.walk) || body.crouched,
              backward: keys.has(binds.back) && !keys.has(binds.forward),
              strafe: moveAxes(keys, binds).strafe,
              ...(viewPose.body.proneT
                ? {
                    prone: {
                      t: viewPose.body.proneT,
                      phase: myCrawl.phase,
                      moving: myCrawl.moving,
                    },
                  }
                : {}),
            },
      );
      lookX = lookY = 0;
      scopeUp = viewmodel.scopeView(gun);
      TREE_SNAP.value = scopeUp ? 1 : 0;
      easeZoom(dtMs / 1000);
      // A sniper's zoom clicks on a fitted scope's edges (as the AWP's in 1v1/5v5).
      const awpScope = scopeUp && !!gun && !(ITEMS[gun.item] as WeaponDef).recoil;
      if (awpScope !== awpScopeUp) {
        if (awpScope || awpScopeUp) audio.zoom(awpScope);
        awpScopeUp = awpScope;
      }
      const z = 1 + (currentZoom() - 1) * viewmodel.aim;
      // Driving, the view widens with the speed, eased (vehicle audit, 2026-12-08): it was read
      // from the prediction's last fixed step, so it moved in 30 Hz steps, and a crash (the
      // speed gone in one step) narrowed it by 4° in a frame: the whole picture jumped in at
      // the impact (the police car into a pickup: the car itself 26 px on screen). Now from
      // the speed as drawn this frame, eased over DRIVE_FOV_MS.
      if (car && carPose) {
        const want = 8 * Math.min(1, Math.abs(carPose.speed) / spec(car.kind).maxSpeed);
        driveFov += (want - driveFov) * (1 - Math.exp(-dtMs / DRIVE_FOV_MS));
      } else driveFov = 0;
      // Diving under the canopy: the view widens a little with the speed.
      const diveFov = car
        ? driveFov
        : body.phase === "parachute"
          ? // Diving, and a little with the canopy's own airspeed (owner, 2026-11-14: a glide
            // felt like standing still): up to 4° at a full glide.
            Math.max(
              7 * Math.max(0, Math.min(1, mySwing.angle / DIVE_SWING)),
              4 * Math.min(1, Math.hypot(body.vx, body.vz) / DROP.parachute.glideForward),
            )
          : // On the zip-line the view widens with the speed (blended in with the camera).
            zipRiding
            ? 9 * Math.max(0, Math.min(1, zipPoseMe.speed / myLine.cruise)) * zipBlend
            : 0;
      const fov =
        (2 * Math.atan(Math.tan(((BASE_FOV + diveFov) * Math.PI) / 360) / z) * 180) / Math.PI;
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
    }
    // Loot and the pickup prompt.
    if (loot) {
      eye.copy(camera.position);
      loot.update(eye);
      prompt = null;
      if (car) {
        prompt = {
          kind: "exit",
          id: car.id,
          name: spec(car.kind).name,
          rarity: "",
          color: "#9fbf7a",
          detail: "Exit",
        };
      }
      // The aircraft's door (aircraft-world.ts nearDoor): board it, pilot's seat first.
      const seatFree =
        !prompt && onFoot() && body.phase === "ground" && !kit?.dead && flight.hasShown
          ? boardable(flight.shown, body.x, body.y, body.z)
          : null;
      if (seatFree)
        prompt = {
          kind: "board",
          id: -2,
          name: "Cessna 172SP",
          rarity: "",
          color: "#9fbf7a",
          detail:
            seatFree === "full"
              ? "Both seats taken"
              : seatFree === "pilot"
                ? "Fly · pilot's seat"
                : "Ride · passenger's seat",
        };
      else if (!prompt && onFoot() && !kit?.dead && vehiclesFx) {
        for (const r of vehiclesFx.rows()) {
          const k = kindOfRow(r);
          if (r[12] === 1 || r[11]! >= 0) continue;
          const d = vehicleGap({ x: r[2]!, z: r[4]!, yaw: r[5]!, kind: k }, body.x, body.z);
          if (d > VEHICLES.enterReach || Math.abs(r[3]! - body.y) > 2) continue;
          prompt = {
            kind: "enter",
            id: r[0]!,
            name: spec(k).name,
            rarity: "",
            color: "#9fbf7a",
            detail: `${k === "bike" ? "Ride" : "Enter"} · health ${Math.round((r[9]! / r[10]!) * 100)} %`,
          };
          break;
        }
      }
      // In a lift's cab or at its door on the landing (lifts.ts liftCall): E takes the express
      // to its other end; on a lift with more stops, the floor button in the crosshair.
      const cab =
        !prompt && body.phase === "ground" && !kit?.dead && island
          ? liftCall(lifts(island.hf), body.x, body.y, body.z)
          : null;
      if (cab) {
        camera.getWorldDirection(forward);
        const aimed =
          cab.lift.stops.length > 2
            ? buttonAt(cab.lift, cab.stop, eye.x, eye.y, eye.z, forward.x, forward.y, forward.z)
            : -1;
        const to = liftTarget(cab.lift, cab.stop, aimed);
        const name = (i: number) => {
          const l = stopLabel(cab.lift, i);
          return l === "L" ? "Lobby" : l === "R" ? "Roof" : `Floor ${l}`;
        };
        prompt = {
          kind: "lift",
          id: to,
          name: to >= 0 ? `Lift to ${name(to).toLowerCase()}` : "Lift",
          rarity: "",
          color: "#c8a46a",
          detail:
            to < 0
              ? `You are on ${name(cab.stop).toLowerCase()} · look at a floor button`
              : `${to > cab.stop ? "Up" : "Down"} ${Math.abs(cab.lift.stops[to]! - cab.lift.stops[cab.stop]!).toFixed(0)} m`,
        };
      }
      // At a ladder's foot or its top exit (on the deck, nearer it than the zip-line's handle).
      const rung =
        !prompt && body.phase === "ground" && !kit?.dead && island
          ? ladderReachable(island.hf, body.x, body.y, body.z)
          : null;
      const zipHere =
        body.phase === "ground" && !kit?.dead ? zipLineAt(body.x, body.y, body.z) : null;
      if (
        rung &&
        (rung.end === "bottom" ||
          !zipHere ||
          Math.hypot(body.x - rung.ladder.exit.x, body.z - rung.ladder.exit.z) <
            Math.hypot(body.x - zipHere.stand.x, body.z - zipHere.stand.z))
      )
        prompt = rung.ladder.rope
          ? {
              kind: "ladder",
              id: rung.ladder.id,
              name: "Climbing Rope",
              rarity: "",
              color: "#d0582c",
              detail:
                rung.end === "mid"
                  ? `Take hold · ${Math.round(ladderHeight(rung.ladder) - (rung.s ?? 0))} m to the summit`
                  : `${rung.end === "bottom" ? "Up the face to the summit" : "Down the face"} · ${Math.round(ladderHeight(rung.ladder))} m`,
            }
          : {
              kind: "ladder",
              id: rung.ladder.id,
              name: "Ladder",
              rarity: "",
              color: "#c9ccd1",
              detail: `${rung.end === "bottom" ? "Up to the deck" : "Down to the ground"} · ${Math.round(ladderHeight(rung.ladder))} m`,
            };
      // By a zip-line's handle (the Iron Peaks watchtower's deck, the broadcast tower's platform).
      if (!prompt && zipHere)
        prompt = {
          kind: "zip",
          id: zipHere.id,
          name: "Zip-Line",
          rarity: "",
          color: "#d9b44a",
          detail: `${zipHere.id === 0 ? "To Pine Ridge" : "To the Iron Peaks watchtower"} · ${Math.round(zipHere.length)} m · ${Math.round(zipHere.T.done / 1000)} s`,
        };
      // A landed supply crate with loot left in it, within reach of what is inside (its
      // middle) and in front: E opens it (the inventory, listing its contents).
      if (!prompt && onFoot() && !kit?.dead) {
        camera.getWorldDirection(forward);
        for (const d of latest?.drops ?? []) {
          if (d.length <= 7) continue;
          const first = loot.items.get(d[7]!);
          if (!first) continue;
          const dx = first.x - eye.x,
            dy = first.y + 0.15 - eye.y,
            dz = first.z - eye.z;
          const dist = Math.hypot(dx, dy, dz);
          if (dist > INVENTORY.reachM) continue;
          // In front, or the crate at your feet (it is 2 m long: aim anywhere along it).
          const flat = Math.hypot(dx, dz);
          const facing = (dx * forward.x + dz * forward.z) / Math.max(1e-6, flat);
          if (flat > 0.9 && facing < 0.3) continue;
          const n = d.length - 7;
          prompt = {
            kind: "crate",
            id: d[0]!,
            name: "Supply crate",
            rarity: "",
            color: "#d9b44a",
            detail: `${n} item${n === 1 ? "" : "s"} inside`,
          };
          break;
        }
      }
      if (!prompt && onFoot() && !kit?.dead) {
        camera.getWorldDirection(forward);
        const item = loot.target(eye, forward, INVENTORY.reachM, solid());
        if (item) {
          const d = ITEMS[item.item];
          prompt = {
            id: item.id,
            name: d.name,
            // Name only: no rarity word or colour (owner, 2026-11-29: "Remove the "rare and
            // blue color" when looting items … only name of the item").
            rarity: "",
            color: "",
            detail: detailOf(item),
          };
        }
      }
      // A door in the crosshair within reach (not through a wall): open or close it.
      if (!prompt && onFoot() && !kit?.dead && island) {
        camera.getWorldDirection(forward);
        const set = island.island.doors;
        const hit = rayDoor(
          set,
          doorOpen,
          eye.x,
          eye.y,
          eye.z,
          forward.x,
          forward.y,
          forward.z,
          DOOR_REACH,
          true,
        );
        const wall = island.island.solid.raycast(
          eye.x,
          eye.y,
          eye.z,
          forward.x,
          forward.y,
          forward.z,
          DOOR_REACH,
        );
        if (hit && (!wall || wall.distance > hit.distance - 0.05)) {
          const open = doorOpen[hit.id] === 1;
          prompt = {
            kind: "door",
            id: hit.id,
            name: open ? "Close door" : "Open door",
            rarity: "",
            color: "#d8c9a8",
            detail: "Door",
          };
        }
      }
    }
    // At a roof's edge with a wall under it (rappel.ts rappelSite, the server's own check): a
    // rope down it. Asked five times a second, standing still on a roof.
    if (now - rappelAsked > 200) {
      rappelAsked = now;
      const can = !!island && body.phase === "ground" && body.grounded && !seatedMe() && !kit?.dead;
      // (Not asked again where nothing has changed: standing at an edge costs nothing.)
      if (!can) {
        rappelHere = null;
        rappelAskedAt[0] = NaN;
      } else if (
        !(Math.abs(body.x - rappelAskedAt[0]) <= 0.04) ||
        Math.abs(body.y - rappelAskedAt[1]) > 0.04 ||
        Math.abs(body.z - rappelAskedAt[2]) > 0.04 ||
        Math.abs(yaw - rappelAskedAt[3]) > 0.04
      ) {
        rappelAskedAt[0] = body.x;
        rappelAskedAt[1] = body.y;
        rappelAskedAt[2] = body.z;
        rappelAskedAt[3] = yaw;
        rappelHere = rappelSite(solid(), body.x, body.y, body.z, yaw, undefined, true);
      }
    }
    if (loot && !prompt && rappelHere && body.phase === "ground" && !seatedMe() && !kit?.dead)
      prompt = {
        kind: "rappel",
        id: 0,
        name: "Rope",
        rarity: "",
        color: "#b9c4cc",
        detail: `Down the wall to the ground · ${Math.round(rappelDrop(rappelHere))} m`,
      };
    // The camera is the listener (first person, the vehicle's chase camera, spectating, the
    // parachute): its place and the way it looks, pitch included.
    camera.getWorldDirection(listenAt);
    audio.setListener(
      camera.position.x,
      camera.position.y,
      camera.position.z,
      yaw,
      listenAt.x,
      listenAt.y,
      listenAt.z,
    );
    // Others' engines (yours is your own sound), from the vehicles as drawn.
    if (vehiclesFx)
      audio.engines(engineSources, vehiclesFx.audible(engineSources, car?.id ?? -1), dtMs);
    // Your own steps by your pace: crouched and walking quiet, a sprint the loudest.
    const myStride = strides.advance(
      mySeat,
      body.x,
      body.y,
      body.z,
      body.phase === "ground" && body.grounded && !seatedMe() && !kit?.dead,
      false,
      now,
    );
    if (myStride)
      audio.step(
        island.footstepSurface(body.x, body.y, body.z),
        null,
        keys.has(binds.walk) || !!kit?.heal ? "walk" : stepPace(myStride, body.crouched),
      );
    // On a ladder: a metal step on every rung passed (yours from the climb, others' from where
    // their row puts them).
    // On the climbing rope: a boot on the rock at each foot's step up the face (twice a cycle
    // of the clip), on the face's own surface sound.
    const rungStep = (
      key: number,
      s: number | null,
      at: [number, number, number] | null,
      rope: boolean,
    ) => {
      const i = s === null ? null : Math.floor(s / (rope ? ROPE_CLIMB.cycle / 2 : LADDER.rung));
      const was = rungSeen.get(key);
      if (i === null) {
        rungSeen.delete(key);
        ropeGrabAt.delete(key);
      } else {
        rungSeen.set(key, i);
        if (rope && (was === undefined || was !== i)) {
          // A hand closes on the rope here (taking hold, and at each change of hands): the
          // owner's grab and creak, quieter on a slow climb; and from the second on, the
          // opposite boot stepping onto the rock with it.
          const last = ropeGrabAt.get(key);
          // (Not twice for one grab: a climber stopped right at a change of hands.)
          if (last !== undefined && now - last < 150) return;
          ropeGrabAt.set(key, now);
          const pace = last ? ROPE_CLIMB.cycle / 2 / ((now - last) / 1000) / ROPE.speed : 1;
          audio.ropeGrab(at, pace);
          if (was !== undefined) {
            const [x, y, z] = at ?? [body.x, body.y, body.z];
            audio.step(island!.footstepSurface(x, y, z), at);
          }
        } else if (!rope && was !== undefined && was !== i) audio.ladderStep(at);
      }
    };
    rungStep(
      -1,
      body.phase === "ladder" && body.ladder?.stage === "climb" ? body.ladder.s : null,
      null,
      onRope(),
    );
    for (const o of others) {
      if (o.phase !== "ladder" || o.d > 36 * 36) {
        if (rungSeen.has(o.seat)) rungSeen.delete(o.seat);
        continue;
      }
      const c = climbAt(island.hf, o.pos.x, o.pos.y, o.pos.z);
      rungStep(o.seat, c?.s ?? null, [o.pos.x, o.pos.y, o.pos.z], !!c?.ladder.rope);
    }
    // On a rappel: the rope taken at the edge, the boots on the wall, the rope running through
    // the device in each hop (the owner's recording), the boots meeting the wall again, and
    // the floor. Yours from your own descent, others' at them from their rows.
    rappelSound(-1, myRopeHeard(), null, body.y);
    for (const o of others) {
      if (!o.rappel || o.d > 38 * 38) {
        if (rappelHeard.has(o.seat)) rappelHeard.delete(o.seat);
        continue;
      }
      rappelAtBuf[0] = o.pos.x;
      rappelAtBuf[1] = o.pos.y;
      rappelAtBuf[2] = o.pos.z;
      rappelSound(o.seat, o.rappel, rappelAtBuf, o.pos.y);
    }
    // Others' steps by their pace (spatial-audio.ts STEP_PACE: crouched to 9 m, walking 16,
    // running 32, sprinting 42), from their rows: the server sends everyone within 45 m.
    for (const o of others) {
      const reach = o.soft ? PERK_EFFECT.stepRadius : 1;
      if (o.d > (STEP_RANGE_MAX * reach) ** 2) continue;
      const grounded =
        o.phase === "ground" &&
        Math.abs(o.pos.y - solid().supportAt(o.pos.x, o.pos.z, 0.35, o.pos.y + 0.15)) < 0.15;
      const stride = strides.advance(o.seat, o.pos.x, o.pos.y, o.pos.z, grounded, false, now);
      if (stride)
        audio.step(
          island.footstepSurface(o.pos.x, o.pos.y, o.pos.z),
          [o.pos.x, o.pos.y, o.pos.z],
          stepPace(stride, o.crouched),
          reach,
        );
    }
    renderer.getDrawingBufferSize(drawSize);
    setGroundFootprint(camera, drawSize.x, drawSize.y);
    const { selectMs } = island.update(camera);
    // The windows of the buildings that just changed LOD, in this frame (pane-renderer.ts),
    // and their doors' linings (door-renderer.ts).
    paneFx?.follow();
    doorsFx?.follow();
    applyMineView();
    // Vehicles: the full model near, the far model beyond, for the camera as it is now.
    vehiclesFx?.present(camera, car?.id ?? -1, BASE_FOV);
    island.warm(renderer);
    skins.step();
    updateSceneRoots(scene, island.root);
    gunBatch.update();
    // Your own damage feedback, turned to the camera as it is this frame; none while
    // eliminated (watching another player) or before there is a kit.
    camera.getWorldDirection(lookDir);
    damageFx.update(
      now,
      camera.position.x,
      camera.position.z,
      lookDir.x,
      lookDir.z,
      kit && !kit.dead ? kit.hp / 100 : null,
    );
    pillsSounds(pov, pov ? pillsShare(pov.seat, pov.pills > 0, now) : ownPillsShare(server), now);
    const laserT0 = performance.now();
    drawLasers(pov);
    laserCost.ms += performance.now() - laserT0;
    laserCost.frames++;
    // Aloft: in the drop plane, falling, under the canopy, or flying the airfield's aircraft.
    const inTheAir =
      body.phase === "plane" ||
      body.phase === "freefall" ||
      body.phase === "parachute" ||
      flight.seat !== null;
    if (movers) {
      // What moves on its own this frame, for the edge hold (mover-mask.ts): the players as
      // they are drawn (the nearest first), a canopy over each flier, the vehicles driven or
      // rolling, the grenades thrown, the aircraft and the drop plane, a crate under its
      // parachute. (None nearer than the pass reaches: there every pixel is as drawn.)
      movers.begin(camera.position, inTheAir ? STEADY.near : STEADY.foot.near);
      markPlayers(movers, others, now, deathAt);
      vehiclesFx?.movers(movers.add);
      nadeFx.movers(movers.add);
      if (plane3d) movers.add(plane3d.x, plane3d.y + 1.2, plane3d.z, 13, 5, 13);
      // (The drop plane: 40 m across the wings, 29 m long, 12 m to the fin's tip.)
      if (plane.visible)
        movers.add(
          plane.position.x,
          plane.position.y,
          plane.position.z,
          44,
          16,
          34,
          plane.rotation.y,
        );
      for (const d of latest.drops ?? []) {
        if (server < d[4]! || server >= d[5]!) continue;
        const y = d[3]! + ((d[5]! - server) / 1000) * AIRDROP.fallSpeed;
        movers.add(d[1]!, y + 4.5, d[2]!, 9, 13, 9);
      }
      movers.end();
    }
    gpu.begin();
    renderer.render(scene, camera);
    // The scene pass's counts (the viewmodel, portrait and present passes reset renderer.info).
    const sceneCalls = renderer.info.render.calls,
      sceneTriangles = renderer.info.render.triangles;
    drawn.calls = sceneCalls;
    drawn.triangles = sceneTriangles;
    sharpenScene();
    // Spectating in first person: the watched player's gun, on foot and not scoped.
    const gunHidden =
      povGunNow || (povSeat >= 0 && povKnife)
        ? scopeUp || inventoryOpen
        : !onFoot() || seatedMe() || scopeUp || inventoryOpen || !!kit?.dead || rappelBlend > 0.05;
    // The steadying, on the scene alone: the gun pass clears the depth it reads.
    sceneTarget?.steady(steadyArgs(inTheAir, dtMs));
    const gunDrawn = viewmodel?.render(camera, gunHidden) ?? false;
    sceneTarget?.present(sharpenPresent(), null, gunDrawn);
    // The inventory's picture of you: re-drawn when what you wear or hold changes (and, for a
    // few seconds after opening, while late models such as worn gear finish loading).
    if (inventoryOpen && figure && kit) {
      const { gear, gun } = figureState(kit);
      const key = `${gear}|${gun?.item ?? "-"}|${gun?.optic ?? "-"}|${gun?.muzzle ?? "-"}|${gun?.laser ?? "-"}|${gun?.skin ?? 0}|${!!attachmentParts}|${gearModelsReady()}`;
      if (!figureOpenedAt) figureOpenedAt = now;
      const settling =
        now - figureOpenedAt < 4000 && Math.floor((now - figureOpenedAt) / 1000) !== figureSecond;
      if (key !== figureKey || settling) {
        figureKey = key;
        figureSecond = Math.floor((now - figureOpenedAt) / 1000);
        poseFigure(
          gear,
          gun?.item ?? "none",
          gun?.optic ?? null,
          gun?.muzzle ?? null,
          gun?.laser ?? null,
          gun?.skin ?? 0,
        );
        void figure.render().then((url) => {
          if (!url) return;
          // (Pictures finish in the order asked: operator-figure renders one at a time.)
          if (disposed) return URL.revokeObjectURL(url);
          if (figureUrl?.startsWith("blob:")) URL.revokeObjectURL(figureUrl);
          figureUrl = url;
        });
      }
    } else figureOpenedAt = 0;
    audio.captain(
      scenePresented &&
        plane.visible &&
        body.phase === "plane" &&
        !kit?.dead &&
        document.visibilityState === "visible",
    );
    gpu.end();
    pacer.drawn(now, performance.now() - frameBegan, gpu.supported ? gpu.last : null);
    overlay.frame({
      frameMs: dtMs,
      simMs: selectMs,
      gpuMs: gpu.last,
      calls: sceneCalls,
      triangles: sceneTriangles,
      entities: visible,
      pixelRatio: renderer.getPixelRatio(),
      rows: [
        ...tierRows,
        [
          "Auto quality",
          `${budget.scale >= 1 ? "full sharpness" : `sharpness lowered to ${Math.round(budget.scale * 100)} %`}${budget.reason ? ` (${budget.reason})` : ""}`,
        ],
        ["Ground detail", groundLite ? "reduced" : "full"],
        [
          "Mouse",
          looker.rate
            ? `${Math.round(looker.rate)} Hz, on screen ${looker.lag.toFixed(0)} ms after you move`
            : "not moved yet",
        ],
        ["Frame pacing", pacer.enabled ? pacer.reason || "every screen refresh" : "off"],
        [
          "Input delay",
          Number.isFinite(inputLag.ms)
            ? `${Math.round(inputLag.ms)} ms from your key to the server`
            : "not measured yet",
        ],
        ["Pull-backs", correctionsRow(now)],
      ],
    });
    if (now - lastHud > 66 && hudListener) {
      lastHud = now;
      const groundY = island.hf.heightAt(body.x, body.z);
      const countdown =
        latest.phase === "starting"
          ? Math.max(0, (latest.phaseAt - server) / 1000)
          : latest.phase === "plane" && body.phase === "plane"
            ? Math.max(
                0,
                ((planeMs < DROP.jumpOpensMs ? DROP.jumpOpensMs : routeMs(route)) - planeMs) / 1000,
              )
            : null;
      const pk = kit?.heal?.item === "painkillers";
      const heal = kit?.heal
        ? {
            item: pk ? "Taking Painkillers…" : ITEMS[kit.heal.item as ItemId].name,
            progress:
              1 - Math.max(0, kit.heal.until - server) / ITEMS[kit.heal.item as "bandage"].useMs,
            left: Math.max(0, kit.heal.until - server) / 1000,
            ...(pk ? { icon: "painkillers", cancel: keyLabel(binds.cancel) } : {}),
          }
        : null;
      // A dose working: what is left of it, and a short pulse on the health bar as a tick lands.
      const dose = kit?.regen ? regenOf(kit.regen.item as ItemId) : null;
      const regen =
        kit && !kit.dead && kit.regen && dose
          ? {
              left: Math.max(0, (kit.regen.from + dose.ticks * dose.everyMs - server) / 1000),
              pulse: now - regenPulseAt < 450,
            }
          : null;
      const optic = gun?.optic ? (ITEMS[gun.optic] as OpticDef) : null;
      hudListener({
        phase: latest.phase,
        myPhase: body.phase,
        onRope: onRope(),
        zipLine: body.zip?.id ?? 0,
        lift: (() => {
          const st = body.lift;
          const l = st && island ? lifts(island.hf)[st.id] : null;
          if (!st || !l || body.phase !== "lift") return null;
          return { at: floorPassing(l, body.y), to: stopLabel(l, st.to), up: st.to > st.from };
        })(),
        canopy:
          body.phase === "parachute"
            ? {
                agl: Math.max(0, Math.round(body.y - solid().hf.heightAt(body.x, body.z))),
                kmh: Math.round(Math.hypot(body.vx, body.vz, body.velocityY) * 3.6),
              }
            : null,
        countdown,
        jumpOpen: latest.phase === "plane" && planeMs >= DROP.jumpOpensMs,
        humans: latest.humans ?? null,
        altitude: body.y,
        agl: body.y - groundY,
        speedKmh: Math.hypot(body.vx, body.vz, body.velocityY) * 3.6,
        kit,
        mag: gun ? Math.max(0, gun.mag - predictedShots) : null,
        aim: viewmodel?.aim ?? 0,
        scope:
          scopeUp && gun
            ? {
                zoom: currentZoom(),
                reticle: optic ? optic.reticle : "awp",
              }
            : null,
        // (Between two shells the stage's time is up for a frame or two before the next one
        // arrives: still reloading.)
        reload:
          reloadLeft > 0 || (gunDef?.shells && kit?.shells && kit.reloadUntil)
            ? { progress: reloadP, left: reloadLeft / 1000 }
            : null,
        heal,
        regen,
        prompt,
        onFoot: onFoot() && !kit?.dead,
        laser: !!activeGun()?.laser && !laserOff(),
        nade: nadeHand,
        alive: latest.alive ?? null,
        zone: (() => {
          const zl = zoneLive(server);
          return zl
            ? {
                ...zl,
                left: zl.until !== null ? Math.max(0, (zl.until - server) / 1000) : null,
                outside:
                  (zl.r <= 0 || Math.hypot(body.x - zl.x, body.z - zl.z) > zl.r) &&
                  body.phase !== "plane",
              }
            : null;
        })(),
        waypoint: waypoint
          ? {
              dist: Math.hypot(waypoint[0] - body.x, waypoint[1] - body.z),
              // Bearing relative to the view (0 ahead, clockwise positive), radians.
              angle: (() => {
                const a =
                  Math.atan2(waypoint[0] - body.x, -(waypoint[1] - body.z)) -
                  Math.atan2(-Math.sin(yaw), Math.cos(yaw));
                return Math.atan2(Math.sin(a), Math.cos(a));
              })(),
            }
          : null,
        nearby: inventoryOpen && loot && onFoot() && !kit?.dead ? nearbyLoot() : [],
        heading:
          ((Math.atan2(-Math.sin(yaw), Math.cos(yaw)) % (2 * Math.PI)) + 2 * Math.PI) %
          (2 * Math.PI),
        me: { x: body.x, z: body.z, yaw },
        watch: latest.watch ?? null,
        placed: latest.placed ?? null,
        result: latest.result ?? null,
        drops: (latest.drops ?? [])
          .filter((d) => server >= d[4]!)
          .map((d) => ({ x: d[1]!, z: d[2]!, falling: server < d[5]! })),
        airdrop: (() => {
          // The newest drop that is coming, falling or landed in the last few seconds.
          for (const d of [...(latest.drops ?? [])].reverse()) {
            const stage =
              server < d[4]!
                ? "incoming"
                : server < d[5]!
                  ? "falling"
                  : server < d[5]! + 6000
                    ? "landed"
                    : null;
            if (!stage) continue;
            return {
              stage,
              seconds: Math.max(
                0,
                Math.ceil(((stage === "incoming" ? d[4]! : d[5]!) - server) / 1000),
              ),
              progress:
                stage === "incoming"
                  ? Math.min(1, Math.max(0, 1 - (d[4]! - server) / AIRDROP.warnMs))
                  : stage === "falling"
                    ? Math.min(1, Math.max(0, (server - d[4]!) / Math.max(1, d[5]! - d[4]!)))
                    : 1,
              grid: gridRefAt(d[1]!, d[2]!),
              dist: Math.hypot(d[1]! - body.x, d[2]! - body.z),
            } as const;
          }
          return null;
        })(),
        flight:
          flight.seat !== null && flight.hasShown && !kit?.dead
            ? flightHud(solid(), flight.shown, flight.seat, flight.camera)
            : null,
        vehicle: car
          ? {
              name: spec(car.kind).name,
              kmh: Math.abs(car.speed) * 3.6,
              top: spec(car.kind).maxSpeed * 3.6,
              id: car.id,
              health: car.health,
              max: car.maxHealth,
              bike: spec(car.kind).bike,
              flats: [1, 2, 4, 8].filter((b) => (car!.flat ?? 0) & b).length,
            }
          : null,
      });
    }
  }
  requestAnimationFrame(frame);

  return {
    ready,
    mapImage: () => mapUrl,
    operatorFigure: () => figureUrl,
    minimapLayer: vehicleMarkers.attach,
    tacticalMap() {
      if (!mapBuild) return null;
      // Opened before it finished: finish now (one short stall, only that once).
      if (!mapDone) buildMapSlice(Infinity);
      return mapBuild.canvas;
    },
    mapState() {
      const server = serverClock();
      const z = zoneLive(server);
      return {
        me: { x: body.x, z: body.z, yaw, phase: body.phase },
        zone: z
          ? {
              x: z.x,
              z: z.z,
              r: z.r,
              nx: z.nx,
              nz: z.nz,
              nr: z.nr,
              phase: z.phase,
              of: z.of,
              shrinking: z.shrinking,
              left: z.until !== null ? Math.max(0, (z.until - server) / 1000) : null,
            }
          : null,
        plane: latest?.phase === "plane" && route ? { a: route.a, b: route.b } : null,
        drops: (latest?.drops ?? [])
          .filter((d) => server >= d[4]!)
          .map((d) => ({ x: d[1]!, z: d[2]!, falling: server < d[5]! })),
        vehicles: vehicleMarkers.live,
        waypoint,
        mine: (() => {
          const m = island ? solid().mine : null;
          if (!m || body.y > solid().hf.heightAt(body.x, body.z)) return null;
          return inVoid(m, body.x, body.y + 0.3, body.z) ? { level: body.y < 120 ? 1 : 2 } : null;
        })(),
      };
    },
    setWaypoint(p) {
      waypoint = p;
    },
    relock() {
      if (!disposed && !kit?.dead) void capturePointer(renderer.domElement).catch(() => {});
    },
    snapshot,
    fast(combat) {
      // The next view leaves these out for this connection (BrSeatSync.early).
      if (latest) onCombat({ combat } as BrView, performance.now());
    },
    setSender(fn) {
      send = fn;
    },
    onHud(listener) {
      hudListener = listener;
    },
    onFeed(listener) {
      feedListener = listener;
    },
    onOpenCrate(listener) {
      openCrateListener = listener;
    },
    onGraphics(listener) {
      graphicsListener = listener;
    },
    setSensitivity(value) {
      sensitivity = value;
    },
    setBinds(next) {
      flight.holdPitch(false);
      binds = { ...next };
      keys.clear();
      edges.clear();
    },
    setViewDistance(metres) {
      const next = viewParams(metres);
      if (JSON.stringify(next) === JSON.stringify(view)) return;
      view = next;
      const fog = scene.fog as THREE.Fog;
      fog.near = view.fog[0];
      fog.far = view.fog[1];
      camera.far = view.far;
      camera.updateProjectionMatrix();
      applyGroundRange();
      clearTimeout(viewTimer);
      viewTimer = setTimeout(() => island?.setViewDistance(view.trees, view.detail), 200);
    },
    setVolume(value) {
      audio.setVolume(value);
    },
    setSoundMix(mix) {
      audio.setMix(mix);
    },
    setMuted(muted) {
      audio.setMuted(muted);
    },
    setScenePresented(presented) {
      scenePresented = presented;
    },
    setOwnSkin(skin) {
      me.setSkin(skin);
      figureActor.setSkin(skin);
      setFirstPersonSkin(skin);
    },
    setOwnKnife(skin) {
      ownKnife = isWeaponSkinId(skin) && WEAPON_SKINS[skin].gun === "karambit" ? skin : null;
      viewmodel?.setKnifeSkin(ownKnife);
      figureKey = "";
      // Downloaded during the flight, not when the knife first comes out.
      if (ownKnife) preloadWeaponSkin(ownKnife, "firstPerson");
    },
    setOwnWeaponSkins(skins) {
      const out: Partial<Record<SkinnableGun, WeaponSkinId>> = {};
      if (skins && typeof skins === "object")
        for (const id of Object.values(skins as Record<string, unknown>))
          if (isWeaponSkinId(id) && WEAPON_SKINS[id].gun !== "karambit")
            out[WEAPON_SKINS[id].gun] = id;
      ownWeaponSkins = out;
      warmGunsKey = "";
    },
    setOwnChute(chute) {
      myChute = parseParachuteSkinId(chute);
      if (myChute !== "default") wingFor(myChute);
    },
    setOwnPack(pack) {
      myPack = parseBackpackSkinId(pack);
      // Its textures load during the flight, before the first pack is picked up.
      if (myPack !== "default")
        void preloadBackpackSkin(myPack, backpackSkinTier()).catch(() => {});
    },
    setInventoryOpen(open) {
      if (open) flight.holdPitch(false);
      inventoryOpen = open;
      fireHeld = fireTapped = predictTap = aimHeld = false;
      if (open) {
        canopyLook.release();
        nadeButtons.left = nadeButtons.right = nadeButtons.tapLeft = nadeButtons.tapRight = false;
      }
      if (open && locked()) document.exitPointerLock();
    },
    act: sendAct,
    debugRoots() {
      return scene.children.map((child) => {
        let objects = 0;
        child.traverse(() => void objects++);
        return {
          name:
            child.name ||
            `${child.type} of ${child.children.length} (${[...new Set(child.children.map((c) => c.name || c.type))].slice(0, 4).join(", ")})`,
          visible: child.visible,
          objects,
          own: child === island?.root || !!child.userData[OWN_MATRICES],
        };
      });
    },
    debug() {
      return {
        body: { ...body },
        /** Laser Sight beams and dots drawn last frame, and their cost so far. */
        laser: { ...laserFx.count, ...laserCost },
        camera: [camera.position.x, camera.position.y, camera.position.z],
        facing: camera.getWorldDirection(new THREE.Vector3()).toArray() as [number, number, number],
        shown: [shown.x, shown.y, shown.z],
        /** Your own figure and canopy as drawn (parachute-lab.mjs), and the view's heading. */
        figure: me.root,
        canopy: myCanopy?.root ?? null,
        chute: {
          skin: myCanopyChute,
          open: myCanopy?.open ?? false,
          nozzles: myCanopy?.nozzles.length ?? 0,
          smoke: smokes.get(myCanopyChute)?.stats() ?? null,
        },
        yaw,
        pending: pending.length,
        loot: loot?.items.size ?? 0,
        calls: drawn.calls,
        triangles: drawn.triangles,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        programs: renderer.info.programs?.length ?? 0,
        tier: tier.tier,
        tierReason: tier.reason,
        pace: { n: pacer.n, refresh: pacer.refresh, reason: pacer.reason, enabled: pacer.enabled },
        /** The adaptive resolution (render-budget.ts): its scale, why, and what it learnt. */
        budget: {
          scale: budget.scale,
          reason: budget.reason,
          pixelShare: budget.pixelShare,
          lastRaise: budget.lastRaise,
        },
        gpu: tier.gpu,
        visibleRemotes: presentedRows.size,
        fullActors: actors.filter((a) => a.seat >= 0 && a.actor.root.visible).length,
        standIns: stand.count,
        /** The renderer and scene themselves, for diagnostics (scripts/br/leak-check). */
        renderer: renderer as unknown,
        scene: scene as unknown,
        // Spectating (scripts/br/client-sim/spectate-lab.mjs): whom, where their row is drawn
        // this frame, and the vehicle or aircraft they sit in as drawn.
        watch: (() => {
          const seat = kit?.dead ? latest?.watch?.seat : undefined;
          const w = seat !== undefined ? others.find((o) => o.seat === seat) : undefined;
          if (seat === undefined) return null;
          const v = w && w.vehicle >= 0 ? vehiclesFx?.drawn(w.vehicle) : undefined;
          return {
            seat,
            pov: povSeat === seat,
            phase: w?.phase ?? null,
            pos: w ? [w.pos.x, w.pos.y, w.pos.z] : null,
            yaw: w?.yaw ?? 0,
            vehicle: w?.vehicle ?? -1,
            vehiclePos: v ? [v.position.x, v.position.y, v.position.z] : null,
            vehicleYaw: v ? v.rotation.y : 0,
            aircraft: debugPlane ? [debugPlane.x, debugPlane.y, debugPlane.z] : null,
          };
        })(),
        view: {
          camera: camera as unknown,
          me: me.root as unknown,
          zipBlend,
          ropeBlend,
          rappelBlend,
          /** Ropes drawn for rappels this frame, and the nearest other figures' roots. */
          rappelRopes: rappelRopes?.drawn ?? 0,
          others: actors.filter((a) => a.seat >= 0).map((a) => a.actor.root as unknown),
        },
      };
    },
    look(y, p) {
      aimed = true;
      yaw = y;
      pitch = p;
      syncCanopyLook();
      if (canopyLook.active) canopyLook.point(y, p);
    },
    pace(on) {
      pacer.set(on);
    },
    dispose() {
      downloads.abort();
      clearTimeout(viewTimer);
      disposed = true;
      vehicleMarkers.clear();
      vehicleMarkers.attach(null);
      // (The other modes' viewmodels, and the next match's tier, choose for themselves.)
      setLowViewmodelPack(false);
      // (While the scene is whole: three's shared lookup texture, handed back at the end.)
      const lookup = litLookup(renderer, scene);
      mapBuild?.dispose();
      impacts.dispose();
      laserFx.dispose();
      nadePreview.dispose();
      damageFx.dispose();
      if (mapBlobUrl) URL.revokeObjectURL(mapBlobUrl);
      removeEventListener("keydown", keyDown);
      removeEventListener("keyup", keyUp);
      removeEventListener("mousemove", onMouse);
      removeEventListener("mousedown", onDown);
      removeEventListener("mousedown", onPress);
      removeEventListener("mouseup", onUp);
      removeEventListener("wheel", onWheel);
      removeEventListener("blur", clearHeldControls);
      removeEventListener("beforeunload", confirmLeave);
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("pointerlockchange", onLockChange);
      renderer.domElement.removeEventListener("contextmenu", noMenu);
      renderer.domElement.removeEventListener("click", lock);
      resizeObserver.disconnect();
      context.dispose();
      provoking.dispose();
      gpu.dispose();
      overlay.dispose();
      loot?.dispose();
      doorsFx?.dispose();
      zipFx?.dispose();
      liftFx?.dispose();
      paneFx?.dispose();
      fenceFx?.dispose();
      trackFx?.dispose();
      ropeFx?.dispose();
      torchFx?.dispose();
      rappelRopes?.dispose();
      nadeFx.dispose();
      movers?.dispose();
      dropSmoke.dispose();
      viewmodel?.dispose();
      figure?.dispose();
      if (figureUrl?.startsWith("blob:")) URL.revokeObjectURL(figureUrl);
      figureUrl = null;
      // The operator pool, your own figure and the inventory's figure, and the rifle kit they
      // share (cleanup 2026-11-09: none of these were disposed, so every match left 100
      // character rigs' geometry and textures on the GPU).
      gunBatch.dispose();
      for (const slot of actors) slot.actor.dispose();
      me.dispose();
      figureActor.dispose();
      weaponKit.dispose();
      plain.dispose();
      audio.dispose();
      island?.dispose();
      atmosphere.dispose();
      // Then everything still in the scene, whatever subsystem put it there (the 1v1
      // renderer does the same): no leak depends on a list staying complete.
      const geometries = new Set<THREE.BufferGeometry>(),
        materials = new Set<THREE.Material>();
      scene.traverse((o) => {
        if (o instanceof THREE.Sprite) materials.add(o.material);
        if (
          o instanceof THREE.Mesh ||
          o instanceof THREE.LineSegments ||
          o instanceof THREE.Points
        ) {
          geometries.add(o.geometry);
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) materials.add(m);
          if (o instanceof THREE.InstancedMesh) o.dispose();
        }
      });
      // The warm-up groups left the scene after the compile, but the renderer listens on each
      // of their materials until it is disposed: through those listeners every finished match's
      // renderer stayed reachable from the gear and attachment templates.
      for (const group of [warmGear, warmParts])
        group.traverse((o) => {
          const material = (o as THREE.Mesh).material;
          for (const m of Array.isArray(material) ? material : material ? [material] : [])
            materials.add(m);
        });
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      sun.shadow.map?.dispose();
      sceneTarget?.dispose();
      sharpen?.dispose();
      // What the whole page shares, handed back so this renderer no longer listens on it and
      // can be collected once the match is over (shared-release.ts).
      releaseSharedRifleTextures();
      releaseWeaponSkins();
      disposeFirstPersonSkins();
      releaseBackpackSkins();
      skins.dispose();
      releaseSightLook();
      lookup?.dispose();
      resetCharacterGearFits();
      if (!graphicsLost)
        recordBrSession(tier.tier, floorMs / 1000, playedMs / 1000, roomyMs / 1000, tier.gpu);
      scene.clear();
      // What the renderer still tracks after every owner has let go: 0 geometries and 0
      // textures when nothing leaked (scripts/br/leak-check reads this across remounts).
      const leaked = { ...renderer.info.memory };
      renderer.dispose();
      // Each mount owns its context: its drawing buffers are released now, as in 1v1 and 5v5,
      // not when the browser collects the canvas (the leak check found every finished match's
      // renderer still alive after a forced collection).
      renderer.forceContextLoss();
      renderer.domElement.remove();
      return leaked;
    },
  };
}

/** The view's way back from third to first person, ending as the feet touch down (ms): the
 * last of a zip-line ride (its brake's end and the drop onto the platform), and of the step
 * off a climbing rope. */
const ZIP_VIEW_BACK_MS = 800;
/** Walking on the wall on a rappel: a boot's sound every this much height (m). */
const RAPPEL_STEP_M = 0.45;
/** Off the rappel's rope: the view is back in your own eyes this long after (ms). */
const RAPPEL_VIEW_BACK_MS = 420;
const ROPE_VIEW_BACK_MS = 550;
const wallP = new THREE.Vector3(),
  wallZ = new THREE.Vector3();
/**
 * How far in front of the rope's line the rock is at a climber (m): from the hips' height on
 * the rope, into the face (the body's −z) to the terrain. The feet are placed on it
 * (rope-climb.ts), so they stand on the rock where the face is not quite the rope's own line
 * (its foot, the lip of the plateau).
 */
function ropeWall(
  ground: { heightAt(x: number, z: number): number },
  at: THREE.Vector3,
  frame: THREE.Quaternion,
) {
  wallP.set(0, 0.75, 0).applyQuaternion(frame).add(at);
  wallZ.set(0, 0, -1).applyQuaternion(frame);
  const above = (d: number) =>
    wallP.y + wallZ.y * d - ground.heightAt(wallP.x + wallZ.x * d, wallP.z + wallZ.z * d);
  let lo = ROPE.offFace - 0.2,
    hi = ROPE.offFace + 0.3;
  if (above(lo) <= 0) return lo;
  if (above(hi) > 0) return hi;
  for (let k = 0; k < 6; k++) {
    const mid = (lo + hi) / 2;
    if (above(mid) > 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
const frameT = { x: 0, y: 0, z: 0 },
  frameX = new THREE.Vector3(),
  frameY = new THREE.Vector3(),
  frameZ = new THREE.Vector3(),
  frameM = new THREE.Matrix4();
/**
 * A climber's body on the rope (rope-climb.ts's frame): +y up the rope's line at `s` (blended from
 * upright by `w`, 0 … 1, stepping on and off), +z out from the rock face (the climber faces
 * `yaw`, into it), into `out`.
 */
function ropeFrame(
  rope: NonNullable<ReturnType<typeof ladders>[number]["rope"]>,
  s: number,
  yaw: number,
  w: number,
  out: THREE.Quaternion,
) {
  ropeTangent(rope, s, frameT);
  frameY.set(frameT.x * w, frameT.y * w + (1 - w), frameT.z * w).normalize();
  frameZ.set(Math.sin(yaw), 0, Math.cos(yaw));
  frameZ.addScaledVector(frameY, -frameZ.dot(frameY)).normalize();
  frameX.crossVectors(frameY, frameZ).normalize();
  frameM.makeBasis(frameX, frameY, frameZ);
  return out.setFromRotationMatrix(frameM);
}
