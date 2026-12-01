import fs from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

/**
 * Reading the game's GLB files in a test with three.js itself (the art tools' @gltf-transform
 * is not a dependency of the repo, and CI installs only the lockfile).
 */
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

/** A GLB without its textures (there is no image decoder here): its meshes as they are. */
export function untextured(glb: Buffer): ArrayBuffer {
  const length = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + length).toString("utf8")) as {
    images?: unknown;
    textures?: unknown;
    samplers?: unknown;
    materials?: Array<Record<string, unknown>>;
  };
  delete json.images;
  delete json.textures;
  delete json.samplers;
  for (const m of json.materials ?? []) {
    for (const k of ["normalTexture", "occlusionTexture", "emissiveTexture"]) delete m[k];
    const pbr = m["pbrMetallicRoughness"] as Record<string, unknown> | undefined;
    if (pbr) for (const k of ["baseColorTexture", "metallicRoughnessTexture"]) delete pbr[k];
  }
  let text = Buffer.from(JSON.stringify(json), "utf8");
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const rest = glb.subarray(20 + length);
  const out = Buffer.alloc(20 + text.length + rest.length);
  glb.copy(out, 0, 0, 12);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(text.length, 12);
  glb.copy(out, 16, 16, 20);
  text.copy(out, 20);
  rest.copy(out, 20 + text.length);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}

/** A GLB's scene (`path` on disk), untextured, its world matrices up to date. */
export async function loadScene(path: string): Promise<THREE.Group> {
  const gltf = await loader.parseAsync(untextured(fs.readFileSync(path)), "");
  gltf.scene.updateMatrixWorld(true);
  return gltf.scene;
}

/** Every triangle of the meshes under `root`, in the GLB's (world) frame. */
export function triangles(
  root: THREE.Object3D,
): Array<[THREE.Vector3, THREE.Vector3, THREE.Vector3]> {
  const out: Array<[THREE.Vector3, THREE.Vector3, THREE.Vector3]> = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.getAttribute("position");
    const index = mesh.geometry.getIndex();
    const n = index ? index.count : pos.count;
    const at = (i: number) =>
      new THREE.Vector3()
        .fromBufferAttribute(pos, index ? index.getX(i) : i)
        .applyMatrix4(mesh.matrixWorld);
    for (let k = 0; k + 2 < n; k += 3) out.push([at(k), at(k + 1), at(k + 2)]);
  });
  return out;
}
