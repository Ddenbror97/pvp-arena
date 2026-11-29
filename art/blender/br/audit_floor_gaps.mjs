/**
 * Floors short of their walls (owner, 2026-11-29: "gap at the floor inside a bunker look alike
 * building" (the quonset), "other ground floor gap at the island airfield"): the ground showing
 * in a strip between a building's floor and its wall. The LOD0 mesh is binned from above on a
 * CELL grid: a cell is "floor" where an upward face lies at floor height (FLOOR_Y), "wall" where
 * an upright face rises past 1.5 m. A strip of cells with neither, between a floor cell and a
 * wall cell no more than REACH apart along a row or a column, is a gap. Per model: the gap's
 * cells, how wide it is, and the floor's top there.
 *
 *   node art/blender/br/audit_floor_gaps.mjs [ids…] [--all] [--class=building]
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import { pathToFileURL } from "node:url";
import { modelFile } from "./model-files.mjs";

const CELL = 0.05,
  FLOOR_Y = [-0.3, 1.2],
  REACH = 0.6;
const dir = "public/fps/br/models";
const world = fs.readFileSync("src/lib/fps/br/world.ts", "utf8");
const live = /\bmodels:\s*"\/fps\/br\/models\/(models\.[\w.-]+\.json)"/.exec(world)[1];
const manifest = JSON.parse(fs.readFileSync(path.join(dir, live), "utf8"));
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder });

/** A model's gap cells (CELL m, model space) between its floor and its walls; null if unknown. */
export async function audit(id) {
  const file = manifest.models[id]?.lods?.[0]?.file;
  if (!file) return null;
  const doc = await io.read(modelFile(file));
  const floor = new Map(),
    wall = new Set();
  let min = [Infinity, Infinity],
    max = [-Infinity, -Infinity];
  const key = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const M = node.getWorldMatrix();
    const tf = (v) => [
      M[0] * v[0] + M[4] * v[1] + M[8] * v[2] + M[12],
      M[1] * v[0] + M[5] * v[1] + M[9] * v[2] + M[13],
      M[2] * v[0] + M[6] * v[1] + M[10] * v[2] + M[14],
    ];
    for (const p of mesh.listPrimitives()) {
      if (p.getMode() !== 4) continue;
      const pos = p.getAttribute("POSITION"),
        idx = p.getIndices(),
        v = [0, 0, 0];
      const n = idx ? idx.getCount() : pos.getCount();
      for (let i = 0; i + 2 < n; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) =>
          tf(pos.getElement(idx ? idx.getScalar(i + k) : i + k, v)),
        );
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
          w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const nx = u[1] * w[2] - u[2] * w[1],
          ny = u[2] * w[0] - u[0] * w[2],
          nz = u[0] * w[1] - u[1] * w[0];
        const len = Math.hypot(nx, ny, nz) || 1;
        const up = Math.abs(ny / len) > 0.9,
          upright = Math.abs(ny / len) < 0.3;
        if (!up && !upright) continue;
        const ys = [a[1], b[1], c[1]];
        if (up && (Math.min(...ys) < FLOOR_Y[0] || Math.max(...ys) > FLOOR_Y[1])) continue;
        if (upright && Math.max(...ys) < 1.5) continue;
        const steps = Math.max(
          1,
          Math.ceil(Math.max(Math.hypot(u[0], u[2]), Math.hypot(w[0], w[2])) / (CELL / 2)),
        );
        for (let s = 0; s <= steps; s++)
          for (let t = 0; t <= steps - s; t++) {
            const x = a[0] + (u[0] * s + w[0] * t) / steps,
              y = a[1] + (u[1] * s + w[1] * t) / steps,
              z = a[2] + (u[2] * s + w[2] * t) / steps;
            const k = key(x, z);
            if (up) floor.set(k, Math.max(floor.get(k) ?? -Infinity, y));
            else if (y < 1.0) wall.add(k);
            min = [Math.min(min[0], x), Math.min(min[1], z)];
            max = [Math.max(max[0], x), Math.max(max[1], z)];
          }
      }
    }
  }
  // Rows and columns: floor … (none)+ … wall, the run of nones no longer than REACH.
  const gap = new Set();
  const i0 = Math.floor(min[0] / CELL),
    i1 = Math.floor(max[0] / CELL),
    j0 = Math.floor(min[1] / CELL),
    j1 = Math.floor(max[1] / CELL);
  const kind = (i, j) => (wall.has(`${i},${j}`) ? "w" : floor.has(`${i},${j}`) ? "f" : "-");
  const scan = (cells) => {
    let last = null,
      run = [];
    for (const [i, j] of cells) {
      const k = kind(i, j);
      if (k === "-") {
        run.push([i, j]);
        continue;
      }
      if (
        run.length &&
        run.length * CELL <= REACH &&
        last &&
        ((last === "f" && k === "w") || (last === "w" && k === "f"))
      )
        for (const [a, b] of run) gap.add(`${a},${b}`);
      last = k;
      run = [];
    }
  };
  for (let j = j0; j <= j1; j++) scan(Array.from({ length: i1 - i0 + 1 }, (_, q) => [i0 + q, j]));
  for (let i = i0; i <= i1; i++) scan(Array.from({ length: j1 - j0 + 1 }, (_, q) => [i, j0 + q]));
  // Thin seams (one cell) are the mesh's own joints: only strips of two cells or more count.
  const xs = [...gap].map((k) => k.split(",").map(Number));
  return { id, cells: gap.size, area: gap.size * CELL * CELL, xs, cell: CELL };
}

const main = import.meta.url === pathToFileURL(process.argv[1] ?? "").href;

if (main) {
  const all = process.argv.includes("--all");
  const ids = all
    ? Object.entries(manifest.models)
        .filter(([, m]) => m.class === "building")
        .map(([id]) => id)
    : process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const rows = [];
  for (const id of ids) {
    const r = await audit(id).catch(() => null);
    if (r && r.area >= 0.15) rows.push(r);
  }
  rows.sort((a, b) => b.area - a.area);
  for (const r of rows) {
    const x = r.xs.map((c) => c[0] * CELL),
      z = r.xs.map((c) => c[1] * CELL);
    console.log(
      `${r.id.padEnd(28)} ${r.area.toFixed(2)} m² of ground between floor and wall  (x ${Math.min(...x).toFixed(2)}…${Math.max(...x).toFixed(2)}, z ${Math.min(...z).toFixed(2)}…${Math.max(...z).toFixed(2)})`,
    );
  }
  console.log(`${ids.length} models checked, ${rows.length} with a gap of 0.15 m² or more`);
}
