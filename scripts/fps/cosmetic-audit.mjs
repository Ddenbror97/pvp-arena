/**
 * What every cosmetic costs to draw (final performance audit, 2026-12-07; owner: "A significant
 * amount of performance may be lost through individual cosmetic assets"): each character skin,
 * gun, weapon skin, piece of worn gear and canopy read from its file, with nothing loaded into
 * a browser.
 *
 *   node scripts/fps/cosmetic-audit.mjs [--json=<out.json>] [--md=<out.md>]
 *
 * Per model: triangles, vertices, draws (one per primitive: a skinned mesh or a part), materials,
 * bones, bone influences per vertex (the most any vertex has, and the mean), textures and what
 * they take on the GPU. A texture's GPU size is counted as the game holds it: a WebP, PNG or JPEG
 * is decoded to 4 bytes a pixel, a KTX2 stays block-compressed at 1 byte a pixel; both with
 * their mip chain (× 4/3). Weapon skins are textures only (weapon-skins.ts): counted per skin and
 * per quality tier, as one player loads them.
 *
 * `cosmeticAudit()` is what tests/cosmetic-budget.test.ts reads: the budget every asset here
 * must stay inside (COSMETIC_BUDGET in src/lib/fps/cosmetic-budget.ts).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MeshoptDecoder } from "meshoptimizer";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const MODELS = path.join(ROOT, "public/fps/models");
const BR = path.join(ROOT, "public/fps/br/models");

/** A picture's width and height from its first bytes (WebP, PNG, JPEG, KTX2), or null. */
export function pictureSize(b) {
  if (
    b.length > 30 &&
    b.toString("ascii", 0, 4) === "RIFF" &&
    b.toString("ascii", 8, 12) === "WEBP"
  ) {
    const kind = b.toString("ascii", 12, 16);
    if (kind === "VP8X") return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
    if (kind === "VP8 ") return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    if (kind === "VP8L") {
      const v = b.readUInt32LE(21);
      return [1 + (v & 0x3fff), 1 + ((v >> 14) & 0x3fff)];
    }
  }
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47)
    return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b.length > 28 && b.toString("latin1", 1, 7) === "KTX 20")
    return [b.readUInt32LE(20), b.readUInt32LE(24)];
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      const size = b.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
      i += 2 + size;
    }
  }
  return null;
}
const isKtx = (b) => b.length > 12 && b.toString("latin1", 1, 7) === "KTX 20";
/** Bytes a picture takes on the GPU with its mips. */
export const gpuBytes = (b) => {
  const size = pictureSize(b);
  if (!size) return 0;
  return Math.round((size[0] * size[1] * (isKtx(b) ? 1 : 4) * 4) / 3);
};

/** One model file's draw cost. */
export async function modelCost(file) {
  await MeshoptDecoder.ready;
  const b = fs.readFileSync(file);
  const jsonLength = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jsonLength).toString("utf8"));
  const bin = b.subarray(20 + jsonLength + 8);
  const view = (i) => {
    const v = json.bufferViews[i];
    const packed = v.extensions?.EXT_meshopt_compression;
    if (!packed) return bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    const out = new Uint8Array(packed.count * packed.byteStride);
    MeshoptDecoder.decodeGltfBuffer(
      out,
      packed.count,
      packed.byteStride,
      bin.subarray(packed.byteOffset ?? 0, (packed.byteOffset ?? 0) + packed.byteLength),
      packed.mode,
      packed.filter,
    );
    return Buffer.from(out.buffer);
  };
  let triangles = 0,
    vertices = 0,
    draws = 0,
    skinnedDraws = 0,
    influenceMost = 0,
    influenceSum = 0,
    influenceVertices = 0;
  const materials = new Set();
  for (const mesh of json.meshes ?? [])
    for (const p of mesh.primitives) {
      const count = json.accessors[p.attributes.POSITION].count;
      draws++;
      vertices += count;
      triangles += (p.indices !== undefined ? json.accessors[p.indices].count : count) / 3;
      if (p.material !== undefined) materials.add(p.material);
      if (p.attributes.WEIGHTS_0 === undefined) continue;
      skinnedDraws++;
      // The bones that really move each vertex (a weight over 1 %), over every weight set.
      const per = new Uint8Array(count);
      for (let set = 0; p.attributes[`WEIGHTS_${set}`] !== undefined; set++) {
        const a = json.accessors[p.attributes[`WEIGHTS_${set}`]];
        const data = view(a.bufferView);
        const bytes = { 5121: 1, 5123: 2, 5126: 4 }[a.componentType];
        const stride = json.bufferViews[a.bufferView].byteStride ?? bytes * 4;
        const full = { 5121: 255, 5123: 65535, 5126: 1 }[a.componentType];
        const dv = new DataView(data.buffer, data.byteOffset + (a.byteOffset ?? 0));
        for (let k = 0; k < count; k++)
          for (let c = 0; c < 4; c++) {
            const at = k * stride + c * bytes;
            const w =
              bytes === 1
                ? dv.getUint8(at)
                : bytes === 2
                  ? dv.getUint16(at, true)
                  : dv.getFloat32(at, true);
            if (w / full > 0.01) per[k]++;
          }
      }
      for (const n of per) {
        influenceMost = Math.max(influenceMost, n);
        influenceSum += n;
      }
      influenceVertices += count;
    }
  let textureBytes = 0,
    texturePixels = 0;
  const pictures = [];
  for (const image of json.images ?? []) {
    const data =
      image.bufferView !== undefined
        ? view(image.bufferView)
        : image.uri && !image.uri.startsWith("data:")
          ? fs.readFileSync(path.join(path.dirname(file), decodeURIComponent(image.uri)))
          : Buffer.alloc(0);
    const size = pictureSize(data);
    if (!size) continue;
    pictures.push(`${size[0]}×${size[1]}${isKtx(data) ? " ktx2" : ""}`);
    texturePixels += size[0] * size[1];
    textureBytes += gpuBytes(data);
  }
  const used = [...materials].map((i) => json.materials[i]);
  // Each drawn node by name (a skin's outfits: "<rig>-outfit", and its levels of detail,
  // "<rig>-lod<N>-outfit" with the distance each takes over at).
  const parts = (json.nodes ?? [])
    .filter((n) => n.mesh !== undefined)
    .map((n) => ({
      name: n.name ?? "",
      triangles: Math.round(
        json.meshes[n.mesh].primitives.reduce(
          (sum, q) =>
            sum +
            (q.indices !== undefined
              ? json.accessors[q.indices].count
              : json.accessors[q.attributes.POSITION].count) /
              3,
          0,
        ),
      ),
      ...(typeof n.extras?.lodDistance === "number" ? { lodDistance: n.extras.lodDistance } : {}),
    }));
  return {
    file: path.relative(path.join(ROOT, "public"), file),
    kB: Math.round(b.length / 1024),
    triangles: Math.round(triangles),
    vertices,
    draws,
    skinnedDraws,
    materials: materials.size,
    blended: used.filter((m) => m.alphaMode === "BLEND").length,
    cutout: used.filter((m) => m.alphaMode === "MASK").length,
    twoSided: used.filter((m) => m.doubleSided).length,
    bones: Math.max(0, ...(json.skins ?? []).map((s) => s.joints.length)),
    influenceMost,
    influenceMean: influenceVertices ? +(influenceSum / influenceVertices).toFixed(2) : 0,
    textures: pictures.length,
    pictures,
    textureMP: +(texturePixels / 1e6).toFixed(2),
    textureMB: +(textureBytes / 1048576).toFixed(1),
    animations: (json.animations ?? []).length,
    parts,
  };
}

