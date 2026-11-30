/**
 * Far LODs that are their middle LOD's own surfaces in its textures' colours (2026-11-30, owner
 * at Forgotten Ruins: "ligher green threes that flimmer/change form and buildings that paint
 * when player fly over the forest").
 *
 * A far LOD without a texture is drawn with every other one in a single call (props-batch.ts),
 * which is why the tall plants of the ruins and their paving have one. But theirs were made
 * without regard to what their textures leave out:
 *
 *  - a palm's fronds are strips whose texture cuts the leaflets out (alpha); flattened, each
 *    strip was a solid blade in the mean of its whole texture, cut-out parts and all: past
 *    250 m a palm had twice the leaf, lighter and yellower, and its solid blades flashed as
 *    they turned to the sun;
 *  - the ruins' paving is flagstones with gaps the grass grows through; its far LOD was one
 *    solid slab in one colour, so past 500 m the plaza was a tan rectangle with no grass in it.
 *
 * Here a far LOD is cut from the middle LOD's triangles, each in the mean colour of the texels
 * it shows; a triangle of a cut-out texture shrinks about what it shows to the share of it that
 * shows (a large one is first split, so that its pieces follow the cut), and what shows nothing
 * is left out. The surface a plant shows, and its colour, are then the middle LOD's.
 *
 * "What it shows" is what the game draws of the middle LOD at the distance the far LOD takes
 * over at (`--at`, the model's ring): there a texel is far smaller than a pixel and the GPU
 * reads the texture's small mips, in which a frond's leaflets and the gaps between them have
 * run together, in colour and in alpha. Read from the full-size texture a coconut palm's far
 * LOD came out thinner and darker than the middle LOD it replaces; read from the mip the game
 * reads there, it is what was on screen a metre before.
 *
 * It costs no triangles: a far LOD keeps at most what it had (and at most `--most`), the
 * middle LOD's solid parts simplified and its leaves thinned evenly to fit, each leaf that
 * stays grown by what the dropped ones showed. The material is the old far LOD's, and the
 * normals the middle LOD's (a plant's are drawn to light its crown evenly; lit by its bare
 * triangles instead, each frond took the sun its own way and the crown went dark from the
 * side): the plants made here are one batch of their own, one draw call more where they show.
 *
 *   node art/blender/br/flatten_far_lods.mjs <manifest-in> <revision> --models=a,b
 *                                            [--whole=c,d] [--most=2400] [--room=e:1800] [--at=250]
 *
 * `--whole`: models whose far LOD takes every triangle of the middle one (the paving: 100).
 * `--room`: a model's triangles, where what it had is too few to show its leaves with.
 * Reads public/fps/br/models/<manifest-in>, writes <id>.<revision>.lod2.glb for each model
 * named and models.<revision>.json. The world (placements, collision) is unchanged.
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { Document, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { meshopt, prune, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import { modelFile } from "./model-files.mjs";

const REPO = process.cwd();
const MODELS = path.join(REPO, "public/fps/br/models");
const [manifestIn, revision] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const flag = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const whole = flag("whole")?.split(",") ?? [];
const models = [...(flag("models")?.split(",") ?? []), ...whole];
if (!manifestIn || !revision || !models.length) {
  console.error(
    "usage: flatten_far_lods.mjs <manifest-in> <revision> --models=a,b [--whole=c] [--most=2400] [--room=e:1800]",
  );
  process.exit(1);
}
/** The most triangles a far LOD made here has (a tree 250 m off is under a hundred pixels). */
const MOST = Number(flag("most") ?? 2400);
const room = Object.fromEntries(
  (flag("room")?.split(",") ?? []).map((pair) => {
    const [id, n] = pair.split(":");
    return [id, Number(n)];
  }),
);
/**
 * Where the far LOD takes over (m), and what a pixel covers there (m): a 1080-line screen at
 * the game's 70° field of view.
 */
