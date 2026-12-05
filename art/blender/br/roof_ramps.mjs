/**
 * Pitched roofs that collide as their drawn slope (owner, 2026-12-04: "fix roof", after the
 * final collision sweep: "sloped roofs are built as little steps, so walking on them is
 * jumpy"). The older models' collision was voxelised from their meshes at 30 cm, so a roof's
 * slope stood as a staircase of 0.3 m boxes: on it the feet rose 0.3 m every other tick (0, 0.3,
 * 0, 0.3), and down it the body left the roof between two steps.
 *
 * Per model: the near LOD's sloped faces (opaque, 15°–55°, over 2 m up, together over 2 m² a
 * plane) are gathered into planes; the plane's own triangles bound it (a hip's triangles, an
 * annex's trapezoid). Each plane becomes slices along its slope, each rising RISE, its top on
 * the plane at the slice's middle, THICK deep, and across as wide as the plane's triangles are
 * in that band (spans closer than GAP, or with a higher plane over the gap, are one; spans
 * narrower than a body, NARROW, are left out: a buttress's top). Then every box that stands up
 * into a ramped plane over it (its top above the plane's lowest point over it, but no more than a
 * chimney's PROTRUDE above its highest) is cut down to that lowest point, split first where only
 * a part of it is under the plane (a quonset's crown, a hip roof's lowest course run out as one
 * slab). Walls, gables and floors under the roof stay; chimneys and vents over it stay.
 *
 * Only roofs: a plane must stand over ground the model covers (2 m up) and slope along x or z.
 * Writes a patch_collision.mjs spec on stdout. Check with the map audit (new-buildings sweep:
 * jolts and treads).
 *
 *   node art/blender/br/roof_ramps.mjs <base> <version> id[,id…] > art/br/collision-patch-<v>.json
 */
import fs from "node:fs";
import path from "node:path";
import { attribute, readGlb } from "./glb-lite.mjs";

const [base, version, list] = process.argv.slice(2);
if (!list) throw new Error("usage: roof_ramps.mjs <base> <version> id[,id…]");
// 10 cm a slice: every placement of a model holds its boxes in the server's baked island, and
// 5 cm slices took the BR room over its memory budget (tests/br-worker-memory.test.ts).
const RISE = 0.1,
  THICK = 0.35,
  /** Spans of one plane closer than this across are one slice (no body falls through it). */
  GAP = 0.5,
  NARROW = 0.6;
const MIN_UP = 2,
  MIN_AREA = 2;
const SEE =
  /glass|window|pane|water|leaf|leaves|foliage|grass|curtain|net\b|rope|cable|wire|fence|decal|shadow/i;
const dir = "public/fps/br/models";
const manifest = JSON.parse(fs.readFileSync(path.join(dir, `models.${base}.json`), "utf8"));
const collision = JSON.parse(fs.readFileSync(path.join(dir, `collision.${base}.json`), "utf8"));
const r3 = (v) => Math.round(v * 1000) / 1000;

/** The near LOD's triangles in the model's frame, opaque faces only. */
function triangles(file) {
  const g = readGlb(path.join("public", file));
  const j = g.json;
  const out = [];
  // Node transforms: translation and uniform scale (the published files have no rotation).
  for (const n of j.nodes) {
    if (n.mesh === undefined) continue;
    if (n.rotation && Math.abs(n.rotation[3]) < 0.9999) throw new Error(`${file}: rotated node`);
    const t = n.translation ?? [0, 0, 0],
      s = n.scale ?? [1, 1, 1];
    for (const p of j.meshes[n.mesh].primitives) {
      if ((p.mode ?? 4) !== 4) continue;
      const m = j.materials?.[p.material];
      if (m && (m.alphaMode ?? "OPAQUE") !== "OPAQUE") continue;
      if (SEE.test(m?.name ?? "")) continue;
      const pos = attribute(g, p.attributes.POSITION);
      const idx = p.indices !== undefined ? attribute(g, p.indices) : null;
      const count = idx ? idx.length : pos.length / 3;
      const P = (i) => [0, 1, 2].map((a) => pos[i * 3 + a] * s[a] + t[a]);
      for (let k = 0; k + 2 < count; k += 3)
        out.push([P(idx ? idx[k] : k), P(idx ? idx[k + 1] : k + 1), P(idx ? idx[k + 2] : k + 2)]);
    }
  }
  return out;
}

