/**
 * Opus copies of the game's larger WAV recordings (audio audit, 2026-12-08). The WAVs in
 * public/fps/audio stay as they are: they are the masters, and what a browser that cannot decode
 * Ogg Opus exactly gets (audio-core.ts checks once per page). Needs ffmpeg with libopus on the
 * PATH (build time only).
 *
 *   node scripts/fps/build-opus-audio.mjs            write every copy and src/lib/fps/audio-opus.ts
 *   node scripts/fps/build-opus-audio.mjs --check    exit 1 if a copy is missing or not exact
 *
 * What gets a copy: every WAV of at least MIN_BYTES. The smaller ones (footsteps, the knife's
 * flourishes, the scope's clicks, the keypad, the hit marker, the silenced rifle shots) are
 * 8–34 kB each, 0.4 MB in all: an Opus copy would save little, and they are the shortest, most
 * timing-bound cues, so they stay WAV.
 *
 * How:
 *  - Ogg Opus, 128 kb/s VBR, 20 ms frames, `-application audio`. All the recordings are mono, so
 *    the panning, HRTF and distance filters (spatial-audio.ts) work on the same single channel.
 *  - A one-shot is encoded as it is. Ogg Opus carries its encoder's delay (pre-skip) and the
 *    exact end (the last page's granule position), so a decoder that honours both gives back
 *    the WAV's length and timing to the sample (at 32 kHz, ±2 samples from the resampling).
 *  - A whole-buffer loop (LOOPS: swimming, the wind, the engines) is encoded with CONTEXT of its
 *    own other end on each side (its end before its start, its start after its end), and the
 *    header's pre-skip and the last page's granule position are then moved in by that much, so
 *    the decoder discards the context. The codec's edges (its delay line, the last frame's
 *    padding) fall in what is discarded, and the loop point joins as the WAV's does. Encoded
 *    plainly, three of the engine loops came out with a step at the loop point twice the
 *    WAV's.
 *  - Every copy is decoded again here (ffmpeg) and must give the WAV's sample count at 48 kHz.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const AUDIO = path.join(ROOT, "public/fps/audio");
const LIST = path.join(ROOT, "src/lib/fps/audio-opus.ts");
/** What tests/fps-audio-opus.test.ts holds each copy to: the WAV it was made from, its length. */
const RECORD = path.join(ROOT, "tests/fixtures/opus-copies.json");
const MIN_BYTES = 40_000;
const KBPS = 128;
/** Played as whole-buffer loops (br-audio.ts, vehicle-audio.ts). */
const LOOPS = new Set([
  "br-swim-loop-v1.wav",
  "br-wind-loop-v1.wav",
  "br-car-idle-v1.wav",
  "br-car-drive-v1.wav",
  "br-bike-idle-v1.wav",
  "br-bike-drive-v1.wav",
]);
/** Context each side of a loop (s): two frames, more than the encoder's delay and overlap. */
const CONTEXT_S = 0.04;
const check = process.argv.includes("--check");

/** A 16-bit PCM WAV's rate, channels and samples. */
function readWav(file) {
  const b = fs.readFileSync(file);
  if (b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WAVE")
    throw new Error(`${file}: not a WAV`);
  let o = 12,
    fmt = null,
    data = null;
  while (o + 8 <= b.length) {
    const id = b.toString("ascii", o, o + 4),
      size = b.readUInt32LE(o + 4);
    if (id === "fmt ")
      fmt = {
        format: b.readUInt16LE(o + 8),
        channels: b.readUInt16LE(o + 10),
        rate: b.readUInt32LE(o + 12),
        bits: b.readUInt16LE(o + 22),
      };
    if (id === "data") data = b.subarray(o + 8, o + 8 + size);
    o += 8 + size + (size & 1);
  }
  if (!fmt || !data || fmt.format !== 1 || fmt.bits !== 16 || fmt.channels !== 1)
    throw new Error(`${file}: expected 16-bit PCM mono`);
  return { rate: fmt.rate, samples: new Int16Array(data.buffer, data.byteOffset, data.length / 2) };
}
function writeWav(file, rate, samples) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + samples.length * 2, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(samples.length * 2, 40);
  fs.writeFileSync(
    file,
    Buffer.concat([h, Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength)]),
  );
}

