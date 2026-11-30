/**
 * Build the grenade sounds from the owner's recordings (2026-11-30), shared by 1v1, 5v5 and the
 * battle royale (src/lib/fps/grenades/grenade-audio.ts):
 *
 * - `he-blast-v1.mp3` ("Granade_impact_sound_effect.mp3", 3 s): the HE grenade's detonation, from
 *   its onset (the leading 0.07 s of silence cut) for HE_LENGTH s with a fade out over the tail,
 *   the two channels mixed to mono, levelled to a −1 dBFS peak.
 * - `fire-burn-v1.mp3` ("fire_burning_sound_effect.mp3", 44 s of a steady fire): FIRE_STARTS.length
 *   stretches of the burning, each FIRE_LENGTH s with a quarter-sine fade in and out over half
 *   its length (so two of them FIRE_LENGTH / 2 s apart cross at equal power: one fire's bed is a
 *   new stretch every FIRE_LENGTH / 2 s), a 40 Hz high-pass, the crackles' peaks compressed and
 *   each stretch levelled to the same loudness, in FIRE_SLOT s slots after a PAD s lead-in
 *   (`FIRE_BED` in grenade-audio.ts). The stretches were chosen by the recording's loudness over
 *   time (the ones nearest its median), not by ear.
 * - `smoke-deploy-v1.mp3` ("Smoke_effect_sound.mp3", 5.1 s: a can hissing for 3.8 s): the smoke
 *   grenade pouring out, played once as it pops while the cloud grows with it (GRENADES.smoke
 *   expandMs). From SMOKE_START to SMOKE_END (its silent lead-in and trailing room cut), a
 *   120 Hz high-pass (the handling thumps under the hiss), short fades, mono, levelled to a
 *   −1 dBFS peak.
 *
 * Mono 48 kHz MP3. Needs ffmpeg.
 *
 *   node scripts/fps/build-grenade-audio.mjs [he.mp3] [fire.mp3] [smoke.mp3]
 */
import { execFileSync, spawnSync } from "node:child_process";
import path from "node:path";
import fs from "node:fs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const OWNER = path.join(ROOT, "art/audio/owner-2026-11-30");
const heSrc = process.argv[2] ?? path.join(OWNER, "Granade_impact_sound_effect.mp3");
const fireSrc = process.argv[3] ?? path.join(OWNER, "fire_burning_sound_effect.mp3");
const smokeSrc = process.argv[4] ?? path.join(OWNER, "Smoke_effect_sound.mp3");
const OUT = path.join(ROOT, "public/fps/audio");

const HE_START = 0.07,
  HE_LENGTH = 2.7,
  HE_FADE = 0.9;
/** Where each stretch of the burning is taken from (s into the recording). */
const FIRE_STARTS = [0.8, 7.4, 11.0, 18.8, 21.9, 30.0];
const PAD = 0.1,
  FIRE_SLOT = 2.7,
  FIRE_LENGTH = 2.6;
/** Each stretch's loudness before its fades (dBFS RMS) and the ceiling of any crackle. */
const FIRE_RMS_DB = -19;
/** The hiss: its onset and its end (s into the recording). */
const SMOKE_START = 0.08,
  SMOKE_END = 4.05;

const ffmpegLog = (input, filter) =>
  spawnSync("ffmpeg", [
    "-hide_banner",
    "-i",
    input,
    "-af",
    filter,
    "-f",
    "null",
    "-",
  ]).stderr.toString();
const measure = (input, filter) => {
  const log = ffmpegLog(input, `${filter},volumedetect`);
  return {
    peak: Number(/max_volume: (-?[\d.]+) dB/.exec(log)[1]),
    rms: Number(/mean_volume: (-?[\d.]+) dB/.exec(log)[1]),
  };
};
const encode = (input, graph, out, bitrate) =>
  execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-y",
      "-i",
      input,
      "-filter_complex",
      graph,
      "-map",
      "[a]",
      "-ac",
      "1",
      "-ar",
      "48000",
      "-b:a",
      bitrate,
      out,
    ],
    { stdio: "inherit" },
  );

// HE.
const heChain =
  `atrim=${HE_START}:${HE_START + HE_LENGTH},asetpts=PTS-STARTPTS,pan=mono|c0=0.5*c0+0.5*c1,` +
  `aresample=48000,afade=t=in:d=0.002,afade=t=out:st=${HE_LENGTH - HE_FADE}:d=${HE_FADE}:curve=exp`;
const he = measure(heSrc, heChain);
const heOut = path.join(OUT, "he-blast-v1.mp3");
encode(
  heSrc,
  `[0:a]${heChain},volume=${(-1 - he.peak).toFixed(1)}dB,alimiter=limit=0.89:level=false[a]`,
  heOut,
  "128k",
);

// Fire.
const fireBody = (s) =>
  `atrim=${s}:${s + FIRE_LENGTH},asetpts=PTS-STARTPTS,pan=mono|c0=0.5*c0+0.5*c1,` +
  `aresample=48000,highpass=f=40,` +
  `acompressor=threshold=0.06:ratio=4:attack=1:release=60:knee=4`;
const fades =
  `afade=t=in:d=${FIRE_LENGTH / 2}:curve=qsin,` +
  `afade=t=out:st=${FIRE_LENGTH / 2}:d=${FIRE_LENGTH / 2}:curve=qsin`;
const parts = FIRE_STARTS.map((s, i) => {
  const m = measure(fireSrc, fireBody(s));
  return (
    `[0:a]${fireBody(s)},volume=${(FIRE_RMS_DB - m.rms).toFixed(1)}dB,` +
    `alimiter=limit=0.89:attack=1:release=40:level=false,${fades},apad=whole_dur=${FIRE_SLOT}[p${i}]`
  );
});
const fireOut = path.join(OUT, "fire-burn-v1.mp3");
encode(
  fireSrc,
  `anullsrc=r=48000:cl=mono,atrim=0:${PAD}[lead];` +
    parts.join(";") +
    `;[lead]${FIRE_STARTS.map((_, i) => `[p${i}]`).join("")}concat=n=${FIRE_STARTS.length + 1}:v=0:a=1[a]`,
  fireOut,
  "96k",
);

// Smoke.
const smokeChain =
  `atrim=${SMOKE_START}:${SMOKE_END},asetpts=PTS-STARTPTS,pan=mono|c0=0.5*c0+0.5*c1,` +
  `aresample=48000,highpass=f=120,afade=t=in:d=0.015,` +
  `afade=t=out:st=${(SMOKE_END - SMOKE_START - 0.15).toFixed(2)}:d=0.15`;
const smoke = measure(smokeSrc, smokeChain);
const smokeOut = path.join(OUT, "smoke-deploy-v1.mp3");
encode(
  smokeSrc,
  `[0:a]${smokeChain},volume=${(-1 - smoke.peak).toFixed(1)}dB,alimiter=limit=0.89:level=false[a]`,
  smokeOut,
  "128k",
);

for (const out of [heOut, fireOut, smokeOut]) {
  const m = measure(out, "anull");
  console.log(
    `${path.relative(ROOT, out)}: ${fs.statSync(out).size} bytes, peak ${m.peak} dB, rms ${m.rms} dB`,
  );
}
