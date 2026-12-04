import * as THREE from "three";

/**
 * A building handing over from one LOD to the next over a few frames, not in one (final render
 * audit, 2026-12-03; owner: "high-speed travel … buildings flashing between different visual
 * states", "interior surfaces or objects flickering through windows or doors", "facades
 * changing colour", "materials switching abruptly").
 *
 * Every LOD of a building is made to look like the one before it (the pictures its middle and
 * far LODs are, the glass drawn apart, the rooms in their shade from outside: facade-glass.ts,
 * interior-style.ts ROOM_SHADE), but not exactly: the near LOD's rooms and furniture behind
 * its panes, the sky in a pane at the angle it is seen, a window frame, are a few hundred
 * pixels that change in the frame its LOD does. Walking, that is a building now and then. At
 * 30 m/s, with the pass choosing again every 8 m, it is every building in the street in turn,
 * several a second, and the street shimmered (lod-walk.mjs --pop: what a frame's own LOD
 * changes put on screen, apart from the camera's motion).
 *
 * So a placement whose LOD changes is drawn in both for `seconds`: the new one over a growing
 * share of its pixels and the old one over the rest, the two shares complementary (the same
 * threshold for both at each pixel, and nothing drawn twice: no ghost, no z-fighting, no
 * blending to sort). The steadying pass blends the pattern into a cross-fade in the air; on the
 * ground it is a quick dissolve. Where the LOD changes is unchanged (by distance, the same for
 * every player): only how it changes.
 *
 *  - Time, not distance: a band of distance would leave a building half dissolved for as long
 *    as a player stood in it. A change takes `seconds` at any speed.
 *  - A placement fading carries a code in its instance (`_fade` on an instanced draw, a texel
 *    of the batch's own texture on a batched one): its start on the fade clock, plus one,
 *    positive for the LOD coming in and negative for the one going. 0 is drawn whole. And its
 *    pin (`_fadeAt`, or the texel beside it). The shader works out how far the fade has got
 *    and where the pin is on screen: nothing is written per frame.
 *  - Only a draw with a fade in it runs the shader that can cut pixels (`variant`): everything
 *    else draws with the very program it drew with before, at its old cost (a shader that can
 *    discard loses the early depth write on some GPUs).
 *  - The pattern is pinned to the placement, not to the screen (`pinFade`). Fixed to the
 *    screen, a building moving across it at speed went through the pattern, and each point of
 *    it took the old LOD and the new one by turns, frame after frame, until the fade ended: a
 *    0.4 s shimmer wherever the two differ (its windows, its rooms), sharpened and, on foot,
 *    not smoothed by the steadying pass. Pinned, the pattern goes where the point of the
 *    building nearest the eye goes on screen, and grows and shrinks as that point comes nearer
 *    or goes: each point of the building changes once (at the pin's depth exactly; across a
 *    wall seen from a car going past, a fraction of a cell off at its far end). Both LODs,
 *    and the panes, work it out from the same numbers in the same way (`invariant`, and the
 *    threshold in whole numbers), so the two shares stay complementary to the pixel.
 */
export const LOD_FADE = {
  /** How long a change of LOD takes (s). */
  seconds: 0.4,
  /**
   * The pinned pattern: not pinned when the eye is nearer the placement's box than `near` (m:
   * inside it), and grown or shrunk by at most `scale` (×) as the eye comes or goes.
   */
  pin: { near: 0.5, scale: [0.125, 8] },
} as const;

/** The fade clock (s), one uniform shared by every shader that fades. */
export type FadeClock = { value: number };

/** The code a placement's instance carries: fading in (`incoming`) or out since `since` (s). */
export const fadeCode = (since: number, incoming: boolean) => (incoming ? since + 1 : -(since + 1));

/** How far a fade begun at `since` has got at `now` (0–1). */
export const fadeProgress = (since: number, now: number) =>
  Math.min(1, Math.max(0, (now - since) / LOD_FADE.seconds));

/**
 * Interleaved gradient noise (Jimenez 2014: fract( 52.9829189 × fract( 0.06711056 x +
 * 0.00583715 y ) )), its neighbours far apart so a share of the cells reads as an even tone, in
 * fixed point: whole numbers, so every shader that runs it gets the same bits for a cell.
 */
