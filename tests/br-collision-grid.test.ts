import { expect, test } from "vitest";
import type { Heightfield } from "@/lib/fps/br/heightfield";
import { StaticWorld } from "@/lib/fps/br/static-world";

test("fine collision cells retain edge-crossing hulls, supports and diagonal rays without duplicate visits", () => {
  const flat = { heightAt: () => 0, raycast: () => null } as unknown as Heightfield;
  const world = new StaticWorld(flat, [], { voxel: 0.3, models: {} }, null, [
    [3.9, 0, 3.9, 4.1, 2, 4.1],
    [-4.1, 0, -4.1, -3.9, 2, -3.9],
    [-12, 8, -12, 12, 9, 12],
  ]);
  for (const sign of [-1, 1]) {
    const x = 4 * sign;
    expect(world.blocked(x, 0.01, x, 1.8, 0.35)).toBe(true);
    expect(world.blocked(3 * sign, 0.01, 3 * sign, 1.8, 0.35)).toBe(false);
    expect(world.supportAt(x, x, 0.35, 2)).toBe(2);
    expect(world.supportAt(x, x, 0.35, 10)).toBe(9);
    const hit = world.raycast(0, 1, 0, sign, 0, sign, 20);
    expect(hit?.kind).toBe("box");
    expect(hit?.distance).toBeCloseTo(3.9 * Math.SQRT2, 5);
  }
  const visited: number[] = [];
  world.forEachBox(-6, -6, 6, 6, (i) => visited.push(i));
  expect(visited.sort()).toEqual([0, 1, 2]);
  // Interleaving the single-cell fast path must not suppress a later multi-cell visit.
  for (let repeat = 0; repeat < 3; repeat++) {
    const one: number[] = [],
      many: number[] = [];
    world.forEachBox(1, 1, 2, 2, (i) => one.push(i));
    world.forEachBox(-6, -6, 6, 6, (i) => many.push(i));
    expect(new Set(one).size).toBe(one.length);
    expect(one).toContain(2);
    expect(many.sort()).toEqual([0, 1, 2]);
  }
});

test("server collision cache stays bounded across generations and oversized cells", () => {
  const flat = { heightAt: () => 0, raycast: () => null } as unknown as Heightfield;
  const boxes: number[][] = [];
  for (let cell = 0; cell < 200; cell++)
    for (let i = 0; i < 20; i++)
      boxes.push([cell * 8, i * 0.1, 0, cell * 8 + 1, i * 0.1 + 0.05, 1]);
  const world = new StaticWorld(flat, [], { voxel: 0.3, models: {} }, null, boxes);
  world.setCellCacheBudget(1024);
  for (let pass = 0; pass < 3; pass++)
    for (let cell = 0; cell < 200; cell++) {
      expect(world.blocked(cell * 8 + 0.5, 0.01, 0.5, 1.8, 0.35)).toBe(true);
      const cache = (
        world as unknown as {
          hot: {
            boxes: Array<Float32Array | undefined>;
            young: Map<number, Float32Array>;
            old: Map<number, Float32Array>;
          };
        }
      ).hot;
      const buffers = new Set([
        ...cache.young.values(),
        ...cache.old.values(),
        ...cache.boxes.filter((b): b is Float32Array => !!b),
      ]);
      expect([...buffers].reduce((n, b) => n + b.byteLength, 0)).toBeLessThanOrEqual(2048);
    }
});
