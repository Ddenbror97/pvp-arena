/**
 * The island's textures as files of their own, once each, beside the models that use them
 * (first-entry loading audit, 2026-12-01).
 *
 * A model file used to carry its own copy of every picture it shows. The kits' buildings share
 * their walls, roofs and floors, so the 3,212 model files a match loads carried 46 MB of images
 * of which only 29 MB were different pictures: one 21 kB texture was downloaded in 139 files.
 * (The game already decoded each picture once, shared-textures.ts; it still downloaded every
 * copy.) And on the Low tier every picture was downloaded at full size and halved in the
 * browser (texture-quality.ts).
 *
 * This rewrites each published model file (public/fps/br/models/*.glb) so that each picture it
 * embedded is a file under public/fps/br/textures, named by its content:
 *  - the glTF image becomes `{ uri: "../textures/<hash>.<ext>" }` (standard glTF: any loader
 *    reads it, relative to the model file);
 *  - a picture larger than 256 px also gets a half-size copy, textures/low/<hash>.<ext>, named
 *    in the image's `extras.low`. The island's loader takes it on the tiers that upload world
 *    textures at half size (texture-quality.ts worldTextureSize: the same size it made in the
 *    browser before), and does not halve it again;
 *  - the image's bytes leave the file's binary chunk, the rest of the chunk is laid out again
 *    and every buffer view keeps its content (checked when written).
 * Files with no embedded picture are left as they are, so running it again changes nothing.
 *
 *   node art/blender/br/external_textures.mjs          rewrite what still embeds a picture
 *   node art/blender/br/external_textures.mjs --dry    list it
 *
 * Run it after anything writes a model file into public/fps/br/models (a new model, a
 * revision, a fit-out): the art tools write their models with the pictures inside, as glTF
 * tools do. tests/br-model-textures.test.ts fails while a published model embeds one.
 * model-files.mjs puts the pictures back into a file it moves to the tools' store
 * (art/br/models-base), so stored files stay whole.
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
export const MODELS_DIR = path.join(REPO, "public/fps/br/models");
export const TEXTURES_DIR = path.join(REPO, "public/fps/br/textures");
/** As texture-quality.ts: pictures up to this size (px) are never halved. */
export const MIN_SIZE = 256;
const EXT = { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png" };
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

/** A GLB's JSON and binary chunk. */
export function readGlb(buf) {
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error("not a GLB");
  let off = 12,
    json = null,
    bin = null;
  while (off < buf.length) {
    const len = buf.readUInt32LE(off),
      type = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === JSON_CHUNK) json = JSON.parse(data.toString("utf8"));
    else if (type === BIN_CHUNK) bin = data;
    off += 8 + len;
  }
  return { json, bin };
}

const pad4 = (n) => (n + 3) & ~3;
export function writeGlb(json, bin) {
  const text = Buffer.from(JSON.stringify(json), "utf8");
  const jsonLen = pad4(text.length);
  const binLen = bin && bin.length ? pad4(bin.length) : 0;
  const total = 12 + 8 + jsonLen + (binLen ? 8 + binLen : 0);
  const out = Buffer.alloc(total);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(total, 8);
  out.writeUInt32LE(jsonLen, 12);
  out.writeUInt32LE(JSON_CHUNK, 16);
  text.copy(out, 20);
  out.fill(0x20, 20 + text.length, 20 + jsonLen);
  if (binLen) {
    const at = 20 + jsonLen;
    out.writeUInt32LE(binLen, at);
    out.writeUInt32LE(BIN_CHUNK, at + 4);
    bin.copy(out, at + 8);
  }
  return out;
}

/** Every place a GLB's JSON names a buffer view, as this pipeline writes them. */
function viewRefs(json) {
  const refs = [];
  for (const a of json.accessors ?? []) {
    if (a.bufferView !== undefined) refs.push([a, "bufferView"]);
    if (a.sparse) refs.push([a.sparse.indices, "bufferView"], [a.sparse.values, "bufferView"]);
  }
  for (const im of json.images ?? [])
    if (im.bufferView !== undefined) refs.push([im, "bufferView"]);
  // Anything else naming a buffer view (an extension this does not know): refuse the file.
  let count = 0;
  (function walk(v) {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        if (k === "bufferView") count++;
        walk(x);
      }
  })(json);
  if (count !== refs.length) throw new Error("a buffer view is named outside accessors/images");
  return refs;
}

