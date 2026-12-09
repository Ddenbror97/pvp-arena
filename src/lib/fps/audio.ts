import {
  grenadeSamples,
  grenadeVoices,
  GRENADE_RECORDINGS,
  type GrenadeCue,
  type GrenadeRecording,
  type GrenadeSoundOptions,
  type GrenadeSample,
} from "./grenades/grenade-audio";
import { STEP_VARIANTS } from "./footstep-surfaces";
import { damageImpact, damageSamples, type DamageImpact } from "./damage-audio";
import type { KnifeAttack, MatchState, Seat, Weapon } from "./protocol";
/**
 * First-person Karambit animation cues (art/blender/karambit) → sample and level. Passive idle
 * flourishes stay quiet; the swings are the loud ones.
 */
const KNIFE_CUES: Record<string, { sample: Sample; gain: number }> = {
  equip: { sample: "knifeEquip", gain: 0.3 },
  flip: { sample: "knifeFlip", gain: 0.12 },
  spin: { sample: "knifeSpin", gain: 0.13 },
  catch: { sample: "knifeCatch", gain: 0.16 },
  "catch-soft": { sample: "knifeCatchSoft", gain: 0.1 },
  cloth: { sample: "knifeCloth", gain: 0.08 },
  slash: { sample: "knifeSlash", gain: 0.42 },
  stab: { sample: "knifeStab", gain: 0.46 },
};
import { footstepPan, STEP_RECORDINGS } from "./footsteps";
import { fetchSample, footstepVariants, masterChain } from "./audio-core";
import { SOUND_GROUPS, type SoundGroup, type SoundMix } from "./settings";
import { distanceFilter } from "./spatial-audio";
import { characterSide } from "./sides";
import { consumeShotPrediction } from "./trigger-feedback";
import { primaryOf, type Primary } from "./primary";
import { drawnGun } from "./simulation";
import { shellReloadCue, SPAS12_CUES, type ShellCue } from "./shotgun-client";
const SAMPLES = {
  /** The owner's hit-marker and "being shot at" recordings (2026-11-10, ATTRIBUTION.md). */
  hitMarker: "hit-marker-v1.wav",
  shotAt: "shot-at-v1.wav",
  rifleA: "ak47-reference-v1.wav",
  reloadEmpty: "ak-reload-reference-empty-v1.wav",
  reloadTactical: "ak-reload-reference-tactical-v1.wav",
  /** Police (seat A) suppressed M4A1 and its reloads (scripts/fps/build-m4-audio.mjs). */
  rifleM4: "m4a1-suppressed-v1.wav",
  m4ReloadEmpty: "m4-reload-empty-v2.wav",
  m4ReloadTactical: "m4-reload-tactical-v2.wav",
  /** Karambit (scripts/fps/build-knife-audio.mjs): original procedural effects. */
  knifeEquip: "knife-equip-v2.wav",
  knifeFlip: "knife-flip-v1.wav",
  knifeSpin: "knife-spin-v1.wav",
  knifeCatch: "knife-catch-v1.wav",
  knifeCatchSoft: "knife-catch-soft-v1.wav",
  knifeCloth: "knife-cloth-v1.wav",
  knifeSlash: "knife-slash-v1.wav",
  knifeStab: "knife-stab-v1.wav",
  knifeHit: "knife-hit-v1.wav",
  knifeWall: "knife-wall-v1.wav",
  ...STEP_RECORDINGS,
  /** AWP: the owner-supplied shot; recorded bolt cycle; magazine handling from build-awp-audio.mjs. */
  awpShot: "awp-shot-v2.wav",
  awpBolt: "awp-bolt-v2.wav",
  casing: "casing-ground-v2.wav",
  awpReload: "awp-reload-tactical-v4.wav",
  awpReloadEmpty: "awp-reload-empty-v5.wav",
  awpZoomIn: "awp-zoom-in-v1.wav",
  awpZoomOut: "awp-zoom-out-v1.wav",
  awpDraw: "awp-draw-v1.wav",
  /** MP5 and Desert Eagle: the owner's recordings (scripts/fps/build-br-smg-pistol-audio.mjs, shared with the BR). */
  mp5Shot: "br-mp5-v2.wav",
  mp5Reload: "br-mp5-reload-tactical-v2.wav",
  mp5ReloadEmpty: "br-mp5-reload-empty-v2.wav",
  deagleShot: "br-deagle-v2.wav",
  deagleReload: "br-deagle-reload-tactical-v2.wav",
  deagleReloadEmpty: "br-deagle-reload-empty-v2.wav",
  /**
   * The Hunting Rifle (the AWP's bolt and reloads) and the SPAS-12 (its reload a cue a shell):
   * the owner's recordings, shared with the battle royale (build-br-hunting-audio.mjs,
   * build-br-spas12-audio.mjs).
   */
  huntingShot: "br-hunting-shot-v1.wav",
  spas12Shot: "br-spas12-v1.wav",
  spas12Reload: "br-spas12-reload-v1.wav",
} as const;
/**
 * Bomb Defusal voice lines (owner-supplied recordings, loudness-matched). Loaded only by the
 * Bomb Defusal match (`createCombatAudio(…, { bomb: true })`), never by the 1v1.
 */
