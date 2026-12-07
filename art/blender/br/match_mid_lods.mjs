/**
 * The buildings' middle LODs in the near LOD's colours (2026-11-30, owner: buildings "become
 * painted … as the player approaches", "remember buildings have diffrent colors inside/outside").
 *
 * A building's middle LOD is the near one with fewer triangles, and where it has no texture of
 * its own its faces carry colours someone chose for it once: a window is a flat dark slate
 * rectangle on every house of the town kit, whatever stands behind the glass; a tower's floor is
 * its bare slab where the near LOD has planks and carpet; walls the near LOD shows through the
 * glass are not there at all. So a town's windows went from light (far off: a picture of the
 * near LOD) to dark (the middle LOD) to light again with their frames (near), and a tower from
 * the air went from grey to white to tan.
 *
 * Here every untextured face of a middle LOD takes its colour from the near LOD as the game
 * draws it: scripts/br/facades photographs the near LOD from five sides (the same photographs
 * the far atlas is made of), and each flat patch of the middle LOD (faces in one plane, joined,
 * of one colour) takes the mean of what the photograph shows where it lies, as far as the
 * photograph shows that surface and not something in front of it (its depth says). With the
 * colour goes the patch's share of glass, in the vertex colour's alpha (1: none): the game
 * draws that share as glass and the rest as wall (src/lib/fps/br/facade-glass.ts), so a window
 * reads as the near LOD's pane does, in sun and in shade.
 *
 * Textured faces are left alone: they are the near LOD's own surfaces already.
 *
 * The towers' storeys (their glass stays see-through at this distance: a player behind it is
 * seen) get, besides, the rooms' walls the near LOD has and the middle LOD left out, each as
 * one flat sheet in the near wall's colour: what shows through the glass is then the same.
 *
 *   node art/blender/br/match_mid_lods.mjs <manifest-in> <revision> [--only=a,b] [--chromium=…]
 *
 * Reads public/fps/br/models/<manifest-in>, writes <id>.<revision>.lod1.glb for every building
 * whose middle LOD changed, and models.<revision>.json. The world (placements, collision) is
 * unchanged: the manifest keeps its worldRevision.
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { prune } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { modelFile } from "./model-files.mjs";
import { openStudio, VIEWS } from "../../../scripts/br/facades/studio.mjs";

const REPO = process.cwd();
const MODELS = path.join(REPO, "public/fps/br/models");
const [manifestIn, revision] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!manifestIn || !revision) {
  console.error("usage: match_mid_lods.mjs <manifest-in> <revision> [--only=a,b] [--chromium=…]");
  process.exit(1);
}
const flag = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const only = flag("only")?.split(",");

/** The ring classes whose middle LODs are matched: the buildings. */
const RINGS = ["building", "dwelling", "shop", "outbuilding", "hero"];
/** Texels a metre of the photographs, and their longest side (px). */
const DENSITY = 10;
const MAX_SIDE = 512;
/** A photograph shows a face where its surface is within this of the face (m). */
const NEAR = 0.6;
/** A patch is recoloured if the photograph shows at least this share of it. */
const SEEN = 0.3;
/** The towers' storeys: their rooms' walls as well (see above). */
// (And Skyline's three new towers' storeys, 2026-12-06: the owner, "the dark/black sky residence
// apartments still change color when driving a airplane".)
const STOREY =
  /^(condo|office|brick)-(floor|lobby|club)$|^sky-(spire|terrace|basalt)-(floor|lobby)$/;
/** A room wall the middle LOD lacks: this far from any wall it has (m), at least this large (m²). */
const ROOM_WALL = { apart: 0.3, area: 5, fill: 0.5 };

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

