/**
 * The shipped Woodland Ghillie back to a plain GLB for the Python passes (eyes.py): attributes
 * dequantised, one buffer view per accessor, textures as PNG. pack.mjs packs it again.
 *
 *   node art/blender/ghillie/unpack.mjs <in.glb> <out.glb>
 */
import { NodeIO, VertexLayout } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dequantize, textureCompress } from "@gltf-transform/functions";
import sharp from "sharp";

const [src, out] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).setVertexLayout(VertexLayout.SEPARATE);
const doc = await io.read(src);
await doc.transform(dequantize(), textureCompress({ encoder: sharp, targetFormat: "png" }));
for (const name of ["KHR_mesh_quantization", "EXT_texture_webp"])
  doc
    .getRoot()
    .listExtensionsUsed()
    .find((e) => e.extensionName === name)
    ?.dispose();
await io.write(out, doc);
console.log("unpacked", out);
