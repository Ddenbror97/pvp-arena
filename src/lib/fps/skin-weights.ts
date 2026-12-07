import * as THREE from "three";

/**
 * Skin weights normalized once per buffer, and only where they need it (first-sight skins,
 * 2026-12-07).
 *
 * three.js's GLTFLoader normalizes the weights of every skinned mesh it builds
 * (SkinnedMesh.normalizeSkinWeights: every vertex through a Vector4 in script, each component
 * read and written back through its normalization). A skin's levels of detail share the outfit's
 * vertex buffers (art/blender/skins/skin_lods.mjs), so each rig's weights went through it four
 * times: 6 to 18 ms of the 10 to 22 ms a skin file took to parse on the main thread (Node, the
 * fifteen shipped files), in the frame the file arrived.
 *
 * The shipped files' weights already sum to one exactly (255 in their bytes: normalizing them
 * changes none). So a buffer of quantized weights is first checked in a plain loop, and only one
 * that does not sum to one everywhere goes through three's own pass, as before; a buffer done
 * once is not done again while it is unchanged (its version). The weights are exactly what
 * three's pass leaves.
 */
const done = new WeakMap<object, number>();
let installed = false;

/** Whether every vertex's four weights already sum to one (quantized: to the type's maximum). */
export function weightsSumToOne(weights: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) {
  if ((weights as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) return false;
  if (!weights.normalized || weights.itemSize !== 4) return false;
  const a = weights.array;
  const one = a instanceof Uint8Array ? 255 : a instanceof Uint16Array ? 65535 : 0;
  if (!one) return false;
  for (let i = 0, n = weights.count * 4; i < n; i += 4)
    if (a[i]! + a[i + 1]! + a[i + 2]! + a[i + 3]! !== one) return false;
  return true;
}

/** Put it in place of three's own (once; GLTFLoader calls it as it builds each skinned mesh). */
export function installSkinWeightNormalizer() {
  if (installed) return;
  installed = true;
  const normalize = THREE.SkinnedMesh.prototype.normalizeSkinWeights;
  THREE.SkinnedMesh.prototype.normalizeSkinWeights = function (this: THREE.SkinnedMesh) {
    const weights = this.geometry.attributes["skinWeight"] as
      THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
    if (!weights) return normalize.call(this);
    if (done.get(weights) === versionOf(weights)) return;
    if (!weightsSumToOne(weights)) normalize.call(this);
    done.set(weights, versionOf(weights));
  };
}
const versionOf = (w: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) =>
  (w as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute
    ? (w as THREE.InterleavedBufferAttribute).data.version
    : (w as THREE.BufferAttribute).version;
