import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The island's model files name their pictures instead of carrying them
 * (art/blender/br/external_textures.mjs, 2026-12-01): one download per picture for every file
 * that uses it, and a half-size copy for the tiers that upload world textures at half size.
 * A model written by the art tools carries its pictures inside: run the tool after it.
 */
const MODELS = "public/fps/br/models";

function glbJson(file: string) {
  const buf = readFileSync(file);
  const length = buf.readUInt32LE(12);
  return JSON.parse(buf.subarray(20, 20 + length).toString("utf8")) as {
    images?: Array<{
      bufferView?: number;
      uri?: string;
      mimeType?: string;
      extras?: { low?: string };
    }>;
  };
}

/** A picture's pixel size from its header (WebP, JPEG, PNG). */
function size(data: Buffer): [number, number] {
  if (data.toString("ascii", 0, 4) === "RIFF") {
    const kind = data.toString("ascii", 12, 16);
    if (kind === "VP8X") return [1 + data.readUIntLE(24, 3), 1 + data.readUIntLE(27, 3)];
    if (kind === "VP8L") {
      const v = data.readUInt32LE(21);
      return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1];
    }
    return [data.readUInt16LE(26) & 0x3fff, data.readUInt16LE(28) & 0x3fff];
  }
  if (data.readUInt32BE(0) === 0x89504e47) return [data.readUInt32BE(16), data.readUInt32BE(20)];
  let at = 2;
  while (at < data.length) {
    const marker = data[at + 1]!;
    const length = data.readUInt16BE(at + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return [data.readUInt16BE(at + 7), data.readUInt16BE(at + 5)];
    at += 2 + length;
  }
  throw new Error("no picture size");
}

describe("island model pictures", () => {
  const files = readdirSync(MODELS).filter((f) => f.endsWith(".glb"));

  it("no published model file carries a picture inside (run external_textures.mjs)", () => {
    const embedded = files.filter((f) =>
      (glbJson(path.join(MODELS, f)).images ?? []).some((im) => im.bufferView !== undefined),
    );
    expect(embedded).toEqual([]);
  });

  it("every named picture is there, and its half-size copy is the size the tier made", () => {
    const checked = new Set<string>();
    let low = 0;
    for (const f of files)
      for (const im of glbJson(path.join(MODELS, f)).images ?? []) {
        expect(im.uri, f).toMatch(/^\.\.\/textures\/[0-9a-f]{16}\.(webp|jpg|png)$/);
        const full = path.join(MODELS, im.uri!);
        if (checked.has(full)) continue;
        checked.add(full);
        expect(existsSync(full), full).toBe(true);
        const [w, h] = size(readFileSync(full));
        // As texture-quality.ts worldTextureSize at 0.5: pictures over 256 px only.
        if (Math.max(w, h) <= 256) {
          expect(im.extras?.low, full).toBeUndefined();
          continue;
        }
        expect(im.extras?.low, full).toBe(im.uri!.replace("../textures/", "../textures/low/"));
        const half = path.join(MODELS, im.extras!.low!);
        expect(size(readFileSync(half)), half).toEqual([
          Math.max(1, Math.round(w * 0.5)),
          Math.max(1, Math.round(h * 0.5)),
        ]);
        low++;
      }
    expect(checked.size).toBeGreaterThan(1000);
    expect(low).toBeGreaterThan(500);
  });
});
