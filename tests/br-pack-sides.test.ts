import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { packSides } from "@/lib/fps/authored-character";

/** readPack as it was (authored-character.ts before 2026-12-07): two passes over the pack. */
function before(
  held: THREE.Object3D[],
  toRoot: THREE.Matrix4,
  chestP: THREE.Vector3,
  toRest: THREE.Quaternion,
  backSurface: number,
) {
  const sides: [Float32Array, Float32Array] = [
    new Float32Array(70 * 35).fill(-1),
    new Float32Array(70 * 35).fill(-1),
  ];
  const v = new THREE.Vector3(),
    m = new THREE.Matrix4();
  const each = (o: THREE.Object3D, fn: (x: number, y: number, z: number) => void) =>
    o.traverse((c) => {
      const mesh = c as THREE.Mesh;
      const pos = mesh.isMesh ? mesh.geometry.attributes["position"] : undefined;
      if (!pos) return;
      m.multiplyMatrices(toRoot, mesh.matrixWorld);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m).sub(chestP).applyQuaternion(toRest);
        fn(v.x, v.y, v.z);
      }
    });
  let pack: THREE.Object3D | null = null,
    far = backSurface + 0.08;
  for (const o of held) {
    let z = -Infinity;
    each(o, (_x, _y, vz) => (z = Math.max(z, vz)));
    if (z > far) {
      far = z;
      pack = o;
    }
  }
  if (pack)
    each(pack, (x, y, z) => {
      const iy = Math.floor((y + 0.8) / 0.02),
        iz = Math.floor((z + 0.1) / 0.02);
      if (iy < 0 || iy >= 70 || iz < 0 || iz >= 35) return;
      const side = sides[x >= 0 ? 0 : 1],
        i = iy * 35 + iz;
      side[i] = Math.max(side[i]!, Math.abs(x));
    });
  return { sides, found: pack !== null };
}

/** A worn piece: a box of `segments`, its positions quantized as gear.glb's are. */
function piece(size: [number, number, number], at: [number, number, number], quantized: boolean) {
  const g = new THREE.BoxGeometry(...size, 12, 16, 10);
  if (quantized) {
    const src = g.getAttribute("position");
    const q = new Int16Array(src.count * 3);
    for (let i = 0; i < src.count * 3; i++) q[i] = Math.round((src.array[i]! / 0.5) * 32767);
    g.setAttribute("position", new THREE.BufferAttribute(q, 3, true));
  }
  const group = new THREE.Group();
  group.name = "worn-gear";
  const mesh = new THREE.Mesh(g);
  if (quantized) mesh.scale.setScalar(0.5);
  mesh.position.set(...at);
  mesh.rotation.set(0.1, -0.2, 0.05);
  group.add(mesh);
  return group;
}

describe("the worn pack's sides", () => {
  it("are what the two passes gave, read once", () => {
    const root = new THREE.Group();
    root.position.set(120, 3, -40);
    root.rotation.y = 0.7;
    const chest = new THREE.Group();
    chest.position.set(0, 1.35, 0);
    root.add(chest);
    const helmet = piece([0.25, 0.22, 0.28], [0, 0.4, 0], false);
    const vest = piece([0.42, 0.45, 0.3], [0, -0.1, 0.02], true);
    const pack = piece([0.36, 0.5, 0.22], [0, -0.15, 0.3], true);
    for (const p of [helmet, vest, pack]) chest.add(p);
    root.updateMatrixWorld(true);
    const toRoot = root.matrixWorld.clone().invert();
    const chestP = new THREE.Vector3(0, 1.35, 0);
    const toRest = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.05, 0.1, 0)).invert();
    // (A back far in, so every piece is a candidate; the usual one; one past every piece.)
    for (const back of [-1, 0.17, 0.6])
      for (const held of [[helmet, vest, pack], [vest, pack, helmet], [pack], [helmet, vest], []]) {
        const now = packSides(held, toRoot, chestP, toRest, back);
        const was = before(held, toRoot, chestP, toRest, back);
        expect(now.found).toBe(was.found);
        expect(Array.from(now.sides[0])).toEqual(Array.from(was.sides[0]));
        expect(Array.from(now.sides[1])).toEqual(Array.from(was.sides[1]));
      }
    // The pack is found where one is worn, and the grid has it.
    const worn = packSides([helmet, vest, pack], toRoot, chestP, toRest, 0.17);
    expect(worn.found).toBe(true);
    expect(worn.sides[0].some((x) => x > 0)).toBe(true);
    expect(packSides([helmet, vest], toRoot, chestP, toRest, 0.17).found).toBe(false);
  });
});
