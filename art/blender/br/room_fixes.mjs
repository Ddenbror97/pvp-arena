/**
 * The 2026-11-30 room fixes carried into the published town-kit models (owner's screenshots:
 * "random block is blocking the stair", a cabin duplex's chimney stack standing in the upper
 * room at the head of its stair; "new building issue door and windows", a chalet's windows'
 * frames and shutters and its door's frame on solid stone). The designs are fixed at the source
 * (designs.chimney, designs.wainscot); the published near LODs went through later passes since
 * their build (offset_coplanar, glass_panes, close_corners), so the change is made on them here
 * rather than by building them again:
 *
 *  - chimneys: a stack inside a house of two or more storeys is cut away below its top slab
 *    (from the first floor up it stood in every upper room in the outside finish); its open foot
 *    is inside the slab. Its collision boxes (one, or the pieces the window clearance left) are
 *    cut alike.
 *  - wainscots: a stone or brick base course (4 cm proud of the wall) is cut open round the
 *    doors and windows of the wall it covers, with its reveals (the jambs' and the sill's and
 *    head's 4 cm faces) in its own finish. Near and middle LODs (the middle LOD's openings are
 *    dark panes, which the course hid). Collision unchanged (the course has none).
 *
 * The cuts come from the designs (art/blender/br/towns/room_fixes.py → art/br/towns/room-fixes.json).
 * Only the faces of the stack or course itself are cut: those of its finish lying on its own
 * faces (a wall of the same finish behind it is kept whole).
 *
 *   node art/blender/br/room_fixes.mjs <manifest-in> <collision-in> <revision>
 *
 * Writes <id>.<revision>.lod0.glb (and .lod1.glb) for each model changed, models.<revision>.json
 * and collision.<revision>.json (worldRevision <revision>).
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
const [manifestIn, collisionIn, revision] = process.argv.slice(2);
if (!revision) {
  console.error("usage: room_fixes.mjs <manifest-in> <collision-in> <revision>");
  process.exit(1);
}
const FIXES = JSON.parse(fs.readFileSync(path.join(REPO, "art/br/towns/room-fixes.json"), "utf8"));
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

/** A stack's faces: on its rectangle's sides, from the first floor to its top (or its foot). */
function cutChimney(doc, id, ch, log) {
  const p = primOf(doc, id, ch.m);
  if (!p) throw new Error(`${id}: no ${ch.m} part`);
  const [x0, z0, x1, z1] = ch.rect;
  const T = 0.04;
  const onRect = (v) =>
    v[0] > x0 - T &&
    v[0] < x1 + T &&
    v[2] > z0 - T &&
    v[2] < z1 + T &&
    (near(v[0], x0, LIFTED) ||
      near(v[0], x1, LIFTED) ||
      near(v[2], z0, LIFTED) ||
      near(v[2], z1, LIFTED));
  let sides = 0,
    foot = 0;
  const own = (tri) => {
    const inRect = tri.every(
      (v) => v[0] > x0 - T && v[0] < x1 + T && v[2] > z0 - T && v[2] < z1 + T,
    );
    if (!inRect) return false;
    if (tri.every((v) => near(v[1], ch.from, LIFTED))) return ++foot > 0;
    const side =
      tri.every(onRect) &&
      tri.every((v) => near(v[1], ch.from, 0.02) || near(v[1], ch.top, 0.02)) &&
      tri.some((v) => near(v[1], ch.from, 0.02)) &&
      tri.some((v) => near(v[1], ch.top, 0.02));
    if (side) sides++;
    return side;
  };
  cutPrimitive(doc, p, [[x0 - T, ch.from - 0.05, z0 - T, x1 + T, ch.cut, z1 + T]], false, own);
  log.push(`${id}: stack ${ch.rect} cut to ${ch.cut} (${sides} side, ${foot} foot triangles)`);
  if (sides !== 8 || foot !== 2) log.push(`  ! expected 8 side and 2 foot triangles`);
}