/** A weapon skin's textures, by quality tier ("high", "medium", "low", "world", attachments). */
export function weaponSkinCost(dir = path.join(MODELS, "weapon-skins")) {
  const skins = new Map();
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.endsWith(".webp") && !name.endsWith(".ktx2")) continue;
    const m = /^(.*?)-(att-[a-z0-9-]+-)?(high|medium|low|world)-(color|mask|nrm)\./.exec(name);
    if (!m) continue;
    const data = fs.readFileSync(path.join(dir, name));
    const size = pictureSize(data);
    const skin =
      skins.get(m[1]) ?? skins.set(m[1], { skin: m[1], files: 0, kB: 0, tiers: {} }).get(m[1]);
    const tier = `${m[2] ? "att:" : ""}${m[3]}`;
    const t = (skin.tiers[tier] ??= { textures: 0, MB: 0, largest: 0 });
    skin.files++;
    skin.kB += Math.round(data.length / 1024);
    t.textures++;
    t.MB = +(t.MB + gpuBytes(data) / 1048576).toFixed(1);
    t.largest = Math.max(t.largest, size ? Math.max(size[0], size[1]) : 0);
  }
  return [...skins.values()];
}

/** Every cosmetic the game has, by kind. */
export async function cosmeticAudit() {
  const glbs = (dir, re) =>
    fs
      .readdirSync(dir)
      .filter((f) => re.test(f))
      .sort()
      .map((f) => path.join(dir, f));
  const each = async (files) => Promise.all(files.map(modelCost));
  return {
    characters: await each(glbs(MODELS, /^(police-swat|terrorist-fighter)\.glb$/)),
    characterSkins: await each(glbs(path.join(MODELS, "skins"), /\.glb$/)),
    firstPersonGuns: await each(
      glbs(MODELS, /^(.*-(authored|police|terrorist)|karambit|viewmodel-shared|grenades|c4)\.glb$/),
    ),
    worldGuns: await each(glbs(MODELS, /-world\.glb$/)),
    gear: await each(glbs(BR, /^(gear|hat)\.glb$/)),
    canopies: await each(glbs(BR, /^(canopy.*|parachute\.lod\d)\.glb$/)),
    weaponSkins: weaponSkinCost(),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const audit = await cosmeticAudit();
  const arg = (name) =>
    process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  if (arg("json")) fs.writeFileSync(arg("json"), JSON.stringify(audit, null, 1));
  const lines = [];
  const cols = [
    "triangles",
    "vertices",
    "draws",
    "materials",
    "bones",
    "influenceMost",
    "influenceMean",
    "textures",
    "textureMB",
    "blended",
    "cutout",
    "kB",
  ];
  for (const [kind, rows] of Object.entries(audit)) {
    if (kind === "weaponSkins") continue;
    lines.push(
      `\n## ${kind}\n`,
      `| file | ${cols.join(" | ")} |`,
      `|---|${cols.map(() => "---").join("|")}|`,
    );
    for (const r of [...rows].sort((a, b) => b.triangles - a.triangles))
      lines.push(`| ${path.basename(r.file)} | ${cols.map((c) => r[c]).join(" | ")} |`);
  }
  lines.push(
    "\n## weaponSkins (GPU MB of textures per tier)\n",
    "| skin | files | kB | tiers |",
    "|---|---|---|---|",
  );
  for (const s of audit.weaponSkins)
    lines.push(
      `| ${s.skin} | ${s.files} | ${s.kB} | ${Object.entries(s.tiers)
        .map(([t, v]) => `${t}: ${v.textures} × ≤${v.largest}px = ${v.MB} MB`)
        .join("; ")} |`,
    );
  if (arg("md")) fs.writeFileSync(arg("md"), lines.join("\n"));
  else console.log(lines.join("\n"));
}
