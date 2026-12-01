/**
 * The jungle plants' middle and far LODs with their leaves (owner, 2026-11-30: "there is also
 * some plants grass on the ground at forgotten ruins that load in late … those plants we only
 * have there on the map").
 *
 * The undergrowth round Forgotten Ruins is drawn near (LOD0) to 30 m, middle (LOD1) to 100 m and
 * far (LOD2) to 600 m (props-renderer.ts RINGS.undergrowth, at the view distance's scale). For
 * seven of its plants the middle and far LODs had lost what makes the plant: the simplifier that
 * made them had collapsed whole leaves, each a small island of its own, before anything else.
 * Measured on scripts/br/model-review's sheets, the share of the near LOD's outline left:
 *
 *   alocasia           LOD1 18 %, LOD2 18 %   (stems only: no leaf at all)
 *   jungle-fan-plant   LOD1  7 %, LOD2  7 %   (a tuft of blades where four round leaves were)
 *   monstera-a         LOD1 34 %, LOD2 26 %
 *   elephant-ear       LOD1 83 %, LOD2  4 %   (nothing)
 *   jungle-thistle     LOD1 73 %, LOD2 12 %   (a stalk)
 *   fern-tall          LOD1 97 %, LOD2 50 %
 *   grass-tall         LOD1 51 %, LOD2 25 %
 *
 * So from the canopy or across the clearing the ground under the ruins' trees was bare, and the
 * plants came up out of it at 30 m or 100 m, as if they loaded late.
 *
 * Here each listed LOD is made again from the near LOD by edge collapse capped at `error` (a
 * share of the plant's size), so a leaf may lose its fine shape but never goes, and its outline
 * is held (`lock`: the simplifier's LockBorder, a leaf being an open surface whose border is its
 * outline). A LOD keeps its own texture (the smaller one the far distance needs). A plant of
 * single-triangle blades (grass-tall) cannot be simplified, only thinned: its middle LOD is the
 * near one and its far LOD the old middle one (`use`).
 *
 *   node art/blender/br/jungle_plant_lods.mjs <manifest-in> <revision>
 *
 * Writes <id>.<revision>.lod<N>.glb and models.<revision>.json (worldRevision unchanged).
 */
import fs from "node:fs";
import path from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { compactPrimitive, meshopt, prune, weld } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { modelFile } from "./model-files.mjs";

// The game's meshoptimizer (1.x) for the simplifier, as relod.mjs.
const { MeshoptSimplifier } = await import(
  path.join(process.cwd(), "node_modules/meshoptimizer/index.js")
);
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);

const [manifestIn, revision] = process.argv.slice(2);
if (!manifestIn || !revision) {
  console.error("usage: jungle_plant_lods.mjs <manifest-in> <revision>");
  process.exit(1);
}

/** Per plant and LOD: the error cap (share of its size) and whether its outline is held. */
const PLAN = {
  alocasia: { 1: { error: 0.02 }, 2: { error: 0.04 } },
  "jungle-fan-plant": { 1: { error: 0.02 }, 2: { error: 0.04 } },
  "monstera-a": { 1: { error: 0.02, lock: true }, 2: { error: 0.04 } },
  "elephant-ear": { 1: { error: 0.02, lock: true }, 2: { error: 0.04 } },
  "jungle-thistle": { 1: { error: 0.02, lock: true }, 2: { error: 0.04 } },
  "fern-tall": { 1: { error: 0.02, lock: true }, 2: { error: 0.04 } },
  // Blades of one triangle each: its LODs one step on (the near one for the middle).
  "grass-tall": { 1: { use: 0 }, 2: { use: 1 } },
};

const MODELS = path.join(process.cwd(), "public/fps/br/models");
const manifest = JSON.parse(fs.readFileSync(path.join(MODELS, manifestIn), "utf8"));
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });
const triangles = (doc) =>
  doc
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives())
    .reduce((s, p) => s + (p.getIndices()?.getCount() ?? 0) / 3, 0);

/** Edge collapse of every primitive as far as `error` allows (no triangle target). */
function reduce(doc, error, lock) {
  for (const p of doc
    .getRoot()
    .listMeshes()
    .flatMap((m) => m.listPrimitives())) {
    if (!p.getIndices() || p.getMode() !== 4) continue;
    const positions = Float32Array.from(p.getAttribute("POSITION").getArray());
    const indices = Uint32Array.from(p.getIndices().getArray());
    const uv = p.getAttribute("TEXCOORD_0");
    const options = lock ? ["LockBorder"] : [];
    let out;
    if (uv) {
      const uvs = new Float32Array(uv.getCount() * 2);
      const at = [0, 0];
      for (let i = 0; i < uv.getCount(); i++) uvs.set(uv.getElement(i, at), i * 2);
      [out] = MeshoptSimplifier.simplifyWithAttributes(
        indices,
        positions,
        3,
        uvs,
        2,
        [1, 1],
        null,
        3,
        error,
        options,
      );
    } else [out] = MeshoptSimplifier.simplify(indices, positions, 3, 3, error, options);
    if (out.length) p.getIndices().setArray(out);
    compactPrimitive(p);
  }
}

/** The images of `from` (a LOD's own, smaller textures) put in `doc`'s textures, in order. */
function ownTextures(doc, from) {
  const mine = doc.getRoot().listTextures();
  const theirs = from.getRoot().listTextures();
  if (mine.length !== theirs.length) throw new Error("the LODs' textures differ in number");
  mine.forEach((t, i) => t.setImage(theirs[i].getImage()).setMimeType(theirs[i].getMimeType()));
}

for (const [id, lods] of Object.entries(PLAN)) {
  const model = manifest.models[id];
  if (!model) throw new Error(`${id}: not in ${manifestIn}`);
  // (`use` names a LOD as it was.)
  const before = model.lods.map((l) => ({ ...l }));
  for (const [key, plan] of Object.entries(lods)) {
    const level = Number(key);
    const was = model.lods[level];
    if (plan.use !== undefined) {
      const source = before[plan.use];
      model.lods[level] = { ...was, file: source.file, tris: source.tris };
      // (Its own textures are the source LOD's then: a LOD is one file.)
      if (source.textureMB !== undefined) model.lods[level].textureMB = source.textureMB;
      console.log(
        `${id} LOD${level}: ${was.tris} → ${source.tris} triangles (LOD${plan.use}'s file)`,
      );
      continue;
    }
    const doc = await io.read(modelFile(model.lods[0].file));
    const own = await io.read(modelFile(was.file));
    await doc.transform(weld());
    reduce(doc, plan.error, plan.lock);
    ownTextures(doc, own);
    await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
    const file = `/fps/br/models/${id}.${revision}.lod${level}.glb`;
    const out = path.join("public", file);
    await io.write(out, doc);
    const tris = triangles(doc);
    model.lods[level] = { ...was, file, tris, kB: Math.round(fs.statSync(out).size / 1024) };
    console.log(`${id} LOD${level}: ${was.tris} → ${tris} triangles (LOD0 within ${plan.error})`);
  }
}
fs.writeFileSync(path.join(MODELS, `models.${revision}.json`), JSON.stringify(manifest));
console.log(`wrote models.${revision}.json`);
