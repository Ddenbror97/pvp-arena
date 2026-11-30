/**
 * A design rebuilt in Blender whose only change is new near-LOD geometry, carried into the near
 * LOD the game publishes (new-buildings collision audit 2026-11-29: La Shopping's mall and garage
 * rebuilt with mall.py's five new rails). The published near LOD went through later passes after
 * the design's build (offset_coplanar.mjs, glass_panes.mjs; the garage's fix_garage_kerbs.mjs and
 * add_garage_walls.mjs), and running those again would repeat edits already in it. So:
 *
 *  - the design's previous build (<before>) and the rebuild (<after>, build_towns.mjs with a new
 *    TAG) are compared triangle by triangle, per material, in model space (to the centimetre);
 *  - the rebuild may only add triangles: one it drops or moves stops the script, unless
 *    --moved=N allows N (the coplanar-face pass lifting a face the new geometry now overlaps):
 *    each of those is found in the published near LOD by its corners and replaced;
 *  - the added triangles, with all their attributes as the rebuild wrote them, are appended to
 *    the published near LOD's primitive of the same material, and written as <out>.
 *
 *   node art/blender/br/carry_rebuild.mjs <before.glb> <after.glb> <published.glb> <out.glb>
 *
 * Paths are files on disk (art/br/models-base or public/fps/br/models). The collision is not
 * touched: the rebuild's boxes are compared with the live collision separately.
 */
import fs from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { meshopt, prune } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const [beforeFile, afterFile, publishedFile, outFile] = process.argv
  .slice(2)
  .filter((a) => !a.startsWith("--"));
if (!outFile)
  throw new Error(
    "usage: carry_rebuild.mjs <before.glb> <after.glb> <published.glb> <out.glb> [--moved=N]",
  );
const allowMoved = Number(
  process.argv.find((a) => a.startsWith("--moved="))?.slice("--moved=".length) ?? 0,
);

const apply = (M, [x, y, z]) => [
  M[0] * x + M[4] * y + M[8] * z + M[12],
  M[1] * x + M[5] * y + M[9] * z + M[13],
  M[2] * x + M[6] * y + M[10] * z + M[14],
];
/** The material's name without the model's prefix ("la-shopping-mall-paint" → "paint"). */
const kind = (name) => name.replace(/^.*-(?=[a-z]+$)/, "");

/** Every triangle: its material, a key (model-space corners to the centimetre), its corners. */
async function triangles(file) {
  const doc = await io.read(file);
  const out = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const W = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const m = prim.getMaterial()?.getName() ?? "";
      const pos = prim.getAttribute("POSITION");
      const idx = prim.getIndices()?.getArray();
      const n = idx ? idx.length / 3 : pos.getCount() / 3;
      for (let t = 0; t < n; t++) {
        const v = [0, 1, 2].map((k) => (idx ? idx[t * 3 + k] : t * 3 + k));
        const P = v.map((i) => apply(W, pos.getElement(i, [])));
        const key = `${m}|${P.map((p) => p.map((c) => c.toFixed(2)).join(","))
          .sort()
          .join(";")}`;
        out.push({ m, key, prim, v, P });
      }
    }
  }
  return { doc, tris: out };
}

const before = await triangles(beforeFile);
const after = await triangles(afterFile);
const count = new Map();
for (const t of before.tris) count.set(t.key, (count.get(t.key) ?? 0) + 1);
const added = [];
for (const t of after.tris) {
  const n = count.get(t.key) ?? 0;
  if (n > 0) count.set(t.key, n - 1);
  else added.push(t);
}
const gone = [];
for (const t of before.tris) {
  const n = count.get(t.key) ?? 0;
  if (n > 0) {
    count.set(t.key, n - 1);
    gone.push(t);
  }
}
if (gone.length > allowMoved)
  throw new Error(`the rebuild drops or moves ${gone.length} triangles (--moved=${allowMoved})`);
