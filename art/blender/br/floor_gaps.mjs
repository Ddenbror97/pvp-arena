/**
 * Floors that stop short of their walls (owner, 2026-11-29: "gaps in the building", the
 * barn's shop; the five towns' sweep): the access pass's floor slabs (material "Access floor
 * and steps", repair_building_access.mjs) over 0.25 m high, a floor's size (0.4 m² a face),
 * probed out from each free edge every 0.25 m: where a wall (a collision box at hip height)
 * comes before any drawn floor or step, the ground shows between. Reports the strips; with
 * --spec, writes patch_parts.mjs parts carrying each run of 0.45 m and more to its wall and
 * the boxes under them (floor-gaps-<rev>.json's shape).
 *
 *   node art/blender/br/floor_gaps.mjs <id> … [--spec=out.json]
 */
import fs from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const man = JSON.parse(
  fs.readFileSync("public/fps/br/models/models.polish-v1.json", "utf8"),
).models;
const col = JSON.parse(
  fs.readFileSync("public/fps/br/models/collision.polish-v1.json", "utf8"),
).models;
const ids = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const specOut = process.argv.find((a) => a.startsWith("--spec="))?.slice(7);
const spec = { models: {} },
  boxesOut = {};
for (const id of ids) {
  const doc = await io.read("public" + man[id].lods[0].file);
  const ups = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const M = node.getWorldMatrix();
    for (const p of mesh.listPrimitives()) {
      const pos = p.getAttribute("POSITION"),
        idx = p.getIndices();
      const n = idx ? idx.getCount() : pos.getCount();
      const v = [0, 0, 0];
      const get = (i) => {
        pos.getElement(idx ? idx.getScalar(i) : i, v);
        return [
          M[0] * v[0] + M[4] * v[1] + M[8] * v[2] + M[12],
          M[1] * v[0] + M[5] * v[1] + M[9] * v[2] + M[13],
          M[2] * v[0] + M[6] * v[1] + M[10] * v[2] + M[14],
        ];
      };
      const access = p.getMaterial()?.getName() === "Access floor and steps";
      for (let i = 0; i < n; i += 3) {
        const a = get(i),
          b = get(i + 1),
          c = get(i + 2);
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
          w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const nr = [
          u[1] * w[2] - u[2] * w[1],
          u[2] * w[0] - u[0] * w[2],
          u[0] * w[1] - u[1] * w[0],
        ];
        const L = Math.hypot(...nr);
        if (!L || nr[1] / L < 0.95) continue;
        if (Math.max(a[1], b[1], c[1]) - Math.min(a[1], b[1], c[1]) > 0.02) continue;
        ups.push({ t: [a, b, c], y: a[1], access, area: L / 2 });
      }
    }
  }
  const inTri = (x, z, [a, b, c]) => {
    const s = (p, q) => (q[0] - p[0]) * (z - p[2]) - (q[2] - p[2]) * (x - p[0]);
    const d1 = s(a, b),
      d2 = s(b, c),
      d3 = s(c, a);
    return !((d1 < -1e-6 || d2 < -1e-6 || d3 < -1e-6) && (d1 > 1e-6 || d2 > 1e-6 || d3 > 1e-6));
  };
  const floorAt = (x, z, y) => ups.some((f) => Math.abs(f.y - y) < 0.05 && inTri(x, z, f.t));
  const stepAt = (x, z, y) => ups.some((f) => f.y < y - 0.05 && f.y > y - 0.4 && inTri(x, z, f.t));
  const B = col[id] ?? [];
  const wall = (x, y, z) =>
    B.some((q) => x > q[0] && x < q[3] && z > q[2] && z < q[5] && y > q[1] && y < q[4]);
  // Boundary edges of the access floors.
  const key = (p) => `${p[0].toFixed(3)},${p[2].toFixed(3)},${p[1].toFixed(2)}`;
  const count = new Map();
  for (const f of ups.filter((f) => f.access))
    for (const [p, q] of [
      [f.t[0], f.t[1]],
      [f.t[1], f.t[2]],
      [f.t[2], f.t[0]],
    ]) {
      const k = [key(p), key(q)].sort().join("|");
      count.set(k, (count.get(k) ?? 0) + 1);
    }
  let area = 0;
  const where = [];
  for (const f of ups.filter((f) => f.access && f.y > 0.25 && f.area > 0.4))
    for (const [p, q] of [
      [f.t[0], f.t[1]],
      [f.t[1], f.t[2]],
      [f.t[2], f.t[0]],
    ]) {
      const k = [key(p), key(q)].sort().join("|");
      if (count.get(k) !== 1) continue;
      const len = Math.hypot(q[0] - p[0], q[2] - p[2]);
      if (len < 0.3) continue;
      // Outward normal: away from the face's centroid.
      const cx = (f.t[0][0] + f.t[1][0] + f.t[2][0]) / 3,
        cz = (f.t[0][2] + f.t[1][2] + f.t[2][2]) / 3;
      let nx = (q[2] - p[2]) / len,
        nz = -(q[0] - p[0]) / len;
      const mx = (p[0] + q[0]) / 2,
        mz = (p[2] + q[2]) / 2;
      if ((mx - cx) * nx + (mz - cz) * nz < 0) {
        nx = -nx;
        nz = -nz;
      }
      // Samples every 0.25 m along the edge; runs of them short of a wall by about the same.
      const n = Math.max(2, Math.round(len / 0.25));
      const probe = (t) => {
        const ex = p[0] + (q[0] - p[0]) * t,
          ez = p[2] + (q[2] - p[2]) * t;
        for (let d = 0.05; d <= 0.9; d += 0.05) {
          const x = ex + nx * d,
            z = ez + nz * d;
          if (floorAt(x, z, f.y) || stepAt(x, z, f.y)) return 0;
          if (wall(x, f.y + 0.5, z)) return d;
        }
        return 0;
      };
      const ds = Array.from({ length: n }, (_, k) => probe((k + 0.5) / n));
      for (let k = 0; k < n;) {
        if (ds[k] < 0.12) {
          k++;
          continue;
        }
        let e = k,
          lo = ds[k],
          hi = ds[k];
        while (
          e + 1 < n &&
          ds[e + 1] >= 0.12 &&
          Math.max(hi, ds[e + 1]) - Math.min(lo, ds[e + 1]) <= 0.1
        ) {
          e++;
          lo = Math.min(lo, ds[e]);
          hi = Math.max(hi, ds[e]);
        }
        const t0 = k / n,
          t1 = (e + 1) / n,
          runLen = (t1 - t0) * len;
        area += runLen * lo;
        where.push([
          +(p[0] + (q[0] - p[0]) * t0).toFixed(2),
          +f.y.toFixed(2),
          +(p[2] + (q[2] - p[2]) * t0).toFixed(2),
          +lo.toFixed(2),
        ]);
        if (runLen >= 0.45 && f.y > 0.6) {
          const d = lo + 0.02;
          const a0 = [p[0] + (q[0] - p[0]) * t0, p[2] + (q[2] - p[2]) * t0],
            a1 = [p[0] + (q[0] - p[0]) * t1, p[2] + (q[2] - p[2]) * t1];
          const poly = [
            a0,
            a1,
            [a1[0] + nx * d, a1[1] + nz * d],
            [a0[0] + nx * d, a0[1] + nz * d],
          ].map((v) => v.map((x) => +x.toFixed(3)));
          (spec.models[id] ??= { lods: [0], parts: [] }).parts.push({
            prim: "Access floor and steps",
            poly,
            y: +f.y.toFixed(3),
            why: `${id}: the floor carried to its wall (${d.toFixed(2)} m short)`,
          });
          const xs = poly.map((v) => v[0]),
            zs = poly.map((v) => v[1]);
          (boxesOut[id] ??= []).push([
            Math.min(...xs),
            +(f.y - 0.1).toFixed(3),
            Math.min(...zs),
            Math.max(...xs),
            +f.y.toFixed(3),
            Math.max(...zs),
          ]);
        }
        k = e + 1;
      }
    }
  console.log(
    id.padEnd(22),
    "gap strips",
    area.toFixed(2),
    "m²",
    where
      .slice(0, 4)
      .map((w) => w.join(","))
      .join(" ; "),
  );
}
if (specOut) fs.writeFileSync(specOut, JSON.stringify({ spec, boxes: boxesOut }, null, 1) + "\n");