/** A base course's faces cut open round the openings; its reveals added. */
function openWainscot(doc, id, w, log) {
  const p = primOf(doc, id, w.m);
  if (!p) throw new Error(`${id}: no ${w.m} part`);
  // Along the side (a), the height (y), out from the wall (c).
  const ax = w.axis === "x" ? 0 : 2,
    cx = w.axis === "x" ? 2 : 0;
  const lo = Math.min(w.plane, w.out),
    hi = Math.max(w.plane, w.out);
  const [a0, a1] = w.a;
  const P = (a, y, c) => (w.axis === "x" ? [a, y, c] : [c, y, a]);
  const holes = w.holes
    .map(([b0, b1, y0, y1, kind]) => [Math.max(a0, b0), Math.min(a1, b1), y0, y1, kind])
    .filter(([b0, b1, y0, y1]) => b1 - b0 > 1e-3 && y1 - y0 > 1e-3);
  if (!holes.length) return 0;
  // The course's own faces: its outer and inner faces (normal across the wall) and its top,
  // inside its span and height, within its 4 cm (as lifted).
  const own = (tri) =>
    tri.every(
      (v) =>
        v[ax] > a0 - 0.01 &&
        v[ax] < a1 + 0.01 &&
        v[1] > -0.05 &&
        v[1] < w.h + LIFTED &&
        v[cx] > lo - LIFTED &&
        v[cx] < hi + LIFTED,
    ) && tri.every((v) => near(v[cx], tri[0][cx], 0.003) || near(v[1], tri[0][1], 0.003));
  const before = triangles(p);
  const template = (test) => before.find((t) => own(t.map((v) => v.POSITION)) && test(t));
  const nrm = (t) => t[0].NORMAL;
  const outer = template(
    (t) => near(nrm(t)[cx], w.sign, 0.05) && near(t[0].POSITION[cx], w.out, LIFTED),
  );
  const top = template((t) => nrm(t)[1] > 0.95);
  const endPos = before.find(
    (t) =>
      near(nrm(t)[ax], 1, 0.05) &&
      t.every(
        (v) =>
          near(v.POSITION[ax], a1, 0.02) &&
          v.POSITION[cx] > lo - LIFTED &&
          v.POSITION[cx] < hi + LIFTED,
      ),
  );
  const endNeg = before.find(
    (t) =>
      near(nrm(t)[ax], -1, 0.05) &&
      t.every(
        (v) =>
          near(v.POSITION[ax], a0, 0.02) &&
          v.POSITION[cx] > lo - LIFTED &&
          v.POSITION[cx] < hi + LIFTED,
      ),
  );
  if (!outer || !top) throw new Error(`${id}: course on ${w.axis} ${w.out}: its faces not found`);
  const end = endPos ?? endNeg ?? outer;
  const boxes = holes.map(([b0, b1, y0, y1]) => {
    const A = [b0, y0, lo - LIFTED],
      B = [b1, y1, hi + LIFTED];
    return w.axis === "x"
      ? [A[0], A[1], A[2], B[0], B[1], B[2]]
      : [A[2], A[1], A[0], B[2], B[1], B[0]];
  });
  const count = before.length;
  cutPrimitive(doc, p, boxes, false, (tri) => own(tri));
  // The reveals, 4 cm deep, from the wall's face to the course's outer face.
  const quads = [];
  const dir = (k, s) => (k === 0 ? [s, 0, 0] : k === 1 ? [0, s, 0] : [0, 0, s]);
  for (const [b0, b1, y0, y1] of holes) {
    // Jambs: the course's ends facing into the opening.
    if (b0 > a0 + 1e-3)
      quads.push({
        pts: [P(b0, y0, lo), P(b0, y1, lo), P(b0, y1, hi), P(b0, y0, hi)],
        n: dir(ax, 1),
        like: endPos ?? end,
      });
    if (b1 < a1 - 1e-3)
      quads.push({
        pts: [P(b1, y0, lo), P(b1, y1, lo), P(b1, y1, hi), P(b1, y0, hi)],
        n: dir(ax, -1),
        like: endNeg ?? end,
      });
    // The sill (the course's top under a window) and the head (its underside over one).
    if (y0 > 0.02)
      quads.push({
        pts: [P(b0, y0, lo), P(b1, y0, lo), P(b1, y0, hi), P(b0, y0, hi)],
        n: [0, 1, 0],
        like: top,
      });
    if (y1 < w.h - 1e-3)
      quads.push({
        pts: [P(b0, y1, lo), P(b1, y1, lo), P(b1, y1, hi), P(b0, y1, hi)],
        n: [0, -1, 0],
        like: top,
      });
  }
  append(doc, p, quads);
  log.push(
    `${id}: course ${w.axis}=${w.out} opened at ${holes.length} (${count} → ${triangles(p).length} triangles)`,
  );
  return holes.length;
}