const AT = Number(flag("at") ?? 250);
const PIXEL = (AT * 2 * Math.tan((35 * Math.PI) / 180)) / 1080;
/** A cut-out triangle is split while a side is longer than this (m), this many times at most. */
const SPLIT_OVER = 0.35;
const SPLIT_MOST = 3;
/** A piece showing less than this share of itself is left out. */
const SHOWS = 0.2;
/**
 * The solid parts get the share of the triangles that they are of what the model shows (by
 * area: a tree is mostly crown), within these.
 */
const SOLID = [0.15, 0.7];
/** Leaves that stay grow by at most this (in length) for the ones dropped. */
const GROW = 1.6;

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

const toLinear = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const lerp = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);
const mid = (a, b) => lerp(a, b, 0.5);
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const areaOf = (p) => Math.hypot(...cross(sub(p[1], p[0]), sub(p[2], p[0]))) / 2;

/**
 * A texture as the GPU holds it, read once: its mips (each half the last, the mean of four
 * texels, colour in linear light and alpha as it is: what generateMipmap makes of an sRGB
 * texture), as floats (r, g, b, a).
 */
const pictures = new Map();
async function picture(texture) {
  if (!pictures.has(texture)) {
    const { data, info } = await sharp(Buffer.from(texture.getImage()))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    let level = {
      w: info.width,
      h: info.height,
      data: new Float32Array(info.width * info.height * 4),
    };
    for (let i = 0; i < data.length; i += 4) {
      level.data[i] = toLinear[data[i]];
      level.data[i + 1] = toLinear[data[i + 1]];
      level.data[i + 2] = toLinear[data[i + 2]];
      level.data[i + 3] = data[i + 3] / 255;
    }
    const mips = [level];
    while (level.w > 1 || level.h > 1) {
      const w = Math.max(1, level.w >> 1),
        h = Math.max(1, level.h >> 1);
      const next = { w, h, data: new Float32Array(w * h * 4) };
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          for (let c = 0; c < 4; c++) {
            const x1 = Math.min(level.w - 1, x * 2 + 1),
              y1 = Math.min(level.h - 1, y * 2 + 1);
            next.data[(y * w + x) * 4 + c] =
              (level.data[(y * 2 * level.w + x * 2) * 4 + c] +
                level.data[(y * 2 * level.w + x1) * 4 + c] +
                level.data[(y1 * level.w + x * 2) * 4 + c] +
                level.data[(y1 * level.w + x1) * 4 + c]) /
              4;
          }
      mips.push((level = next));
    }
    pictures.set(texture, mips);
  }
  return pictures.get(texture);
}

/** A mip read between its texels (repeating, as the game's sampler does). */
function texel(mip, u, v, out) {
  const x = (u - Math.floor(u)) * mip.w - 0.5,
    y = (v - Math.floor(v)) * mip.h - 0.5;
  const x0 = Math.floor(x),
    y0 = Math.floor(y);
  const fx = x - x0,
    fy = y - y0;
  const wrap = (i, n) => ((i % n) + n) % n;
  const a = (wrap(y0, mip.h) * mip.w + wrap(x0, mip.w)) * 4,
    b = (wrap(y0, mip.h) * mip.w + wrap(x0 + 1, mip.w)) * 4,
    c = (wrap(y0 + 1, mip.h) * mip.w + wrap(x0, mip.w)) * 4,
    d = (wrap(y0 + 1, mip.h) * mip.w + wrap(x0 + 1, mip.w)) * 4;
  for (let k = 0; k < 4; k++)
    out[k] =
      (mip.data[a + k] * (1 - fx) + mip.data[b + k] * fx) * (1 - fy) +
      (mip.data[c + k] * (1 - fx) + mip.data[d + k] * fx) * fy;
  return out;
}

/**
 * What a triangle shows of its texture where the far LOD takes over: over points spread evenly
 * across it, read from the mip a pixel reads there (`span`: the triangle's longest side, m),
 * the mean colour (linear) of those that show, the share that show, and where their middle is
 * (barycentric).
 */
