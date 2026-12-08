/**
 * The Skyline towers' far storeys made as Downtown's are (owner, 2026-12-08: "something is still
 * incorrect with the two dark/black sky apartments. LOD issue? they blinking from far distance
 * and does not follow the other fixes we did to the sky apartments to not change color").
 *
 * A tower is a stack of storey placements (skyline.ts), 3.6 m apart; each storey's far LOD a
 * tube of four walls on the far atlas (far-facades-v12). Two things set the three towers of
 * 2026-12-05 (sky-basalt, sky-spire, sky-terrace: lobby, floors, roof) apart from the rest:
 *
 *  - Their colours. A far LOD's vertex colour is what it fades to where its picture is too small
 *    to read (props-renderer.ts farFacadeMaterial, FAR_FACADE_FADE) and what its box beyond the
 *    far ring is painted (far-buildings.ts proxyShape). Elsewhere it is within a seventh of the
 *    picture's own mean (Downtown's condo, office and brick storeys 1.08–1.13×); the basalt and
 *    spire storeys' were twice and 2.3 times as light as their pictures (0.26 and 0.34 against
 *    0.13 and 0.15, linear): the two dark towers turned pale grey from 2–3 km and stood as pale
 *    boxes past 4 km, flicking between the two as the plane moved along that ring. Here each
 *    vertex takes the picture's own colour and glass share: the mean, over the faces it is on
 *    (by area), of the atlas under them: its texels' colour, and the share that is not glass as
 *    facade-glass.ts reads their alpha.
 *  - Their seams. Downtown's far storeys hang their walls 6 cm over the storey below
 *    (build_condo.mjs farSlice). These stopped at the storey's floor: two storeys met edge to
 *    edge, each by its own instance matrix, and the open tube let the sky and the ground through
 *    a hairline along each storey. Here every wall vertex at the lowest level moves HANG down
 *    and INSET in behind its face (behind the wall below, not in its plane, where two rows of
 *    the atlas would fight for one depth; 2 cm is ten times the depth step 3 km off). Level faces
 *    stay. The picture stretches by HANG over 3.6 m (under 2 %).
 *
 *   node art/blender/br/far_storeys.mjs <tag> <atlas.webp> <id> [<id> …]
 *
 * Writes <id>.<tag>.lod<N>.glb for each model's last LOD and points the live and base manifests
 * at them (model-files.mjs editedManifests).
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { clearNodeTransform, dequantize, meshopt, prune } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";
import { editedManifests, modelFile } from "./model-files.mjs";

/** facade-glass.ts FACADE_GLASS: an atlas texel's alpha where none of it is glass, and all. */
const FACADE_GLASS = { none: 255, all: 128 };

export const HANG = 0.06;
export const INSET = 0.02;
/** Samples a face's picture is read at: a triangular grid of this many a side. */
const GRID = 24;