/**
 * The binary chunk without the given views' bytes. Every byte range of the binary buffer
 * (buffer 0) that something else reads, a plain view's or an EXT_meshopt_compression stream's,
 * is copied in its order, each at a 16-byte boundary, and its offset updated.
 */
function relayout(json, bin, dropped) {
  const ranges = [];
  json.bufferViews.forEach((v, i) => {
    if (dropped.has(i)) return;
    if (v.buffer === 0) ranges.push({ obj: v, offset: v.byteOffset ?? 0, length: v.byteLength });
    const m = v.extensions?.EXT_meshopt_compression;
    if (m && m.buffer === 0)
      ranges.push({ obj: m, offset: m.byteOffset ?? 0, length: m.byteLength });
  });
  ranges.sort((a, b) => a.offset - b.offset);
  let size = 0;
  for (const r of ranges) size = ((size + 15) & ~15) + r.length;
  const out = Buffer.alloc(size);
  let at = 0;
  for (const r of ranges) {
    at = (at + 15) & ~15;
    bin.copy(out, at, r.offset, r.offset + r.length);
    r.obj.byteOffset = at;
    at += r.length;
  }
  return out;
}

/** Drop buffer views `dropped` from the JSON, renumbering every reference to the rest. */
function dropViews(json, dropped) {
  const map = new Map();
  const kept = [];
  json.bufferViews.forEach((v, i) => {
    if (dropped.has(i)) return;
    map.set(i, kept.length);
    kept.push(v);
  });
  for (const [obj, key] of viewRefs(json)) {
    if (!map.has(obj[key])) throw new Error("a dropped buffer view is still named");
    obj[key] = map.get(obj[key]);
  }
  json.bufferViews = kept;
}

const sha = (data) => createHash("sha1").update(data).digest("hex").slice(0, 16);

/** The bytes of every buffer view's content, for the check after a rewrite. */
function viewContents(json, bin) {
  return json.bufferViews.map((v) => {
    const m = v.extensions?.EXT_meshopt_compression;
    const src = m && m.buffer === 0 ? m : v.buffer === 0 ? v : null;
    return src
      ? sha(bin.subarray(src.byteOffset ?? 0, (src.byteOffset ?? 0) + src.byteLength))
      : null;
  });
}

/**
 * One model file with its embedded pictures written out. Returns null when it embeds none.
 * `write(name, bytes)` stores a picture (by its content name) and resolves to its pixel size.
 */
export async function externalize(buf, writePicture) {
  const { json, bin } = readGlb(buf);
  const images = json.images ?? [];
  const embedded = images.flatMap((im, i) => (im.bufferView !== undefined ? [i] : []));
  if (!embedded.length) return null;
  viewRefs(json); // (refuses an unknown layout before anything is written)
  const before = viewContents(json, bin);
  const dropped = new Set();
  for (const i of embedded) {
    const im = images[i];
    const v = json.bufferViews[im.bufferView];
    if (v.buffer !== 0 || v.extensions) throw new Error("an image view not in the binary chunk");
    const data = bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    const ext = EXT[im.mimeType];
    if (!ext) throw new Error(`image type ${im.mimeType}`);
    const name = `${sha(data)}.${ext}`;
    const { low } = await writePicture(name, data);
    dropped.add(im.bufferView);
    delete im.bufferView;
    im.uri = `../textures/${name}`;
    if (low) im.extras = { ...(im.extras ?? {}), low: `../textures/low/${name}` };
  }
  // A view kept only if something else reads it (an image's view is read by nothing else).
  const keptBefore = before.filter((_, i) => !dropped.has(i));
  const newBin = relayout(json, bin, dropped);
  dropViews(json, dropped);
  json.buffers[0].byteLength = newBin.length;
  const after = viewContents(json, newBin);
  if (after.length !== keptBefore.length || after.some((h, i) => h !== keptBefore[i]))
    throw new Error("a buffer view's content changed");
  return writeGlb(json, newBin);
}

