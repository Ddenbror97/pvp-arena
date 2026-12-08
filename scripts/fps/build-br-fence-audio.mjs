/**
 * A rail fence section breaking (fences.ts): the owner's recording (2026-12-08, "change fence
 * breaking sound to attached one"), kept as received in art/audio/owner-2026-12-08/.
 *
 * The recording is 6.24 s: 1.3 s of silence and a faint creak, a first break (wood cracking,
 * from 2.01 s), a pause, and a second, heavier one (a crash, from 4.65 s). A section goes the
 * moment it is hit, so each break is cut to start 10 ms before its first crack, and the game
 * plays one or the other (br-audio.ts FENCE_BREAKS: both in one file, back to back). Mono,
 * 32 kHz as the owner's other recordings, each break peak-normalised to -1 dBFS (the second
 * peaked 3 dB over full scale as received), 3 ms in and 80 ms out.
 *
 *   node scripts/fps/build-br-fence-audio.mjs   → public/fps/audio/br-fence-break-v2.wav
 *
 * Needs ffmpeg (to decode the MP3). Prints each break's offset and length for FENCE_BREAKS.
 */
import fs from "node:fs";
import { execFileSync } from "node:child_process";

const rate = 32000;
const SOURCE = "art/audio/owner-2026-12-08/fence_breaking.mp3";
/** [from, to] in the recording (s): where to look for each break. */
const BREAKS = [
  [1.9, 3.95],
  [4.55, 6.22],
];
/** A break starts at its first sample over this (the creak before the first is under it). */
const ONSET = 0.06;

const raw = execFileSync(
  "ffmpeg",
  [
    "-v",
    "error",
    "-i",
    SOURCE,
    "-ac",
    "1",
    "-ar",
    String(rate),
    "-af",
    "highpass=f=45",
    "-f",
    "f32le",
    "-",
  ],
  { maxBuffer: 64 << 20 },
);
const all = new Float32Array(raw.buffer, raw.byteOffset, raw.length >> 2);
const parts = BREAKS.map(([from, to]) => {
  let first = Math.round(from * rate);
  const end = Math.min(all.length, Math.round(to * rate));
  while (first < end && Math.abs(all[first]) < ONSET) first++;
  if (first >= end) throw Error(`no break found from ${from} s`);
  const s = Float32Array.from(all.subarray(Math.max(0, first - Math.round(rate * 0.01)), end));
  const head = Math.round(rate * 0.003),
    tail = Math.round(rate * 0.08);
  for (let i = 0; i < head; i++) s[i] *= i / head;
  for (let i = 0; i < tail; i++) s[s.length - 1 - i] *= i / tail;
  let peak = 0;
  for (const v of s) peak = Math.max(peak, Math.abs(v));
  const gain = 10 ** (-1 / 20) / peak;
  for (let i = 0; i < s.length; i++) s[i] *= gain;
  return s;
});
const length = parts.reduce((n, p) => n + p.length, 0);
const b = Buffer.alloc(44 + length * 2);
b.write("RIFF", 0);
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
b.writeUInt32LE(length * 2, 40);
let o = 44;
for (const p of parts)
  for (const v of p) {
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), o);
    o += 2;
  }
fs.writeFileSync("public/fps/audio/br-fence-break-v2.wav", b);
let at = 0;
console.log(
  JSON.stringify({
    name: "br-fence-break-v2.wav",
    bytes: b.length,
    breaks: parts.map((p) => {
      const r = { offset: at / rate, duration: p.length / rate };
      at += p.length;
      return r;
    }),
  }),
);