function shows(mips, uv, mode, cutoff, span) {
  const texels = (mip) =>
    Math.max(
      ...[0, 1, 2].map((k) =>
        Math.hypot(
          (uv[(k + 1) % 3][0] - uv[k][0]) * mip.w,
          (uv[(k + 1) % 3][1] - uv[k][1]) * mip.h,
        ),
      ),
    );
  // The mip whose texels are a pixel wide on this triangle, AT metres off.
  const level =
    mode === "OPAQUE" || !(span > 0)
      ? 0
      : Math.max(
          0,
          Math.min(mips.length - 1, Math.round(Math.log2((texels(mips[0]) / span) * PIXEL))),
        );
  const pic = mips[level];
  const rows = Math.max(3, Math.min(24, Math.ceil(texels(pic) * 2)));
  const sum = [0, 0, 0],
    at = [0, 0, 0],
    read = [0, 0, 0, 0];
  let weight = 0,
    count = 0;
  const sample = (a, b) => {
    const c = 1 - a - b;
    texel(
      pic,
      a * uv[0][0] + b * uv[1][0] + c * uv[2][0],
      a * uv[0][1] + b * uv[1][1] + c * uv[2][1],
      read,
    );
    const w = mode === "MASK" ? (read[3] >= cutoff ? 1 : 0) : mode === "BLEND" ? read[3] : 1;
    count++;
    if (w <= 0) return;
    weight += w;
    for (let j = 0; j < 3; j++) sum[j] += read[j] * w;
    at[0] += a * w;
    at[1] += b * w;
    at[2] += c * w;
  };
  // The middles of the rows² small triangles the triangle divides into.
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < rows - i; j++) {
      sample((i + 1 / 3) / rows, (j + 1 / 3) / rows);
      if (j < rows - i - 1) sample((i + 2 / 3) / rows, (j + 2 / 3) / rows);
    }
  return weight > 0
    ? { colour: sum.map((v) => v / weight), share: weight / count, at: at.map((v) => v / weight) }
    : { colour: [0, 0, 0], share: 0, at: [1 / 3, 1 / 3, 1 / 3] };
}

/**
 * A middle LOD's parts, in model space: `solid` (triangles that show all of themselves, indexed,
 * to be simplified) and `leaves` (triangles of a cut-out texture).
 */
async function read(doc) {
  const parts = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const M = node.getWorldMatrix();
    const point = (e) => [
      M[0] * e[0] + M[4] * e[1] + M[8] * e[2] + M[12],
      M[1] * e[0] + M[5] * e[1] + M[9] * e[2] + M[13],
      M[2] * e[0] + M[6] * e[1] + M[10] * e[2] + M[14],
    ];
    const turned = (e) => {
      const n = [
        M[0] * e[0] + M[4] * e[1] + M[8] * e[2],
        M[1] * e[0] + M[5] * e[1] + M[9] * e[2],
        M[2] * e[0] + M[6] * e[1] + M[10] * e[2],
      ];
      const l = Math.hypot(...n) || 1;
      return n.map((v) => v / l);
    };
    for (const prim of mesh.listPrimitives()) {
      const material = prim.getMaterial();
      const pos = prim.getAttribute("POSITION"),
        tex = prim.getAttribute("TEXCOORD_0"),
        col = prim.getAttribute("COLOR_0"),
        nrm = prim.getAttribute("NORMAL"),
        idx = prim.getIndices();
      const texture = tex ? material.getBaseColorTexture() : null;
      const pic = texture ? await picture(texture) : null;
      // (Quantised texture coordinates come with the transform that undoes it.)
      const transform = material.getBaseColorTextureInfo()?.getExtension("KHR_texture_transform");
      const offset = transform?.getOffset() ?? [0, 0],
        scale = transform?.getScale() ?? [1, 1];
      if (transform?.getRotation()) throw new Error("a rotated texture transform");
      const factor = material.getBaseColorFactor();
      const count = pos.getCount();
      const points = [],
        uvs = [],
        colours = [],
        normals = [];
      for (let i = 0; i < count; i++) {
        points.push(point(pos.getElement(i, [])));
        if (pic) {
          const e = tex.getElement(i, []);
          uvs.push([e[0] * scale[0] + offset[0], e[1] * scale[1] + offset[1]]);
        }
        const c = col ? col.getElement(i, []) : [1, 1, 1];
        colours.push([c[0] * factor[0], c[1] * factor[1], c[2] * factor[2]]);
        if (nrm) normals.push(turned(nrm.getElement(i, [])));
      }
      const indices = idx
        ? Array.from({ length: idx.getCount() }, (_, i) => idx.getScalar(i))
        : Array.from({ length: count }, (_, i) => i);
      const mode = pic ? material.getAlphaMode() : "OPAQUE";
      parts.push({
        cut: mode !== "OPAQUE",
        doubleSided: material.getDoubleSided(),
        mode,
        cutoff: material.getAlphaCutoff(),
        pic,
        points,
        uvs,
        colours,
        normals: nrm ? normals : null,
        indices,
      });
    }
  }
  return parts;
}