console.log(
  `${afterFile}: ${added.length} triangles added to ${beforeFile}, ${gone.length} replaced`,
);

const pub = await io.read(publishedFile);
const byKind = new Map();
for (const node of pub.getRoot().listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const W = node.getWorldMatrix();
  if ([1, 2, 4, 6, 8, 9].some((k) => Math.abs(W[k]) > 1e-9)) throw new Error("a rotated node");
  for (const prim of mesh.listPrimitives())
    byKind.set(kind(prim.getMaterial()?.getName() ?? ""), { prim, W });
}
// The replaced ones: found in the published near LOD by their corners and taken out.
const goneKeys = new Map();
for (const t of gone) {
  const k = `${kind(t.m)}|${t.key.split("|")[1]}`;
  goneKeys.set(k, (goneKeys.get(k) ?? 0) + 1);
}
let removed = 0;
for (const node of pub.getRoot().listNodes()) {
  const mesh = node.getMesh();
  if (!mesh || !goneKeys.size) continue;
  const W = node.getWorldMatrix();
  for (const prim of mesh.listPrimitives()) {
    const k0 = kind(prim.getMaterial()?.getName() ?? "");
    const pos = prim.getAttribute("POSITION");
    const ind = prim.getIndices();
    const arr = Array.from(ind.getArray());
    const keep = [];
    for (let t = 0; t < arr.length / 3; t++) {
      const P = [0, 1, 2].map((c) => apply(W, pos.getElement(arr[t * 3 + c], [])));
      const k = `${k0}|${P.map((p) => p.map((c) => c.toFixed(2)).join(","))
        .sort()
        .join(";")}`;
      const n = goneKeys.get(k) ?? 0;
      if (n > 0) {
        goneKeys.set(k, n - 1);
        removed++;
      } else keep.push(arr[t * 3], arr[t * 3 + 1], arr[t * 3 + 2]);
    }
    ind.setArray(new Uint32Array(keep));
  }
}
if (removed !== gone.length)
  throw new Error(`${publishedFile}: ${gone.length - removed} replaced triangles not found`);
const groups = new Map();
for (const t of added) {
  const k = kind(t.m);
  if (!byKind.has(k))
    throw new Error(`${publishedFile}: no ${k} primitive for the added triangles`);
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(t);
}
for (const [k, list] of groups) {
  const { prim, W } = byKind.get(k);
  const inv = ([x, y, z]) => [(x - W[12]) / W[0], (y - W[13]) / W[5], (z - W[14]) / W[10]];
  const sems = prim.listSemantics();
  const count0 = prim.getAttribute("POSITION").getCount();
  const old = Object.fromEntries(
    sems.map((s) => [
      s,
      Array.from({ length: count0 }, (_, i) => prim.getAttribute(s).getElement(i, [])),
    ]),
  );
  const add = Object.fromEntries(sems.map((s) => [s, []]));
  const idx = [];
  for (const t of list) {
    for (let c = 0; c < 3; c++) {
      idx.push(count0 + add.POSITION.length);
      for (const s of sems) {
        if (s === "POSITION") {
          add.POSITION.push(inv(t.P[c]));
          continue;
        }
        const acc = t.prim.getAttribute(s);
        if (!acc) throw new Error(`the rebuild's ${k} has no ${s}`);
        add[s].push(acc.getElement(t.v[c], []));
      }
    }
  }
  for (const s of sems) {
    const acc = prim.getAttribute(s);
    acc.setNormalized(false);
    acc.setArray(new Float32Array([...old[s], ...add[s]].flat()));
  }
  const indices = prim.getIndices();
  indices.setArray(new Uint32Array([...Array.from(indices.getArray()), ...idx]));
  console.log(`  ${k}: ${list.length} triangles appended`);
}
await pub.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
await io.write(outFile, pub);
console.log(`wrote ${outFile} (${Math.round(fs.statSync(outFile).size / 1024)} kB)`);
