/**
 * Weapon skins (2026-12-01): a gun GLB's rigid parts as JSON for the texture baker
 * (bake_skin.py): per mesh its local positions, normals, both UV sets, indices, material and
 * the mesh's matrix in the gun's root frame. Textures are stripped (no image decoder in node).
 *
 *   node art/blender/weapon-skins/run.mjs dump <gun file stem> <out.json>
 *   node art/blender/weapon-skins/run.mjs dump <path/to/pack.glb> <out.json> --root=<node> [--scale=2]
 *
 * --root: one node of a pack (the battle royale attachments): its meshes only, in that node's
 * own frame times --scale (the game fits attachments at 2 units per metre).
 */
import { readFileSync, writeFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
function untextured(glb: Buffer): ArrayBuffer {
  const length = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + length).toString("utf8"));
  delete json.images;
  delete json.textures;
  delete json.samplers;
  const walk = (v: unknown) => {
    if (v && typeof v === "object")
      for (const k of Object.keys(v)) {
        if (/Texture$/.test(k)) delete (v as Record<string, unknown>)[k];
        else walk((v as Record<string, unknown>)[k]);
      }
  };
  walk(json.materials);
  let text = Buffer.from(JSON.stringify(json), "utf8");
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const rest = glb.subarray(20 + length);
  const out = Buffer.alloc(20 + text.length + rest.length);
  glb.copy(out, 0, 0, 12);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(text.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  text.copy(out, 20);
  rest.copy(out, 20 + text.length);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}
const [stem, outFile, ...flags] = process.argv.slice(2);
const flag = (n: string) => flags.find((f) => f.startsWith(`--${n}=`))?.slice(n.length + 3);
const file = stem!.endsWith(".glb") ? stem! : `public/fps/models/${stem}.glb`;
const gltf = await loader.parseAsync(untextured(readFileSync(file)), "");
gltf.scene.updateMatrixWorld(true);
const rootName = flag("root");
const top = rootName
  ? gltf.scene.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(rootName))
  : gltf.scene;
if (!top) throw new Error(`no node ${rootName}`);
// Meshes in the root's own frame (position and rotation dropped as the fitter places it).
const toRoot = rootName
  ? new THREE.Matrix4()
      .makeScale(Number(flag("scale") ?? 1), Number(flag("scale") ?? 1), Number(flag("scale") ?? 1))
      .multiply(new THREE.Matrix4().copy(top.matrixWorld).invert())
  : new THREE.Matrix4();
const SKIP = /^(arms|arm_sleeve|watch_|police_sleeve|jacket_sleeve)/;
const meshes: unknown[] = [];
top.traverse((o) => {
  const m = o as THREE.Mesh;
  if (!m.isMesh || (m as THREE.SkinnedMesh).isSkinnedMesh) return;
  const material = (Array.isArray(m.material) ? m.material[0] : m.material)!;
  if (SKIP.test(material.name)) return;
  const g = m.geometry;
  const flat = (
    a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined,
    n: number,
  ) =>
    a
      ? Array.from({ length: a.count * n }, (_, k) => a.getComponent(Math.floor(k / n), k % n))
      : null;
  meshes.push({
    name: m.name,
    node: m.parent?.name ?? null,
    material: material.name,
    matrix: new THREE.Matrix4().multiplyMatrices(toRoot, m.matrixWorld).elements.slice(),
    pos: flat(g.getAttribute("position"), 3),
    nor: flat(g.getAttribute("normal"), 3),
    uv0: flat(g.getAttribute("uv"), 2),
    uv1: flat(g.getAttribute("uv1"), 2),
    index: g.index ? Array.from(g.index.array) : null,
  });
});
writeFileSync(outFile, JSON.stringify(meshes));
console.log(`${rootName ?? stem}: ${meshes.length} meshes`);
