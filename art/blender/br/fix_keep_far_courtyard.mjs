/**
 * Blackwater keep: its far model gets the courtyard's walls (GPU audit 2026-11-28, defect 1:
 * "the keep shows water in its courtyard from a distance").
 *
 * The far LOD (348 triangles, on the far-facade atlas) is the keep's outer shell, its roof slab
 * and the courtyard's floor slab: nothing stands between the courtyard and the inside of the
 * ring, and the ring has no floors in it. The keep stands in its moat with the ground under it
 * at the moat's bed (2026-11-15), so from the air past the far ring (about 0.9–1.1 km, as soon
 * as the plane or the canopy is 500 m up) the view over the near roof went in under the far
 * roof and onto the water there: a blue band round the courtyard where the galleries are.
 *
 * Here: one wall round the courtyard's outline (the roof slab's inner edge, 14 sides), from the
 * floor's top to the roof's, facing the courtyard. 28 triangles. Like every wall of a far LOD it
 * takes the atlas view its normal faces, by build_facades.mjs's own projection, and that view's
 * mean as its vertex colour (scripts/br/facades/bake.mjs), so the atlas is not baked again.
 * The near and middle LODs, collision and the world revision are untouched.
 *
 *   node art/blender/br/fix_keep_far_courtyard.mjs [--dry]      (run from the repo root)
 *
 * Writes bw-keep.courtyard-v1.lod2.glb from the manifest's current far LOD and points the
 * manifests and the far-facade layout (art/br/far-facades-v3.json) at it.
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize, meshopt, prune, unweld, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { editedManifests, modelFile } from "./model-files.mjs";

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const dry = process.argv.includes("--dry");
const ID = "bw-keep";
const TAG = "courtyard-v1";
const dir = "public/fps/br/models";
const LAYOUT = "art/br/far-facades-v3.json";

// build_blackwater.mjs's numbers: the courtyard's floor and the roof slab (top, thickness).
const FLOOR = 0.02,
  ROOF = 18.4,
  SLAB = 0.35;
const TOL = 0.05;

const manifests = editedManifests().map((f) => [
  f,
  JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")),
]);
const live = manifests[0][1];
const layout = JSON.parse(fs.readFileSync(LAYOUT, "utf8"));
const views = layout.models[ID];
const src = live.models[ID].lods.at(-1);
if (!src.farFacade || views.lod !== src.file)
  throw new Error(`${ID}: its far LOD is not the one ${LAYOUT} lays out`);
const { width: ATLAS_W, height: ATLAS_H } = live.farFacades;
const GUTTER = layout.gutter;
const size = views.max.map((v, a) => v - views.min[a]);

/** The atlas view a face with this normal takes, and a point's place in it (build_facades.mjs). */
const viewOf = (nx, ny, nz) =>
  Math.abs(ny) > 0.5 ? 4 : Math.abs(nx) >= Math.abs(nz) ? (nx > 0 ? 0 : 1) : nz > 0 ? 2 : 3;
function uvOf(q, vi) {
  const view = layout.views[vi];
  const [rx, ry, rw, rh] = views.rects[vi];
  const along = ([axis, sign]) => {
    const f = (q[axis] - views.min[axis]) / size[axis];
    return Math.min(1, Math.max(0, sign > 0 ? f : 1 - f));
  };
  return [
    (rx + GUTTER + along(view.u) * (rw - 2 * GUTTER)) / ATLAS_W,
    (ry + GUTTER + (1 - along(view.v)) * (rh - 2 * GUTTER)) / ATLAS_H,
  ];
}

const doc = await io.read(modelFile(src.file));
// Every triangle its own vertices, plain floats: the new faces are appended to the arrays.
await doc.transform(dequantize(), unweld());
const node = doc
  .getRoot()
  .listNodes()
  .find((n) => n.getMesh());
// The node's transform is the quantisation's scale and offset (no rotation).
const M = node.getWorldMatrix();
if ([1, 2, 4, 6, 8, 9].some((i) => Math.abs(M[i]) > 1e-9))
  throw new Error(`${ID}: unexpected rotation in the node transform`);
const S = [M[0], M[5], M[10]],
  O = [M[12], M[13], M[14]];
const prims = node.getMesh().listPrimitives();
if (prims.length !== 1) throw new Error(`${ID}: a far LOD is one primitive`);
const prim = prims[0];
const attr = (name) => prim.getAttribute(name);
const pos = Array.from(attr("POSITION").getArray()),
  nrm = Array.from(attr("NORMAL").getArray()),
  uv = Array.from(attr("TEXCOORD_0").getArray()),
  col = Array.from(attr("COLOR_0").getArray());
const colSize = attr("COLOR_0").getElementSize();
const count = pos.length / 3;
const P = (i) => [0, 1, 2].map((k) => pos[i * 3 + k] * S[k] + O[k]);

// This tool's projection is the one the file was laid out with: every vertex it has agrees.
let worst = 0;
for (let t = 0; t < count; t += 3) {
  const [a, b, c] = [P(t), P(t + 1), P(t + 2)];
  const u = b.map((v, k) => v - a[k]),
    w = c.map((v, k) => v - a[k]);
  const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  const len = Math.hypot(...n);
  if (len < 1e-9) continue;
  const vi = viewOf(n[0] / len, n[1] / len, n[2] / len);
  [a, b, c].forEach((q, k) => {
    const e = uvOf(q, vi);
    worst = Math.max(
      worst,
      Math.abs(e[0] - uv[(t + k) * 2]) * ATLAS_W,
      Math.abs(e[1] - uv[(t + k) * 2 + 1]) * ATLAS_H,
    );
  });
}
if (worst > 1.5) throw new Error(`${ID}: the atlas projection is off by ${worst.toFixed(2)} px`);

