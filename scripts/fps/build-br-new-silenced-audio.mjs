/** Build the owner's two new suppressed shots with ffmpeg on PATH. */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const RATE = 48000;
const CEILING = 10 ** (-1 / 20);
const source = new URL("../../art/audio/owner-2026-11-29/", import.meta.url);
const output = new URL("../../public/fps/audio/", import.meta.url);

function decode(name) {
  const raw = execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-i",
      fileURLToPath(new URL(name, source)),
      "-ac",
      "1",
      "-ar",
      `${RATE}`,
      "-f",
      "f64le",
      "-",
    ],
    { maxBuffer: 1 << 25 },
  );
  return new Float64Array(raw.buffer, raw.byteOffset, raw.length / 8);
}

function loudest50ms(x) {
  const window = RATE / 20;
  let best = 0;
  for (let i = 0; i + window <= x.length; i += window / 4) {
    let power = 0;
    for (let k = i; k < i + window; k++) power += x[k] ** 2;
    best = Math.max(best, power / window);
  }
  return 10 * Math.log10(best);
}

/** Limit only the narrow transient peaks; retain the body and tail of the recording. */
function limit(x) {
  const look = Math.round(0.0015 * RATE);
  const need = Float64Array.from(x, (v) => Math.min(1, CEILING / Math.max(1e-9, Math.abs(v))));
  const env = new Float64Array(x.length);
  const release = 1 - Math.exp(-1 / (0.005 * RATE));
  const attack = 1 - Math.exp(-1 / (0.001 * RATE));
  for (let i = 0, gain = 1; i < x.length; i++) {
    let target = 1;
    for (let k = i; k < Math.min(x.length, i + look); k++) target = Math.min(target, need[k]);
    gain = Math.min(target, gain + (1 - gain) * release);
    env[i] = gain;
  }
  for (let i = x.length - 2; i >= 0; i--)
    env[i] = Math.min(env[i], env[i + 1] + (1 - env[i + 1]) * attack);
  return Float64Array.from(x, (v, i) => Math.max(-CEILING, Math.min(CEILING, v * env[i])));
}

function write(name, x) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write("RIFF");
  b.writeUInt32LE(b.length - 8, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24);
  b.writeUInt32LE(RATE * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(x[i] * 32767), 44 + i * 2);
  fs.writeFileSync(new URL(name, output), b);
  console.log(`${name}: ${x.length / RATE}s, loudest 50ms ${loudest50ms(x).toFixed(1)} dBFS`);
}

for (const [input, name, onset, duration, fade] of [
  ["desert eagle silencer.mp3", "br-deagle-silenced-v1.wav", 1.087, 0.62, 0.2],
  ["New shotgun silencer sound.mp3", "br-spas12-silenced-v2.wav", 1.34, 0.75, 0.3],
]) {
  const sourceSamples = decode(input);
  const from = Math.round(onset * RATE);
  const length = Math.round(duration * RATE);
  const x = Float64Array.from({ length }, (_, i) => {
    const inGain = Math.min(1, i / (0.004 * RATE));
    const tail = Math.max(0, (i / RATE - (duration - fade)) / fade);
    return (sourceSamples[from + i] ?? 0) * inGain * Math.cos((tail * Math.PI) / 2) ** 2;
  });
  const gain = 10 ** ((-12 - loudest50ms(x)) / 20);
  write(name, limit(Float64Array.from(x, (v) => v * gain)));
}
