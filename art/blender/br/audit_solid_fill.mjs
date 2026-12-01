/**
 * Invisible walls round props (owner, 2026-11-29: "there is some invisible wall around all these
 * military boxes fix"; bullet holes in the air between the crates at Island Airfield). A prop
 * with "solid" collision (build_collision.mjs) is one box round the whole model: right for a
 * crate, a container or a barrier, wrong for a model that is a group of things with air between
 * them (the "pallets" model: an open crate, a lid and a stack, 2.4 × 3.7 m of box round them).
 *
 * For every model whose collision is a single box, this rasterises the LOD0 mesh from above on
 * a CELL grid (each cell's top and bottom) and reports how much of the box the mesh fills: the
 * footprint (cells with anything in them) and the volume under the mesh's top (columns). With
 * --write=<spec.json> the models under both limits get "columns" collision instead (each filled
 * cell a column from the mesh's bottom there to its top, cells of the same height merged into
 * boxes), as a patch_collision.mjs spec on top of the live revision.
 *
 *   node art/blender/br/audit_solid_fill.mjs [--write=art/br/collision-patch-fill-v1.json]
 *     [--base=more-v2] [--version=fix-v1] [--footprint=0.7] [--volume=0.45] [--min=0.4]
 *
 * --ids=a,b (owner, 2026-12-01: "creates still have the invisible wall that be shoot on"): those
 * models' collision, whatever it is (a voxel build's 30 cm cells round a pile of crates: rows of
 * boxes standing in the gaps between them and up to 30 cm proud of every face), becomes the
 * columns of what is drawn on a --cell grid (default 10 cm), every box replaced.
 * --models=<rev> reads the models manifest of another revision than the collision's (--base).
 * --solid=a,b: of those, the ones whose columns all stand on the floor (a tarp over a pile, its
 * crates not drawn under it: solid to the ground, not a sheet at the tarp's height).
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import { modelFile } from "./model-files.mjs";

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const BASE = arg("base", "more-v2");
const VERSION = arg("version", "fix-v1");
const FOOTPRINT = Number(arg("footprint", "0.7"));
const VOLUME = Number(arg("volume", "0.45"));
/** Boxes smaller than this (m³) are left alone: a few cm of air round a bucket is no wall. */
const MIN_VOLUME = Number(arg("min", "0.4"));
/** The grid (m) the mesh is measured on; a model's columns go coarser (CELLS) until they fit
 * in MAX_BOXES (the island's collision payload has a budget: tests/br-static-world.test.ts). */
const CELL = 0.1;
const CELLS = [0.1, 0.15, 0.2, 0.3, 0.4, 0.6];
const MAX_BOXES = Number(arg("max", "48"));
/** Column tops are rounded to this (m) so neighbouring cells merge into boxes. */
const STEP = 0.1;
/**
 * Left as one box on purpose: obstacles that are meant to stop a body across their gaps (the
 * barriers, the HESCO line, the hedgehogs and tetrapods), and a tent (its canvas is a wall).
 */
const KEEP = new Set([
  "police-barrier",
  "crowd-barrier",
  "road-barrier",
  "hesco",
  "cheval-de-frise",
  "tetrapod",
  "tent-canvas",
]);
const IDS = arg("ids", "") ? arg("ids", "").split(",") : null;
const ID_CELL = Number(arg("cell", "0.1"));
const SOLID = new Set(arg("solid", "").split(","));
const dir = "public/fps/br/models";
const manifest = JSON.parse(
  fs.readFileSync(path.join(dir, `models.${arg("models", BASE)}.json`), "utf8"),
);
const collision = JSON.parse(fs.readFileSync(path.join(dir, `collision.${BASE}.json`), "utf8"));
for (const id of collision.seeThrough ?? []) KEEP.add(id);
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder });

