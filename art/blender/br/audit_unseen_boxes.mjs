/**
 * Invisible walls inside a model (owner, 2026-11-29: "garage invisible wall on side fix"): its
 * collision boxes against what is drawn. Every box's faces are sampled every SAMPLE m; a sample
 * counts as seen when a drawn triangle (LOD0) passes within NEAR m of it. A box with a face no
 * drawn surface lies on (more than `--face` of it unseen) stops a player or a bullet where
 * nothing is drawn: it is listed with the share of each face that is unseen.
 *
 *   node art/blender/br/audit_unseen_boxes.mjs <model id> [--base=more-v2] [--face=0.6]
 *     [--min=0.25]   (the smallest face area, m², worth reporting)
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import { modelFile } from "./model-files.mjs";

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const ids = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const BASE = arg("base", "more-v2");
const FACE = Number(arg("face", "0.6"));
const MIN_AREA = Number(arg("min", "0.25"));
const SAMPLE = 0.25,
  NEAR = 0.12,
  VOX = 0.1;
const dir = "public/fps/br/models";
const manifest = JSON.parse(fs.readFileSync(path.join(dir, `models.${BASE}.json`), "utf8"));
const collision = JSON.parse(fs.readFileSync(path.join(dir, `collision.${BASE}.json`), "utf8"));
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder });

/** Voxels (VOX m) every drawn triangle passes through. */
async function drawn(file) {
  const doc = await io.read(file);
  const set = new Set();
  const key = (x, y, z) => `${Math.floor(x / VOX)},${Math.floor(y / VOX)},${Math.floor(z / VOX)}`;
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
      for (let i = 0; i + 2 < n; i += 3) {
        const a = at(idx ? idx.getScalar(i) : i),
          b = at(idx ? idx.getScalar(i + 1) : i + 1),
          c = at(idx ? idx.getScalar(i + 2) : i + 2);
        const ab = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]),
          ac = Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
        const nu = Math.max(1, Math.ceil(ab / (VOX / 2))),
          nv = Math.max(1, Math.ceil(ac / (VOX / 2)));
        for (let s = 0; s <= nu; s++)
          for (let t = 0; t <= nv; t++) {
            const u = s / nu,
              w = t / nv;
            if (u + w > 1.0001) continue;
            set.add(
              key(
                a[0] + (b[0] - a[0]) * u + (c[0] - a[0]) * w,
                a[1] + (b[1] - a[1]) * u + (c[1] - a[1]) * w,
                a[2] + (b[2] - a[2]) * u + (c[2] - a[2]) * w,
              ),
            );
          }
      }
    }
  }
  return set;
}

for (const id of ids) {
  const file = manifest.models[id]?.lods?.[0]?.file;
  if (!file) {
    console.log(id, "not in the manifest");
    continue;
  }
  const seen = await drawn(modelFile(file));
  const r = Math.ceil(NEAR / VOX);
  const near = (x, y, z) => {
    const cx = Math.floor(x / VOX),
      cy = Math.floor(y / VOX),
      cz = Math.floor(z / VOX);
    for (let dx = -r; dx <= r; dx++)
      for (let dy = -r; dy <= r; dy++)
        for (let dz = -r; dz <= r; dz++)
          if (seen.has(`${cx + dx},${cy + dy},${cz + dz}`)) return true;
    return false;
  };
  const boxes = collision.models[id] ?? [];
  let listed = 0;
  boxes.forEach((b, i) => {
    const faces = [];
    // Six faces: axis, which end, and the other two axes' ranges.
    for (const axis of [0, 1, 2])
      for (const end of [0, 1]) {
        const u = (axis + 1) % 3,
          w = (axis + 2) % 3;
        const lu = b[u + 3] - b[u],
          lw = b[w + 3] - b[w];
        if (lu * lw < MIN_AREA) continue;
        let n = 0,
          unseen = 0;
        const nu = Math.max(1, Math.round(lu / SAMPLE)),
          nw = Math.max(1, Math.round(lw / SAMPLE));
        for (let s = 0; s < nu; s++)
          for (let t = 0; t < nw; t++) {
            const p = [0, 0, 0];
            p[axis] = b[axis + end * 3];
            p[u] = b[u] + ((s + 0.5) / nu) * lu;
            p[w] = b[w] + ((t + 0.5) / nw) * lw;
            n++;
            if (!near(p[0], p[1], p[2])) unseen++;
          }
        if (unseen / n > FACE)
          faces.push(`${"xyz"[axis]}${end ? "+" : "-"} ${((unseen / n) * 100).toFixed(0)}%`);
      }
    if (faces.length) {
      listed++;
      console.log(
        `${id} box ${i} [${b.map((v) => v.toFixed(2)).join(", ")}] unseen: ${faces.join(", ")}`,
      );
    }
  });
  console.log(`${id}: ${boxes.length} boxes, ${listed} with a face nothing is drawn on`);
}
