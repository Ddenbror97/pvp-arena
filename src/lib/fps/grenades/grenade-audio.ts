import { distanceGain, OCCLUDED, type Falloff } from "../br/spatial-audio";

/**
 * Grenade sounds, synthesized once per context, and three of the owner's recordings
 * (2026-11-30, scripts/fps/build-grenade-audio.mjs) fetched in their place for the HE blast,
 * the fire's burning and the smoke pouring out: until they are decoded (or if they cannot be)
 * the synthesized ones play.
 */
export type GrenadeSample =
  | "nadeDraw"
  | "nadePin"
  | "nadeSpoon"
  | "nadeThrow"
  | "nadeBounce"
  | "nadeBounceCan"
  | "heBlast"
  | "smokePop"
  | "smokeHiss"
  | "fireBurst"
  | "fireCrackle"
  | "nadeFizzle";
export type GrenadeCue =
  | "draw"
  | "pin"
  | "spoon"
  | "throw"
  | "bounce"
  | "bounce-can"
  | "he"
  | "smoke"
  | "smoke-hiss"
  | "fire"
  | "fire-crackle"
  | "fizzle";
export const GRENADE_CUES: Record<GrenadeCue, { sample: GrenadeSample; gain: number }> = {
  draw: { sample: "nadeDraw", gain: 0.14 },
  pin: { sample: "nadePin", gain: 0.3 },
  spoon: { sample: "nadeSpoon", gain: 0.16 },
  throw: { sample: "nadeThrow", gain: 0.22 },
  bounce: { sample: "nadeBounce", gain: 0.4 },
  "bounce-can": { sample: "nadeBounceCan", gain: 0.4 },
  he: { sample: "heBlast", gain: 0.95 },
  smoke: { sample: "smokePop", gain: 0.5 },
  "smoke-hiss": { sample: "smokeHiss", gain: 0.22 },
  fire: { sample: "fireBurst", gain: 0.55 },
  "fire-crackle": { sample: "fireCrackle", gain: 0.3 },
  fizzle: { sample: "nadeFizzle", gain: 0.35 },
};

/**
 * How far each grenade sound carries and how it falls off, the same for every player in every
 * mode (2026-11-30, owner: "ensure the sound of the grenade depends on distance for all
 * players, louder if close"): full level within `ref` m, then down by the distance to nothing
 * at `range` (br/spatial-audio.ts distanceGain, the battle royale's model for every placed
 * sound), the air taking its highs as it goes.
 *
 * An HE is as loud as it gets within 10 m, then falls more gently than the other sounds
 * (power 0.8): 57 % at 20 m, 42 % at 30 m, 24 % at 60 m, and still heard, deep, across a 5v5
 * map; its recording also plays about 1 dB louder. (Owner, 2026-12-01: "slightly too low now". With the first distance model, 6 m and
 * power 1, it was 60 % at 10 m and 20 % at 30 m; before any, 89 % at 10 m and 69 % at 30 m.)
 */
export function grenadeHearing(kind: GrenadeCue): { range: number; falloff: Falloff } {
  if (kind === "he") return { range: 160, falloff: { ref: 10, power: 0.8, air: 260 } };
  if (kind === "smoke" || kind === "fire" || kind === "fizzle")
    return { range: 60, falloff: { ref: 3, power: 1, air: 160 } };
  if (kind === "smoke-hiss" || kind === "fire-crackle")
    return { range: 32, falloff: { ref: 2.5, power: 1.05, air: 100 } };
  // Bounces, a spoon flying off, another player's throw.
  return { range: 35, falloff: { ref: 2, power: 1.1, air: 120 } };
}
/** A grenade sound's level (0..1) `distance` m from the listener, muffled through a wall. */
export function grenadeLevel(kind: GrenadeCue, distance: number, occluded = false) {
  const h = grenadeHearing(kind);
  return distanceGain(distance, h.range, h.falloff) * (occluded ? OCCLUDED.gain : 1);
}
/** The index ([x, y, z, delay] × i) of the fire cell nearest `p`: where its burning is heard. */
export function nearestCell(cells: ArrayLike<number>, p: { x: number; y: number; z: number }) {
  let best = 0,
    d2 = Infinity;
  for (let i = 0; i < cells.length; i += 4) {
    const d = (cells[i]! - p.x) ** 2 + (cells[i + 1]! - p.y) ** 2 + (cells[i + 2]! - p.z) ** 2;
    if (d < d2) {
      d2 = d;
      best = i;
    }
  }
  return best;
}
/** A placed grenade sound as the 1v1/5v5 audio plays it (grenade-client.ts). */
export type GrenadeSoundOptions = {
  /** Level (0..1) from the distance (grenadeLevel). */
  gain?: number;
  /** Where it is: atan2(dx, −dz) from the listener. */
  bearing?: number;
  /** How far (m): the air's low-pass. */
  distance?: number;
  /** A wall between: muffled. */
  occluded?: boolean;
  rate?: number;
};

