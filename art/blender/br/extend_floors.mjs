/**
 * Floors carried to their walls (owner, 2026-11-29: "gap at the floor inside a bunker look alike
 * building", "other ground floor gap at the island airfield"): the rural set's quonset and
 * stores, the fire station, the car showroom and the chapel were given a walkable floor (the
 * "Access floor and steps" quad, repair_building_access.mjs) that stops short of their walls, the
 * ground showing in a strip between (audit_floor_gaps.mjs). Each side of that quad moves out over
 * the gap the audit finds beside it, to the wall (LOD0 and LOD1: the same triangles).
 *
 *   node art/blender/br/extend_floors.mjs <tag> <id …>
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { meshopt, prune } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { audit } from "./audit_floor_gaps.mjs";
import { editedManifests, modelFile } from "./model-files.mjs";

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const [tag, ...ids] = process.argv.slice(2);
if (!tag || !ids.length) throw new Error("usage: extend_floors.mjs <tag> <id …>");
const dir = "public/fps/br/models";
/** How far past the floor's edge the gap may reach and still be the floor's own (m). */
const REACH = 0.65;
const apply = (M, [x, y, z]) => [
  M[0] * x + M[4] * y + M[8] * z + M[12],
  M[1] * x + M[5] * y + M[9] * z + M[13],
  M[2] * x + M[6] * y + M[10] * z + M[14],
];

/** The floor quad's new sides from the gap cells beside it. */
function sides(rect, gap, cell) {
  const [x0, z0, x1, z1] = rect;
  const out = [x0, z0, x1, z1];
  for (const [i, j] of gap) {
    const cx0 = i * cell,
      cx1 = cx0 + cell,
      cz0 = j * cell,
      cz1 = cz0 + cell;
    const alongX = cz1 > z0 && cz0 < z1,
      alongZ = cx1 > x0 && cx0 < x1;
    if (alongX && cx1 <= x0 + 0.01 && x0 - cx0 <= REACH) out[0] = Math.min(out[0], cx0);
    if (alongX && cx0 >= x1 - 0.01 && cx1 - x1 <= REACH) out[2] = Math.max(out[2], cx1);
    if (alongZ && cz1 <= z0 + 0.01 && z0 - cz0 <= REACH) out[1] = Math.min(out[1], cz0);
    if (alongZ && cz0 >= z1 - 0.01 && cz1 - z1 <= REACH) out[3] = Math.max(out[3], cz1);
  }
  return out;
}

async function patch(src, out, gap, cell, floors = []) {
  const doc = await io.read(modelFile(src));
  let moved = 0;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const W = node.getWorldMatrix();
    if ([1, 2, 4, 6, 8, 9].some((k) => Math.abs(W[k]) > 1e-9)) throw new Error("a rotated node");
    const inv = ([x, y, z]) => [(x - W[12]) / W[0], (y - W[13]) / W[5], (z - W[14]) / W[10]];
    for (const prim of mesh.listPrimitives()) {
      if (!/access floor/i.test(prim.getMaterial()?.getName() ?? "")) continue;
      const pos = prim.getAttribute("POSITION"),
        idx = prim.getIndices();
      const count = pos.getCount();
      const P = Array.from({ length: count }, (_, k) => apply(W, pos.getElement(k, [])));
      const n = idx ? idx.getCount() : count;
      // The ground-level quads: two upward triangles sharing their four corners.
      const groups = new Map();
      for (let t = 0; t + 2 < n; t += 3) {
        const ks = [0, 1, 2].map((q) => (idx ? idx.getScalar(t + q) : t + q));
        const ys = ks.map((k) => P[k][1]);
        if (Math.max(...ys) - Math.min(...ys) > 0.01 || ys[0] > 0.5) continue;
        const y = ys[0].toFixed(2);
        const g = groups.get(y) ?? new Set();
        for (const k of ks) g.add(k);
        groups.set(y, g);
      }
      for (const g of groups.values()) {
        const ks = [...g];
        const xs = ks.map((k) => P[k][0]),
          zs = ks.map((k) => P[k][2]);
        const rect = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
        const to = sides(rect, gap, cell);
        floors.push({ y: P[ks[0]][1], rect, to });
        for (const k of ks) {
          const p = P[k];
          const nx =
            Math.abs(p[0] - rect[0]) < 0.01
              ? to[0]
              : Math.abs(p[0] - rect[2]) < 0.01
                ? to[2]
                : p[0];
          const nz =
            Math.abs(p[2] - rect[1]) < 0.01
              ? to[1]
              : Math.abs(p[2] - rect[3]) < 0.01
                ? to[3]
                : p[2];
          if (nx !== p[0] || nz !== p[2]) moved++;
          P[k] = [nx, p[1], nz];
        }
        console.log(
          `${src}: floor ${rect.map((v) => v.toFixed(2)).join(",")} → ${to.map((v) => v.toFixed(2)).join(",")}`,
        );
      }
      pos.setNormalized(false);
      pos.setArray(new Float32Array(P.map(inv).flat()));
    }
  }
  await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  await io.write(path.join("public", out), doc);
  return moved;
}

