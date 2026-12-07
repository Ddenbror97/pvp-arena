import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fitWithin, pictureSize } from "@/lib/fps/sized-pictures";

/**
 * A skin's pictures are decoded at the size they are drawn at (sized-pictures.ts): the size is
 * read from the head of the picture's own bytes, before anything is decoded.
 */
/** The pictures a GLB carries itself: [mime type, bytes]. */
function pictures(file: string): Array<[string, Uint8Array]> {
  const glb = readFileSync(file);
  const jsonLength = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString("utf8")) as {
    images?: Array<{ mimeType: string; bufferView: number }>;
    bufferViews: Array<{ byteOffset?: number; byteLength: number }>;
  };
  const bin = 20 + jsonLength + 8;
  return (json.images ?? []).map((image) => {
    const view = json.bufferViews[image.bufferView]!;
    const at = bin + (view.byteOffset ?? 0);
    return [image.mimeType, new Uint8Array(glb.subarray(at, at + view.byteLength))];
  });
}

describe("a picture's size from its first bytes", () => {
  it("reads every skin's own pictures from 32 bytes: WebP, a power of two, 512 to 2048", () => {
    let read = 0;
    for (const skin of ["sakura_rogue", "the_undertaker", "woodland_ghillie", "mad_joker"]) {
      const list = pictures(`public/fps/models/skins/${skin}.glb`);
      expect(list.length, skin).toBeGreaterThan(0);
      for (const [mime, bytes] of list) {
        expect(mime).toBe("image/webp");
        const size = pictureSize(bytes.subarray(0, 32));
        expect(size, skin).not.toBeNull();
        const [w, h] = size!;
        expect([512, 1024, 2048], `${skin}: ${w} x ${h}`).toContain(w);
        expect(h).toBe(w);
        read++;
      }
    }
    expect(read).toBeGreaterThanOrEqual(11);
  });

  it("reads a PNG's header, and says nothing of what it does not know", () => {
    const png = new Uint8Array(32);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
    png.set([0, 0, 8, 0, 0, 0, 4, 0], 16);
    expect(pictureSize(png)).toEqual([2048, 1024]);
    expect(pictureSize(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46]))).toBeNull();
    expect(pictureSize(new Uint8Array(0))).toBeNull();
  });

  it("makes the longest side the limit, and leaves a picture within it alone", () => {
    expect(fitWithin(2048, 2048, 1024)).toEqual([1024, 1024]);
    expect(fitWithin(2048, 1024, 1024)).toEqual([1024, 512]);
    // (Never larger: a 512 picture is not blown up to the limit.)
    expect(fitWithin(512, 512, 1024)).toBeNull();
    expect(fitWithin(1024, 1024, 1024)).toBeNull();
    expect(fitWithin(2048, 2048, Infinity)).toBeNull();
  });
});
