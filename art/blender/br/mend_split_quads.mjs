/**
 * Quads split by the coplanar pass, mended (owner, 2026-11-30, "gaps in the pillars": a
 * craftsman house's porch columns each with a line of light down a diagonal of its face, the
 * two halves shaded apart).
 *
 * offset_coplanar.mjs lifts a triangle 1.5 cm off its plane where another of the same plane
 * overlaps it, and it tests triangles, not faces: where only one half of a quad met its test (a
 * column's face edge to edge with the porch's slab face, a wall piece's half touching a sill),
 * that half stood 1.5 cm (or 3) proud of the other, a crack along the quad's diagonal and a
 * step in the light. In the town kit's near LODs 4,300 such pairs (rooms-v1 scan).
 *
 * Here each lifted half goes back to its partner's plane, unless there it would overlap a third
 * face of that plane (a real overlap, which the lift was for: then both stay as they are). Only
 * render geometry moves; collision is unchanged. A pair: two triangles of one material and
 * facing, 0.8–6.5 cm apart, sharing an edge seen along their normal, their third corners on
 * either side of it.
 *
 *   node art/blender/br/mend_split_quads.mjs <manifest-in> <revision> [id …]
 *
 * Without ids: every town-kit model (source build_towns.mjs). Writes <id>.<revision>.lod0.glb for
 * each model it mended and models.<revision>.json (WHY=1: each half it kept or trimmed, and why).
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
const [manifestIn, revision, ...only] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!manifestIn || !revision) {
  console.error("usage: mend_split_quads.mjs <manifest-in> <revision> [id …]");
  process.exit(1);
}
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

/** A pair's planes this far apart (m): one to four lifts of 1.5 cm. */
const GAP = [0.008, 0.065];
/** Corners this close (m, in the plane) are one. */
const SAME = 0.006;
/** Same plane: offsets within this (m). */
const PLANE = 0.004;
/** Overlaps smaller than this (m²) are edges meeting (offset_coplanar.mjs MIN_OVERLAP). */
const MIN_OVERLAP = 0.0004;

const mainAxis = (n) =>
  Math.abs(n[0]) > Math.abs(n[1])
    ? Math.abs(n[0]) > Math.abs(n[2])
      ? 0
      : 2
    : Math.abs(n[1]) > Math.abs(n[2])
      ? 1
      : 2;