/**
 * A solid part's triangles, each corner with its colour. A textured part's corners take the
 * mean of the texels of the triangles that meet there (so that a triangle made of any three of
 * its corners, as the simplifier makes them, is in the surface's colour whatever seam of the
 * texture it crosses).
 */
function solidPieces(part, indices) {
  let colours = part.colours;
  if (part.pic) {
    const where = new Map(),
      sums = [];
    const at = part.points.map((q) => {
      const key = q.map((v) => v.toFixed(4)).join(",");
      if (!where.has(key)) {
        where.set(key, sums.length);
        sums.push([0, 0, 0, 0]);
      }
      return where.get(key);
    });
    for (let t = 0; t < part.indices.length; t += 3) {
      const v = [part.indices[t], part.indices[t + 1], part.indices[t + 2]];
      const area = areaOf(v.map((i) => part.points[i]));
      if (area < 1e-10) continue;
      const s = shows(
        part.pic,
        v.map((i) => part.uvs[i]),
        "OPAQUE",
        0,
        0,
      );
      for (const i of v) {
        const sum = sums[at[i]];
        for (let k = 0; k < 3; k++) sum[k] += s.colour[k] * area;
        sum[3] += area;
      }
    }
    colours = part.colours.map((own, i) => {
      const sum = sums[at[i]];
      return sum[3] > 0 ? own.map((x, k) => (x * sum[k]) / sum[3]) : own;
    });
  }
  const out = [];
  for (let t = 0; t < indices.length; t += 3) {
    const v = [indices[t], indices[t + 1], indices[t + 2]];
    const p = v.map((i) => part.points[i]);
    if (areaOf(p) < 1e-10) continue;
    out.push({
      p,
      c: v.map((i) => colours[i]),
      n: part.normals ? v.map((i) => part.normals[i]) : null,
      area: areaOf(p),
    });
  }
  return out;
}

