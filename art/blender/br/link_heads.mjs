/**
 * The town kit's link doorways given their head in the published models (owner, 2026-12-08:
 * "this house have a gap in the wall inside": the Colonial's doorway into its kitchen wing, cut
 * from the floor to the ceiling where every other doorway in the house stops at 2.15 m).
 *
 * art/br/towns/link-heads.json (towns/link_heads.py) lists each link's head: the box of wall
 * over the doorway, from 2.15 m over the storey's floor to the opening's top. That top is taken
 * here from the published near LOD itself (the opening's underside: the lowest face across the
 * wall's thickness over the head's own underside, 0–3 cm over the kit's figure), so the head
 * meets the wall over the doorway with no step. The opening must be empty where the head goes
 * (no face, no collision box): anything else stops the run.
 *
 *   node art/blender/br/link_heads.mjs <models manifest> <collision file> <revision>
 *
 * Writes the two specs for that revision:
 *  - art/br/collision-patch-<revision>.json (patch_collision.mjs): the heads as boxes;
 *  - art/br/<revision>.parts.json (patch_parts.mjs): their two faces and underside in the
 *    rooms' walls ("Interior walls and ceiling"), on the near LOD (the middle and far LODs have
 *    no rooms).
 */
import fs from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import { modelFile } from "./model-files.mjs";

const [manifestFile, collisionFile, revision] = process.argv.slice(2);
if (!revision)
  throw new Error("usage: link_heads.mjs <models manifest> <collision file> <revision>");
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const heads = JSON.parse(fs.readFileSync("art/br/towns/link-heads.json", "utf8"));
const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
const collision = JSON.parse(fs.readFileSync(collisionFile, "utf8"));
const PRIM = "Interior walls and ceiling";
const WHY =
  'link doorway given its head at 2.15 m, as the house\'s other doorways (owner, 2026-12-08: "this house have a gap in the wall inside")';

const apply = (M, [x, y, z]) => [
  M[0] * x + M[4] * y + M[8] * z + M[12],
  M[1] * x + M[5] * y + M[9] * z + M[13],
  M[2] * x + M[6] * y + M[10] * z + M[14],
];

/** The near LOD's triangles, in model space: [[a, b, c], …]. */
async function triangles(id) {
  const doc = await io.read(modelFile(manifest.models[id].lods[0].file));
  const out = [];
  let walls = false;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const M = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMaterial()?.getName() === PRIM) walls = true;
      const pos = prim.getAttribute("POSITION"),
        idx = prim.getIndices();
      const n = idx ? idx.getCount() : pos.getCount();
      const v = [];
      for (let i = 0; i < n; i++)
        v.push(apply(M, pos.getElement(idx ? idx.getScalar(i) : i, [0, 0, 0])));
      for (let i = 0; i < v.length; i += 3) out.push([v[i], v[i + 1], v[i + 2]]);
    }
  }
  if (!walls) throw new Error(`${id}: no "${PRIM}" in its near LOD`);
  return out;
}

// (The revisions the two files are of, from their names: collision.<base>.json, models.<…>.json.)
const of = (file, kind) => file.match(new RegExp(`${kind}\\.([^/]+)\\.json$`))?.[1];
const patch = {
  base: of(collisionFile, "collision"),
  modelsBase: of(manifestFile, "models"),
  version: revision,
  revision,
  models: {},
};
const parts = { tag: revision, models: {} };
let count = 0;
for (const [id, list] of Object.entries(heads)) {
  if (!manifest.models[id]) throw new Error(`${id}: not in ${manifestFile}`);
  const tris = await triangles(id);
  const boxes = collision.models[id];
  if (!boxes) throw new Error(`${id}: no collision`);
  const add = [],
    own = [];
  for (const { box, faces } of list) {
    const [x0, y0, z0, x1, y1, z1] = box;
    const e = 0.02;
    // Across the wall: x when the wall runs along z (its faces x0, x1).
    const acrossX = faces.includes("x0");
    const mid = (t, k) => (t[0][k] + t[1][k] + t[2][k]) / 3;
    const inside = tris.filter(
      (t) =>
        mid(t, 0) > x0 + e &&
        mid(t, 0) < x1 - e &&
        mid(t, 1) > y0 + e &&
        mid(t, 1) < y1 - e &&
        mid(t, 2) > z0 + e &&
        mid(t, 2) < z1 - e,
    );
    const hit = boxes.filter(
      (b) =>
        b[0] < x1 - e &&
        b[3] > x0 + e &&
        b[1] < y1 - e &&
        b[4] > y0 + e &&
        b[2] < z1 - e &&
        b[5] > z0 + e,
    );
    if (inside.length || hit.length)
      throw new Error(
        `${id}: the opening at ${box} is not empty (${inside.length} faces, ${hit.length} boxes)`,
      );
    // The opening's underside: a level face across the wall's thickness, over the head's.
    let top = Infinity;
    for (const t of tris) {
      const ys = t.map((p) => p[1]);
      if (Math.max(...ys) - Math.min(...ys) > 1e-3 || ys[0] < y0 + 0.2) continue;
      const lo = (k) => Math.min(...t.map((p) => p[k])),
        hi = (k) => Math.max(...t.map((p) => p[k]));
      const along = acrossX ? 2 : 0;
      const spans = acrossX
        ? lo(0) <= x0 + 0.01 && hi(0) >= x1 - 0.01
        : lo(2) <= z0 + 0.01 && hi(2) >= z1 - 0.01;
      const over = mid(t, along) > (acrossX ? z0 : x0) && mid(t, along) < (acrossX ? z1 : x1);
      if (spans && over) top = Math.min(top, ys[0]);
    }
    if (!(top >= y1 - 0.05 && top <= y1 + 0.1))
      throw new Error(`${id}: the opening at ${box} has no top near ${y1} (${top})`);
    const head = [x0, y0, z0, x1, +top.toFixed(4), z1];
    add.push(head);
    own.push({ prim: PRIM, box: head, faces, why: `${id}: ${WHY}` });
    count++;
  }
  patch.models[id] = [{ add, why: `${id}: ${WHY}` }];
  parts.models[id] = { lods: [0], parts: own };
}
fs.writeFileSync(`art/br/collision-patch-${revision}.json`, JSON.stringify(patch, null, 1) + "\n");
fs.writeFileSync(`art/br/${revision}.parts.json`, JSON.stringify(parts, null, 1) + "\n");
console.log(
  `${count} heads in ${Object.keys(heads).length} models: art/br/collision-patch-${revision}.json, art/br/${revision}.parts.json`,
);