const manifest = JSON.parse(fs.readFileSync(path.join(MODELS, manifestIn), "utf8"));
const collision = JSON.parse(fs.readFileSync(path.join(MODELS, collisionIn), "utf8"));
const out = structuredClone(manifest);
out.worldRevision = revision;
const log = [];
let boxesCut = 0,
  boxesDropped = 0;
for (const [id, fix] of Object.entries(FIXES)) {
  const model = manifest.models[id];
  if (!model) {
    log.push(`${id}: not in the manifest`);
    continue;
  }
  for (const level of [0, 1]) {
    const lod = model.lods[level];
    const doc = await readModel(lod.file);
    let changed = 0;
    // The stacks' rooms: near LOD only (the middle LOD never shows a room).
    if (level === 0)
      for (const ch of fix.chimneys ?? []) {
        cutChimney(doc, id, ch, log);
        changed++;
      }
    for (const w of fix.wainscots ?? []) changed += openWainscot(doc, id, w, log);
    if (!changed) continue;
    await doc.transform(
      prune({ keepAttributes: true }),
      weld(),
      meshopt({ encoder: MeshoptEncoder, level: "medium" }),
    );
    const file = `/fps/br/models/${id}.${revision}.lod${level}.glb`;
    await io.write(path.join(REPO, "public", file), doc);
    const tris = doc
      .getRoot()
      .listMeshes()
      .flatMap((m) => m.listPrimitives())
      .reduce((k, p) => k + (p.getIndices()?.getCount() ?? 0) / 3, 0);
    out.models[id].lods[level] = {
      ...lod,
      file,
      tris,
      kB: Math.round(fs.statSync(path.join(REPO, "public", file)).size / 1024),
    };
  }
  // The stacks' collision: every box of the stack (inside its rectangle, between its first
  // floor and its top) cut to begin where the stack now does.
  for (const ch of fix.chimneys ?? []) {
    const [x0, z0, x1, z1] = ch.rect;
    const boxes = collision.models[id];
    const kept = [];
    for (const b of boxes) {
      const mine =
        b[0] > x0 - 0.011 &&
        b[3] < x1 + 0.011 &&
        b[2] > z0 - 0.011 &&
        b[5] < z1 + 0.011 &&
        b[1] > ch.from - 0.011 &&
        b[4] < ch.top + 0.011;
      if (!mine) kept.push(b);
      else if (b[4] <= ch.cut + 1e-3) boxesDropped++;
      else {
        if (b[1] < ch.cut) {
          b[1] = ch.cut;
          boxesCut++;
        }
        kept.push(b);
      }
    }
    collision.models[id] = kept;
  }
}
collision.worldRevision = revision;
fs.writeFileSync(path.join(MODELS, `models.${revision}.json`), JSON.stringify(out));
fs.writeFileSync(path.join(MODELS, `collision.${revision}.json`), JSON.stringify(collision));
console.log(log.join("\n"));
console.log(
  `collision: ${boxesCut} stack boxes cut, ${boxesDropped} dropped → collision.${revision}.json`,
);