const [tag, atlasFile, ...ids] = process.argv.slice(2);
if (!tag || !atlasFile || !ids.length) {
  console.error("usage: far_storeys.mjs <tag> <atlas.webp> <id> [<id> …]");
  process.exit(1);
}
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const atlasImage = sharp(atlasFile).ensureAlpha();
const { width: W, height: H } = await atlasImage.metadata();
const atlas = await atlasImage.raw().toBuffer();
// The atlas is sRGB; vertex colours are linear (the renderer takes COLOR_0 as it is).
const linear = (s) => {
  const c = s / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
/**
 * The picture under a face (UVs as the files hold them: top-down rows), as a far LOD's vertex
 * colour holds it: the texels' own colour (linear), and the share that is not glass (a texel's
 * alpha is FACADE_GLASS.none where none of it is glass, .all where all of it is: facade-glass.ts).
 */
function picture(uv) {
  let r = 0,
    g = 0,
    b = 0,
    glass = 0,
    n = 0;
  for (let i = 0; i < GRID; i++)
    for (let j = 0; i + j < GRID; j++) {
      const s = (i + 1 / 3) / GRID,
        t = (j + 1 / 3) / GRID;
      const u = uv[0][0] + (uv[1][0] - uv[0][0]) * s + (uv[2][0] - uv[0][0]) * t;
      const v = uv[0][1] + (uv[1][1] - uv[0][1]) * s + (uv[2][1] - uv[0][1]) * t;
      const x = Math.min(W - 1, Math.max(0, Math.floor(u * W))),
        y = Math.min(H - 1, Math.max(0, Math.floor(v * H)));
      const o = (y * W + x) * 4;
      r += linear(atlas[o]);
      g += linear(atlas[o + 1]);
      b += linear(atlas[o + 2]);
      glass += Math.min(
        1,
        Math.max(0, (FACADE_GLASS.none - atlas[o + 3]) / (FACADE_GLASS.none - FACADE_GLASS.all)),
      );
      n++;
    }
  return n ? [r / n, g / n, b / n, 1 - glass / n] : null;
}

const dir = "public/fps/br/models";
const manifests = editedManifests().map((f) => [
  f,
  JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")),
]);
const done = new Map();
for (const id of ids) {
  const entry = manifests[0][1].models[id];
  if (!entry) throw new Error(`${id}: not in ${manifests[0][0]}`);
  const level = entry.lods.length - 1;
  if (!entry.lods[level].farFacade) throw new Error(`${id}: its last LOD is not on the far atlas`);
  const src = entry.lods[level].file;
  const out = `/fps/br/models/${id}.${tag}.lod${level}.glb`;
  if (src === out) throw new Error(`${id}: already ${tag}`);
  const doc = await io.read(modelFile(src));
  await doc.transform(dequantize());
  for (const node of doc.getRoot().listNodes()) if (node.getMesh()) clearNodeTransform(node);
  const prims = doc
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives());
  let lowest = Infinity;
  for (const p of prims) {
    const pos = p.getAttribute("POSITION");
    for (let i = 0; i < pos.getCount(); i++) lowest = Math.min(lowest, pos.getElement(i, [])[1]);
  }
  let hung = 0,
    before = [0, 0, 0, 0],
    after = [0, 0, 0, 0];
  for (const p of prims) {
    const pos = p.getAttribute("POSITION"),
      uv = p.getAttribute("TEXCOORD_0"),
      col = p.getAttribute("COLOR_0");
    if (!uv || !col || col.getElementSize() !== 4)
      throw new Error(`${id}: a far LOD needs TEXCOORD_0 and a four-part COLOR_0`);
    const idx = p.getIndices();
    const n = idx ? idx.getCount() : pos.getCount();
    const at = (k) => (idx ? idx.getScalar(k) : k);
    const wall = new Map(),
      paint = new Map();
    for (let k = 0; k + 2 < n; k += 3) {
      const I = [at(k), at(k + 1), at(k + 2)];
      const [a, b, c] = I.map((i) => pos.getElement(i, []));
      const u = b.map((v, j) => v - a[j]),
        w = c.map((v, j) => v - a[j]);
      const nx = u[1] * w[2] - u[2] * w[1],
        ny = u[2] * w[0] - u[0] * w[2],
        nz = u[0] * w[1] - u[1] * w[0];
      const len = Math.hypot(nx, ny, nz);
      if (!(len > 0)) continue;
      // Its picture, for its vertices' colours (by area).
      const pic = picture(I.map((i) => uv.getElement(i, [])));
      if (pic)
        for (const i of I) {
          const s = paint.get(i) ?? [0, 0, 0, 0, 0];
          for (let q = 0; q < 4; q++) s[q] += pic[q] * len;
          s[4] += len;
          paint.set(i, s);
        }
      // An upright face's vertices at the lowest level, with its outward normal.
      if (Math.abs(ny / len) > 0.05) continue;
      for (const i of I)
        if (Math.abs(pos.getElement(i, [])[1] - lowest) < 1e-4) {
          const s = wall.get(i) ?? [0, 0];
          wall.set(i, [s[0] + nx / len, s[1] + nz / len]);
        }
    }
    for (const [i, s] of paint) {
      const was = col.getElement(i, []);
      const now = [s[0] / s[4], s[1] / s[4], s[2] / s[4], s[3] / s[4]];
      for (let q = 0; q < 4; q++) {
        before[q] += was[q] / col.getCount();
        after[q] += now[q] / col.getCount();
      }
      col.setElement(i, now);
    }
    for (const [i, [nx, nz]] of wall) {
      const v = pos.getElement(i, []);
      const l = Math.hypot(nx, nz) || 1;
      v[0] -= (nx / l) * INSET;
      v[1] -= HANG;
      v[2] -= (nz / l) * INSET;
      pos.setElement(i, v);
      hung++;
    }
  }
  if (!hung) throw new Error(`${id}: no wall at its lowest level (${lowest})`);
  await doc.transform(
    prune({ keepAttributes: true }),
    meshopt({ encoder: MeshoptEncoder, level: "medium" }),
  );
  await io.write(path.join("public", out), doc);
  done.set(src, out);
  const f = (c) => c.map((x) => x.toFixed(3)).join(" ");
  console.log(
    `${id} lod${level}: colour ${f(before)} → ${f(after)}; ${hung} wall vertices hung ${HANG} m → ${out}`,
  );
}
for (const [file, manifest] of manifests) {
  for (const m of Object.values(manifest.models))
    m.lods = m.lods.map((lod) =>
      done.has(lod.file)
        ? {
            ...lod,
            file: done.get(lod.file),
            kB: Math.round(fs.statSync(path.join("public", done.get(lod.file))).size / 1024),
          }
        : lod,
    );
  fs.writeFileSync(
    path.join(dir, file),
    file === "models.json" ? JSON.stringify(manifest, null, 1) + "\n" : JSON.stringify(manifest),
  );
}
