import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { cloneAuthoredModel } from "@/lib/fps/authored-assets";
import {
  matrixFromFloats,
  matrixToFloats,
  setInstanceMatrix,
  typedSkeleton,
} from "@/lib/fps/matrix-floats";

/**
 * The typed matrix copies (memory and garbage collection audit, 2026-12-09) write exactly what
 * three's own `toArray`, `fromArray`, `setMatrixAt` and `Skeleton.update` write.
 */
let seed = 7;
const random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const someMatrix = () =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(random() * 200 - 100, random() * 50, random() * 200 - 100),
    new THREE.Quaternion(random() - 0.5, random() - 0.5, random() - 0.5, random()).normalize(),
    new THREE.Vector3(0.5 + random(), 0.5 + random(), 0.5 + random()),
  );

describe("typed matrix copies", () => {
  it("write the numbers toArray writes, where it writes them", () => {
    for (let k = 0; k < 50; k++) {
      const m = someMatrix();
      const at = Math.floor(random() * 8) * 16 + (k % 3);
      const ours = new Float32Array(160).fill(-1),
        three = new Float32Array(160).fill(-1);
      matrixToFloats(m, ours, at);
      m.toArray(three, at);
      expect(ours).toEqual(three);
    }
  });

  it("read the numbers fromArray reads", () => {
    const src = new Float32Array(16 * 10).map(() => random() * 20 - 10);
    for (let i = 0; i < 10; i++) {
      const ours = matrixFromFloats(new THREE.Matrix4(), src, i * 16);
      const three = new THREE.Matrix4().fromArray(src, i * 16);
      expect(ours.elements).toEqual(three.elements);
    }
  });

  it("set an instance's matrix as setMatrixAt does", () => {
    const geometry = new THREE.BoxGeometry();
    const material = new THREE.MeshBasicMaterial();
    const ours = new THREE.InstancedMesh(geometry, material, 12),
      three = new THREE.InstancedMesh(geometry, material, 12);
    for (let i = 0; i < 12; i++) {
      const m = someMatrix();
      setInstanceMatrix(ours, i, m);
      three.setMatrixAt(i, m);
    }
    expect(ours.instanceMatrix.array).toEqual(three.instanceMatrix.array);
  });
});

/** A small rig: a chain of bones, posed, with a skinned mesh bound to it. */
function rig() {
  const bones: THREE.Bone[] = [];
  for (let i = 0; i < 9; i++) {
    const bone = new THREE.Bone();
    bone.name = `bone-${i}`;
    bone.position.set(0, i ? 0.3 : 0, 0);
    if (i) bones[i - 1]!.add(bone);
    bones.push(bone);
  }
  const geometry = new THREE.BoxGeometry(0.2, 2.4, 0.2, 1, 8, 1);
  const n = geometry.getAttribute("position").count;
  const index = new Uint16Array(n * 4),
    weight = new Float32Array(n * 4);
  for (let v = 0; v < n; v++) {
    index[v * 4] = Math.min(
      8,
      Math.floor(((geometry.getAttribute("position").getY(v) + 1.2) / 2.4) * 9),
    );
    weight[v * 4] = 1;
  }
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(index, 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weight, 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
  const root = new THREE.Group();
  root.add(bones[0]!, mesh);
  mesh.bind(new THREE.Skeleton(bones));
  return { root, mesh, bones };
}
const pose = (bones: THREE.Bone[]) => {
  for (const b of bones) b.rotation.set(random() - 0.5, random() - 0.5, random() - 0.5);
};

describe("the typed skeleton update", () => {
  it("writes the bone matrices three's update writes", () => {
    const a = rig(),
      b = rig();
    typedSkeleton(a.mesh.skeleton);
    for (let frame = 0; frame < 5; frame++) {
      seed = 100 + frame;
      pose(a.bones);
      seed = 100 + frame;
      pose(b.bones);
      a.root.updateMatrixWorld(true);
      b.root.updateMatrixWorld(true);
      const v0 = a.mesh.skeleton.boneTexture?.version ?? 0;
      a.mesh.skeleton.update();
      b.mesh.skeleton.update();
      expect(a.mesh.skeleton.boneMatrices).toEqual(b.mesh.skeleton.boneMatrices);
      expect(a.mesh.skeleton.boneTexture?.version ?? 0).toBe(v0);
    }
    // With a bone texture (as the renderer gives a skinned mesh): updated with the bones.
    a.mesh.skeleton.computeBoneTexture();
    b.mesh.skeleton.computeBoneTexture();
    const v0 = a.mesh.skeleton.boneTexture!.version;
    a.mesh.skeleton.update();
    b.mesh.skeleton.update();
    expect(a.mesh.skeleton.boneTexture!.version).toBe(v0 + 1);
    expect(a.mesh.skeleton.boneMatrices).toEqual(b.mesh.skeleton.boneMatrices);
  });

  it("is what every authored figure's skeletons update with", () => {
    const { root } = rig();
    const copy = cloneAuthoredModel(root);
    const skins: THREE.SkinnedMesh[] = [];
    copy.root.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) skins.push(o);
    });
    expect(skins.length).toBe(1);
    expect(skins[0]!.skeleton.update).not.toBe(THREE.Skeleton.prototype.update);
    // And it still poses the clone as three's own update does.
    const reference = rig();
    seed = 9;
    pose(skins[0]!.skeleton.bones);
    seed = 9;
    pose(reference.bones);
    copy.root.updateMatrixWorld(true);
    reference.root.updateMatrixWorld(true);
    skins[0]!.skeleton.update();
    reference.mesh.skeleton.update();
    expect(skins[0]!.skeleton.boneMatrices).toEqual(reference.mesh.skeleton.boneMatrices);
    copy.dispose();
  });
});