/** Sloped planes: along x or z, normal up 15°–55° off vertical-up… (y between cos50 and cos15). */
function planesOf(tris) {
  const planes = [];
  for (const v of tris) {
    const e1 = [0, 1, 2].map((a) => v[1][a] - v[0][a]),
      e2 = [0, 1, 2].map((a) => v[2][a] - v[0][a]);
    const n = [
      e1[1] * e2[2] - e1[2] * e2[1],
      e1[2] * e2[0] - e1[0] * e2[2],
      e1[0] * e2[1] - e1[1] * e2[0],
    ];
    const L = Math.hypot(...n);
    if (L < 1e-6) continue;
    const u = n.map((x) => x / L);
    if (u[1] < Math.cos((55 * Math.PI) / 180) || u[1] > Math.cos((15 * Math.PI) / 180)) continue;
    if (Math.min(v[0][1], v[1][1], v[2][1]) < MIN_UP) continue;
    // Along x (the slope rises along x) or along z.
    const axis = Math.abs(u[2]) < 0.05 ? 0 : Math.abs(u[0]) < 0.05 ? 2 : -1;
    if (axis < 0) continue;
    // Height on the plane: y = a + b * (coordinate along the axis).
    const b = -u[axis] / u[1];
    const a = v[0][1] - b * v[0][axis];
    let pl = planes.find(
      (q) => q.axis === axis && Math.abs(q.b - b) < 0.03 && Math.abs(q.a - a) < 0.08,
    );
    if (!pl) planes.push((pl = { axis, a, b, tris: [], area: 0 }));
    pl.tris.push(v);
    pl.area += L / 2;
  }
  return planes.filter((p) => p.area >= MIN_AREA);
}

/**
 * The cross-axis spans of a plane's triangles within a band [s0, s1] along its axis, in plan:
 * each triangle's, merged where they touch (a plane's triangles far apart across the roof, a
 * sagging barn's facets, give one slice each, not one across the gap between them).
 */
function crossSpans(pl, s0, s1, others = []) {
  const c = 2 - pl.axis;
  const spans = [];
  for (const t of pl.tris) {
    let lo = Infinity,
      hi = -Infinity;
    // Clip the triangle (in plan: along-axis s, cross c) to s0 <= s <= s1.
    let poly = t.map((p) => [p[pl.axis], p[c]]);
    for (const [lim, keepAbove] of [
      [s0, true],
      [s1, false],
    ]) {
      const out = [];
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i],
          q = poly[(i + 1) % poly.length];
        const pin = keepAbove ? p[0] >= lim : p[0] <= lim,
          qin = keepAbove ? q[0] >= lim : q[0] <= lim;
        if (pin) out.push(p);
        if (pin !== qin) {
          const f = (lim - p[0]) / (q[0] - p[0]);
          out.push([lim, p[1] + (q[1] - p[1]) * f]);
        }
      }
      poly = out;
      if (!poly.length) break;
    }
    for (const p of poly) {
      lo = Math.min(lo, p[1]);
      hi = Math.max(hi, p[1]);
    }
    if (hi > lo) spans.push([lo, hi]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const sp of spans) {
    const last = merged[merged.length - 1];
    // (Or wider, where another roof plane stands over the gap, higher: a rib, a ridge's cap. A
    // lower one would be stood on through this slice.)
    const mid = last ? (last[1] + sp[0]) / 2 : 0,
      sm = (s0 + s1) / 2;
    const covered =
      last &&
      others.some(
        (q) =>
          q !== pl &&
          (pl.axis === 0 ? under(q, sm, mid) : under(q, mid, sm)) &&
          q.a + q.b * (q.axis === pl.axis ? sm : mid) >= pl.a + pl.b * sm - 0.02,
      );
    if (last && (sp[0] <= last[1] + GAP || covered)) last[1] = Math.max(last[1], sp[1]);
    else merged.push(sp.slice());
  }
  // (Narrower than a body: a buttress's sloped top, a ridge's cap. Left as it was.)
  return merged.filter((sp) => sp[1] - sp[0] >= NARROW);
}

