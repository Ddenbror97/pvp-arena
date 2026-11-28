import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  buildFarGeometry,
  drawnFar,
  FAR_DRIVEN_M,
  FAR_HYSTERESIS,
  FAR_M,
  farVehicleMaterial,
  mergeParts,
} from "@/lib/fps/br/vehicle-lod";

/**
 * Vehicle draw calls (GPU audit 2026-11-28): a body's parts that share a material are one mesh,
 * with the same triangles where they were; far off a vehicle is its whole model in one mesh.
 */
const box = (material: THREE.Material, at: [number, number, number], name: string) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
  mesh.position.set(...at);
  mesh.name = name;
  return mesh;
};
/** Every triangle's corners in `root`'s frame, as sorted strings (order and grouping apart). */
function triangles(root: THREE.Object3D) {
  root.updateWorldMatrix(true, true);
  const inverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const out: string[] = [];
  const v = new THREE.Vector3();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const m = new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
    const p = mesh.geometry.attributes["position"]!;
    const index = mesh.geometry.index!;
    for (let i = 0; i < index.count; i += 3) {
      const tri = [0, 1, 2].map((k) => {
        v.fromBufferAttribute(p, index.getX(i + k)).applyMatrix4(m);
        return `${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`;
      });
      out.push(`${(mesh.material as THREE.Material).name}:${tri.sort().join(" ")}`);
    }
  });
  return out.sort();
}
function car() {
  const paint = new THREE.MeshStandardMaterial({ color: 0x224488, metalness: 1, roughness: 0.2 });
  paint.name = "paint";
  const trim = new THREE.MeshStandardMaterial({ color: 0x111111 });
  trim.name = "interior-trim";
  const glass = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.7,
  });
  glass.name = "glass";
  const red = new THREE.MeshStandardMaterial({ color: 0xcc1111, emissive: 0xff0000 });
  red.name = "lightbar-red";
  const tyre = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 1 });
  tyre.name = "tyre";
  const holder = new THREE.Group();
  const body = new THREE.Group();
  body.name = "body";
  holder.add(body);
  const shell = new THREE.Group();
  shell.position.set(0, 0.5, 0);
  shell.rotation.y = Math.PI / 2;
  shell.add(box(paint, [0, 0, 0], "hood"), box(paint, [0, 0, 2], "boot"));
  // A mirrored part: its triangles turn over when the transform is baked in.
  const door = box(paint, [1, 0, 1], "door-R");
  door.scale.x = -1;
  shell.add(door, box(trim, [0, 0, 1], "seats"), box(glass, [0, 1, 1], "windscreen"));
  const lens = new THREE.Group();
  lens.name = "lightbar-red";
  lens.add(box(red, [0, 2, 1], "lightbar-red-lens"));
  body.add(shell, lens);
  for (const [name, x, z] of [
    ["wheel-FL", -1, -1],
    ["wheel-FR", 1, -1],
    ["wheel-RL", -1, 1],
    ["wheel-RR", 1, 1],
  ] as const) {
    const wheel = new THREE.Group();
    wheel.name = name;
    wheel.position.set(x, 0.3, z);
    wheel.add(box(tyre, [0, 0, 0], `${name}-mesh`));
    holder.add(wheel);
  }
  return { holder, body };
}

describe("vehicle parts merged by material", () => {
  it("draws the same triangles in fewer meshes, the wheels left as they are", () => {
    const { holder, body } = car();
    const before = triangles(holder);
    const wheels = holder.children.filter((c) => c.name.startsWith("wheel-"));
    const merged = mergeParts(body);
    expect(merged).toEqual({ from: 6, to: 4 });
    expect(triangles(holder)).toEqual(before);
    // Nothing of the old tree is left in the body: four meshes, straight under it.
    // (Several parts: the material's name; one part: its own.)
    expect(body.children.map((c) => c.name).sort()).toEqual([
      "lightbar-red-lens",
      "paint",
      "seats",
      "windscreen",
    ]);
    expect(holder.children.filter((c) => c.name.startsWith("wheel-"))).toEqual(wheels);
    // The lens is found by the light bar's lookup (its emptied node is gone).
    const found: THREE.Material[] = [];
    body.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && (m.material as THREE.Material).name === "lightbar-red")
        found.push(m.material as THREE.Material);
    });
    expect(found).toHaveLength(1);
  });

  it("keeps a mirrored part facing outward", () => {
    const { body } = car();
    mergeParts(body);
    const paint = body.children.find((c) => c.name === "paint") as THREE.Mesh;
    const g = paint.geometry;
    const p = g.attributes["position"]!,
      n = g.attributes["normal"]!;
    const a = new THREE.Vector3(),
      b = new THREE.Vector3(),
      c = new THREE.Vector3(),
      face = new THREE.Vector3(),
      normal = new THREE.Vector3();
    for (let i = 0; i < g.index!.count; i += 3) {
      a.fromBufferAttribute(p, g.index!.getX(i));
      b.fromBufferAttribute(p, g.index!.getX(i + 1));
      c.fromBufferAttribute(p, g.index!.getX(i + 2));
      face.crossVectors(b.sub(a), c.sub(a)).normalize();
      normal.fromBufferAttribute(n, g.index!.getX(i));
      expect(face.dot(normal)).toBeGreaterThan(0.99);
    }
  });

  it("leaves the direct children it is told to keep, and hidden parts", () => {
    const { holder } = car();
    const hidden = box(new THREE.MeshStandardMaterial(), [0, 3, 0], "hidden");
    hidden.visible = false;
    holder.add(hidden);
    mergeParts(holder, (c) => c.name.startsWith("wheel-"));
    expect(holder.getObjectByName("hidden")).toBe(hidden);
    expect(holder.getObjectByName("wheel-FL-mesh")).toBeDefined();
    expect(holder.getObjectByName("hood")).toBeUndefined();
  });
});

