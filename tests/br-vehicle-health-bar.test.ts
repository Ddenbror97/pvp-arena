import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createHealthBar, HEALTH_BAR } from "@/lib/fps/br/vehicle-health-bar";

/** The vehicles' health bar (owner, 2026-12-08: "upgrade vicels health bar to more mordern"). */
describe("vehicle health bar", () => {
  it("is one camera-facing quad sized in pixels, depth-tested, unlit and unfogged", () => {
    const bar = createHealthBar();
    const m = bar.mesh.material as THREE.ShaderMaterial;
    expect(bar.mesh.geometry.getAttribute("position").count).toBe(4);
    expect(m.depthTest).toBe(true);
    expect(m.depthWrite).toBe(false);
    expect(m.toneMapped).toBe(false);
    expect(m.fog).toBe(false);
    const v = m.vertexShader.replace(/\s+/g, " ");
    expect(v).toContain("at.xy += position.xy * uSize / uViewport * 2.0 * at.w;");
    // (No GLSL ES reserved word as a name: `half` broke the compile once in a draft.)
    expect(m.fragmentShader).not.toMatch(/\bhalf\b/);
    bar.dispose();
  });

  it("narrows with distance and fades out at the end of its range", () => {
    const bar = createHealthBar();
    const u = (bar.mesh.material as THREE.ShaderMaterial).uniforms;
    bar.set(0.5, 5, 70, 0);
    expect(u["uSize"]!.value.toArray()).toEqual([...HEALTH_BAR.px]);
    bar.set(0.5, 70, 70, 0.1);
    expect(u["uSize"]!.value.toArray()).toEqual([...HEALTH_BAR.pxFar]);
    expect(u["uOpacity"]!.value).toBe(0);
    bar.set(0.5, 40, 70, 0.2);
    expect(u["uOpacity"]!.value).toBe(1);
  });

  it("shows a hit pale for a moment, then drains it into the fill", () => {
    const bar = createHealthBar();
    // First seen already damaged: no hit to show.
    bar.set(0.6, 10, 70, 0);
    expect(bar.ghost).toBe(0.6);
    // Hit: 0.6 → 0.4, the pale part from where the fill was.
    bar.set(0.4, 10, 70, 1);
    expect(bar.ghost).toBe(0.6);
    // Held a moment…
    for (let t = 1.05; t < 1 + HEALTH_BAR.ghostHold; t += 0.05) bar.set(0.4, 10, 70, t);
    expect(bar.ghost).toBe(0.6);
    // …then drained.
    for (let t = 1.5; t < 2; t += 0.05) bar.set(0.4, 10, 70, t);
    expect(bar.ghost).toBe(0.4);
    // Repaired: nothing pale.
    bar.set(0.9, 10, 70, 2.1);
    expect(bar.ghost).toBe(0.9);
  });

  it("replaces the two world-space sprites over a damaged vehicle", () => {
    const src = readFileSync("src/lib/fps/br/vehicle-renderer.ts", "utf8");
    expect(src).toContain("const bar = createHealthBar();");
    expect(src).toContain(
      "bar.set(hp, s.object.position.distanceTo(eye!), BAR_RANGE, now / 1000);",
    );
    expect(src).not.toContain("SpriteMaterial");
    // Its program compiled behind the loading screen with the rest.
    expect(src).toContain("wreckMat), warmBar.mesh);");
  });
});
