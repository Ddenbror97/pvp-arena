import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { riderPose } from "@/lib/fps/br/vehicle-renderer";
import { loadScene } from "./helpers/glb";

/** The motorbike's right grip in vehicles.glb (vehicle frame): the middle of its rubber on the bar. */
async function bikeGrips() {
  const bike = (await loadScene("public/fps/br/models/vehicles.glb")).getObjectByName("bike")!;
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  bike.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh.material as THREE.Material).name !== "TYRE") return;
    const pos = mesh.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      if (v.x >= 0.05 && v.y >= 1.1 && v.z <= 0) box.expandByPoint(v);
    }
  });
  return box.getCenter(new THREE.Vector3()).toArray();
}

describe("a rider's hands", () => {
  // Owner, 2026-12-01: "hands not grippen motorbike" (a hand in the air off the end of the
  // bars). The hands turned with the steering, but the bike's bars do not turn (they are part
  // of its body; only the front wheel does), and the wrists, not the fists, were put on the
  // grips, 8 cm ahead of them.
  it("are closed round the motorbike's grips, wherever it steers", async () => {
    const grip = await bikeGrips();
    for (const steer of [-1, -0.4, 0, 0.4, 1]) {
      const { at, pose } = riderPose("bike", steer);
      const right = pose.handR.map((v, k) => v + at[k]!);
      const left = pose.handL.map((v, k) => v + at[k]!);
      expect(
        Math.hypot(right[0]! - grip[0]!, right[1]! - grip[1]!, right[2]! - grip[2]!),
      ).toBeLessThan(0.03);
      expect(
        Math.hypot(left[0]! + grip[0]!, left[1]! - grip[1]!, left[2]! - grip[2]!),
      ).toBeLessThan(0.03);
      // Fists round the bar: fingers forward and a little down, backs of the hands up.
      expect(pose.grip).toBeDefined();
      expect(pose.grip!.fingers[2]).toBeLessThan(-0.9);
      expect(pose.grip!.fingers[1]).toBeLessThan(0);
      expect(pose.grip!.back[1]).toBeGreaterThan(0.9);
    }
  });

  it("still turn the cars' wheels, with no fist round a bar", () => {
    const a = riderPose("sedan", 0).pose,
      b = riderPose("sedan", 1).pose;
    expect(a.grip).toBeUndefined();
    expect(Math.hypot(...a.handR.map((v, k) => v - b.handR[k]!))).toBeGreaterThan(0.05);
  });
});
