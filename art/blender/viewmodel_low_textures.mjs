/**
 * The first-person viewmodels' shared pictures at half size, for the Low tier
 * (final optimisation pass, 2026-12-08).
 *
 * viewmodel-shared.glb (dedupe_viewmodel_textures.mjs) holds the hands', sleeves', watch's and
 * the paired guns' pictures once for every viewmodel: 58 pictures, 12.2 MB, twenty of them
 * 2048 px square. Every tier downloaded and decoded them at full size: 16 MB of memory each
 * for a 2048 px picture and 21 MB more on the GPU once drawn, on machines whose whole frame is
 * 1280 x 720. The island's pictures have had half-size copies for the Low tier since
 * external_textures.mjs; this makes the same for the pack, with the same resize.
 *
 *   node art/blender/viewmodel_low_textures.mjs          → public/fps/models/viewmodel-shared-low.glb
 *   node art/blender/viewmodel_low_textures.mjs --check  fails if that file is not what this makes
 *
 * The low pack has the same materials by the same keys (viewmodel-shared.json is for both),
 * each with its picture at half size where the picture is over KEEP_PX on its longer side and
 * is not one of KEEP_KEYS; the others are copied as they are. Run it after dedupe_viewmodel_textures.mjs changes the
 * pack (tests/fps-viewmodel-low-pack.test.ts fails while the two disagree).
 *
 * Which are halved was measured, not assumed: perf-lab's `vmtex` scenario draws each gun's
 * view with full and half-size pictures in the same frame at the Low tier's own 1280 x 720
 * and compares them (claude/final-loading-memory-viewmodel-optimization-2026-12-08.md).
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Document, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import sharp from "sharp";
import { halfPicture } from "./br/external_textures.mjs";

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../public/fps/models");
const FULL = path.join(DIR, "viewmodel-shared.glb");
const LOW = path.join(DIR, "viewmodel-shared-low.glb");
/** Pictures up to this size (px, the longer side) are not halved. */
export const KEEP_PX = 512;
/**
 * Normal maps kept at full size: halved alone, each of these changed the frame it was drawn
 * in (perf-lab vmtex on the Intel UHD at the Low tier's 1280 x 720, 2026-12-08: the worst
 * PSNR over every gun and pose, and the share of the view's pixels more than 3/255 off).
 * Every other picture of the pack stayed at 52 dB or more and under 1 % halved.
 */
export const KEEP_KEYS = new Set([
  "shared-f88022c64a5a", // the Deagle's slide: 41.6 dB, 1.6 % (aiming)
  "shared-ef1d1d511dbe", // the police sleeve's cloth: 41.7 dB, 9.8 % (the bolt rifles' reload)
  "shared-179affb434e4", // the MP5's stock: 43.0 dB, 6.2 %
  "shared-c9db72450b69", // the arms, the Deagle's pair: 44.0 dB, 3.5 %
  "shared-22f92d173cff", // the MP5's body: 48.0 dB, 1.0 %
  "shared-881699a1d9c7", // the Deagle's frame: 49.5 dB, 0.6 %
]);
/**
 * How a half-size picture is stored. A colour: lossy WebP at 90. A picture of numbers (a
 * normal map; occlusion, roughness and metal in one): WebP near-lossless at 40. A lossy WebP
 * keeps two of its three channels at half the size again, which a colour bears and numbers do
 * not: stored lossy at any quality these came to 25-31 dB of what they should be, and the
 * frame drawn with them to 34-41 dB on the Deagle and the MP5 (up to 23 % of the view's
 * pixels off) where near-lossless leaves it at 45 dB or more. It costs bytes: the low pack
 * is 9.3 MB and not 6.0.
 */
const COLOUR_QUALITY = 90;
const DATA_NEAR = 40;

const EXT = { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png" };
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const full = await io.read(FULL);
// Which keys are normal maps (viewmodel-shared.json says where each key goes).
const map = JSON.parse(fs.readFileSync(path.join(DIR, "viewmodel-shared.json"), "utf8"));
const normals = new Set(),
  numeric = new Set();
for (const materials of Object.values(map))
  for (const slots of Object.values(materials))
    for (const [slot, key] of Object.entries(slots)) {
      if (slot === "normalTexture") normals.add(key);
      if (slot !== "baseColorTexture" && slot !== "emissiveTexture") numeric.add(key);
    }
for (const key of KEEP_KEYS)
  if (!normals.has(key)) throw new Error(`${key} is not a normal map of the pack`);

const low = new Document();
low.createBuffer();
low.createScene("viewmodel-shared-low");
const rows = [];
for (const material of full.getRoot().listMaterials()) {
  const texture = material.getBaseColorTexture();
  const image = texture?.getImage();
  if (!image) continue;
  const key = material.getName();
  const mime = texture.getMimeType();
  const meta = await sharp(image).metadata();
  const halve = Math.max(meta.width, meta.height) > KEEP_PX && !KEEP_KEYS.has(key);
  const numbers = numeric.has(key);
  const small = halve
    ? await halfPicture(sharp, Buffer.from(image), `${key}.${EXT[mime] ?? "png"}`, meta, {
        quality: COLOUR_QUALITY,
        near: numbers ? DATA_NEAR : 0,
      })
    : image;
  low
    .createMaterial(key)
    .setBaseColorTexture(low.createTexture(key).setImage(small).setMimeType(mime));
  rows.push({
    key,
    from: [meta.width, meta.height],
    halved: halve,
    bytes: [image.length, small.length],
  });
}
const bytes = Buffer.from(await io.writeBinary(low));
const digest = (b) => createHash("sha256").update(b).digest("hex").slice(0, 16);
const check = process.argv.includes("--check");
if (check) {
  const have = fs.existsSync(LOW) ? digest(fs.readFileSync(LOW)) : "none";
  if (have !== digest(bytes)) {
    console.error(
      `viewmodel-shared-low.glb is stale (${have} != ${digest(bytes)}): run this without --check`,
    );
    process.exit(1);
  }
} else fs.writeFileSync(LOW, bytes);
const mb = (n) => (n / 1e6).toFixed(2);
const px = (r) => r.from[0] * r.from[1] * (r.halved ? 0.25 : 1);
console.log(
  JSON.stringify({
    pictures: rows.length,
    halved: rows.filter((r) => r.halved).length,
    fullMB: +mb(fs.statSync(FULL).size),
    lowMB: +mb(bytes.length),
    // Decoded (4 bytes a pixel), and on the GPU with mipmaps (a third more).
    decodedFullMB: +((rows.reduce((n, r) => n + r.from[0] * r.from[1], 0) * 4) / 1048576).toFixed(
      0,
    ),
    decodedLowMB: +((rows.reduce((n, r) => n + px(r), 0) * 4) / 1048576).toFixed(0),
    digest: digest(bytes),
  }),
);
