import * as THREE from "three";

/**
 * Laser Sight beams and dots (owner, 2026-11-29: "a thin, clearly visible beam … a visible laser
 * impact dot … never extend visibly through solid objects … lightweight rendering"). Every beam
 * in view is one instance of one camera-facing ribbon, every dot one instance of one billboard:
 * two draw calls in all, however many lasers are on, no lights, no shadows and no per-frame
 * allocation. The ends come from the caller (the emitter on the gun, and where the aim meets the
 * world: laserTarget), so a beam stops at the wall it hits and the depth test hides what stands
 * in front of it.
 *
 * Both are drawn additively, unlit and not tone-mapped (a laser is its own light): strong in
 * shade and indoors, faint against a bright sky, as a real one. A ribbon never gets thinner
 * than about a pixel; a beam that would be thinner fades instead, so a distant one neither
 * shimmers nor crawls (the edge-flicker fix of 2026-11-24 for wires, the same rule). Its glow
 * fades with the viewer's distance (`fade`: gone by `far`); dots too.
 *
 * Far off it is weaker (owner, 2026-11-30: "slightly to strong on far distance"). Held to a
 * pixel and a half, with a glow four times that, a beam 60–120 m away read as a bright line
 * several pixels wide, as strong as one across the room, and its dot as a ten-pixel spot. Now
 * the beam loses up to half its strength between FAR_FROM metres and two thirds of its range,
 * its glow narrows to two and a half times the core, and a beam too thin for a pixel may fade to
 * 0.3 (was 0.5); the dot loses up to 45 % and keeps to three and a half pixels (was five). Up
 * close nothing changes.
 *
 * Through a scope those distances are how far off a beam looks: its distance over the zoom
 * (owner, 2026-12-08: "the laser sight looks cut off while scoping with 4x or any other sniper
 * scopes"). Faded by its distance alone, a beam aimed at a target 100–150 m off through a 4× or
 * 6× scope ended in mid-air short of it (gone by 80 m on Low, 120 m otherwise), and its dot with
 * it, where the scope draws that target as near as 25–40 m.
 */
export const LASER_COLOR = new THREE.Color(0.24, 1, 0.22);
/** Half-widths: the beam's core (metres) and the dot (metres on the surface). */
const BEAM_HALF = 0.0018;
const DOT_HALF = 0.011;
/** Beyond this many metres from the viewer a beam and its dot grow weaker (see above). */
export const FAR_FROM = 20;

