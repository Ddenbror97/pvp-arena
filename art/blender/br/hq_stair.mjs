/**
 * The Southern Military Base HQ's outside stair brought down to the ground (owner, 2026-12-04:
 * "stair to short at military base", its foot hanging over the yard).
 *
 * The HQ (Sketchfab "Military HQ Building with 3 Interiors") has a stair outside the low wing's
 * south wall: a flight up to a landing on the wing's roof (2.5 m), a second flight on to the
 * upper deck. The lower flight's last treads were lost from the published near LOD (its lowest
 * tread is 1.42 m up, its underside 1.21 m; the source's went down to 0.56), and its collision
 * stopped as short: a column of boxes rising 0.3 m a step from 1.2 m, nothing under the first.
 * From the yard it could not be climbed, and it hung in the air.
 *
 * Here the flight is carried on to the ground in the near and middle LODs, as solid concrete
 * steps in the stair's own paint (its "flat" part, vertex-coloured): the lowest tread carried on
 * over the first collision step, then four steps 0.3 m high and deep down to the yard, square
 * with the collision steps. Its collision: the first step's box down to the ground and three
 * boxes under the new steps (0.3 m risers, under STEP_HEIGHT).
 *
 *   node art/blender/br/hq_stair.mjs <manifest-in> <collision-in> <revision>
 *
 * Writes military-hq.<revision>.lod{0,1}.glb, models.<revision>.json and collision.<revision>.json
 * (worldRevision <revision>).
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { clearNodeTransform, dequantize, meshopt, prune, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { modelFile } from "./model-files.mjs";

const REPO = process.cwd();
const MODELS = path.join(REPO, "public/fps/br/models");
const [manifestIn, collisionIn, revision] = process.argv.slice(2);
if (!revision) {
  console.error("usage: hq_stair.mjs <manifest-in> <collision-in> <revision>");
  process.exit(1);
}
const ID = "military-hq";
/** The lower flight's width (the drawn treads' z) and its collision's. */
const Z0 = 3.18,
  Z1 = 4.65;
const CZ0 = 2.948,
  CZ1 = 4.748;
/** The new steps, top down: [x0, x1, top] (the flight descends towards +x). */
const STEPS = [
  [-2.14, -1.806, 1.42],
  [-1.806, -1.506, 1.2],
  [-1.506, -1.206, 0.9],
  [-1.206, -0.906, 0.6],
  [-0.906, -0.606, 0.3],
];

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

async function readModel(file) {
  const doc = await io.read(modelFile(file));
  await doc.transform(dequantize());
  for (const node of doc.getRoot().listNodes()) if (node.getMesh()) clearNodeTransform(node);
  return doc;
}

/** Solid steps appended to the stair's part: each a box from the ground to its tread. */
function addSteps(doc) {
  const p = doc
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives())
    .find((q) => q.getMaterial()?.getName() === "flat");
  if (!p) throw new Error(`${ID}: no stair part ("flat")`);
  const pos = p.getAttribute("POSITION");
  const col = p.getAttribute("COLOR_0");
  // The tread's colour: a vertex of the lowest tread there is (level, inside the flight).
  let colour = null;
  for (let i = 0; i < pos.getCount(); i++) {
    const v = pos.getElement(i, []);
    if (v[0] > -2.4 && v[0] < -2.1 && v[2] > Z0 && v[2] < Z1 && v[1] > 1.3 && v[1] < 1.5) {
      colour = col?.getElement(i, []);
      break;
    }
  }
  if (col && !colour) throw new Error(`${ID}: the lowest tread not found`);
  const P = Array.from(pos.getArray()),
    N = Array.from(p.getAttribute("NORMAL").getArray()),
    C = col ? Array.from(col.getArray()) : null,
    idx = p.getIndices(),
    I = idx ? Array.from(idx.getArray()) : null;
  let base = pos.getCount();
  const quad = (pts, n) => {
    for (const v of pts) {
      P.push(...v);
      N.push(...n);
      if (C) C.push(...colour);
    }
    // Wound to face n.
    const [a, b, c] = pts;
    const u = b.map((x, k) => x - a[k]),
      w = c.map((x, k) => x - a[k]);
    const cr = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const out = cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] > 0;
    const t = out ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    I.push(...t.map((k) => base + k));
    base += 4;
  };
  for (const [x0, x1, y] of STEPS) {
    quad(
      [
        [x0, y, Z0],
        [x1, y, Z0],
        [x1, y, Z1],
        [x0, y, Z1],
      ],
      [0, 1, 0],
    );
    // The riser (towards +x, down the flight) and both sides.
    quad(
      [
        [x1, 0, Z0],
        [x1, y, Z0],
        [x1, y, Z1],
        [x1, 0, Z1],
      ],
      [1, 0, 0],
    );
    for (const [z, s] of [
      [Z0, -1],
      [Z1, 1],
    ])
      quad(
        [
          [x0, 0, z],
          [x1, 0, z],
          [x1, y, z],
          [x0, y, z],
        ],
        [0, 0, s],
      );
  }
  // The back of the first (under the flight's underside, seen from the side).
  const [bx] = STEPS[0];
  quad(
    [
      [bx, 0, Z0],
      [bx, STEPS[0][2], Z0],
      [bx, STEPS[0][2], Z1],
      [bx, 0, Z1],
    ],
    [-1, 0, 0],
  );
  const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr);
  p.setAttribute("POSITION", acc("VEC3", new Float32Array(P)));
  p.setAttribute("NORMAL", acc("VEC3", new Float32Array(N)));
  if (C) p.setAttribute("COLOR_0", acc(col.getType(), new Float32Array(C)));
  if (I) p.setIndices(acc("SCALAR", new Uint32Array(I)));
  else throw new Error(`${ID}: the stair part is not indexed`);
}

const manifest = JSON.parse(fs.readFileSync(path.join(MODELS, manifestIn), "utf8"));
const collision = JSON.parse(fs.readFileSync(path.join(MODELS, collisionIn), "utf8"));
const out = structuredClone(manifest);
out.worldRevision = revision;
for (const level of [0, 1]) {
  const lod = manifest.models[ID].lods[level];
  const doc = await readModel(lod.file);
  addSteps(doc);
  await doc.transform(
    prune({ keepAttributes: true }),
    weld(),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  );
  const file = `/fps/br/models/${ID}.${revision}.lod${level}.glb`;
  await io.write(path.join(REPO, "public", file), doc);
  const tris = doc
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives())
    .reduce((k, q) => k + (q.getIndices()?.getCount() ?? 0) / 3, 0);
  out.models[ID].lods[level] = {
    ...lod,
    file,
    tris,
    kB: Math.round(fs.statSync(path.join(REPO, "public", file)).size / 1024),
  };
}
// Collision: the first step's box down to the ground, three under the new steps.
const boxes = collision.models[ID];
const first = boxes.find(
  (b) => Math.abs(b[0] + 1.806) < 0.002 && Math.abs(b[4] - 1.202) < 0.002 && b[2] < 3 && b[5] > 4.7,
);
if (!first) throw new Error(`${ID}: the flight's first collision step not found`);
first[1] = 0.002;
for (const [x0, x1, y] of STEPS.slice(2)) boxes.push([x0, 0.002, CZ0, x1, y + 0.002, CZ1]);
collision.worldRevision = revision;
out.worldRevision = revision;
fs.writeFileSync(path.join(MODELS, `models.${revision}.json`), JSON.stringify(out));
fs.writeFileSync(path.join(MODELS, `collision.${revision}.json`), JSON.stringify(collision));
console.log(`${ID}: ${STEPS.length} steps drawn to the ground, 3 collision steps added`);
