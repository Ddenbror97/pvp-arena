/**
 * String courses opened at the doorways they ran across, in the published town-kit models
 * (owner, 2026-12-03: "when i open the door in to the house there is a white line crossed over
 * the door gap", a list across the doorway). designs.band drew each course as one bar the
 * side's length; it now breaks at the doors (the designs fixed at the source). The published near
 * LODs went through later passes since their build (offset_coplanar, glass_panes, room_fixes,
 * mend_split_quads), so the change is made on them, as room_fixes.mjs opened the base courses:
 *
 *  - the course's own faces (its front, top, underside and back, in its paint, inside its box)
 *    are cut away across each doorway it ran over;
 *  - the cut ends are closed with the course's end faces (its own finish).
 *
 * The courses and doorways come from the designs (art/blender/br/towns/band_fixes.py →
 * art/br/towns/band-fixes.json). Courses are drawn in the near LOD only; collision unchanged
 * (a course has none).
 *
 *   node art/blender/br/open_bands.mjs <manifest-in> <revision>
 *
 * Writes <id>.<revision>.lod0.glb for each model changed and models.<revision>.json.
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { clearNodeTransform, dequantize, meshopt, prune, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { cutPrimitive } from "./mesh-cut.mjs";
import { modelFile } from "./model-files.mjs";

const REPO = process.cwd();
const MODELS = path.join(REPO, "public/fps/br/models");
const [manifestIn, revision] = process.argv.slice(2);
if (!revision) {
  console.error("usage: open_bands.mjs <manifest-in> <revision>");
  process.exit(1);
}
const FIXES = JSON.parse(fs.readFileSync(path.join(REPO, "art/br/towns/band-fixes.json"), "utf8"));
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

const near = (a, b, t) => Math.abs(a - b) < t;
/** Faces lifted by the coplanar pass sit up to two lifts (3 cm) off their plane. */
const LIFTED = 0.035;

/** A triangle's attribute carried on to a point near its plane (affine in the plane). */
function mapped(tri, x, sem) {
  const [v0, v1, v2] = tri.map((v) => v.POSITION);
  const e1 = v1.map((c, k) => c - v0[k]),
    e2 = v2.map((c, k) => c - v0[k]),
    d = x.map((c, k) => c - v0[k]);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const a11 = dot(e1, e1),
    a12 = dot(e1, e2),
    a22 = dot(e2, e2),
    b1 = dot(d, e1),
    b2 = dot(d, e2);
  const det = a11 * a22 - a12 * a12 || 1e-12;
  const s = (b1 * a22 - b2 * a12) / det,
    t = (b2 * a11 - b1 * a12) / det;
  const [u0, u1, u2] = tri.map((v) => v[sem]);
  return u0.map((c, k) => c + s * (u1[k] - c) + t * (u2[k] - c));
}

/** The primitive's triangles as attribute records (after cutPrimitive: not indexed). */
function triangles(p) {
  const sems = p.listSemantics();
  const idx = p.getIndices();
  const n = idx ? idx.getCount() : p.getAttribute("POSITION").getCount();
  const out = [];
  for (let i = 0; i < n; i += 3)
    out.push(
      [0, 1, 2].map((k) => {
        const j = idx ? idx.getScalar(i + k) : i + k;
        return Object.fromEntries(sems.map((s) => [s, p.getAttribute(s).getElement(j, [])]));
      }),
    );
  return out;
}

