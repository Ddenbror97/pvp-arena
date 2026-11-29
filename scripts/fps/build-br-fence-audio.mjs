/**
 * A rail fence section breaking (fences.ts, 2026-11-29): synthesised, original work. Three dry
 * cracks of splitting wood (bursts of noise through a resonant band, each a few milliseconds of
 * attack and a fast decay) over the knock of the rails giving (a low damped tone), then the
 * planks' clatter as they land (small, quieter cracks). Mono, 24 kHz, peak-normalised, about
 * 0.9 s. A seeded noise source, so the file is the same each time it is built.
 *
 *   node scripts/fps/build-br-fence-audio.mjs   → public/fps/audio/br-fence-break-v1.wav
 */
import fs from "node:fs";

const rate = 24000;
const seconds = 0.9;
const out = new Float64Array(Math.round(rate * seconds));
let seed = 20261129;
const noise = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2 ** 31 - 1;
};

/** A crack: noise through a two-pole band-pass at `hz` (resonance `q`), decaying over `tau` s. */
function crack(at, hz, q, tau, gain) {
  const w = (2 * Math.PI * hz) / rate,
    r = Math.exp(-w / (2 * q));
  const a1 = 2 * r * Math.cos(w),
    a2 = -r * r;
  let y1 = 0,
    y2 = 0;
  const start = Math.round(at * rate),
    len = Math.round(tau * 8 * rate);
  for (let i = 0; i < len && start + i < out.length; i++) {
    const t = i / rate;
    const env = Math.min(1, t / 0.0015) * Math.exp(-t / tau);
    const y = (1 - r) * noise() * env + a1 * y1 + a2 * y2;
    y2 = y1;
    y1 = y;
    out[start + i] += y * gain;
  }
}

/** A knock: a damped low tone with a little noise in its attack. */
function knock(at, hz, tau, gain) {
  const start = Math.round(at * rate);
  for (let i = 0; i < tau * 6 * rate && start + i < out.length; i++) {
    const t = i / rate;
    const env = Math.min(1, t / 0.002) * Math.exp(-t / tau);
    out[start + i] +=
      (Math.sin(2 * Math.PI * hz * t) * 0.8 + noise() * 0.2 * Math.exp(-t / 0.01)) * env * gain;
  }
}

// The rails splitting.
crack(0.0, 2400, 6, 0.018, 1.0);
crack(0.012, 1500, 5, 0.03, 0.9);
knock(0.004, 140, 0.06, 0.55);
crack(0.055, 3100, 7, 0.012, 0.7);
crack(0.09, 1900, 5, 0.022, 0.55);
knock(0.08, 190, 0.05, 0.3);
// The planks landing.
for (const [at, hz, g] of [
  [0.34, 1300, 0.28],
  [0.41, 1700, 0.22],
  [0.47, 1100, 0.25],
  [0.58, 1500, 0.16],
  [0.66, 1250, 0.12],
])
  crack(at, hz, 4, 0.01, g);
knock(0.35, 220, 0.03, 0.15);

// A short fade out at the end.
for (let i = 0; i < 0.05 * rate; i++) out[out.length - 1 - i] *= i / (0.05 * rate);

const peak = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0),
  scale = 0.88 / Math.max(0.001, peak);
const b = Buffer.alloc(44 + out.length * 2);
b.write("RIFF");
b.writeUInt32LE(b.length - 8, 4);
b.write("WAVEfmt ", 8);
b.writeUInt32LE(16, 16);
b.writeUInt16LE(1, 20);
b.writeUInt16LE(1, 22);
b.writeUInt32LE(rate, 24);
b.writeUInt32LE(rate * 2, 28);
b.writeUInt16LE(2, 32);
b.writeUInt16LE(16, 34);
b.write("data", 36);
b.writeUInt32LE(out.length * 2, 40);
for (let i = 0; i < out.length; i++)
  b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(out[i] * scale * 32767))), 44 + i * 2);
fs.writeFileSync("public/fps/audio/br-fence-break-v1.wav", b);
console.log(JSON.stringify({ name: "br-fence-break-v1.wav", seconds, bytes: b.length }));
