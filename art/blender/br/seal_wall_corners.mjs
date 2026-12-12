/**
 * Lines of light up the outside corners of the building kit's houses, sealed (owner,
 * 2026-12-12: "fix the gaps on this building", the pale blue white cottage in Island Village,
 * a see-through slit up both ends of its side wall).
 *
 * Two faults of the kit's walls leave them, both ~0.25 m (a wall's thickness) in from a corner:
 *
 *  - Holes: an outer wall's quad split in two triangles where one of them was lifted off the
 *    wall (offset_coplanar.mjs, against the plinth course it overlapped) and the other was not.
 *    Straight on the lifted triangle hides the missing one; from any angle the 3 cm between them
 *    opens a wedge into the room. The missing half is put back on the wall's plane (the lifted
 *    triangle's copy, its texture coordinates and all), where nothing of the wall covers it.
 *  - Faces through the wall: a room's wall face or a floor's underside runs on through the outer
 *    wall to its outside face (the front wall's inner face reaching x = -3.5 on the side wall's
 *    outside). Its edge then lies in the outer face and, lit as an inside, wins a pixel there
 *    every other frame: a thin bright line up the corner. Such an edge, where the outer wall
 *    covers on both sides of the face (not a window's or a door's reveal, which borders the opening, nor the
 *    building's own corner), is pulled back into the wall: 8 cm, at most half the wall's
 *    thickness. (1 cm was not enough: under the logarithmic depth buffer a fragment's depth is
 *    its pixel's centre's, so a face seen edge-on 1 cm behind the wall still won samples at 13 m.)
 *
 * Outer walls are the vertical axis-aligned planes a ray out from most of their faces leaves the
 * model from. Positions only: collision, materials and texture do not change.
 *
 *   node art/blender/br/seal_wall_corners.mjs <manifest-in> <revision> [id …] [--dry]
 *
 * Near and middle LODs. Writes <id>.<revision>.lod{0,1}.glb for each LOD changed and
 * models.<revision>.json.
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import {
  clearNodeTransform,
  dequantize,
  meshopt,
  prune,
  unweld,
  weld,
} from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { modelFile } from "./model-files.mjs";

const REPO = process.cwd();
const MODELS = path.join(REPO, "public/fps/br/models");
const args = process.argv.slice(2);
const dry = args.includes("--dry");
const [manifestIn, revision, ...only] = args.filter((a) => !a.startsWith("--"));
if (!revision) {
  console.error("usage: seal_wall_corners.mjs <manifest-in> <revision> [id …] [--dry]");
  process.exit(1);
}
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

/** On a plane: this close (m). A lifted copy: this far proud at most (m). Pull-back (m). */
const ON = 0.001;
const PROUD = 0.05;
const PULL = 0.08;
/** An outer wall: this much face (m²), most of it seeing out. */
const MIN_AREA = 2;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (u, w) => [
  u[1] * w[2] - u[2] * w[1],
  u[2] * w[0] - u[0] * w[2],
  u[0] * w[1] - u[1] * w[0],
];
const dot = (u, w) => u[0] * w[0] + u[1] * w[1] + u[2] * w[2];

/** Every triangle of a document: its primitive, the vertex indices, positions and normal. */
function triangles(doc) {
  const out = [];
  for (const mesh of doc.getRoot().listMeshes())
    for (const p of mesh.listPrimitives()) {
      if (p.getMode() !== 4) continue;
      const pos = p.getAttribute("POSITION");
      const idx = p.getIndices();
      const n = idx ? idx.getCount() : pos.getCount();
      const glass = /glass|window|pane/i.test(p.getMaterial()?.getName() ?? "");
      for (let i = 0; i < n; i += 3) {
        const vi = [0, 1, 2].map((k) => (idx ? idx.getScalar(i + k) : i + k));
        const P = vi.map((v) => pos.getElement(v, []));
        const c = cross(sub(P[1], P[0]), sub(P[2], P[0]));
        const area = Math.hypot(...c) / 2;
        if (area < 1e-8) continue;
        const nrm = c.map((x) => x / (2 * area));
        out.push({ p, vi, P, n: nrm, area, glass });
      }
    }
  return out;
}

/** Axis of an axis-aligned vertical plane's normal (0 = x, 2 = z) and its sign, else null. */
function wallAxis(n) {
  if (Math.abs(n[0]) > 0.999) return [0, Math.sign(n[0])];
  if (Math.abs(n[2]) > 0.999) return [2, Math.sign(n[2])];
  return null;
}

