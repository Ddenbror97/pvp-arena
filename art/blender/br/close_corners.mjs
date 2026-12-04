/**
 * Slots at the town kit's outside corners, closed (owner, 2026-11-30: "mini gap found at a new
 * building", a line of light down a brick corner in Millhaven).
 *
 * Where a wall's outer face steps (a bay, a pilaster, a plinth's return) the town kit's pieces
 * meet within a few centimetres instead of at a line: Millhaven's brewery's front face ends at
 * x = −4.96 and the side face it should meet runs at x = −4.99, so a 3 cm slot runs up the
 * corner and the room's light shows through it. The rooms' slit audit (towns/audit_slits.py)
 * looks for openings between a room and the outside; this one is outside to outside, through
 * the corner, and the coplanar faces lifted 1.5 cm apart (offset_coplanar.mjs) opened more.
 *
 * Here each LOD0 is cut level by level (every 10 cm) with the outside finishes only (brick,
 * siding, stucco …, `FINISH`), and wherever a face's end stops 0.4–4 cm short of another face
 * of the same finish, a strip in that finish closes the slot, from the end to the nearest point
 * of the other face, over the heights where the slot runs (both windings: no back face to show
 * through). The model is otherwise untouched; collision does not change (a few centimetres).
 *
 *   node art/blender/br/close_corners.mjs <manifest-in> <revision> [id …]
 *
 * Without ids: every town-kit design (towns/designs*.py, read from the manifest's ids). With ids,
 * those models (seams-v1: the building kit's, build_garrison.mjs and build_locations.mjs). Writes
 * <id>.<revision>.lod0.glb for each model it closed a slot on, and models.<revision>.json.
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize, flatten, join, meshopt, prune } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { modelFile } from "./model-files.mjs";

const REPO = process.cwd();
const MODELS = path.join(REPO, "public/fps/br/models");
const [manifestIn, revision, ...only] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!manifestIn || !revision) {
  console.error("usage: close_corners.mjs <manifest-in> <revision> [id …]");
  process.exit(1);
}
/**
 * The outside finishes (material names end in one): the town kit's, and the building kit's cast
 * concrete ("concrete", "yard": the Southern Military Base's buildings, owner 2026-12-04, "gap
 * military base", a line of light up the operations tower's corner).
 */
const FINISH =
  /-(brick|brickpale|siding|batten|stucco|rubble|stone|wood|metal|castconcrete|plaster|shingle|concrete|yard)$/;
/** The town kit's designs: their ids' prefixes. */
const TOWN = /^(ns|mh|cr|rw|nf|ls|la)-/;
/** A slot: an end this far from the other face (m). */
const SLOT = [0.004, 0.04];
/** Levels cut, and the step (m); a seam runs up at least MIN_RUN (m). */
const STEP = 0.1;
const MIN_RUN = 0.45;

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

/** The finishes' triangles in model space, per material, with their texture coordinates. */
function finishes(doc) {
  const out = new Map();
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const M = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const material = prim.getMaterial();
      if (!material || !FINISH.test(material.getName())) continue;
      const pos = prim.getAttribute("POSITION"),
        uv = prim.getAttribute("TEXCOORD_0"),
        col = prim.getAttribute("COLOR_0"),
        idx = prim.getIndices();
      const info = material.getBaseColorTextureInfo();
      const transform = info?.getExtension("KHR_texture_transform");
      const off = transform?.getOffset() ?? [0, 0],
        sc = transform?.getScale() ?? [1, 1];
      const P = (i) => {
        const e = pos.getElement(i, []);
        return [
          M[0] * e[0] + M[4] * e[1] + M[8] * e[2] + M[12],
          M[1] * e[0] + M[5] * e[1] + M[9] * e[2] + M[13],
          M[2] * e[0] + M[6] * e[1] + M[10] * e[2] + M[14],
        ];
      };
      const T = (i) => {
        if (!uv) return [0, 0];
        const e = uv.getElement(i, []);
        return [e[0] * sc[0] + off[0], e[1] * sc[1] + off[1]];
      };
      const list = out.get(material) ?? [];
      const n = idx ? idx.getCount() : pos.getCount();
      for (let t = 0; t < n; t += 3) {
        const c = [0, 1, 2].map((k) => (idx ? idx.getScalar(t + k) : t + k));
        list.push({ v: c.map(P), uv: c.map(T), col: col ? col.getElement(c[0], []) : null });
      }
      out.set(material, list);
    }
  }
  return out;
}

