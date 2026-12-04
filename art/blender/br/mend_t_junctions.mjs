/**
 * T-junctions mended in the town kit's houses (owner, 2026-12-04: "fix this gap i marked with
 * red", a bright hairline along the top of the Riverwood mill row's parapet coping).
 *
 * The post-processing passes cut boxes out of the published models (cut_chimneys, open_bands,
 * room_fixes, roof_fixes, close_caps…, mesh-cut.mjs): a triangle clipped by a box keeps the
 * piece outside it, and the new corner that piece gets lies on the edge of the neighbouring
 * triangle, which was not cut. That neighbour's edge then runs past a vertex it does not have
 * (a T-junction), and the rasterizer leaves single pixels open along it: on a coping 6.4 m long
 * and 0.3 m wide the quad's diagonal runs its whole length, and the sky or the ground showed
 * through as a dotted line along its top.
 *
 * Here every triangle with another triangle's vertex on one of its edges (same primitive and
 * plane, within half a millimetre of the edge, clear of its ends) is split at that vertex, every attribute
 * interpolated along the edge. Positions do not move: the same surfaces, closed. Near and middle
 * LODs of the town kit's designs (art/br/assets/kit.json "town" models in the manifest).
 *
 *   node art/blender/br/mend_t_junctions.mjs <manifest-in> <revision> [id …]
 *
 * Writes <id>.<revision>.lod{0,1}.glb for each LOD changed and models.<revision>.json.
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
const [manifestIn, revision, ...only] = process.argv.slice(2);
if (!revision) {
  console.error("usage: mend_t_junctions.mjs <manifest-in> <revision> [id …]");
  process.exit(1);
}
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

/** On the edge: this close to its line (m), and this far from its ends (m). */
const ON = 0.0005;
const CLEAR = 0.002;
const CELL = 0.5;
/** Edges shorter than this are left (a crack along them is a pixel or two at most). */
const LONG = 0.5;

async function readModel(file) {
  const doc = await io.read(modelFile(file));
  await doc.transform(dequantize());
  for (const node of doc.getRoot().listNodes()) if (node.getMesh()) clearNodeTransform(node);
  return doc;
}

