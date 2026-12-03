/** Seal the inner corners where two buildings' recessed wall panels meet without touching.
 *
 * Owner, 2026-12-03: "fix the gap at the building i marked with red at sandgate" — a light slit
 * the full height of an inner corner on bombsite A, where the north wall of the A-site building
 * (x -30..-21, z -14) meets the east wall of the small building beside it (x -30, z -17..-14).
 * Each wall's plaster panel sits 4 cm inside its stone face, and each stops at the other
 * building's stone face, not at its panel: a 4 cm square shaft was left open up the corner.
 * seal_facade_corners.mjs sealed such corners only where the collision blocks make them; these
 * two are separate buildings (one is dressing only), so it never saw this one.
 *
 * Here every pair of perpendicular, vertical, axis-aligned wall panels (plaster, adobe,
 * brickplaster) is found from the geometry itself: an inner (concave) corner where each one's
 * end stops within 6 cm of the other one's plane, over the same height. Each panel's end edge is
 * moved 1 cm past the other panel's plane (behind it, so nothing new shows). Only end vertices
 * whose every triangle lies in that panel's plane move. No new triangles, materials, draws,
 * collision or texture bytes (checked).
 *
 *   node art/blender/map06/seal_panel_corners.mjs <original.glb> <repaired.glb>
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";

const [input, output] = process.argv.slice(2);
assert(input && output, "Expected input and output GLB paths");
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  "meshopt.decoder": MeshoptDecoder,
  "meshopt.encoder": MeshoptEncoder,
});
const doc = await io.read(input);
assert(!doc.getRoot().getExtras().panelCornersSealed, "Already repaired");

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const inventory = (document) => ({
  textures: document
    .getRoot()
    .listTextures()
    .map((t) => digest(t.getImage())),
  nodes: document.getRoot().listNodes().length,
  materials: document.getRoot().listMaterials().length,
  primitives: document
    .getRoot()
    .listMeshes()
    .flatMap((mesh) =>
      mesh.listPrimitives().map((p) => ({
        indices: digest(new Uint8Array(p.getIndices().getArray().buffer)),
        data: p
          .listSemantics()
          .filter((s) => s !== "POSITION")
          .map((s) => {
            const array = p.getAttribute(s).getArray();
            return [s, digest(new Uint8Array(array.buffer, array.byteOffset, array.byteLength))];
          }),
      })),
    ),
});
const original = inventory(doc);

const PANELS = new Set(["plaster", "adobe", "brickplaster"]);
const REACH = 0.06; // a panel's end this near the other panel's plane
const PAST = 0.01; // moved this far past it
const EPS = 0.003;
const apply = (m, v) => [
  m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12],
  m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13],
  m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14],
];
const invertAffine = (m) => {
  // (the nodes carry translation, rotation and scale: a general 3x3 inverse)
  const [a, b, c, d, e, f, g, h, i] = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]];
  const A = e * i - f * h,
    B = -(d * i - f * g),
    C = d * h - e * g;
  const det = a * A + b * B + c * C;
  assert(Math.abs(det) > 1e-12);
  const r = [
    A / det,
    -(b * i - c * h) / det,
    (b * f - c * e) / det,
    B / det,
    (a * i - c * g) / det,
    -(a * f - c * d) / det,
    C / det,
    -(a * h - b * g) / det,
    (a * e - b * d) / det,
  ];
  const t = [m[12], m[13], m[14]];
  return (v) => {
    const p = [v[0] - t[0], v[1] - t[1], v[2] - t[2]];
    return [
      r[0] * p[0] + r[1] * p[1] + r[2] * p[2],
      r[3] * p[0] + r[4] * p[1] + r[5] * p[2],
      r[6] * p[0] + r[7] * p[1] + r[8] * p[2],
    ];
  };
};

// Every panel triangle, in the world, grouped into planes (axis, side, value)
const planes = new Map();
const owners = new Map(); // position accessor → per vertex: plane keys of its triangles
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const world = node.getWorldMatrix();
  for (const primitive of mesh.listPrimitives()) {
    const position = primitive.getAttribute("POSITION"),
      indices = primitive.getIndices();
    if (!position || !indices) continue;
    const panel = PANELS.has(primitive.getMaterial()?.getName());
    if (!owners.has(position)) owners.set(position, new Map());
    const own = owners.get(position);
    for (let q = 0; q < indices.getCount(); q += 3) {
      const ids = [indices.getScalar(q), indices.getScalar(q + 1), indices.getScalar(q + 2)];
      const p = ids.map((i) => apply(world, position.getElement(i, [])));
      const u = p[1].map((v, k) => v - p[0][k]),
        w = p[2].map((v, k) => v - p[0][k]);
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const len = Math.hypot(...n);
      let key = "other";
      if (panel && len > 1e-9) {
        const axis = Math.abs(n[0] / len) > 0.9999 ? 0 : Math.abs(n[2] / len) > 0.9999 ? 2 : -1;
        if (axis >= 0 && p.every((v) => Math.abs(v[axis] - p[0][axis]) < EPS)) {
          const side = Math.sign(n[axis]);
          const pk = `${axis}|${side}|${Math.round(p[0][axis] / EPS)}`;
          if (!planes.has(pk)) planes.set(pk, { key: pk, axis, side, value: p[0][axis], tris: [] });
          planes.get(pk).tris.push({ position, world, ids, p });
          key = pk;
        }
      }
      ids.forEach((i) => {
        if (!own.has(i)) own.set(i, new Set());
        own.get(i).add(key);
      });
    }
  }
}

// Each plane split into connected spans along its own run (a panel each)
const panels = [];
for (const plane of planes.values()) {
  const t = plane.axis === 0 ? 2 : 0;
  const spans = plane.tris
    .map((tri) => ({
      tri,
      lo: Math.min(...tri.p.map((v) => v[t])),
      hi: Math.max(...tri.p.map((v) => v[t])),
      y0: Math.min(...tri.p.map((v) => v[1])),
      y1: Math.max(...tri.p.map((v) => v[1])),
    }))
    .sort((a, b) => a.lo - b.lo);
  let cur = null;
  for (const s of spans) {
    if (cur && s.lo <= cur.hi + EPS) {
      cur.hi = Math.max(cur.hi, s.hi);
      cur.y0 = Math.min(cur.y0, s.y0);
      cur.y1 = Math.max(cur.y1, s.y1);
      cur.tris.push(s.tri);
    } else {
      cur = { ...plane, t, lo: s.lo, hi: s.hi, y0: s.y0, y1: s.y1, tris: [s.tri] };
      panels.push(cur);
    }
  }
}

// Inner corners: panel a (normal along its axis) ends at e near panel b's plane; b ends near a's
// plane; each faces into the other's side (concave), over a shared height.
const moves = new Map(); // position → Map(index → world position)
let corners = 0;
const where = [];
for (const a of panels)
  for (const b of panels) {
    if (a.axis === b.axis || a === b) continue;
    if (Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) < 0.5) continue;
    // a runs along a.t (= b.axis); its end nearest b's plane
    for (const [end, dir] of [
      [a.lo, -1],
      [a.hi, 1],
    ]) {
      const gapA = (b.value - end) * dir; // > 0: a stops short of b's plane
      if (gapA < -EPS || gapA > REACH) continue;
      // b's end nearest a's plane, b on the side a faces, a on the side b faces
      for (const [endB, dirB] of [
        [b.lo, -1],
        [b.hi, 1],
      ]) {
        const gapB = (a.value - endB) * dirB;
        if (gapB < -EPS || gapB > REACH) continue;
        if (Math.sign(-dirB) !== a.side || Math.sign(-dir) !== b.side) continue;
        if (gapA < EPS && gapB < EPS) continue; // (they meet)
        corners++;
        where.push([a.axis === 0 ? a.value : b.value, a.axis === 2 ? a.value : b.value]);
        const target = b.value + dir * PAST;
        for (const tri of a.tris)
          tri.ids.forEach((i, k) => {
            if (Math.abs(tri.p[k][a.t] - end) > EPS) return;
            const keys = owners.get(tri.position).get(i);
            if ([...keys].some((key) => key !== a.key)) return; // (a vertex of another face too: left)
            const moved = [...tri.p[k]];
            moved[a.t] = target;
            if (!moves.has(tri.position)) moves.set(tri.position, new Map());
            moves.get(tri.position).set(i, { moved, inverse: invertAffine(tri.world) });
          });
      }
    }
  }
assert(corners > 0, "No open panel corners found");
let vertices = 0;
for (const [position, m] of moves)
  for (const [i, { moved, inverse }] of m) {
    position.setElement(i, inverse(moved));
    vertices++;
  }
doc.getRoot().setExtras({ ...doc.getRoot().getExtras(), panelCornersSealed: true });
doc
  .createExtension(EXTMeshoptCompression)
  .setRequired(true)
  .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write(output, doc);
const written = await io.read(output);
assert.deepEqual(inventory(written), original, "Texture bytes or scene topology changed");
const uniq = [...new Set(where.map(([x, z]) => `${x.toFixed(2)},${z.toFixed(2)}`))];
console.log(JSON.stringify({ corners: uniq.length, vertices, at: uniq }));
