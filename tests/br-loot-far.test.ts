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