/** Ogg's CRC (polynomial 0x04c11db7, not reflected, no final xor). */
const CRC = new Uint32Array(256).map((_, i) => {
  let r = i << 24;
  for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
  return r >>> 0;
});
function oggCrc(page) {
  let crc = 0;
  for (const byte of page) crc = ((crc << 8) ^ CRC[((crc >>> 24) ^ byte) & 0xff]) >>> 0;
  return crc;
}
/** The pages of an Ogg file: offset, length, granule position, header type. */
function oggPages(b) {
  const pages = [];
  for (let o = 0; o < b.length;) {
    if (b.toString("ascii", o, o + 4) !== "OggS") throw new Error("not an Ogg page");
    const segments = b[o + 26];
    let body = 0;
    for (let k = 0; k < segments; k++) body += b[o + 27 + k];
    const length = 27 + segments + body;
    pages.push({
      o,
      length,
      type: b[o + 5],
      granule: b.readBigInt64LE(o + 6),
      data: o + 27 + segments,
    });
    o += length;
  }
  return pages;
}
/** An Opus packet's duration in 48 kHz samples (RFC 6716 §3.1: its TOC byte). */
function packetSamples(packet) {
  const toc = packet[0],
    config = toc >> 3;
  const frame =
    config < 12
      ? [480, 960, 1920, 2880][config & 3]
      : config < 16
        ? [480, 960][config & 1]
        : [120, 240, 480, 960][config & 3];
  const code = toc & 3;
  const frames = code === 0 ? 1 : code < 3 ? 2 : packet[1] & 0x3f;
  return frame * frames;
}
/**
 * The same Ogg Opus stream with a new pre-skip and end: the audio packets paged again so that
 * the last page holds the final `tail` packets (an end trimmed by the last page's granule
 * position must lie within that page: RFC 7845 §4.4). Granule positions count every packet's
 * samples from the stream's start, pre-skip included; the last page's is `end`.
 */
function repage(b, preSkip, end, tail = 8) {
  const pages = oggPages(b);
  const serial = b.readUInt32LE(pages[0].o + 14);
  // The packets: lacing values of 255 continue a packet, anything less ends it.
  const packets = [];
  let open = [];
  for (const p of pages) {
    const segs = b[p.o + 26];
    let at = p.data;
    for (let k = 0; k < segs; k++) {
      const len = b[p.o + 27 + k];
      open.push(b.subarray(at, at + len));
      at += len;
      if (len < 255) {
        packets.push(Buffer.concat(open));
        open = [];
      }
    }
  }
  if (open.length) throw new Error("a packet continues past the last page");
  const [head, tags, ...audio] = packets;
  const headOut = Buffer.from(head);
  headOut.writeUInt16LE(preSkip, 10);
  // Pages: OpusHead alone, OpusTags alone, then the audio in pages of at most 50 packets,
  // the last `tail` on a page of their own.
  const groups = [[headOut], [tags]];
  const body = audio.slice(0, Math.max(0, audio.length - tail)),
    last = audio.slice(Math.max(0, audio.length - tail));
  for (let i = 0; i < body.length; i += 50) groups.push(body.slice(i, i + 50));
  groups.push(last);
  const out = [];
  let samples = 0;
  groups.forEach((group, seq) => {
    const lacing = [];
    for (const packet of group) {
      for (let n = packet.length; n >= 255; n -= 255) lacing.push(255);
      lacing.push(packet.length % 255);
    }
    if (lacing.length > 255) throw new Error("too many segments for one page");
    let granule = 0n;
    if (seq >= 2) {
      for (const packet of group) samples += packetSamples(packet);
      granule = seq === groups.length - 1 ? BigInt(end) : BigInt(samples);
    }
    const h = Buffer.alloc(27 + lacing.length);
    h.write("OggS", 0);
    h[5] = seq === 0 ? 0x02 : seq === groups.length - 1 ? 0x04 : 0;
    h.writeBigInt64LE(granule, 6);
    h.writeUInt32LE(serial, 14);
    h.writeUInt32LE(seq, 18);
    h[26] = lacing.length;
    lacing.forEach((v, k) => (h[27 + k] = v));
    const page = Buffer.concat([h, ...group]);
    page.writeUInt32LE(oggCrc(page), 22);
    out.push(page);
  });
  if (BigInt(end) > BigInt(samples)) throw new Error("the end lies past the stream's samples");
  const tailSamples = last.reduce((a, p) => a + packetSamples(p), 0);
  if (BigInt(samples - tailSamples) > BigInt(end))
    throw new Error("the end lies before the last page");
  return Buffer.concat(out);
}

/** The Ogg Opus pre-skip (48 kHz samples) and the stream's decoded length (granule − pre-skip). */
function opusSpan(b) {
  const pages = oggPages(b);
  const head = pages[0];
  if (b.toString("ascii", head.data, head.data + 8) !== "OpusHead") throw new Error("not Opus");
  const preSkip = b.readUInt16LE(head.data + 10);
  return { pages, head, preSkip, length: Number(pages.at(-1).granule) - preSkip };
}

