/**
 * Facade atlas bake: photographs the near model of every LOD on a facade atlas from five sides
 * into the shared atlas, with the game's own renderer (scripts/br/facades/entry.ts; see
 * art/blender/br/build_facades.mjs, which writes the layout and the LOD files: run it first).
 *
 *   node scripts/br/facades/bake.mjs [revision=facades-v1] [--chromium=/path]
 *
 * Reads art/br/<revision>.json and public/fps/br/models/models.<revision>.json, writes
 * public/fps/br/models/atlas.<revision>.webp: the picture, and in its alpha each texel's share
 * of glass (src/lib/fps/br/facade-glass.ts FACADE_GLASS).
 *
 * A far atlas (build_facades.mjs --far) also gets each view's mean colour and mean glass
 * written back: into the layout (`means`, `glass`), and into the far LOD files' vertex colours
 * (the alpha: what is not glass), a vertex taking the mean of the view its texture coordinates
 * lie in. That is what
 * the renderer fades a wall to where the atlas would be sampled below its gutters, and what the
 * far proxy beyond the last ring is cut from, so the three agree.
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { meshopt } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { openStudio } from "./studio.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const revision = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "facades-v1";
const exe = process.argv.find((a) => a.startsWith("--chromium="))?.slice(11);
const layout = JSON.parse(fs.readFileSync(path.join(root, `art/br/${revision}.json`), "utf8"));
const manifestFile = path.join(root, `public/fps/br/models/models.${revision}.json`);
const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
// ONLY=a,b: those models alone (a trial: nothing is written but trial.<revision>.webp).
const only = process.env.ONLY?.split(",");
if (only)
  for (const id of Object.keys(layout.models)) if (!only.includes(id)) delete layout.models[id];
const studio = await openStudio({ chromium: exe });
const page = studio.page;
const ids = Object.keys(layout.models);
const watch = setInterval(async () => {
  const at = await page.evaluate(() => window.facadeProgress).catch(() => null);
  if (at) process.stdout.write(`\r${ids.indexOf(at) + 1}/${ids.length} ${at}          `);
}, 5000);
const { means, glass, bytes } = await page.evaluate(
  ([l, m]) => window.facades.bake(l, m),
  [layout, { models: Object.fromEntries(ids.map((id) => [id, manifest.models[id]])) }],
);
clearInterval(watch);
process.stdout.write("\n");
// The atlas back in parts (RGBA rows from the top).
const raw = Buffer.alloc(bytes);
const PART = 6 << 20;
for (let o = 0; o < bytes; o += PART)
  raw.write(
    await page.evaluate(([a, n]) => window.facades.read(a, n), [o, Math.min(PART, bytes - o)]),
    o,
    "base64",
  );
await studio.close();
const out = path.join(root, `public/fps/br/models/${only ? "trial" : "atlas"}.${revision}.webp`);
// (The alpha is data, the glass share from 255 down to 128, kept exactly; the colours as they
// are under it.)
await sharp(raw, { raw: { width: layout.width, height: layout.height, channels: 4 } })
  .webp({ quality: 90, alphaQuality: 100, effort: 5 })
  .toFile(out);
if (only) {
  console.log(`trial: ${ids.join(" ")} → ${path.relative(root, out)}`);
  process.exit(0);
}
for (const [id, m] of Object.entries(layout.models)) {
  m.means = means[id];
  m.glass = glass[id];
}
if (Object.values(layout.models).some((m) => m.lod)) {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    "meshopt.decoder": MeshoptDecoder,
    "meshopt.encoder": MeshoptEncoder,
  });
  for (const [id, m] of Object.entries(layout.models)) {
    if (!m.lod) continue;
    const file = path.join(root, "public", m.lod);
    const doc = await io.read(file);
    for (const mesh of doc.getRoot().listMeshes())
      for (const prim of mesh.listPrimitives()) {
        const uv = prim.getAttribute("TEXCOORD_0"),
          old = prim.getAttribute("COLOR_0");
        // Colour and, in its alpha, what is not glass: four bytes a vertex.
        const rgba = new Uint8Array(uv.getCount() * 4);
        const e = [0, 0];
        for (let i = 0; i < uv.getCount(); i++) {
          uv.getElement(i, e);
          const px = e[0] * layout.width,
            py = e[1] * layout.height;
          // (Half a texel of slack: the coordinates are 16-bit.)
          const vi = m.rects.findIndex(
            ([x, y, w, h]) =>
              px >= x - 0.5 && px <= x + w + 0.5 && py >= y - 0.5 && py <= y + h + 0.5,
          );
          if (vi < 0) throw new Error(`${id}: a vertex outside its views`);
          for (let c = 0; c < 3; c++) rgba[i * 4 + c] = Math.round(m.means[vi][c] * 255);
          rgba[i * 4 + 3] = Math.round((1 - m.glass[vi]) * 255);
        }
        prim.setAttribute(
          "COLOR_0",
          doc
            .createAccessor()
            .setType("VEC4")
            .setNormalized(true)
            .setArray(rgba)
            .setBuffer(old.getBuffer()),
        );
        if (old.listParents().length <= 1) old.dispose();
      }
    await doc.transform(
      meshopt({ encoder: MeshoptEncoder, level: "medium", quantizeTexcoord: 16 }),
    );
    await io.write(file, doc);
  }
}
fs.writeFileSync(path.join(root, `art/br/${revision}.json`), JSON.stringify(layout, null, 1));
console.log(
  `${Object.keys(layout.models).length} models → ${path.relative(root, out)} ` +
    `(${layout.width} × ${layout.height}, ${Math.round(fs.statSync(out).size / 1024)} kB)`,
);
