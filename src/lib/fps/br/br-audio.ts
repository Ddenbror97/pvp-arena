import { AIRCRAFT_SAMPLES, createAircraftAudio, type AircraftSound } from "./aircraft-audio";
import {
  grenadeHearing,
  grenadeSamples,
  grenadeVoices,
  GRENADE_RECORDINGS,
  type GrenadeCue,
} from "../grenades/grenade-audio";
/**
 * Battle royale sounds: the 1v1/5v5 gun recordings and the owner's battle royale shots
 * (public/fps/audio/ATTRIBUTION.md), positioned in 3D (spatial-audio.ts: the camera is the
 * listener, each kind of sound carries by its own curve, the air and walls take the highs),
 * the owner's door and pickup recordings, plus small synthesised
 * cues (hit marker, armour break, heal done). One AudioContext, created on the first user gesture.
 */
import { STEP_RECORDINGS } from "../footsteps";
import { fetchSample, footstepVariants, masterChain } from "../audio-core";
import type { FootstepSurface } from "../footstep-surfaces";
import { WAVES_LOOP_S, waterClock } from "./water-clock";
import {
  createRemoteEngines,
  createVehicleAudio,
  VEHICLE_SAMPLES,
  type EngineSource,
  type VehicleSound,
} from "./vehicle-audio";
import {
  airCutoff,
  BLAST_FALLOFF,
  distanceGain,
  GENERIC_FALLOFF,
  INAUDIBLE,
  OCCLUDE_M,
  occlusion,
  SHOT_CLASS,
  SHOT_FALLOFF,
  STEP_PACE,
  CRAWL_SOUND,
  type Falloff,
  type Pace,
} from "./spatial-audio";
import { SPAS12_CUES, SPAS12_CUE_LEAD_MS } from "../shotgun-client";
import { PAINKILLER_RANGE_M, PAINKILLER_RECORDED } from "./painkiller-audio";
import {
  MINE_HUM_AT,
  MINE_SOUND,
  mineAir,
  mineCreak,
  mineDrip,
  mineHum,
  mineImpulse,
} from "./mine-audio";
import type { PainkillerCue } from "./painkiller-anim";
import { placeParam } from "./audio-schedule";
import { DEFAULT_SOUND_MIX, SOUND_GROUPS, type SoundGroup, type SoundMix } from "../settings";

export { SPAS12_CUE_LEAD_MS };
type ShotKey =
  | "ak47"
  | "ak47-s"
  | "m4"
  | "m4-s"
  | "awp"
  | "awp-s"
  | "hunting"
  | "mp5"
  | "mp5-s"
  | "deagle"
  | "deagle-s"
  | "spas12"
  | "spas12-s";
/** The guns as the shot events name them (items.ts WeaponDef.model). */
type ShotGun = "ak47" | "m4a1s" | "awp" | "hunting" | "mp5" | "deagle" | "spas12";
const FILES: Record<
  | ShotKey
  | "reload-ak"
  | "reload-m4"
  | "reload-awp"
  | "reload-awp-empty"
  | "awpZoomIn"
  | "awpZoomOut"
  | "reload-mp5"
  | "reload-mp5-empty"
  | "reload-deagle"
  | "reload-deagle-empty"
  | "spas12Reload"
  | "bolt"
  | "casing"
  | "boom"
  | "parachuteLand"
  | "parachute"
  | "wind"
  | "airplane"
  | "captain"
  | "zipEnter"
  | "zipGlide"
  | "ladderSteps"
  | "crawl"
  | "ropeGrabs"
  | "rappelZips"
  | "door"
  | "glass"
  | "fence"
  | "pickup"
  | "pk-rattle"
  | "pk-shake"
  | "tabletLoot"
  | "hitMarker"
  | "shotAt"
  | "swim"
  | "forest"
  | "jungle"
  | "waves"
  | "snow"
  | "seagulls"
  | "mine"
  | keyof typeof VEHICLE_SAMPLES
  | keyof typeof AIRCRAFT_SAMPLES,
  string
