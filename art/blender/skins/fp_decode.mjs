/**
 * A first-person viewmodel GLB without its meshopt compression and quantisation, for the art
 * scripts that read it with numpy (whiskey_fp_gloves.py):
 *   node fp_decode.mjs <in.glb> <out.glb>
 * Needs @gltf-transform/core, @gltf-transform/extensions, @gltf-transform/functions and
 * meshoptimizer (as the other art/blender .mjs scripts).
 */
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize } from "@gltf-transform/functions";
import { MeshoptDecoder } from "meshoptimizer";

await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const [src, dst] = process.argv.slice(2);
const doc = await io.read(src);
for (const ext of doc.getRoot().listExtensionsUsed())
  if (ext.extensionName === "EXT_meshopt_compression") ext.dispose();
await doc.transform(dequantize());
await io.write(dst, doc);
console.log("decoded", dst);