function encode(input, output) {
  execFileSync(
    "ffmpeg",
    ["-nostdin", "-v", "error", "-y", "-i", input, "-c:a", "libopus", "-b:a", `${KBPS}k`, "-vbr", "on",
      "-compression_level", "10", "-application", "audio", "-frame_duration", "20",
      "-map_metadata", "-1", "-fflags", "+bitexact", "-flags:a", "+bitexact", "-f", "ogg", output],
    { stdio: "inherit" },
  ); // prettier-ignore
}
/** Samples ffmpeg decodes from a file, at 48 kHz mono. */
function decodedLength(file) {
  const pcm = execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-i", file, "-f", "s16le", "-ac", "1", "-ar", "48000", "-"], {
    maxBuffer: 1 << 30,
  }); // prettier-ignore
  return pcm.length / 2;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "opus-"));
const made = [];
/** name → [the WAV's SHA-256 (16 hex), its length in 48 kHz samples, a loop]. */
const record = {};
let failed = 0;
try {
  for (const name of fs
    .readdirSync(AUDIO)
    .filter((f) => f.endsWith(".wav"))
    .sort()) {
    const wavPath = path.join(AUDIO, name);
    if (fs.statSync(wavPath).size < MIN_BYTES) continue;
    const opusName = name.replace(/\.wav$/, ".opus");
    const opusPath = path.join(AUDIO, opusName);
    const { rate, samples } = readWav(wavPath);
    const want = (samples.length * 48000) / rate;
    made.push(name);
    record[name] = [
      createHash("sha256").update(fs.readFileSync(wavPath)).digest("hex").slice(0, 16),
      want,
      LOOPS.has(name),
    ];
    if (!check) {
      if (LOOPS.has(name)) {
        // The loop with its own other end each side, then the header told to discard it.
        const c = Math.round(CONTEXT_S * rate);
        const wrapped = new Int16Array(samples.length + 2 * c);
        wrapped.set(samples.subarray(samples.length - c), 0);
        wrapped.set(samples, c);
        wrapped.set(samples.subarray(0, c), c + samples.length);
        const w = path.join(tmp, name);
        writeWav(w, rate, wrapped);
        encode(w, opusPath);
        const b = fs.readFileSync(opusPath);
        const span = opusSpan(b);
        const c48 = (c * 48000) / rate;
        if (!Number.isInteger(c48) || !Number.isInteger(want))
          throw new Error(`${name}: ${rate} Hz does not divide into 48 kHz samples`);
        const preSkip = span.preSkip + c48;
        if (preSkip > 0xffff) throw new Error(`${name}: pre-skip ${preSkip} too long`);
        fs.writeFileSync(opusPath, repage(b, preSkip, preSkip + want));
      } else encode(wavPath, opusPath);
    }
    if (!fs.existsSync(opusPath)) {
      console.error(`missing ${opusName}`);
      failed++;
      continue;
    }
    const span = opusSpan(fs.readFileSync(opusPath));
    const got = decodedLength(opusPath);
    // (32 kHz recordings: ffmpeg's resampling ahead of the encoder rounds by a sample or two.)
    const ok = LOOPS.has(name)
      ? span.length === want && got === want
      : Math.abs(span.length - want) <= 2;
    const kB = (f) => (fs.statSync(f).size / 1000).toFixed(1);
    console.log(
      `${ok ? "ok  " : "FAIL"} ${name.padEnd(38)} ${kB(wavPath).padStart(7)} kB → ${kB(opusPath).padStart(6)} kB` +
        `  ${want} samples, Ogg ${span.length}, ffmpeg ${got}${LOOPS.has(name) ? "  (loop)" : ""}`,
    );
    if (!ok) failed++;
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
const list = `/**
 * The WAV recordings in public/fps/audio that have an Ogg Opus copy beside them (same name,
 * .opus), written by scripts/fps/build-opus-audio.mjs: do not edit by hand. audio-core.ts
 * fetches the copy where this browser decodes Ogg Opus exactly, and the WAV otherwise.
 */
export const OPUS_COPIES: ReadonlySet<string> = new Set([
${made.map((n) => `  "${n}",`).join("\n")}
]);
`;
// (As Prettier writes it: one line a recording.)
const recordText = `{\n${Object.entries(record)
  .map(([n, v]) => `  ${JSON.stringify(n)}: [${v.map((x) => JSON.stringify(x)).join(", ")}]`)
  .join(",\n")}\n}\n`;
if (check) {
  for (const [file, text] of [
    [LIST, list],
    [RECORD, recordText],
  ])
    if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== text) {
      console.error(`${path.relative(ROOT, file)} does not match the WAVs: run the script`);
      failed++;
    }
} else {
  fs.writeFileSync(LIST, list);
  fs.writeFileSync(RECORD, recordText);
}
if (failed) {
  console.error(`${failed} problem(s)`);
  process.exit(1);
}
console.log(`${made.length} copies`);
