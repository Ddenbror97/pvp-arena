import { expect, test } from "vitest";
import { StaticWorld } from "../src/lib/fps/br/static-world";
import type { Heightfield } from "../src/lib/fps/br/heightfield";
import { encodeServerWorld, decodeServerWorld } from "../src/lib/fps/br/server-world";

test("prebuilt collision preserves hull, support and ray queries through binary tables", () => {
  const hf = { heightAt: () => 0, raycast: () => null } as unknown as Heightfield;
  const source = new StaticWorld(hf, [], { voxel: 0.3, models: {} }, null, [
    [-4, 0, -2, 4, 0.5, 2],
    [-0.2, 0, -3, 0.2, 5, 3],
  ]);
  const baked = encodeServerWorld(source.bakedTables(), "test");
  baked.manifest.chunks = baked.chunks.map((_, i) => String(i));
  const buffers = baked.chunks.map(
    (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer,
  );
  const restored = StaticWorld.fromBaked(
    hf,
    null as never,
    decodeServerWorld(baked.manifest, buffers, "test"),
  );
  for (let x = -5; x <= 5; x += 0.25)
    for (let z = -4; z <= 4; z += 0.5) {
      expect(restored.blocked(x, 0.1, z, 1.8, 0.35)).toBe(source.blocked(x, 0.1, z, 1.8, 0.35));
      expect(restored.supportAt(x, z, 0.3, 10)).toBe(source.supportAt(x, z, 0.3, 10));
      expect(restored.raycast(x, 1, z, 1, 0, 0, 10)).toEqual(source.raycast(x, 1, z, 1, 0, 0, 10));
    }
  expect(() => decodeServerWorld(baked.manifest, buffers, "other-world")).toThrow();
});