/** The faces' lines at height h: [x0, z0, x1, z1, triangle]. */
function cut(tris, h) {
  const segs = [];
  for (const tri of tris) {
    const pts = [];
    for (let k = 0; k < 3; k++) {
      const a = tri.v[k],
        b = tri.v[(k + 1) % 3];
      if ((a[1] - h) * (b[1] - h) < 0) {
        const s = (h - a[1]) / (b[1] - a[1]);
        pts.push([a[0] + s * (b[0] - a[0]), a[2] + s * (b[2] - a[2])]);
      }
    }
    if (pts.length === 2 && Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]) > 0.02)
      segs.push([pts[0][0], pts[0][1], pts[1][0], pts[1][1], tri]);
  }
  return segs;
}
const closest = (px, pz, s) => {
  const dx = s[2] - s[0],
    dz = s[3] - s[1];
  const t = Math.max(0, Math.min(1, ((px - s[0]) * dx + (pz - s[1]) * dz) / (dx * dx + dz * dz)));
  return [s[0] + t * dx, s[1] + t * dz];
};

/** The slots of one finish: per end (rounded to the cm), the gap's two ends and its heights. */
function slots(tris) {
  let y0 = Infinity,
    y1 = -Infinity;
  for (const t of tris) for (const v of t.v) ((y0 = Math.min(y0, v[1])), (y1 = Math.max(y1, v[1])));
  const found = new Map();
  for (let h = y0 + STEP / 2; h < y1; h += STEP) {
    const segs = cut(tris, h);
    const ends = segs.flatMap((s, i) => [
      [s[0], s[1], i],
      [s[2], s[3], i],
    ]);
    for (const [px, pz, i] of ends) {
      // Met by another face's end (or its own continuation): no slot.
      if (ends.some(([qx, qz, j]) => j !== i && Math.hypot(qx - px, qz - pz) < 0.003)) continue;
      let best = Infinity,
        at = null;
      for (let j = 0; j < segs.length; j++) {
        if (j === i) continue;
        const q = closest(px, pz, segs[j]);
        const d = Math.hypot(q[0] - px, q[1] - pz);
        if (d < best) ((best = d), (at = [q, segs[j]]));
      }
      if (!(best > SLOT[0] && best < SLOT[1])) continue;
      const key = `${Math.round(px * 100)},${Math.round(pz * 100)},${Math.round(at[0][0] * 100)},${Math.round(at[0][1] * 100)}`;
      const slot = found.get(key) ?? { p: [px, pz], q: at[0], tri: segs[i][4], y: [h, h] };
      slot.y[0] = Math.min(slot.y[0], h);
      slot.y[1] = Math.max(slot.y[1], h);
      found.set(key, slot);
    }
  }
  // Up a wall only (a slot found at one level is the edge of a slab or a sill, not a seam),
  // and one strip a seam (the levels' cuts land a few millimetres apart).
  const seams = [];
  for (const sl of found.values()) {
    if (sl.y[1] - sl.y[0] < MIN_RUN) continue;
    // (Two face ends a slot apart each see the other: one strip for both.)
    const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.015;
    const same = seams.find(
      (o) => (near(o.p, sl.p) && near(o.q, sl.q)) || (near(o.p, sl.q) && near(o.q, sl.p)),
    );
    if (same) {
      same.y[0] = Math.min(same.y[0], sl.y[0]);
      same.y[1] = Math.max(same.y[1], sl.y[1]);
    } else seams.push(sl);
  }
  return seams;
}