> = {
  // Vehicle buffers share the loading/decode cache with weapons and footsteps.
  ...VEHICLE_SAMPLES,
  // The owner's three aircraft recordings (2026-11-17, ATTRIBUTION.md, aircraft-audio.ts).
  ...AIRCRAFT_SAMPLES,
  ak47: "ak47-reference-v1.wav",
  "ak47-s": "br-ak47-silenced-v3.wav",
  m4: "br-m4-v2.wav",
  "m4-s": "m4a1-suppressed-v1.wav",
  awp: "awp-shot-v2.wav",
  // Both snipers with a Silencer: the owner's recording (2026-11-14: "the two snipers in battle
  // royale have incorrect sound for silencer. use this for both"),
  // scripts/fps/build-br-sniper-silenced-audio.mjs.
  "awp-s": "br-sniper-silenced-v1.wav",
  // The Hunting Rifle (owner's recording, 2026-11-13; ATTRIBUTION.md). Silenced it fires the
  // AWP's silenced shot (above); bolt and reloads are the AWP's too.
  hunting: "br-hunting-shot-v1.wav",
  // scripts/fps/build-br-smg-pistol-audio.mjs
  mp5: "br-mp5-v2.wav",
  "mp5-s": "br-mp5-silenced-v2.wav",
  deagle: "br-deagle-v2.wav",
  "deagle-s": "br-deagle-silenced-v1.wav",
  "reload-mp5": "br-mp5-reload-tactical-v2.wav",
  "reload-mp5-empty": "br-mp5-reload-empty-v2.wav",
  "reload-deagle": "br-deagle-reload-tactical-v2.wav",
  "reload-deagle-empty": "br-deagle-reload-empty-v2.wav",
  // scripts/fps/build-br-spas12-audio.mjs: the owner's shotgun recordings (2026-11-13).
  spas12: "br-spas12-v1.wav",
  "spas12-s": "br-spas12-silenced-v2.wav",
  spas12Reload: "br-spas12-reload-v1.wav",
  "reload-ak": "ak-reload-reference-tactical-v1.wav",
  "reload-m4": "m4-reload-tactical-v2.wav",
  // The AWP as in 1v1/5v5 (owner, 2026-11-10): the same reloads, bolt and zoom clicks.
  "reload-awp": "awp-reload-tactical-v4.wav",
  "reload-awp-empty": "awp-reload-empty-v5.wav",
  awpZoomIn: "awp-zoom-in-v1.wav",
  awpZoomOut: "awp-zoom-out-v1.wav",
  bolt: "awp-bolt-v2.wav",
  casing: "casing-ground-v2.wav",
  // A car, bike or the aircraft blowing up: the owner's recording (2026-11-18,
  // "vichele_explode_sound.mp3", ATTRIBUTION.md). Grenades keep their own.
  boom: "br-vehicle-explode-v1.mp3",
  parachute: "br-parachute-v1.mp3",
  parachuteLand: "br-parachute-land-v1.mp3",
  wind: "br-wind-loop-v1.wav",
  airplane: "br-airplane-loop-v2.mp3",
  captain: "br-captain-v1.mp3",
  // The owner's recordings (2026-11-10), trimmed to the sound and made mono (ATTRIBUTION.md).
  door: "br-door-v1.wav",
  // A pane shot out (Skyline Residences' windows, panes.ts): the owner's recording.
  glass: "br-glass-v2.wav",
  // A rail fence section broken (fences.ts): the owner's recording (2026-12-08), two breaks in
  // one file (FENCE_BREAKS; scripts/fps/build-br-fence-audio.mjs).
  fence: "br-fence-break-v2.wav",
  pickup: "br-pickup-v1.wav",
  // The Painkillers' capsules in their bottle: the owner's recording (2026-11-29, "Pills shake
  // in a bottle sound effect.mp3", ATTRIBUTION.md), cut to the shakes that tip them out and to
  // one knock for the bottle coming up. The only painkiller sounds (painkiller-audio.ts).
  "pk-rattle": "br-pills-rattle-v1.mp3",
  "pk-shake": "br-pills-shake-v1.mp3",
  // The owner's recording (2026-11-14, "Tactical_ipad_sound.mp3", ATTRIBUTION.md): looting the
  // rare Tactical Tablet.
  tabletLoot: "br-tablet-loot-v1.mp3",
  hitMarker: "hit-marker-v1.wav",
  shotAt: "shot-at-v1.wav",
  // The owner's swimming recording, made a seamless 8.4 s loop (ATTRIBUTION.md).
  swim: "br-swim-loop-v1.wav",
  // The owner's ambience recordings, made seamless loops (ATTRIBUTION.md): forests, the snow
  // mountain.
  forest: "br-forest-loop-v1.mp3",
  // The owner's jungle recording (2026-11-17, "Jungle_sound.mp3", ATTRIBUTION.md): Forgotten
  // Ruins' rainforest, birds, insects and frogs.
  jungle: "br-jungle-loop-v1.mp3",
  // The owner's recording of light waves on a shore (2026-11-12, ATTRIBUTION.md).
  waves: "br-waves-loop-v1.mp3",
  snow: "br-snow-loop-v1.mp3",
  // The owner's seagulls (2026-11-17, ATTRIBUTION.md): over the towns by the sea.
  seagulls: "br-seagulls-loop-v1.mp3",
  // The owner's recording (2026-12-01, "underground_mine_ambience_sound.mp3", ATTRIBUTION.md):
  // Iron Peak Mines' tunnels, a deep rumble of moving air.
  mine: "br-mine-loop-v1.mp3",
  // The owner's zip-line recordings (2026-11-11, ATTRIBUTION.md): taking hold, and the glide.
  zipEnter: "br-zip-enter-v1.mp3",
  zipGlide: "br-zip-glide-loop-v1.mp3",
  // The owner's ladder recording (2026-11-11, ATTRIBUTION.md): ten of its hand and boot contacts
  // on the rungs, each levelled, in 0.35 s slots after a 0.1 s lead-in (LADDER_STEPS).
  ladderSteps: "br-ladder-steps-v1.mp3",
  // The owner's recording (2026-11-29, "crawling on ground sound effect.mp3", ATTRIBUTION.md):
  // a body pulled over the ground, one pull as each pull of the crawl begins.
  crawl: "br-crawl-v1.mp3",
  // The owner's rope-climbing recording (2026-11-12, ATTRIBUTION.md): seven of its grabs (a
  // hand closing on the rope and the rope's creak under the pull), each levelled, in 0.45 s
  // slots after a 0.1 s lead-in (ROPE_GRABS).
  ropeGrabs: "br-rope-grabs-v1.mp3",
  // The owner's recording of a rope descent (2026-11-15, "Desend_building_rope_sound.mp3",
  // ATTRIBUTION.md): five of its runs of rope (the rope running through the device as the
  // body drops), each levelled, in 0.9 s slots after a 0.1 s lead-in (RAPPEL_ZIPS).
  rappelZips: "br-rappel-zips-v1.mp3",
};

/**
 * The fence recording's two breaks (br-fence-break-v2.wav: a crack of splitting rails, then a
 * heavier crash), as build-br-fence-audio.mjs prints them (s).
 */
export const FENCE_BREAKS = [
  { offset: 0, duration: 1.94684375 },
  { offset: 1.94684375, duration: 1.5799375 },
] as const;
/** Which break a section makes: by where it stands, so everyone hears the same one. */
export const fenceBreak = (at: readonly [number, number, number]) =>
  FENCE_BREAKS[(Math.floor(at[0]) + Math.floor(at[2])) & 1]!;

/** The rope grabs' slots in their file (s). */
const ROPE_GRABS = { pad: 0.1, slot: 0.45, count: 7 } as const;
/** The rappel's runs of rope: their slots in their file (s). */
const RAPPEL_ZIPS = { pad: 0.1, slot: 0.9, count: 5, length: 0.8 } as const;
/** The crawl's pulls: their slots in their file (s), and how much of one is played. */
const CRAWL_PULLS = { pad: 0.1, slot: 0.6, count: 7, length: 0.52 } as const;
/** The ladder contacts' slots in their file (s). */
const LADDER_STEPS = { pad: 0.1, slot: 0.35, count: 10 } as const;

/**
 * Ambience loops encoded as MP3 (a tenth of the WAV size): the loop is stored between copies of
 * its own last and first `pad` seconds, so the encoder's priming and padding never fall inside
 * it, and played from `pad` to `pad + length` (s).
 */
const AMBIENCE_LOOPS = {
  forest: { pad: 0.25, length: 34 },
  jungle: { pad: 0.25, length: 60 },
  snow: { pad: 0.25, length: 30 },
  zipGlide: { pad: 0.25, length: 5.45 },
  waves: { pad: 0.25, length: WAVES_LOOP_S },
  seagulls: { pad: 0.25, length: 40 },
  mine: { pad: 0.25, length: 60 },
} as const;
/** Ambience levels at full presence: under the footsteps and the guns, felt more than heard. */
const AMBIENCE_GAIN = { forest: 0.2, snow: 0.17, jungle: 0.26, seagulls: 0.18 } as const;
/** The waves at the water's edge: a light sound under everything else. */
const WAVES_GAIN = 0.3;

/**
 * The Karambit (the 1v1/5v5 knife samples, scripts/fps/build-knife-audio.mjs): first-person
 * animation cues at the 1v1 levels, and others' swings in 3D.
 */