/** The recordings (public/fps/audio): fetched by both audio engines with their own samples. */
export const GRENADE_RECORDINGS = {
  heRecorded: "he-blast-v1.mp3",
  fireBed: "fire-burn-v1.mp3",
  smokeRecorded: "smoke-deploy-v1.mp3",
} as const;
export type GrenadeRecording = keyof typeof GRENADE_RECORDINGS;
/**
 * The fire's burning: `count` stretches of the recording, each `length` s with a quarter-sine
 * fade in and out over half of it, in `slot` s slots after a `pad` s lead-in. A new stretch every
 * `length / 2` s crosses the last at equal power, so the bed holds one loudness.
 */
export const FIRE_BED = { pad: 0.1, slot: 2.7, count: 6, length: 2.6 } as const;
/** One sound to start for a cue: a sample, its level and (for the fire bed) the part of it. */
export type GrenadeVoice = {
  sample: GrenadeSample | GrenadeRecording;
  gain: number;
  part?: { offset: number; duration: number };
};
let fireTurn = 0;
/** The next stretch of the burning (never the one just played). */
function fireStretch(skip = 0): { offset: number; duration: number } {
  fireTurn = (fireTurn + 1 + Math.floor(Math.random() * (FIRE_BED.count - 1))) % FIRE_BED.count;
  return {
    offset: FIRE_BED.pad + fireTurn * FIRE_BED.slot + skip,
    duration: FIRE_BED.length - skip,
  };
}
/**
 * What a cue plays. The HE blast and the fire's bed are the recordings once decoded (`has`);
 * the fire's ignition starts the bed at once (part way into a stretch's fade in, so it is heard
 * with the whoosh rather than a second later).
 */
export function grenadeVoices(kind: GrenadeCue, has: (name: string) => boolean): GrenadeVoice[] {
  const cue = GRENADE_CUES[kind];
  if (kind === "he" && has("heRecorded")) return [{ sample: "heRecorded", gain: 1 }];
  // The smoke: the can hissing out while the cloud grows with it (rules.ts smoke.expandMs),
  // once; until the recording is decoded, the synthesized pop and a hiss.
  if (kind === "smoke")
    return has("smokeRecorded")
      ? [{ sample: "smokeRecorded", gain: 0.42 }]
      : [
          { sample: cue.sample, gain: cue.gain },
          { sample: "smokeHiss", gain: GRENADE_CUES["smoke-hiss"].gain },
        ];
  if (kind === "fire-crackle" && has("fireBed"))
    return [{ sample: "fireBed", gain: 0.5, part: fireStretch() }];
  if (kind === "fire" && has("fireBed"))
    return [
      { sample: cue.sample, gain: cue.gain },
      { sample: "fireBed", gain: 0.5, part: fireStretch(0.55) },
    ];
  return [{ sample: cue.sample, gain: cue.gain }];
}