/** Quads appended to a (not indexed) primitive, wound to face `n`, attributes from `like`. */
function append(doc, p, quads) {
  const sems = p.listSemantics();
  const arrays = Object.fromEntries(sems.map((s) => [s, Array.from(p.getAttribute(s).getArray())]));
  for (const { pts, n, like } of quads) {
    let q = pts;
    const [a, b, c] = q;
    const cr = [
      (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
      (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
      (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
    ];
    if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] < 0) q = [...q].reverse();
    for (const tri of [
      [q[0], q[1], q[2]],
      [q[0], q[2], q[3]],
    ])
      for (const x of tri)
        for (const s of sems) {
          if (s === "POSITION") arrays[s].push(...x);
          else if (s === "NORMAL") arrays[s].push(...n);
          else if (s.startsWith("TEXCOORD")) arrays[s].push(...mapped(like, x, s));
          else arrays[s].push(...like[0][s]);
        }
  }
  for (const s of sems)
    p.setAttribute(
      s,
      doc
        .createAccessor()
        .setType(p.getAttribute(s).getType())
        .setArray(new Float32Array(arrays[s])),
    );
}

/** The model's file read into model space (positions dequantized, node transforms baked). */
async function readModel(file) {
  const doc = await io.read(modelFile(file));
  await doc.transform(dequantize());
  for (const node of doc.getRoot().listNodes()) if (node.getMesh()) clearNodeTransform(node);
  return doc;
}
const primOf = (doc, id, m) =>
  doc
    .getRoot()
    .listMeshes()
    .flatMap((mesh) => mesh.listPrimitives())
    .find((p) => p.getMaterial()?.getName() === `${id}-${m}`);

/** A course opened at its doorways: its own faces cut, its ends closed. */
function openBand(doc, id, w, log) {
  const p = primOf(doc, id, "paint");
  if (!p) throw new Error(`${id}: no paint primitive`);
  const ax = w.axis === "x" ? 0 : 2,
    cx = w.axis === "x" ? 2 : 0;
  const lo = Math.min(w.plane, w.out),
    hi = Math.max(w.plane, w.out);
  const [a0, a1] = w.a;
  const [y0, y1] = w.y;
  const P = (a, y, c) => (w.axis === "x" ? [a, y, c] : [c, y, a]);
  const own = (tri) =>
    tri.every(
      (v) =>
        v[ax] > a0 - 0.01 &&
        v[ax] < a1 + 0.01 &&
        v[1] > y0 - LIFTED &&
        v[1] < y1 + LIFTED &&
        v[cx] > lo - LIFTED &&
        v[cx] < hi + LIFTED,
    ) &&
    tri.every(
      (v) =>
        near(v[cx], tri[0][cx], 0.003) ||
        near(v[1], tri[0][1], 0.003) ||
        near(v[ax], tri[0][ax], 0.003),
    );
  const before = triangles(p);
  const mine = before.filter((t) => own(t.map((v) => v.POSITION)));
  const doors = w.doors.filter(
    ([d0, d1]) =>
      mine.some((t) => t.some((v) => v.POSITION[ax] > d0 + 0.01 && v.POSITION[ax] < d1 - 0.01)) ||
      mine.some(
        (t) =>
          Math.min(...t.map((v) => v.POSITION[ax])) < d0 &&
          Math.max(...t.map((v) => v.POSITION[ax])) > d1,
      ),
  );
  if (!doors.length) return 0;
  const outer = mine.find((t) => near(t[0].NORMAL[cx], w.sign, 0.05));
  if (!outer) throw new Error(`${id}: course on ${w.axis} ${w.out} at ${y0}: its faces not found`);
  const endPos = mine.find((t) => near(t[0].NORMAL[ax], 1, 0.05)) ?? outer;
  const endNeg = mine.find((t) => near(t[0].NORMAL[ax], -1, 0.05)) ?? outer;
  const boxes = doors.map(([d0, d1]) => {
    const A = [d0, y0 - LIFTED, lo - LIFTED],
      B = [d1, y1 + LIFTED, hi + LIFTED];
    return w.axis === "x"
      ? [A[0], A[1], A[2], B[0], B[1], B[2]]
      : [A[2], A[1], A[0], B[2], B[1], B[0]];
  });
  const count = before.length;
  cutPrimitive(doc, p, boxes, false, (tri) => own(tri));
  const quads = [];
  const dir = (k, s) => (k === 0 ? [s, 0, 0] : k === 1 ? [0, s, 0] : [0, 0, s]);
  for (const [d0, d1] of doors) {
    if (d0 > a0 + 1e-3)
      quads.push({
        pts: [P(d0, y0, lo), P(d0, y1, lo), P(d0, y1, hi), P(d0, y0, hi)],
        n: dir(ax, 1),
        like: endPos,
      });
    if (d1 < a1 - 1e-3)
      quads.push({
        pts: [P(d1, y0, lo), P(d1, y1, lo), P(d1, y1, hi), P(d1, y0, hi)],
        n: dir(ax, -1),
        like: endNeg,
      });
  }
  append(doc, p, quads);
  log.push(
    `${id}: course ${w.axis}=${w.out} y ${y0}-${y1} opened at ${doors.length} (${count} → ${triangles(p).length} triangles)`,
  );
  return doors.length;
}

const manifest = JSON.parse(fs.readFileSync(path.join(MODELS, manifestIn), "utf8"));
const out = structuredClone(manifest);
out.worldRevision = revision;
const log = [];
for (const [id, fix] of Object.entries(FIXES)) {
  const model = manifest.models[id];
  if (!model) {
    log.push(`${id}: not in the manifest`);
    continue;
  }
  const lod = model.lods[0];
  const doc = await readModel(lod.file);
  let changed = 0;
  for (const w of fix.bands) changed += openBand(doc, id, w, log);
  if (!changed) continue;
  await doc.transform(
    prune({ keepAttributes: true }),
    weld(),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  );
  const file = `/fps/br/models/${id}.${revision}.lod0.glb`;
  await io.write(path.join(REPO, "public", file), doc);
  const tris = doc
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives())
    .reduce((k, p) => k + (p.getIndices()?.getCount() ?? 0) / 3, 0);
  out.models[id].lods[0] = {
    ...lod,
    file,
    tris,
    kB: Math.round(fs.statSync(path.join(REPO, "public", file)).size / 1024),
  };
}
fs.writeFileSync(path.join(MODELS, `models.${revision}.json`), JSON.stringify(out));
console.log(log.join("\n"));