const linear = (b) => (b <= 0.04045 * 255 ? b / 255 / 12.92 : ((b / 255 + 0.055) / 1.055) ** 2.4);
const apply = (m, p) => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Whether a primitive's faces are coloured by its vertices alone: opaque, no texture, no glow. */
const plainPrim = (prim) => {
  const m = prim.getMaterial();
  return (
    !!m &&
    !m.getBaseColorTexture() &&
    m.getAlphaMode() === "OPAQUE" &&
    !m.getEmissiveFactor().some((v) => v > 0) &&
    !m.getEmissiveTexture() &&
    !/^facade/.test(m.getName())
  );
};

/** A document's primitives with their triangles in model space. */
function read(doc) {
  const out = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const world = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute("POSITION");
      const col = prim.getAttribute("COLOR_0");
      const idx = prim.getIndices();
      const base = prim.getMaterial()?.getBaseColorFactor() ?? [1, 1, 1, 1];
      const n = pos.getCount();
      const points = Array.from({ length: n }, (_, i) =>
        apply(world, pos.getElement(i, [0, 0, 0])),
      );
      const colours = Array.from({ length: n }, (_, i) => {
        const e = col ? col.getElement(i, [0, 0, 0, 0]) : [1, 1, 1, 1];
        return [e[0] * base[0], e[1] * base[1], e[2] * base[2]];
      });
      const indices = idx
        ? Array.from({ length: idx.getCount() }, (_, i) => idx.getScalar(i))
        : Array.from({ length: n }, (_, i) => i);
      const tris = [];
      for (let t = 0; t < indices.length; t += 3) {
        const v = [indices[t], indices[t + 1], indices[t + 2]];
        const [a, b, c] = v.map((i) => points[i]);
        const nrm = cross(sub(b, a), sub(c, a));
        const len = Math.hypot(...nrm);
        if (len < 1e-10) {
          tris.push({ v, area: 0, n: [0, 0, 0], skip: true });
          continue;
        }
        const unit = nrm.map((x) => x / len);
        tris.push({
          v,
          area: len / 2,
          n: unit,
          offset: unit[0] * a[0] + unit[1] * a[1] + unit[2] * a[2],
          colour: [0, 1, 2].map(
            (k) => (colours[v[0]][k] + colours[v[1]][k] + colours[v[2]][k]) / 3,
          ),
        });
      }
      out.push({ node, mesh, prim, world, points, colours, tris, base, plain: plainPrim(prim) });
    }
  }
  return out;
}

/** The view a face is photographed in (studio.mjs VIEWS), or -1: none (it faces down). */
const viewOf = (n) =>
  n[1] > 0.5
    ? 4
    : n[1] < -0.5
      ? -1
      : Math.abs(n[0]) >= Math.abs(n[2])
        ? n[0] > 0
          ? 0
          : 1
        : n[2] > 0
          ? 2
          : 3;

/** A triangle's texels in a view's picture (`w` × `h`): `take(i, j, depth along the view's axis)`. */
function texels(w, h, view, min, size, [a, b, c], take) {
  const along = (q, [axis, sign]) => {
    const f = (q[axis] - min[axis]) / size[axis];
    return sign > 0 ? f : 1 - f;
  };
  const P = [a, b, c].map((q) => [
    along(q, view.u) * w,
    (1 - along(q, view.v)) * h,
    q[view.toward[0]],
  ]);
  const x0 = Math.max(0, Math.floor(Math.min(P[0][0], P[1][0], P[2][0]))),
    x1 = Math.min(w, Math.ceil(Math.max(P[0][0], P[1][0], P[2][0]))),
    y0 = Math.max(0, Math.floor(Math.min(P[0][1], P[1][1], P[2][1]))),
    y1 = Math.min(h, Math.ceil(Math.max(P[0][1], P[1][1], P[2][1])));
  const det = (P[1][1] - P[2][1]) * (P[0][0] - P[2][0]) + (P[2][0] - P[1][0]) * (P[0][1] - P[2][1]);
  let hit = 0;
  if (Math.abs(det) > 1e-9)
    for (let j = y0; j < y1; j++)
      for (let i = x0; i < x1; i++) {
        const px = i + 0.5,
          py = j + 0.5;
        const w0 =
          ((P[1][1] - P[2][1]) * (px - P[2][0]) + (P[2][0] - P[1][0]) * (py - P[2][1])) / det;
        const w1 =
          ((P[2][1] - P[0][1]) * (px - P[2][0]) + (P[0][0] - P[2][0]) * (py - P[2][1])) / det;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
        hit++;
        take(i, j, w0 * P[0][2] + w1 * P[1][2] + w2 * P[2][2]);
      }
  // A face under a texel across: the texel its middle is in.
  if (!hit) {
    const i = Math.floor((P[0][0] + P[1][0] + P[2][0]) / 3),
      j = Math.floor((P[0][1] + P[1][1] + P[2][1]) / 3);
    if (i >= 0 && j >= 0 && i < w && j < h) take(i, j, (P[0][2] + P[1][2] + P[2][2]) / 3);
  }
}

