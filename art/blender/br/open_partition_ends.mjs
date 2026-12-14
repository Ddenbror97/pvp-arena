/**
 * A partition that ends inside an outside door, opened short of the door (2026-12-14, the audit
 * after the owner's "gap at the wall inside this building"): the brown-brick corner flats' hall
 * wall meets the front wall inside the balcony door of the second and fourth floors (designs_
 * hospital.py hq-corner-flats, the door at x0 + 2.8, the hall wall at x0 + 2.7): the door's
 * opening was cut in two, 0.47 m on the hall's side and 0.67 m on the room's, both narrower than
 * a player (a 0.7 m hull), so the balcony could not be reached, and opened the door showed a slit
 * either side of the wall's end.
 *
 * Moving the door would move its leaf (the doors' bake) and meet the next window; instead the
 * hall wall stops short of the front wall, under a head at the doorways' height (townkit
 * LINK_HEAD, 2.15 m over the floor), so the door opens on a 1.4 m way between the hall and the
 * room. In the near LOD the partition's triangles in that run are cut away (every triangle within
 * its thickness), its new end and the head's underside added in its own finish; in the
 * collision the partition's boxes lose the run.
 *
 *   node art/blender/br/open_partition_ends.mjs <manifest-in> <collision-in> <revision> [--only=id,…]
 *
 * The cuts: art/br/towns/partition-ends.json, in the published model's frame: per model,
 * { axis (the partition's run), c: [c0, c1] (its thickness), from, to (the run cut away; `to` at
 * the outer wall's face), floor, head, end: +1 or -1 (the way the new end faces) }.
 *
 * Writes <id>.<revision>.lod0.glb for each model changed, models.<revision>.json and
 * collision.<revision>.json.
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
const [manifestIn, collisionIn, revision] = process.argv
  .slice(2)
  .filter((a) => !a.startsWith("--"));
if (!revision) {
  console.error(
    "usage: open_partition_ends.mjs <manifest-in> <collision-in> <revision> [--only=id,…]",
  );
  process.exit(1);
}
const ONLY = process.argv
  .find((a) => a.startsWith("--only="))
  ?.slice(7)
  .split(",");
const CUTS = Object.fromEntries(
  Object.entries(
    JSON.parse(fs.readFileSync(path.join(REPO, "art/br/towns/partition-ends.json"), "utf8")),
  ).filter(([id]) => !id.startsWith("_") && (!ONLY || ONLY.includes(id))),
);
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

/** Within the partition's thickness: this close (m). Past the outer wall's face: this far. */
const ON = 0.006;
const PAST = 0.03;

async function readModel(file) {
  const doc = await io.read(modelFile(file));
  await doc.transform(dequantize());
  for (const node of doc.getRoot().listNodes()) if (node.getMesh()) clearNodeTransform(node);
  return doc;
}

function splitPoly(poly, axis, edge, keepBelow) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length];
    const da = (a.POSITION[axis] - edge) * (keepBelow ? 1 : -1),
      db = (b.POSITION[axis] - edge) * (keepBelow ? 1 : -1);
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db),
        v = {};
      for (const sem of Object.keys(a)) v[sem] = a[sem].map((n, k) => n + (b[sem][k] - n) * t);
      out.push(v);
    }
  }
  return out;
}

/** The pieces of a polygon outside a box (each convex). */
function outsideBox(poly, box) {
  const outside = [];
  let inside = poly;
  for (let axis = 0; axis < 3 && inside.length >= 3; axis++) {
    const lo = splitPoly(inside, axis, box[axis], true);
    if (lo.length >= 3) outside.push(lo);
    inside = splitPoly(inside, axis, box[axis], false);
    if (inside.length < 3) break;
    const hi = splitPoly(inside, axis, box[axis + 3], false);
    if (hi.length >= 3) outside.push(hi);
    inside = splitPoly(inside, axis, box[axis + 3], true);
  }
  return outside;
}

