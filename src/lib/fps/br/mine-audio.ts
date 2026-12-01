/**
 * Iron Peak Mines' sound (owner's spec §11), synthesised: nothing to download, a few hundred
 * kilobytes of samples made once when the audio starts (br-audio.ts).
 *
 *  - the rock's reverberation: an impulse response for one shared convolver every placed sound
 *    (and your own shots and steps) is sent through while you are underground — a dense, dark
 *    tail of about two seconds with a few early reflections off near walls;
 *  - the mine's air: a low, slowly breathing rumble of moving air (a seamless loop);
 *  - the ventilation and power station's fans: a mains hum and the fans' broadband rush, placed
 *    at the station (a seamless loop);
 *  - water drops from the roof, now and then, somewhere near you;
 *  - rarely, steel settling: a short dull groan of a support or a rail (not a horror sting).
 *
 * Pure sample generation (no Web Audio here): tests/br-mine-audio.test.ts checks the loops are
 * seamless and the levels sane.
 */

/** Mono samples (an AudioBuffer's channel takes these). */
type Samples = Float32Array<ArrayBuffer>;

/** Seeded noise (mulberry32), so every client makes the same samples. */
function noise(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296 - 0.5;
  };
}

/** Peak-normalises in place to `peak`. */
function normalise(s: Samples, peak: number) {
  let m = 0;
  for (const v of s) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < s.length; i++) s[i] = (s[i]! / m) * peak;
  return s;
}

/**
 * Makes a loop seamless: its last `fade` seconds cross-faded into its first (equal power), the
 * loop then the rest (the start's first part is replaced by the blend).
 */
function seamless(s: Samples, rate: number, fade: number): Samples {
  const n = Math.round(fade * rate);
  const len = s.length - n;
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) out[i] = s[i]!;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    out[i] = s[i]! * Math.sin((t * Math.PI) / 2) + s[len + i]! * Math.cos((t * Math.PI) / 2);
  }
  return out;
}

/**
 * The rock's reverberation: [left, right] impulse response (≈ 2.2 s, dark, dense), at unit
 * energy (its sum of squares 1), so a sound sent through it comes back at about its own level
 * times the return (MINE_SOUND.reverb). Peak-normalised it was 11.7 in energy: the echo came
 * back 14 dB over the sound itself, and five loud early taps doubled every step into a flam
 * (owner, 2026-12-01: "the eco-sound its nice but to load not correct"). The early
 * reflections are now a soft, dense cluster under the tail's onset, not separate slaps.
 */
export function mineImpulse(rate: number): [Samples, Samples] {
  const len = Math.round(2.2 * rate);
  const out: [Samples, Samples] = [new Float32Array(len), new Float32Array(len)];
  out.forEach((ch, c) => {
    const r = noise(0x51ab + c * 977);
    // The tail: noise decaying (≈ 60 dB in 2 s), darkened as it goes (a one-pole low-pass whose
    // cutoff falls: rock and air take the highs first), coming up over the first 25 ms.
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / rate;
      const env = Math.exp(-t / 0.29) * Math.min(1, t / 0.025);
      const k = 0.55 * Math.exp(-t / 0.5) + 0.04;
      lp += k * (r() - lp);
      ch[i] = lp * env;
    }
    // Early reflections: the near walls (a tunnel's two sides, the roof, the floor), each a
    // short smeared burst rather than a click, a little under the tail.
    let tail = 0;
    for (const v of ch) tail += v * v;
    const tap = Math.sqrt(tail) * 0.06;
    const taps =
      c === 0
        ? [0.011, 0.017, 0.026, 0.034, 0.045, 0.058]
        : [0.013, 0.02, 0.029, 0.037, 0.049, 0.062];
    taps.forEach((t, k) => {
      const at = Math.round(t * rate),
        w = Math.round(0.0015 * rate);
      for (let j = -w; j <= w; j++) {
        const i = at + j;
        if (i >= 0 && i < len)
          ch[i] = ch[i]! + tap * (1 - k * 0.12) * (1 - Math.abs(j) / (w + 1)) * r() * 2;
      }
    });
  });
  // Unit energy over both ears (each channel 1/√2 of it).
  for (const ch of out) {
    let e = 0;
    for (const v of ch) e += v * v;
    const k = Math.SQRT1_2 / Math.sqrt(e);
    for (let i = 0; i < ch.length; i++) ch[i] = ch[i]! * k;
  }
  return out;
}

/** The mine's air: a seamless loop of low moving air (≈ 7 s), slowly swelling. */
export function mineAir(rate: number): Samples {
  const raw = new Float32Array(Math.round(7.5 * rate));
  const r = noise(0xa17);
  let b1 = 0,
    b2 = 0;
  for (let i = 0; i < raw.length; i++) {
    const t = i / rate;
    // Brown-ish noise, twice low-passed (a rumble, no hiss), breathing over a few seconds.
    b1 += 0.02 * (r() - b1);
    b2 += 0.06 * (b1 - b2);
    raw[i] = b2 * (0.75 + 0.25 * Math.sin((t * 2 * Math.PI) / 7 + 0.7));
  }
  return normalise(seamless(raw, rate, 0.5), 0.5);
}

