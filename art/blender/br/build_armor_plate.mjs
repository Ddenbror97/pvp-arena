/**
 * The armour plate (owner, 2026-11-30: "the plates ux on the ground-floor to loot does not look
 * like a plate … find other plate … more realistic"): "Armor Plate" by Assburger3D (Sketchfab
 * 6ee454ca…, CC BY 4.0; credited in public/fps/br/models/ATTRIBUTION.md), 200 triangles, its
 * STRIKE FACE front and worn edges.
 *
 *   node art/blender/br/build_armor_plate.mjs <unzipped download dir> [out.glb]
 *
 * Baked to one mesh with one material (a 256 px WebP atlas: the front's picture on the left
 * three quarters, the dark body's on the right quarter; no normal or metal-roughness maps), in
 * metres, its front facing −Z with its cut corners up (+Y), centred, 0.32 m tall. The node is
 * named "plate": build_ground_loot.mjs takes it into the floor pack, and the inventory icon
 * (scripts/br/icons/entry.ts) is shot from it.
 */
import fs from "node:fs";
import path from "node:path";
import { Document, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { meshopt } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";

const [dir, out = "public/fps/br/models/armor-plate.glb"] = process.argv.slice(2);
if (!dir) throw new Error("usage: build_armor_plate.mjs <unzipped download dir> [out.glb]");
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  "meshopt.encoder": MeshoptEncoder,
});
const src = await io.read(path.join(dir, "scene.gltf"));

/** The atlas: the front (Material.002) on u 0–0.75, the body (Material.001) on u 0.75–1. */
const SIZE = 256,
  SPLIT = 0.75;
const FRONT = "Material.002";

// Every triangle in world space (the source's node matrices applied), with its atlas UV.
const pos = [],
  uvs = [],
  front = [];
for (const node of src.getRoot().listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const m = node.getWorldMatrix();
  for (const prim of mesh.listPrimitives()) {
    const p = prim.getAttribute("POSITION").getArray();
    const t = prim.getAttribute("TEXCOORD_0").getArray();
    const idx = prim.getIndices().getArray();
    const isFront = prim.getMaterial()?.getName() === FRONT;
    for (const i of idx) {
      const x = p[i * 3],
        y = p[i * 3 + 1],
        z = p[i * 3 + 2];
      pos.push(
        m[0] * x + m[4] * y + m[8] * z + m[12],
        m[1] * x + m[5] * y + m[9] * z + m[13],
        m[2] * x + m[6] * y + m[10] * z + m[14],
      );
      const u = Math.min(1, Math.max(0, t[i * 2])),
        v = Math.min(1, Math.max(0, t[i * 2 + 1]));
      uvs.push(isFront ? u * SPLIT : SPLIT + u * (1 - SPLIT), v);
      front.push(isFront ? 1 : 0);
    }
  }
}
const n = pos.length / 3;

// Its axes: the thinnest extent is the plate's thickness (its face normal), the longest of the
// other two its height.
const lo = [Infinity, Infinity, Infinity],
  hi = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < n; i++)
  for (let k = 0; k < 3; k++) {
    lo[k] = Math.min(lo[k], pos[i * 3 + k]);
    hi[k] = Math.max(hi[k], pos[i * 3 + k]);
  }
const ext = [0, 1, 2].map((k) => hi[k] - lo[k]);
const thin = ext.indexOf(Math.min(...ext));
const [a, b] = [0, 1, 2].filter((k) => k !== thin);
const tall = ext[a] >= ext[b] ? a : b,
  wide = tall === a ? b : a;
const mid = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2);
// The front's side of the thickness, and the cut corners' end of the height (the narrower end
// of the outline: its points near the top lie further in from the sides).
let frontSide = 0,
  frontCount = 0;
for (let i = 0; i < n; i++)
  if (front[i]) {
    frontSide += pos[i * 3 + thin] - mid[thin];
    frontCount++;
  }
const frontSign = Math.sign(frontSide / frontCount) || 1;
const reach = (end) => {
  let w = 0;
  for (let i = 0; i < n; i++) {
    const h = (pos[i * 3 + tall] - mid[tall]) * end;
    if (h > ext[tall] * 0.47) w = Math.max(w, Math.abs(pos[i * 3 + wide] - mid[wide]));
  }
  return w;
};
const topSign = reach(1) <= reach(-1) ? 1 : -1;
const scale = 0.32 / ext[tall];
// Width along +X, chosen so that (X, Y, Z) stays right-handed with Y up and the front at −Z.
const outPos = new Float32Array(n * 3);
for (let i = 0; i < n; i++) {
  const y = (pos[i * 3 + tall] - mid[tall]) * topSign * scale;
  const z = -(pos[i * 3 + thin] - mid[thin]) * frontSign * scale;
  outPos[i * 3 + 1] = y;
  outPos[i * 3 + 2] = z;
  outPos[i * 3] = (pos[i * 3 + wide] - mid[wide]) * scale;
}
// Mirror X if that turned the triangles inside out (the source's handedness is unknown here):
// the front's normals must face −Z.
const normalZ = (i) => {
  const o = i * 9;
  const ux = outPos[o + 3] - outPos[o],
    uy = outPos[o + 4] - outPos[o + 1],
    vx = outPos[o + 6] - outPos[o],
    vy = outPos[o + 7] - outPos[o + 1];
  return ux * vy - uy * vx;
};
let facing = 0;
for (let t = 0; t < n / 3; t++) if (front[t * 3]) facing += normalZ(t);
if (facing > 0) for (let i = 0; i < n; i++) outPos[i * 3] *= -1;