async function triangles(file) {
  const doc = await io.read(file);
  const out = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const p of mesh.listPrimitives()) {
      if (p.getMode() !== 4) continue;
      const pos = p.getAttribute("POSITION");
      const idx = p.getIndices();
      const n = idx ? idx.getCount() : pos.getCount();
      const v = [0, 0, 0];
      const at = (i) => {
        pos.getElement(i, v);
        return [
          m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12],
          m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13],
          m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14],
        ];
      };
      for (let i = 0; i + 2 < n; i += 3)
        out.push([
          at(idx ? idx.getScalar(i) : i),
          at(idx ? idx.getScalar(i + 1) : i + 1),
          at(idx ? idx.getScalar(i + 2) : i + 2),
        ]);
    }
  }
  return out;
}

/** Each cell's highest and lowest point of the mesh (surface sampled finer than a cell). */
function columns(tris, box, CELL) {
  const [x0, , z0, x1, , z1] = box;
  const nx = Math.max(1, Math.ceil((x1 - x0) / CELL)),
    nz = Math.max(1, Math.ceil((z1 - z0) / CELL));
  const top = new Float32Array(nx * nz).fill(-Infinity),
    bottom = new Float32Array(nx * nz).fill(Infinity);
  const step = CELL / 3;
  for (const [a, b, c] of tris) {
    const ab = Math.hypot(b[0] - a[0], b[2] - a[2], b[1] - a[1]),
      ac = Math.hypot(c[0] - a[0], c[2] - a[2], c[1] - a[1]);
    const nu = Math.max(1, Math.ceil(ab / step)),
      nv = Math.max(1, Math.ceil(ac / step));
    for (let i = 0; i <= nu; i++)
      for (let j = 0; j <= nv; j++) {
        const u = i / nu,
          w = j / nv;
        if (u + w > 1.0001) continue;
        const x = a[0] + (b[0] - a[0]) * u + (c[0] - a[0]) * w,
          y = a[1] + (b[1] - a[1]) * u + (c[1] - a[1]) * w,
          z = a[2] + (b[2] - a[2]) * u + (c[2] - a[2]) * w;
        const cx = Math.min(nx - 1, Math.max(0, Math.floor((x - x0) / CELL))),
          cz = Math.min(nz - 1, Math.max(0, Math.floor((z - z0) / CELL)));
        const k = cz * nx + cx;
        if (y > top[k]) top[k] = y;
        if (y < bottom[k]) bottom[k] = y;
      }
  }
  return { nx, nz, top, bottom };
}

/** Filled cells as boxes: equal (rounded) bottom and top merged along x, then z. */
function mergeColumns({ nx, nz, top, bottom }, box, CELL, floor = false) {
  const [x0, , z0] = box;
  const q = (v) => Math.round(v / STEP) * STEP;
  const lo = new Float32Array(nx * nz),
    hi = new Float32Array(nx * nz);
  for (let k = 0; k < nx * nz; k++) {
    if (top[k] === -Infinity) continue;
    // A column stands on the box's floor unless the mesh's lowest point there is well above it
    // (an overhang: the open lid, a shelf): then it starts there.
    lo[k] = !floor && bottom[k] - box[1] > 0.25 ? q(bottom[k]) : box[1];
    hi[k] = Math.max(lo[k] + STEP, q(top[k]) + (q(top[k]) < top[k] ? STEP : 0));
  }
  const used = new Uint8Array(nx * nz);
  const out = [];
  const same = (a, b) => top[b] !== -Infinity && !used[b] && lo[a] === lo[b] && hi[a] === hi[b];
  for (let z = 0; z < nz; z++)
    for (let x = 0; x < nx; x++) {
      const k = z * nx + x;
      if (top[k] === -Infinity || used[k]) continue;
      let x1 = x;
      while (x1 + 1 < nx && same(k, z * nx + x1 + 1)) x1++;
      let z1 = z;
      for (;;) {
        if (z1 + 1 >= nz) break;
        let ok = true;
        for (let xx = x; xx <= x1 && ok; xx++) ok = same(k, (z1 + 1) * nx + xx);
        if (!ok) break;
        z1++;
      }
      for (let zz = z; zz <= z1; zz++) for (let xx = x; xx <= x1; xx++) used[zz * nx + xx] = 1;
      const r = (v) => Math.round(v * 1000) / 1000;
      out.push([
        r(x0 + x * CELL),
        r(lo[k]),
        r(z0 + z * CELL),
        r(Math.min(box[3], x0 + (x1 + 1) * CELL)),
        r(Math.min(box[4], hi[k])),
        r(Math.min(box[5], z0 + (z1 + 1) * CELL)),
      ]);
    }
  return out;
}