/** Whether (x, z) lies under any of the plane's triangles in plan. */
function under(pl, x, z) {
  for (const t of pl.tris) {
    const [A, B, C] = t;
    const s1 = (B[0] - A[0]) * (z - A[2]) - (B[2] - A[2]) * (x - A[0]);
    const s2 = (C[0] - B[0]) * (z - B[2]) - (C[2] - B[2]) * (x - B[0]);
    const s3 = (A[0] - C[0]) * (z - C[2]) - (A[2] - C[2]) * (x - C[0]);
    if ((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0)) return true;
  }
  return false;
}

const spec = { base, version, revision: version, models: {} };
for (const id of list.split(",")) {
  const e = manifest.models[id];
  const boxes = collision.models[id];
  if (!e || !boxes) throw new Error(`${id}: not in the manifest or the collision`);
  const planes = planesOf(triangles(e.lods[0].file));
  // The plane's height over a box's run along its axis (clamped to the plane's own run).
  for (const pl of planes) {
    const ss = pl.tris.flat().map((p) => p[pl.axis]);
    pl.s0 = Math.min(...ss);
    pl.s1 = Math.max(...ss);
  }
  const over = (pl, b) => {
    const lo = Math.max(pl.s0, Math.min(pl.s1, b[pl.axis])),
      hi = Math.max(pl.s0, Math.min(pl.s1, b[3 + pl.axis]));
    const y0 = pl.a + pl.b * lo,
      y1 = pl.a + pl.b * hi;
    return [Math.min(y0, y1), Math.max(y0, y1)];
  };
  const edits = [];
  const used = new Set();
  let slices = 0;
  const ramps = [];
  for (const pl of planes) {
    const c = 2 - pl.axis;
    const run = RISE / Math.max(Math.abs(pl.b), 1e-3);
    const n = Math.max(1, Math.ceil((pl.s1 - pl.s0) / run));
    const ramp = [];
    for (let k = 0; k < n; k++) {
      const a0 = pl.s0 + ((pl.s1 - pl.s0) * k) / n,
        a1 = pl.s0 + ((pl.s1 - pl.s0) * (k + 1)) / n;
      const top = pl.a + (pl.b * (a0 + a1)) / 2;
      for (const span of crossSpans(pl, a0, a1, planes)) {
        const box = [0, 0, 0, 0, 0, 0];
        box[pl.axis] = r3(a0);
        box[3 + pl.axis] = r3(a1);
        box[c] = r3(span[0]);
        box[3 + c] = r3(span[1]);
        box[1] = r3(top - THICK);
        box[4] = r3(top);
        ramp.push(box);
      }
    }
    if (!ramp.length) continue;
    slices += ramp.length;
    used.add(pl);
    const deg = ((Math.atan(Math.abs(pl.b)) * 180) / Math.PI).toFixed(0);
    ramps.push({
      add: ramp,
      why: `roof ramp: the ${deg}° plane along ${pl.axis ? "z" : "x"} as drawn, ${RISE * 100} cm a slice`,
    });
  }
  // Every box whose middle is under a roof plane and whose top stands up into the roof (above
  // the plane's lowest point over it, but no more than a chimney's PROTRUDE above its highest)
  // is cut down to the plane's lowest point over it: the voxel steps go, walls, gables and
  // floors under them stay. The topmost plane over the box decides (a dormer over the roof).
  const PROTRUDE = 0.45;
  for (const pl of used) {
    const cs = pl.tris.flat().map((p) => p[2 - pl.axis]);
    pl.c0 = Math.min(...cs);
    pl.c1 = Math.max(...cs);
  }
  /** A box's pieces once cut to the roof planes over it (itself when none stands in one). */
  const cutDown = (b, depth = 0) => {
    const mx = (b[0] + b[3]) / 2,
      mz = (b[2] + b[5]) / 2;
    let top = null;
    for (const pl of used) {
      if (!under(pl, mx, mz)) continue;
      const h = over(pl, b);
      if (!top || h[0] > top.h[0]) top = { pl, h };
    }
    if (top) {
      // (A plane left as it was stands higher over it: the box is that one's.)
      if (
        planes.some((pl) => !used.has(pl) && under(pl, mx, mz) && over(pl, b)[1] > top.h[1] + 0.1)
      )
        return [b];
      const [lo, hi] = top.h;
      if (b[4] <= lo + 0.02 || b[4] > hi + PROTRUDE) return [b];
      if (b[1] > hi + 0.05) return [b]; // Wholly over the roof (a vent, a ridge cap): kept.
      const nb = b.slice();
      nb[4] = r3(lo - 0.005);
      return nb[4] - nb[1] < 0.04 ? [] : [nb];
    }
    if (depth > 6) return [b];
    // Its middle under no plane, but a part of it in one (a quonset's flat crown over the first
    // facet either side, a hip roof's lowest course run out under its eaves as one slab): split
    // where the plane's run and breadth begin and end, and each piece cut down in turn.
    for (const pl of used) {
      const A = pl.axis,
        C = 2 - pl.axis;
      const s0 = Math.max(b[A], pl.s0),
        s1 = Math.min(b[3 + A], pl.s1),
        c0 = Math.max(b[C], pl.c0),
        c1 = Math.min(b[3 + C], pl.c1);
      if (s1 - s0 < 0.05 || c1 - c0 < 0.05) continue;
      const lo = Math.min(pl.a + pl.b * s0, pl.a + pl.b * s1),
        hi = Math.max(pl.a + pl.b * s0, pl.a + pl.b * s1);
      if (!(b[4] > lo + 0.02 && b[4] <= hi + PROTRUDE && b[1] < hi)) continue;
      const cuts = (k, from, to) => [
        b[k],
        ...[from, to].filter((v) => v > b[k] + 0.001 && v < b[3 + k] - 0.001),
        b[3 + k],
      ];
      const sa = cuts(A, s0, s1),
        ca = cuts(C, c0, c1);
      if (sa.length === 2 && ca.length === 2) continue;
      const out = [];
      for (let i = 0; i + 1 < sa.length; i++)
        for (let j = 0; j + 1 < ca.length; j++) {
          const q = b.slice();
          q[A] = r3(sa[i]);
          q[3 + A] = r3(sa[i + 1]);
          q[C] = r3(ca[j]);
          q[3 + C] = r3(ca[j + 1]);
          out.push(...cutDown(q, depth + 1));
        }
      return out;
    }
    return [b];
  };
  let cut = 0,
    gone = 0;
  for (const b of boxes) {
    const pieces = cutDown(b);
    if (pieces.length === 1 && pieces[0] === b) continue;
    if (!pieces.length) gone++;
    else cut++;
    edits.push({
      replace: b,
      with: pieces,
      why: pieces.length ? "(roof voxel cut down to the ramp)" : "(roof voxel, under the ramp now)",
    });
  }
  edits.push(...ramps);
  spec.models[id] = edits;
  console.error(
    `${id}: ${planes.length} roof planes, ${used.size} ramped, ${cut} voxels cut down, ${gone} gone, ${slices} slices`,
  );
}
process.stdout.write(JSON.stringify(spec, null, 1) + "\n");