describe("the far model", () => {
  it("is the whole vehicle in one mesh, without the cabin, coloured per vertex", () => {
    const { holder, body } = car();
    mergeParts(body);
    const g = buildFarGeometry(holder, null);
    // 10 boxes less the cabin's: 9 × 12 triangles.
    expect(g.index!.count / 3).toBe(9 * 12);
    for (const name of ["position", "normal", "color", "brMR", "brEmissive"])
      expect(g.attributes[name]!.count).toBe(9 * 24);
    const colour = g.attributes["color"]!,
      mr = g.attributes["brMR"]!,
      glow = g.attributes["brEmissive"]!;
    const seen = new Set<string>();
    let glowing = 0;
    for (let i = 0; i < colour.count; i++) {
      seen.add(`${mr.getX(i).toFixed(2)}/${mr.getY(i).toFixed(2)}`);
      if (glow.getX(i) > 0.5) glowing++;
    }
    // Paint (metal 1, rough 0.2), tyres (0, 1) and the defaults (0, 1): at least the two.
    expect(seen.has("1.00/0.20")).toBe(true);
    expect(seen.has("0.00/1.00")).toBe(true);
    expect(glowing).toBe(24);
    // The windscreen is solid at that distance: darker than its own white.
    let glass = 0;
    for (let i = 0; i < colour.count; i++)
      if (Math.abs(colour.getX(i) - (0.7 + 0.3 * 0.02)) < 1e-3) glass++;
    expect(glass).toBe(24);
    expect(g.boundingSphere!.radius).toBeGreaterThan(1);
  });

  it("leaves out what a transparent picture leaves empty", () => {
    const decal = new THREE.MeshStandardMaterial({ transparent: true });
    decal.map = new THREE.Texture();
    const root = new THREE.Group();
    root.add(box(decal, [0, 0, 0], "decal"), box(new THREE.MeshStandardMaterial(), [2, 0, 0], "b"));
    const empty = buildFarGeometry(root, (_t, _u, _v, out) => {
      out[0] = out[1] = out[2] = 1;
      out[3] = 0;
      return true;
    });
    expect(empty.index!.count / 3).toBe(12);
  });

  it("has a material that reads those attributes", () => {
    const material = farVehicleMaterial();
    const shader = {
      vertexShader: "#include <common>\n#include <begin_vertex>",
      fragmentShader:
        "#include <common>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>\n#include <emissivemap_fragment>",
    };
    material.onBeforeCompile(shader as never, null as never);
    expect(shader.vertexShader).toContain("vBrMR = brMR");
    expect(shader.fragmentShader).toContain("roughnessFactor *= vBrMR.y");
    expect(shader.fragmentShader).toContain("metalnessFactor *= vBrMR.x");
    expect(shader.fragmentShader).toContain("totalEmissiveRadiance += vBrEmissive");
    expect(material.vertexColors).toBe(true);
  });
});

describe("which model a vehicle is drawn with", () => {
  it("changes at the ring going out and only nearer coming back", () => {
    expect(drawnFar(false, FAR_M - 1, false)).toBe(false);
    expect(drawnFar(false, FAR_M * FAR_HYSTERESIS - 1, false)).toBe(false);
    expect(drawnFar(false, FAR_M * FAR_HYSTERESIS + 1, false)).toBe(true);
    expect(drawnFar(true, FAR_M + 1, false)).toBe(true);
    expect(drawnFar(true, FAR_M - 1, false)).toBe(false);
  });
  it("keeps a driven vehicle's full model further", () => {
    expect(drawnFar(false, FAR_M * 2, true)).toBe(false);
    expect(drawnFar(false, FAR_DRIVEN_M * FAR_HYSTERESIS + 1, true)).toBe(true);
  });
});