/**
 * Which of the middle LOD's own faces shows at each texel of a view (as the picture is taken:
 * from outside, nearest first): the index into `faces` ([part, triangle] pairs), or -1. A deck
 * laid on a roof slab hides the slab, and a pool laid on the deck hides that part of the deck:
 * each takes its colour only from where it is the one seen.
 */
function shown(parts, view, min, size, w, h) {
  const depth = new Float32Array(w * h).fill(-Infinity);
  const face = new Int32Array(w * h).fill(-1);
  const faces = [];
  const [axis, sign] = view.toward;
  parts.forEach((part, pi) => {
    const both = part.prim.getMaterial()?.getDoubleSided();
    part.tris.forEach((t, ti) => {
      if (t.skip || (!both && t.n[axis] * sign <= 1e-3)) return;
      const id = faces.length;
      faces.push([pi, ti]);
      texels(
        w,
        h,
        view,
        min,
        size,
        t.v.map((v) => part.points[v]),
        (i, j, d) => {
          const k = j * w + i;
          if (d * sign > depth[k]) {
            depth[k] = d * sign;
            face[k] = id;
          }
        },
      );
    });
  });
  return { face, faces };
}

/**
 * What a photograph shows over a triangle: sums of colour (linear) and glass, texels seen and
 * in all. `mine(texel)`: whether the triangle's patch is what the middle LOD shows there.
 */
function seen(shot, view, min, size, corners, into, mine) {
  texels(shot.w, shot.h, view, min, size, corners, (i, j, depth) => {
    const k = j * shot.w + i;
    if (!mine(k)) return;
    into.all++;
    if (shot.cover[k] < 128 || !(Math.abs(shot.depth[k] - depth) <= NEAR)) return;
    into.seen++;
    for (let ch = 0; ch < 3; ch++) into.sum[ch] += linear(shot.rgba[k * 4 + ch]);
    into.glass += shot.rgba[k * 4 + 3] / 255;
  });
}

/** The triangles of `tris` (indices into it) in patches: one plane, joined, one colour. */
function patches(part) {
  const key = (t) =>
    `${t.n.map((x) => Math.round(x * 20)).join(",")}|${Math.round(t.offset / 0.03)}|${t.colour.map((x) => Math.round(x * 64)).join(",")}`;
  const at = (p) => p.map((x) => Math.round(x * 500)).join(",");
  const byCorner = new Map();
  part.tris.forEach((t, i) => {
    if (t.skip) return;
    const k = key(t);
    for (const v of t.v) {
      const c = `${k}|${at(part.points[v])}`;
      const list = byCorner.get(c);
      if (list) list.push(i);
      else byCorner.set(c, [i]);
    }
  });
  const patch = new Int32Array(part.tris.length).fill(-1);
  const out = [];
  part.tris.forEach((t, i) => {
    if (t.skip || patch[i] >= 0) return;
    const k = key(t);
    const id = out.length;
    const members = [];
    const queue = [i];
    patch[i] = id;
    while (queue.length) {
      const j = queue.pop();
      members.push(j);
      for (const v of part.tris[j].v)
        for (const o of byCorner.get(`${k}|${at(part.points[v])}`))
          if (patch[o] < 0) {
            patch[o] = id;
            queue.push(o);
          }
    }
    out.push(members);
  });
  return { patch, list: out };
}

