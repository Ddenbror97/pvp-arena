/**
 * A model derived from a processed one by a scale per axis, every LOD alike: the same download,
 * cut to another size where its own zip is no longer to hand (world polish, 2026-11-29: the
 * house lots' close-boarded fence and dry stone wall, from the privacy fence and the field
 * walls, at a lot section's 2.4 m and a jumpable height).
 *
 *   node art/blender/br/derive_model.mjs <id> ...        (run from the repo root)
 *
 * Kit entries (art/br/assets/kit.json) with `derive: { from, scale: [sx, sy, sz] }` and
 * `procedural: "art/blender/br/derive_model.mjs"` (process_assets.mjs skips them). The scale is
 * baked into the vertices (no node transform: the renderer instances a node's matrix, and a
 * squashed one would bend the normals); the pivot stays at the bottom centre, the UVs as they
 * were. Writes public/fps/br/models/<id>.lod{0,1,2}.glb and the id's models.json entry (the
 * source's credit), so build_collision.mjs and add_models.mjs take it as any other model.
 */
import fs from "node:fs";
import path from "node:path";
import { ImageUtils, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { clearNodeTransform, dequantize, flatten, meshopt, prune } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";
import { modelFile } from "./model-files.mjs";

const REPO = process.cwd();
const OUT = path.join(REPO, "public/fps/br/models");
const kit = JSON.parse(fs.readFileSync("art/br/assets/kit.json", "utf8"));
const manifestPath = path.join(OUT, "models.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

const triangles = (doc) => {
  let t = 0;
  for (const mesh of doc.getRoot().listMeshes())
    for (const p of mesh.listPrimitives()) {
      const idx = p.getIndices();
      t += (idx ? idx.getCount() : p.getAttribute("POSITION").getCount()) / 3;
    }
  return Math.round(t);
};

const ids = process.argv.slice(2);
if (!ids.length) throw new Error("usage: derive_model.mjs <id> ...");
for (const id of ids) {
  const item = kit.assets.find((a) => a.id === id);
  if (!item?.derive) throw new Error(`${id}: no kit entry with derive`);
  const { from, scale } = item.derive;
  const base = manifest.models[from];
  if (!base) throw new Error(`${id}: ${from} not in models.json`);
  const lods = [];
  for (const [level, lod] of base.lods.entries()) {
    const doc = await io.read(modelFile(lod.file));
    const root = doc.getRoot();
    await doc.transform(dequantize(), flatten());
    // Every mesh node scaled with its own transform, then that transform baked in.
    for (const node of root.listNodes()) {
      if (!node.getMesh()) continue;
      const m = node.getWorldMatrix();
      const s = [
        m[0] * scale[0],
        m[1] * scale[1],
        m[2] * scale[2],
        0,
        m[4] * scale[0],
        m[5] * scale[1],
        m[6] * scale[2],
        0,
        m[8] * scale[0],
        m[9] * scale[1],
        m[10] * scale[2],
        0,
        m[12] * scale[0],
        m[13] * scale[1],
        m[14] * scale[2],
        1,
      ];
      node.setMatrix(s);
      clearNodeTransform(node);
    }
    let min = [Infinity, Infinity, Infinity],
      max = [-Infinity, -Infinity, -Infinity];
    for (const mesh of root.listMeshes())
      for (const p of mesh.listPrimitives()) {
        const pos = p.getAttribute("POSITION");
        const v = [0, 0, 0];
        for (let i = 0; i < pos.getCount(); i++) {
          pos.getElement(i, v);
          for (let k = 0; k < 3; k++) {
            min[k] = Math.min(min[k], v[k]);
            max[k] = Math.max(max[k], v[k]);
          }
        }
      }
    // The textures within the derived model's own class (the kit's `texture`, or its class's):
    // a fence section is a small prop, whatever its source was drawn as. Lower LODs halve it.
    const px = (item.texture ?? kit.budgets[item.class].texture) >> level;
    let texMB = 0;
    for (const t of root.listTextures()) {
      const [w, h] = ImageUtils.getSize(t.getImage(), t.getMimeType()) ?? [0, 0];
      if (Math.max(w, h) > px) {
        const img = sharp(Buffer.from(t.getImage())).resize(px, px, { fit: "inside" });
        const webp = t.getMimeType() === "image/webp";
        const buf = await (webp ? img.webp({ quality: 82 }) : img.png()).toBuffer();
        t.setImage(new Uint8Array(buf));
      }
      const [w2, h2] = ImageUtils.getSize(t.getImage(), t.getMimeType()) ?? [0, 0];
      texMB += (w2 * h2 * 4 * 1.333) / 1048576;
    }
    await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
    const file = `/fps/br/models/${id}.lod${level}.glb`;
    const out = path.join(REPO, "public", file);
    await io.write(out, doc);
    lods.push({
      file,
      tris: triangles(doc),
      draws: lod.draws,
      textureMB: +texMB.toFixed(2),
      kB: Math.round(fs.statSync(out).size / 1024),
      size: [0, 1, 2].map((k) => +(max[k] - min[k]).toFixed(2)),
    });
  }
  manifest.models[id] = {
    title: base.title,
    author: base.author,
    source: base.source,
    licence: base.licence,
    class: item.class,
    ring: item.ring ?? item.class,
    use: item.use,
    scale: base.scale,
    sourceTris: base.sourceTris,
    derivedFrom: from,
    size: lods[0].size,
    lods,
  };
  console.log(
    `${id.padEnd(18)} from ${from}: ${lods.map((l) => l.tris).join(" / ")} tris, size ${lods[0].size.join("×")} m`,
  );
}
// (New ids go at the end: the manifest keeps its order, so a change reads as that model's.)
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 1) + "\n");
