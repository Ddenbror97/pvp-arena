import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { bakeGeometry } from "@/lib/fps/br/baked-model";
import { LOOT_NEAR_HYSTERESIS, LOOT_NEAR_M, lootDrawnFar } from "@/lib/fps/br/loot-renderer";

/**
 * Loot draw calls (GPU audit 2026-11-28): items past LOOT_NEAR_M are drawn from one batched
 * mesh of per-vertex coloured copies; near ones as before.
 */
describe("which loot is drawn from the far batch", () => {
  it("goes far past the ring and comes back only nearer", () => {
    expect(lootDrawnFar(false, LOOT_NEAR_M - 0.1)).toBe(false);
    expect(lootDrawnFar(false, LOOT_NEAR_M + 0.1)).toBe(true);
    expect(lootDrawnFar(true, LOOT_NEAR_M - 0.1)).toBe(true);
    expect(lootDrawnFar(true, LOOT_NEAR_M * LOOT_NEAR_HYSTERESIS - 0.1)).toBe(false);
  });
  it("is the full model through a scope that brings it inside the ring", () => {
    expect(lootDrawnFar(false, 60, 1)).toBe(true);
    expect(lootDrawnFar(false, 60, 4)).toBe(false);
    expect(lootDrawnFar(true, 60, 2)).toBe(true);
  });
});

describe("a baked copy of an item", () => {
  it("keeps an unlit part glowing its own colour (the tablet's screen)", () => {
    const screen = new THREE.MeshBasicMaterial({ color: 0x3366ff });
    const body = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.4 });
    const holder = new THREE.Group();
    holder.add(
      new THREE.Mesh(new THREE.PlaneGeometry(1, 1), screen),
      new THREE.Mesh(new THREE.BoxGeometry(1, 0.1, 1), body),
    );
    const g = bakeGeometry(holder, null);
    const colour = g.attributes["color"]!,
      glow = g.attributes["brEmissive"]!;
    const blue = new THREE.Color(0x3366ff);
    // The plane's four vertices first: no lit colour, all glow.
    for (let i = 0; i < 4; i++) {
      expect(colour.getX(i) + colour.getY(i) + colour.getZ(i)).toBe(0);
      expect(glow.getZ(i)).toBeCloseTo(blue.b, 5);
    }
    // The body: lit, no glow.
    expect(colour.getX(4)).toBeGreaterThan(0);
    expect(glow.getX(4) + glow.getY(4) + glow.getZ(4)).toBe(0);
  });
});

describe("a baked copy of a textured item", () => {
  it("reads the picture across a face, not only at its corners", () => {
    // A 30 cm face whose picture is white with a red middle (the medkit's cross).
    const material = new THREE.MeshStandardMaterial();
    material.map = new THREE.Texture();
    const holder = new THREE.Group();
    holder.add(new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), material));
    const picture = (_t: THREE.Texture, u: number, v: number, out: number[]) => {
      const middle = Math.abs(u - 0.5) < 0.2 && Math.abs(v - 0.5) < 0.2;
      out[0] = 1;
      out[1] = out[2] = middle ? 0 : 1;
      out[3] = 1;
      return true;
    };
    const red = (g: THREE.BufferGeometry) => {
      const c = g.attributes["color"]!;
      let n = 0;
      for (let i = 0; i < c.count; i++) if (c.getY(i) < 0.5) n++;
      return n;
    };
    const corners = bakeGeometry(holder, picture as never);
    expect(corners.index!.count / 3).toBe(2);
    expect(red(corners)).toBe(0);
    const cut = bakeGeometry(holder, picture as never, null, 0.03);
    // Each of the two triangles as an 8 × 8 grid (the most a triangle is cut).
    expect(cut.index!.count / 3).toBe(2 * 64);
    expect(red(cut)).toBeGreaterThan(10);
    // The same face: nothing sticks out of it.
    cut.computeBoundingBox();
    expect(cut.boundingBox!.max.x).toBeCloseTo(0.15, 5);
    expect(cut.boundingBox!.min.y).toBeCloseTo(-0.15, 5);
  });

  it("asks for the average of the picture round each reading, a cell wide", () => {
    const material = new THREE.MeshStandardMaterial();
    material.map = new THREE.Texture();
    const holder = new THREE.Group();
    holder.add(new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), material));
    const asked: Array<[number, number]> = [];
    const picture = (_t: THREE.Texture, _u: number, _v: number, out: number[], du = 0, dv = 0) => {
      asked.push([du, dv]);
      out[0] = out[1] = out[2] = out[3] = 1;
      return true;
    };
    bakeGeometry(holder, picture as never);
    expect(asked.every(([du, dv]) => du === 0 && dv === 0)).toBe(true);
    asked.length = 0;
    bakeGeometry(holder, picture as never, null, 0.03);
    // The face is the whole picture, cut 8 across: each reading stands for an eighth of it.
    expect(asked.length).toBeGreaterThan(0);
    for (const [du, dv] of asked) {
      expect(du).toBeCloseTo(1 / 8, 5);
      expect(dv).toBeCloseTo(1 / 8, 5);
    }
  });
});