const BOMB_SAMPLES = {
  c4KeyRecorded0: "c4-keypad-0-v1.wav",
  c4KeyRecorded1: "c4-keypad-1-v1.wav",
  c4KeyRecorded2: "c4-keypad-2-v1.wav",
  c4Explosion: "c4-explosion-v1.wav",
  voiceTPlanting: "voice-t-planting-v1.wav",
  voicePDefuse: "voice-p-defuse-v1.wav",
  voiceTerroristWin: "voice-terrorist-win-v1.mp3",
  voicePoliceWin: "voice-police-win-v1.mp3",
  voiceBombPlanted: "voice-bomb-planted-v1.mp3",
  voiceBombDefused: "voice-bomb-defused-v1.wav",
} as const;
type Sample =
  | keyof typeof SAMPLES
  | keyof typeof BOMB_SAMPLES
  | `step${number}-${(typeof STEP_VARIANTS)[number]}`
  | `hurt-${DamageImpact}-${number}`
  | "elimination"
  | "casing"
  | "beep"
  | "explosion"
  | "c4Key"
  | "c4Confirm"
  | "c4Handle"
  | "c4Place"
  | GrenadeSample
  | GrenadeRecording;
export type { GrenadeCue } from "./grenades/grenade-audio";

/**
 * Which level a sample plays on (settings.ts SOUND_SLIDERS: the 1v1 shows weapons, footsteps
 * and hits; Defuse the Bomb the bomb and the announcer too). Everything not named here is a
 * weapon's: shots, reloads, the knife, the AWP's handling, casings and grenades.
 */