const beamVertex = /* glsl */ `
  attribute vec3 aStart;
  attribute vec3 aEnd;
  attribute float aAlpha;
  uniform float uPixel;
  uniform float uFar;
  uniform float uZoom;
  varying float vV;
  varying float vA;
  varying float vS;
  varying float vR;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main() {
    vec3 p = mix(aStart, aEnd, position.x);
    vec3 dir = aEnd - aStart;
    vec3 toCam = cameraPosition - p;
    float d = max(length(toCam), 0.05);
    vec3 side = cross(dir, toCam);
    float sl = length(side);
    side = sl > 1e-6 ? side / sl : vec3(0.0, 1.0, 0.0);
    // Its core at least about a pixel and a half across, the glow four times as wide; a beam
    // thinner than that draws fainter instead (down to half: still a clear line).
    float px = uPixel * d;
    // How far off it looks: through a scope, its distance over the zoom.
    float seen = d / uZoom;
    float far = smoothstep(${FAR_FROM.toFixed(1)}, uFar * 0.66, seen);
    float core = max(${BEAM_HALF.toFixed(4)}, px * 0.75);
    vR = mix(4.0, 2.5, far);
    float hw = core * vR;
    float thin = clamp(${BEAM_HALF.toFixed(4)} / (px * 0.75), 0.3, 1.0) * (1.0 - 0.5 * far);
    p += side * hw * position.y;
    vV = position.y;
    // Gone by uFar from the viewer; its distance from the lens for the fragment (vS).
    vS = position.x * length(dir);
    vA = aAlpha * thin * (1.0 - smoothstep(uFar * 0.6, uFar, seen));
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
    #include <logdepthbuf_vertex>
  }
`;
const beamFragment = /* glsl */ `
  uniform vec3 uColor;
  varying float vV;
  varying float vA;
  varying float vS;
  varying float vR;
  #include <logdepthbuf_pars_fragment>
  void main() {
    #include <logdepthbuf_fragment>
    // (The ribbon is vR cores wide: the core keeps its width as the glow narrows.)
    float v = vV * vR;
    float core = exp(-v * v * 1.1) * 1.3;
    float glow = exp(-vV * vV * 5.0) * 0.28;
    // Its first 5 cm fade in: no hard start at the lens.
    float a = (core + glow) * vA * smoothstep(0.0, 0.05, vS);
    if (a < 0.003) discard;
    gl_FragColor = vec4(uColor * a, 1.0);
  }
`;
const dotVertex = /* glsl */ `
  attribute vec3 aPos;
  attribute float aAlpha;
  uniform float uPixel;
  uniform float uFar;
  uniform float uZoom;
  varying vec2 vUv;
  varying float vA;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main() {
    // A little towards the viewer, off the surface it lights (no z-fighting).
    vec3 toCam = cameraPosition - aPos;
    float d = max(length(toCam), 0.05);
    vec3 p = aPos + toCam / d * min(0.06, d * 0.02);
    // At least about three and a half pixels across with its halo; a smaller one fainter (down
    // to 0.5), and up to 45 % weaker far off.
    float px = uPixel * d;
    float seen = d / uZoom;
    float hw = max(${DOT_HALF.toFixed(4)} * 2.5, px * 3.5);
    float far = smoothstep(${FAR_FROM.toFixed(1)}, uFar * 0.66, seen);
    float thin = clamp(${DOT_HALF.toFixed(4)} * 2.5 / (px * 3.5), 0.5, 1.0) * (1.0 - 0.45 * far);
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    p += (right * position.x + up * position.y) * hw;
    vUv = position.xy;
    vA = aAlpha * thin * (1.0 - smoothstep(uFar * 0.6, uFar, seen));
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
    #include <logdepthbuf_vertex>
  }
`;
const dotFragment = /* glsl */ `
  uniform vec3 uColor;
  varying vec2 vUv;
  varying float vA;
  #include <logdepthbuf_pars_fragment>
  void main() {
    #include <logdepthbuf_fragment>
    float r2 = dot(vUv, vUv);
    float core = exp(-r2 * 9.0) * 2.0;
    float halo = exp(-r2 * 2.2) * 0.45;
    float a = (core + halo) * vA;
    if (a < 0.003) discard;
    // The core runs white-hot, the halo the laser's green.
    gl_FragColor = vec4(mix(uColor, vec3(1.0), min(1.0, core * 0.45)) * a, 1.0);
  }
`;

