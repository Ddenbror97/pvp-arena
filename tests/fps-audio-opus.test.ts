import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  decodesOpusExactly,
  fetchSample,
  forgetOpusCheck,
  OPUS_PROBE,
  OPUS_PROBE_SAMPLES,
} from "../src/lib/fps/audio-core";
import { OPUS_COPIES } from "../src/lib/fps/audio-opus";
import record from "./fixtures/opus-copies.json";

/**
 * The Opus copies of the WAV recordings (scripts/fps/build-opus-audio.mjs): each is the copy of
 * the WAV beside it as it is now, with the WAV's length to the sample, and a browser gets it only
 * where it decodes Ogg Opus exactly.
 */
const AUDIO = "public/fps/audio/";
const byName = record as Record<string, [string, number, boolean]>;

/** An Ogg file's pages, each checked against its CRC (polynomial 0x04c11db7). */
const TABLE = new Uint32Array(256).map((_, i) => {
  let r = i << 24;
  for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
  return r >>> 0;
});
function oggPages(b: Buffer) {
  const pages: Array<{ granule: bigint; data: Buffer; crcOk: boolean }> = [];
  for (let o = 0; o < b.length;) {
    expect(b.toString("ascii", o, o + 4)).toBe("OggS");
    const segments = b[o + 26]!;
    let body = 0;
    for (let k = 0; k < segments; k++) body += b[o + 27 + k]!;
    const page = Buffer.from(b.subarray(o, o + 27 + segments + body));
    const stored = page.readUInt32LE(22);
    page.writeUInt32LE(0, 22);
    let crc = 0;
    for (const byte of page) crc = ((crc << 8) ^ TABLE[((crc >>> 24) ^ byte) & 0xff]!) >>> 0;
    pages.push({
      granule: b.readBigInt64LE(o + 6),
      data: b.subarray(o + 27 + segments, o + 27 + segments + body),
      crcOk: crc === stored,
    });
    o += page.length;
  }
  return pages;
}
/** A 16-bit PCM WAV's rate and sample count. */
function wavLength(b: Buffer) {
  let o = 12,
    rate = 0,
    samples = 0;
  while (o + 8 <= b.length) {
    const id = b.toString("ascii", o, o + 4),
      size = b.readUInt32LE(o + 4);
    if (id === "fmt ") rate = b.readUInt32LE(o + 12);
    if (id === "data") samples = size / 2;
    o += 8 + size + (size & 1);
  }
  return { rate, samples };
}

describe("Opus copies of the recordings", () => {
  it("lists every WAV of 40 kB or more, and no other", () => {
    const big = readdirSync(AUDIO)
      .filter((f) => f.endsWith(".wav") && statSync(AUDIO + f).size >= 40_000)
      .sort();
    expect([...OPUS_COPIES].sort()).toEqual(big);
    expect(Object.keys(byName).sort()).toEqual(big);
  });

  it("is each the copy of the WAV beside it now, mono, with its length to the sample", () => {
    for (const name of OPUS_COPIES) {
      const wav = readFileSync(AUDIO + name);
      const [sha, length, loop] = byName[name]!;
      // A WAV changed since its copy was made: run the script again.
      expect(createHash("sha256").update(wav).digest("hex").slice(0, 16), name).toBe(sha);
      const { rate, samples } = wavLength(wav);
      expect((samples * 48000) / rate, name).toBe(length);
      const file = AUDIO + name.replace(/\.wav$/, ".opus");
      expect(existsSync(file), file).toBe(true);
      const pages = oggPages(readFileSync(file));
      expect(
        pages.every((p) => p.crcOk),
        name,
      ).toBe(true);
      const head = pages[0]!.data;
      expect(head.toString("ascii", 0, 8)).toBe("OpusHead");
      // Mono, channel mapping family 0: what every browser that decodes Opus decodes.
      expect([head[9], head[18]], name).toEqual([1, 0]);
      const decoded = Number(pages.at(-1)!.granule) - head.readUInt16LE(10);
      // A loop exactly (its context is trimmed by the header); a one-shot resampled from
      // 32 kHz to within two samples.
      if (loop) expect(decoded, name).toBe(length);
      else expect(Math.abs(decoded - length), name).toBeLessThanOrEqual(2);
    }
  });

  it("makes the probe the clip it says it is", () => {
    const pages = oggPages(Buffer.from(OPUS_PROBE, "base64"));
    expect(pages.every((p) => p.crcOk)).toBe(true);
    const head = pages[0]!.data;
    expect(Number(pages.at(-1)!.granule) - head.readUInt16LE(10)).toBe(OPUS_PROBE_SAMPLES);
  });
});

