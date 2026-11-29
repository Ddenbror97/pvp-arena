import type * as THREE from "three";

/**
 * The window frames dress_generic.mjs gave the older procedural buildings (2026-11-29): 7 cm
 * bars round each pane, a material of their own ("Window frames"). Up close they are the
 * window's frame. From 30 m or so a bar is a pixel or less, and drawn solid it blinked in and
 * out against the glass as the view moved (the flicker captures: +10–20 % in the apartment and
 * townhouse views, pale or dark frames alike; and narrowing the bars with distance only made
 * them finer). So the bars fade out, as glass does over what is behind it, from FADE[0] to
 * FADE[1] m: what a sub-pixel bar adds is then a fraction of its contrast, and past FADE[1] the
 * window is as it was before the frames. Past it, too, each bar closes onto its own middle line
 * (attribute _shrink: the step there, in metres) and draws nothing at all.
 */
export const FRAME_FADE: readonly [number, number] = [18, 34];
export const WINDOW_FRAMES = "Window frames";

const patched = new WeakSet<THREE.Material>();

export function isWindowFrames(material: THREE.Material): boolean {
  return material.name === WINDOW_FRAMES;
}

export function applyWindowFrames(material: THREE.Material) {
  if (patched.has(material)) return;
  patched.add(material);
  // Blended over the glass, drawn after it (the panes are transparent too), no depth of its own.
  material.transparent = true;
  material.depthWrite = false;
  const [near, far] = FRAME_FADE.map((v) => v.toFixed(1));
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec3 _shrink;\nvarying float vBrFrD;",
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        {
          vec4 brFrW = vec4(transformed, 1.0);
          mat4 brFrM = modelMatrix;
          #ifdef USE_INSTANCING
            brFrW = instanceMatrix * brFrW;
            brFrM = modelMatrix * instanceMatrix;
          #endif
          vBrFrD = length((modelViewMatrix * brFrW).xyz);
          // (_shrink is in metres; the positions are quantized, the node's scale in the
          // matrices: back to the geometry's own units. A placement's own scale, which none of
          // these buildings has, would scale the step with it.)
          transformed += _shrink / length(brFrM[0].xyz) * step(${far}, vBrFrD);
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vBrFrD;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        diffuseColor.a *= 1.0 - smoothstep(${near}, ${far}, vBrFrD);`,
      );
  };
  const key = material.customProgramCacheKey;
  material.customProgramCacheKey = () => `${key.call(material)}|br-window-frames-v2`;
  material.needsUpdate = true;
}
