/**
 * Build the battle royale's crawl sounds from the owner's recording (2026-11-29, "crawling on
 * ground sound effect.mp3", 16 s: a body pulled over the ground five times): seven pulls and
 * parts of pulls, each PULL s from where the drag sets in, a short fade in and a fade out,
 * levelled to a −6 dBFS peak, in SLOT s slots after a PAD s lead-in (`CRAWL_PULLS` in
 * src/lib/fps/br/br-audio.ts), mono 48 kHz, MP3 at 96 kb/s. One plays as each pull of the crawl
 * begins (prone-clip.ts), so the sound keeps the crawl's own pace. Needs ffmpeg.
 *
 *   node scripts/fps/build-br-crawl-audio.mjs [source.mp3]
 */
import { execFileSync, spawnSync } from "node:child_process";
import path from "node:path";
import fs from "node:fs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const src =
  process.argv[2] ??
  path.join(ROOT, "art/audio/owner-2026-11-29/crawling_on_ground_sound_effect.mp3");
const out = path.join(ROOT, "public/fps/audio/br-crawl-v1.mp3");
/** Where each pull is taken from (s into the recording). */
const STARTS = [5.2, 5.46, 10.3, 10.62, 12.98, 13.2, 2.74];
const PAD = 0.1,
  SLOT = 0.6,
  PULL = 0.52;
const PEAK_DB = -6;
const chain = (s) =>
  `atrim=${s}:${s + PULL},asetpts=PTS-STARTPTS,highpass=f=90,` +
  `afade=t=in:d=0.012,afade=t=out:st=${PULL - 0.16}:d=0.16`;
/** A pull's peak as it is (dBFS), to bring each to the same (the recording's differ by 13 dB). */
const peak = (s) => {
  const log = spawnSync("ffmpeg", [
    "-hide_banner",
    "-i",
    src,
    "-af",
    `${chain(s)},volumedetect`,
    "-f",
    "null",
    "-",
  ]).stderr.toString();
  return Number(/max_volume: (-?[\d.]+) dB/.exec(log)[1]);
};
const parts = STARTS.map(
  (s, i) =>
    `[0:a]${chain(s)},volume=${(PEAK_DB - peak(s)).toFixed(1)}dB,apad=whole_dur=${SLOT}[p${i}]`,
);
const graph =
  `anullsrc=r=48000:cl=mono,atrim=0:${PAD}[lead];` +
  parts.join(";") +
  `;[lead]${STARTS.map((_, i) => `[p${i}]`).join("")}concat=n=${STARTS.length + 1}:v=0:a=1[a]`;
execFileSync(
  "ffmpeg",
  [
    "-v",
    "error",
    "-y",
    "-i",
    src,
    "-filter_complex",
    graph,
    "-map",
    "[a]",
    "-ac",
    "1",
    "-ar",
    "48000",
    "-b:a",
    "96k",
    out,
  ],
  { stdio: "inherit" },
);
console.log(`${path.relative(ROOT, out)}: ${STARTS.length} pulls, ${fs.statSync(out).size} bytes`);
