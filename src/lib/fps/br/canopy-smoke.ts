import * as THREE from "three";

/**
 * Coloured skydiving smoke from a canopy skin's wingtip canisters (parachute-skins.ts `smoke`).
 * Cosmetic and local: every client draws it for the canopies it already draws, from where they
 * fly; nothing about it is synced but the skin.
 *
 * One instanced draw for every trail in the sky. A particle is written once, when it is let out
 * (where, when, its drift and a seed), into a ring buffer; its whole life (drift slowing in the
 * air, a little turbulence, growing and fading, violet core to lavender edge) runs in the vertex
 * and fragment shaders from the clock: no per-particle work on the CPU per frame, no allocation
 * after creation. Puffs are let out by distance along the nozzle's path (with their birth times
 * spread over the frame), so a trail is continuous at any frame rate, not a row of balls.
 *
 * Fair play (owner's brief §9): the trails are thin and translucent where they start, wide and
 * faint where they end; they are never let out within LOW_AGL of the ground (no smoke screen at
 * a landing, and none over the landing area), fade out close to any camera (never across your
 * view) and stop when the canopy lands or is gone.
 */
export type SmokeQuality = "high" | "balanced" | "low";
const SETTINGS: Record<
  SmokeQuality,
  { max: number; spacing: number; life: number; size: [number, number]; far: number }
> = {
  // max: puffs alive at once (all trails); spacing: metres between puffs up close; life: s.
  high: { max: 4000, spacing: 0.3, life: 5.2, size: [1.0, 6.0], far: 420 },
  balanced: { max: 2000, spacing: 0.48, life: 3.8, size: [1.05, 5.2], far: 320 },
  low: { max: 900, spacing: 0.6, life: 2.5, size: [1.1, 4.2], far: 220 },
};
/** No smoke this low above the ground (m): the landing area stays clear. */
export const LOW_AGL = 22;

/** A nozzle: where its trail was let out to (x, y, z, t), and where it was last frame. */
type Emitter = {
  x: number;
  y: number;
  z: number;
  t: number;
  lx: number;
  ly: number;
  lz: number;
  lt: number;
};