/**
 * The room walls of `near` (a storey's near LOD) that `mid` lacks, as flat sheets:
 * [{ corners: four points (model space, wound to face `n`), n, colour }].
 */
function roomWalls(near, mid) {
  const upright = (t) => !t.skip && Math.abs(t.n[1]) < 0.2;
  // The middle LOD's upright faces by direction (its x or z axis, and which way).
  const has = [];
  for (const part of mid)
    for (const t of part.tris)
      if (upright(t)) {
        const p = t.v.map((i) => part.points[i]);
        has.push({
          n: t.n,
          offset: t.offset,
          min: [0, 1, 2].map((k) => Math.min(p[0][k], p[1][k], p[2][k])),
          max: [0, 1, 2].map((k) => Math.max(p[0][k], p[1][k], p[2][k])),
        });
      }
  const sheets = [];
  for (const part of near) {
    if (!part.plain) continue;
    // Joined faces in one plane, whatever their colour.
    const flat = {
      ...part,
      tris: part.tris.map((t) => (upright(t) ? { ...t, colour: [0, 0, 0] } : { ...t, skip: true })),
    };
    for (const members of patches(flat).list) {
      const first = part.tris[members[0]];
      const axis = Math.abs(first.n[0]) > 0.9 ? 0 : Math.abs(first.n[2]) > 0.9 ? 2 : -1;
      if (axis < 0) continue;
      const across = axis === 0 ? 2 : 0;
      let area = 0;
      const colour = [0, 0, 0];
      const lo = [Infinity, Infinity, Infinity],
        hi = [-Infinity, -Infinity, -Infinity];
      for (const i of members) {
        const t = part.tris[i];
        area += t.area;
        for (let k = 0; k < 3; k++) colour[k] += t.colour[k] * t.area;
        for (const v of t.v)
          for (let k = 0; k < 3; k++) {
            lo[k] = Math.min(lo[k], part.points[v][k]);
            hi[k] = Math.max(hi[k], part.points[v][k]);
          }
      }
      const box = (hi[across] - lo[across]) * (hi[1] - lo[1]);
      if (area < ROOM_WALL.area || area / box < ROOM_WALL.fill) continue;
      // Not where the middle LOD has a wall facing the same way already.
      const covered = has.some(
        (h) =>
          h.n[axis] * first.n[axis] > 0.9 &&
          Math.abs(h.offset - first.offset) < ROOM_WALL.apart &&
          h.max[across] > lo[across] + 0.05 &&
          h.min[across] < hi[across] - 0.05 &&
          h.max[1] > lo[1] + 0.05 &&
          h.min[1] < hi[1] - 0.05,
      );
      if (covered) continue;
      const at = first.offset * Math.sign(first.n[axis]);
      const corner = (a, y) => {
        const p = [0, y, 0];
        p[axis] = at;
        p[across] = a;
        return p;
      };
      // Wound so that (b − a) × (c − a) points along the wall's normal.
      const quad = [
        corner(lo[across], lo[1]),
        corner(hi[across], lo[1]),
        corner(hi[across], hi[1]),
        corner(lo[across], hi[1]),
      ];
      const facing = cross(sub(quad[1], quad[0]), sub(quad[2], quad[0]))[axis] * first.n[axis] > 0;
      sheets.push({
        corners: facing ? quad : [quad[1], quad[0], quad[3], quad[2]],
        n: [0, 1, 2].map((k) => (k === axis ? Math.sign(first.n[axis]) : 0)),
        colour: colour.map((v) => v / area),
        area,
      });
    }
  }
  return sheets;
}