const IGN = { x: 288237660, y: 25070368, k: 13564 } as const;

/** The threshold (0–1) of pattern cell (`x`, `y`): the shader's, in the same whole numbers. */
export function fadeThreshold(x: number, y: number) {
  const a = (Math.imul(x | 0, IGN.x) + Math.imul(y | 0, IGN.y)) >>> 0;
  return (Math.imul(a >>> 8, IGN.k) >>> 8) / 16777216;
}

/**
 * Where a fade's pattern is pinned, written to `out` at `at`: the point of the placement's box
 * (`box`, in its own frame; the placement at `x`, `y`, `z`, turned `turn` quarter turns) nearest
 * the eye as the fade begins, and how far that was from the eye (m; 0: not pinned, the eye in
 * the box, where the pattern stays on the screen as before).
 */
export function pinFade(
  out: Float32Array,
  at: number,
  eye: THREE.Vector3,
  place: { x: number; y: number; z: number; turn: number },
  box: THREE.Box3,
) {
  const angle = (place.turn * Math.PI) / 2,
    c = Math.cos(angle),
    s = Math.sin(angle);
  const dx = eye.x - place.x,
    dz = eye.z - place.z;
  // Into the placement's frame (the inverse of its turn about the vertical), onto the box.
  const lx = Math.min(box.max.x, Math.max(box.min.x, c * dx - s * dz)),
    ly = Math.min(box.max.y, Math.max(box.min.y, eye.y - place.y)),
    lz = Math.min(box.max.z, Math.max(box.min.z, s * dx + c * dz));
  const x = place.x + c * lx + s * lz,
    y = place.y + ly,
    z = place.z - s * lx + c * lz;
  const d = Math.hypot(eye.x - x, eye.y - y, eye.z - z);
  if (!(d >= LOD_FADE.pin.near) || box.isEmpty()) {
    out.fill(0, at, at + 4);
    return;
  }
  out[at] = x;
  out[at + 1] = y;
  out[at + 2] = z;
  out[at + 3] = d;
}

/**
 * The viewport the fading shaders draw into (x, y, width, height in pixels), set before each
 * of their draws (`trackView`): the pattern's pin is a place on screen.
 */
export const fadeView = { value: new THREE.Vector4(0, 0, 1, 1) };

/** Keep `fadeView` the viewport `material` draws into. */
export function trackView(material: THREE.Material) {
  const before = material.onBeforeRender;
  material.onBeforeRender = function (renderer, scene, camera, geometry, object, group) {
    renderer.getCurrentViewport(fadeView.value);
    before.call(this, renderer, scene, camera, geometry, object, group);
  };
}

/**
 * Add the fade to a shader (once its own patches have run): the code and pin from the instance
 * (or the batch's texture: two texels an instance), and the cut at the end of the fragment
 * shader (after everything else, so a derivative earlier in it sees its whole quad).
 *
 * The vertex shader works out where the pin is on screen and how far its distance has changed
 * since the fade began, `invariant`: in every shader the same bits from the same numbers, so
 * the incoming LOD and the outgoing one cut the same pixels apart. Each pixel's cell is its
 * offset from the pin at the pattern's scale then (1 px a cell as the fade begins), and its
 * threshold that cell's.
 */