/** Splits one primitive's triangles at the vertices on their edges. Returns the splits made. */
function mend(doc, p) {
  const sems = p.listSemantics();
  const attrs = Object.fromEntries(sems.map((s) => [s, p.getAttribute(s)]));
  const index = p.getIndices(),
    count = index?.getCount() ?? attrs.POSITION.getCount();
  const vert = (i) => Object.fromEntries(sems.map((s) => [s, attrs[s].getElement(i, [])]));
  let tris = [];
  for (let i = 0; i < count; i += 3)
    tris.push([0, 1, 2].map((k) => vert(index ? index.getScalar(i + k) : i + k)));
  // Every distinct position, on a grid.
  const grid = new Map();
  const key = (x, y, z) =>
    `${Math.floor(x / CELL)},${Math.floor(y / CELL)},${Math.floor(z / CELL)}`;
  // (Each with the planes of the triangles it is a corner of: only a vertex of a triangle in
  // the same plane opens a crack; one of a face meeting the edge at an angle does not, and
  // splitting at those too added a sixth to the houses' triangles for nothing.)
  const plane = (t) => {
    const [a, b, c] = t.map((v) => v.POSITION);
    const u = b.map((x, k) => x - a[k]),
      w = c.map((x, k) => x - a[k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.hypot(...n);
    if (l < 1e-12) return null;
    const m = n.map((x) => x / l);
    return [...m, m[0] * a[0] + m[1] * a[1] + m[2] * a[2]];
  };
  const planes = tris.map(plane);
  const byId = new Map();
  tris.forEach((t, i) => {
    if (!planes[i]) return;
    for (const v of t) {
      const P = v.POSITION;
      const id = P.map((c) => c.toFixed(5)).join(",");
      let e = byId.get(id);
      if (!e) {
        e = { v, planes: [] };
        byId.set(id, e);
        const k = key(...P);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(e);
      }
      e.planes.push(planes[i]);
    }
  });
  const coplanar = (q, r) =>
    Math.abs(q[0] * r[0] + q[1] * r[1] + q[2] * r[2]) > 0.9999 &&
    Math.abs(Math.abs(q[3]) - Math.abs(r[3])) < 0.002;
  /** The vertices strictly inside edge a→b (by their fraction along it), sorted. */
  const onEdge = (a, b, pl) => {
    const A = a.POSITION,
      B = b.POSITION;
    const d = B.map((c, k) => c - A[k]);
    const len = Math.hypot(...d);
    if (len < LONG) return [];
    const lo = A.map((c, k) => Math.min(c, B[k]) - ON),
      hi = A.map((c, k) => Math.max(c, B[k]) + ON);
    const out = [];
    for (let x = Math.floor(lo[0] / CELL); x <= Math.floor(hi[0] / CELL); x++)
      for (let y = Math.floor(lo[1] / CELL); y <= Math.floor(hi[1] / CELL); y++)
        for (let z = Math.floor(lo[2] / CELL); z <= Math.floor(hi[2] / CELL); z++) {
          for (const { v, planes: vp } of grid.get(`${x},${y},${z}`) ?? []) {
            if (!vp.some((q) => coplanar(q, pl))) continue;
            const P = v.POSITION;
            const r = P.map((c, k) => c - A[k]);
            const s = (r[0] * d[0] + r[1] * d[1] + r[2] * d[2]) / len;
            if (s < CLEAR || s > len - CLEAR) continue;
            const off = Math.hypot(...r.map((c, k) => c - (d[k] * s) / len));
            if (off < ON) out.push([s / len, v]);
          }
        }
    return out.sort((m, n) => m[0] - n[0]);
  };
  const lerp = (a, b, f) =>
    Object.fromEntries(sems.map((s) => [s, a[s].map((c, k) => c + (b[s][k] - c) * f)]));
  let splits = 0;
  // A triangle with points on its edges becomes a fan from its centroid-free split: the polygon
  // of its corners and edge points, triangulated from a corner opposite the longest run.
  const out = [];
  for (const [ti, t] of tris.entries()) {
    const pl = planes[ti];
    if (!pl) {
      out.push(t);
      continue;
    }
    const ring = [];
    let extra = 0;
    for (let e = 0; e < 3; e++) {
      const a = t[e],
        b = t[(e + 1) % 3];
      ring.push(a);
      for (const [f, v] of onEdge(a, b, pl)) {
        // Its position exactly, the other attributes along the edge.
        const m = lerp(a, b, f);
        m.POSITION = [...v.POSITION];
        ring.push(m);
        extra++;
      }
    }
    if (!extra) {
      out.push(t);
      continue;
    }
    splits += extra;
    // Fan from each corner in turn over the points not on its own edges: the corners' polygon
    // is convex and its extra points lie on its sides, so a fan from a corner covers it with no
    // triangle degenerate but those along that corner's two sides, which are skipped.
    const corner = ring.indexOf(t[0]);
    const n = ring.length;
    // Fan from corner 0 covers the points not on edges 0→1 and 2→0; then those edges' points
    // need their own fans: triangulate by ear clipping instead (the polygon is convex, its
    // points on straight sides: clip any ear whose triangle has area).
    const poly = ring.slice(corner).concat(ring.slice(0, corner));
    const area = (a, b, c) => {
      const u = b.POSITION.map((x, k) => x - a.POSITION[k]),
        w = c.POSITION.map((x, k) => x - a.POSITION[k]);
      return Math.hypot(
        u[1] * w[2] - u[2] * w[1],
        u[2] * w[0] - u[0] * w[2],
        u[0] * w[1] - u[1] * w[0],
      );
    };
    let guard = 0;
    while (poly.length > 3 && guard++ < 4 * n) {
      let clipped = false;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[(i + poly.length - 1) % poly.length],
          b = poly[i],
          c = poly[(i + 1) % poly.length];
        if (area(a, b, c) < 1e-9) continue;
        // (Convex polygon: an ear is any corner with area whose triangle holds no other point.)
        out.push([a, b, c]);
        poly.splice(i, 1);
        clipped = true;
        break;
      }
      if (!clipped) break;
    }
    if (poly.length === 3 && area(...poly) >= 1e-9) out.push(poly);
  }
  if (!splits) return 0;
  const arrays = Object.fromEntries(sems.map((s) => [s, []]));
  for (const t of out)
    for (const v of t)
      for (const s of sems) {
        if (s === "NORMAL") {
          const l = Math.hypot(...v[s]) || 1;
          arrays[s].push(...v[s].map((c) => c / l));
        } else arrays[s].push(...v[s]);
      }
  p.setIndices(null);
  for (const s of sems)
    p.setAttribute(
      s,
      doc.createAccessor().setType(attrs[s].getType()).setArray(new Float32Array(arrays[s])),
    );
  return splits;
}

const manifest = JSON.parse(fs.readFileSync(path.join(MODELS, manifestIn), "utf8"));
const kit = JSON.parse(fs.readFileSync(path.join(REPO, "art/br/assets/kit.json"), "utf8"));
const town = new Set(
  only.length
    ? only
    : Object.keys(manifest.models).filter(
        (id) => kit.models?.[id]?.kit === "town" || /^(ns|mh|cr|rw|nf|ls)-/.test(id),
      ),
);
const out = structuredClone(manifest);
out.worldRevision = revision;
let total = 0,
  models = 0;
for (const id of [...town].sort()) {
  const model = manifest.models[id];
  if (!model) continue;
  let changed = false;
  for (const lod of [0, 1]) {
    const l = model.lods[lod];
    if (!l || l.facade || !/\.glb$/.test(l.file)) continue;
    const doc = await readModel(l.file);
    let splits = 0;
    for (const p of doc
      .getRoot()
      .listMeshes()
      .flatMap((m) => m.listPrimitives()))
      if (p.getMode() === 4) splits += mend(doc, p);
    if (!splits) continue;
    await doc.transform(
      prune({ keepAttributes: true }),
      weld(),
      meshopt({ encoder: MeshoptEncoder, level: "medium" }),
    );
    const file = `/fps/br/models/${id}.${revision}.lod${lod}.glb`;
    await io.write(path.join(REPO, "public", file), doc);
    const tris = doc
      .getRoot()
      .listMeshes()
      .flatMap((m) => m.listPrimitives())
      .reduce((k, q) => k + (q.getIndices()?.getCount() ?? 0) / 3, 0);
    out.models[id].lods[lod] = {
      ...l,
      file,
      tris,
      kB: Math.round(fs.statSync(path.join(REPO, "public", file)).size / 1024),
    };
    console.log(`${id} lod${lod}: ${splits} T-junctions mended`);
    total += splits;
    changed = true;
  }
  if (changed) models++;
}
fs.writeFileSync(path.join(MODELS, `models.${revision}.json`), JSON.stringify(out));
console.log(`${total} T-junctions in ${models} models`);
