/**
 * Bayview's houses closed where they were left open (owner, 2026-12-04: "fix those gaps in
 * bayview", two pictures):
 *
 *  - Doorways: the outside doors of the coastal kit's houses (build_coast.mjs: the villas, the
 *    town houses, the marina apartments, the beach club) had a sill, a head and the frame's
 *    trim, but no jambs: through the wall's thickness, either side of the opening, nothing
 *    was drawn, and a dark slit ran up beside the door into the wall's hollow. Each jamb is a
 *    face now, from the sill to the head, across the wall, in the head's colour.
 *  - Roof slabs: the slab over the stair head on the roof terrace (and any such box of the
 *    concrete) had its top and its four edges but no underside. It stands out past its walls,
 *    so from the terrace the overhang showed the sky through it, a bright line between the
 *    walls and the slab. Its underside is drawn now, its texture laid as on its top.
 *
 * The near LOD only (the middle LOD has no rooms, its doors and slab closed). Writes
 * public/fps/br/models/<id>.<TAG>.lod0.glb from the manifest given (default the live one) and
 * a manifest with those files as models.<TAG>.json.
 *
 *   TAG=jambs-v1 node art/blender/br/close_bay_gaps.mjs [models.<rev>.json]
 */
import fs from "node:fs";
import path from "node:path";
import { attribute, readGlb, writeGlb } from "./glb-lite.mjs";

const REPO = process.cwd();
const TAG = process.env.TAG ?? "jambs-v1";
const MODELS = path.join(REPO, "public/fps/br/models");
const from = process.argv[2] ?? "models.tjunc-v1.json";
const manifest = JSON.parse(fs.readFileSync(path.join(MODELS, from), "utf8"));
const IDS = [
  "bay-villa-white",
  "bay-villa-cream",
  "bay-townhouse-pink",
  "bay-townhouse-yellow",
  "bay-apartments",
  "bay-beach-club",
];
const EPS = 0.006;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** A primitive's data as plain arrays in the model's frame (metres), and back. */
function load(glb, p, node) {
  const t = node.translation ?? [0, 0, 0];
  const s = node.scale ?? [1, 1, 1];
  const a = {};
  for (const [name, index] of Object.entries(p.attributes)) {
    const acc = glb.json.accessors[index];
    a[name] = {
      type: acc.type,
      values: attribute(glb, index),
      colour: name.startsWith("COLOR"),
    };
  }
  // Colours as RGBA.
  if (a.COLOR_0 && a.COLOR_0.type === "VEC3") {
    const v = a.COLOR_0.values;
    const out = [];
    for (let i = 0; i < v.length / 3; i++) out.push(v[i * 3], v[i * 3 + 1], v[i * 3 + 2], 1);
    a.COLOR_0 = { type: "VEC4", values: out, colour: true };
  }
  const pos = a.POSITION.values;
  const world = (i) => [0, 1, 2].map((k) => pos[i * 3 + k] * s[k] + t[k]);
  const local = (q) => [0, 1, 2].map((k) => (q[k] - t[k]) / s[k]);
  return { a, indices: attribute(glb, p.indices), world, local };
}

/** Triangles of a primitive: corners (model frame) and unit normal. */
function triangles(d) {
  const out = [];
  for (let k = 0; k < d.indices.length; k += 3) {
    const ids = [d.indices[k], d.indices[k + 1], d.indices[k + 2]];
    const v = ids.map(d.world);
    const n = cross(sub(v[1], v[0]), sub(v[2], v[0]));
    const l = Math.hypot(...n) || 1;
    out.push({ ids, v, n: n.map((x) => x / l), area: l / 2 });
  }
  return out;
}

