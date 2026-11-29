import type { PainkillerCue } from "./painkiller-anim";

/**
 * Painkiller sounds (owner, 2026-11-29: "retrieving the bottle, pill rattling, opening the cap,
 * dispensing pills, swallowing, closing and storing"), synthesised here (original, no recording
 * to license): a plastic bottle's pills knocking about (short bright clicks over the bottle's
 * hollow ring), the cap's ratchet and pop, a gulp (a falling low tone in breathy noise), and
 * cloth for taking it out and putting it away. Made once per sample rate from a fixed seed, so
 * every player hears the same take; br-audio.ts plays them placed in the world like any other
 * sound (others hear a nearby player taking them, quietly: PAINKILLER_RANGE_M).
 */
export const PAINKILLER_RANGE_M = 14;

/** Mono samples for each cue at `rate`. */
export function painkillerSamples(
  rate: number,
): Record<Exclude<PainkillerCue, "shake">, Float32Array> {
  let seed = 0x5eed1234;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const buf = (s: number) => new Float32Array(Math.ceil(s * rate));
  /** A pill's knock: a few ms of bright noise and the bottle's ring under it. */
  const knock = (out: Float32Array, at: number, gain: number) => {
    const i0 = Math.floor(at * rate);
    const n = Math.floor(0.006 * rate),
      ring = Math.floor(0.05 * rate);
    let hp = 0,
      prev = 0;
    const f = 700 + rnd() * 500;
    for (let i = 0; i < ring && i0 + i < out.length; i++) {
      const t = i / rate;
      let v = 0;
      if (i < n) {
        const x = rnd() * 2 - 1;
        // (A first-order high-pass: a bright tick, not a thud.)
        hp = 0.75 * (hp + x - prev);
        prev = x;
        v += hp * Math.exp(-i / (n * 0.35));
      }
      v += 0.35 * Math.sin(2 * Math.PI * f * t) * Math.exp(-t / 0.012);
      out[i0 + i]! += v * gain;
    }
  };
  /** Knocks spread over `len` s, denser in the middle (a shake or a pour). */
  const rattle = (len: number, count: number, gain: number) => {
    const out = buf(len + 0.06);
    for (let k = 0; k < count; k++) {
      const u = rnd();
      const at = len * (0.5 + 0.5 * Math.sign(u - 0.5) * Math.pow(Math.abs(u * 2 - 1), 1.6));
      knock(out, Math.max(0, Math.min(len, at)), gain * (0.4 + 0.6 * rnd()));
    }
    return out;
  };
  /** Breathy noise shaped by an envelope and a one-pole low-pass (`cut` 0–1). */
  const breath = (len: number, gain: number, cut: number, env: (u: number) => number) => {
    const out = buf(len);
    let lp = 0;
    for (let i = 0; i < out.length; i++) {
      lp += cut * (rnd() * 2 - 1 - lp);
      out[i] = lp * gain * env(i / out.length);
    }
    return out;
  };
  const cap = (() => {
    const out = buf(0.28);
    // The ratchet: three clicks, then the cap's pop off (or onto) the neck.
    for (const at of [0.0, 0.045, 0.09]) knock(out, at, 0.55);
    const p0 = Math.floor(0.15 * rate);
    for (let i = 0; i < 0.06 * rate && p0 + i < out.length; i++) {
      const t = i / rate;
      out[p0 + i]! += 0.5 * Math.sin(2 * Math.PI * (160 - 600 * t) * t) * Math.exp(-t / 0.018);
    }
    return out;
  })();
  const swallow = (() => {
    const out = breath(0.42, 0.18, 0.08, (u) => Math.sin(Math.PI * u) ** 2);
    // The gulp: a low tone falling from about 210 to 95 Hz.
    let phase = 0;
    for (let i = 0; i < out.length; i++) {
      const u = i / out.length;
      phase += (2 * Math.PI * (210 - 115 * u)) / rate;
      out[i]! += 0.32 * Math.sin(phase) * Math.sin(Math.PI * Math.min(1, u * 1.4)) ** 2;
    }
    return out;
  })();
  const cloth = (len: number) => {
    const out = breath(
      len,
      0.22,
      0.35,
      (u) => Math.sin(Math.PI * u) * (0.6 + 0.4 * Math.sin(u * 19)),
    );
    const r = rattle(len * 0.6, 7, 0.35);
    for (let i = 0; i < r.length && i < out.length; i++) out[i]! += r[i]!;
    return out;
  };
  const normal = (a: Float32Array, peak: number) => {
    let m = 1e-6;
    for (const v of a) m = Math.max(m, Math.abs(v));
    for (let i = 0; i < a.length; i++) a[i] = (a[i]! / m) * peak;
    return a;
  };
  return {
    out: normal(cloth(0.36), 0.5),
    cap: normal(cap, 0.6),
    rattle: normal(rattle(0.32, 14, 1), 0.55),
    pour: normal(rattle(0.5, 26, 1), 0.6),
    swallow: normal(swallow, 0.55),
    away: normal(cloth(0.4), 0.45),
  };
}
