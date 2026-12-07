import * as THREE from "three";

/**
 * An instanced pool with nothing in it is left out of the frame (remaining-work pass,
 * 2026-12-07). three draws an InstancedMesh whose `count` is 0 like any other: the material's
 * program bound and its uniforms sent, then a draw call of no instances. The shell casings, the
 * bullet holes, the tracers and the like are pools that stand empty most of a match, each with a
 * material of its own: 15 such draws in every frame of the battle royale, of 130 to 460.
 *
 * Left out by the view test, not by `visible`: a hidden mesh is skipped by the loading screen's
 * shader compile (`compileAsync` walks what is visible), and the pool's first shot would then
 * compile its shader in the middle of a fight. Call it once the pool is made; `count` is set as
 * before wherever the pool's own code sets it.
 */
export function skipWhileEmpty<T extends THREE.InstancedMesh>(mesh: T): T {
  const culled = mesh.frustumCulled;
  let own = mesh.boundingSphere;
  let count = mesh.count;
  let empty = false;
  const apply = () => {
    if (count > 0) {
      if (!empty) return;
      empty = false;
      mesh.frustumCulled = culled;
      mesh.boundingSphere = own;
    } else {
      if (!empty) own = mesh.boundingSphere;
      empty = true;
      mesh.frustumCulled = true;
      // No plane of any view holds a sphere of this radius: Frustum.intersectsSphere is false.
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), -Infinity);
    }
  };
  Object.defineProperty(mesh, "count", {
    configurable: true,
    enumerable: true,
    get: () => count,
    set(n: number) {
      const was = count > 0;
      count = n;
      if (was !== n > 0) apply();
    },
  });
  apply();
  return mesh;
}