/** Does a ray from o along axis `ax` with sign `s` hit any of `tris`? (axis-aligned ray) */
function rayHits(o, ax, s, tris) {
  const [u, v] = ax === 0 ? [1, 2] : [0, 1]; // the ray's footprint coordinates
  for (const t of tris) {
    const [a, b, c] = t.P;
    // Barycentric in the (u, v) projection.
    const d = (b[u] - a[u]) * (c[v] - a[v]) - (c[u] - a[u]) * (b[v] - a[v]);
    if (Math.abs(d) < 1e-12) continue;
    const l1 = ((o[u] - a[u]) * (c[v] - a[v]) - (c[u] - a[u]) * (o[v] - a[v])) / d;
    const l2 = ((b[u] - a[u]) * (o[v] - a[v]) - (o[u] - a[u]) * (b[v] - a[v])) / d;
    if (l1 < 0 || l2 < 0 || l1 + l2 > 1) continue;
    const at = a[ax] + l1 * (b[ax] - a[ax]) + l2 * (c[ax] - a[ax]);
    if ((at - o[ax]) * s > 0) return true;
  }
  return false;
}

/** 2-D point in triangle (the plane's coordinates), with a tolerance. */
function inTri2(q, A, B, C, eps = 1e-6) {
  const d = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]);
  if (Math.abs(d) < 1e-12) return false;
  const l1 = ((q[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (q[1] - A[1])) / d;
  const l2 = ((B[0] - A[0]) * (q[1] - A[1]) - (q[0] - A[0]) * (B[1] - A[1])) / d;
  return l1 >= -eps && l2 >= -eps && l1 + l2 <= 1 + eps;
}

/** The outer walls: planes {ax, s, off, tris (its outward faces), uv(p) → 2-D}. */
function outerWalls(tris) {
  const planes = new Map();
  for (const t of tris) {
    if (t.glass) continue;
    const w = wallAxis(t.n);
    if (!w) continue;
    const off = t.P[0][w[0]];
    if (t.P.some((q) => Math.abs(q[w[0]] - off) > ON)) continue;
    const key = `${w[0]}|${w[1]}|${off.toFixed(3)}`;
    const e = planes.get(key) ?? { ax: w[0], s: w[1], off, tris: [], area: 0 };
    e.tris.push(t);
    e.area += t.area;
    planes.set(key, e);
  }
  const solid = tris.filter((t) => !t.glass);
  const out = [];
  for (const e of planes.values()) {
    if (e.area < MIN_AREA) continue;
    // Most of the face (by area) sees out: a ray from 6 cm off it meets nothing.
    let seen = 0,
      all = 0;
    for (const t of e.tris) {
      const c = [0, 1, 2].map((k) => (t.P[0][k] + t.P[1][k] + t.P[2][k]) / 3);
      c[e.ax] = e.off + e.s * (PROUD + 0.01);
      all += t.area;
      if (!rayHits(c, e.ax, e.s, solid)) seen += t.area;
    }
    if (seen / all < 0.5) continue;
    e.uv = e.ax === 0 ? (q) => [q[2], q[1]] : (q) => [q[0], q[1]];
    e.flat = e.tris.map((t) => t.P.map(e.uv));
    e.covers = (q) => e.flat.some(([A, B, C]) => inTri2(q, A, B, C));
    out.push(e);
  }
  return out;
}

/** Fix one LOD's document in place; returns { holes, pulled }. */
function seal(doc) {
  const tris = triangles(doc);
  const walls = outerWalls(tris);
  const adds = new Map(); // primitive → [{vi, offset}] copies of lifted triangles to add
  let holes = 0,
    pulled = 0;
  // Holes: a lifted triangle (parallel, 0–5 cm proud) sharing an edge with a wall triangle (or
  // with one put back: a whole lifted strip comes back a triangle at a time), over a part of the
  // wall nothing covers.
  for (const w of walls) {
    const key2 = (q) =>
      w
        .uv(q)
        .map((x) => (Math.abs(x) < 5e-4 ? 0 : x).toFixed(3))
        .join(",");
    const edges = new Set();
    for (const t of w.tris)
      for (let k = 0; k < 3; k++) {
        const a = key2(t.P[k]),
          b = key2(t.P[(k + 1) % 3]);
        edges.add(a < b ? `${a}|${b}` : `${b}|${a}`);
      }
    const addEdges = (P) => {
      for (let k = 0; k < 3; k++) {
        const a = key2(P[k]),
          b = key2(P[(k + 1) % 3]);
        edges.add(a < b ? `${a}|${b}` : `${b}|${a}`);
      }
    };
    const back = new Set();
    for (let found = true; found;) {
      found = false;
      for (const t of tris) {
        if (t.glass || back.has(t)) continue;
        const ax = wallAxis(t.n);
        if (!ax || ax[0] !== w.ax || ax[1] !== w.s) continue;
        const d = (t.P[0][w.ax] - w.off) * w.s;
        if (d <= ON || d > PROUD || t.P.some((q) => Math.abs((q[w.ax] - w.off) * w.s - d) > ON))
          continue;
        let shared = false;
        for (let k = 0; k < 3; k++) {
          const a = key2(t.P[k]),
            b = key2(t.P[(k + 1) % 3]);
          if (edges.has(a < b ? `${a}|${b}` : `${b}|${a}`)) shared = true;
        }
        if (!shared) continue;
        // Uncovered: samples inside the triangle (clear of its edges) the wall does not cover.
        const F = t.P.map(w.uv);
        let open = 0,
          n = 0;
        for (const [l1, l2] of [
          [1 / 3, 1 / 3],
          [0.6, 0.2],
          [0.2, 0.6],
          [0.2, 0.2],
          [0.45, 0.45],
          [0.1, 0.45],
          [0.45, 0.1],
        ]) {
          const q = [0, 1].map(
            (k) => F[0][k] + l1 * (F[1][k] - F[0][k]) + l2 * (F[2][k] - F[0][k]),
          );
          n++;
          if (!w.covers(q)) open++;
        }
        if (open < n) continue;
        const list = adds.get(t.p) ?? [];
        list.push({ vi: t.vi, ax: w.ax, off: w.off });
        adds.set(t.p, list);
        // The copy covers it from now on (a second lifted copy is not added again).
        w.flat.push(F);
        addEdges(t.P);
        back.add(t);
        found = true;
        holes++;
      }
    }
  }
  // Faces through the wall: their corners in the outer face are moved back, a point in
  // every face of a plane that has it or in none (a face's edges stay its neighbours'), only where the
  // wall covers both sides of the face: along the whole of an edge in the outer face (a reveal's
  // borders its opening) and round each corner (1.5 cm off the face, 2 mm in from the corner;
  // not at the building's own corner).
  const moves = new Map(); // primitive → Map(vertex → [ax, delta])
  for (const w of walls) {
    const key3 = (q) => q.map((x) => x.toFixed(4)).join(",");
    const at = new Map(); // a point in the outer face → { refs: [[t, k]], bad }
    const both = (q, n) =>
      [-1, 1].every((sg) => w.covers(w.uv(q.map((x, i) => x + sg * 0.015 * n[i]))));
    // The faces parallel to the wall behind it (its inner faces among them), for its thickness.
    const parallel = [];
    for (const t of tris) {
      const ax = wallAxis(t.n);
      if (!ax || ax[0] !== w.ax || t.glass) continue;
      const off = t.P[0][w.ax];
      if (t.P.some((q) => Math.abs(q[w.ax] - off) > ON)) continue;
      parallel.push({ off, flat: [t.P.map(w.uv)] });
    }
    for (const t of tris) {
      if (Math.abs(dot(t.n, w.ax === 0 ? [1, 0, 0] : [0, 0, 1])) > 0.01) continue; // ⟂ to the wall
      const onIdx = [0, 1, 2].filter((k) => Math.abs(t.P[k][w.ax] - w.off) < ON);
      if (!onIdx.length || onIdx.length === 3) continue;
      // Behind the wall: its other corners at least 2 cm in.
      if ([0, 1, 2].some((k) => !onIdx.includes(k) && (t.P[k][w.ax] - w.off) * w.s > -0.02))
        continue;
      const c = [0, 1, 2].map((k) => (t.P[0][k] + t.P[1][k] + t.P[2][k]) / 3);
      let edgeOk = true;
      if (onIdx.length === 2) {
        const [A, B] = onIdx.map((k) => t.P[k]);
        for (let f = 0.02; f < 1; f += 0.04)
          if (
            !both(
              A.map((x, i) => x + f * (B[i] - x)),
              t.n,
            )
          )
            edgeOk = false;
      }
      for (const k of onIdx) {
        const v = t.P[k];
        const to = sub(c, v);
        to[w.ax] = 0;
        const l = Math.hypot(...to) || 1;
        const ok =
          edgeOk &&
          both(
            v.map((x, i) => x + (0.002 * to[i]) / l),
            t.n,
          );
        // (Per plane of the faces: a face meeting another at an angle shares no crack with it.)
        const key = `${key3(v)}|${t.n.map((x) => x.toFixed(2))}|${dot(t.n, v).toFixed(3)}`;
        const e = at.get(key) ?? { refs: [], bad: false, room: Infinity };
        // (Nor more than half the wall's thickness there: its inner face, either side of the
        // face, the nearer.)
        const base = v.map((x, i) => x + (0.002 * to[i]) / l);
        let thick = Infinity;
        for (const sg of [-1, 1]) {
          const q = w.uv(base.map((x, i) => x + sg * 0.015 * t.n[i]));
          for (const f of parallel) {
            const d = (w.off - f.off) * w.s;
            if (d > 0.002 && d < thick && f.flat.some(([A, B, C]) => inTri2(q, A, B, C))) thick = d;
          }
        }
        if (!(thick < 0.6)) e.bad = true;
        else e.room = Math.min(e.room, 0.5 * thick);
        e.refs.push([t, k]);
        // (No more than 40 % of the way to the face's nearest corner off the wall.)
        for (let j = 0; j < 3; j++)
          if (!onIdx.includes(j)) e.room = Math.min(e.room, 0.4 * (w.off - t.P[j][w.ax]) * w.s);
        if (!ok) e.bad = true;
        at.set(key, e);
      }
    }
    const done = new Set();
    for (const e of at.values()) {
      if (e.bad) continue;
      for (const [t, k] of e.refs) {
        const mv = moves.get(t.p) ?? new Map();
        mv.set(t.vi[k], [w.ax, -w.s * Math.min(PULL, e.room)]);
        moves.set(t.p, mv);
        if (!done.has(t)) pulled++;
        done.add(t);
      }
    }
  }
  if (dry) return { holes, pulled, walls: walls.length };
  // Apply: the documents were unwelded, so a vertex is one triangle's.
  for (const [p, mv] of moves) {
    const pos = p.getAttribute("POSITION");
    const arr = pos.getArray();
    for (const [v, [ax, dlt]] of mv) arr[v * 3 + ax] += dlt;
    pos.setArray(arr);
  }
  for (const [p, list] of adds) {
    const sems = p.listSemantics();
    const index = p.getIndices();
    if (index) {
      const first = p.getAttribute("POSITION").getCount();
      const old = index.getArray();
      const grown = new Uint32Array(old.length + list.length * 3);
      grown.set(old);
      for (let i = 0; i < list.length * 3; i++) grown[old.length + i] = first + i;
      index.setArray(grown);
    }
    for (const s of sems) {
      const acc = p.getAttribute(s);
      const size = acc.getElementSize();
      const old = acc.getArray();
      const grown = new old.constructor(old.length + list.length * 3 * size);
      grown.set(old);
      let at = old.length;
      for (const { vi, ax, off } of list)
        for (const v of vi) {
          const el = acc.getElement(v, []);
          if (s === "POSITION") el[ax] = off;
          grown.set(el, at);
          at += size;
        }
      acc.setArray(grown);
    }
  }
  return { holes, pulled, walls: walls.length };
}

const manifest = JSON.parse(fs.readFileSync(path.join(MODELS, manifestIn), "utf8"));
const out = structuredClone(manifest);
out.worldRevision = revision;
const ids = only.length ? only : Object.keys(manifest.models);
let models = 0;
for (const id of ids.sort()) {
  const model = manifest.models[id];
  if (!model) {
    console.log(`${id}: not in ${manifestIn}`);
    continue;
  }
  let changed = false;
  for (const lod of [0, 1]) {
    const l = model.lods[lod];
    if (!l || l.facade || l.farFacade || !/\.glb$/.test(l.file)) continue;
    const doc = await io.read(modelFile(l.file));
    await doc.transform(dequantize(), unweld());
    for (const node of doc.getRoot().listNodes()) if (node.getMesh()) clearNodeTransform(node);
    const r = seal(doc);
    if (!r.holes && !r.pulled) continue;
    console.log(
      `${id} lod${lod}: ${r.walls} outer walls, ${r.holes} holes filled, ${r.pulled} faces pulled back`,
    );
    if (dry) continue;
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
    changed = true;
  }
  if (changed) models++;
}
if (!dry) fs.writeFileSync(path.join(MODELS, `models.${revision}.json`), JSON.stringify(out));
console.log(`${models} models changed`);
