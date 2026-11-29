/**
 * La Shopping garage's ramps from the side (owner, 2026-11-29: "the garage looks broken from the
 * side"): the low wall along each ramp's deck side (mall.py Garage: "a kerb wall along the deck
 * side") was eight boxes, each as high as the ramp at its upper end, so from the side it was a
 * staircase of slabs hanging beside a smooth slope, their bottoms stepping too. This sets each
 * box's corners on the ramp's line instead: its bottom with the ramp slab's underside, its top
 * 0.9 m over the ramp, the eight a continuous sloped wall (the same triangles, in LOD0 and LOD1).
 * Its collision: each box as two half-length boxes, each as high as the wall at its upper end.
 * And the decks' and ramps' undersides, facing straight down, drew near black (no light reaches
 * a face turned from the sky but the hemisphere's ground colour): they are lit as the decks'
 * tops are (their normals turned up, the faces where they were), the grey of a car park's
 * ceiling in daylight.
 *
 *   node art/blender/br/fix_garage_kerbs.mjs <tag>   (writes la-shopping-garage.<tag>.lod0/1.glb,
 *     the live and base manifests, and the live collision file in place)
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
const [tag] = process.argv.slice(2);
if (!tag) throw new Error("usage: fix_garage_kerbs.mjs <tag>");
const ID = "la-shopping-garage";
const dir = "public/fps/br/models";
// mall.py: GBASE 0.3, GH 3.2, RAMP_X (−18, 14), LANE (GZ1 − 6.6, GZ1 − PW) with GZ1 = 20.
const GL = [0.3, 3.5, 6.7, 9.9];
const XA = -18,
  XB = 14,
  Z0 = 13.15,
  Z1 = 13.4,
  N = 8,
  SEG = (XB - XA) / N,
  CURB = 0.9,
  SLAB = 0.3;
const ramp = (i, x) => GL[i] + ((GL[i + 1] - GL[i]) * (x - XA)) / (XB - XA);
const near = (a, b) => Math.abs(a - b) < 0.012;
/** The kerb box (ramp, segment) a vertex belongs to and whether it is a top corner, or null. */
function corner(x, y, z) {
  if (z < Z0 - 0.02 || z > Z1 + 0.02) return null;
  for (let i = 0; i < 3; i++)
    for (let s = 0; s < N; s++) {
      const pa = XA + s * SEG,
        pb = pa + SEG;
      if (x < pa - 0.012 || x > pb + 0.012) continue;
      const ya = ramp(i, pa),
        top = ramp(i, pb) + CURB;
      if (near(y, ya)) return { i, s, top: false };
      if (near(y, top)) return { i, s, top: true };
    }
  return null;
}

const apply = (M, [x, y, z]) => [
  M[0] * x + M[4] * y + M[8] * z + M[12],
  M[1] * x + M[5] * y + M[9] * z + M[13],
  M[2] * x + M[6] * y + M[10] * z + M[14],
];

