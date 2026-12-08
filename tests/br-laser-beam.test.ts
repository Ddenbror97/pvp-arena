import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createLaserBeams } from "@/lib/fps/br/laser-beam";

/**
 * Laser Sight beams through a scope (owner, 2026-12-08: "the laser sight looks cut off while
 * scoping with 4x or any other sniper scopes"): a beam and its dot fade by how far off they look
 * (their distance over the zoom), not by their distance alone.
 */
const shaders = () => {
  const scene = new THREE.Scene();
  const fx = createLaserBeams(scene, 2);
  const [beams, dots] = scene.children as THREE.Mesh[];
  return {
    fx,
    beam: beams!.material as THREE.ShaderMaterial,
    dot: dots!.material as THREE.ShaderMaterial,
  };
};
const flat = (s: string) => s.replace(/\s+/g, " ");

describe("Laser Sight beams through a scope", () => {
  it("fade by the distance over the view's zoom, beam and dot alike", () => {
    const { beam, dot } = shaders();
    for (const m of [beam, dot]) {
      const v = flat(m.vertexShader);
      expect(v).toContain("uniform float uZoom;");
      expect(v).toContain("float seen = d / uZoom;");
      expect(v).toContain("smoothstep(20.0, uFar * 0.66, seen)");
      expect(v).toContain("(1.0 - smoothstep(uFar * 0.6, uFar, seen))");
      // Its width still by its true distance in pixels (a scope's pixel is smaller).
      expect(v).toContain("float px = uPixel * d;");
    }
    expect(beam.uniforms["uZoom"]).toBe(dot.uniforms["uZoom"]);
  });

  it("takes the zoom each frame, never under 1", () => {
    const { fx, beam } = shaders();
    const camera = new THREE.PerspectiveCamera(75 / 4, 1, 0.1, 1000);
    fx.begin();
    fx.end(camera, 720, 4);
    expect(beam.uniforms["uZoom"]!.value).toBe(4);
    fx.end(camera, 720);
    expect(beam.uniforms["uZoom"]!.value).toBe(1);
    fx.end(camera, 720, 0.9);
    expect(beam.uniforms["uZoom"]!.value).toBe(1);
  });

  it("reaches a target 120 m off through a 4× scope (it ended in mid-air before)", () => {
    // The shader's fade, as written there: gone by uFar (120 m, 80 m on Low) from the viewer.
    const smooth = (a: number, b: number, x: number) => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const alpha = (d: number, uFar: number, zoom: number) =>
      1 - smooth(uFar * 0.6, uFar, d / Math.max(1, zoom));
    for (const uFar of [80, 120]) {
      expect(alpha(120, uFar, 1)).toBe(0);
      expect(alpha(120, uFar, 4)).toBe(1);
      expect(alpha(150, uFar, 6)).toBe(1);
    }
  });

  it("is given the camera's magnification by the arena, others' beams seen as far as it brings them", () => {
    const arena = flat(readFileSync("src/lib/fps/br/br-arena.ts", "utf8"));
    expect(arena).toContain(
      "const zoom = Math.max( 1, Math.tan(THREE.MathUtils.degToRad(BASE_FOV) / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), );",
    );
    expect(arena).toContain("const seenM = LASER_SEEN_M * zoom;");
    expect(arena).toContain("laserFx.end(camera, drawSize.y, zoom);");
  });
});