/** One synthesis shared by arena and island audio contexts. */
export function grenadeSamples(context: Pick<AudioContext, "createBuffer" | "sampleRate">) {
  const buffers = new Map<GrenadeSample, AudioBuffer>();
  // Grenades. Pin: the split pin dragging out of the fuse (a short scrape) and the ring's
  // jingle; spoon: the lever flying off (a bright ping); throw: a cloth whoosh; bounces: a
  // dull steel knock (RGD-5) or a hollow can (M18 / AN-M14); HE: a hard crack over a low
  // boom; smoke: a pop then a long hiss; fire: an ignition whoosh and a crackle bed.
  const make = (seconds: number, sample: (t: number) => number, name: GrenadeSample) => {
    const buffer = context.createBuffer(
      1,
      Math.ceil(context.sampleRate * seconds),
      context.sampleRate,
    );
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = sample(i / context.sampleRate);
    buffers.set(name, buffer);
  };
  let n1 = 0;
  make(
    0.18,
    (t) => {
      n1 += (Math.random() * 2 - 1 - n1) * 0.3;
      return Math.sin(Math.PI * Math.min(1, t / 0.18)) * n1 * 1.6;
    },
    "nadeDraw",
  );
  let n2 = 0;
  make(
    0.32,
    (t) => {
      n2 += (Math.random() * 2 - 1 - n2) * 0.55;
      const scrape = t < 0.14 ? n2 * 0.9 * Math.sin((Math.PI * t) / 0.14) : 0;
      const u = t - 0.15;
      const jingle =
        u > 0
          ? Math.exp(-u * 30) *
            (0.5 * Math.sin(2 * Math.PI * 4100 * u) + 0.35 * Math.sin(2 * Math.PI * 6300 * u))
          : 0;
      return scrape + jingle;
    },
    "nadePin",
  );
  make(
    0.35,
    (t) =>
      Math.min(1, t / 0.0006) *
      Math.exp(-t * 14) *
      (0.6 * Math.sin(2 * Math.PI * 2900 * t) + 0.4 * Math.sin(2 * Math.PI * 4470 * t)),
    "nadeSpoon",
  );
  let n3 = 0;
  make(
    0.3,
    (t) => {
      n3 += (Math.random() * 2 - 1 - n3) * (0.05 + 0.25 * Math.min(1, t / 0.12));
      return Math.sin(Math.PI * Math.min(1, t / 0.3)) * n3 * 2.2;
    },
    "nadeThrow",
  );
  make(
    0.14,
    (t) =>
      Math.min(1, t / 0.0006) *
      Math.exp(-t * 45) *
      (0.5 * Math.sin(2 * Math.PI * 820 * t) +
        0.3 * Math.sin(2 * Math.PI * 1930 * t) +
        0.2 * (Math.random() * 2 - 1)),
    "nadeBounce",
  );
  make(
    0.2,
    (t) =>
      Math.min(1, t / 0.0008) *
      Math.exp(-t * 26) *
      (0.55 * Math.sin(2 * Math.PI * 610 * t) +
        0.3 * Math.sin(2 * Math.PI * 1470 * t) +
        0.15 * (Math.random() * 2 - 1)),
    "nadeBounceCan",
  );
  let low = 0,
    mid = 0;
  make(
    2.6,
    (t) => {
      low += (Math.random() * 2 - 1 - low) * 0.03;
      mid += (Math.random() * 2 - 1 - mid) * 0.4;
      return (
        Math.min(1, t / 0.002) *
        (Math.exp(-t * 2.6) * (low * 7 + 0.6 * Math.sin(2 * Math.PI * 55 * t)) +
          mid * 1.2 * Math.exp(-t * 22))
      );
    },
    "heBlast",
  );
  let pop = 0;
  make(
    0.5,
    (t) => {
      pop += (Math.random() * 2 - 1 - pop) * 0.35;
      return (
        Math.min(1, t / 0.002) *
        Math.exp(-t * 18) *
        (pop * 1.4 + 0.5 * Math.sin(2 * Math.PI * 120 * t))
      );
    },
    "smokePop",
  );
  let hiss = 0;
  make(
    3,
    (t) => {
      hiss += (Math.random() * 2 - 1 - hiss) * 0.7;
      // Fades in and out so repeats blend into one long hiss.
      return Math.sin(Math.PI * Math.min(1, t / 3)) * hiss * 0.8;
    },
    "smokeHiss",
  );
  // Ignition: a low whump (the fuel catching all at once) under the whoosh, then a rumble that
  // hands over to the burning.
  let whoosh = 0,
    rumble = 0;
  make(
    1.1,
    (t) => {
      whoosh += (Math.random() * 2 - 1 - whoosh) * (0.08 + 0.3 * Math.exp(-t * 6));
      rumble += (Math.random() * 2 - 1 - rumble) * 0.025;
      return (
        Math.min(1, t / 0.008) *
        (Math.exp(-t * 3.2) * whoosh * 2.4 +
          Math.exp(-t * 2.2) * rumble * 6 +
          0.7 * Math.sin(2 * Math.PI * 62 * t) * Math.exp(-t * 9))
      );
    },
    "fireBurst",
  );
  let bed = 0;
  make(
    1.6,
    (t) => {
      bed += (Math.random() * 2 - 1 - bed) * 0.1;
      const crack = Math.random() < 0.0009 ? (Math.random() * 2 - 1) * 3 : 0;
      return Math.sin(Math.PI * Math.min(1, t / 1.6)) * (bed * 1.4 + crack);
    },
    "fireCrackle",
  );
  let fizz = 0;
  make(
    0.7,
    (t) => {
      fizz += (Math.random() * 2 - 1 - fizz) * 0.8;
      return Math.min(1, t / 0.01) * Math.exp(-t * 5) * fizz;
    },
    "nadeFizzle",
  );

  return buffers;
}
