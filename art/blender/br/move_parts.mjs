/**
 * Move a piece of a published model's LOD0 and LOD1 meshes (the triangles wholly inside a box),
 * without a rebuild: turned a quarter about the vertical, stretched upward from its foot, and
 * set down elsewhere. For a misplaced part whose fix needs no new geometry (owner, 2026-11-29:
 * "stairs pointing random up for a building": the Pueblo terraces' two ladders, one standing on
 * the low roof's back edge with nothing to lean on, the other inside the front wall).
 *
 *   node art/blender/br/move_parts.mjs <tag> <spec.json>
 *   spec: { "<model id>": [{ "box": [x0,y0,z0,x1,y1,z1], "foot": [x,y,z], "turns": 0|1|2|3,
 *           "stretch": 1.2, "to": [x,y,z], "why": "…" }, …] }   (model space, metres)
 *
 * Each part's vertices go: less `foot`, turned `turns` quarters (a −z lean becomes −x at 1),
 * their height × `stretch`, plus `to`. Normals turn with them. The files are written as
 * <id>.<tag>.lod0/1.glb and the manifests (model-files.mjs editedManifests) point at them.
 * Collision is left to patch_collision.mjs.
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { meshopt, prune } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { editedManifests, modelFile } from "./model-files.mjs";

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const [tag, specFile] = process.argv.slice(2);
if (!tag || !specFile) throw new Error("usage: move_parts.mjs <tag> <spec.json>");
const spec = JSON.parse(fs.readFileSync(specFile, "utf8"));
const dir = "public/fps/br/models";

const apply = (M, [x, y, z], w = 1) => [
  M[0] * x + M[4] * y + M[8] * z + M[12] * w,
  M[1] * x + M[5] * y + M[9] * z + M[13] * w,
  M[2] * x + M[6] * y + M[10] * z + M[14] * w,
];
function invert(m) {
  const [a, b, c, , d, e, f, , g, h, i, , tx, ty, tz] = m;
  const A = e * i - f * h,
    B = -(d * i - f * g),
    C = d * h - e * g;
  const det = a * A + b * B + c * C;
  const r = [
    A / det,
    (c * h - b * i) / det,
    (b * f - c * e) / det,
    0,
    B / det,
    (a * i - c * g) / det,
    (c * d - a * f) / det,
    0,
    C / det,
    (b * g - a * h) / det,
    (a * e - b * d) / det,
    0,
    0,
    0,
    0,
    1,
  ];
  const t = apply(r, [tx, ty, tz]);
  r[12] = -t[0];
  r[13] = -t[1];
  r[14] = -t[2];
  return r;
}
/** A quarter turn about the vertical, `n` times: (x, z) → (z, −x) (a −z lean becomes −x). */
const turn = (x, z, n) => {
  for (let k = 0; k < ((n % 4) + 4) % 4; k++) [x, z] = [z, -x];
  return [x, z];
};
const inBox = (p, b) =>
  p[0] >= b[0] && p[0] <= b[3] && p[1] >= b[1] && p[1] <= b[4] && p[2] >= b[2] && p[2] <= b[5];

async function patch(src, out, parts) {
  const doc = await io.read(modelFile(src));
  let moved = 0;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const W = node.getWorldMatrix(),
      Winv = invert(W);
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute("POSITION"),
        nrm = prim.getAttribute("NORMAL"),
        idx = prim.getIndices();
      const n = idx ? idx.getCount() : pos.getCount();
      const vert = (i) => (idx ? idx.getScalar(i) : i);
      const world = (k) => apply(W, pos.getElement(k, []));
      // Each vertex's part: the part whose box holds every triangle the vertex is in, else none.
      const part = new Int32Array(pos.getCount()).fill(-2);
      for (let i = 0; i < n; i += 3) {
        const t = [vert(i), vert(i + 1), vert(i + 2)];
        const pts = t.map(world);
        const which = parts.findIndex((p) => pts.every((q) => inBox(q, p.box)));
        for (const k of t) part[k] = part[k] === -2 || part[k] === which ? which : -1; // −1: shared, left alone
      }
      const hit = [...part].some((p) => p >= 0);
      if (!hit) continue;
      const count = pos.getCount();
      const P = Array.from({ length: count }, (_, k) => pos.getElement(k, []));
      const N = nrm ? Array.from({ length: count }, (_, k) => nrm.getElement(k, [])) : null;
      for (let k = 0; k < count; k++) {
        const p = parts[part[k]];
        if (!p) continue;
        const [x, y, z] = apply(W, P[k]);
        const [dx, dz] = turn(x - p.foot[0], z - p.foot[2], p.turns ?? 0);
        P[k] = apply(Winv, [
          p.to[0] + dx,
          p.to[1] + (y - p.foot[1]) * (p.stretch ?? 1),
          p.to[2] + dz,
        ]);
        if (N) {
          const o = apply(W, N[k], 0);
          const [nx, nz] = turn(o[0], o[2], p.turns ?? 0);
          const back = apply(Winv, [nx, o[1] / (p.stretch ?? 1), nz], 0);
          const l = Math.hypot(...back) || 1;
          N[k] = back.map((v) => v / l);
        }
        moved++;
      }
      // Quantised (meshopt) attributes: stored as floats here; the encoder quantises again.
      pos.setNormalized(false);
      pos.setArray(new Float32Array(P.flat()));
      if (nrm && N) {
        nrm.setNormalized(false);
        nrm.setArray(new Float32Array(N.flat()));
      }
    }
  }
  await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  await io.write(path.join("public", out), doc);
  console.log(`${out}: ${moved} vertices moved`);
  return moved;
}

const manifests = editedManifests().map((f) => [
  f,
  JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")),
]);
for (const [id, parts] of Object.entries(spec)) {
  const model = manifests[0][1].models[id];
  if (!model) throw new Error(`${id}: not in ${manifests[0][0]}`);
  const done = new Map();
  for (const level of [0, 1]) {
    const src = model.lods[level].file;
    const out = `/fps/br/models/${id}.${tag}.lod${level}.glb`;
    if ((await patch(src, out, parts)) === 0) throw new Error(`${src}: nothing in the boxes`);
    done.set(level, out);
  }
  for (const [file, manifest] of manifests) {
    const m = manifest.models[id];
    if (!m) continue;
    for (const [level, out] of done) if (m.lods[level]) m.lods[level].file = out;
    fs.writeFileSync(path.join(dir, file), JSON.stringify(manifest));
    console.log(`${file}: ${id} lod0/lod1 → ${tag}`);
  }
}
