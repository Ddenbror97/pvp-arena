/**
 * The undersides of the caps that overhang their walls, drawn in the published town-kit models
 * (owner, 2026-12-03: "found two more gaps", Crossroads' adobe courtyard: the stair house's roof
 * read as floating over its walls, and the parapets' copings showed a line of sky along the
 * walls' tops). townkit.py drew those caps without a bottom face; a cap overhangs its walls
 * (the stair houses' roofs by 12 cm, the copings by 4 cm), and seen from below the open
 * underside showed the sky through the cap. The designs now draw it; the published near and
 * middle LODs went through later passes since their build, so the faces are added to them: one
 * downward quad over each cap's footprint, in the cap's own material, its texture carried from
 * the cap's top. Collision unchanged (a cap has none, or the slab's own).
 *
 * The caps come from the designs (art/blender/br/towns/cap_fixes.py → art/br/towns/cap-fixes.json).
 *
 *   node art/blender/br/close_caps.mjs <manifest-in> <revision>
 *
 * Writes <id>.<revision>.lod0.glb / .lod1.glb for each model changed and models.<revision>.json.
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { clearNodeTransform, dequantize, meshopt, prune, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { modelFile } from "./model-files.mjs";

const REPO = process.cwd();
const MODELS = path.join(REPO, "public/fps/br/models");
const [manifestIn, revision] = process.argv.slice(2);
if (!revision) {
  console.error("usage: close_caps.mjs <manifest-in> <revision>");
  process.exit(1);
}
const FIXES = JSON.parse(fs.readFileSync(path.join(REPO, "art/br/towns/cap-fixes.json"), "utf8"));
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

/** The primitive without its index (each triangle's corners its own), for append. */
function unindex(doc, p) {
  const idx = p.getIndices();
  if (!idx) return;
  for (const s of p.listSemantics()) {
    const a = p.getAttribute(s);
    const n = a.getElementSize();
    const src = a.getArray();
    const out = new Float32Array(idx.getCount() * n);
    for (let i = 0; i < idx.getCount(); i++) {
      const j = idx.getScalar(i);
      for (let k = 0; k < n; k++) out[i * n + k] = src[j * n + k];
    }
    p.setAttribute(s, doc.createAccessor().setType(a.getType()).setArray(out));
  }
  p.setIndices(null);
}

/** Each cap's underside, where the primitive has none yet. */
function closeCaps(doc, id, fix, lodName, log) {
  let added = 0;
  for (const m of fix.m) {
    const p = primOf(doc, id, m);
    if (!p) continue;
    unindex(doc, p);
    const tris = triangles(p);
    const quads = [];
    for (const [x0, y0, z0, x1, y1, z1] of fix.caps) {
      const inside = (v) =>
        v[0] > x0 - 0.01 && v[0] < x1 + 0.01 && v[2] > z0 - 0.01 && v[2] < z1 + 0.01;
      const flat = (t, y, ny) =>
        t.every((v) => inside(v.POSITION) && near(v.POSITION[1], y, LIFTED)) &&
        near(t[0].NORMAL[1], ny, 0.1);
      const top = tris.find((t) => flat(t, y1, 1));
      if (!top) continue; // not drawn in this LOD
      if (tris.some((t) => flat(t, y0, -1))) continue; // already closed
      quads.push({
        pts: [
          [x0, y0, z0],
          [x1, y0, z0],
          [x1, y0, z1],
          [x0, y0, z1],
        ],
        n: [0, -1, 0],
        like: top,
      });
    }
    if (quads.length) append(doc, p, quads);
    added += quads.length;
  }
  if (added) log.push(`${id} ${lodName}: ${added} cap undersides`);
  return added;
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
  for (const li of [0, 1]) {
    const lod = model.lods[li];
    if (!lod || lod.farFacade) continue;
    const doc = await readModel(lod.file);
    if (!closeCaps(doc, id, fix, `lod${li}`, log)) continue;
    await doc.transform(
      prune({ keepAttributes: true }),
      weld(),
      meshopt({ encoder: MeshoptEncoder, level: "medium" }),
    );
    const file = `/fps/br/models/${id}.${revision}.lod${li}.glb`;
    await io.write(path.join(REPO, "public", file), doc);
    const tris = doc
      .getRoot()
      .listMeshes()
      .flatMap((m) => m.listPrimitives())
      .reduce((k, p) => k + (p.getIndices()?.getCount() ?? 0) / 3, 0);
    out.models[id].lods[li] = {
      ...lod,
      file,
      tris,
      kB: Math.round(fs.statSync(path.join(REPO, "public", file)).size / 1024),
    };
  }
}
fs.writeFileSync(path.join(MODELS, `models.${revision}.json`), JSON.stringify(out));
console.log(log.join("\n"));
