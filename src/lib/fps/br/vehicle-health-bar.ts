import * as THREE from "three";

/**
 * The health bar over a damaged vehicle (owner, 2026-11-11: "a car/bike should have like a life
 * bar to see when it will explode"; 2026-12-08: "upgrade vicels health bar to more mordern").
 *
 * It was two world-space sprites, a dark track 1.3 m wide and a flat fill offset half of that
 * in world x: up close a slab of sky-tinted grey a metre across, and from the side the fill slid
 * off its track (the offset was the world's, not the screen's). Now it is one camera-facing quad
 * sized in screen pixels, drawn by its own shader, one draw a bar:
 *  - a pill with a dark glass track and a thin outline, the same few pixels sharp at any
 *    distance (wider up close, `PX`, narrowing to `PX_FAR` by BAR_RANGE);
 *  - the fill in a colour that runs from green through amber to red as the health goes, lit
 *    from above (a gloss on its top half), split into quarters by fine notches;
 *  - the damage just taken shown pale behind the fill for a moment and then drained into it
 *    (`ghost`), as game bars do, so a hit reads at a glance;
 *  - under a quarter, the fill pulses (about to burn out).
 * Unlit, not fogged and not tone-mapped (a HUD's colours), drawn after the world and hidden by
 * what stands in front of the vehicle (depth-tested, as before: a bar never shows a car through a
 * wall).
 */
export const HEALTH_BAR = {
  /** Its size (CSS pixels) within NEAR m of the eye, and at BAR_RANGE. */
  px: [120, 16] as const,
  pxFar: [74, 10] as const,
  near: 8,
  /** Damage shown pale for this long (s), then drained at this share of the bar a second. */
  ghostHold: 0.45,
  ghostDrain: 0.9,
} as const;

const vertex = /* glsl */ `
  uniform vec2 uSize;
  uniform vec2 uViewport;
  varying vec2 vUv;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main() {
    vUv = uv;
    // The anchor (the quad's middle) in clip space, the corners out from it in pixels.
    vec4 at = projectionMatrix * modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    at.xy += position.xy * uSize / uViewport * 2.0 * at.w;
    gl_Position = at;
    #include <logdepthbuf_vertex>
  }
`;

const fragment = /* glsl */ `
  uniform vec2 uSize;
  uniform float uHp;
  uniform float uGhost;
  uniform float uTime;
  uniform float uOpacity;
  varying vec2 vUv;
  #include <logdepthbuf_pars_fragment>
  // A rounded box's signed distance (pixels): p from its middle, b its reach each way, r the corners.
  float box(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }
  void main() {
    #include <logdepthbuf_fragment>
    vec2 p = (vUv - 0.5) * uSize;
    vec2 hs = uSize * 0.5;
    // Outline, track, and the inner channel the fill runs in (1.5 px in from the track).
    float dOut = box(p, hs, hs.y);
    float aa = 0.75;
    float shape = 1.0 - smoothstep(-aa, aa, dOut);
    if (shape <= 0.002) discard;
    vec2 inHalf = hs - 2.5;
    float dIn = box(p, inHalf, max(inHalf.y, 0.5));
    float channel = 1.0 - smoothstep(-aa, aa, dIn);
    vec3 col = vec3(0.02, 0.025, 0.03);
    float alpha = 0.72;
    // The track: dark glass, a little lighter at the top.
    float y = clamp((p.y + inHalf.y) / (2.0 * inHalf.y), 0.0, 1.0);
    vec3 track = mix(vec3(0.07, 0.08, 0.095), vec3(0.14, 0.155, 0.17), y);
    col = mix(col, track, channel);
    // Where along the channel (0 at its left end, 1 at its right).
    float x = clamp((p.x + inHalf.x) / (2.0 * inHalf.x), 0.0, 1.0);
    float edge = aa / (2.0 * inHalf.x);
    float hp = clamp(uHp, 0.0, 1.0);
    // The damage just taken, pale.
    float ghost = (1.0 - smoothstep(uGhost - edge, uGhost + edge, x)) * channel;
    col = mix(col, vec3(0.92, 0.9, 0.86), ghost * 0.6);
    // The fill: green, amber, red as it goes; glossed on top; notched in quarters.
    float fill = (1.0 - smoothstep(hp - edge, hp + edge, x)) * channel;
    vec3 good = vec3(0.30, 0.86, 0.46), mid = vec3(0.98, 0.72, 0.16), bad = vec3(0.98, 0.25, 0.28);
    vec3 c = hp > 0.5 ? mix(mid, good, (hp - 0.5) * 2.0) : mix(bad, mid, smoothstep(0.15, 0.5, hp));
    c *= mix(0.78, 1.18, y);
    c += smoothstep(0.55, 0.95, y) * 0.12;
    if (hp < 0.25) c *= 0.82 + 0.28 * (0.5 + 0.5 * sin(uTime * 9.0));
    float notch = 0.0;
    for (int i = 1; i < 4; i++) {
      float nx = float(i) * 0.25;
      notch = max(notch, 1.0 - smoothstep(0.0, 1.0, abs(x - nx) * 2.0 * inHalf.x));
    }
    c = mix(c, c * 0.45, notch * 0.75);
    col = mix(col, c, fill);
    // The outline: a hairline lighter than the track round the pill.
    float rim = smoothstep(-2.2, -1.2, dOut) * (1.0 - smoothstep(-aa, aa, dOut));
    col = mix(col, vec3(0.75, 0.8, 0.85), rim * 0.35);
    alpha = mix(alpha, 0.95, max(fill, ghost));
    gl_FragColor = vec4(col, alpha * shape * uOpacity);
  }
`;