/** The reverse, for a file leaving the published folder: its pictures back inside. */
export function embed(buf, glbDir) {
  const { json, bin } = readGlb(buf);
  const images = json.images ?? [];
  const outside = images.flatMap((im, i) => (im.uri && !im.uri.startsWith("data:") ? [i] : []));
  if (!outside.length) return null;
  const parts = [bin ?? Buffer.alloc(0)];
  let size = parts[0].length;
  for (const i of outside) {
    const im = images[i];
    const data = fs.readFileSync(path.resolve(glbDir, decodeURIComponent(im.uri)));
    size = (size + 15) & ~15;
    const offset = size;
    parts.push({ offset, data });
    size += data.length;
    json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: data.length });
    im.bufferView = json.bufferViews.length - 1;
    delete im.uri;
    if (im.extras) {
      delete im.extras.low;
      if (!Object.keys(im.extras).length) delete im.extras;
    }
  }
  const out = Buffer.alloc(size);
  parts[0].copy(out, 0);
  for (const p of parts.slice(1)) p.data.copy(out, p.offset);
  json.buffers[0].byteLength = size;
  return writeGlb(json, out);
}

/** WebP stored without loss (a VP8L stream): its half-size copy is kept lossless too. */
const losslessWebp = (data) => data.includes(Buffer.from("VP8L"));

/**
 * A picture at half its size, in its own format: what the Low tier is given (the island's
 * pictures here; the first-person pack's by art/blender/viewmodel_low_textures.mjs). The size
 * the browser made before (texture-quality.ts worldTextureSize, scale 0.5). `quality`: for a
 * lossy WebP (85 unless given). `near`: WebP's near-lossless at that level instead, for a
 * picture whose channels are numbers and not a colour (a normal map, or occlusion, roughness
 * and metal in one): a lossy WebP stores two of three channels at half the size again.
 */
export async function halfPicture(sharp, data, name, meta, { quality = 85, near = 0 } = {}) {
  const w = Math.max(1, Math.round(meta.width * 0.5));
  const h = Math.max(1, Math.round(meta.height * 0.5));
  let img = sharp(data).resize(w, h, { fit: "fill", kernel: "linear" });
  if (name.endsWith(".webp"))
    img = losslessWebp(data)
      ? img.webp({ lossless: true, effort: 6 })
      : near
        ? img.webp({ nearLossless: true, quality: near, effort: 6 })
        : img.webp({ quality, alphaQuality: 100, effort: 6 });
  else if (name.endsWith(".jpg")) img = img.jpeg({ quality: 88, mozjpeg: true });
  else img = img.png({ compressionLevel: 9 });
  return img.toBuffer();
}

/** Writes pictures under `dir` (and the half-size copy under dir/low) once each. */
export function pictureWriter(dir = TEXTURES_DIR, { dry = false } = {}) {
  const done = new Map();
  let sharp = null;
  const stats = { files: 0, bytes: 0, low: 0, lowBytes: 0 };
  async function write(name, data) {
    let pending = done.get(name);
    if (!pending) {
      pending = (async () => {
        sharp ??= (await import("sharp")).default;
        const meta = await sharp(data).metadata();
        const low = Math.max(meta.width, meta.height) > MIN_SIZE;
        const full = path.join(dir, name);
        if (!fs.existsSync(full)) {
          stats.files++;
          stats.bytes += data.length;
          if (!dry) fs.writeFileSync(full, data);
        }
        const lowFile = path.join(dir, "low", name);
        if (low && !fs.existsSync(lowFile)) {
          const small = await halfPicture(sharp, data, name, meta);
          stats.low++;
          stats.lowBytes += small.length;
          if (!dry) fs.writeFileSync(lowFile, small);
        }
        return { low };
      })();
      done.set(name, pending);
    }
    return pending;
  }
  return { write, stats };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dry = process.argv.includes("--dry");
  if (!dry) fs.mkdirSync(path.join(TEXTURES_DIR, "low"), { recursive: true });
  const writer = pictureWriter(TEXTURES_DIR, { dry });
  let files = 0,
    before = 0,
    after = 0;
  const names = fs.readdirSync(MODELS_DIR).filter((f) => f.endsWith(".glb"));
  for (const f of names) {
    const p = path.join(MODELS_DIR, f);
    const buf = fs.readFileSync(p);
    const out = await externalize(buf, writer.write);
    if (!out) continue;
    files++;
    before += buf.length;
    after += out.length;
    if (dry) console.log(f);
    else fs.writeFileSync(p, out);
  }
  const s = writer.stats;
  console.log(
    `${dry ? "would rewrite" : "rewrote"} ${files} model files: ${(before / 1e6).toFixed(1)} → ${(after / 1e6).toFixed(1)} MB; ` +
      `${s.files} new pictures (${(s.bytes / 1e6).toFixed(1)} MB), ${s.low} half-size copies (${(s.lowBytes / 1e6).toFixed(1)} MB)`,
  );
}