/** A cut-out part's pieces: each triangle split `depth` times at most, shrunk to what it shows. */
function leafPieces(part, depth) {
  const out = [];
  const piece = (p, uv, c, n, level) => {
    const area = areaOf(p);
    if (area < 1e-10) return;
    const long = Math.max(...[0, 1, 2].map((k) => Math.hypot(...sub(p[(k + 1) % 3], p[k]))));
    const s = shows(part.pic, uv, part.mode, part.cutoff, long);
    if (level < depth && long > SPLIT_OVER && s.share > 0.12 && s.share < 0.88) {
      const pm = [mid(p[0], p[1]), mid(p[1], p[2]), mid(p[2], p[0])],
        um = [mid(uv[0], uv[1]), mid(uv[1], uv[2]), mid(uv[2], uv[0])],
        cm = [mid(c[0], c[1]), mid(c[1], c[2]), mid(c[2], c[0])],
        nm = n ? [mid(n[0], n[1]), mid(n[1], n[2]), mid(n[2], n[0])] : null;
      const quarter = (a, b, d, own) =>
        piece(
          [own(p, pm, a), own(p, pm, b), own(p, pm, d)],
          [own(uv, um, a), own(uv, um, b), own(uv, um, d)],
          [own(c, cm, a), own(c, cm, b), own(c, cm, d)],
          n ? [own(n, nm, a), own(n, nm, b), own(n, nm, d)] : null,
          level + 1,
        );
      // (Corners 0–2, the sides' middles 3–5: 01, 12, 20.)
      const own = (corners, middles, k) => (k < 3 ? corners[k] : middles[k - 3]);
      quarter(0, 3, 5, own);
      quarter(3, 1, 4, own);
      quarter(5, 4, 2, own);
      quarter(3, 4, 5, own);
      return;
    }
    if (s.share < SHOWS) return;
    // About the middle of what shows, to the share that shows (its area: the square root).
    const centre = [0, 1, 2].map((k) => s.at[0] * p[0][k] + s.at[1] * p[1][k] + s.at[2] * p[2][k]);
    out.push({
      p,
      centre,
      c: c.map((own) => own.map((x, k) => x * s.colour[k])),
      n,
      shown: area * s.share,
      scale: Math.sqrt(s.share),
    });
  };
  const { indices } = part;
  for (let t = 0; t < indices.length; t += 3) {
    const v = [indices[t], indices[t + 1], indices[t + 2]];
    piece(
      v.map((i) => part.points[i]),
      v.map((i) => part.uvs[i]),
      v.map((i) => part.colours[i]),
      part.normals ? v.map((i) => part.normals[i]) : null,
      0,
    );
  }
  return out;
}

/**
 * A solid part's triangles without those drawn twice: a part seen from both sides needs one
 * triangle where the model has one for each side (a plant's leaves and twigs often do).
 */
function once(part) {
  if (!part.doubleSided) return part.indices;
  const seen = new Set(),
    out = [];
  for (let t = 0; t < part.indices.length; t += 3) {
    const v = [part.indices[t], part.indices[t + 1], part.indices[t + 2]];
    const key = v
      .map((i) => part.points[i].map((x) => x.toFixed(4)).join(","))
      .sort()
      .join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(...v);
  }
  return out;
}

/**
 * A solid part's triangles brought down to about `target` of them (its vertices kept). A
 * plant's trunk and twigs are no closed surface, and collapsing edges leaves most of one as it
 * is (or, of a bare tube, next to nothing): where that misses the target by far, vertices are
 * merged by where they are instead, which always gets there, to within a few centimetres.
 */
function simplified(part, indices, target) {
  const count = indices.length / 3;
  if (target >= count) return indices;
  const positions = new Float32Array(part.points.flat());
  const want = Math.max(3, Math.floor(target) * 3);
  const [edges] = MeshoptSimplifier.simplify(
    Uint32Array.from(indices),
    positions,
    3,
    want,
    0.02,
    [],
  );
  if (edges.length <= want * 1.1 && edges.length >= want * 0.7) return Array.from(edges);
  const [merged] = MeshoptSimplifier.simplifySloppy(
    Uint32Array.from(indices),
    positions,
    3,
    null,
    want,
    0.03,
  );
  return Array.from(merged);
}