// Flat-shaded normals per triangle corner, smoothed across the front's curve by the source's
// own layout: plain face normals are right for a 200-triangle slab.
const nor = new Float32Array(n * 3);
for (let t = 0; t < n / 3; t++) {
  const o = t * 9;
  const ax = outPos[o + 3] - outPos[o],
    ay = outPos[o + 4] - outPos[o + 1],
    az = outPos[o + 5] - outPos[o + 2],
    bx = outPos[o + 6] - outPos[o],
    by = outPos[o + 7] - outPos[o + 1],
    bz = outPos[o + 8] - outPos[o + 2];
  let nx = ay * bz - az * by,
    ny = az * bx - ax * bz,
    nz = ax * by - ay * bx;
  const l = Math.hypot(nx, ny, nz) || 1;
  nx /= l;
  ny /= l;
  nz /= l;
  for (let c = 0; c < 3; c++) nor.set([nx, ny, nz], o + c * 3);
}

// The atlas.
const tex = (name) => {
  const m = src
    .getRoot()
    .listMaterials()
    .find((x) => x.getName() === name);
  return Buffer.from(m.getBaseColorTexture().getImage());
};
const frontW = Math.round(SIZE * SPLIT);
const atlas = await sharp({
  create: { width: SIZE, height: SIZE, channels: 3, background: "#1c1d1f" },
})
  .composite([
    {
      input: await sharp(tex(FRONT)).resize(frontW, SIZE, { fit: "fill" }).toBuffer(),
      left: 0,
      top: 0,
    },
    {
      input: await sharp(tex("Material.001"))
        .resize(SIZE - frontW, SIZE, { fit: "fill" })
        .toBuffer(),
      left: frontW,
      top: 0,
    },
  ])
  .webp({ quality: 88 })
  .toBuffer();

const doc = new Document();
doc.createBuffer();
const texture = doc.createTexture("plate").setImage(atlas).setMimeType("image/webp");
const material = doc
  .createMaterial("Armour plate")
  .setBaseColorTexture(texture)
  .setRoughnessFactor(0.72)
  .setMetallicFactor(0.15);
const prim = doc
  .createPrimitive()
  .setMaterial(material)
  .setAttribute("POSITION", doc.createAccessor().setType("VEC3").setArray(outPos))
  .setAttribute("NORMAL", doc.createAccessor().setType("VEC3").setArray(nor))
  .setAttribute("TEXCOORD_0", doc.createAccessor().setType("VEC2").setArray(new Float32Array(uvs)))
  .setIndices(
    doc
      .createAccessor()
      .setType("SCALAR")
      .setArray(Uint16Array.from({ length: n }, (_, i) => i)),
  );
const node = doc.createNode("plate").setMesh(doc.createMesh("plate").addPrimitive(prim));
doc.createScene("Scene").addChild(node);
doc.getRoot().getAsset().extras = {
  source:
    '"Armor Plate" by Assburger3D, https://sketchfab.com/3d-models/armor-plate-6ee454ca13ae462fa5b09863a0771ad1, CC BY 4.0',
};
await doc.transform(meshopt({ encoder: MeshoptEncoder, level: "medium" }));
await io.write(out, doc);
console.log(
  JSON.stringify({
    out,
    bytes: fs.statSync(out).size,
    triangles: n / 3,
    size: [0, 1, 2].map((k) => Math.round(ext[[wide, tall, thin][k]] * scale * 1000) / 1000),
  }),
);

// PACK=1: add the plate to the floor pack (ground-loot-v1.glb → ground-loot-v2.glb) without
// rebuilding its other parts: build_ground_loot.mjs (which takes the plate too) would also
// re-cut parts whose sources changed since v1, the Painkillers among them.
if (process.env.PACK) {
  const { mergeDocuments } = await import("@gltf-transform/functions");
  const { MeshoptDecoder } = await import("meshoptimizer");
  await MeshoptDecoder.ready;
  io.registerDependencies({ "meshopt.decoder": MeshoptDecoder });
  const models = path.dirname(out);
  const pack = await io.read(path.join(models, "ground-loot-v1.glb"));
  const plate = await io.read(out);
  const copied = mergeDocuments(pack, plate);
  const scene = copied.get(plate.getRoot().listScenes()[0]);
  for (const child of scene.listChildren()) pack.getRoot().listScenes()[0].addChild(child);
  scene.dispose();
  // One buffer, as the pack had.
  const [keep, ...rest] = pack.getRoot().listBuffers();
  for (const b of rest) {
    for (const a of pack.getRoot().listAccessors()) if (a.getBuffer() === b) a.setBuffer(keep);
    b.dispose();
  }
  pack.getRoot().getAsset().extras = {
    ...pack.getRoot().getAsset().extras,
    source:
      "attachments.glb, gear.glb, painkillers.glb and armor-plate.glb; CC BY credits in ATTRIBUTION.md and ATTRIBUTION-gear.md",
  };
  const packOut = path.join(models, "ground-loot-v2.glb");
  await io.write(packOut, pack);
  console.log(JSON.stringify({ pack: packOut, bytes: fs.statSync(packOut).size }));
}