const rows = [];
const spec = {
  base: BASE,
  ...(arg("models", "") ? { modelsBase: arg("models", "") } : {}),
  version: VERSION,
  revision: VERSION,
  models: {},
};
if (IDS) {
  for (const id of IDS) {
    const boxes = collision.models[id];
    const disk = modelFile(manifest.models[id].lods[0].file);
    const tris = await triangles(disk);
    // Round the mesh (on the ground: nothing under the floor).
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const t of tris)
      for (const p of t)
        for (let k = 0; k < 3; k++) {
          box[k] = Math.min(box[k], p[k]);
          box[k + 3] = Math.max(box[k + 3], p[k]);
        }
    box[1] = Math.max(0, box[1]);
    const replacement = mergeColumns(columns(tris, box, ID_CELL), box, ID_CELL, SOLID.has(id));
    spec.models[id] = boxes.map((b, i) => ({
      replace: b,
      with: i === 0 ? replacement : [],
      ...(i === 0
        ? { why: `${boxes.length} boxes round a pile: the columns of what is drawn (${ID_CELL} m)` }
        : {}),
    }));
    console.log(`${id.padEnd(28)} ${boxes.length} boxes → ${replacement.length}`);
  }
  const out = arg("write", "");
  if (out) {
    fs.writeFileSync(out, JSON.stringify(spec, null, 1));
    console.log("wrote", out);
  }
  process.exit(0);
}
for (const [id, boxes] of Object.entries(collision.models)) {
  if (!Array.isArray(boxes) || boxes.length !== 1) continue;
  const box = boxes[0];
  const vol = (box[3] - box[0]) * (box[4] - box[1]) * (box[5] - box[2]);
  if (vol < MIN_VOLUME) continue;
  const entry = manifest.models[id];
  const file = entry?.lods?.[0]?.file;
  if (!file) continue;
  const disk = modelFile(file);
  if (!fs.existsSync(disk)) continue;
  let tris;
  try {
    tris = await triangles(disk);
  } catch {
    continue;
  }
  const col = columns(tris, box, CELL);
  let filled = 0,
    under = 0;
  for (let k = 0; k < col.top.length; k++)
    if (col.top[k] !== -Infinity) {
      filled++;
      under += Math.max(0, col.top[k] - box[1]);
    }
  const footprint = filled / col.top.length;
  const volume = (under * CELL * CELL) / vol;
  rows.push({ id, vol, footprint, volume });
  if (footprint < FOOTPRINT && volume < VOLUME && !KEEP.has(id)) {
    let replacement = null;
    for (const cell of CELLS) {
      replacement = mergeColumns(cell === CELL ? col : columns(tris, box, cell), box, cell);
      if (replacement.length <= MAX_BOXES) break;
    }
    if (replacement.length > MAX_BOXES) continue;
    spec.models[id] = [
      {
        replace: box,
        with: replacement,
        why: `one box round a group (footprint ${(footprint * 100).toFixed(0)} %, volume ${(volume * 100).toFixed(0)} %): its columns instead`,
      },
    ];
  }
}
rows.sort((a, b) => a.footprint * a.volume - b.footprint * b.volume);
for (const r of rows.slice(0, Number(arg("show", "40"))))
  console.log(
    `${r.id.padEnd(28)} box ${r.vol.toFixed(2).padStart(7)} m³  footprint ${(r.footprint * 100).toFixed(0).padStart(3)} %  volume ${(r.volume * 100).toFixed(0).padStart(3)} %${spec.models[r.id] ? `  → ${spec.models[r.id][0].with.length} boxes` : ""}`,
  );
console.log(
  `${rows.length} single-box models measured, ${Object.keys(spec.models).length} under both limits`,
);
const out = arg("write", "");
if (out) {
  fs.writeFileSync(out, JSON.stringify(spec, null, 1));
  console.log("wrote", out);
}
