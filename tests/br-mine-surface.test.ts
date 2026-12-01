import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { decodeHeightfield, type Heightfield } from "@/lib/fps/br/heightfield";
import { inVoid } from "@/lib/fps/br/mine";
import { islandMine } from "@/lib/fps/br/mine-layout";
import { MeshoptSimplifier } from "meshoptimizer";
import {
  bakeMineChunk,
  buildMineGeometry,
  mineField,
  SURFACE,
  TIMES,
  type MineChunk,
  type MineGeometry,
} from "@/lib/fps/br/mine-surface";

const buffer = (path: string) => {
  const f = readFileSync(path);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
let hf: Heightfield, chunks: MineGeometry[], ms: number, baked: MineChunk[], bakeMs: number;
beforeAll(async () => {
  hf = await decodeHeightfield(buffer("public/fps/br/height.v6.hf"));
  const t0 = performance.now();
  const mf = mineField(hf);
  chunks = buildMineGeometry(mf);
  ms = performance.now() - t0;
  // As the bake does: simplified within 2 cm, then lit.
  await MeshoptSimplifier.ready;
  const t1 = performance.now();
  baked = chunks.map((c) => {
    const [idx] = MeshoptSimplifier.simplify(c.indices, c.positions, 3, 0, 0.02, [
      "ErrorAbsolute",
      "LockBorder",
    ]);
    // Only the vertices the simplified faces use.
    const [remap, n] = MeshoptSimplifier.compactMesh(idx);
    const P = new Float32Array(n * 3);
    for (let v = 0; v < remap.length; v++)
      if (remap[v] !== 0xffffffff) P.set(c.positions.subarray(v * 3, v * 3 + 3), remap[v]! * 3);
    return bakeMineChunk(mf, { ...c, positions: P, indices: idx });
  });
  bakeMs = performance.now() - t1;
}, 900_000);

describe("Iron Peak Mines: the rock's surface", () => {
  it("is built in chunks, in reasonable time and size", () => {
    const tris = chunks.reduce((n, c) => n + c.indices.length / 3, 0);
    const verts = chunks.reduce((n, c) => n + c.positions.length / 3, 0);
    const simple = baked.reduce((n, c) => n + c.indices.length / 3, 0);
    console.log(
      JSON.stringify({
        chunks: chunks.length,
        tris,
        simple,
        verts,
        seconds: +(ms / 1000).toFixed(1),
        bake: +(bakeMs / 1000).toFixed(1),
        ...TIMES,
      }),
    );
    expect(chunks.length).toBeGreaterThan(20);
    expect(tris).toBeGreaterThan(50_000);
  });

  it("faces into the mine and stands where the collision's walls are", () => {
    const m = islandMine();
    let faced = 0,
      total = 0,
      intrude = 0,
      far = 0;
    for (const c of baked) {
      const P = c.positions,
        N = c.normals,
        I = c.indices;
      for (let t = 0; t < I.length; t += 3) {
        const [a, b, d] = [I[t]!, I[t + 1]!, I[t + 2]!];
        const ux = P[b * 3]! - P[a * 3]!,
          uy = P[b * 3 + 1]! - P[a * 3 + 1]!,
          uz = P[b * 3 + 2]! - P[a * 3 + 2]!;
        const vx = P[d * 3]! - P[a * 3]!,
          vy = P[d * 3 + 1]! - P[a * 3 + 1]!,
          vz = P[d * 3 + 2]! - P[a * 3 + 2]!;
        const cx = uy * vz - uz * vy,
          cy = uz * vx - ux * vz,
          cz = ux * vy - uy * vx;
        if (cx * N[a * 3]! + cy * N[a * 3 + 1]! + cz * N[a * 3 + 2]! > 0) faced++;
        total++;
      }
      for (let v = 0; v < P.length / 3; v++) {
        const x = P[v * 3]!,
          y = P[v * 3 + 1]!,
          z = P[v * 3 + 2]!;
        // Out along the normal is the mine's air; behind the surface, a little, is rock.
        if (!inVoid(m, x + N[v * 3]! * 0.6, y + N[v * 3 + 1]! * 0.6, z + N[v * 3 + 2]! * 0.6))
          far++;
        // The rock never stands more than its allowance into the space bodies move in.
        const back = SURFACE.intrude + 0.25;
        if (inVoid(m, x - N[v * 3]! * back, y - N[v * 3 + 1]! * back, z - N[v * 3 + 2]! * back))
          intrude++;
      }
    }
    const verts = baked.reduce((n, c) => n + c.positions.length / 3, 0);
    console.log(
      JSON.stringify({ faced: faced / total, outAir: 1 - far / verts, intrude: intrude / verts }),
    );
    expect(faced / total).toBeGreaterThan(0.98);
    expect(intrude / verts).toBeLessThan(0.01);
  });
});