// The courtyard's outline: the corners the roof slab's top and the floor's top have on the
// courtyard's edge (the same 14 at both), in order round the keep's centre (it is convex).
const RC = 15.5,
  HL = 27.5;
const radial = (x, z) => (Math.abs(x) <= HL ? Math.abs(z) : Math.hypot(Math.abs(x) - HL, z));
const key = (p) => `${Math.round(p[0] * 20)},${Math.round(p[2] * 20)}`;
const corners = { [FLOOR]: new Map(), [ROOF]: new Map() };
for (let i = 0; i < count; i++) {
  const p = P(i);
  if (Math.abs(radial(p[0], p[2]) - RC) > 0.2) continue;
  for (const y of [FLOOR, ROOF]) if (Math.abs(p[1] - y) < TOL) corners[y].set(key(p), p);
}
if (corners[FLOOR].size !== 14 || [...corners[FLOOR].keys()].some((k) => !corners[ROOF].has(k)))
  throw new Error(
    `${ID}: the courtyard's outline has ${corners[FLOOR].size} corners at the floor, ${corners[ROOF].size} at the roof`,
  );
const ring = [...corners[FLOOR].values()].sort(
  (p, q) => Math.atan2(p[2], p[0]) - Math.atan2(q[2], q[0]),
);
const sides = ring.map((p, i) => [p, ring[(i + 1) % ring.length]]);
// (Already walled: a run of this tool on its own output adds nothing.)
for (let t = 0; t < count; t += 3) {
  const tri = [P(t), P(t + 1), P(t + 2)];
  const ys = tri.map((p) => p[1]);
  if (
    Math.max(...ys) - Math.min(...ys) > 10 &&
    tri.every((p) => Math.abs(radial(p[0], p[2]) - RC) < 0.2)
  )
    throw new Error(`${ID}: the courtyard is walled already`);
}

let added = 0;
const push = (q, n, vi) => {
  pos.push(...q.map((v, k) => (v - O[k]) / S[k]));
  nrm.push(...n);
  uv.push(...uvOf(q, vi));
  col.push(...views.means[vi], ...(colSize === 4 ? [1] : []));
};
for (const [p, q] of sides) {
  // Facing the courtyard (the outline is convex round the keep's centre).
  let n = [q[2] - p[2], 0, -(q[0] - p[0])];
  const len = Math.hypot(n[0], n[2]);
  n = n.map((v) => v / len);
  const mid = [(p[0] + q[0]) / 2, (p[2] + q[2]) / 2];
  if (n[0] * mid[0] + n[2] * mid[1] > 0) n = n.map((v) => -v || 0);
  // On the straight sides the roof slab has its own edge face: the wall stops under it.
  const straight = Math.abs(p[2] - q[2]) < TOL;
  const top = straight ? ROOF - SLAB : ROOF;
  const [a, b, c, d] = [
    [p[0], FLOOR, p[2]],
    [q[0], FLOOR, q[2]],
    [q[0], top, q[2]],
    [p[0], top, p[2]],
  ];
  // Wound so the front is the side the normal is on.
  const u = b.map((v, k) => v - a[k]),
    w = c.map((v, k) => v - a[k]);
  const f = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  const front = f[0] * n[0] + f[2] * n[2] > 0;
  const vi = viewOf(...n);
  for (const tri of front
    ? [
        [a, b, c],
        [a, c, d],
      ]
    : [
        [a, c, b],
        [a, d, c],
      ]) {
    for (const v of tri) push(v, n, vi);
    added++;
  }
}

const buffer = attr("POSITION").getBuffer();
const set = (name, type, array) =>
  prim.setAttribute(
    name,
    doc.createAccessor().setType(type).setArray(new Float32Array(array)).setBuffer(buffer),
  );
prim.setIndices(null);
set("POSITION", "VEC3", pos);
set("NORMAL", "VEC3", nrm);
set("TEXCOORD_0", "VEC2", uv);
// Colours as the file had them: normalised bytes.
prim.setAttribute(
  "COLOR_0",
  doc
    .createAccessor()
    .setType(colSize === 4 ? "VEC4" : "VEC3")
    .setNormalized(true)
    .setArray(Uint8Array.from(col, (v) => Math.round(Math.min(1, Math.max(0, v)) * 255)))
    .setBuffer(buffer),
);

const out = `/fps/br/models/${ID}.${TAG}.lod${live.models[ID].lods.length - 1}.glb`;
console.log(
  `${ID} far LOD (${path.basename(src.file)}): ${count / 3} triangles, ${added} added round the courtyard ` +
    `(atlas projection agrees to ${worst.toFixed(2)} px) → ${out}`,
);
if (!dry) {
  // As build_facades.mjs writes a far LOD (16-bit texture coordinates; its attributes kept: the
  // file's material has no texture of its own).
  await doc.transform(
    weld(),
    prune({ keepAttributes: true }),
    meshopt({ encoder: MeshoptEncoder, level: "medium", quantizeTexcoord: 16 }),
  );
  await io.write(path.join("public", out), doc);
  const tris = (await io.read(path.join("public", out)))
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives())
    .reduce((s, p) => s + p.getIndices().getCount() / 3, 0);
  for (const [file, manifest] of manifests) {
    for (const lod of manifest.models[ID].lods) {
      if (lod.file !== src.file) continue;
      Object.assign(lod, {
        file: out,
        tris,
        kB: Math.round(fs.statSync(path.join("public", out)).size / 1024),
      });
    }
    fs.writeFileSync(
      path.join(dir, file),
      file === "models.json" ? JSON.stringify(manifest, null, 1) + "\n" : JSON.stringify(manifest),
    );
  }
  views.lod = out;
  fs.writeFileSync(LAYOUT, JSON.stringify(layout, null, 1));
}