export function patchFade(
  shader: THREE.WebGLProgramParametersWithUniforms,
  clock: FadeClock,
  ids: { value: THREE.Texture | null } | null = null,
) {
  shader.uniforms["uBrFadeNow"] = clock;
  shader.uniforms["uBrFadeView"] = fadeView;
  if (ids) shader.uniforms["uBrFadeIds"] = ids;
  const [least, most] = LOD_FADE.pin.scale;
  shader.vertexShader = shader.vertexShader
    .replace(
      "#include <common>",
      `#include <common>
      #ifdef USE_BATCHING
        uniform highp sampler2D uBrFadeIds;
      #else
        attribute float _fade;
        attribute vec4 _fadeAt;
      #endif
      uniform vec4 uBrFadeView;
      invariant flat varying vec4 vBrFade;`,
    )
    .replace(
      "void main() {",
      `void main() {
      {
        float brCode;
        vec4 brAt;
        #ifdef USE_BATCHING
          int brFadeSize = textureSize( uBrFadeIds, 0 ).x;
          int brFadeAt = 2 * int( getIndirectIndex( gl_DrawID ) );
          ivec2 brFadeTexel = ivec2( brFadeAt % brFadeSize, brFadeAt / brFadeSize );
          brCode = texelFetch( uBrFadeIds, brFadeTexel, 0 ).r;
          brAt = texelFetch( uBrFadeIds, brFadeTexel + ivec2( 1, 0 ), 0 );
        #else
          brCode = _fade;
          brAt = _fadeAt;
        #endif
        // (code, the pin on screen in pixels, the pattern's scale: unpinned, the screen's own.)
        vBrFade = vec4( brCode, 0.0, 0.0, 1.0 );
        if ( brCode != 0.0 && brAt.w > 0.0 ) {
          vec4 brPin = projectionMatrix * ( viewMatrix * vec4( brAt.xyz, 1.0 ) );
          if ( brPin.w > 0.0 ) {
            vBrFade.yz = ( brPin.xy / brPin.w * 0.5 + 0.5 ) * uBrFadeView.zw + uBrFadeView.xy;
            vBrFade.w = clamp( distance( cameraPosition, brAt.xyz ) / brAt.w, ${least.toFixed(3)}, ${most.toFixed(3)} );
          }
        }
      }`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>
      flat varying vec4 vBrFade;
      uniform float uBrFadeNow;
      float brFadeThreshold( vec2 cell ) {
        uvec2 c = uvec2( ivec2( floor( cell ) ) );
        uint a = c.x * ${IGN.x}u + c.y * ${IGN.y}u;
        return float( ( ( a >> 8u ) * ${IGN.k}u ) >> 8u ) * ( 1.0 / 16777216.0 );
      }`,
    )
    .replace(
      "#include <dithering_fragment>",
      `#include <dithering_fragment>
      if ( vBrFade.x != 0.0 ) {
        // (The new LOD over the cells under the fade's progress, the old one over the rest.)
        float brFadeT = clamp( ( uBrFadeNow - abs( vBrFade.x ) + 1.0 ) * ${(1 / LOD_FADE.seconds).toFixed(4)}, 0.0, 1.0 );
        float brFadeD = brFadeThreshold( ( gl_FragCoord.xy - vBrFade.yz ) * vBrFade.w );
        if ( vBrFade.x > 0.0 ? brFadeD >= brFadeT : brFadeD < brFadeT ) discard;
      }`,
    );
}

/**
 * The texture a batch's fades are kept in, two texels an instance (an even number to a row, so
 * an instance's two are side by side): its code, and its pin (`pinFade`).
 */
export function fadeTexture(instances: number) {
  const rows = Math.max(1, Math.ceil(Math.sqrt(instances)));
  const texture = new THREE.DataTexture(
    new Float32Array(rows * rows * 8),
    rows * 2,
    rows,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  texture.needsUpdate = true;
  return texture;
}

/**
 * The fading twin of each material: the same material and patches, and the fade on top. Made
 * once per material (materials shared by many models' LODs share their twin too), for the
 * draws that have a fade in them.
 */
export function createFadeVariants(clock: FadeClock) {
  const twins = new Map<THREE.Material, THREE.Material>();
  return {
    clock,
    /** The fading twin of `main` (`ids`: a batch's texture of codes). */
    variant(main: THREE.Material, ids: { value: THREE.Texture | null } | null = null) {
      let twin = twins.get(main);
      if (twin) return twin;
      twin = main.clone();
      twin.name = main.name;
      const compile = main.onBeforeCompile,
        key = main.customProgramCacheKey;
      twin.onBeforeCompile = (shader, renderer) => {
        compile.call(main, shader, renderer);
        patchFade(shader, clock, ids);
      };
      twin.customProgramCacheKey = () => `${key.call(main)}|br-lod-fade-v2`;
      trackView(twin);
      twins.set(main, twin);
      return twin;
    },
    /** `main`'s twin is no longer used: freed. */
    release(main: THREE.Material) {
      const twin = twins.get(main);
      if (!twin) return;
      twins.delete(main);
      twin.dispose();
    },
    get count() {
      return twins.size;
    },
    dispose() {
      for (const twin of twins.values()) twin.dispose();
      twins.clear();
    },
  };
}
export type FadeVariants = ReturnType<typeof createFadeVariants>;