/** `max` beams and dots at once (the player's own and the nearest others'). */
export function createLaserBeams(scene: THREE.Scene, max = 8) {
  const quad = (x0: number, x1: number, y0: number, y1: number) => {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array([x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y1, 0]), 3),
    );
    g.setIndex([0, 1, 2, 0, 2, 3]);
    return g;
  };
  const uniforms = {
    uColor: { value: LASER_COLOR },
    uPixel: { value: 0.001 },
    uFar: { value: 150 },
    uZoom: { value: 1 },
  };
  const material = (vertexShader: string, fragmentShader: string) =>
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      fog: false,
      // (A ribbon turned to the camera faces it either way round.)
      side: THREE.DoubleSide,
    });
  const beamGeo = quad(0, 1, -1, 1);
  const starts = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
  const ends = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
  const beamAlpha = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
  for (const a of [starts, ends, beamAlpha]) a.setUsage(THREE.DynamicDrawUsage);
  beamGeo.setAttribute("aStart", starts);
  beamGeo.setAttribute("aEnd", ends);
  beamGeo.setAttribute("aAlpha", beamAlpha);
  beamGeo.instanceCount = 0;
  const beams = new THREE.Mesh(beamGeo, material(beamVertex, beamFragment));
  const dotGeo = quad(-1, 1, -1, 1);
  const dotPos = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
  const dotAlpha = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
  for (const a of [dotPos, dotAlpha]) a.setUsage(THREE.DynamicDrawUsage);
  dotGeo.setAttribute("aPos", dotPos);
  dotGeo.setAttribute("aAlpha", dotAlpha);
  dotGeo.instanceCount = 0;
  const dots = new THREE.Mesh(dotGeo, material(dotVertex, dotFragment));
  for (const m of [beams, dots]) {
    // The ends move every frame and span up to the beam's range: no bounds to cull against.
    m.frustumCulled = false;
    m.renderOrder = 3;
    m.matrixAutoUpdate = false;
    scene.add(m);
  }
  let nBeams = 0,
    nDots = 0;
  return {
    /** Start a frame's set. */
    begin() {
      nBeams = 0;
      nDots = 0;
    },
    /** A beam from `from` to `to` (world), at `alpha` (0–1), and its dot where it ends. */
    add(from: THREE.Vector3, to: THREE.Vector3, alpha: number, dot: boolean) {
      if (nBeams >= max || !(alpha > 0.01)) return;
      starts.setXYZ(nBeams, from.x, from.y, from.z);
      ends.setXYZ(nBeams, to.x, to.y, to.z);
      beamAlpha.setX(nBeams, alpha);
      nBeams++;
      if (dot) {
        dotPos.setXYZ(nDots, to.x, to.y, to.z);
        dotAlpha.setX(nDots, Math.min(1, alpha * 1.6));
        nDots++;
      }
    },
    /**
     * Finish the frame: the camera's pixel size at one metre (`height`: the canvas's), and how
     * many times the view is magnified (a scope's zoom: a beam and its dot fade by how far off
     * they look, their distance over it).
     */
    end(camera: THREE.PerspectiveCamera, height: number, zoom = 1) {
      uniforms.uPixel.value =
        (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / Math.max(1, height);
      uniforms.uZoom.value = Math.max(1, zoom);
      beamGeo.instanceCount = nBeams;
      dotGeo.instanceCount = nDots;
      beams.visible = nBeams > 0;
      dots.visible = nDots > 0;
      if (nBeams) for (const a of [starts, ends, beamAlpha]) a.needsUpdate = true;
      if (nDots) for (const a of [dotPos, dotAlpha]) a.needsUpdate = true;
    },
    /** Drawn this frame (tests, the debug overlay). */
    get count() {
      return { beams: nBeams, dots: nDots };
    },
    /** How far a beam is drawn (metres): items.ts `rangeM`. */
    set range(m: number) {
      uniforms.uFar.value = m;
    },
    dispose() {
      for (const m of [beams, dots]) {
        m.removeFromParent();
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
    },
  };
}

/** A player's body for a beam to stop on: an upright capsule from `y` up `height`. */
export type LaserBody = { x: number; y: number; z: number; height: number; seat: number };
const BODY_RADIUS = 0.32;
/**
 * Where a ray from `o` along unit `d` first meets one of `bodies` within `max` metres (skipping
 * `skip`'s): the distance, else `max`. Bounded: a handful of capsules, no allocation.
 */
export function laserBodyHit(
  o: THREE.Vector3,
  d: THREE.Vector3,
  max: number,
  bodies: readonly LaserBody[],
  skip: number,
) {
  let best = max;
  const dh = Math.hypot(d.x, d.z);
  for (const b of bodies) {
    if (b.seat === skip) continue;
    // Closest approach in the ground plane, then the height at that distance.
    const ox = o.x - b.x,
      oz = o.z - b.z;
    if (dh < 1e-6) {
      if (ox * ox + oz * oz > BODY_RADIUS * BODY_RADIUS) continue;
      const t = d.y > 0 ? b.y - o.y : b.y + b.height - o.y;
      const tt = t / d.y;
      if (tt > 0 && tt < best) best = tt;
      continue;
    }
    const a = d.x * d.x + d.z * d.z,
      bq = 2 * (ox * d.x + oz * d.z),
      c = ox * ox + oz * oz - BODY_RADIUS * BODY_RADIUS;
    const disc = bq * bq - 4 * a * c;
    if (disc < 0) continue;
    const t = (-bq - Math.sqrt(disc)) / (2 * a);
    if (!(t > 0.05 && t < best)) continue;
    const y = o.y + d.y * t;
    if (y >= b.y && y <= b.y + b.height) best = t;
  }
  return best;
}

/** The unit direction a player at (yaw, pitch) looks along (the camera's YXZ order). */
export function lookDirection(yaw: number, pitch: number, out: THREE.Vector3) {
  const c = Math.cos(pitch);
  return out.set(-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c);
}
