import type { WebGLRenderer } from "three";

/**
 * Flat varyings take a triangle's first vertex, as Direct3D and Metal do themselves (final
 * performance audit, 2026-12-07).
 *
 * WebGL's rule is the last vertex. Chrome on Windows draws through Direct3D 11, whose rule is
 * the first, and keeps WebGL's by putting a geometry shader behind every program that has a
 * `flat` varying, to turn each triangle's vertices round (ANGLE; on a Mac, where Metal has no
 * geometry shaders, the work-around is slower still). Every tree on the island is drawn by such
 * a program (vegetation-renderer.ts: the share of the fade's dither a tree draws and its foot on
 * screen are `flat`), and so is every building while it changes LOD (lod-fade.ts);
 * building-weather.ts had already found `flat` "half as slow again" on the RTX 2050 and gone
 * without it. Measured on the owner's Intel UHD in the real client (Low, 1280x720, one page,
 * the rule switched back and forth): the frame's GPU time 16.5 to 15.2 ms in the pine forest
 * (48.8 to 52.4 fps), 17.1 to 16.5 ms in open fields, 15.5 to 15.0 ms Downtown.
 *
 * WEBGL_provoking_vertex lets a page ask for the first-vertex rule, and the geometry shader is
 * not used. Which vertex provokes changes nothing here: every `flat` varying in the game is
 * worked out from its instance's own numbers and from uniforms, the same at all three vertices
 * of a triangle (tests/br-provoking-vertex.test.ts holds the shaders to that).
 *
 * `set`: whether the rule was set (false: the browser has no such extension, and draws as
 * before). It is set again after a lost context comes back (a new context starts at WebGL's
 * rule), until `dispose` (the renderer's own end: nothing of it is left listening).
 */
export function provokeByFirstVertex(renderer: WebGLRenderer): {
  readonly set: boolean;
  dispose(): void;
} {
  const ask = () => {
    const gl = renderer.getContext();
    const ext = gl.getExtension("WEBGL_provoking_vertex") as ProvokingVertex | null;
    if (!ext) return false;
    ext.provokingVertexWEBGL(ext.FIRST_VERTEX_CONVENTION_WEBGL);
    return true;
  };
  const again = () => void ask();
  renderer.domElement.addEventListener("webglcontextrestored", again);
  return {
    set: ask(),
    dispose: () => renderer.domElement.removeEventListener("webglcontextrestored", again),
  };
}

/** WEBGL_provoking_vertex (not in TypeScript's DOM library yet). */
type ProvokingVertex = {
  readonly FIRST_VERTEX_CONVENTION_WEBGL: number;
  readonly LAST_VERTEX_CONVENTION_WEBGL: number;
  provokingVertexWEBGL(mode: number): void;
};