/** Add a quad (four corners in order round it) facing `normal`, attributes from `like`. */
function quad(d, corners, normal, like, uvAt) {
  const base = d.a.POSITION.values.length / 3;
  for (const c of corners) {
    d.a.POSITION.values.push(...d.local(c));
    d.a.NORMAL.values.push(...normal);
    if (d.a.COLOR_0) d.a.COLOR_0.values.push(...like.colour);
    if (d.a.TEXCOORD_0) d.a.TEXCOORD_0.values.push(...(uvAt ? uvAt(c) : like.uv));
    for (const [name, attr] of Object.entries(d.a))
      if (!["POSITION", "NORMAL", "COLOR_0", "TEXCOORD_0"].includes(name))
        throw new Error(`attribute ${name} not handled`);
  }
  const n = cross(sub(corners[1], corners[0]), sub(corners[2], corners[0]));
  const order = dot(n, normal) > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
  d.indices.push(...order.map((o) => base + o));
}

const vertexLike = (d, i) => ({
  colour: d.a.COLOR_0 ? d.a.COLOR_0.values.slice(i * 4, i * 4 + 4) : null,
  uv: d.a.TEXCOORD_0 ? d.a.TEXCOORD_0.values.slice(i * 2, i * 2 + 2) : null,
});

/** The jambs of each outside door: faces across the wall's thickness, sill to head. */
function closeJambs(id, d, entrances) {
  const tris = triangles(d);
  let added = 0;
  for (const e of entrances) {
    const alongX = e.along === "x";
    const c = alongX ? e.x : e.z;
    const w = e.width / 2;
    // The head's underside: across the wall's thickness over the opening.
    const head = tris.filter(
      (t) =>
        t.n[1] < -0.99 &&
        t.v.every(
          (q) =>
            Math.abs(q[1] - e.y1) < 0.02 &&
            Math.abs((alongX ? q[0] : q[2]) - c) <= w + EPS &&
            Math.abs((alongX ? q[2] : q[0]) - (alongX ? e.z : e.x)) < 0.4,
        ),
    );
    if (!head.length) throw new Error(`${id}: no head over the door at ${c}`);
    const across = head.flatMap((t) => t.v.map((q) => (alongX ? q[2] : q[0])));
    const lo = Math.min(...across),
      hi = Math.max(...across);
    const like = vertexLike(d, head[0].ids[0]);
    for (const side of [-1, 1]) {
      const at = c + side * w;
      // Already there? (A face in the jamb's plane over most of it.)
      const there = tris.some(
        (t) =>
          Math.abs((alongX ? t.n[0] : t.n[2]) + side) < 0.01 &&
          t.v.every(
            (q) =>
              Math.abs((alongX ? q[0] : q[2]) - at) < EPS &&
              q[1] > e.y0 - EPS &&
              q[1] < e.y1 + EPS &&
              (alongX ? q[2] : q[0]) > lo - EPS &&
              (alongX ? q[2] : q[0]) < hi + EPS,
          ) &&
          t.area > 0.1,
      );
      if (there) continue;
      const P = (a, y) => (alongX ? [at, y, a] : [a, y, at]);
      const normal = alongX ? [-side, 0, 0] : [0, 0, -side];
      quad(d, [P(lo, e.y0), P(hi, e.y0), P(hi, e.y1), P(lo, e.y1)], normal, like);
      added++;
    }
  }
  return added;
}

/**
 * Undersides of boxes drawn without them: an upward face whose edges come down (faces of the
 * same material standing under its outline) to a level with no downward face under it.
 */
