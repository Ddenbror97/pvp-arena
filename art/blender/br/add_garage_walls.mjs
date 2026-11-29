/**
 * La Shopping garage's ground level (owner, 2026-11-29: "did you fix this that its possible to
 * see thro the garage?"): the decks have a 1 m parapet round their edges, the ground level had
 * nothing, so from inside you looked straight out across the grass, and from outside through the
 * whole building. This adds the same parapet round the ground level (0.25 m thick, 1 m over the
 * slab), open where you come in: the cars' way in at the west end of the ramps' lane, the
 * walkway from the south at the middle, and both stairs' doors on the south side.
 *
 * The parapet is the decks' own: its texture coordinates are fitted, per face direction, to the
 * first deck's south parapet (the island's textures in world metres), its colour that one's.
 * Appended to the castconcrete primitive of LOD0 and LOD1; the collision gets a box per piece.
 *
 *   node art/blender/br/add_garage_walls.mjs <tag>   (la-shopping-garage.<tag>.lod0/1.glb over
 *     the live files; the live and base manifests; the live collision in place)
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
if (!tag) throw new Error("usage: add_garage_walls.mjs <tag>");
const ID = "la-shopping-garage";
const dir = "public/fps/br/models";
// mall.py Garage: 60 × 40 m, the ground slab's top at 0.3, the first deck's at 3.5, parapets
// 0.25 thick and 1 m high, the ramps' lane z 13.4 … 19.75, the stairs' cores at both ends.
const GX0 = -30,
  GX1 = 30,
  GZ0 = -20,
  GZ1 = 20,
  PW = 0.25,
  Y0 = 0.3,
  H = 1.0,
  DECK1 = 3.5;
const CORE_W = [GX0 + PW, GX0 + PW + 4.6],
  CORE_E = [GX1 - PW - 4.6, GX1 - PW];
/** Pieces [x0, z0, x1, z1] round the ground level, the openings left out. */
const PIECES = [
  // South: the west stair's door, the walkway at the middle (4 m), the east stair's door.
  [GX0, GZ0, CORE_W[0], GZ0 + PW],
  [CORE_W[1], GZ0, -2, GZ0 + PW],
  [2, GZ0, CORE_E[0], GZ0 + PW],
  [CORE_E[1], GZ0, GX1, GZ0 + PW],
  // North, the whole length (beside and under the first ramp's outer edge).
  [GX0, GZ1 - PW, GX1, GZ1],
  // West: open across the ramps' lane (the cars' way in), from 13.15 to the north side.
  [GX0, GZ0 + PW, GX0 + PW, 13.15],
  // East: closed.
  [GX1 - PW, GZ0 + PW, GX1, GZ1 - PW],
];

const apply = (M, [x, y, z]) => [
  M[0] * x + M[4] * y + M[8] * z + M[12],
  M[1] * x + M[5] * y + M[9] * z + M[13],
  M[2] * x + M[6] * y + M[10] * z + M[14],
];

/** Least squares of t against [x, y, z, 1] over the samples (3 unknowns used: two axes + 1). */
function fit(samples, axes) {
  // Normal equations for t = a·p[axes[0]] + b·p[axes[1]] + c.
  const A = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ],
    r = [0, 0, 0];
  for (const [p, t] of samples) {
    const row = [p[axes[0]], p[axes[1]], 1];
    for (let i = 0; i < 3; i++) {
      r[i] += row[i] * t;
      for (let j = 0; j < 3; j++) A[i][j] += row[i] * row[j];
    }
  }
  // Solve 3 × 3 (Cramer).
  const det = (m) =>
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
    m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
    m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const d = det(A);
  if (Math.abs(d) < 1e-9) return null;
  return [0, 1, 2].map((k) => det(A.map((row, i) => row.map((v, j) => (j === k ? r[i] : v)))) / d);
}