/** One bar: a quad its shader sizes in pixels. `set` each frame it is shown. */
export function createHealthBar() {
  const uniforms = {
    uSize: { value: new THREE.Vector2(HEALTH_BAR.px[0], HEALTH_BAR.px[1]) },
    uViewport: { value: new THREE.Vector2(1280, 720) },
    uHp: { value: 1 },
    uGhost: { value: 1 },
    uTime: { value: 0 },
    uOpacity: { value: 1 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    toneMapped: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  mesh.name = "health-bar";
  mesh.renderOrder = 4;
  // (Its size is the shader's: no bounds to cull against.)
  mesh.frustumCulled = false;
  const viewport = new THREE.Vector4();
  mesh.onBeforeRender = (renderer) => {
    renderer.getCurrentViewport(viewport);
    // (In CSS pixels: the same size on a high-DPI screen.)
    const dpr = renderer.getPixelRatio();
    uniforms.uViewport.value.set(viewport.z / dpr, viewport.w / dpr);
  };
  let ghost = 1,
    lastHp = NaN,
    hitAt = -Infinity,
    lastAt = NaN;
  return {
    mesh,
    /** This frame: health 0–1, the eye's distance (m) and the range it is shown to, time (s). */
    set(hp: number, distance: number, range: number, now: number) {
      const dt = Number.isFinite(lastAt) ? Math.min(0.1, Math.max(0, now - lastAt)) : 0;
      lastAt = now;
      // (Seen first already damaged: no hit to show.)
      if (!Number.isFinite(lastHp)) ghost = hp;
      else if (hp < lastHp - 1e-4) {
        // A new hit: the pale part starts where the fill was (or stays where it already is).
        ghost = Math.max(ghost, lastHp);
        hitAt = now;
      } else if (hp > ghost) ghost = hp;
      lastHp = hp;
      if (now - hitAt > HEALTH_BAR.ghostHold)
        ghost = Math.max(hp, ghost - HEALTH_BAR.ghostDrain * dt);
      const t = Math.min(1, Math.max(0, (distance - HEALTH_BAR.near) / (range - HEALTH_BAR.near)));
      uniforms.uSize.value.set(
        HEALTH_BAR.px[0] + (HEALTH_BAR.pxFar[0] - HEALTH_BAR.px[0]) * t,
        HEALTH_BAR.px[1] + (HEALTH_BAR.pxFar[1] - HEALTH_BAR.px[1]) * t,
      );
      uniforms.uHp.value = hp;
      uniforms.uGhost.value = ghost;
      uniforms.uTime.value = now;
      // Fading out over the last tenth of its range.
      uniforms.uOpacity.value = Math.min(1, Math.max(0, (range - distance) / (range * 0.1)));
    },
    /** For the tests: what the pale part stands at. */
    get ghost() {
      return ghost;
    },
    dispose() {
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
export type HealthBar = ReturnType<typeof createHealthBar>;
