import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { skipWhileEmpty } from "@/lib/fps/empty-pool";

/**
 * An instanced pool with nothing in it is left out of the frame (empty-pool.ts): three decides
 * what to draw with `visible`, `frustumCulled` and Frustum.intersectsObject, as here.
 */
const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 3000);
camera.position.set(0, 0, 5);
camera.updateMatrixWorld(true);
const frustum = new THREE.Frustum().setFromProjectionMatrix(
  new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
);
/** three's own test (WebGLRenderer projectObject). */
const drawn = (o: THREE.InstancedMesh) =>
  o.visible && (!o.frustumCulled || frustum.intersectsObject(o));
const pool = (culled: boolean) => {
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial(),
    8,
  );
  mesh.frustumCulled = culled;
  mesh.count = 0;
  return mesh;
};

describe("an empty instanced pool", () => {
  it("is drawn by three as it stands: a draw call of no instances", () => {
    expect(drawn(pool(false))).toBe(true);
  });

  it("is left out while its count is 0, and back with its first instance", () => {
    const mesh = skipWhileEmpty(pool(false));
    expect(drawn(mesh)).toBe(false);
    // Still visible: the loading screen's shader compile walks it.
    expect(mesh.visible).toBe(true);
    mesh.setMatrixAt(mesh.count++, new THREE.Matrix4());
    expect(mesh.count).toBe(1);
    expect(mesh.frustumCulled).toBe(false);
    expect(drawn(mesh)).toBe(true);
    mesh.count = 0;
    expect(drawn(mesh)).toBe(false);
    mesh.count = 3;
    expect(drawn(mesh)).toBe(true);
  });

  it("is left out wherever the camera is, the world's origin in view or not", () => {
    const mesh = skipWhileEmpty(pool(false));
    for (const at of [
      [0, 0, 5],
      [0, 0, -5],
      [900, 40, -1200],
    ] as const) {
      const eye = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 3000);
      eye.position.set(...at);
      eye.lookAt(0, 0, 0);
      eye.updateMatrixWorld(true);
      const view = new THREE.Frustum().setFromProjectionMatrix(
        new THREE.Matrix4().multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse),
      );
      expect(view.intersectsObject(mesh)).toBe(false);
    }
  });

  it("gives a pool that is tested against the view its own bounds back", () => {
    const mesh = pool(true);
    mesh.count = 1;
    mesh.setMatrixAt(0, new THREE.Matrix4());
    mesh.computeBoundingSphere();
    const own = mesh.boundingSphere;
    skipWhileEmpty(mesh);
    expect(drawn(mesh)).toBe(true);
    mesh.count = 0;
    expect(drawn(mesh)).toBe(false);
    mesh.count = 1;
    expect(mesh.frustumCulled).toBe(true);
    expect(mesh.boundingSphere).toBe(own);
    expect(drawn(mesh)).toBe(true);
  });
});