const manifest = JSON.parse(fs.readFileSync(path.join(MODELS, manifestIn), "utf8"));
const out = structuredClone(manifest);
const report = [];
for (const id of models) {
  const m = manifest.models[id];
  if (!m || m.lods.length < 3) throw new Error(`${id}: no far LOD to replace`);
  const far = m.lods.length - 1;
  const parts = await read(await io.read(modelFile(m.lods[far - 1].file)));
  const before = await io.read(modelFile(m.lods[far].file));
  const beforePrims = before
    .getRoot()
    .listMeshes()
    .flatMap((mesh) => mesh.listPrimitives());
  if (beforePrims.length !== 1)
    throw new Error(`${id}: its far LOD is ${beforePrims.length} parts`);
  const was = beforePrims[0],
    wasMaterial = was.getMaterial();
  if (was.getAttribute("TEXCOORD_0") && wasMaterial.getBaseColorTexture())
    throw new Error(`${id}: its far LOD is textured already`);
  const budget = whole.includes(id) ? Infinity : (room[id] ?? Math.min(m.lods[far].tris, MOST));
  const solids = parts.filter((p) => !p.cut).map((p) => ({ part: p, indices: once(p) })),
    cuts = parts.filter((p) => p.cut);
  const solidCount = solids.reduce((n, p) => n + p.indices.length / 3, 0);
  const solidArea = solids.reduce((a, { part, indices }) => {
    for (let t = 0; t < indices.length; t += 3)
      a += areaOf([
        part.points[indices[t]],
        part.points[indices[t + 1]],
        part.points[indices[t + 2]],
      ]);
    return a;
  }, 0);
  // The leaves as fine as the triangles left for them allow (half as many again are thinned).
  let depth = SPLIT_MOST,
    leaves = [],
    leafRoom = 0;
  for (; depth >= 0 && cuts.length; depth--) {
    leaves = cuts.flatMap((p) => leafPieces(p, depth));
    const shown = leaves.reduce((a, l) => a + l.shown, 0);
    const solid = Math.max(
      SOLID[0],
      Math.min(SOLID[1], solidArea / Math.max(1e-9, solidArea + shown)),
    );
    leafRoom = solidCount ? Math.floor((1 - solid) * budget) : budget;
    if (leaves.length <= leafRoom * 1.5) break;
  }
  depth = Math.max(0, depth);
  const solidRoom = budget - Math.min(leafRoom, leaves.length);
  const pieces = [];
  for (const { part, indices } of solids) {
    const share = indices.length / 3 / solidCount;
    pieces.push(...solidPieces(part, simplified(part, indices, solidRoom * share)));
  }
  if (pieces.length > solidRoom * 1.15)
    throw new Error(
      `${id}: its solid parts are ${pieces.length} triangles and will not come down to ${Math.floor(solidRoom)}: give it room (--room=${id}:n)`,
    );
  const solidKept = pieces.length;
  // The leaves thinned evenly (every so-many-th, in the order the model has them: along each
  // frond), and those that stay grown by what the dropped ones showed.
  const shownAll = leaves.reduce((a, l) => a + l.shown, 0);
  const keep = Math.min(1, (budget - solidKept) / Math.max(1, leaves.length));
  let turn = 0.5,
    shownKept = 0;
  const stay = leaves.filter((l) => {
    turn += keep;
    if (turn < 1) return false;
    turn -= 1;
    shownKept += l.shown;
    return true;
  });
  const grow = Math.min(GROW, Math.sqrt(shownAll / Math.max(1e-9, shownKept)));
  for (const l of stay) {
    const k = Math.min(1.15, l.scale * grow);
    pieces.push({ p: l.p.map((v) => lerp(l.centre, v, k)), c: l.c, n: l.n, area: 0, leaf: true });
  }
  if (!pieces.length) throw new Error(`${id}: nothing left of it`);

  // One part, in the old far LOD's material, lit as the middle LOD is.
  const doc = new Document();
  const buffer = doc.createBuffer();
  const smooth = !!was.getAttribute("NORMAL") || parts.every((part) => part.normals);
  const colourSize = was.getAttribute("COLOR_0")?.getElementSize() ?? 3;
  const position = new Float32Array(pieces.length * 9),
    normal = new Float32Array(pieces.length * 9),
    colour = new Uint8Array(pieces.length * 3 * colourSize).fill(255);
  const byte = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  const base = wasMaterial.getBaseColorFactor();
  pieces.forEach((piece, t) => {
    // A leaf: one normal, the mean of its corners' (it is lit as a whole, and loose triangles
    // pack smaller with it), in steps of 1/16. A solid part's corners keep their own, and the
    // triangles that meet there share them.
    const flat = cross(sub(piece.p[1], piece.p[0]), sub(piece.p[2], piece.p[0]));
    const lit = (
      piece.n ? [0, 1, 2].map((j) => piece.n[0][j] + piece.n[1][j] + piece.n[2][j]) : flat
    ).map((v, _, all) => Math.round((v / (Math.hypot(...all) || 1)) * 16) / 16);
    const l = Math.hypot(...lit) || 1;
    for (let k = 0; k < 3; k++) {
      position.set(piece.p[k], t * 9 + k * 3);
      normal.set(piece.n && !piece.leaf ? piece.n[k] : lit.map((v) => v / l), t * 9 + k * 3);
      for (let j = 0; j < 3; j++)
        colour[(t * 3 + k) * colourSize + j] = byte(piece.c[k][j] / (base[j] || 1));
    }
  });
  const material = doc
    .createMaterial(wasMaterial.getName())
    .setBaseColorFactor(base)
    .setRoughnessFactor(wasMaterial.getRoughnessFactor())
    .setMetallicFactor(wasMaterial.getMetallicFactor())
    .setDoubleSided(wasMaterial.getDoubleSided());
  const prim = doc
    .createPrimitive()
    .setAttribute(
      "POSITION",
      doc.createAccessor().setType("VEC3").setArray(position).setBuffer(buffer),
    )
    .setAttribute(
      "COLOR_0",
      doc
        .createAccessor()
        .setType(colourSize === 4 ? "VEC4" : "VEC3")
        .setNormalized(true)
        .setArray(colour)
        .setBuffer(buffer),
    )
    .setMaterial(material);
  if (smooth)
    prim.setAttribute(
      "NORMAL",
      doc.createAccessor().setType("VEC3").setArray(normal).setBuffer(buffer),
    );
  doc.createScene().addChild(doc.createNode(id).setMesh(doc.createMesh(id).addPrimitive(prim)));
  await doc.transform(
    weld(),
    prune({ keepAttributes: true }),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  );
  const file = `/fps/br/models/${id}.${revision}.lod${far}.glb`;
  await io.write(path.join(REPO, "public", file), doc);
  const kB = Math.round(fs.statSync(path.join(REPO, "public", file)).size / 1024);
  out.models[id].lods[far] = { ...m.lods[far], file, tris: pieces.length, kB };
  const mean = (list) => {
    const s = [0, 0, 0];
    let w = 0;
    for (const x of list) {
      const a = x.shown ?? x.area;
      for (let j = 0; j < 3; j++) s[j] += ((x.c[0][j] + x.c[1][j] + x.c[2][j]) / 3) * a;
      w += a;
    }
    return s.map((v) => (v / Math.max(1e-9, w)).toFixed(3)).join(" ");
  };
  report.push(
    `${id}: ${m.lods[far].tris} → ${pieces.length} triangles (${parts.filter((p) => !p.cut).reduce((n, p) => n + p.indices.length / 3, 0)} solid, ${solidCount} once → ${solidKept}; ` +
      `${cuts.reduce((n, p) => n + p.indices.length / 3, 0)} cut-out → ${leaves.length} pieces at depth ${depth} → ${stay.length}, grown ×${grow.toFixed(2)}), ` +
      `${m.lods[far].kB} → ${kB} kB` +
      (leaves.length ? `, leaves' colour ${mean(leaves)}` : `, colour ${mean(pieces)}`),
  );
}
fs.writeFileSync(path.join(MODELS, `models.${revision}.json`), JSON.stringify(out));
console.log(report.join("\n"));
console.log(`models.${revision}.json: ${models.length} far LODs`);