function closeUndersides(id, d, everything) {
  const tris = triangles(d);
  const ups = tris.filter((t) => t.n[1] > 0.99);
  // (A box's underside may be in another material: any downward face counts.)
  const downs = everything.filter((t) => t.n[1] < -0.99);
  const sides = tris.filter((t) => Math.abs(t.n[1]) < 0.01);
  // Upward faces gathered into rectangles: by level, merged where they share an edge's span.
  const rects = [];
  for (const t of ups) {
    const xs = t.v.map((q) => q[0]),
      zs = t.v.map((q) => q[2]);
    const r = {
      y: t.v[0][1],
      x0: Math.min(...xs),
      x1: Math.max(...xs),
      z0: Math.min(...zs),
      z1: Math.max(...zs),
      tris: [t],
    };
    const same = rects.find(
      (o) =>
        Math.abs(o.y - r.y) < EPS &&
        Math.abs(o.x0 - r.x0) < EPS &&
        Math.abs(o.x1 - r.x1) < EPS &&
        Math.abs(o.z0 - r.z0) < EPS &&
        Math.abs(o.z1 - r.z1) < EPS,
    );
    if (same) same.tris.push(t);
    else rects.push(r);
  }
  let added = 0;
  for (const r of rects) {
    const area = (r.x1 - r.x0) * (r.z1 - r.z0);
    const covered = r.tris.reduce((s, t) => s + t.area, 0);
    if (area < 0.5 || Math.abs(covered - area) > 0.02 * area) continue; // a whole rectangle
    // Its edges: upright faces of this material along the outline, from its level down.
    const edge = (t) =>
      t.v.some((q) => Math.abs(q[1] - r.y) < EPS) &&
      t.v.every(
        (q) =>
          q[1] <= r.y + EPS &&
          q[0] > r.x0 - EPS &&
          q[0] < r.x1 + EPS &&
          q[2] > r.z0 - EPS &&
          q[2] < r.z1 + EPS &&
          (Math.abs(q[0] - r.x0) < EPS ||
            Math.abs(q[0] - r.x1) < EPS ||
            Math.abs(q[2] - r.z0) < EPS ||
            Math.abs(q[2] - r.z1) < EPS),
      );
    const rim = sides.filter(edge);
    if (rim.length < 8) continue; // four edges, two triangles each
    const bottom = Math.min(...rim.flatMap((t) => t.v.map((q) => q[1])));
    if (r.y - bottom > 0.5 || r.y - bottom < 0.05) continue; // a slab, not a wall
    // All four edges down to the same level.
    const levels = new Set(rim.flatMap((t) => t.v.map((q) => q[1].toFixed(2))));
    if (levels.size !== 2) continue;
    // What of it the downward faces near that level already cover (in 5 cm cells): the rest
    // is drawn, a strip at a time. (Coplanar with a face facing the same way would flicker.)
    const CELL = 0.05;
    const nx = Math.max(1, Math.round((r.x1 - r.x0) / CELL)),
      nz = Math.max(1, Math.round((r.z1 - r.z0) / CELL));
    const sx = (r.x1 - r.x0) / nx,
      sz = (r.z1 - r.z0) / nz;
    const near = downs.filter((t) =>
      t.v.every((q) => q[1] > bottom - 0.03 && q[1] < bottom + 0.03),
    );
    const inside = (t, px, pz) => {
      const [a, b, c] = t.v;
      const s1 = (b[0] - a[0]) * (pz - a[2]) - (b[2] - a[2]) * (px - a[0]);
      const s2 = (c[0] - b[0]) * (pz - b[2]) - (c[2] - b[2]) * (px - b[0]);
      const s3 = (a[0] - c[0]) * (pz - c[2]) - (a[2] - c[2]) * (px - c[0]);
      return (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
    };
    const open = [];
    for (let i = 0; i < nx; i++)
      for (let k = 0; k < nz; k++) {
        const px = r.x0 + (i + 0.5) * sx,
          pz = r.z0 + (k + 0.5) * sz;
        if (!near.some((t) => inside(t, px, pz))) open.push([i, k]);
      }
    if (!open.length) continue;
    const isOpen = new Set(open.map(([i, k]) => i * 100000 + k));
    // Strips: along x per row of cells, then rows with the same span merged.
    const strips = [];
    for (let k = 0; k < nz; k++)
      for (let i = 0; i < nx; i++) {
        if (!isOpen.has(i * 100000 + k)) continue;
        let j = i;
        while (j + 1 < nx && isOpen.has((j + 1) * 100000 + k)) j++;
        const prev = strips.find((q) => q.i0 === i && q.i1 === j && q.k1 === k - 1);
        if (prev) prev.k1 = k;
        else strips.push({ i0: i, i1: j, k0: k, k1: k });
        i = j;
      }
    // The texture laid as on the top: the top's (x, z) → uv, from one of its triangles.
    const t = r.tris[0];
    let uvAt = null;
    if (d.a.TEXCOORD_0) {
      const uv = t.ids.map((i) => d.a.TEXCOORD_0.values.slice(i * 2, i * 2 + 2));
      const [p0, p1, p2] = t.v;
      const det = (p1[0] - p0[0]) * (p2[2] - p0[2]) - (p2[0] - p0[0]) * (p1[2] - p0[2]);
      uvAt = (q) => {
        const a = ((q[0] - p0[0]) * (p2[2] - p0[2]) - (p2[0] - p0[0]) * (q[2] - p0[2])) / det;
        const b = ((p1[0] - p0[0]) * (q[2] - p0[2]) - (q[0] - p0[0]) * (p1[2] - p0[2])) / det;
        return [0, 1].map((k) => uv[0][k] + a * (uv[1][k] - uv[0][k]) + b * (uv[2][k] - uv[0][k]));
      };
    }
    for (const q of strips) {
      const x0 = r.x0 + q.i0 * sx,
        x1 = r.x0 + (q.i1 + 1) * sx,
        z0 = r.z0 + q.k0 * sz,
        z1 = r.z0 + (q.k1 + 1) * sz;
      quad(
        d,
        [
          [x0, bottom, z0],
          [x1, bottom, z0],
          [x1, bottom, z1],
          [x0, bottom, z1],
        ],
        [0, -1, 0],
        vertexLike(d, rim[0].ids[0]),
        uvAt,
      );
    }
    added++;
    console.log(
      `  ${id}: underside at ${bottom.toFixed(2)} m under ${[r.x0, r.x1, r.z0, r.z1].map((v) => v.toFixed(2))}:`,
      `${open.length} of ${nx * nz} cells open, ${strips.length} strips`,
    );
  }
  return added;
}

const tris = (d) => d.indices.length / 3;
for (const id of IDS) {
  const entry = manifest.models[id];
  const lod = entry.lods[0];
  const glb = readGlb(path.join(REPO, "public", lod.file));
  const node = glb.json.nodes.find((n) => n.mesh !== undefined);
  if (glb.json.nodes.filter((n) => n.mesh !== undefined).length !== 1)
    throw new Error(`${id}: one mesh node expected`);
  const entrances = JSON.parse(
    fs.readFileSync(path.join(REPO, `art/br/procedural/${id}.entrances.json`), "utf8"),
  );
  const changed = new Map();
  const loaded = glb.json.meshes[node.mesh].primitives.map((p) => load(glb, p, node));
  const everything = loaded.flatMap(triangles);
  let jambs = 0,
    undersides = 0,
    total = 0;
  for (const [pi, p] of glb.json.meshes[node.mesh].primitives.entries()) {
    const name = glb.json.materials[p.material].name;
    const d = loaded[pi];
    const before = tris(d);
    if (name.endsWith("-paint")) jambs += closeJambs(id, d, entrances);
    if (name.endsWith("-concrete")) undersides += closeUndersides(id, d, everything);
    if (tris(d) !== before) changed.set(p, { attributes: d.a, indices: d.indices });
    total += tris(d);
  }
  const file = lod.file.replace(/\.[^./]+\.lod0\.glb$|\.lod0\.glb$/, `.${TAG}.lod0.glb`);
  writeGlb(path.join(REPO, "public", file), glb, changed);
  const kB = Math.round(fs.statSync(path.join(REPO, "public", file)).size / 1024);
  console.log(`${id}: ${jambs} jambs, ${undersides} undersides, ${lod.tris} → ${total} triangles`);
  entry.lods[0] = { ...lod, file, tris: total, kB };
}
manifest.worldRevision = TAG;
fs.writeFileSync(path.join(MODELS, `models.${TAG}.json`), JSON.stringify(manifest));