/** The area two triangles of one plane share (offset_coplanar.mjs overlapArea). */
function overlapArea(n, tv, uv) {
  const ax = mainAxis(n);
  const [i, j] = [0, 1, 2].filter((k) => k !== ax);
  const P = (v) => [v[i], v[j]];
  const ccw = (q) => {
    const a = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]);
    return a < 0 ? [q[0], q[2], q[1]] : q;
  };
  let poly = ccw(tv.map(P));
  const clip = ccw(uv.map(P));
  for (let e = 0; e < 3 && poly.length; e++) {
    const a = clip[e],
      b = clip[(e + 1) % 3];
    const side = (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const out = [];
    for (let k = 0; k < poly.length; k++) {
      const p = poly[k],
        q = poly[(k + 1) % poly.length];
      const sp = side(p),
        sq = side(q);
      if (sp >= 0) out.push(p);
      if (sp >= 0 !== sq >= 0) {
        const f = sp / (sp - sq);
        out.push([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]);
      }
    }
    poly = out;
  }
  let area = 0;
  for (let k = 0; k < poly.length; k++) {
    const p = poly[k],
      q = poly[(k + 1) % poly.length];
    area += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(area) / 2 / Math.max(1e-6, Math.abs(n[ax]));
}

/** Where two triangles of one plane overlap (a convex polygon, in model space). */
function intersection(n, tv, uv) {
  const ax = mainAxis(n);
  const [i, j] = [0, 1, 2].filter((k) => k !== ax);
  const ccw = (q) => {
    const a = (q[1][i] - q[0][i]) * (q[2][j] - q[0][j]) - (q[2][i] - q[0][i]) * (q[1][j] - q[0][j]);
    return a < 0 ? [q[0], q[2], q[1]] : q;
  };
  let poly = ccw(tv);
  const clip = ccw(uv);
  for (let e = 0; e < 3 && poly.length; e++) {
    const a = clip[e],
      b = clip[(e + 1) % 3];
    const side = (p) => (b[i] - a[i]) * (p[j] - a[j]) - (b[j] - a[j]) * (p[i] - a[i]);
    const out = [];
    for (let k = 0; k < poly.length; k++) {
      const p = poly[k],
        q = poly[(k + 1) % poly.length];
      const sp = side(p),
        sq = side(q);
      if (sp >= 0) out.push(p);
      if (sp >= 0 !== sq >= 0) {
        const f = sp / (sp - sq);
        out.push(p.map((x, k2) => x + (q[k2] - x) * f));
      }
    }
    poly = out;
  }
  return poly;
}

/**
 * A polygon (vertex records: every attribute) less a convex region of its plane, as convex
 * pieces, every attribute interpolated along the cuts (mesh-cut.mjs's way, at the region's edges).
 */
function subtractConvex(poly, region, i, j) {
  // (Its turn from the whole outline: the first three corners of a clipped region can lie in
  // a line.) Corners closer than a tenth of a millimetre are one.
  const pts = region.filter(
    (p, k) =>
      Math.hypot(
        p[i] - region[(k + 1) % region.length][i],
        p[j] - region[(k + 1) % region.length][j],
      ) > 1e-4,
  );
  let turn = 0;
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k],
      q = pts[(k + 1) % pts.length];
    turn += p[i] * q[j] - q[i] * p[j];
  }
  if (pts.length < 3 || Math.abs(turn) < 2e-8) return [poly];
  const R = turn < 0 ? [...pts].reverse() : pts;
  const result = [];
  let inside = poly;
  for (let e = 0; e < R.length && inside.length >= 3; e++) {
    const a = R[e],
      b = R[(e + 1) % R.length];
    const side = (v) =>
      (b[i] - a[i]) * (v.POSITION[j] - a[j]) - (b[j] - a[j]) * (v.POSITION[i] - a[i]);
    const keep = [],
      rest = [];
    for (let k = 0; k < inside.length; k++) {
      const p = inside[k],
        q = inside[(k + 1) % inside.length];
      const sp = side(p),
        sq = side(q);
      // (A corner on the line goes to both sides: either side's outline needs it.)
      if (sp >= 0) rest.push(p);
      if (sp <= 0) keep.push(p);
      if ((sp < 0 && sq > 0) || (sp > 0 && sq < 0)) {
        const f = sp / (sp - sq);
        const v = Object.fromEntries(
          Object.entries(p).map(([s, x]) => [s, x.map((c, k2) => c + (q[s][k2] - c) * f)]),
        );
        keep.push(v);
        rest.push(v);
      }
    }
    if (keep.length >= 3) result.push(keep);
    inside = rest;
  }
  return result;
}

const manifest = JSON.parse(fs.readFileSync(path.join(MODELS, manifestIn), "utf8"));
const out = structuredClone(manifest);
const ids = only.length
  ? only
  : Object.keys(manifest.models).filter(
      (id) => manifest.models[id].source === "art/blender/br/build_towns.mjs",
    );
const report = [];
let mended = 0,
  kept = 0,
  pairsAll = 0;
