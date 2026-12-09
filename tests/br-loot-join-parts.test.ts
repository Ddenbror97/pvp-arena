import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { joinParts } from "@/lib/fps/br/loot-renderer";

/**
 * A plain gun on the ground drawn as one instanced draw per material, not per part (final
 * rendering audit, 2026-12-08): joinParts puts each part's place in the gun into its vertices.
 */
const box = (quantized: boolean) => {
  const g = new THREE.BoxGeometry(0.2, 0.1, 0.4);
  if (!quantized) return g;
  // As a KHR_mesh_quantization model has it: positions as normalized int16 (the scale is the
  // mesh's), normals as normalized int8.
  const q = new THREE.BufferGeometry();
  const p = g.getAttribute("position");
  const pos = new Int16Array(p.count * 3);
  for (let i = 0; i < p.count * 3; i++) pos[i] = Math.round((p.array[i]! / 0.5) * 32767);
  q.setAttribute("position", new THREE.BufferAttribute(pos, 3, true));
  const n = g.getAttribute("normal");
  const nor = new Int8Array(n.count * 3);
  for (let i = 0; i < n.count * 3; i++) nor[i] = Math.round(n.array[i]! * 127);
  q.setAttribute("normal", new THREE.BufferAttribute(nor, 3, true));
  q.setAttribute("uv", g.getAttribute("uv"));
  q.setIndex(g.getIndex());
  return q;
};
const place = (mesh: THREE.Mesh, x: number, turn: number, scale: number) => {
  mesh.position.set(x, 0.05, -0.1);
  mesh.rotation.set(0.3, turn, 0);
  mesh.scale.setScalar(scale);
  mesh.updateMatrixWorld(true);
  return mesh;
};

describe("ground guns' parts joined by material", () => {
  it("puts every vertex where the part drew it, quantized parts too", () => {
    const material = new THREE.MeshStandardMaterial();
    const a = place(new THREE.Mesh(box(false), material), 0.1, 0.2, 1);
    const b = place(new THREE.Mesh(box(true), material), -0.3, 1.1, 0.5);
    const joined = joinParts([a, b])!;
    expect(joined).not.toBeNull();
    const pos = joined.getAttribute("position");
    const v = new THREE.Vector3();
    let k = 0;
    for (const m of [a, b]) {
      const p = m.geometry.getAttribute("position");
      for (let i = 0; i < p.count; i++, k++) {
        v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
        expect(pos.getX(k)).toBeCloseTo(v.x, 4);
        expect(pos.getY(k)).toBeCloseTo(v.y, 4);
        expect(pos.getZ(k)).toBeCloseTo(v.z, 4);
      }
    }
    expect(pos.count).toBe(k);
    // The normals turned with their parts (and unit length, as the shader would make them).
    const n = joined.getAttribute("normal");
    const want = new THREE.Vector3()
      .fromBufferAttribute(b.geometry.getAttribute("normal"), 0)
      .applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(b.matrixWorld))
      .normalize();
    const at = a.geometry.getAttribute("position").count;
    expect(n.getX(at)).toBeCloseTo(want.x, 2);
    expect(n.getY(at)).toBeCloseTo(want.y, 2);
    expect(n.getZ(at)).toBeCloseTo(want.z, 2);
    // Every triangle kept, the second part's indices moved past the first's vertices.
    expect(joined.getIndex()!.count).toBe(
      a.geometry.getIndex()!.count + b.geometry.getIndex()!.count,
    );
    expect(
      Math.min(...Array.from(joined.getIndex()!.array).slice(a.geometry.getIndex()!.count)),
    ).toBe(at);
  });

  it("leaves alone what cannot be one draw", () => {
    const material = new THREE.MeshStandardMaterial();
    const a = place(new THREE.Mesh(box(false), material), 0, 0, 1);
    const glass = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.4 });
    expect(joinParts([a, place(new THREE.Mesh(box(false), glass), 0.2, 0, 1)])).toBeNull();
    const bare = box(false);
    bare.deleteAttribute("uv");
    expect(joinParts([a, place(new THREE.Mesh(bare, material), 0.2, 0, 1)])).toBeNull();
    const morphing = box(false);
    morphing.morphAttributes.position = [morphing.getAttribute("position").clone()];
    expect(joinParts([a, place(new THREE.Mesh(morphing, material), 0.2, 0, 1)])).toBeNull();
  });

  it("leaves alone parts whose attributes differ in width, without an error on the page", () => {
    // (A colour of three numbers on one part and four on the other: mergeGeometries refused
    // these and printed an error for each, leak check 2026-12-09.)
    const material = new THREE.MeshStandardMaterial({ vertexColors: true });
    const rgb = box(false),
      rgba = box(false);
    const n = rgb.getAttribute("position").count;
    rgb.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    rgba.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 4).fill(1), 4));
    const errors: unknown[] = [];
    const real = console.error;
    console.error = (...args: unknown[]) => void errors.push(args);
    try {
      expect(
        joinParts([
          place(new THREE.Mesh(rgb, material), 0, 0, 1),
          place(new THREE.Mesh(rgba, material), 0.2, 0, 1),
        ]),
      ).toBeNull();
    } finally {
      console.error = real;
    }
    expect(errors).toEqual([]);
  });
});