const KNIFE_FILES = {
  knifeEquip: "knife-equip-v2.wav",
  knifeFlip: "knife-flip-v1.wav",
  knifeSpin: "knife-spin-v1.wav",
  knifeCatch: "knife-catch-v1.wav",
  knifeCatchSoft: "knife-catch-soft-v1.wav",
  knifeCloth: "knife-cloth-v1.wav",
  knifeSlash: "knife-slash-v1.wav",
  knifeStab: "knife-stab-v1.wav",
  knifeHit: "knife-hit-v1.wav",
} as const;
const KNIFE_CUES: Record<string, [keyof typeof KNIFE_FILES, number]> = {
  equip: ["knifeEquip", 0.3],
  flip: ["knifeFlip", 0.12],
  spin: ["knifeSpin", 0.13],
  // The hard catch (knife-catch-v1: a ring at 2.8 kHz) closes every inspect and trick; in the
  // battle royale's quieter world it stood out as a "pling" (owner, 2026-11-13: "karambit
  // inspect sound … its like a pling, should be like 1v1/5v5 no pling sound"): the soft catch.
  catch: ["knifeCatchSoft", 0.12],
  "catch-soft": ["knifeCatchSoft", 0.1],
  cloth: ["knifeCloth", 0.08],
  slash: ["knifeSlash", 0.42],
  stab: ["knifeStab", 0.46],
};

/** Players' own sounds besides the steps (settings.ts "Footsteps and players"). */
const PLAYER_SOUNDS = new Set([
  "ladderSteps",
  "crawl",
  "ropeGrabs",
  "rappelZips",
  "zipEnter",
  "zipGlide",
  "swim",
  "door",
  "glass",
  "fence",
  "parachuteLand",
  "pk-rattle",
  "pk-shake",
]);
const FEEDBACK_SOUNDS = new Set(["hitMarker", "shotAt", "pickup", "tabletLoot"]);
const FLIGHT_SOUNDS = new Set([
  "airplane",
  "captain",
  "parachute",
  "wind",
  ...Object.keys(VEHICLE_SAMPLES),
  ...Object.keys(AIRCRAFT_SAMPLES),
]);
const AMBIENT_SOUNDS = new Set(["forest", "jungle", "waves", "snow", "seagulls", "mine"]);
/**
 * Which level a sound plays on (settings.ts SOUND_SLIDERS.br). Everything not named here is a
 * weapon's: shots, reloads, bolts, casings, the knife, grenades and explosions.
 */
export function brSoundGroup(key: string): SoundGroup {
  if (key.startsWith("step") || PLAYER_SOUNDS.has(key)) return "footsteps";
  if (FEEDBACK_SOUNDS.has(key)) return "feedback";
  if (FLIGHT_SOUNDS.has(key)) return "vehicles";
  if (AMBIENT_SOUNDS.has(key) || key.startsWith("mine-")) return "ambience";
  return "weapons";
}

