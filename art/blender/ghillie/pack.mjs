/**
 * Pack a Woodland Ghillie character GLB the way the game's viewmodel GLBs are packed:
 * dedup + prune, textures to WebP (capped size), quantised attributes (not positions), meshopt.
 *
 *   node art/blender/ghillie/pack.mjs <in.glb> <out.glb> [maxSize=1024] [quality=85]
 */
import fs from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { dedup, prune, quantize, reorder, textureCompress } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";

const flags = process.argv.slice(2).filter((a) => a.startsWith("--"));
const [src, out, max = "1024", quality = "85"] = process.argv
  .slice(2)
  .filter((a) => !a.startsWith("--"));
// --no-meshopt: the skin system's files (tests read their buffers directly).
const MESHOPT = !flags.includes("--no-meshopt");
const KEEP = /^(NORMAL|TANGENT|TEXCOORD_\d+|JOINTS_\d+|WEIGHTS_\d+)$/;
await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
const doc = await io.read(src);
await doc.transform(
  dedup(),
  prune(),
  textureCompress({
    encoder: sharp,
    targetFormat: "webp",
    resize: [Number(max), Number(max)],
    quality: Number(quality),
  }),
  // Positions stay float: quantising them on a skinned mesh rescales the mesh and rewrites the
  // inverse bind matrices (one skin per mesh), and the skin system binds the suit to the stock
  // skeleton's. (meshopt() at "medium" quantises every attribute whatever pattern it is given,
  // so its two steps are done here and the compression enabled directly.)
  reorder({ encoder: MeshoptEncoder }),
  quantize({ pattern: KEEP }),
);
if (MESHOPT)
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write(out, doc);
console.log("packed", out, fs.statSync(out).size, "bytes");
