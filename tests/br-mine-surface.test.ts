import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { decodeHeightfield, type Heightfield } from "@/lib/fps/br/heightfield";
import { inVoid } from "@/lib/fps/br/mine";
import { islandMine } from "@/lib/fps/br/mine-layout";
import { MeshoptSimplifier } from "meshoptimizer";
import {
  bakeMineChunk,
  buildMineGeometry,
  drawnRock,
  fieldLamps,
  mineField,
  type MineField,
  quantOrigin,
  SURFACE,
  TIMES,
  type MineChunk,
  type MineGeometry,
} from "@/lib/fps/br/mine-surface";

const buffer = (path: string) => {
  const f = readFileSync(path);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
let mfield: MineField;
let hf: Heightfield, chunks: MineGeometry[], ms: number, baked: MineChunk[], bakeMs: number;
beforeAll(async () => {
  hf = await decodeHeightfield(buffer("public/fps/br/height.v6.hf"));
  const t0 = performance.now();
  const mf = mineField(hf);
  mfield = mf;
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

describe("Iron Peak Mines: no gaps in the rock", () => {
  it("is one closed surface but at the portals' rims (chunks meet edge to edge)", () => {
    // Every chunk's triangles by vertex position as the files hold it (quantised to 1/64 m from
    // the chunk's origin, scripts/br/mine-bake.ts: chunks share their border vertices exactly):
    // an edge used once is an open edge, a crack the background shows through.
    const Q = 64;
    let origin: number[] = [];
    const at = (P: Float32Array, v: number, e: number) =>
      Math.round((P[v * 3 + e]! - origin[e]!) * Q) + origin[e]! * Q;
    const key = (P: Float32Array, v: number) => `${at(P, v, 0)},${at(P, v, 1)},${at(P, v, 2)}`;
    const edges = new Map<string, number>();
    const where = new Map<string, [number, number, number]>();
    for (const c of baked) {
      const [x0, y0, z0, x1, y1, z1] = c.bounds;
      origin = quantOrigin([(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], Q);
      const P = c.positions,
        I = c.indices;
      for (let t = 0; t < I.length; t += 3)
        for (let e = 0; e < 3; e++) {
          const a = key(P, I[t + e]!),
            b = key(P, I[t + ((e + 1) % 3)]!);
          const k = a < b ? `${a}|${b}` : `${b}|${a}`;
          edges.set(k, (edges.get(k) ?? 0) + 1);
          const v = I[t + e]!;
          where.set(k, [P[v * 3]!, P[v * 3 + 1]!, P[v * 3 + 2]!]);
        }
    }
    let open = 0,
      rim = 0,
      over = 0;
    const cracks: string[] = [];
    const overAt: string[] = [];
    for (const [k, n] of edges) {
      if (n === 2) continue;
      if (n > 2) {
        over++;
        if (overAt.length < 12) {
          const [x, y, z] = where.get(k)!;
          overAt.push(`${n}x (${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)})`);
        }
        continue;
      }
      open++;
      const [x, y, z] = where.get(k)!;
      // Expected: the rock's top edge round a portal, just under the terrain (SURFACE.lip,
      // 8 cm under it since the cuttings' walls: 2026-12-01), within a grid cell of that.
      const under = hf.heightAt(x, z) - y;
      if (under < -SURFACE.lip + SURFACE.cell) rim++;
      else if (cracks.length < 20)
        cracks.push(
          `(${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}) ${under.toFixed(2)} under`,
        );
    }
    console.log(JSON.stringify({ edges: edges.size, open, rim, cracks: open - rim, over, overAt }));
    expect(cracks).toEqual([]);
    // Edges shared by four faces: pinches where a floor meets a crossing void's wall exactly on
    // a grid line (at the junctions). Closed, not a gap; a few dozen.
    expect(over).toBeLessThan(200);
  });
});

describe("Iron Peak Mines: the lamps on the rock", () => {
  it("hangs every wall lamp flush on the rock as drawn, and every hanging lamp from the roof (owner: 'fix the lamp in the air')", () => {
    const lamps = fieldLamps(mfield);
    let wall = 0;
    for (const l of lamps) {
      if (l.kind === "daylight") continue;
      const [fx, fz] = l.face;
      if (!fx && !fz) {
        // A hanger up to the drawn roof.
        expect(l.hang, `${l.kind} ${l.x} ${l.y} ${l.z}`).toBeGreaterThan(0);
        expect(drawnRock(mfield, l.x, l.y + l.hang! + 0.12, l.z)).toBe(true);
        continue;
      }
      wall++;
      // Its back (0.07 m behind its centre, drawn 0.06 m out of its point) in the rock, its face out of it.
      expect(
        drawnRock(mfield, l.x - fx * 0.005, l.y, l.z - fz * 0.005),
        `${l.x} ${l.y} ${l.z}`,
      ).toBe(true);
      expect(drawnRock(mfield, l.x + fx * 0.15, l.y, l.z + fz * 0.15), `${l.x} ${l.y} ${l.z}`).toBe(
        false,
      );
    }
    expect(wall).toBeGreaterThan(400);
  });
});