const normalOf = (t) => {
  const [a, b, c] = t.map((v) => v.POSITION);
  const ab = b.map((n, i) => n - a[i]),
    ac = c.map((n, i) => n - a[i]);
  const n = [
    ab[1] * ac[2] - ab[2] * ac[1],
    ab[2] * ac[0] - ab[0] * ac[2],
    ab[0] * ac[1] - ab[1] * ac[0],
  ];
  const len = Math.hypot(...n);
  return len < 1e-10 ? null : n.map((x) => x / len);
};
const fan = (poly) => {
  const out = [];
  for (let k = 1; k < poly.length - 1; k++) out.push([poly[0], poly[k], poly[k + 1]]);
  return out;
};
const copyVertex = (v) => Object.fromEntries(Object.entries(v).map(([s, a]) => [s, [...a]]));

/** A quad (4 corners, counter-clockwise seen from n) in the attributes of a template vertex. */
function quad(corners, n, tpl) {
  const vs = corners.map((P) => {
    const v = copyVertex(tpl);
    v.POSITION = [...P];
    if (v.NORMAL) v.NORMAL = [...n];
    return v;
  });
  const t = [vs[0], vs[1], vs[2]];
  const m = normalOf(t);
  const flip = m && m[0] * n[0] + m[1] * n[1] + m[2] * n[2] < 0;
  return flip
    ? [
        [vs[0], vs[2], vs[1]],
        [vs[0], vs[3], vs[2]],
      ]
    : [t, [vs[0], vs[2], vs[3]]];
}

/** One cut in one primitive: [triangles cut, faces added]. */
function cutPartition(p, s) {
  const ax = s.axis === "x" ? 0 : 2,
    cx = s.axis === "x" ? 2 : 0;
  const [c0, c1] = s.c;
  const lo = Math.min(s.from, s.to),
    hi = Math.max(s.from, s.to);
  const box = [0, s.floor - 0.01, 0, 0, s.head, 0];
  box[ax] = s.to > s.from ? lo : lo - PAST;
  box[ax + 3] = s.to > s.from ? hi + PAST : hi;
  box[cx] = c0 - ON;
  box[cx + 3] = c1 + ON;
  const attrs = Object.fromEntries(p.listSemantics().map((k) => [k, p.getAttribute(k)]));
  const index = p.getIndices(),
    count = index?.getCount() ?? attrs.POSITION.getCount();
  const out = [];
  let cut = 0,
    tpl = null;
  for (let i = 0; i < count; i += 3) {
    const t = [0, 1, 2].map((k) =>
      Object.fromEntries(
        Object.entries(attrs).map(([sem, a]) => [
          sem,
          a.getElement(index ? index.getScalar(i + k) : i + k, []),
        ]),
      ),
    );
    const n = normalOf(t);
    if (!n) continue;
    const P = t.map((v) => v.POSITION);
    const ours = P.every((v) => v[cx] > c0 - ON && v[cx] < c1 + ON);
    const meets = [0, 1, 2].every(
      (k) =>
        Math.max(...P.map((v) => v[k])) > box[k] + 1e-4 &&
        Math.min(...P.map((v) => v[k])) < box[k + 3] - 1e-4,
    );
    if (!ours || !meets) {
      out.push(t);
      continue;
    }
    // A side face of the partition: its finish for the new faces.
    if (Math.abs(n[cx]) > 0.9 && !tpl) tpl = t[0];
    for (const piece of outsideBox(t.map(copyVertex), box)) out.push(...fan(piece));
    cut++;
  }
  if (!cut) return [0, 0];
  if (!tpl) throw new Error(`a cut with no side face of the partition: ${JSON.stringify(s)}`);
  // The new end (facing the opening) and the head's underside over the opening.
  const at = (a, y, c) => {
    const P = [0, y, 0];
    P[ax] = a;
    P[cx] = c;
    return P;
  };
  const endN = [0, 0, 0];
  endN[ax] = s.end;
  const added = [
    ...quad(
      [
        at(s.from, s.floor, c0),
        at(s.from, s.floor, c1),
        at(s.from, s.head, c1),
        at(s.from, s.head, c0),
      ],
      endN,
      tpl,
    ),
    ...quad(
      [at(s.from, s.head, c0), at(s.to, s.head, c0), at(s.to, s.head, c1), at(s.from, s.head, c1)],
      [0, -1, 0],
      tpl,
    ),
  ];
  const arrays = Object.fromEntries(Object.keys(attrs).map((k) => [k, []]));
  for (const t of [...out, ...added]) {
    if (!normalOf(t)) continue;
    for (const v of t)
      for (const sem of Object.keys(attrs)) {
        if (sem === "NORMAL") {
          const len = Math.hypot(...v[sem]) || 1;
          arrays[sem].push(...v[sem].map((x) => x / len));
        } else arrays[sem].push(...v[sem]);
      }
  }
  p.setIndices(null);
  for (const [sem, a] of Object.entries(attrs))
    p.setAttribute(
      sem,
      ROOT_DOC.createAccessor().setType(a.getType()).setArray(new Float32Array(arrays[sem])),
    );
  return [cut, added.length];
}