export function createBrAudio(base: string) {
  let ctx: AudioContext | null = null;
  let disposed = false;
  let master: GainNode | null = null;
  /** The player's volume setting (0..1) on top of the mix level. */
  let volume = 1;
  /** The site's sound switch (lib/sound.ts), as in the 1v1 and Defuse the Bomb. */
  let muted = false;
  /** Each kind of sound's level (settings.ts SoundMix), and its gains: into the master, and
   * into the mine's reverberation (so a quieter kind is quieter underground too). */
  const mix: SoundMix = { ...DEFAULT_SOUND_MIX };
  let buses: Record<SoundGroup, GainNode> | null = null;
  let wet: Record<SoundGroup, GainNode> | null = null;
  const into = (group: SoundGroup): AudioNode => buses?.[group] ?? master!;
  const masterLevel = () => (muted ? 0 : 0.6 * volume);
  let stepVariant = 0;
  let ladderVariant = 0;
  let crawlVariant = 0;
  let ropeVariant = 0;
  let zipVariant = 0;
  let shellVariant = 0;
  const buffers = new Map<string, AudioBuffer>();
  const loading = new Map<string, Promise<void>>();
  const url = (f: string) => new URL(`fps/audio/${f}`, base).href;
  function context() {
    if (disposed) return null;
    if (ctx) return ctx;
    try {
      ctx = new AudioContext({ latencyHint: "interactive" });
    } catch {
      return null;
    }
    master = masterChain(ctx, { gain: masterLevel(), threshold: -14, ratio: 4 }).master;
    const levels = (to: AudioNode) =>
      Object.fromEntries(
        SOUND_GROUPS.map((group) => {
          const g = ctx!.createGain();
          g.gain.value = mix[group];
          g.connect(to);
          return [group, g];
        }),
      ) as Record<SoundGroup, GainNode>;
    buses = levels(master);
    // Iron Peak Mines (mine-audio.ts): the rock's reverberation (one convolver, its return
    // silent above ground) and the mine's synthesised loops and one-shots. (Without a
    // convolver, an old engine, the mine is just quieter: nothing else depends on it.)
    if (typeof ctx.createConvolver === "function") {
      const c = ctx,
        rate = c.sampleRate;
      const mono = (key: string, samples: Float32Array<ArrayBuffer>) => {
        const b = c.createBuffer(1, samples.length, rate);
        b.copyToChannel(samples, 0);
        buffers.set(key, b);
      };
      const [l, r] = mineImpulse(rate);
      const ir = c.createBuffer(2, l.length, rate);
      ir.copyToChannel(l, 0);
      ir.copyToChannel(r, 1);
      const convolver = c.createConvolver();
      convolver.normalize = false;
      convolver.buffer = ir;
      reverbIn = c.createGain();
      reverbOut = c.createGain();
      reverbOut.gain.value = 0;
      reverbIn.connect(convolver);
      convolver.connect(reverbOut);
      reverbOut.connect(master);
      wet = levels(reverbIn);
      mono("mine-air", mineAir(rate));
      mono("mine-hum", mineHum(rate));
      for (let k = 0; k < 4; k++) mono("mine-drip" + k, mineDrip(rate, k));
      for (let k = 0; k < 3; k++) mono("mine-creak" + k, mineCreak(rate, k));
    }
    for (const [key, buffer] of grenadeSamples(ctx)) buffers.set(key, buffer);
    for (const [key, file] of Object.entries({
      ...FILES,
      ...KNIFE_FILES,
      ...STEP_RECORDINGS,
      // The HE blast and the fire's burning (shared with 1v1/5v5): in place of the synthesized
      // ones once decoded.
      ...GRENADE_RECORDINGS,
    }))
      loading.set(
        key,
        fetchSample(ctx, url(file))
          .then((buf) => {
            buffers.set(key, buf);
            if (key.startsWith("step"))
              for (const [surface, variant] of footstepVariants(ctx!, buf))
                buffers.set(key + "-" + surface, variant);
          })
          .catch(() => {}),
      );
    return ctx;
  }
  /** The camera: where sounds are heard from, and which way it looks (forward, up). */
  const listener = { x: 0, y: 0, z: 0, yaw: 0, fx: 0, fy: 0, fz: -1, ux: 0, uy: 1, uz: 0 };
  /** Whether the world stands between two points (one ray; set by the arena). */
  let occluder:
    ((ax: number, ay: number, az: number, bx: number, by: number, bz: number) => boolean) | null =
    null;
  /** Voices placed with HRTF now (dearer than equal-power panning: a few at a time). */
  let hrtfVoices = 0;
  const HRTF_MAX = 10,
    HRTF_M = 60;
  let vehicleAudio: ReturnType<typeof createVehicleAudio> | undefined;
  let remoteEngines: ReturnType<typeof createRemoteEngines> | undefined;
  let aircraftAudio: ReturnType<typeof createAircraftAudio> | undefined;
  let reloadVoice: { src: AudioBufferSourceNode; gain: GainNode } | undefined;
  let parachuteOpen = false;
  let parachuteSound: { src: AudioBufferSourceNode; gain: GainNode } | undefined;
  let windSound: { src: AudioBufferSourceNode; gain: GainNode } | undefined;
  let swimSound: { src: AudioBufferSourceNode; gain: GainNode } | undefined;
  let airplaneSound: { src: AudioBufferSourceNode; gain: GainNode } | undefined;
  /** The zip-line's glide (looped for the ride) and the wind with the speed. */
  let zipGlide: { src: AudioBufferSourceNode; gain: GainNode } | undefined;
  let zipWind: { src: AudioBufferSourceNode; gain: GainNode } | undefined;
  const ambience: Partial<
    Record<keyof typeof AMBIENCE_LOOPS, { src: AudioBufferSourceNode; gain: GainNode }>
  > = {};
  let shore: { src: AudioBufferSourceNode; gain: GainNode } | undefined;
  let shoreQuietAt = 0;
  let captainPlayed = false;
  let captainSound: { src: AudioBufferSourceNode; gain: GainNode } | undefined;
  // ---- Iron Peak Mines (mine-audio.ts).
  /** The reverberation's send (every sound while underground) and return. */
  let reverbIn: GainNode | undefined, reverbOut: GainNode | undefined;
  /** How far underground the listener is (0 outside … 1 deep in), and whether at all. */
  let under = 0,
    listenerUnder = false;
  /** Whether a point is in the mine under the mountain (set by the arena). */
  let underTest: ((x: number, y: number, z: number) => boolean) | null = null;
  let mineAirSound: { src: AudioBufferSourceNode; gain: GainNode } | undefined;
  /** The owner's recording of the tunnels, with the synthesised air (the recording's level). */
  let mineAmbience: { src: AudioBufferSourceNode; gain: GainNode } | undefined;

  let mineHumSound: { src: AudioBufferSourceNode; gain: GainNode } | undefined;
  let nextDrip = 0,
    nextCreak = 0,
    mineVariant = 0;
  /** The Web Audio listener on the camera (every frame). */
  /** The listener's nine parameters as last sent (audio-schedule.ts placeParam). */
  const heardFrom = new Float64Array(9).fill(NaN);
  function placeListener(c: AudioContext) {
    const L = c.listener,
      o = listener;
    if (L.positionX) {
      // Each at its value with nothing left scheduled: written plainly every frame, their
      // schedules grew by a frame's nine events until the next placed sound was rendered, and
      // every frame read them all through (audio-schedule.ts).
      placeParam(L.positionX, heardFrom, 0, o.x);
      placeParam(L.positionY, heardFrom, 1, o.y);
      placeParam(L.positionZ, heardFrom, 2, o.z);
      placeParam(L.forwardX, heardFrom, 3, o.fx);
      placeParam(L.forwardY, heardFrom, 4, o.fy);
      placeParam(L.forwardZ, heardFrom, 5, o.fz);
      placeParam(L.upX, heardFrom, 6, o.ux);
      placeParam(L.upY, heardFrom, 7, o.uy);
      placeParam(L.upZ, heardFrom, 8, o.uz);
    } else {
      // (Older engines without the listener's AudioParams.)
      L.setPosition(o.x, o.y, o.z);
      L.setOrientation(o.fx, o.fy, o.fz, o.ux, o.uy, o.uz);
    }
  }
  function play(
    key: string,
    at: [number, number, number] | null,
    range: number,
    gain = 1,
    loop = false,
    /** Play only this part of the file (s): a one-shot out of a set of them. */
    part?: { offset: number; duration: number },
    delay = 0,
    /** How it carries (spatial-audio.ts); placed sounds only. */
    falloff: Falloff = GENERIC_FALLOFF,
    /** Muffled when the world stands between it and the listener (one ray, at the start). */
    occlude = false,
  ) {
    const c = context();
    const buf = buffers.get(key);
    if (!c || !master || !buf) return;
    const group = brSoundGroup(key);
    let level = 1,
      cutoff = 20000,
      d = 0;
    if (at) {
      d = Math.hypot(at[0] - listener.x, at[1] - listener.y, at[2] - listener.z);
      level = distanceGain(d, Math.max(10, range), falloff);
      // Nobody would hear it: no nodes at all.
      if (level < INAUDIBLE) return;
      cutoff = airCutoff(d, falloff);
      // Through the mountain (one of you in the mine, the other not, and rock between): a
      // dull thump through the ground, not the sound (owner's spec §11). Out of a portal in
      // plain sight it is heard as it is.
      const rock =
        underTest &&
        occluder &&
        d > 2 &&
        underTest(at[0], at[1] + 0.3, at[2]) !== listenerUnder &&
        occluder(listener.x, listener.y, listener.z, at[0], at[1] + 0.7, at[2]);
      if (rock) {
        level *= MINE_SOUND.rock.gain;
        if (level < INAUDIBLE) return;
        cutoff = Math.min(cutoff, MINE_SOUND.rock.cutoff);
      } else if (occlude && occluder && d > 1.5 && d < OCCLUDE_M) {
        const o = occlusion(
          // (To the body above the feet: a ray to a footstep must not graze its own ground.)
          occluder(listener.x, listener.y, listener.z, at[0], at[1] + 0.7, at[2]),
          Math.abs(at[1] - listener.y) > 2.6,
        );
        level *= o.gain;
        cutoff = Math.min(cutoff, o.cutoff);
      }
    }
    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = loop;
    const region = loop
      ? key === "airplane"
        ? { pad: 0.25, length: 9.4 }
        : AMBIENCE_LOOPS[key as keyof typeof AMBIENCE_LOOPS]
      : undefined;
    if (region) {
      src.loopStart = region.pad;
      src.loopEnd = region.pad + region.length;
    }
    const g = c.createGain();
    g.gain.value = loop ? 0 : gain * level;
    if (loop) g.gain.setTargetAtTime(gain * level, c.currentTime, 0.15);
    src.connect(g);
    let filter: BiquadFilterNode | undefined, p: PannerNode | undefined;
    let hrtf = false;
    if (at) {
      let out: AudioNode = g;
      if (cutoff < 17000) {
        filter = c.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = cutoff;
        filter.Q.value = 0.5;
        g.connect(filter);
        out = filter;
      }
      p = c.createPanner();
      // Near: HRTF (front from behind, above from below), a few at a time; far: equal power.
      hrtf = d < HRTF_M && hrtfVoices < HRTF_MAX;
      if (hrtf) hrtfVoices++;
      p.panningModel = hrtf ? "HRTF" : "equalpower";
      // The level is the falloff's (above); the panner only places the sound in the world.
      p.distanceModel = "linear";
      p.rolloffFactor = 0;
      p.positionX.value = at[0];
      p.positionY.value = at[1];
      p.positionZ.value = at[2];
      out.connect(p);
      p.connect(into(group));
      // Underground: into the rock's reverberation too (dry, unplaced: the tail is diffuse).
      if (wet && under > 0.01) out.connect(wet[group]);
    } else {
      g.connect(into(group));
      if (wet && under > 0.01 && !loop) g.connect(wet[group]);
    }
    // Let every node go when the sound ends (nothing piles up over a match).
    src.onended = () => {
      if (hrtf) hrtfVoices--;
      src.disconnect();
      g.disconnect();
      filter?.disconnect();
      p?.disconnect();
    };
    if (part) src.start(c.currentTime + delay, part.offset, part.duration);
    else src.start(c.currentTime + delay, region ? region.pad : 0);
    return { src, gain: g };
  }
  function beep(freq: number, ms: number, gain: number, type: OscillatorType = "triangle") {
    const c = context();
    if (!c || !master) return;
    const o = c.createOscillator(),
      g = c.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(gain, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + ms / 1000);
    o.connect(g);
    g.connect(into("feedback"));
    o.start();
    o.stop(c.currentTime + ms / 1000 + 0.02);
  }
  return {
    /** Decode during loading so the first shot never waits for a recording. */
    async prepare() {
      if (context()) await Promise.all(loading.values());
    },
    setVolume(value: number) {
      volume = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
      if (master) master.gain.value = masterLevel();
    },
    /** The site's sound switch (lib/sound.ts soundMuted), as in the 1v1 and Defuse the Bomb. */
    setMuted(value: boolean) {
      muted = value;
      if (master) master.gain.value = masterLevel();
    },
    /** Each kind of sound's level (settings.ts SoundMix), on top of the volume. */
    setMix(value: Partial<SoundMix>) {
      for (const group of SOUND_GROUPS) {
        const v = value[group];
        mix[group] = typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
        if (buses) buses[group].gain.value = mix[group];
        if (wet) wet[group].gain.value = mix[group];
      }
    },
    /** Call on a user gesture (click to play) so the browser allows audio. */
    unlock() {
      const c = context();
      if (c && c.state === "suspended") void c.resume();
    },
    /**
     * The camera, every frame: its place, yaw, and the way it looks (a unit vector; from the yaw
     * alone, level, when not given). Every placed sound is heard from here.
     */
    setListener(
      x: number,
      y: number,
      z: number,
      yaw: number,
      fx = -Math.sin(yaw),
      fy = 0,
      fz = -Math.cos(yaw),
    ) {
      const o = listener;
      o.x = x;
      o.y = y;
      o.z = z;
      o.yaw = yaw;
      const n = Math.hypot(fx, fy, fz) || 1;
      o.fx = fx / n;
      o.fy = fy / n;
      o.fz = fz / n;
      // Up: the world's up, square to the view (looking straight down, the heading's back).
      let ux = -o.fx * o.fy,
        uy = 1 - o.fy * o.fy,
        uz = -o.fz * o.fy;
      const m = Math.hypot(ux, uy, uz);
      if (m < 1e-3) {
        ux = Math.sin(yaw) * Math.sign(o.fy);
        uy = 0;
        uz = Math.cos(yaw) * Math.sign(o.fy);
      } else {
        ux /= m;
        uy /= m;
        uz /= m;
      }
      o.ux = ux;
      o.uy = uy;
      o.uz = uz;
      if (ctx) placeListener(ctx);
    },
    /**
     * Iron Peak Mines: whether a point is in the mine under the mountain (null: no mine). The
     * listener on one side of the rock and a sound on the other is heard through it.
     */
    setUnderTest(test: ((x: number, y: number, z: number) => boolean) | null) {
      underTest = test;
    },
    /**
     * Iron Peak Mines, a few times a second: how far underground the listener is (`amount`
     * 0 … 1: 0 above ground, rising from a portal's mouth inward) and whether in the mine at
     * all. The rock's reverberation and the mine's air follow `amount`; the power station's
     * hum is placed at it; drops of water and, rarely, steel settling are heard near you.
     */
    setUnderground(amount: number, inside: boolean) {
      const c = ctx;
      listenerUnder = inside;
      under = Math.max(0, Math.min(1, amount));
      if (!c || c.state !== "running") return;
      const now = c.currentTime;
      reverbOut?.gain.setTargetAtTime(MINE_SOUND.reverb * under, now, 0.4);
      // The air: a low rumble everywhere in the mine.
      if (under > 0.01 && !mineAirSound) mineAirSound = play("mine-air", null, 0, 0, true);
      mineAirSound?.gain.gain.setTargetAtTime(MINE_SOUND.air * under, now, 1.2);
      if (under <= 0.01 && mineAirSound) {
        mineAirSound.src.stop(now + 4);
        mineAirSound = undefined;
      }
      // The tunnels' own sound (the owner's recording), with the air, from a portal inward.
      if (under > 0.01 && !mineAmbience) mineAmbience = play("mine", null, 0, 0, true);
      mineAmbience?.gain.gain.setTargetAtTime(MINE_SOUND.ambience * under, now, 1.2);
      if (under <= 0.01 && mineAmbience) {
        mineAmbience.src.stop(now + 4);
        mineAmbience = undefined;
      }
      // The power station's fans, where they stand (through the rock as anything else).
      const h = MINE_HUM_AT;
      const d = Math.hypot(h[0] - listener.x, h[1] - listener.y, h[2] - listener.z);
      const { range } = MINE_SOUND.hum;
      if (inside && d < range && !mineHumSound)
        mineHumSound = play("mine-hum", h, range, MINE_SOUND.hum.gain, true, undefined, 0);
      if (mineHumSound) {
        const blocked = occluder?.(listener.x, listener.y, listener.z, h[0], h[1], h[2]) ?? false;
        const level =
          MINE_SOUND.hum.gain * distanceGain(d, range, GENERIC_FALLOFF) * (blocked ? 0.25 : 1);
        mineHumSound.gain.gain.setTargetAtTime(inside ? level : 0, now, 0.5);
        if (!inside || d > range + 15) {
          mineHumSound.src.stop(now + 2);
          mineHumSound = undefined;
        }
      }
      if (!inside || under < 0.5) return;
      // A drop of water somewhere near (in the mine: a point over a floor, under its roof).
      const near = (r0: number, r1: number) => {
        for (let k = 0; k < 6; k++) {
          const a = Math.random() * Math.PI * 2,
            r = r0 + Math.random() * (r1 - r0);
          const x = listener.x + Math.cos(a) * r,
            y = listener.y + 1 + Math.random() * 2,
            z = listener.z + Math.sin(a) * r;
          if (!underTest || underTest(x, y, z)) return [x, y, z] as [number, number, number];
        }
        return null;
      };
      if (now >= nextDrip) {
        const [g0, g1] = MINE_SOUND.drip.gap;
        nextDrip = now + g0 + Math.random() * (g1 - g0);
        const at = near(3, 16);
        if (at)
          play("mine-drip" + (mineVariant++ % 4), at, MINE_SOUND.drip.range, MINE_SOUND.drip.gain);
      }
      if (now >= nextCreak) {
        const [g0, g1] = MINE_SOUND.creak.gap;
        // (Not in the first moments down: the first is a while after you come in.)
        const first = nextCreak === 0;
        nextCreak = now + g0 * (first ? 0.5 : 1) + Math.random() * (g1 - g0);
        const at = first ? null : near(10, 25);
        if (at)
          play(
            "mine-creak" + (mineVariant++ % 3),
            at,
            MINE_SOUND.creak.range,
            MINE_SOUND.creak.gain,
          );
      }
    },
    /** The world's occlusion test for placed sounds (null: none). */
    setOccluder(
      test:
        | ((ax: number, ay: number, az: number, bx: number, by: number, bz: number) => boolean)
        | null,
    ) {
      occluder = test;
    },
    shot(gun: ShotGun, silenced: boolean, at: [number, number, number] | null, hearM: number) {
      const quiet = silenced;
      // The Hunting Rifle with a silencer is the AWP's silenced shot, at the AWP's level.
      const base = gun === "m4a1s" ? "m4" : gun === "hunting" && quiet ? "awp" : gun;
      const k = (base + (quiet ? "-s" : "")) as ShotKey;
      const gain = at ? 0.9 : gun === "deagle" || gun === "spas12" ? 0.85 : 0.75;
      // Others': by the gun's class, to the range the server sent it within (`hearM`, already
      // shortened for a silencer by combat.ts: it was shortened here a second time, and a
      // silenced shot fell silent at a fifth of the range it was sent to).
      const falloff = quiet ? SHOT_FALLOFF.silenced : SHOT_FALLOFF[SHOT_CLASS[gun] ?? "rifle"];
      play(k, at, hearM, (quiet ? gain * 0.8 : gain) * 0.85, false, undefined, 0, falloff, true);
      // The AWP: the report, then the bolt cycle on the same timeline (as in 1v1/5v5: own at
      // 0.75 of the shot, others' heard up close).
      if (gun === "awp" || gun === "hunting")
        play(
          "bolt",
          at,
          30,
          at ? 0.4 * 0.9 : 0.75 * 0.75,
          false,
          undefined,
          0,
          GENERIC_FALLOFF,
          true,
        );
      if (!at)
        play(
          "casing",
          null,
          0,
          0.1125,
          false,
          undefined,
          gun === "awp" || gun === "hunting" ? 1.05 : 0.35,
        );
    },
    /** AWP zoom in / out click (own, quiet, centred; as in 1v1/5v5). */
    zoom(entering: boolean) {
      play(entering ? "awpZoomIn" : "awpZoomOut", null, 0, 0.22);
    },
    /**
     * The SPAS-12 is loaded shell by shell (own, centred): the gun rolled over ("start"), each
     * shell past the shell stop ("shell", a different one each time), the bolt let go on an
     * empty gun ("bolt"). The caller times them on the reload clip (br-arena.ts).
     */
    shellReload(cue: "start" | "shell" | "bolt") {
      const slot =
        cue === "start"
          ? SPAS12_CUES.start
          : cue === "bolt"
            ? SPAS12_CUES.bolt
            : SPAS12_CUES.shells[shellVariant++ % SPAS12_CUES.shells.length]!;
      play("spas12Reload", null, 10, cue === "start" ? 0.45 : 0.6, false, {
        offset: SPAS12_CUES.pad + slot * SPAS12_CUES.slot,
        duration: SPAS12_CUES.slot,
      });
    },
    reload(gun: "ak47" | "m4" | "awp" | "hunting" | "mp5" | "deagle", empty = false) {
      const key =
        gun === "awp" || gun === "hunting"
          ? (`reload-awp${empty ? "-empty" : ""}` as const)
          : gun === "m4"
            ? "reload-m4"
            : gun === "mp5" || gun === "deagle"
              ? (`reload-${gun}${empty ? "-empty" : ""}` as const)
              : "reload-ak";
      reloadVoice?.src.stop();
      reloadVoice = play(key, null, 10, 0.6);
    },
    /** A reload broken off (a switch, a shot of the shotgun's): its sound stops with it (1v1/5v5). */
    stopReload() {
      const c = context();
      if (reloadVoice && c) {
        reloadVoice.gain.gain.setTargetAtTime(0, c.currentTime, 0.03);
        reloadVoice.src.stop(c.currentTime + 0.15);
      }
      reloadVoice = undefined;
    },
    /**
     * A footstep (own: centred; others': at them) by its pace (spatial-audio.ts STEP_PACE):
     * how loud and how far it carries. `reach` scales the range (a perk's quiet steps).
     */
    step(
      surface: FootstepSurface,
      at: [number, number, number] | null,
      pace: Pace = "run",
      reach = 1,
    ) {
      const key = "step" + (stepVariant++ % 4) + (surface === "concrete" ? "" : "-" + surface);
      const P = STEP_PACE[pace];
      play(key, at, P.range * reach, at ? P.gain : P.own, false, undefined, 0, P, true);
    },
    /**
     * A pull of a crawl (own: centred; others': at them), a different one each time. Played as
     * the pull begins in the crawl's cycle (prone-clip.ts: the body goes forward over the
     * hands), so the sound keeps the crawl's own pace in every direction and stops when the
     * body does. Quieter and nearer than a crouched step (spatial-audio.ts CRAWL_SOUND).
     * `pace` 0 … 1 of the full crawl: a slow one is quieter.
     */
    crawl(at: [number, number, number] | null, pace = 1) {
      const i = crawlVariant++;
      const slot = (i * 3) % CRAWL_PULLS.count;
      const level = 0.6 + 0.4 * Math.max(0, Math.min(1, pace));
      play(
        "crawl",
        at,
        CRAWL_SOUND.range,
        (at ? CRAWL_SOUND.gain : CRAWL_SOUND.own) * level * (i % 2 ? 0.85 : 1),
        false,
        { offset: CRAWL_PULLS.pad + slot * CRAWL_PULLS.slot, duration: CRAWL_PULLS.length },
        0,
        CRAWL_SOUND,
        true,
      );
    },
    /**
     * A hand or boot on a ladder's rung (own: centred; others': at them), a different contact
     * each time; hands (every other one) a little louder than boots.
     */
    ladderStep(at: [number, number, number] | null) {
      const i = ladderVariant++;
      const slot = (i * 7) % LADDER_STEPS.count;
      play("ladderSteps", at, 30, (at ? 0.6 : 0.42) * (i % 2 ? 0.7 : 1), false, {
        offset: LADDER_STEPS.pad + slot * LADDER_STEPS.slot,
        duration: LADDER_STEPS.slot,
      });
    },
    /**
     * A hand taking the climbing rope (own: centred; others': at them): the grab and the
     * rope's creak as the pull goes on to the next grab, a different one each time. Played as
     * each hand closes on the rope (rope-climb.ts: twice a cycle, 0.75 m of rope apart), so it
     * keeps the climb's own pace at any speed, up or down, and stops when the climber does.
     * `pace` 0 … 1 of the full climbing speed: a slow climb is quieter.
     */
    ropeGrab(at: [number, number, number] | null, pace = 1) {
      const i = ropeVariant++;
      const slot = (i * 3) % ROPE_GRABS.count;
      const level = 0.55 + 0.45 * Math.max(0, Math.min(1, pace));
      play("ropeGrabs", at, 34, (at ? 0.75 : 0.5) * level * (i % 2 ? 0.88 : 1), false, {
        offset: ROPE_GRABS.pad + slot * ROPE_GRABS.slot,
        duration: ROPE_GRABS.slot,
      });
    },
    /**
     * A wall jump on a rappel (own: centred; others': at them): the rope running through the
     * device as the body drops, a different run each time. Played as the boots leave the wall.
     */
    rappelZip(at: [number, number, number] | null) {
      const slot = (zipVariant++ * 2) % RAPPEL_ZIPS.count;
      play("rappelZips", at, 38, at ? 0.7 : 0.5, false, {
        offset: RAPPEL_ZIPS.pad + slot * RAPPEL_ZIPS.slot,
        duration: RAPPEL_ZIPS.length,
      });
    },
    /** Taking hold of the zip-line's handle (own: centred; others': at them). */
    zipEnter(at: [number, number, number] | null) {
      play("zipEnter", at, 40, at ? 0.55 : 0.7);
    },
    /**
     * The ride's sound, every frame while on the zip-line (null: off it): the glide loop for the
     * whole ride, louder and a little higher with the speed (0..1 of cruise), and the wind
     * rising with it. Fades out as the rider drops off at the end.
     */
    zipRide(speed: number | null) {
      const c = ctx;
      if (speed === null) {
        for (const s of [zipGlide, zipWind])
          if (s && c) {
            s.gain.gain.setTargetAtTime(0, c.currentTime, 0.12);
            s.src.stop(c.currentTime + 0.6);
          }
        zipGlide = zipWind = undefined;
        return;
      }
      if (context()?.state !== "running") return;
      zipGlide ??= play("zipGlide", null, 0, 0.0001, true);
      zipWind ??= play("wind", null, 0, 0.0001, true);
      if (!ctx) return;
      const v = Math.max(0, Math.min(1.2, speed));
      zipGlide?.gain.gain.setTargetAtTime(0.25 + 0.45 * Math.min(1, v), ctx.currentTime, 0.15);
      zipGlide?.src.playbackRate.setTargetAtTime(0.88 + 0.16 * v, ctx.currentTime, 0.2);
      zipWind?.gain.gain.setTargetAtTime(0.32 * v * v, ctx.currentTime, 0.25);
    },
    parachuteLand() {
      play("parachuteLand", null, 0, 0.55);
    },
    /** One opening per deployment, including auto-deploy; corrections never restart it. */
    setParachuteOpen(open: boolean) {
      if (open) {
        // Do not queue an opening behind autoplay; retry on a frame after a user unlocks it.
        if (context()?.state !== "running") return;
        // Retry while the buffer is loading, but never replay a completed opening.
        if (!parachuteOpen || !parachuteSound) parachuteSound = play("parachute", null, 0, 0.42);
        windSound ??= play("wind", null, 0, 0.18, true);
        parachuteOpen = true;
      } else {
        parachuteOpen = false;
        if (parachuteSound && ctx) {
          parachuteSound.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
          parachuteSound.src.stop(ctx.currentTime + 0.2);
          parachuteSound = undefined;
        }
        if (windSound && ctx) {
          windSound.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
          windSound.src.stop(ctx.currentTime + 0.2);
          windSound = undefined;
        }
      }
    },
    /**
     * Swimming (own): the water loop while in the water, quiet treading water and fuller with
     * the stroke (`stroke` 0..1, the speed over swimming speed); fades out on leaving it.
     */
    setSwimming(swimming: boolean, stroke: number, base = 0.12) {
      const c = ctx;
      if (swimming) {
        if (context()?.state !== "running") return;
        const level = base + 0.28 * stroke;
        // The first splash is heard at once (the level used to fade in from silence).
        const fresh = !swimSound;
        swimSound ??= play("swim", null, 0, level, true);
        if (swimSound && c)
          swimSound.gain.gain.setTargetAtTime(level, c.currentTime, fresh ? 0.02 : 0.1);
      } else if (swimSound && c) {
        swimSound.gain.gain.setTargetAtTime(0, c.currentTime, 0.12);
        swimSound.src.stop(c.currentTime + 0.6);
        swimSound = undefined;
      }
    },
    /**
     * Where you are (each 0..1): among trees (`forest`), up on the snow mountain (`snow`), in or
     * near Forgotten Ruins' jungle (`jungle`, which takes the forest's place there), in a town by
     * the sea (`seagulls`). Each loop starts once it is wanted and drifts to its level over a
     * couple of seconds, so walking into a wood, up the mountain or into a harbour town fades it
     * in rather than switching it on.
     */
    setAmbience(forest: number, snow: number, jungle = 0, seagulls = 0) {
      const c = ctx;
      if (!c || c.state !== "running") return;
      for (const [key, amount] of [
        ["forest", forest * (1 - jungle)],
        ["snow", snow],
        ["jungle", jungle],
        ["seagulls", seagulls],
      ] as const) {
        const level = AMBIENCE_GAIN[key] * Math.max(0, Math.min(1, amount));
        if (!ambience[key] && level <= 0.001) continue;
        let sound = ambience[key];
        if (!sound) {
          sound = play(key, null, 0, 0, true);
          if (!sound) continue; // Still loading: try again on the next measurement.
          ambience[key] = sound;
        }
        sound.gain.gain.setTargetAtTime(level, c.currentTime, 1.2);
      }
    },
    /**
     * Water close by (0 … 1: 1 at its edge or in it, 0 from fifteen yards off): light waves on
     * the shore, fading in as you come down to the water. The loop starts at the point of the
     * water's own clock, so its waves arrive as the foam on the bank does.
     */
    setShore(amount: number) {
      const c = ctx;
      if (!c || c.state !== "running") return;
      const level = WAVES_GAIN * Math.max(0, Math.min(1, amount));
      if (!shore && level <= 0.001) return;
      if (!shore) {
        const buf = buffers.get("waves");
        if (!buf || !master) return; // Still loading: try again on the next measurement.
        const src = c.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.loopStart = AMBIENCE_LOOPS.waves.pad;
        src.loopEnd = AMBIENCE_LOOPS.waves.pad + WAVES_LOOP_S;
        const gain = c.createGain();
        gain.gain.value = 0;
        src.connect(gain);
        gain.connect(into("ambience"));
        src.start(0, AMBIENCE_LOOPS.waves.pad + (waterClock() % WAVES_LOOP_S));
        shore = { src, gain };
      }
      shore.gain.gain.setTargetAtTime(level, c.currentTime, 0.6);
      if (level <= 0.001 && shoreQuietAt === 0) shoreQuietAt = c.currentTime;
      else if (level > 0.001) shoreQuietAt = 0;
      // Away from water for a while: let the loop go (it starts again in step when wanted).
      if (shoreQuietAt && c.currentTime - shoreQuietAt > 6) {
        shore.src.stop();
        shore = undefined;
        shoreQuietAt = 0;
      }
    },
    /** Cabin ambience exists only while this player is aboard, never during freefall. */
    setPlaneAboard(aboard: boolean) {
      if (aboard) {
        airplaneSound ??= play("airplane", null, 0, captainSound ? 0.2 : 0.5, true);
      } else if (airplaneSound && ctx) {
        airplaneSound.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
        airplaneSound.src.stop(ctx.currentTime + 0.3);
        airplaneSound = undefined;
      }
    },
    /** Called after an unobscured plane frame. Never queue speech behind loading/autoplay. */
    captain(planePresented: boolean) {
      if (!planePresented) {
        if (captainSound && ctx) {
          captainSound.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
          captainSound.src.stop(ctx.currentTime + 0.2);
          captainSound = undefined;
          airplaneSound?.gain.gain.setTargetAtTime(0.5, ctx.currentTime, 0.15);
        }
        return;
      }
      if (captainPlayed || context()?.state !== "running") return;
      const speech = play("captain", null, 0, 0.9);
      if (!speech || !ctx) return; // Buffer still loading: retry on the next visible frame.
      captainPlayed = true;
      captainSound = speech;
      airplaneSound?.gain.gain.setTargetAtTime(0.2, ctx.currentTime, 0.1);
      speech.src.onended = () => {
        if (captainSound !== speech) return;
        captainSound = undefined;
        if (ctx) airplaneSound?.gain.gain.setTargetAtTime(0.5, ctx.currentTime, 0.15);
      };
    },
    /** Recorded ignition/idle/driving, keyed by the confirmed driver's vehicle id. */
    engine(vehicle: VehicleSound | null, throttle = 0) {
      const c = context();
      if (!c || !master) return;
      vehicleAudio ??= createVehicleAudio(c, into("vehicles"), (key) => buffers.get(key));
      vehicleAudio.update(vehicle, throttle);
    },
    /**
     * Other vehicles' engines (vehicle-audio.ts createRemoteEngines), every frame: the vehicles
     * shown but the one you drive, `count` of `sources`, and the frame's length (ms).
     */
    engines(sources: readonly EngineSource[], count: number, dtMs: number) {
      const c = ctx;
      if (!c || !master) return;
      remoteEngines ??= createRemoteEngines(c, into("vehicles"), (key) => buffers.get(key));
      remoteEngines.update(sources, count, listener, dtMs);
    },
    /**
     * The aircraft's engine (aircraft-audio.ts): every frame, the aircraft as drawn (null: none),
     * whether this player is aboard, and the server's clock (the starter's).
     */
    aircraft(a: AircraftSound | null, inside: boolean, serverNow: number) {
      const c = context();
      if (!c || !master) return;
      aircraftAudio ??= createAircraftAudio(c, into("vehicles"), (key) => buffers.get(key));
      aircraftAudio.update(a, inside, listener, serverNow);
    },
    grenade(kind: GrenadeCue, at: [number, number, number] | null = null) {
      context();
      // By the distance for every player (grenade-audio.ts grenadeHearing, as in 1v1/5v5),
      // muffled through walls and floors.
      const h = grenadeHearing(kind);
      for (const v of grenadeVoices(kind, (name) => buffers.has(name)))
        play(v.sample, at, h.range, v.gain, false, v.part, 0, h.falloff, !!at);
    },
    /** Own first-person Karambit cue (the animator's), centred. */
    knifeCue(name: string) {
      const cue = KNIFE_CUES[name];
      if (cue) play(cue[0], null, 0, cue[1]);
    },
    /** Someone else's swing, in 3D within its hearing range. */
    knifeSwing(attack: "slash" | "stab", at: [number, number, number], hearM: number) {
      const cue = KNIFE_CUES[attack]!;
      play(cue[0], at, hearM, cue[1] * 1.4, false, undefined, 0, GENERIC_FALLOFF, true);
    },
    /** The blade connecting (own hits, centred). */
    knifeHit() {
      play("knifeHit", null, 0, 0.32);
    },
    boom(at: [number, number, number]) {
      play("boom", at, 220, 0.8, false, undefined, 0, BLAST_FALLOFF);
    },
    /** Picking an item up (own, centred). */
    pickup() {
      play("pickup", null, 0, 0.55);
    },
    /** Looting the Tactical Tablet (own, centred; in place of the plain pickup). */
    tabletLoot() {
      play("tabletLoot", null, 0, 0.6);
    },
    /** A door opening or closing, in 3D at the door. */
    door(at: [number, number, number]) {
      play("door", at, 35, 0.7, false, undefined, 0, GENERIC_FALLOFF, true);
    },
    /**
     * Taking Painkillers (painkiller-anim.ts PAINKILLER_CUES): yours unplaced, another player's
     * at them, heard only close by (PAINKILLER_RANGE_M) and muffled through walls.
     */
    painkiller(cue: PainkillerCue, at: [number, number, number] | null) {
      // (The owner's recording only: the rest of the use is silent.)
      if (!PAINKILLER_RECORDED.has(cue)) return;
      play(
        `pk-${cue}`,
        at,
        PAINKILLER_RANGE_M,
        at ? 0.8 : 0.42,
        false,
        undefined,
        0,
        GENERIC_FALLOFF,
        !!at,
      );
    },
    /** A window pane breaking, in 3D at the pane (heard across the block). */
    glass(at: [number, number, number]) {
      play("glass", at, 80, 0.8);
    },
    /**
     * A rail fence section breaking, in 3D at the section (heard across the field): one of the
     * recording's two breaks, the same one for everyone (by where the section stands).
     */
    fence(at: [number, number, number]) {
      play("fence", at, 70, 0.75, false, fenceBreak(at));
    },
    denied() {
      beep(220, 120, 0.1, "square");
    },
    /** Own hit on an enemy: the owner's hit-marker recording (a little brighter on the head). */
    hit(head: boolean) {
      play("hitMarker", null, 0, head ? 0.42 : 0.35);
    },
    /** An enemy's bullet went close by (shot-awareness.ts): kept quiet, as awareness. */
    shotAt() {
      play("shotAt", null, 0, 0.25);
    },
    armourBreak() {
      beep(420, 160, 0.14, "sawtooth");
    },
    healed() {
      beep(523, 90, 0.1);
      setTimeout(() => beep(784, 120, 0.1), 80);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      vehicleAudio?.dispose();
      remoteEngines?.dispose();
      aircraftAudio?.dispose();
      parachuteSound?.src.stop();
      windSound?.src.stop();
      parachuteSound = windSound = undefined;
      zipGlide?.src.stop();
      zipWind?.src.stop();
      zipGlide = zipWind = undefined;
      for (const a of Object.values(ambience)) a?.src.stop();
      mineAirSound?.src.stop();
      mineHumSound?.src.stop();
      mineAirSound = mineHumSound = undefined;
      void ctx?.close();
    },
  };
}