/** A triangle's texture coordinates carried on to a point near its plane (affine). */
function mapped(tri, x) {
  const [v0, v1, v2] = tri.v;
  const e1 = [v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]],
    e2 = [v2[0] - v0[0], v2[1] - v0[1], v2[2] - v0[2]],
    d = [x[0] - v0[0], x[1] - v0[1], x[2] - v0[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const a11 = dot(e1, e1),
    a12 = dot(e1, e2),
    a22 = dot(e2, e2),
    b1 = dot(d, e1),
    b2 = dot(d, e2);
  const det = a11 * a22 - a12 * a12 || 1e-12;
  const s = (b1 * a22 - b2 * a12) / det,
    t = (b2 * a11 - b1 * a12) / det;
  const [u0, u1, u2] = tri.uv;
  return [
    u0[0] + s * (u1[0] - u0[0]) + t * (u2[0] - u0[0]),
    u0[1] + s * (u1[1] - u0[1]) + t * (u2[1] - u0[1]),
  ];
}

const manifest = JSON.parse(fs.readFileSync(path.join(MODELS, manifestIn), "utf8"));
const out = structuredClone(manifest);
const ids = only.length ? only : Object.keys(manifest.models).filter((id) => TOWN.test(id));
let total = 0;
const report = [];
for (const id of ids) {
  const lod = manifest.models[id].lods[0];
  const doc = await io.read(modelFile(lod.file));
  const root = doc.getRoot();
  const buffer = root.listBuffers()[0];
  const mesh = doc.createMesh(`${id}-corners`);
  let n = 0;
  for (const [material, tris] of finishes(doc)) {
    const found = slots(tris);
    if (!found.length) continue;
    const position = [],
      normal = [],
      uv = [],
      colour = [],
      index = [];
    for (const s of found) {
      // Over the cut's step on either side of the levels it was found at.
      const lo = s.y[0] - STEP / 2,
        hi = s.y[1] + STEP / 2;
      const [px, pz] = s.p,
        [qx, qz] = s.q;
      const dx = qx - px,
        dz = qz - pz,
        l = Math.hypot(dx, dz);
      // Facing out of the building (away from the model's middle): the slot is seen from
      // outside. One side: a strip is a few centimetres and is never seen edge on.
      let nx = -dz / l,
        nz = dx / l;
      if (nx * (px + qx) + nz * (pz + qz) < 0) ((nx = -nx), (nz = -nz));
      // The texture as the face it continues lays it (its triangle's mapping carried on).
      const corners = [
        [px, lo, pz],
        [qx, lo, qz],
        [qx, hi, qz],
        [px, hi, pz],
      ];
      const tex = corners.flatMap((c) => mapped(s.tri, c));
      const b = position.length / 3;
      position.push(...corners.flat());
      for (let k = 0; k < 4; k++) normal.push(nx, 0, nz);
      uv.push(...tex);
      // (The face's own vertex colour, so the strip joins its part: one draw.)
      for (let k = 0; k < 4; k++) colour.push(...(s.tri.col ?? [1, 1, 1, 1]));
      // (Wound to face along the normal: the triangle p, q, q above faces (−dz, 0, dx).)
      const along = dx * nz - dz * nx;
      if (along > 0) index.push(b, b + 1, b + 2, b, b + 2, b + 3);
      else index.push(b, b + 2, b + 1, b, b + 3, b + 2);
      n++;
    }
    const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer);
    const prim = doc
      .createPrimitive()
      .setMaterial(material)
      .setAttribute("POSITION", acc("VEC3", new Float32Array(position)))
      .setAttribute("NORMAL", acc("VEC3", new Float32Array(normal)))
      .setIndices(acc("SCALAR", new Uint32Array(index)));
    if (tris[0].col)
      prim.setAttribute(
        "COLOR_0",
        acc(tris[0].col.length === 4 ? "VEC4" : "VEC3", new Float32Array(colour)),
      );
    if (material.getBaseColorTexture()) {
      // (Written as the material reads them: back through its texture transform, if any.)
      const tr = material.getBaseColorTextureInfo()?.getExtension("KHR_texture_transform");
      const off = tr?.getOffset() ?? [0, 0],
        sc = tr?.getScale() ?? [1, 1];
      const raw = uv.map((x, i) => (x - off[i % 2]) / sc[i % 2]);
      prim.setAttribute("TEXCOORD_0", acc("VEC2", new Float32Array(raw)));
    }
    mesh.addPrimitive(prim);
  }
  if (!n) continue;
  root.listScenes()[0].addChild(doc.createNode(`${id}-corners`).setMesh(mesh));
  const draws =
    root.listMeshes().reduce((k, m) => k + m.listPrimitives().length, 0) -
    mesh.listPrimitives().length;
  // Into the model's own parts of the same finish: no draw call added.
  await doc.transform(
    dequantize(),
    flatten(),
    join({ keepNamed: false }),
    prune({ keepAttributes: true }),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  );
  const after = root.listMeshes().reduce((k, m) => k + m.listPrimitives().length, 0);
  if (after > draws) console.warn(`${id}: ${after - draws} more parts (strips not joined)`);
  const file = `/fps/br/models/${id}.${revision}.lod0.glb`;
  await io.write(path.join(REPO, "public", file), doc);
  out.models[id].lods[0] = {
    ...lod,
    file,
    tris: lod.tris + n * 2,
    kB: Math.round(fs.statSync(path.join(REPO, "public", file)).size / 1024),
  };
  total += n;
  report.push(`${id}: ${n}`);
  if (process.env.SLOTS)
    for (const [m, tris] of finishes(await io.read(modelFile(lod.file))))
      for (const sl of slots(tris))
        console.log(
          m.getName(),
          sl.p.map((x) => x.toFixed(2)).join(","),
          "→",
          sl.q.map((x) => x.toFixed(2)).join(","),
          "gap",
          Math.hypot(sl.q[0] - sl.p[0], sl.q[1] - sl.p[1]).toFixed(3),
          "y",
          sl.y.map((x) => x.toFixed(1)).join("–"),
        );
}
fs.writeFileSync(path.join(MODELS, `models.${revision}.json`), JSON.stringify(out));
console.log(report.join("  "));
console.log(`${total} slots closed in ${report.length} models → models.${revision}.json`);