const manifests = editedManifests().map((f) => [
  f,
  JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")),
]);
for (const id of ids) {
  const found = await audit(id);
  if (!found || !found.cells) {
    console.log(`${id}: no gap`);
    continue;
  }
  const model = manifests[0][1].models[id];
  const done = new Map();
  const floors = [];
  for (const level of [0, 1]) {
    const src = model.lods[level].file;
    const out = `/fps/br/models/${id}.${tag}.lod${level}.glb`;
    const tmp = src === out ? `/fps/br/models/${id}.${tag}-src.lod${level}.glb` : null;
    if (tmp) fs.copyFileSync(path.join("public", src), path.join("public", tmp));
    const moved = await patch(tmp ?? src, out, found.xs, found.cell, level === 0 ? floors : []);
    if (tmp) fs.unlinkSync(path.join("public", tmp));
    if (!moved && level === 0) console.log(`${id}: lod0 floor not moved`);
    done.set(level, out);
  }
  for (const [file, manifest] of manifests) {
    const m = manifest.models[id];
    if (!m) continue;
    for (const [level, out] of done) if (m.lods[level]) m.lods[level].file = out;
    fs.writeFileSync(path.join(dir, file), JSON.stringify(manifest));
  }
  // The floor's collision (its slab under the drawn quad, top at the quad) to the same sides.
  const live = /\bcollision:\s*"\/fps\/br\/models\/(collision\.[\w.-]+\.json)"/.exec(
    fs.readFileSync("src/lib/fps/br/world.ts", "utf8"),
  )[1];
  const collision = JSON.parse(fs.readFileSync(path.join(dir, live), "utf8"));
  const boxes = collision.models[id] ?? [];
  let grown = 0;
  for (const { y, rect, to } of floors)
    for (const b of boxes) {
      if (Math.abs(b[4] - y) > 0.03) continue;
      // A box under the quad's own area (the slab, or one of its strips), grown where it met
      // the quad's edge.
      if (
        b[0] < rect[0] - 0.05 ||
        b[3] > rect[2] + 0.05 ||
        b[2] < rect[1] - 0.05 ||
        b[5] > rect[3] + 0.05
      )
        continue;
      if (Math.abs(b[0] - rect[0]) < 0.05) b[0] = to[0];
      if (Math.abs(b[3] - rect[2]) < 0.05) b[3] = to[2];
      if (Math.abs(b[2] - rect[1]) < 0.05) b[2] = to[1];
      if (Math.abs(b[5] - rect[3]) < 0.05) b[5] = to[3];
      grown++;
    }
  fs.writeFileSync(path.join(dir, live), JSON.stringify(collision));
  console.log(`${id}: ${grown} floor collision boxes carried to the walls`);
}