const manifest = JSON.parse(fs.readFileSync(path.join(MODELS, manifestIn), "utf8"));
const chosen = Object.entries(manifest.models).filter(([id, m]) => {
  const l0 = m.lods[0],
    l1 = m.lods[1];
  return (
    (!only || only.includes(id)) &&
    RINGS.includes(m.ring ?? m.class) &&
    l1 &&
    l1.file !== l0.file &&
    !l1.facade &&
    !l1.farFacade
  );
});
const studio = await openStudio({ chromium: flag("chromium") });
const out = structuredClone(manifest);
const report = [];
let done = 0;
for (const [id, m] of chosen) {
  const nearDoc = await io.read(modelFile(m.lods[0].file));
  const doc = await io.read(modelFile(m.lods[1].file));
  const near = read(nearDoc),
    mid = read(doc);
  if (!mid.some((p) => p.plain)) continue;
  // (A mesh drawn by two nodes cannot take one node's colours.)
  if (mid.some((p) => p.mesh.listParents().filter((x) => x.propertyType === "Node").length > 1)) {
    report.push(`${id}: a mesh used twice, left as it is`);
    continue;
  }
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (const part of [...near, ...mid])
    for (const p of part.points)
      for (let k = 0; k < 3; k++) {
        if (p[k] < min[k]) min[k] = p[k];
        if (p[k] > max[k]) max[k] = p[k];
      }
  const size = [0, 1, 2].map((k) => Math.max(0.05, max[k] - min[k]));
  const taken = await studio.page.evaluate(
    ([id, entry, min, max, views, density, side]) =>
      window.facades.shots(id, entry, min, max, views, density, side),
    [id, m, min, max, VIEWS, DENSITY, MAX_SIDE],
  );
  const shots = taken.map((s) => {
    if (!s) return null;
    const depth = Buffer.from(s.depth, "base64");
    return {
      w: s.w,
      h: s.h,
      rgba: Buffer.from(s.rgba, "base64"),
      cover: Buffer.from(s.cover, "base64"),
      depth: new Float32Array(depth.buffer, depth.byteOffset, depth.byteLength / 4),
    };
  });
  let changed = 0,
    kept = 0,
    shift = 0;
  // Per view: which face of the middle LOD shows at each texel, and each part's patches.
  const front = VIEWS.map((view, vi) =>
    shots[vi] ? shown(mid, view, min, size, shots[vi].w, shots[vi].h) : null,
  );
  const patched = mid.map((part) => (part.plain ? patches(part) : null));
  for (const [pi, part] of mid.entries()) {
    if (!part.plain) continue;
    const { patch, list } = patched[pi];
    const fresh = list.map((members, id) => {
      const into = { sum: [0, 0, 0], glass: 0, seen: 0, all: 0 };
      let area = 0;
      const old = [0, 0, 0];
      for (const i of members) {
        const t = part.tris[i];
        area += t.area;
        for (let k = 0; k < 3; k++) old[k] += t.colour[k] * t.area;
        const vi = viewOf(t.n);
        if (vi < 0 || !shots[vi]) continue;
        const { face, faces } = front[vi];
        seen(
          shots[vi],
          VIEWS[vi],
          min,
          size,
          t.v.map((v) => part.points[v]),
          into,
          (k) => {
            const f = face[k] < 0 ? null : faces[face[k]];
            return !!f && f[0] === pi && patch[f[1]] === id;
          },
        );
      }
      if (process.env.PATCHES)
        console.log(
          `  patch ${id} view ${members.map((i) => viewOf(part.tris[i].n))[0]} ${area.toFixed(1)} m² seen ${into.seen}/${into.all} was ${old.map((v) => (v / area).toFixed(2))} is ${into.seen ? into.sum.map((v) => (v / into.seen).toFixed(2)) : "-"} glass ${into.seen ? (into.glass / into.seen).toFixed(2) : "-"}`,
        );
      // (`all`: the patch's texels where it is the middle LOD's face in front.)
      if (!into.seen || into.seen < SEEN * into.all) {
        kept += area;
        return null;
      }
      changed += area;
      const colour = into.sum.map((v) => v / into.seen);
      shift +=
        area *
        Math.abs(
          Math.log(
            (0.05 + (colour[0] + colour[1] + colour[2]) / 3) /
              (0.05 + (old[0] + old[1] + old[2]) / 3 / area),
          ),
        );
      return { colour, glass: into.glass / into.seen };
    });
    if (!fresh.some(Boolean)) continue;
    // A vertex a patch shares with another patch becomes one for each.
    const prim = part.prim;
    const names = prim.listSemantics().filter((s) => s !== "COLOR_0");
    const sources = names.map((s) => prim.getAttribute(s));
    const copies = new Map();
    const from = [],
      rgba = [],
      indices = [];
    part.tris.forEach((t, i) => {
      for (const v of t.v) {
        const p = t.skip ? -1 : patch[i];
        const key = `${v}|${p}`;
        let at = copies.get(key);
        if (at === undefined) {
          copies.set(key, (at = from.length));
          from.push(v);
          const f = p >= 0 ? fresh[p] : null;
          const c = f
            ? f.colour.map((x, k) => x / Math.max(1e-3, part.base[k]))
            : part.colours[v].map((x, k) => x / Math.max(1e-3, part.base[k]));
          for (let k = 0; k < 3; k++) rgba.push(Math.round(Math.min(1, Math.max(0, c[k])) * 255));
          rgba.push(Math.round((1 - (f ? f.glass : 0)) * 255));
        }
        indices.push(at);
      }
    });
    const buffer = sources[0].getBuffer();
    names.forEach((name, k) => {
      const src = sources[k];
      const sizeOf = src.getElementSize();
      const data = src.getArray();
      const next = new data.constructor(from.length * sizeOf);
      for (let i = 0; i < from.length; i++)
        for (let c = 0; c < sizeOf; c++) next[i * sizeOf + c] = data[from[i] * sizeOf + c];
      prim.setAttribute(
        name,
        doc
          .createAccessor()
          .setType(src.getType())
          .setNormalized(src.getNormalized())
          .setArray(next)
          .setBuffer(buffer),
      );
    });
    prim.setAttribute(
      "COLOR_0",
      doc
        .createAccessor()
        .setType("VEC4")
        .setNormalized(true)
        .setArray(Uint8Array.from(rgba))
        .setBuffer(buffer),
    );
    prim.setIndices(
      doc.createAccessor().setType("SCALAR").setArray(Uint32Array.from(indices)).setBuffer(buffer),
    );
  }
  // The rooms' walls a storey's middle LOD lacks, on its largest plain primitive.
  let sheets = [];
  if (STOREY.test(id)) {
    sheets = roomWalls(near, mid);
    const part = mid.filter((p) => p.plain).sort((a, b) => b.tris.length - a.tris.length)[0];
    if (sheets.length && part) {
      const prim = part.prim;
      // Model space back to the primitive's own (its node's transform undone).
      const w = part.world;
      const [a, b, c, d, e, f, g, h, i] = [w[0], w[4], w[8], w[1], w[5], w[9], w[2], w[6], w[10]];
      const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
      const inv = [
        [(e * i - f * h) / det, -(b * i - c * h) / det, (b * f - c * e) / det],
        [-(d * i - f * g) / det, (a * i - c * g) / det, -(a * f - c * d) / det],
        [(d * h - e * g) / det, -(a * h - b * g) / det, (a * e - b * d) / det],
      ];
      const local = (p) => {
        const q = sub(p, [w[12], w[13], w[14]]);
        return inv.map((r) => r[0] * q[0] + r[1] * q[1] + r[2] * q[2]);
      };
      // (A normal goes back by the transform's transpose.)
      const localNormal = (n) => {
        const q = [
          a * n[0] + d * n[1] + g * n[2],
          b * n[0] + e * n[1] + h * n[2],
          c * n[0] + f * n[1] + i * n[2],
        ];
        const len = Math.hypot(...q) || 1;
        return q.map((x) => x / len);
      };
      const names = prim.listSemantics();
      const count = prim.getAttribute("POSITION").getCount();
      const add = sheets.length * 4;
      const buffer = prim.getAttribute("POSITION").getBuffer();
      for (const name of names) {
        const src = prim.getAttribute(name);
        const sizeOf = src.getElementSize();
        const data = src.getArray();
        const next = new data.constructor((count + add) * sizeOf);
        next.set(data);
        const acc = doc
          .createAccessor()
          .setType(src.getType())
          .setNormalized(src.getNormalized())
          .setArray(next)
          .setBuffer(buffer);
        sheets.forEach((s, k) => {
          for (let c = 0; c < 4; c++) {
            const i = count + k * 4 + c;
            if (name === "POSITION") acc.setElement(i, local(s.corners[c]));
            else if (name === "NORMAL") acc.setElement(i, localNormal(s.n));
            else if (name === "COLOR_0")
              acc.setElement(
                i,
                [
                  ...s.colour.map((x, ch) => Math.min(1, x / Math.max(1e-3, part.base[ch]))),
                  1,
                ].slice(0, sizeOf),
              );
          }
        });
        prim.setAttribute(name, acc);
      }
      const old = prim.getIndices();
      const had = old
        ? Array.from({ length: old.getCount() }, (_, i) => old.getScalar(i))
        : Array.from({ length: count }, (_, i) => i);
      for (let k = 0; k < sheets.length; k++) {
        const o = count + k * 4;
        had.push(o, o + 1, o + 2, o, o + 2, o + 3);
      }
      prim.setIndices(
        doc.createAccessor().setType("SCALAR").setArray(Uint32Array.from(had)).setBuffer(buffer),
      );
    }
  }
  if (!changed && !sheets.length) continue;
  await doc.transform(prune({ keepAttributes: true }));
  const file = `/fps/br/models/${id}.${revision}.lod1.glb`;
  await io.write(path.join(REPO, "public", file), doc);
  // What was written, read back: the same triangles (and the sheets), where they were.
  const back = read(await io.read(path.join(REPO, "public", file)));
  const count = (parts) => parts.reduce((n, p) => n + p.tris.length, 0);
  if (count(back) !== count(mid) + sheets.length * 2)
    throw new Error(
      `${id}: ${count(back)} triangles written, ${count(mid) + sheets.length * 2} meant`,
    );
  let moved = 0;
  const middle = (part, t) =>
    [0, 1, 2].map(
      (k) => (part.points[t.v[0]][k] + part.points[t.v[1]][k] + part.points[t.v[2]][k]) / 3,
    );
  mid.forEach((part, k) => {
    part.tris.forEach((t, i) => {
      moved = Math.max(
        moved,
        Math.hypot(...sub(middle(part, t), middle(back[k], back[k].tris[i]))),
      );
    });
  });
  if (moved > 2e-3) throw new Error(`${id}: a vertex moved ${moved.toFixed(4)} m`);
  out.models[id].lods[1] = {
    ...m.lods[1],
    file,
    tris: count(back),
    kB: Math.round(fs.statSync(path.join(REPO, "public", file)).size / 1024),
  };
  report.push(
    `${id}: ${changed.toFixed(0)} m² recoloured (${kept.toFixed(0)} m² unseen, kept), mean change ×${Math.exp(shift / Math.max(1e-6, changed)).toFixed(2)}` +
      (sheets.length
        ? `, ${sheets.length} room walls (${sheets.reduce((a, s) => a + s.area, 0).toFixed(0)} m²)`
        : ""),
  );
  process.stdout.write(`\r${++done} ${id}                    `);
}
process.stdout.write("\n");
await studio.close();
fs.writeFileSync(path.join(MODELS, `models.${revision}.json`), JSON.stringify(out));
console.log(report.join("\n"));
console.log(
  `${report.length} of ${chosen.length} buildings' middle LODs → models.${revision}.json`,
);