function subtract(boxes, r) {
  const out = [];
  for (const b of boxes) {
    if (![0, 1, 2].every((k) => b[k] < r[k + 3] - 1e-6 && b[k + 3] > r[k] + 1e-6)) {
      out.push(b);
      continue;
    }
    const rest = [...b];
    for (let k = 0; k < 3; k++) {
      if (rest[k] < r[k]) {
        const lo = [...rest];
        lo[k + 3] = r[k];
        out.push(lo);
        rest[k] = r[k];
      }
      if (rest[k + 3] > r[k + 3]) {
        const hi = [...rest];
        hi[k] = r[k + 3];
        out.push(hi);
        rest[k + 3] = r[k + 3];
      }
    }
  }
  return out;
}

let ROOT_DOC = null;
const manifest = JSON.parse(fs.readFileSync(path.join(MODELS, manifestIn), "utf8"));
const collision = JSON.parse(fs.readFileSync(path.join(MODELS, collisionIn), "utf8"));
const out = structuredClone(manifest);
out.worldRevision = revision;
const col = structuredClone(collision);
col.worldRevision = revision;
const log = [];
for (const [id, cuts] of Object.entries(CUTS)) {
  const model = manifest.models[id];
  if (!model) throw new Error(`${id}: not in ${manifestIn}`);
  const lod = model.lods[0];
  const doc = (ROOT_DOC = await readModel(lod.file));
  const prims = doc
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives())
    .filter((p) => p.getMode() === 4);
  let boxes = col.models[id];
  for (const s of cuts) {
    let cut = 0,
      added = 0;
    for (const p of prims) {
      const [c, a] = cutPartition(p, s);
      cut += c;
      added += a;
    }
    if (!cut) throw new Error(`${id}: nothing of the partition in ${JSON.stringify(s)}`);
    const ax = s.axis === "x" ? 0 : 2,
      cx = s.axis === "x" ? 2 : 0;
    const r = [0, s.floor, 0, 0, s.head, 0];
    r[ax] = Math.min(s.from, s.to);
    r[ax + 3] = Math.max(s.from, s.to);
    r[cx] = s.c[0] - 0.01;
    r[cx + 3] = s.c[1] + 0.01;
    const before = boxes.length;
    boxes = subtract(boxes, r);
    log.push(
      `${id}: partition ${s.axis} ${s.from}..${s.to} (floor ${s.floor}, head ${s.head}) opened: ${cut} triangles cut, ${added} added; collision ${boxes.length - before >= 0 ? "+" : ""}${boxes.length - before} boxes`,
    );
  }
  col.models[id] = boxes;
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
    .reduce((k, q) => k + (q.getIndices()?.getCount() ?? 0) / 3, 0);
  out.models[id].lods[0] = {
    ...lod,
    file,
    tris,
    kB: Math.round(fs.statSync(path.join(REPO, "public", file)).size / 1024),
  };
}
fs.writeFileSync(path.join(MODELS, `models.${revision}.json`), JSON.stringify(out));
fs.writeFileSync(path.join(MODELS, `collision.${revision}.json`), JSON.stringify(col));
console.log(log.join("\n"));