export function combatSoundGroup(name: string): SoundGroup {
  if (name.startsWith("step")) return "footsteps";
  if (
    name === "hitMarker" ||
    name === "shotAt" ||
    name === "elimination" ||
    name.startsWith("hurt-")
  )
    return "feedback";
  if (name.startsWith("voice")) return "voice";
  if (
    name === "beep" ||
    name === "explosion" ||
    name === "c4Explosion" ||
    name.startsWith("c4Key") ||
    name === "c4Confirm" ||
    name === "c4Handle" ||
    name === "c4Place"
  )
    return "objective";
  return "weapons";
}
type Sides = Pick<MatchState, "round" | "bestOf" | "sideVersion">;
export type CombatAudio = ReturnType<typeof createCombatAudio>;
/** Recorded, normalized samples; one shared decode per sample and a bounded voice budget. */
export function createCombatAudio(
  presentation?: () => { yaw: number; poseAt: number } | undefined,
  options: { bomb?: boolean } = {},
) {
  const bombMode = !!options.bomb;
  const context = new AudioContext({ latencyHint: "interactive" });
  const { master, compressor } = masterChain(context, {
    gain: 0.55,
    threshold: -16,
    knee: 12,
    ratio: 4,
    attack: 0.003,
    release: 0.15,
  });
  const echo = context.createDelay(0.3),
    echoGain = context.createGain(),
    echoFilter = context.createBiquadFilter();
  echo.delayTime.value = 0.105;
  echoGain.gain.value = 0.13;
  echoFilter.type = "lowpass";
  echoFilter.frequency.value = 1800;
  echo.connect(echoFilter);
  echoFilter.connect(echoGain);
  echoGain.connect(master);
  // One level per kind of sound (settings.ts SoundMix), each into the master.
  const buses = Object.fromEntries(
    SOUND_GROUPS.map((group) => {
      const bus = context.createGain();
      bus.connect(master);
      return [group, bus];
    }),
  ) as Record<SoundGroup, GainNode>;
  const buffers = new Map<Sample, AudioBuffer>(),
    voices = new Set<AudioBufferSourceNode>(),
    played = { shots: 0, steps: 0, hits: 0, reloads: 0 };
  const pendingSteps: Array<{
    at: number;
    queued: number;
    sample: Sample;
    gain: number;
    pan: number;
    bearing?: number | undefined;
    occluded: boolean;
    distance?: number | undefined;
  }> = [];
  const spatialVoices = new Map<
    AudioBufferSourceNode,
    { panner: StereoPannerNode; bearing: number }
  >();
  let stepAnimation = 0;
  function updateSteps() {
    stepAnimation = 0;
    if (disposed) return;
    const view = presentation?.(),
      now = performance.now();
    for (let i = 0; i < pendingSteps.length;) {
      const step = pendingSteps[i]!;
      // Never play a reconnect/background backlog as a burst of footsteps.
      if (now - step.queued > 300 || (view && view.poseAt - step.at > 250)) {
        pendingSteps.splice(i, 1);
        continue;
      }
      if (view && view.poseAt > 0 && step.at > view.poseAt) {
        i++;
        continue;
      }
      pendingSteps.splice(i, 1);
      play(step.sample, step.gain, step.pan, step.occluded, 1, 0, 0, step.bearing, step.distance);
    }
    if (view)
      for (const voice of spatialVoices.values())
        voice.panner.pan.setTargetAtTime(
          footstepPan(voice.bearing, view.yaw),
          context.currentTime,
          0.01,
        );
    if (pendingSteps.length || spatialVoices.size)
      stepAnimation = requestAnimationFrame(updateSteps);
  }
  function scheduleSteps() {
    if (!stepAnimation) stepAnimation = requestAnimationFrame(updateSteps);
  }
  let reloadVoice: AudioBufferSourceNode | undefined;
  let reloadEnd = 0;
  /** The SPAS-12: whether its reload began on an empty tube (the bolt runs home at the end). */
  let shellEmpty = false,
    shellVariant = 0;
  const predicted = new Map<number, number>();
  // Damage is dry and centred, independent of the shooter's distance or occlusion.
  for (const kind of ["body", "armor", "head"] as const) {
    for (let variant = 0; variant < 3; variant++) {
      const data = damageSamples(context.sampleRate, kind, variant);
      const buffer = context.createBuffer(1, data.length, context.sampleRate);
      buffer.copyToChannel(data, 0);
      buffers.set(`hurt-${kind}-${variant}`, buffer);
    }
  }
  let damageVariant = 0;
  function hurt(zone?: string, armored = false) {
    played.hits++;
    play(`hurt-${damageImpact(zone, armored)}-${damageVariant++ % 3}`, 0.72, 0, false);
  }
  // Short elimination cue, generated once per context.
  // Use the same bounded voice pool and mute controls as recorded samples.
  for (const name of ["elimination"] as const) {
    const duration = 0.3;
    const buffer = context.createBuffer(
      1,
      Math.ceil(context.sampleRate * duration),
      context.sampleRate,
    );
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      const t = i / context.sampleRate;
      const envelope = Math.min(1, t / 0.004) * Math.exp(-t * 15);
      samples[i] =
        envelope * (0.7 * Math.sin(2 * Math.PI * 330 * t) + 0.3 * (Math.random() * 2 - 1));
    }
    buffers.set(name, buffer);
  }
  {
    // Bomb Defusal: the planted bomb's beep (a short 2.1 kHz chirp) and its detonation (a
    // low-passed noise burst with a long tail). Generated once, like the cues above.
    const beep = context.createBuffer(1, Math.ceil(context.sampleRate * 0.11), context.sampleRate),
      b = beep.getChannelData(0);
    for (let i = 0; i < b.length; i++) {
      const t = i / context.sampleRate;
      b[i] = Math.min(1, t / 0.003) * Math.exp(-t * 30) * Math.sin(2 * Math.PI * 2100 * t);
    }
    buffers.set("beep", beep);
    const boom = context.createBuffer(1, Math.ceil(context.sampleRate * 2.2), context.sampleRate),
      e = boom.getChannelData(0);
    let low = 0;
    for (let i = 0; i < e.length; i++) {
      const t = i / context.sampleRate;
      low += (Math.random() * 2 - 1 - low) * 0.035;
      e[i] =
        Math.min(1, t / 0.01) *
        Math.exp(-t * 2.2) *
        (low * 6 + 0.5 * Math.sin(2 * Math.PI * 48 * t));
    }
    buffers.set("explosion", boom);
    // First-person C4 plant: a rubber keypad click (soft membrane snap over a short low
    // thump), the confirmation tone (two rising chirps), a glove-on-casing handling rustle and
    // the device set down on the ground. All synthesized here; no recorded assets.
    const make = (seconds: number, sample: (t: number, i: number) => number, name: Sample) => {
      const buffer = context.createBuffer(
        1,
        Math.ceil(context.sampleRate * seconds),
        context.sampleRate,
      );
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = sample(i / context.sampleRate, i);
      buffers.set(name, buffer);
    };
    let click = 0;
    make(
      0.05,
      (t) => {
        click += (Math.random() * 2 - 1 - click) * 0.45;
        return (
          Math.min(1, t / 0.0008) *
          (0.55 * click * Math.exp(-t * 260) +
            0.45 * Math.sin(2 * Math.PI * 180 * t) * Math.exp(-t * 90))
        );
      },
      "c4Key",
    );
    make(
      0.32,
      (t) => {
        const second = t >= 0.14;
        const u = second ? t - 0.14 : t;
        const f = second ? 2350 : 1750;
        return (
          Math.min(1, u / 0.003) *
          Math.exp(-u * 22) *
          Math.sin(2 * Math.PI * f * u) *
          (u < 0.13 ? 1 : 0)
        );
      },
      "c4Confirm",
    );
    let rustle = 0;
    make(
      0.22,
      (t) => {
        rustle += (Math.random() * 2 - 1 - rustle) * 0.08;
        return Math.sin(Math.PI * Math.min(1, t / 0.22)) * rustle * 2.2;
      },
      "c4Handle",
    );
    let scrape = 0;
    make(
      0.4,
      (t) => {
        scrape += (Math.random() * 2 - 1 - scrape) * 0.12;
        return (
          Math.min(1, t / 0.004) *
          (0.9 * Math.sin(2 * Math.PI * 70 * t) * Math.exp(-t * 28) +
            scrape * 1.4 * Math.exp(-t * 9))
        );
      },
      "c4Place",
    );
  }
  for (const [name, buffer] of grenadeSamples(context)) buffers.set(name, buffer);
  let localSeat: Seat | null = null,
    sides: Sides | null = null;
  /** The Police side carries the suppressed M4A1 (sides swap at halftime); Terrorists the AK. */
  const m4Seat = (seat: Seat | null | undefined) =>
    !!seat && (sides ? characterSide(sides, seat) : seat) === "A";
  const shot = (
    weapon: Weapon,
    gain = 0.62,
    pan = 0,
    occluded = false,
    seat?: Seat | null,
    attack?: KnifeAttack,
    primary?: Primary,
    bearing?: number,
    distance?: number,
  ) => {
    played.shots++;
    if (weapon === "knife") {
      play(
        attack === "stab" ? "knifeStab" : "knifeSlash",
        gain * 0.6,
        pan,
        occluded,
        1,
        0,
        0,
        bearing,
        distance,
      );
      return;
    }
    if (weapon === "sidearm" || (weapon === "rifle" && primary === "mp5")) {
      const deagle = weapon === "sidearm";
      play(
        deagle ? "deagleShot" : "mp5Shot",
        deagle ? Math.min(0.8, gain * 1.1) : gain,
        pan,
        occluded,
        deagle ? 1 : 0.98 + (played.shots % 5) * 0.01,
        0,
        0,
        bearing,
        distance,
      );
      if (seat === localSeat && gain > 0.3)
        play(
          "casing",
          0.04,
          0.35,
          false,
          (deagle ? 0.78 : 1.02) + (played.shots % 5) * 0.03,
          0,
          0.3 + (played.shots % 4) * 0.05,
        );
      return;
    }
    if (weapon === "rifle" && primary === "spas12") {
      play("spas12Shot", Math.min(0.8, gain * 1.05), pan, occluded, 1, 0, 0, bearing, distance);
      if (seat === localSeat && gain > 0.3)
        play("casing", 0.035, 0.35, false, 0.62 + (played.shots % 3) * 0.03, 0, 0.36);
      return;
    }
    if (primary === "awp" || primary === "hunting") {
      // The report, then the bolt cycle on the same timeline (heard only up close).
      // The supplied recording is ~4 dB louder (LUFS) than the AK reference: about 2 dB over
      // the AK at the same gain, played as recorded (no pitch variation).
      play(
        primary === "hunting" ? "huntingShot" : "awpShot",
        Math.min(0.75, gain * 1.08),
        pan,
        occluded,
        1,
        0,
        0,
        bearing,
        distance,
      );
      if (seat === localSeat) play("casing", 0.045, 0.35, false, 1, 0, 1.05);
      if (seat === localSeat || gain > 0.3)
        play(
          "awpBolt",
          gain * (seat === localSeat ? 0.75 : 0.4),
          pan,
          occluded,
          1,
          0,
          0,
          bearing,
          distance,
        );
      return;
    }
    const m4 = weapon === "rifle" && m4Seat(seat);
    play(m4 ? "rifleM4" : "rifleA", gain, pan, occluded, 1, 0, 0, bearing, distance);
    // Own rifle: the ejected case lands a moment later, just right of the player (the AK's
    // bigger 7.62×39 case rings lower than the M4's 5.56).
    if (weapon === "rifle" && seat === localSeat && gain > 0.3)
      play(
        "casing",
        m4 ? 0.05 : 0.045,
        0.35,
        false,
        (m4 ? 0.94 : 0.8) + (played.shots % 5) * 0.03,
        0,
        0.32 + (played.shots % 4) * 0.05,
      );
  };
  let loading: Promise<void> | undefined,
    muted = false,
    volume = 1,
    disposed = false,
    lastEvent = -1,
    lastTick = -1,
    lastRound = 0;
  const load = (): Promise<void> => {
    if (disposed) return Promise.resolve();
    if (loading) return loading;
    loading = Promise.all(
      (
        Object.entries(
          options.bomb
            ? { ...SAMPLES, ...GRENADE_RECORDINGS, ...BOMB_SAMPLES }
            : { ...SAMPLES, ...GRENADE_RECORDINGS },
        ) as [Sample, string][]
      )
        .filter(([name]) => !buffers.has(name))
        .map(async ([name, file]) => {
          try {
            const buffer = await fetchSample(context, "/fps/audio/" + file);
            if (!disposed) buffers.set(name, buffer);
          } catch {
            /* A failed sample can retry on the next resume/unmute; never interrupt the match. */
          }
        }),
    )
      .then(() => {
        for (let n = 0; n < 4; n++) {
          const source = buffers.get(("step" + n) as Sample);
          // (All of a step's surfaces are made together: one present means all are.)
          if (!source || disposed || buffers.has(("step" + n + "-" + STEP_VARIANTS[0]) as Sample))
            continue;
          for (const [surface, buffer] of footstepVariants(context, source))
            buffers.set(("step" + n + "-" + surface) as Sample, buffer);
        }
      })
      .finally(() => {
        loading = undefined;
      });
    return loading;
  };
  function play(
    name: Sample,
    gain: number,
    pan: number,
    occluded: boolean,
    rate = 1,
    offset = 0,
    delay = 0,
    bearing?: number,
    distance?: number,
    /** Play only this long (s) from `offset`: one cue out of a sheet of them. */
    duration?: number,
  ) {
    if (disposed || muted || context.state !== "running" || gain <= 0) return;
    const buffer = buffers.get(name);
    if (!buffer) return;
    if (offset >= buffer.duration) return;
    if (voices.size >= 24) {
      const oldest = voices.values().next().value;
      oldest?.stop();
      if (oldest) voices.delete(oldest);
    }
    const source = context.createBufferSource(),
      level = context.createGain(),
      panner = context.createStereoPanner(),
      filter = context.createBiquadFilter();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    // Keep brass audible beneath reports across both duel shots and 5v5 effects.
    const shotSample =
      name === "rifleA" ||
      name === "rifleM4" ||
      name === "awpShot" ||
      name === "huntingShot" ||
      name === "mp5Shot" ||
      name === "deagleShot" ||
      name === "spas12Shot";
    const mix = name === "casing" ? 2.5 : shotSample ? 0.85 : 1;
    level.gain.value = Math.min(0.85, gain * mix);
    const view = presentation?.();
    panner.pan.value =
      bearing !== undefined && view
        ? footstepPan(bearing, view.yaw)
        : Math.max(-1, Math.min(1, pan));
    if (bearing !== undefined) {
      spatialVoices.set(source, { panner, bearing });
      scheduleSteps();
    }
    filter.type = "lowpass";
    filter.frequency.value =
      distance === undefined ? (occluded ? 1600 : 18000) : distanceFilter(distance, occluded);
    source.connect(filter);
    filter.connect(level);
    level.connect(panner);
    panner.connect(buses[combatSoundGroup(name)]);
    voices.add(source);
    source.onended = () => {
      voices.delete(source);
      spatialVoices.delete(source);
      source.disconnect();
      filter.disconnect();
      level.disconnect();
      panner.disconnect();
    };
    source.start(
      delay > 0 ? context.currentTime + delay : 0,
      Math.max(0, offset),
      ...(duration !== undefined ? [duration] : []),
    );
    return source;
  }
  const api = {
    setVolume(value: number) {
      volume = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
      master.gain.setTargetAtTime(muted ? 0 : 0.55 * volume, context.currentTime, 0.015);
    },
    /** Each kind of sound's level (settings.ts SoundMix), on top of the volume. */
    setMix(mix: Partial<SoundMix>) {
      for (const group of SOUND_GROUPS) {
        const value = mix[group];
        const level = typeof value === "number" && Number.isFinite(value) ? value : 1;
        buses[group].gain.setTargetAtTime(
          Math.max(0, Math.min(1, level)),
          context.currentTime,
          0.015,
        );
      }
    },
    /** A first-person Karambit animation cue (equip, flip, spin, catch, slash, stab, …). */
    knifeCue(name: string) {
      const cue = KNIFE_CUES[name];
      if (cue) play(cue.sample, cue.gain, 0.12, false, 0.97 + Math.random() * 0.06);
    },
    /**
     * One cue of the SPAS-12's shell-by-shell reload (own, centred), `delayMs` from now: the gun
     * rolled over, a shell past the shell stop (a different one each time), the bolt let go.
     * Timed by the caller (shotgun-client.ts shellReloadCue).
     */
    shellCue(cue: ShellCue, delayMs = 0, gain = 0.5) {
      const slot =
        cue === "start"
          ? SPAS12_CUES.start
          : cue === "bolt"
            ? SPAS12_CUES.bolt
            : SPAS12_CUES.shells[shellVariant++ % SPAS12_CUES.shells.length]!;
      play(
        "spas12Reload",
        cue === "start" ? gain * 0.75 : gain,
        0,
        false,
        1,
        SPAS12_CUES.pad + slot * SPAS12_CUES.slot,
        delayMs / 1000,
        undefined,
        undefined,
        SPAS12_CUES.slot,
      );
    },
    cancelReload() {
      reloadVoice?.stop();
      reloadVoice = undefined;
      reloadEnd = 0;
    },
    localShot(weapon: Weapon, seq: number, primary?: Primary) {
      for (const [key, at] of predicted) if (performance.now() - at > 2000) predicted.delete(key);
      predicted.set(seq, performance.now());
      shot(weapon, 0.62, 0, false, localSeat, undefined, primary);
    },
    /** AWP zoom in / out click (own, quiet, centred). */
    zoom(entering: boolean) {
      play(entering ? "awpZoomIn" : "awpZoomOut", 0.22, 0, false);
    },
    /** AWP drawn (bought, or switched back from the knife). */
    awpDraw() {
      play("awpDraw", 0.3, 0.1, false);
    },
    async unlock() {
      if (disposed) return;
      await context.resume();
      void load();
    },
    setMuted(value: boolean) {
      if (disposed) return;
      muted = value;
      if (!value && context.state === "running") void load();
      master.gain.setTargetAtTime(value ? 0 : 0.55 * volume, context.currentTime, 0.015);
    },
    snapshot(state: MatchState, seat: Seat | null, serverNow = Date.now()) {
      localSeat = seat;
      sides = {
        round: state.round,
        bestOf: state.bestOf,
        ...(state.sideVersion === undefined ? {} : { sideVersion: state.sideVersion }),
      };
      if (state.round !== lastRound) {
        pendingSteps.length = 0;
        for (const source of spatialVoices.keys()) source.stop();
        spatialVoices.clear();
        reloadVoice?.stop();
        reloadVoice = undefined;
        reloadEnd = 0;
        // Audio may be created after the initial game snapshot. Preserve a
        // trigger already presented before audio receives its first frame.
        if (lastRound !== 0) predicted.clear();
        lastRound = state.round;
        lastTick = -1;
      }
      if (state.tick === lastTick) return;
      lastTick = state.tick;
      const player = seat ? state.players[seat] : null;
      const reloading =
        player &&
        player.hp > 0 &&
        state.phase === "live" &&
        (player.weapon === "rifle" || player.weapon === "sidearm") &&
        player.reloadUntil > serverNow;
      if (!reloading) {
        reloadVoice?.stop();
        reloadVoice = undefined;
        reloadEnd = 0;
      } else if (player.reloadUntil !== reloadEnd && player.shellStage !== undefined) {
        // The SPAS-12: each stage is its own `reloadUntil` and makes its own sound.
        if (player.shellStage === 0) shellEmpty = player.ammo === 0;
        reloadEnd = player.reloadUntil;
        const c = shellReloadCue(player.shellStage, shellEmpty, reloadEnd, serverNow);
        if (c) api.shellCue(c.cue, c.delayMs, 0.48);
      } else if (player.reloadUntil !== reloadEnd) {
        reloadVoice?.stop();
        reloadEnd = player.reloadUntil;
        // Join the confirmed reload timeline, including after reconnect; never
        // replay the opening clicks over an animation already halfway through.
        const deagle = player.weapon === "sidearm";
        const awp = !deagle && primaryOf(player) === "awp";
        const mp5 = !deagle && primaryOf(player) === "mp5";
        const gun = drawnGun(player);
        const offset = Math.max(0, (serverNow - (reloadEnd - gun.reloadMs)) / 1000);
        reloadVoice = play(
          deagle
            ? gun.ammo === 0
              ? "deagleReloadEmpty"
              : "deagleReload"
            : mp5
              ? gun.ammo === 0
                ? "mp5ReloadEmpty"
                : "mp5Reload"
              : awp
                ? player.ammo === 0
                  ? "awpReloadEmpty"
                  : "awpReload"
                : m4Seat(seat)
                  ? player.ammo === 0
                    ? "m4ReloadEmpty"
                    : "m4ReloadTactical"
                  : player.ammo === 0
                    ? "reloadEmpty"
                    : "reloadTactical",
          0.48,
          0,
          false,
          1,
          offset,
        );
        if (reloadVoice) played.reloads++;
      }
      for (const event of state.events) {
        if (event.id !== undefined) {
          if (event.id <= lastEvent) continue;
          lastEvent = event.id;
        }
        const cue = event.audio,
          own = event.seat === seat,
          gain = cue?.gain ?? (own ? 1 : 0.35),
          pan = cue?.pan ?? 0;
        if (event.type === "shot") {
          const weapon = event.weapon ?? (event.seat ? state.players[event.seat].weapon : "rifle");
          // Own swings are voiced by the first-person animation's cues.
          if (own && weapon === "knife") continue;
          if (own && consumeShotPrediction(predicted, event.shotSeq)) continue;
          shot(
            weapon,
            gain * (own ? 0.62 : 0.48),
            pan,
            !!cue?.occluded,
            event.seat,
            event.attack,
            event.primary,
            own ? undefined : cue?.bearing,
            own ? undefined : cue?.distance,
          );
        } else if (event.type === "impact" && event.weapon === "knife") {
          play("knifeWall", (own ? 0.3 : 0.2) * gain, pan, !!cue?.occluded);
        } else if (event.type === "step" && cue) {
          played.steps++;
          const surface =
            cue.surface && STEP_VARIANTS.some((surface) => surface === cue.surface)
              ? "-" + cue.surface
              : "";
          const sample = ("step" + (played.steps % 4) + surface) as Sample;
          const level = gain * 0.75 * (cue.soft ? 0.1 : own ? 0.34 : 0.62);
          if (own || !event.at || !presentation)
            play(
              sample,
              level,
              pan,
              !!cue.occluded,
              1,
              0,
              0,
              own ? undefined : cue.bearing,
              own ? undefined : cue.distance,
            );
          else {
            if (pendingSteps.length >= 12) pendingSteps.shift();
            pendingSteps.push({
              at: event.at,
              queued: performance.now(),
              sample,
              gain: level,
              pan,
              bearing: cue.bearing,
              occluded: !!cue.occluded,
              distance: cue.distance,
            });
            scheduleSteps();
          }
        } else if (event.hit?.victim === seat) {
          hurt(
            !event.nade && event.weapon !== "knife" ? event.hit.zone : undefined,
            (player?.armor ?? 0) > 0,
          );
          if (event.weapon === "knife") play("knifeHit", 0.32, 0, false);
        } else if (event.hit && own && event.weapon === "knife") {
          // Hit confirmation for a landed swing.
          played.hits++;
          play("knifeHit", 0.4, 0, false);
        }
        if (event.type === "round-end" || event.type === "draw") {
          play("elimination", 0.2, 0, false);
        }
      }
    },
    /**
     * Bomb Defusal cues. The room never sends an enemy position: enemy sounds arrive as a world
     * bearing (footstepPan's convention) and a 0–1 gain, and play panned and, below half
     * gain, muffled. Own and teammate sounds may omit the bearing (centred).
     */
    cue(
      kind:
        | "shot"
        | "step"
        | "reload"
        | "knife"
        | "hurt"
        | "kill"
        | "hit-marker"
        | "shot-at"
        | "beep"
        | "explosion"
        | "c4-key"
        | "c4-confirm"
        | "c4-handle"
        | "c4-place"
        | "voice-t-planting"
        | "voice-p-defuse"
        | "voice-terrorist-win"
        | "voice-police-win"
        | "voice-bomb-planted"
        | "voice-bomb-defused",
      options: {
        gain?: number;
        bearing?: number | undefined;
        own?: boolean;
        m4?: boolean;
        awp?: boolean;
        /** The MP5, the Desert Eagle, the Hunting Rifle or the SPAS-12 (shots and reloads). */
        gun?: "mp5" | "deagle" | "hunting" | "spas12" | undefined;
        /** The SPAS-12's reload: the stage and its end (server clock) and the server's now. */
        shell?: { stage: 0 | 1 | 2; until: number; serverNow: number } | undefined;
        empty?: boolean;
        surface?: string;
        afterDefused?: boolean;
        attack?: KnifeAttack;
        hitZone?: string | undefined;
        armored?: boolean;
        offset?: number;
        distance?: number | undefined;
        occluded?: boolean | undefined;
        at?: number | undefined;
      } = {},
    ) {
      const gain = Math.max(0, Math.min(1, options.gain ?? 1)),
        far =
          !options.own && (!!options.occluded || (options.distance === undefined && gain < 0.5));
      if (kind === "knife") {
        play(
          options.attack === "stab" ? "knifeStab" : "knifeSlash",
          0.36 * gain,
          0,
          far,
          1,
          0,
          0,
          options.bearing,
          options.distance,
        );
      } else if (kind === "shot" && options.gun === "spas12") {
        played.shots++;
        play(
          "spas12Shot",
          options.own ? 0.68 : 0.55 * gain,
          0,
          far,
          1,
          0,
          0,
          options.bearing,
          options.distance,
        );
        if (options.own) play("casing", 0.035, 0.35, false, 0.64, 0, 0.36);
      } else if (kind === "shot" && options.gun === "hunting") {
        played.shots++;
        play(
          "huntingShot",
          options.own ? 0.66 : 0.54 * gain,
          0,
          far,
          1,
          0,
          0,
          options.bearing,
          options.distance,
        );
        if (options.own) play("casing", 0.045, 0.35, false, 1, 0, 1.05);
        if (options.own || gain > 0.6)
          play(
            "awpBolt",
            options.own ? 0.55 : 0.3 * gain,
            0,
            far,
            1,
            0,
            0,
            options.bearing,
            options.distance,
          );
      } else if (kind === "shot" && options.gun) {
        played.shots++;
        const deagle = options.gun === "deagle";
        play(
          deagle ? "deagleShot" : "mp5Shot",
          (options.own ? 0.64 : 0.52 * gain) * (deagle ? 1.08 : 1),
          0,
          far,
          1,
          0,
          0,
          options.bearing,
          options.distance,
        );
        if (options.own) play("casing", 0.04, 0.35, false, deagle ? 0.78 : 1.02, 0, 0.32);
      } else if (kind === "shot" && options.awp) {
        played.shots++;
        play(
          "awpShot",
          options.own ? 0.67 : 0.56 * gain,
          0,
          far,
          1,
          0,
          0,
          options.bearing,
          options.distance,
        );
        if (options.own) play("casing", 0.045, 0.35, false, 1, 0, 1.05);
        if (options.own || gain > 0.6)
          play(
            "awpBolt",
            options.own ? 0.55 : 0.3 * gain,
            0,
            far,
            1,
            0,
            0,
            options.bearing,
            options.distance,
          );
      } else if (kind === "shot") {
        played.shots++;
        play(
          options.m4 ? "rifleM4" : "rifleA",
          options.own ? 0.62 : 0.5 * gain,
          0,
          far,
          1,
          0,
          0,
          options.bearing,
          options.distance,
        );
        if (options.own)
          play("casing", options.m4 ? 0.05 : 0.045, 0.35, false, options.m4 ? 0.94 : 0.8, 0, 0.34);
      } else if (kind === "step") {
        played.steps++;
        const surface =
          options.surface && STEP_VARIANTS.some((s) => s === options.surface)
            ? "-" + options.surface
            : "";
        const sample = ("step" + (played.steps % 4) + surface) as Sample;
        const level = (options.own ? 0.26 : 0.5) * gain;
        if (!options.own && options.at && presentation) {
          if (pendingSteps.length >= 24) pendingSteps.shift();
          pendingSteps.push({
            at: options.at,
            queued: performance.now(),
            sample,
            gain: level,
            pan: 0,
            bearing: options.bearing,
            occluded: far,
            distance: options.distance,
          });
          scheduleSteps();
        } else play(sample, level, 0, far, 1, 0, 0, options.bearing, options.distance);
      } else if (kind === "reload" && options.gun === "spas12") {
        // A stage of the shell-by-shell reload (own) or, heard from others, one shell.
        const sh = options.shell;
        if (sh) {
          if (sh.stage === 0) shellEmpty = !!options.empty;
          const c = shellReloadCue(sh.stage, shellEmpty, sh.until, sh.serverNow);
          if (c) api.shellCue(c.cue, c.delayMs, options.own ? 0.48 : 0.35 * gain);
        } else api.shellCue("shell", 0, 0.3 * gain);
      } else if (kind === "reload") {
        reloadVoice?.stop();
        reloadVoice = play(
          options.gun === "deagle" || options.gun === "mp5"
            ? options.empty
              ? options.gun === "deagle"
                ? "deagleReloadEmpty"
                : "mp5ReloadEmpty"
              : options.gun === "deagle"
                ? "deagleReload"
                : "mp5Reload"
            : options.awp || options.gun === "hunting"
              ? options.empty
                ? "awpReloadEmpty"
                : "awpReload"
              : options.m4
                ? options.empty
                  ? "m4ReloadEmpty"
                  : "m4ReloadTactical"
                : options.empty
                  ? "reloadEmpty"
                  : "reloadTactical",
          options.own ? 0.48 : 0.35 * gain,
          0,
          far,
          1,
          Math.max(0, options.offset ?? 0),
          0,
          options.bearing,
          options.distance,
        );
        if (reloadVoice) played.reloads++;
      } else if (kind === "hurt") {
        hurt(options.hitZone, options.armored);
      } else if (kind === "kill") play("elimination", 0.2, 0, false);
      // Own hit on an enemy (with the on-screen marker); an enemy bullet striking close by.
      else if (kind === "hit-marker") play("hitMarker", 0.35, 0, false);
      else if (kind === "shot-at") play("shotAt", 0.25, 0, false);
      else if (kind === "beep") play("beep", 0.32 * gain, 0, far, 1, 0, 0, options.bearing);
      else if (kind === "explosion")
        play(
          bombMode && buffers.has("c4Explosion") ? "c4Explosion" : "explosion",
          (bombMode ? 0.95 : 0.85) * Math.max(0.35, gain),
          0,
          false,
          1,
          0,
          0,
          options.bearing,
          options.distance,
        );
      // Own first-person C4 plant: quiet, centred, a little pitch variation per key.
      else if (kind === "c4-key") {
        const recorded = `c4KeyRecorded${Math.floor(Math.random() * 3)}` as Sample;
        // One recorded press per animation cue: interruption stops future presses immediately.
        play(bombMode && buffers.has(recorded) ? recorded : "c4Key", 0.26, 0, false, 1);
      } else if (kind === "c4-confirm") play("c4Confirm", 0.16, 0, false);
      else if (kind === "c4-handle") play("c4Handle", 0.12, 0, false, 0.9 + Math.random() * 0.2);
      else if (kind === "c4-place") play("c4Place", 0.28, 0, false);
      // Team radio: centred, no distance or occlusion (it is heard over the radio).
      else if (kind === "voice-t-planting") play("voiceTPlanting", 0.62, 0, false);
      else if (kind === "voice-p-defuse") play("voicePDefuse", 0.55, 0, false);
      // Round announcement: everyone, centred.
      else if (kind === "voice-terrorist-win") play("voiceTerroristWin", 0.6, 0, false);
      else if (kind === "voice-police-win")
        play(
          "voicePoliceWin",
          0.6,
          0,
          false,
          1,
          0,
          options.afterDefused ? (buffers.get("voiceBombDefused")?.duration ?? 0) + 0.12 : 0,
        );
      else if (kind === "voice-bomb-planted") play("voiceBombPlanted", 0.6, 0, false);
      else if (kind === "voice-bomb-defused") play("voiceBombDefused", 0.6, 0, false);
    },
    /**
     * Grenade sounds. Own handling (draw, pin, spoon, throw) is centred; world sounds (bounces,
     * detonations, fire) take a world bearing (atan2(dx, −dz) from the listener) and a 0–1 gain
     * from distance, muffled when far.
     */
    grenade(kind: GrenadeCue, options: GrenadeSoundOptions = {}) {
      const gain = Math.max(0, Math.min(1, options.gain ?? 1)),
        b = options.bearing,
        rate = options.rate ?? 1;
      // (The HE blast and the fire's burning: the owner's recordings once decoded.)
      for (const v of grenadeVoices(kind, (name) => buffers.has(name as Sample)))
        play(
          v.sample,
          v.gain * gain,
          0,
          !!options.occluded,
          rate,
          v.part?.offset ?? 0,
          0,
          b,
          options.distance,
          v.part?.duration,
        );
    },
    get diagnostics() {
      return { decoded: buffers.size, voices: voices.size, ...played, muted };
    },
    async ready() {
      await load();
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(stepAnimation);
      pendingSteps.length = 0;
      spatialVoices.clear();
      for (const source of voices) source.stop();
      voices.clear();
      buffers.clear();
      for (const bus of Object.values(buses)) bus.disconnect();
      master.disconnect();
      echo.disconnect();
      echoGain.disconnect();
      echoFilter.disconnect();
      compressor.disconnect();
      void context.close();
    },
  };
  return api;
}