async function patch(src, out) {
  const doc = await io.read(modelFile(src));
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const W = node.getWorldMatrix();
    if ([1, 2, 4, 6, 8, 9].some((k) => Math.abs(W[k]) > 1e-9)) throw new Error("a rotated node");
    const inv = ([x, y, z]) => [(x - W[12]) / W[0], (y - W[13]) / W[5], (z - W[14]) / W[10]];
    const prim = mesh
      .listPrimitives()
      .find((p) => /castconcrete/.test(p.getMaterial()?.getName() ?? ""));
    if (!prim) continue;
    const sems = prim.listSemantics();
    const count = prim.getAttribute("POSITION").getCount();
    const get = (s) =>
      Array.from({ length: count }, (_, k) => prim.getAttribute(s).getElement(k, []));
    const P = get("POSITION").map((p) => apply(W, p));
    const N = sems.includes("NORMAL") ? get("NORMAL") : null;
    const UV = sems.includes("TEXCOORD_0") ? get("TEXCOORD_0") : null;
    const C = sems.includes("COLOR_0") ? get("COLOR_0") : null;
    // The first deck's south parapet: its vertices, by face direction.
    const ref = [];
    for (let k = 0; k < count; k++) {
      const [x, y, z] = P[k];
      if (z >= GZ0 - 0.01 && z <= GZ0 + PW + 0.01 && y >= DECK1 - 0.01 && y <= DECK1 + H + 0.01)
        ref.push(k);
    }
    if (!ref.length) throw new Error(`${src}: the first deck's south parapet not found`);
    const colour = C ? C[ref[0]] : null;
    // UV fits per face direction (axis of the normal): u and v against the face's two axes.
    const dirs = { x: [2, 1], y: [0, 2], z: [0, 1] };
    const fits = {};
    for (const [axis, plane] of Object.entries(dirs)) {
      const ai = "xyz".indexOf(axis);
      const own = ref.filter((k) => N && Math.abs(N[k][ai]) > 0.9);
      if (!UV || own.length < 3) continue;
      const u = fit(
          own.map((k) => [P[k], UV[k][0]]),
          plane,
        ),
        v = fit(
          own.map((k) => [P[k], UV[k][1]]),
          plane,
        );
      if (u && v) fits[axis] = { plane, u, v };
    }
    const uvAt = (p, axis) => {
      const f = fits[axis] ?? fits.z ?? fits.x;
      if (!f) return [0, 0];
      const [a, b] = f.plane;
      return [f.u[0] * p[a] + f.u[1] * p[b] + f.u[2], f.v[0] * p[a] + f.v[1] * p[b] + f.v[2]];
    };
    const add = { POSITION: [], NORMAL: [], TEXCOORD_0: [], COLOR_0: [] };
    const idx = [];
    for (const [x0, z0, x1, z1] of PIECES) {
      const y0 = Y0,
        y1 = Y0 + H;
      // Five faces (no bottom): [normal, four corners counter-clockwise seen from outside].
      const faces = [
        [
          [0, 0, -1],
          [
            [x1, y0, z0],
            [x0, y0, z0],
            [x0, y1, z0],
            [x1, y1, z0],
          ],
          "z",
        ],
        [
          [0, 0, 1],
          [
            [x0, y0, z1],
            [x1, y0, z1],
            [x1, y1, z1],
            [x0, y1, z1],
          ],
          "z",
        ],
        [
          [-1, 0, 0],
          [
            [x0, y0, z0],
            [x0, y0, z1],
            [x0, y1, z1],
            [x0, y1, z0],
          ],
          "x",
        ],
        [
          [1, 0, 0],
          [
            [x1, y0, z1],
            [x1, y0, z0],
            [x1, y1, z0],
            [x1, y1, z1],
          ],
          "x",
        ],
        [
          [0, 1, 0],
          [
            [x0, y1, z0],
            [x0, y1, z1],
            [x1, y1, z1],
            [x1, y1, z0],
          ],
          "y",
        ],
      ];
      for (const [n, corners, axis] of faces) {
        const base = count + add.POSITION.length;
        for (const c of corners) {
          add.POSITION.push(inv(c));
          add.NORMAL.push(n);
          add.TEXCOORD_0.push(uvAt(c, axis));
          add.COLOR_0.push(colour ?? [1, 1, 1, 1]);
        }
        idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
    for (const s of sems) {
      const acc = prim.getAttribute(s);
      const old = get(s);
      acc.setNormalized(false);
      acc.setArray(
        new Float32Array([...old, ...(add[s] ?? add.POSITION.map(() => old[0]))].flat()),
      );
    }
    const indices = prim.getIndices();
    indices.setArray(new Uint32Array([...Array.from(indices.getArray()), ...idx]));
    console.log(`${src}: ${PIECES.length} parapet pieces, ${idx.length / 3} triangles added`);
  }
  await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  await io.write(path.join("public", out), doc);
}

const manifests = editedManifests().map((f) => [
  f,
  JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")),
]);
const model = manifests[0][1].models[ID];
const done = new Map();
for (const level of [0, 1]) {
  const out = `/fps/br/models/${ID}.${tag}.lod${level}.glb`;
  const src = model.lods[level].file;
  // Over the same name (an unpublished revision): read it first.
  const tmp = src === out ? `/fps/br/models/${ID}.${tag}-src.lod${level}.glb` : null;
  if (tmp) fs.copyFileSync(path.join("public", src), path.join("public", tmp));
  await patch(tmp ?? src, out);
  if (tmp) fs.unlinkSync(path.join("public", tmp));
  done.set(level, out);
}
for (const [file, manifest] of manifests) {
  const m = manifest.models[ID];
  if (!m) continue;
  for (const [level, out] of done) if (m.lods[level]) m.lods[level].file = out;
  fs.writeFileSync(path.join(dir, file), JSON.stringify(manifest));
}
const live = /\bcollision:\s*"\/fps\/br\/models\/(collision\.[\w.-]+\.json)"/.exec(
  fs.readFileSync("src/lib/fps/br/world.ts", "utf8"),
)[1];
const collision = JSON.parse(fs.readFileSync(path.join(dir, live), "utf8"));
for (const [x0, z0, x1, z1] of PIECES) collision.models[ID].push([x0, Y0, z0, x1, Y0 + H, z1]);
fs.writeFileSync(path.join(dir, live), JSON.stringify(collision));
console.log(`${live}: ${PIECES.length} parapet boxes added`);
