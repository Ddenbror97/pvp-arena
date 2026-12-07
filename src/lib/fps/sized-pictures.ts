/**
 * A glTF file's pictures decoded at most `max` pixels across (remaining-work pass, 2026-12-07).
 *
 * Below the high tier a skin's textures are drawn at 1024 at most. They were decoded whole
 * (2048), then made smaller from the decoded bitmap: that second step runs on the main thread
 * (createImageBitmap from an ImageBitmap; a fifth of the script time of a crowd in mixed skins
 * coming into view, on a machine where each newly seen skin cost a frame of about 90 ms). Asked
 * of the file's bytes instead, the browser decodes and scales in one step off the main thread,
 * and the bitmap that arrives is the one that is uploaded.
 *
 * Stands in for a GLTFParser's `textureLoader` (an ImageBitmapLoader) for the pictures the file
 * carries itself; anything else, and a picture whose size cannot be read, goes to the loader it
 * replaces as before.
 */
type BitmapLoader = {
  isImageBitmapLoader?: boolean;
  options?: ImageBitmapOptions | undefined;
  load(
    url: string,
    onLoad: (bitmap: ImageBitmap) => void,
    onProgress?: unknown,
    onError?: (error: unknown) => void,
  ): unknown;
};

/** A picture's width and height from the head of its file: WebP and PNG; else null. */
export function pictureSize(head: Uint8Array): [number, number] | null {
  const ascii = (at: number, n: number) => String.fromCharCode(...head.subarray(at, at + n));
  if (head.length >= 24 && head[0] === 0x89 && ascii(1, 3) === "PNG") {
    const be = (at: number) =>
      ((head[at]! << 24) | (head[at + 1]! << 16) | (head[at + 2]! << 8) | head[at + 3]!) >>> 0;
    return [be(16), be(20)];
  }
  if (head.length >= 30 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
    const kind = ascii(12, 4);
    const le24 = (at: number) => head[at]! | (head[at + 1]! << 8) | (head[at + 2]! << 16);
    // Extended: canvas width and height minus one, 24 bits each.
    if (kind === "VP8X") return [le24(24) + 1, le24(27) + 1];
    // Lossy: after the frame tag and its start code, 14 bits each.
    if (kind === "VP8 " && head[23] === 0x9d && head[24] === 0x01 && head[25] === 0x2a)
      return [(head[26]! | (head[27]! << 8)) & 0x3fff, (head[28]! | (head[29]! << 8)) & 0x3fff];
    // Lossless: after the signature byte, 14 bits each, minus one.
    if (kind === "VP8L" && head[20] === 0x2f) {
      const bits = (head[21]! | (head[22]! << 8) | (head[23]! << 16) | (head[24]! << 24)) >>> 0;
      return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
    }
  }
  return null;
}

/** The size a `w` × `h` picture is decoded at: its own, or its longest side made `max`. */
export function fitWithin(w: number, h: number, max: number): [number, number] | null {
  const k = max / Math.max(w, h);
  if (!(k < 1) || !(w > 0) || !(h > 0)) return null;
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

export function sizedPictures(inner: BitmapLoader, max: number): BitmapLoader {
  return {
    isImageBitmapLoader: true,
    options: inner.options,
    load(url, onLoad, onProgress, onError) {
      // (The file's own pictures arrive as blob: URLs, GLTFParser.loadImageSource.)
      if (!url.startsWith("blob:")) return inner.load(url, onLoad, onProgress, onError);
      fetch(url)
        .then((r) => r.blob())
        .then(async (blob) => {
          const size = pictureSize(new Uint8Array(await blob.slice(0, 32).arrayBuffer()));
          const fit = size ? fitWithin(size[0], size[1], max) : null;
          return createImageBitmap(blob, {
            ...inner.options,
            // (As ImageBitmapLoader: the colours and normals untouched.)
            colorSpaceConversion: "none",
            ...(fit ? { resizeWidth: fit[0], resizeHeight: fit[1], resizeQuality: "high" } : {}),
          });
        })
        .then(onLoad, onError);
      return undefined;
    },
  };
}