/**
 * The ventilation and power station: the fans' mains hum (50 Hz and its harmonics, whole
 * cycles in the loop) and their rush of air, a seamless 2 s loop.
 */
export function mineHum(rate: number): Samples {
  const raw = new Float32Array(Math.round(2.4 * rate));
  const r = noise(0xfa9);
  let lp = 0,
    hp = 0;
  for (let i = 0; i < raw.length; i++) {
    const t = i / rate;
    const hum =
      0.5 * Math.sin(2 * Math.PI * 50 * t) +
      0.32 * Math.sin(2 * Math.PI * 100 * t + 0.4) +
      0.14 * Math.sin(2 * Math.PI * 150 * t + 1.1) +
      0.06 * Math.sin(2 * Math.PI * 200 * t + 2.3);
    // The fans' rush: band-limited noise (low-passed, then the lowest taken out).
    lp += 0.12 * (r() - lp);
    hp += 0.01 * (lp - hp);
    // A fan's blades beat slowly in it.
    raw[i] = hum * 0.6 + (lp - hp) * 3.2 * (0.85 + 0.15 * Math.sin(2 * Math.PI * 12.5 * t));
  }
  return normalise(seamless(raw, rate, 0.4), 0.55);
}

/** A drop of water from the roof (`variant` 0 …: each a little different), ≈ 0.25 s. */
export function mineDrip(rate: number, variant: number): Samples {
  const out = new Float32Array(Math.round(0.25 * rate));
  const f0 = 1050 + ((variant * 337) % 700);
  const r = noise(0xd1 + variant);
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    // The plink: a tone whose pitch rises fast as the bubble closes, and a tiny tick of noise.
    const f = f0 * (1 + 0.9 * (1 - Math.exp(-t / 0.012)));
    phase += (2 * Math.PI * f) / rate;
    const tone = Math.sin(phase) * Math.exp(-t / 0.035) * Math.min(1, t / 0.0015);
    const tick = r() * Math.exp(-t / 0.002);
    out[i] = tone + tick * 0.4;
  }
  return normalise(out, 0.7);
}

/**
 * Steel settling (`variant` 0 …): a short, dull groan — a few inharmonic partials gliding a
 * little, through a stick-slip flutter — ≈ 1.1 s, soft at both ends.
 */
export function mineCreak(rate: number, variant: number): Samples {
  const out = new Float32Array(Math.round(1.1 * rate));
  const r = noise(0xc4e + variant);
  const base = 150 + ((variant * 53) % 90);
  const partials = [1, 2.31, 3.87, 5.1];
  const phases = partials.map(() => 0);
  let flutter = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const glide = 1 + 0.08 * Math.sin(Math.PI * (t / 1.1)) - 0.05 * t;
    let v = 0;
    partials.forEach((p, k) => {
      phases[k]! += (2 * Math.PI * base * p * glide) / rate;
      v += Math.sin(phases[k]!) / (k + 1);
    });
    // The stick-slip: a rough amplitude flutter about 20–30 times a second.
    if (i % Math.round(rate / 26) === 0) flutter = 0.55 + r() * 0.9;
    const env = Math.sin(Math.PI * Math.min(1, t / 1.1)) ** 1.5;
    out[i] = v * env * flutter;
  }
  // Dull: low-passed (a large mass, not a squeak).
  let lp = 0;
  for (let i = 0; i < out.length; i++) {
    lp += 0.18 * (out[i]! - lp);
    out[i] = lp;
  }
  return normalise(out, 0.6);
}

/** Where the ventilation and power station's hum comes from (its fans, mine-props.ts). */
export const MINE_HUM_AT: [number, number, number] = [-40, 143, -3720];

/** The mine's sound mix (gains at full presence, ranges in metres, gaps in seconds). */
export const MINE_SOUND = {
  /**
   * The reverberation's return, deep inside (scaled by how far in you are): with the impulse
   * at unit energy, the echo about 7 dB under the sound that made it (it was 14 dB over).
   */
  reverb: 0.63,
  air: 0.16,
  /** The owner's recording of the tunnels (br-mine-loop-v1.mp3, −24 dBFS RMS), deep inside. */
  ambience: 0.3,
  hum: { gain: 0.5, range: 70 },
  drip: { gain: 0.22, range: 26, gap: [1.6, 6.5] as [number, number] },
  creak: { gain: 0.07, range: 40, gap: [40, 95] as [number, number] },
  /**
   * Through the rock (one of you underground, the other not, the mountain between): this much
   * of the level and this cutoff (Hz) — a thump through the ground, not the sound itself.
   */
  rock: { gain: 0.1, cutoff: 320 },
};
