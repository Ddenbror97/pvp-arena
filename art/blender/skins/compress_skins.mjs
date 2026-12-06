/**
 * Meshopt-compress shipped character skin GLBs in place (frontend audit H1, 2026-12-06): the
 * outfits' vertex data was stored raw, ~30 of the 37.7 MB the 15 skins took.
 *
 *   node compress_skins.mjs ../../../public/fps/models/skins/*.glb
 *
 * Only what the game does not read back as stored is touched: positions, texture coordinates,
 * joints, the index order (character-skin-mesh.ts draws `vestStart` indices first) and the
 * inverse bind matrices stay exactly as built; normals, tangents and weights are quantised; the
 * buffers are then meshopt-compressed (EXT_meshopt_compression, decoded by the game's
 * GLTFLoader: authored-assets.ts sets the MeshoptDecoder). Bone and node names are unchanged.
 * Already compressed files are skipped. Art scripts that read a shipped skin with numpy
 * (hole_check.py, gap_check.py, ...) take it decoded first: `node fp_decode.mjs <in> <out>`.
 */
import { NodeIO } from "@gltf-transform/core";
import {
  ALL_EXTENSIONS,
  EXTMeshoptCompression,
  KHRMeshQuantization,
} from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import fs from "node:fs";

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder });

for (const file of process.argv.slice(2)) {
  const before = fs.statSync(file).size;
  const doc = await io.read(file);
  const root = doc.getRoot();
  if (root.listExtensionsUsed().some((e) => e.extensionName === "EXT_meshopt_compression")) {
    console.log(`${file}: already compressed`);
    continue;
  }
  // Quantised in place, accessor by accessor, so the levels of detail keep sharing the outfit's
  // vertex buffers (gltf-transform's quantize() gives each primitive its own copies).
  const done = new Set();
  for (const mesh of root.listMeshes())
    for (const prim of mesh.listPrimitives())
      for (const semantic of prim.listSemantics()) {
        const accessor = prim.getAttribute(semantic);
        if (done.has(accessor) || accessor.getComponentType() !== 5126) continue;
        done.add(accessor);
        if (semantic === "NORMAL" || semantic === "TANGENT") quantizeUnit(accessor);
        else if (/^WEIGHTS_\d+$/.test(semantic)) quantizeWeights(accessor);
      }
  if (done.size) doc.createExtension(KHRMeshQuantization).setRequired(true);
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(file, doc);
  const after = fs.statSync(file).size;
  console.log(
    `${file}: ${(before / 1e6).toFixed(2)} MB -> ${(after / 1e6).toFixed(2)} MB (${Math.round((100 * after) / before)}%)`,
  );
}

/** Unit vectors (normals; tangents keep their sign in w) as normalised 16-bit integers. */
function quantizeUnit(accessor) {
  const src = accessor.getArray();
  const out = new Int16Array(src.length);
  for (let i = 0; i < src.length; i++)
    out[i] = Math.round(Math.max(-1, Math.min(1, src[i])) * 32767);
  accessor.setArray(out).setNormalized(true);
}

/** Skin weights as normalised bytes, each vertex's still summing to exactly 255. */
function quantizeWeights(accessor) {
  const src = accessor.getArray();
  const n = accessor.getElementSize();
  const out = new Uint8Array(src.length);
  for (let v = 0; v < src.length; v += n) {
    let sum = 0;
    for (let k = 0; k < n; k++) sum += Math.max(0, src[v + k]);
    if (!(sum > 0)) continue;
    let total = 0,
      top = v;
    for (let k = 0; k < n; k++) {
      out[v + k] = Math.round((Math.max(0, src[v + k]) / sum) * 255);
      total += out[v + k];
      if (src[v + k] > src[top]) top = v + k;
    }
    out[top] += 255 - total;
  }
  accessor.setArray(out).setNormalized(true);
}