export function createCanopySmoke(quality: SmokeQuality, look: { core: string; edge: string }) {
  const q = SETTINGS[quality];
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(
      new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]),
      3,
    ),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  // Birth: where (xyz) and when (w, the clock); drift (xyz, m/s) and a seed (w).
  const start = new THREE.InstancedBufferAttribute(new Float32Array(q.max * 4).fill(-1e6), 4);
  const drift = new THREE.InstancedBufferAttribute(new Float32Array(q.max * 4), 4);
  start.setUsage(THREE.DynamicDrawUsage);
  drift.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("aStart", start);
  geometry.setAttribute("aDrift", drift);
  geometry.instanceCount = q.max;
  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uTime: { value: 0 },
      uLife: { value: q.life },
      uSize: { value: new THREE.Vector2(q.size[0], q.size[1]) },
      uCore: { value: new THREE.Color(look.core) },
      uEdge: { value: new THREE.Color(look.edge) },
      uTex: { value: smokeAtlas() },
    },
  ]);
  const uTime = uniforms["uTime"]!;
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    fog: true,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false; // the puffs are placed in the shader
  mesh.renderOrder = 2;
  mesh.name = "canopy-smoke";
  let head = 0,
    dirtyFrom = -1,
    dirtyCount = 0,
    letOut = 0;
  const emitters = new Map<number, Emitter>();
  const vel = new THREE.Vector3();
  let rng = 0x9e3779b9;
  const rand = () => {
    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;
    return ((rng >>> 0) % 100000) / 100000;
  };
  const put = (x: number, y: number, z: number, t: number, vx: number, vy: number, vz: number) => {
    const i = head;
    head = (head + 1) % q.max;
    start.array[i * 4] = x;
    start.array[i * 4 + 1] = y;
    start.array[i * 4 + 2] = z;
    start.array[i * 4 + 3] = t;
    drift.array[i * 4] = vx;
    drift.array[i * 4 + 1] = vy;
    drift.array[i * 4 + 2] = vz;
    drift.array[i * 4 + 3] = rand();
    letOut++;
    if (dirtyFrom < 0) {
      dirtyFrom = i;
      dirtyCount = 1;
    } else if (i === (dirtyFrom + dirtyCount) % q.max) dirtyCount++;
    else {
      // (Wrapped: the whole buffer this frame; rare.)
      dirtyFrom = 0;
      dirtyCount = q.max;
    }
  };
  return {
    mesh,
    /**
     * One nozzle (key: stable per canopy side) at `pos` this frame (`clock`: seconds, the same
     * clock `end` gets), `camDist` from the camera. Lets out puffs along the path since its last
     * call, drifting back from the canopy's own motion.
     */
    emit(key: number, pos: THREE.Vector3, camDist: number, clock: number) {
      let e = emitters.get(key);
      if (!e || clock - e.lt > 0.5 || clock < e.lt) {
        // (Starting, or back after a gap: begin here, nothing drawn across the gap.)
        e = { x: pos.x, y: pos.y, z: pos.z, t: clock, lx: pos.x, ly: pos.y, lz: pos.z, lt: clock };
        emitters.set(key, e);
        return;
      }
      const dt = clock - e.lt;
      if (dt <= 0) return;
      vel.set((pos.x - e.lx) / dt, (pos.y - e.ly) / dt, (pos.z - e.lz) / dt);
      e.lx = pos.x;
      e.ly = pos.y;
      e.lz = pos.z;
      e.lt = clock;
      if (camDist > q.far) {
        e.x = pos.x;
        e.y = pos.y;
        e.z = pos.z;
        e.t = clock;
        return;
      }
      // Fewer, larger-spaced puffs far away (they read the same at that size on screen).
      const spacing = q.spacing * (1 + Math.max(0, camDist - 60) / 90);
      const dx = pos.x - e.x,
        dy = pos.y - e.y,
        dz = pos.z - e.z;
      const dist = Math.hypot(dx, dy, dz);
      const n = Math.min(24, Math.floor(dist / spacing));
      if (n < 1) return;
      const speed = Math.hypot(vel.x, vel.y, vel.z);
      for (let k = 1; k <= n; k++) {
        const f = (k * spacing) / dist;
        // The jet leaves the nozzle backwards and loses its speed in the air within a second
        // or two (the shader slows it); a faster canopy throws it out wider.
        const spread = 0.35 + speed * 0.03;
        put(
          e.x + dx * f,
          e.y + dy * f,
          e.z + dz * f,
          e.t + (clock - e.t) * f,
          -vel.x * 0.12 + (rand() - 0.5) * spread,
          -vel.y * 0.12 + (rand() - 0.5) * spread * 0.6 - 0.15,
          -vel.z * 0.12 + (rand() - 0.5) * spread,
        );
      }
      const used = (n * spacing) / dist;
      e.x += dx * used;
      e.y += dy * used;
      e.z += dz * used;
      e.t += (clock - e.t) * used;
    },
    /** After the frame's emits: the shaders' clock, this frame's new puffs uploaded. */
    end(clock: number) {
      uTime.value = clock;
      if (dirtyFrom >= 0) {
        for (const a of [start, drift]) {
          a.clearUpdateRanges();
          a.addUpdateRange(dirtyFrom * 4, Math.min(dirtyCount, q.max - dirtyFrom) * 4);
          if (dirtyFrom + dirtyCount > q.max)
            a.addUpdateRange(0, (dirtyFrom + dirtyCount - q.max) * 4);
          a.needsUpdate = true;
        }
        dirtyFrom = -1;
        dirtyCount = 0;
      }
      if (emitters.size > 64)
        for (const [k, e] of emitters) if (clock - e.lt > 2) emitters.delete(k);
    },
    /** Puffs let out so far and nozzles followed (the labs' checks). */
    stats() {
      const i = (head + q.max - 1) % q.max;
      const a = start.array;
      return {
        puffs: letOut,
        nozzles: emitters.size,
        clock: uTime.value as number,
        latest: [a[i * 4]!, a[i * 4 + 1]!, a[i * 4 + 2]!, a[i * 4 + 3]!],
      };
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
export type CanopySmoke = ReturnType<typeof createCanopySmoke>;

const VERT = /* glsl */ `
attribute vec4 aStart;
attribute vec4 aDrift;
uniform float uTime;
uniform float uLife;
uniform vec2 uSize;
varying vec2 vUv;
varying float vAge;
varying float vSeed;
varying float vAlpha;
#include <common>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
void main() {
  float t = uTime - aStart.w;
  float age = t / uLife;
  if (age < 0.0 || age >= 1.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float seed = aDrift.w;
  // The jet slows in the air (a second or so), then the cloud drifts and swirls a little.
  vec3 p = aStart.xyz + aDrift.xyz * (1.0 - exp(-t * 1.1)) / 1.1;
  float s = seed * 6.2831;
  p += vec3(sin(t * 0.9 + s), 0.55 * sin(t * 0.7 + s * 1.7), cos(t * 0.8 + s * 2.3)) * (0.55 * age);
  p.y -= 0.12 * t;
  float size = mix(uSize.x, uSize.y, pow(age, 0.6)) * (0.8 + 0.4 * fract(seed * 13.7));
  vec4 mvPosition = viewMatrix * vec4(p, 1.0);
  float rot = s + t * 0.4 * (fract(seed * 7.1) - 0.5);
  float c = cos(rot), sn = sin(rot);
  vec2 q = vec2(c * position.x - sn * position.y, sn * position.x + c * position.y);
  mvPosition.xy += q * size;
  // Never across a camera's view: a puff that would cover much of the screen (close, or big
  // and near) fades out by how much it would cover, and nothing is drawn within 1.5 m. Your own
  // trails still stream back past the chase camera's sides (it rides 8 m off the wingtips).
  float depth = -mvPosition.z;
  float fade = smoothstep(1.5, 3.0, depth) * (1.0 - smoothstep(0.35, 0.7, size / max(depth, 0.01)));
  // In fast, gone slowly: dense near the nozzle, wide and faint at the end.
  vAlpha = 0.7 * pow(1.0 - age, 1.25) * smoothstep(0.0, 0.04, age) * fade;
  if (vAlpha < 0.004) {
    // (Nothing to see: no fragments for it.)
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  gl_Position = projectionMatrix * mvPosition;
  // (The battle royale draws with a logarithmic or a reversed depth buffer: as every material.)
  #include <logdepthbuf_vertex>
  vUv = position.xy + 0.5;
  vAge = age;
  vSeed = seed;
  #include <fog_vertex>
}
`;
const FRAG = /* glsl */ `
uniform sampler2D uTex;
uniform vec3 uCore;
uniform vec3 uEdge;
varying vec2 vUv;
varying float vAge;
varying float vSeed;
varying float vAlpha;
#include <common>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
void main() {
  #include <logdepthbuf_fragment>
  float f = floor(vSeed * 4.0);
  vec2 uv = (vUv + vec2(mod(f, 2.0), floor(f * 0.5))) * 0.5;
  vec4 tx = texture2D(uTex, uv);
  float a = tx.a * vAlpha;
  if (a < 0.004) discard;
  vec3 col = mix(uCore, uEdge, clamp(vAge * 1.3 + (1.0 - tx.a) * 0.6, 0.0, 1.0));
  col *= 0.72 + 0.4 * tx.r;
  gl_FragColor = vec4(col, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

let atlas: THREE.DataTexture | null = null;
/**
 * Four soft puffs (2 × 2), made once: alpha the cloud's density (layered noise in a round
 * fall-off), red its light (lighter toward the top left: the puffs read round, not flat).
 */
function smokeAtlas() {
  if (atlas) return atlas;
  const N = 128,
    W = N * 2;
  const data = new Uint8Array(W * W * 4);
  const hash = (x: number, y: number, s: number) => {
    let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const vnoise = (x: number, y: number, s: number) => {
    const xi = Math.floor(x),
      yi = Math.floor(y),
      xf = x - xi,
      yf = y - yi;
    const u = xf * xf * (3 - 2 * xf),
      v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi, s),
      b = hash(xi + 1, yi, s),
      c = hash(xi, yi + 1, s),
      d = hash(xi + 1, yi + 1, s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  for (let f = 0; f < 4; f++) {
    const ox = (f % 2) * N,
      oy = Math.floor(f / 2) * N;
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const u = (x + 0.5) / N - 0.5,
          v = (y + 0.5) / N - 0.5;
        let n = 0,
          amp = 0.5,
          fr = 4;
        for (let o = 0; o < 4; o++) {
          n += amp * vnoise(u * fr + f * 7.3, v * fr + f * 3.1, f + o * 11);
          amp *= 0.5;
          fr *= 2;
        }
        const r = Math.hypot(u, v) * 2;
        const fall = Math.max(0, 1 - r * r) ** 1.4;
        const dens = Math.max(0, Math.min(1, (n - 0.2) * 2.1)) * fall;
        const light = Math.max(0, Math.min(1, 0.55 + (-u - v) * 0.6 + (n - 0.5) * 0.4));
        const i = ((oy + y) * W + ox + x) * 4;
        data[i] = Math.round(light * 255);
        data[i + 1] = data[i];
        data[i + 2] = data[i];
        data[i + 3] = Math.round(dens * 255);
      }
  }
  atlas = new THREE.DataTexture(data, W, W, THREE.RGBAFormat);
  atlas.magFilter = THREE.LinearFilter;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.generateMipmaps = true;
  atlas.needsUpdate = true;
  return atlas;
}
