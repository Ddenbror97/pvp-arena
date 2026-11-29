/**
 * The battle royale's laser sight (owner, 2026-11-29: "Laser Sight — improves hip-fire accuracy
 * but may reveal your position to nearby enemies"), added to the attachment pack from "Laser
 * Sight SBAL-PL" by Mikesaz (CC BY 4.0,
 * https://sketchfab.com/3d-models/laser-sight-sbal-pl-0430b70e99974d1188b97372aeab8200).
 *
 *   node br/build_laser.mjs <attachments.glb> <extracted scene.gltf> <out.glb>   (from art/blender)
 *
 * Laid out as the pack's other parts (build_attachments.mjs): in metres, its length along Z
 * with the lenses towards −Z (the muzzle), and the face of its rail clamp up and on the origin
 * (centred across and along), named after items.ts `mesh` ("Laser"). attachment-fit.ts turns
 * it onto the side of a gun's handguard or under a pistol's frame. Its extras say where the
 * beam leaves it (`emitter`, metres from the origin). The 6.2k-triangle download is simplified
 * to about 1.5k (a few centimetres on screen) and its 4K textures go to 256 px WebP. The
 * flashlight's lens is not lit (only the laser is on); the laser's lens keeps its green glow.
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

const [packIn, laserIn, out] = process.argv.slice(2);
const NAME = "Laser";
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  "meshopt.decoder": MeshoptDecoder,
  "meshopt.encoder": MeshoptEncoder,
});

const laser = await io.read(laserIn);
{
  const root = laser.getRoot();
  const sceneNode = root.listScenes()[0];
  const meshNodes = root.listNodes().filter((n) => n.getMesh());
  // The download's node chain is a quarter turn about X in all (its length along −Z, the
  // clamp up): baked in as it stands.
  const top = laser.createNode(NAME);
  let lens = null;
  for (const n of meshNodes) {
    const copy = n.getMesh().clone();
    transformMesh(copy, n.getWorldMatrix());
    const isLaser = /_Laser_/.test(n.getName());
    const child = laser.createNode(isLaser ? "Emitter" : n.getName()).setMesh(copy);
    top.addChild(child);
    if (isLaser) lens = child;
  }
  for (const c of sceneNode.listChildren()) sceneNode.removeChild(c);
  sceneNode.addChild(top);
  for (const m of root.listMaterials())
    if (/FlasghLIght/i.test(m.getName())) m.setEmissiveFactor([0, 0, 0]).setEmissiveTexture(null);
  await laser.transform(prune(), dedup(), weld());
  // The clamp's face on the origin, centred across and along.
  const b = getBounds(top);
  const anchor = [(b.min[0] + b.max[0]) / 2, b.max[1], (b.min[2] + b.max[2]) / 2];
  const shift = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -anchor[0], -anchor[1], -anchor[2], 1];
  for (const c of top.listChildren()) transformMesh(c.getMesh(), shift);
  await laser.transform(
    simplify({ simplifier: MeshoptSimplifier, ratio: 0.25, error: 0.02 }),
    textureCompress({ encoder: sharp, targetFormat: "webp", resize: [256, 256], quality: 80 }),
  );
  const lb = getBounds(lens);
  const nb = getBounds(top);
  top.setExtras({
    kind: "laser",
    // The beam leaves the lens's face (its front, −Z), at the lens's centre.
    emitter: [
      +((lb.min[0] + lb.max[0]) / 2).toFixed(4),
      +((lb.min[1] + lb.max[1]) / 2).toFixed(4),
      +lb.min[2].toFixed(4),
    ],
    size: nb.max.map((v, k) => +(v - nb.min[k]).toFixed(4)),
  });
}

// The pack: an earlier laser out, this one in.
const pack = await io.read(packIn);
const scene = pack.getRoot().listScenes()[0];
for (const n of scene.listChildren()) if (n.getName() === NAME) scene.removeChild(n);
mergeDocuments(pack, laser);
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
const top = scene.listChildren().find((c) => c.getName() === NAME);
top.traverse((n) => {
  for (const p of n.getMesh()?.listPrimitives() ?? []) tris += p.getIndices().getCount() / 3;
});
console.log(`${NAME}: ${tris} triangles`, JSON.stringify(top.getExtras()));
