import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import { riderPose } from "@/lib/fps/br/vehicle-renderer";

/** The motorbike's right grip in vehicles.glb (vehicle frame): the middle of its rubber on the bar. */
async function bikeGrips() {
  await MeshoptDecoder.ready;
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ "meshopt.decoder": MeshoptDecoder });
  const doc = await io.readBinary(
    new Uint8Array(readFileSync("public/fps/br/models/vehicles.glb")),
  );
  const bike = doc
    .getRoot()
    .listNodes()
    .find((n) => n.getName() === "bike")!;
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  bike.traverse((node) => {
    const mesh = node.getMesh();
    if (!mesh) return;
    const m = node.getWorldMatrix();
    for (const p of mesh.listPrimitives()) {
      if (p.getMaterial()?.getName() !== "TYRE") continue;
      const pos = p.getAttribute("POSITION")!;
      for (let i = 0; i < pos.getCount(); i++) {
        const v = pos.getElement(i, []) as number[];
        const x = m[0] * v[0]! + m[4] * v[1]! + m[8] * v[2]! + m[12];
        const y = m[1] * v[0]! + m[5] * v[1]! + m[9] * v[2]! + m[13];
        const z = m[2] * v[0]! + m[6] * v[1]! + m[10] * v[2]! + m[14];
        if (x < 0.05 || y < 1.1 || z > 0) continue;
        [x, y, z].forEach((c, k) => {
          lo[k] = Math.min(lo[k]!, c);
          hi[k] = Math.max(hi[k]!, c);
        });
      }
    }
  });
  return lo.map((v, k) => (v + hi[k]!) / 2);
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
