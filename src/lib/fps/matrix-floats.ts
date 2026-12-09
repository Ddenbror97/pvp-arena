import * as THREE from "three";

/**
 * Matrix copies between three's matrices and Float32Arrays that box no numbers (memory and
 * garbage collection audit, 2026-12-09).
 *
 * three's `Matrix4.toArray` and `fromArray` (and `InstancedMesh.setMatrixAt` and
 * `Skeleton.update`, which call them) are handed every kind of array across the game: plain
 * arrays, Float32Arrays, Float64Arrays. V8 then compiles their element accesses for any array,
 * and every number that is not a small integer is boxed on its way through: about 145 bytes of
 * garbage a matrix, 10 kB for one character's skeleton every frame (measured in the headless
 * client with V8's own heap counter: `toArray` into a Float32Array 145 bytes a call, the
 * multiplication beside it none). The copies here are only ever given Float32Arrays, so their
 * element accesses stay typed and make nothing. The numbers written are the same.
 */
export function matrixToFloats(m: THREE.Matrix4, out: Float32Array, at: number): void {
  const e = m.elements;
  out[at] = e[0];
  out[at + 1] = e[1];
  out[at + 2] = e[2];
  out[at + 3] = e[3];
  out[at + 4] = e[4];
  out[at + 5] = e[5];
  out[at + 6] = e[6];
  out[at + 7] = e[7];
  out[at + 8] = e[8];
  out[at + 9] = e[9];
  out[at + 10] = e[10];
  out[at + 11] = e[11];
  out[at + 12] = e[12];
  out[at + 13] = e[13];
  out[at + 14] = e[14];
  out[at + 15] = e[15];
}

/** `m.fromArray(src, at)` for a Float32Array (see above). */
export function matrixFromFloats(m: THREE.Matrix4, src: Float32Array, at: number): THREE.Matrix4 {
  const e = m.elements;
  e[0] = src[at]!;
  e[1] = src[at + 1]!;
  e[2] = src[at + 2]!;
  e[3] = src[at + 3]!;
  e[4] = src[at + 4]!;
  e[5] = src[at + 5]!;
  e[6] = src[at + 6]!;
  e[7] = src[at + 7]!;
  e[8] = src[at + 8]!;
  e[9] = src[at + 9]!;
  e[10] = src[at + 10]!;
  e[11] = src[at + 11]!;
  e[12] = src[at + 12]!;
  e[13] = src[at + 13]!;
  e[14] = src[at + 14]!;
  e[15] = src[at + 15]!;
  return m;
}

/** `mesh.setMatrixAt(index, m)` (see above). */
export function setInstanceMatrix(mesh: THREE.InstancedMesh, index: number, m: THREE.Matrix4) {
  matrixToFloats(m, mesh.instanceMatrix.array as Float32Array, index * 16);
}

const offset = new THREE.Matrix4();
const identity = new THREE.Matrix4();
/** three's `Skeleton.update`, with the copy above: the same bone matrices, no garbage. */
function updateSkeleton(this: THREE.Skeleton) {
  const bones = this.bones,
    inverses = this.boneInverses,
    out = this.boneMatrices!;
  for (let i = 0, n = bones.length; i < n; i++) {
    const bone = bones[i];
    offset.multiplyMatrices(bone ? bone.matrixWorld : identity, inverses[i]!);
    matrixToFloats(offset, out, i * 16);
  }
  if (this.boneTexture !== null) this.boneTexture.needsUpdate = true;
}

/**
 * Give `skeleton` the update above. three updates each drawn skeleton once a frame: 32 of them
 * in view during a drop, 2,000 bones, 320 kB of garbage a frame with its own update.
 */
export function typedSkeleton(skeleton: THREE.Skeleton): void {
  skeleton.update = updateSkeleton;
}
