/**
 * Weapon skins (2026-12-01): a gun GLB's rigid parts as JSON for the texture baker
 * (bake_skin.py): per mesh its local positions, normals, both UV sets, indices, material and
 * the mesh's matrix in the gun's root frame. Textures are stripped (no image decoder in node).
 *
 *   node art/blender/weapon-skins/run.mjs dump <gun file stem> <out.json>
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
const [stem, outFile] = process.argv.slice(2);
const gltf = await loader.parseAsync(untextured(readFileSync(`public/fps/models/${stem}.glb`)), "");
gltf.scene.updateMatrixWorld(true);
const SKIP = /^(arms|arm_sleeve|watch_|police_sleeve|jacket_sleeve)/;
const meshes: unknown[] = [];
gltf.scene.traverse((o) => {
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
    matrix: m.matrixWorld.elements.slice(),
    pos: flat(g.getAttribute("position"), 3),
    nor: flat(g.getAttribute("normal"), 3),
    uv0: flat(g.getAttribute("uv"), 2),
    uv1: flat(g.getAttribute("uv1"), 2),
    index: g.index ? Array.from(g.index.array) : null,
  });
});
writeFileSync(outFile, JSON.stringify(meshes));
console.log(`${stem}: ${meshes.length} meshes`);
