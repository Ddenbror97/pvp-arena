/**
 * A first-person viewmodel GLB without its meshopt compression and quantisation, for the art
 * scripts that read it with numpy (whiskey_fp_gloves.py):
 *   node fp_decode.mjs <in.glb> <out.glb> [--separate]
 * --separate: each attribute in a buffer view of its own, as skin_lods.mjs reads them (a shipped
 * skin's levels of detail are made from it decoded so: README, "Levels for the older skins").
 * Needs @gltf-transform/core, @gltf-transform/extensions, @gltf-transform/functions and
 * meshoptimizer (as the other art/blender .mjs scripts).
 */
import { NodeIO, VertexLayout } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize } from "@gltf-transform/functions";
import { MeshoptDecoder } from "meshoptimizer";

await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder });
if (process.argv.includes("--separate")) io.setVertexLayout(VertexLayout.SEPARATE);
const [src, dst] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const doc = await io.read(src);
for (const ext of doc.getRoot().listExtensionsUsed())
  if (
    ext.extensionName === "EXT_meshopt_compression" ||
    ext.extensionName === "KHR_mesh_quantization"
  )
    ext.dispose();
await doc.transform(dequantize());
await io.write(dst, doc);
console.log("decoded", dst);
