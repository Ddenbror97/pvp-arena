/**
 * The battle royale's attachment pack, second pass (owner, 2026-11-29): the holographic and
 * reflex sights out ("this should be the only red-dot sight in battle royale, remove the other
 * models"), the airdrop's 15× scope in, from "Sniper Scope Rework [2K/1K]" by Lyndschoko
 * (CC BY 4.0, https://sketchfab.com/3d-models/sniper-scope-rework-2k1k-001a39a65b53467e9e337c8e2a411e62).
 *
 *   node br/build_scope15.mjs <attachments.glb> <extracted scene.gltf> <out.glb>   (from art/blender)
 *
 * The scope is laid out as the pack's other optics (build_attachments.mjs): in metres, its
 * barrel axis along Z with the objective lens towards −Z (the muzzle; the download has it
 * along +X), the base of its mount centred on the origin, named after items.ts `mesh`
 * ("Scope 15x"). Its geometry is simplified to the pack's budget for a scope (about 7k
 * triangles, the 6× has 7.2k) and its 2K/1K textures go to 512 px WebP like the rest.
 */
import { NodeIO, getBounds } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import {
  dedup,
  mergeDocuments,
  meshopt,
  prune,
  simplify,
  textureCompress,
  transformMesh,
  unpartition,
  weld,
} from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";

const [packIn, scopeIn, out] = process.argv.slice(2);
const DROP = new Set(["Sight 2", "Sight 3"]);
const NAME = "Scope 15x";
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  "meshopt.decoder": MeshoptDecoder,
  "meshopt.encoder": MeshoptEncoder,
});

// The scope: world transforms baked in, turned to the pack's axes, base on the origin.
const scope = await io.read(scopeIn);
{
  const root = scope.getRoot();
  const sceneNode = root.listScenes()[0];
  const meshNodes = root.listNodes().filter((n) => n.getMesh());
  // Turn: +X (objective) to −Z, Y stays up (a quarter turn about Y; column-major: the x axis
  // goes to (0, 0, −1), the z axis to (1, 0, 0)).
  const turn = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1];
  const mul = (a, b) => {
    // Column-major 4×4: a · b.
    const o = new Array(16).fill(0);
    for (let c = 0; c < 4; c++)
      for (let r = 0; r < 4; r++)
        for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    return o;
  };
  const top = scope.createNode(NAME);
  for (const n of meshNodes) {
    const copy = n.getMesh().clone();
    transformMesh(copy, mul(turn, n.getWorldMatrix()));
    top.addChild(scope.createNode(n.getName()).setMesh(copy));
  }
  for (const c of sceneNode.listChildren()) sceneNode.removeChild(c);
  sceneNode.addChild(top);
  await scope.transform(prune(), dedup(), weld());
  // The base of the mount on the origin, centred across and along.
  const b = getBounds(top);
  const anchor = [(b.min[0] + b.max[0]) / 2, b.min[1], (b.min[2] + b.max[2]) / 2];
  const shift = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -anchor[0], -anchor[1], -anchor[2], 1];
  for (const c of top.listChildren()) transformMesh(c.getMesh(), shift);
  await scope.transform(
    simplify({ simplifier: MeshoptSimplifier, ratio: 0.55, error: 0.001 }),
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [512, 512], quality: 80 }),
  );
  const nb = getBounds(top);
  top.setExtras({
    kind: "optic",
    size: nb.max.map((v, k) => +(v - nb.min[k]).toFixed(4)),
  });
}

// The pack: the two sights out, the scope in.
const pack = await io.read(packIn);
const scene = pack.getRoot().listScenes()[0];
for (const n of scene.listChildren()) if (DROP.has(n.getName())) scene.removeChild(n);
mergeDocuments(pack, scope);
const scenes = pack.getRoot().listScenes();
for (const extra of scenes.slice(1)) {
  for (const n of extra.listChildren()) scene.addChild(n);
  extra.dispose();
}
// (One buffer for a GLB.)
await pack.transform(
  unpartition(),
  prune(),
  dedup(),
  meshopt({ encoder: MeshoptEncoder, level: "medium" }),
);
await io.write(out, pack);
let tris = 0;
for (const n of scene.listChildren()) {
  let t = 0;
  n.traverse((c) => {
    for (const p of c.getMesh()?.listPrimitives() ?? [])
      t += (p.getIndices()?.getCount() ?? p.getAttribute("POSITION").getCount()) / 3;
  });
  tris += t;
  console.log(n.getName(), JSON.stringify(n.getExtras()), "triangles", t);
}
console.log("total triangles", tris);
