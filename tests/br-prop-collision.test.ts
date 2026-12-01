import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import type { CollisionData } from "@/lib/fps/br/static-world";
import { WORLD_ASSETS } from "@/lib/fps/br/world";
import type { ModelManifest } from "@/lib/fps/br/props-renderer";

const collision = JSON.parse(
  readFileSync(`public${WORLD_ASSETS.collision}`, "utf8"),
) as CollisionData;
const inside = (boxes: number[][], x: number, y: number, z: number) =>
  boxes.some((b) => x > b[0]! && x < b[3]! && y > b[1]! && y < b[4]! && z > b[2]! && z < b[5]!);

// Owner, 2026-11-29: "there is some invisible wall around all these military boxes fix" (bullet
// holes in the air between the crates at Island Airfield). The "pallets" model (an open crate with
// its lid up, a stack and a lid on the ground) collided as one 2.4 × 1 × 3.7 m box.
describe("props that are groups of things collide as what is drawn", () => {
  it("lets shots and players through the gaps between the airfield's crates", () => {
    const boxes = collision.models["pallets"] as unknown as number[][];
    expect(boxes.length).toBeGreaterThan(1);
    // Beside the stack, where nothing is drawn (model space, metres).
    expect(inside(boxes, 0.9, 0.5, -1.2)).toBe(false);
    expect(inside(boxes, -0.9, 0.7, -1.2)).toBe(false);
    // The open crate itself is still solid.
    expect(inside(boxes, -0.7, 0.3, 0.4)).toBe(true);
  });

  it("leaves the obstacles that are meant to stop a body across their gaps as one box", () => {
    for (const id of ["police-barrier", "crowd-barrier", "hesco", "cheval-de-frise"])
      expect((collision.models[id] as unknown as number[][]).length, id).toBe(1);
  });

  // Owner, 2026-12-01: "creates still have the invisible wall that be shoot on" (bullet holes in
  // the air between two crates). The piles of crates were built from 30 cm voxels: rows of boxes
  // stood in the gaps between the crates and up to 30 cm proud of them. They are now the
  // columns of what is drawn on a 10 cm grid (world crates-v1).
  it("has no box of a pile of crates over ground where nothing is drawn", async () => {
    await MeshoptDecoder.ready;
    const io = new NodeIO()
      .registerExtensions(ALL_EXTENSIONS)
      .registerDependencies({ "meshopt.decoder": MeshoptDecoder });
    const manifest = JSON.parse(
      readFileSync(`public${WORLD_ASSETS.models}`, "utf8"),
    ) as ModelManifest;
    for (const id of ["ammo-stack", "crates-barrels", "wooden-boxes", "cove-tarp-crates"]) {
      // The mesh's top in every 5 cm cell from above.
      const C = 0.05;
      const tops = new Map<string, number>();
      const doc = await io.read(`public${manifest.models[id]!.lods[0]!.file}`);
      for (const node of doc.getRoot().listNodes()) {
        const mesh = node.getMesh();
        if (!mesh) continue;
        const m = node.getWorldMatrix();
        for (const p of mesh.listPrimitives()) {
          const pos = p.getAttribute("POSITION")!,
            idx = p.getIndices();
          const n = idx ? idx.getCount() : pos.getCount();
          const at = (i: number) => {
            const v = pos.getElement(idx ? idx.getScalar(i) : i, []) as number[];
            return [0, 1, 2].map(
              (k) => m[k]! * v[0]! + m[4 + k]! * v[1]! + m[8 + k]! * v[2]! + m[12 + k]!,
            );
          };
          for (let k = 0; k + 2 < n; k += 3) {
            const [a, b, c] = [at(k), at(k + 1), at(k + 2)] as [number[], number[], number[]];
            const len = Math.max(
              Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!),
              Math.hypot(c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!),
            );
            const s = Math.max(1, Math.ceil(len / (C / 3)));
            for (let i = 0; i <= s; i++)
              for (let j = 0; i + j <= s; j++) {
                const [x, y, z] = [0, 1, 2].map(
                  (q) => a[q]! + (b[q]! - a[q]!) * (i / s) + (c[q]! - a[q]!) * (j / s),
                ) as [number, number, number];
                const key = `${Math.floor(x / C)},${Math.floor(z / C)}`;
                tops.set(key, Math.max(tops.get(key) ?? -1, y));
              }
          }
        }
      }
      // Every box's footprint, 5 cm apart: something drawn over its floor within a cell.
      let samples = 0,
        empty = 0;
      for (const b of collision.models[id] as unknown as number[][])
        for (let x = b[0]! + C / 2; x < b[3]!; x += C)
          for (let z = b[2]! + C / 2; z < b[5]!; z += C) {
            samples++;
            const cx = Math.floor(x / C),
              cz = Math.floor(z / C);
            let top = -1;
            for (let dx = -1; dx <= 1; dx++)
              for (let dz = -1; dz <= 1; dz++)
                top = Math.max(top, tops.get(`${cx + dx},${cz + dz}`) ?? -1);
            if (top < b[1]! - 0.06) empty++;
          }
      // (The voxel build's: the ammunition stack 25 %, the wooden boxes 12 %, the tarp 11 %,
      // the ruins' crates and barrels 7 %.)
      expect(empty / samples, id).toBeLessThan(0.01);
    }
  }, 60_000);
});