describe("which file a browser gets", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    forgetOpusCheck();
  });
  const PROBE_BYTES = Buffer.from(OPUS_PROBE, "base64").length;
  /** A context whose decoder gives the probe `probeLength` samples at `rate`. */
  function context(probeLength: number | Error, rate = 48000) {
    return {
      decodeAudioData: vi.fn(async (bytes: ArrayBuffer) => {
        if (bytes.byteLength === PROBE_BYTES) {
          if (probeLength instanceof Error) throw probeLength;
          return { length: probeLength, sampleRate: rate };
        }
        return { decoded: bytes.byteLength };
      }),
    } as unknown as BaseAudioContext;
  }
  function serve(missing: string[] = []) {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(url);
        return missing.some((m) => url.endsWith(m))
          ? new Response("no", { status: 404 })
          : new Response(new Uint8Array(url.endsWith(".opus") ? 10 : 64));
      }),
    );
    return asked;
  }

  it("decodes the copy where the probe comes back exact (at any context rate)", async () => {
    for (const [length, rate] of [
      [700, 48000],
      [643, 44100],
    ] as const) {
      forgetOpusCheck();
      const asked = serve();
      const ctx = context(length, rate);
      expect(await decodesOpusExactly(ctx)).toBe(true);
      expect(await fetchSample(ctx, "/fps/audio/awp-shot-v2.wav")).toEqual({ decoded: 10 });
      expect(asked).toEqual(["/fps/audio/awp-shot-v2.opus"]);
    }
  });

  it("decodes the WAV where the probe comes back long, short or not at all", async () => {
    // Pre-skip ignored (+312), the end not trimmed (two whole packets), Chrome's WebM path
    // (−24), and a decoder that refuses Ogg Opus.
    for (const probe of [1012, 1920, 676, new Error("EncodingError")]) {
      forgetOpusCheck();
      const asked = serve();
      const ctx = context(probe);
      expect(await decodesOpusExactly(ctx)).toBe(false);
      expect(await fetchSample(ctx, "/fps/audio/awp-shot-v2.wav")).toEqual({ decoded: 64 });
      expect(asked).toEqual(["/fps/audio/awp-shot-v2.wav"]);
    }
  });

  it("asks the browser once a page", async () => {
    serve();
    const ctx = context(700);
    await fetchSample(ctx, "/fps/audio/awp-shot-v2.wav");
    await fetchSample(ctx, "/fps/audio/br-door-v1.wav");
    const probes = (ctx.decodeAudioData as ReturnType<typeof vi.fn>).mock.calls.filter(
      ([b]) => (b as ArrayBuffer).byteLength === PROBE_BYTES,
    );
    expect(probes).toHaveLength(1);
  });

  it("falls back to the WAV when the copy is missing", async () => {
    const asked = serve(["awp-shot-v2.opus"]);
    expect(await fetchSample(context(700), "/fps/audio/awp-shot-v2.wav")).toEqual({
      decoded: 64,
    });
    expect(asked).toEqual(["/fps/audio/awp-shot-v2.opus", "/fps/audio/awp-shot-v2.wav"]);
  });

  it("keeps a recording without a copy as it was", async () => {
    const asked = serve();
    expect(await fetchSample(context(700), "/fps/audio/hit-marker-v1.wav")).toEqual({
      decoded: 64,
    });
    expect(asked).toEqual(["/fps/audio/hit-marker-v1.wav"]);
  });
});