for (const id of ids) {
  const lod = manifest.models[id].lods[0];
  const doc = await io.read(modelFile(lod.file));
  await doc.transform(dequantize(), unweld());
  for (const node of doc.getRoot().listNodes()) if (node.getMesh()) clearNodeTransform(node);
  for (const mesh of doc.getRoot().listMeshes())
    for (const p of mesh.listPrimitives())
      if (p.getIndices()) {
        // (unweld leaves each triangle its own vertices, indexed in order: drop the index.)
        const idx = p.getIndices();
        for (let k = 0; k < idx.getCount(); k++)
          if (idx.getScalar(k) !== k) throw new Error(`${id}: unweld left a shared vertex`);
        p.setIndices(null);
      }
  // Every triangle in model space (each its own three vertices, after unweld).
  const T = [];
  for (const mesh of doc.getRoot().listMeshes())
    for (const p of mesh.listPrimitives()) {
      if (p.getMode() !== 4) continue;
      const mat = p.getMaterial()?.getName() ?? "";
      const pos = p.getAttribute("POSITION");
      for (let i = 0; i + 2 < pos.getCount(); i += 3) {
        const v = [0, 1, 2].map((k) => pos.getElement(i + k, []));
        const u = v[1].map((x, k) => x - v[0][k]),
          q = v[2].map((x, k) => x - v[0][k]);
        let n = [u[1] * q[2] - u[2] * q[1], u[2] * q[0] - u[0] * q[2], u[0] * q[1] - u[1] * q[0]];
        const len = Math.hypot(...n);
        if (len < 1e-5) continue;
        n = n.map((x) => x / len);
        T.push({ p, i, v, n, mat, d: n[0] * v[0][0] + n[1] * v[0][1] + n[2] * v[0][2] });
      }
    }
  // Edges keyed by their ends seen along the main axis of the normal (5 mm cells; both
  // neighbouring cells tried by keying each end's rounding and testing the pair exactly).
  const q5 = (x) => Math.round(x / 0.005);
  const edges = new Map();
  T.forEach((t, ti) => {
    const ax = mainAxis(t.n);
    const [i, j] = [0, 1, 2].filter((k) => k !== ax);
    for (let e = 0; e < 3; e++) {
      const a = t.v[e],
        b = t.v[(e + 1) % 3];
      const ka = `${q5(a[i])},${q5(a[j])}`,
        kb = `${q5(b[i])},${q5(b[j])}`;
      const key = `${t.mat}|${ax}|${Math.sign(t.n[ax])}|${[ka, kb].sort().join("|")}`;
      (edges.get(key) ?? edges.set(key, []).get(key)).push(ti);
    }
  });
  const pairs = [];
  const seen = new Set();
  for (const ts of edges.values())
    for (let a = 0; a < ts.length; a++)
      for (let b = a + 1; b < ts.length; b++) {
        const t = T[ts[a]],
          u = T[ts[b]];
        if (t.n[0] * u.n[0] + t.n[1] * u.n[1] + t.n[2] * u.n[2] < 0.999) continue;
        const gap = Math.abs(t.d - u.d);
        if (gap < GAP[0] || gap > GAP[1]) continue;
        const ax = mainAxis(t.n);
        const [i, j] = [0, 1, 2].filter((k) => k !== ax);
        const same = (p, r) => Math.abs(p[i] - r[i]) < SAME && Math.abs(p[j] - r[j]) < SAME;
        const shared = t.v.filter((p) => u.v.some((r) => same(p, r)));
        if (shared.length !== 2) continue;
        const ot = t.v.find((p) => !shared.includes(p)),
          ou = u.v.find((r) => !t.v.some((p) => same(p, r)));
        if (!ot || !ou) continue;
        const side = (p) =>
          (shared[1][i] - shared[0][i]) * (p[j] - shared[0][j]) -
          (shared[1][j] - shared[0][j]) * (p[i] - shared[0][i]);
        if (side(ot) * side(ou) >= 0) continue;
        const k = `${Math.min(ts[a], ts[b])},${Math.max(ts[a], ts[b])}`;
        if (seen.has(k)) continue;
        seen.add(k);
        // The lifted half: the one farther along the normal.
        const [hiT, loT] = t.d > u.d ? [ts[a], ts[b]] : [ts[b], ts[a]];
        pairs.push({ lifted: hiT, partner: loT, gap });
      }
  // A lift is one to four times offset_coplanar's 1.5 cm; and a lifted half floats: no face of
  // another facing has a corner where its corners are (a board's or a trim's own face, a few
  // centimetres proud on purpose, is held by its sides there; a lifted half left its sides at
  // its plane).
  const LIFT = 0.015;
  const corners = new Map();
  const ck = (p) => p.map((x) => Math.round(x / 0.002)).join();
  T.forEach((t, ti) =>
    t.v.forEach((p) => (corners.get(ck(p)) ?? corners.set(ck(p), []).get(ck(p))).push(ti)),
  );
  const floats = (ti) =>
    T[ti].v.every((p) => {
      for (const dx of [-1, 0, 1])
        for (const dy of [-1, 0, 1])
          for (const dz of [-1, 0, 1]) {
            const k = p.map((x, i) => Math.round(x / 0.002) + [dx, dy, dz][i]).join();
            for (const ui of corners.get(k) ?? []) {
              if (ui === ti) continue;
              const u = T[ui];
              const dot = T[ti].n[0] * u.n[0] + T[ti].n[1] * u.n[1] + T[ti].n[2] * u.n[2];
              if (
                dot < 0.999 &&
                u.v.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 0.001)
              )
                return false;
            }
          }
      return true;
    });
  for (let k = pairs.length - 1; k >= 0; k--) {
    const q = pairs[k];
    const lifts = q.gap / LIFT;
    if (Math.abs(lifts - Math.round(lifts)) * LIFT > 0.003 || !floats(q.lifted)) pairs.splice(k, 1);
  }
  pairsAll += pairs.length;
  // A half lifted over two partners by different amounts, or itself the lower half of another
  // pair (a chain of lifts): left alone.
  const lowers = new Set(pairs.map((q) => q.partner));
  const drop = new Map();
  for (const q of pairs) {
    if (lowers.has(q.lifted)) continue;
    const g = drop.get(q.lifted);
    if (g !== undefined && Math.abs(g - q.gap) > 0.003) drop.set(q.lifted, NaN);
    else if (g === undefined) drop.set(q.lifted, q.gap);
  }
  for (const [ti, g] of drop) if (Number.isNaN(g)) drop.delete(ti);
  // Where each candidate would lie, and the planes' faces as they would then stand.
  const at = (ti) => {
    const t = T[ti];
    const g = drop.get(ti);
    return g === undefined ? t.v : t.v.map((p) => p.map((x, k) => x - t.n[k] * g));
  };
  const dAt = (ti) => T[ti].d - (drop.get(ti) ?? 0);
  const partnersOf = new Map();
  for (const q of pairs)
    (partnersOf.get(q.lifted) ?? partnersOf.set(q.lifted, new Set()).get(q.lifted)).add(q.partner);
  // A put-back half that would overlap a face that stays (a column's face tucked 1 cm under
  // the porch beam's, the overlap the lift was for) gives that overlap up: the part of it under
  // the other face is cut away, and the rest lies flat with its partner. One that would
  // overlap another half being put back stays lifted (rounds until none does).
  const trims = new Map();
  for (let round = 0; round < 6; round++) {
    // Faces bucketed by plane (normal to 1/20, offset to 5 cm), as they would stand.
    const key = (ti, dd = 0) => {
      const t = T[ti];
      return `${Math.round(t.n[0] * 20)},${Math.round(t.n[1] * 20)},${Math.round(t.n[2] * 20)},${Math.round(dAt(ti) / 0.05) + dd}`;
    };
    const grid = new Map();
    for (let ti = 0; ti < T.length; ti++)
      (grid.get(key(ti)) ?? grid.set(key(ti), []).get(key(ti))).push(ti);
    const refused = [];
    trims.clear();
    for (const ti of drop.keys()) {
      const t = T[ti];
      const v = at(ti),
        d = dAt(ti);
      const under = [];
      let clash = false;
      for (const dd of [-1, 0, 1])
        for (const ui of grid.get(key(ti, dd)) ?? []) {
          if (ui === ti || partnersOf.get(ti).has(ui)) continue;
          const u = T[ui];
          if (t.n[0] * u.n[0] + t.n[1] * u.n[1] + t.n[2] * u.n[2] < 0.999) continue;
          if (Math.abs(dAt(ui) - d) > PLANE) continue;
          if (overlapArea(t.n, v, at(ui)) < MIN_OVERLAP) continue;
          if (drop.has(ui)) clash = true;
          else under.push(ui);
          if (process.env.WHY)
            console.log(
              id,
              drop.has(ui) ? "clash" : "under",
              JSON.stringify(v.map((p) => p.map((x) => +x.toFixed(3)))),
              u.mat,
              JSON.stringify(at(ui).map((p) => p.map((x) => +x.toFixed(3)))),
            );
        }
      if (clash) refused.push(ti);
      else if (under.length) trims.set(ti, under);
    }
    if (!refused.length) break;
    for (const ti of refused) drop.delete(ti);
    kept += refused.length;
  }
  // The trimmed halves' pieces (each with its vertices' every attribute), or left lifted where
  // less than half of it would remain.
  const pieces = new Map();
  for (const [ti, under] of trims) {
    const t = T[ti];
    const ax = mainAxis(t.n);
    const [i, j] = [0, 1, 2].filter((k) => k !== ax);
    const sems = t.p.listSemantics();
    const rec = at(ti).map((pos, k) => {
      const r = Object.fromEntries(
        sems.map((s) => [s, t.p.getAttribute(s).getElement(t.i + k, [])]),
      );
      r.POSITION = pos;
      return r;
    });
    let polys = [rec];
    for (const ui of under) {
      const region = intersection(t.n, at(ti), at(ui));
      if (region.length < 3) continue;
      polys = polys.flatMap((poly) => subtractConvex(poly, region, i, j));
    }
    const area = (poly) => {
      let a = 0;
      for (let k = 0; k < poly.length; k++) {
        const p = poly[k].POSITION,
          q = poly[(k + 1) % poly.length].POSITION;
        a += p[i] * q[j] - q[i] * p[j];
      }
      return Math.abs(a) / 2;
    };
    const whole = area(rec);
    const left = polys.reduce((a, poly) => a + area(poly), 0);
    if (process.env.WHY)
      console.log(
        id,
        "trim",
        JSON.stringify(rec.map((r) => r.POSITION.map((x) => +x.toFixed(3)))),
        (left / whole).toFixed(3),
        polys.length,
      );
    if (left < whole * 0.5) {
      drop.delete(ti);
      kept++;
      continue;
    }
    pieces.set(
      ti,
      polys.filter((poly) => area(poly) > 1e-7),
    );
  }
  if (!drop.size) continue;
  // Moved halves in place; trimmed ones replaced by their pieces (the primitive rebuilt).
  const byPrim = new Map();
  for (const [ti] of drop) {
    const t = T[ti];
    if (pieces.has(ti))
      (byPrim.get(t.p) ?? byPrim.set(t.p, new Map()).get(t.p)).set(t.i, pieces.get(ti));
    else {
      const pos = t.p.getAttribute("POSITION");
      at(ti).forEach((p, k) => pos.setElement(t.i + k, p));
    }
  }
  for (const [p, repl] of byPrim) {
    const sems = p.listSemantics();
    const n = p.getAttribute("POSITION").getCount();
    const arrays = Object.fromEntries(sems.map((s) => [s, []]));
    const push = (r) => sems.forEach((s) => arrays[s].push(...r[s]));
    for (let i = 0; i + 2 < n; i += 3) {
      const ps = repl.get(i);
      if (!ps) {
        for (let k = 0; k < 3; k++)
          push(Object.fromEntries(sems.map((s) => [s, p.getAttribute(s).getElement(i + k, [])])));
        continue;
      }
      for (const poly of ps)
        for (let k = 1; k + 1 < poly.length; k++) [poly[0], poly[k], poly[k + 1]].forEach(push);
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
  mended += drop.size;
  await doc.transform(
    prune({ keepAttributes: true }),
    weld(),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  );
  const file = `/fps/br/models/${id}.${revision}.lod0.glb`;
  await io.write(path.join(REPO, "public", file), doc);
  out.models[id].lods[0] = {
    ...lod,
    file,
    tris: doc
      .getRoot()
      .listMeshes()
      .flatMap((m) => m.listPrimitives())
      .reduce(
        (k, p) => k + (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3,
        0,
      ),
    kB: Math.round(fs.statSync(path.join(REPO, "public", file)).size / 1024),
  };
  report.push(`${id}: ${drop.size}/${pairs.length}`);
}
fs.writeFileSync(path.join(MODELS, `models.${revision}.json`), JSON.stringify(out));
console.log(report.join("  "));
console.log(
  `${mended} lifted halves put back (${kept} left lifted over a real overlap) of ${pairsAll} split pairs in ${report.length} models → models.${revision}.json`,
);
