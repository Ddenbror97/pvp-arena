/**
 * Iron Peak Mines' rock (bundled and run by bake-mine.mjs): the surface of the voids built from
 * the shared layout (src/lib/fps/br/mine-surface.ts), simplified within 2 cm, lit, quantised and
 * meshopt-encoded per chunk, for mine-renderer.ts to stream.
 *
 * A chunk file: u32 header length, the header (JSON), zero padding to 4 bytes, the encoded
 * vertex buffer, the encoded index buffer. A vertex is 20 bytes: position (int16 × 3, metres ×
 * 64 from the chunk's origin) and a pad, normal (int8 × 3) and a pad, light (RGB + AO, uint8)
 * and material weights (strata tone, wet, iron, concrete, uint8).
 */
import fs from "node:fs";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import { decodeHeightfield } from "../../src/lib/fps/br/heightfield";
import {
  bakeMineChunk,
  buildMineGeometry,
  mineField,
  quantOrigin,
  seatLamps,
  TIMES,
} from "../../src/lib/fps/br/mine-surface";
import { mineLamps } from "../../src/lib/fps/br/mine-lamps";
import { MINE_SECTORS } from "../../src/lib/fps/br/mine-layout";
import { WORLD_ASSETS } from "../../src/lib/fps/br/world";

/** Position quantisation (units a metre), and the simplifier's error (m). */
const Q = 64;
const ERROR = 0.02;
const STRIDE = 20;

export async function bakeMine(digest: string, dir: string) {
  await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  const b = fs.readFileSync("public" + WORLD_ASSETS.height);
  const hf = await decodeHeightfield(
    b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer,
    true,
  );
  const t0 = performance.now();
  const mf = mineField(hf);
  const geometry = buildMineGeometry(mf);
  // (The lamps seated on the drawn rock once, for every chunk's light.)
  const lamps = seatLamps(
    mf,
    mineLamps((x, z) => hf.heightAt(x, z)),
  );
  const t1 = performance.now();
  const chunks: Array<Record<string, unknown>> = [];
  let tris = 0,
    verts = 0,
    bytes = 0;
  for (const g of geometry) {
    // Simplified (the open rock faces lose most of their grid), only the vertices kept.
    const [simple] = MeshoptSimplifier.simplify(g.indices, g.positions, 3, 0, ERROR, [
      "ErrorAbsolute",
      "LockBorder",
    ]);
    // Ordered for the vertex cache and the encoder.
    const [remap, n] = MeshoptEncoder.reorderMesh(simple, true, false);
    const P = new Float32Array(n * 3);
    for (let v = 0; v < remap.length; v++)
      if (remap[v] !== 0xffffffff) P.set(g.positions.subarray(v * 3, v * 3 + 3), remap[v]! * 3);
    const c = bakeMineChunk(mf, { ...g, positions: P, indices: simple }, lamps);
    const [x0, y0, z0, x1, y1, z1] = c.bounds;
    // On the 1/Q grid: a vertex two chunks share (a seam) quantises to the same point in each
    // (an origin off the grid rounded it apart, a hairline crack along every seam).
    const origin = quantOrigin([(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], Q);
    if (Math.max(x1 - x0, y1 - y0, z1 - z0) * Q > 65000)
      throw new Error(`mine chunk ${c.id} too large to quantise`);
    const raw = new ArrayBuffer(n * STRIDE);
    const i16 = new Int16Array(raw),
      i8 = new Int8Array(raw),
      u8 = new Uint8Array(raw);
    for (let v = 0; v < n; v++) {
      const o = v * STRIDE;
      for (let e = 0; e < 3; e++) {
        i16[o / 2 + e] = Math.round((c.positions[v * 3 + e]! - origin[e]!) * Q);
        i8[o + 8 + e] = Math.round(c.normals[v * 3 + e]! * 127);
        u8[o + 12 + e] = c.light[v * 4 + e]!;
        u8[o + 16 + e] = c.mat[v * 4 + e]!;
      }
      u8[o + 15] = c.light[v * 4 + 3]!;
      u8[o + 19] = c.mat[v * 4 + 3]!;
    }
    const indexSize = n < 65536 ? 2 : 4;
    const index = indexSize === 2 ? new Uint16Array(simple) : simple;
    const vb = MeshoptEncoder.encodeVertexBuffer(new Uint8Array(raw), n, STRIDE);
    const ib = MeshoptEncoder.encodeIndexBuffer(
      new Uint8Array(index.buffer, index.byteOffset, index.byteLength),
      index.length,
      indexSize,
    );
    const header = {
      v: 1,
      id: c.id,
      tunnel: c.tunnel,
      sector: MINE_SECTORS[c.sector],
      origin,
      scale: 1 / Q,
      stride: STRIDE,
      vertexCount: n,
      indexCount: index.length,
      indexSize,
      vertexBytes: vb.length,
      indexBytes: ib.length,
    };
    const head = new TextEncoder().encode(JSON.stringify(header));
    const pad = (4 - ((4 + head.length) % 4)) % 4;
    const file = new Uint8Array(4 + head.length + pad + vb.length + ib.length);
    new DataView(file.buffer).setUint32(0, head.length, true);
    file.set(head, 4);
    file.set(vb, 4 + head.length + pad);
    file.set(ib, 4 + head.length + pad + vb.length);
    const name = `chunk-${c.id}-${digest.slice(0, 10)}.bin`;
    fs.writeFileSync(`${dir}/${name}`, file);
    chunks.push({
      id: c.id,
      tunnel: c.tunnel,
      sector: MINE_SECTORS[c.sector],
      file: `/fps/br/mine/${name}`,
      bounds: c.bounds.map((v) => +v.toFixed(2)),
      tris: index.length / 3,
      verts: n,
      bytes: file.length,
    });
    tris += index.length / 3;
    verts += n;
    bytes += file.length;
  }
  const t2 = performance.now();
  return {
    manifest: { version: 1, digest, chunks },
    summary: {
      chunks: chunks.length,
      tris,
      verts,
      MiB: +(bytes / 1048576).toFixed(2),
      geometryS: +((t1 - t0) / 1000).toFixed(1),
      bakeS: +((t2 - t1) / 1000).toFixed(1),
      ...TIMES,
    },
  };
}