async function patch(src, out) {
  const doc = await io.read(modelFile(src));
  let moved = 0;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const W = node.getWorldMatrix();
    // (The garage's nodes carry a scale and an offset only: quantised positions.)
    const inv = ([x, y, z]) => [(x - W[12]) / W[0], (y - W[13]) / W[5], (z - W[14]) / W[10]];
    if ([1, 2, 4, 6, 8, 9].some((k) => Math.abs(W[k]) > 1e-9))
      throw new Error(`${src}: a rotated node`);
    for (const prim of mesh.listPrimitives()) {
      const material = prim.getMaterial()?.getName() ?? "";
      // The undersides: lit as the tops.
      const nrm = prim.getAttribute("NORMAL");
      if (nrm && /(castconcrete|deck)/.test(material)) {
        const N = Array.from({ length: nrm.getCount() }, (_, k) => nrm.getElement(k, []));
        let up = 0;
        for (const v of N)
          if (v[1] < -0.9) {
            v[0] = 0;
            v[1] = 1;
            v[2] = 0;
            up++;
          }
        if (up) {
          nrm.setNormalized(false);
          nrm.setArray(new Float32Array(N.flat()));
          console.log(`${src} ${material}: ${up} underside normals turned up`);
        }
      }
      if (!/castconcrete/.test(material)) continue;
      const pos = prim.getAttribute("POSITION"),
        idx = prim.getIndices();
      const n = idx ? idx.getCount() : pos.getCount();
      const count = pos.getCount();
      const P = Array.from({ length: count }, (_, k) => apply(W, pos.getElement(k, [])));
      // A triangle of a kerb box: all three corners of one box (one ramp, one segment).
      const box = new Array(count).fill(null);
      for (let t = 0; t < n; t += 3) {
        const ks = [0, 1, 2].map((q) => (idx ? idx.getScalar(t + q) : t + q));
        const cs = ks.map((k) => corner(...P[k]));
        if (cs.some((c) => !c)) continue;
        // The segment both ends of which the triangle's corners are at: x within one segment.
        const xs = ks.map((k) => P[k][0]);
        const s0 = Math.round((Math.min(...xs) - XA) / SEG),
          s1 = Math.round((Math.max(...xs) - XA) / SEG);
        if (s1 - s0 !== 1 && s1 !== s0) continue;
        const i = cs[0].i;
        if (cs.some((c) => c.i !== i)) continue;
        for (const [q, k] of ks.entries()) box[k] = { i, top: cs[q].top };
      }
      let any = false;
      for (let k = 0; k < count; k++) {
        const b = box[k];
        if (!b) continue;
        const [x, , z] = P[k];
        const y = ramp(b.i, x) + (b.top ? CURB : -SLAB);
        P[k] = [x, y, z];
        any = true;
        moved++;
      }
      if (!any) continue;
      pos.setNormalized(false);
      pos.setArray(new Float32Array(P.map(inv).flat()));
    }
  }
  await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  await io.write(path.join("public", out), doc);
  console.log(`${out}: ${moved} vertices set on the ramps' line`);
  return moved;
}

const manifests = editedManifests().map((f) => [
  f,
  JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")),
]);
const model = manifests[0][1].models[ID];
const done = new Map();
for (const level of [0, 1]) {
  const out = `/fps/br/models/${ID}.${tag}.lod${level}.glb`;
  if ((await patch(model.lods[level].file, out)) !== 3 * N * 8)
    console.warn(`lod${level}: not every kerb box's 8 corners were found`);
  done.set(level, out);
}
for (const [file, manifest] of manifests) {
  const m = manifest.models[ID];
  if (!m) continue;
  for (const [level, out] of done) if (m.lods[level]) m.lods[level].file = out;
  fs.writeFileSync(path.join(dir, file), JSON.stringify(manifest));
}
// Collision: each kerb box as two half-length boxes, each as high as the wall at its upper end.
const live = /\bcollision:\s*"\/fps\/br\/models\/(collision\.[\w.-]+\.json)"/.exec(
  fs.readFileSync("src/lib/fps/br/world.ts", "utf8"),
)[1];
const collision = JSON.parse(fs.readFileSync(path.join(dir, live), "utf8"));
const boxes = collision.models[ID];
let split = 0;
for (let i = 0; i < 3; i++)
  for (let s = 0; s < N; s++) {
    const pa = XA + s * SEG,
      pb = pa + SEG,
      pm = (pa + pb) / 2;
    const k = boxes.findIndex(
      (b) =>
        near(b[0], pa) &&
        near(b[3], pb) &&
        near(b[2], Z0) &&
        near(b[5], Z1) &&
        near(b[1], ramp(i, pa)),
    );
    if (k < 0) continue;
    const r = (v) => Math.round(v * 1000) / 1000;
    boxes.splice(
      k,
      1,
      [pa, r(ramp(i, pa) - SLAB), Z0, pm, r(ramp(i, pm) + CURB), Z1],
      [pm, r(ramp(i, pm) - SLAB), Z0, pb, r(ramp(i, pb) + CURB), Z1],
    );
    split++;
  }
fs.writeFileSync(path.join(dir, live), JSON.stringify(collision));
console.log(`${live}: ${split} kerb boxes split along the ramps`);
