import * as THREE from "three";

/**
 * Scope glass (owner, 2026-12-11: "fix the scopes for all 3 fps games to not be black in the
 * scope while not scoping ... looks more realistic the scope glas"). The lenses were a near-black
 * mirror (metalness 0, roughness 0.05, base colour ~0.01) and the viewmodels draw without a
 * reflection probe in battle royale, so from the hip the eyepiece read as a black hole.
 *
 * Now every scope lens (the AWP's and the Hunting Rifle's own scopes in 1v1 and Bomb Defusal,
 * the battle royale's 4×, 6× and 15× optics in hand, on other players and on the ground) is one
 * shared, unlit material drawn after the owner's reference photo of a coated objective: a soft
 * curved mirror image, deep navy glass, the bright sky across the lower middle turned teal-cyan
 * by the coating, violet towards the edge, a faint inner ring, a soft glint and a cool lip at
 * the rim, all of it lit out to the rim (owner: "make sure its the entire lens"; no red:
 * "remove the red in the leans and try to make it look more realistic"). It slides
 * with the reflection, so it moves as the gun moves. No textures, no lights, no environment
 * map: some arithmetic and value noise per pixel on a few hundred pixels of lens, one program
 * for every scope in every mode.
 *
 * Each lens's own disc coordinates (centre 0, rim 1) are written into its `uv` attribute (the
 * glass has no texture), so the look survives the ground-loot merge, which keeps position,
 * normal and uv only (ground-loot-models.ts).
 */

/** The authored lens materials of the snipers' own scopes (art/blender/awp, art/blender/hunting). */
const GUN_LENSES = new Set(["AWPLens", "HuntingLens"]);
/** In the accessory pack (attachments.glb, ground-loot-v2.glb): the 4× and 6× glass meshes. */
const PACK_LENS = "Material";
const PACK_SCOPES = new Set(["scope1", "scope3001"]);
/** The 15×: its lenses are faces of its body mesh (weapon-skins/bake_attachment.py). */
const SCOPE_15X = "scope15x";
const KEY = "scopeGlass";

let shared: THREE.ShaderMaterial | null = null;

const vertexShader = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
varying vec2 vLens;
varying vec3 vViewPos;
varying vec3 vViewNormal;
void main() {
  vLens = uv;
  vec3 objectNormal = normal;
  vec3 transformed = position;
  #ifdef USE_INSTANCING
    objectNormal = mat3(instanceMatrix) * objectNormal;
    transformed = (instanceMatrix * vec4(transformed, 1.0)).xyz;
  #endif
  vViewNormal = normalize(normalMatrix * objectNormal);
  vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
  vViewPos = mvPosition.xyz;
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}
`;

const fragmentShader = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
varying vec2 vLens;
varying vec3 vViewPos;
varying vec3 vViewNormal;

float glassHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float glassNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(glassHash(i), glassHash(i + vec2(1.0, 0.0)), f.x),
    mix(glassHash(i + vec2(0.0, 1.0)), glassHash(i + vec2(1.0, 1.0)), f.x),
    f.y);
}

// What the curved glass mirrors, soft as a lens reflection is: bright sky, a ragged dark line of
// trees and buildings on the horizon, brown ground, the shooter's own shape near the middle.
vec3 glassWorld(vec3 d) {
  float h = d.y;
  float az = atan(d.z, d.x);
  float n = glassNoise(vec2(az * 2.2, h * 3.0)) * 0.65 + glassNoise(vec2(az * 5.0, h * 7.0)) * 0.35;
  // Bright low sky by the horizon, deep above it, with soft cloud and the warm, dark shapes
  // of what stands round the shooter.
  float line = -0.30 + 0.14 * n;
  vec3 sky = mix(vec3(0.85, 0.92, 0.98), vec3(0.16, 0.28, 0.55), smoothstep(line + 0.05, line + 0.9, h + 0.12 * n));
  sky = mix(sky, vec3(0.55, 0.62, 0.72), 0.35 * smoothstep(0.45, 0.8, n) * smoothstep(-0.1, 0.4, h));
  vec3 ground = mix(vec3(0.26, 0.28, 0.33), vec3(0.08, 0.09, 0.12), smoothstep(-0.35, -0.9, h));
  ground *= 0.75 + 0.5 * n;
  vec3 col = mix(ground, sky, smoothstep(line - 0.35, line + 0.10, h));
  float trees = smoothstep(line + 0.16, line, h) * smoothstep(line - 0.20, line, h);
  col = mix(col, vec3(0.16, 0.18, 0.20) * (0.6 + 0.6 * n), trees * 0.55);
  return col;
}

void main() {
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vViewNormal);
  N = gl_FrontFacing ? N : -N;
  vec3 V = normalize(-vViewPos);
  float r = length(vLens);

  // The lens's own frame on screen (derivatives of its disc coordinates), so the flat disc can
  // mirror like the convex glass it is: the normal bends outwards towards the rim.
  vec3 q0 = dFdx(vViewPos), q1 = dFdy(vViewPos);
  vec2 st0 = dFdx(vLens), st1 = dFdy(vLens);
  vec3 q1p = cross(q1, N), q0p = cross(N, q0);
  vec3 T = q1p * st0.x + q0p * st1.x;
  vec3 B = q1p * st0.y + q0p * st1.y;
  float det = max(dot(T, T), dot(B, B));
  float s = det == 0.0 ? 0.0 : inversesqrt(det);
  vec3 dome = normalize(N + (T * vLens.x + B * vLens.y) * s * 0.4);
  float ndv = clamp(dot(dome, V), 0.0, 1.0);
  vec3 R = reflect(-V, dome);
  // The reflection in world space (the view matrix is a rotation: its transpose undoes it).
  vec3 Rw = (vec4(R, 0.0) * viewMatrix).xyz;

  // What a coated objective shows (the owner's reference): a curved, soft mirror image, deep
  // blue overall; above, the dark warm smudges of the shooter and the gun; across the lower
  // middle the bright sky behind them, turned cyan by the coating; violet into the edge. Laid
  // out on the disc and slid by the reflection (parallax), so it moves as the gun moves.
  vec2 p = vLens * 0.9 + 0.32 * R.xy;
  float wave = (glassNoise(vec2(p.x * 2.2 + 3.1, 0.7)) - 0.5) * 0.18;
  float y = p.y + wave;
  float band = smoothstep(-0.80, -0.40, y) * (1.0 - smoothstep(-0.30, 0.06, y));
  float upper = smoothstep(-0.30, 0.10, y);
  float n1 = glassNoise(p * 2.4 + 1.3), n2 = glassNoise(p * vec2(1.8, 5.0) + 4.7);
  // Deep, dark glass: navy above, a little bluer below the band.
  vec3 col = mix(vec3(0.010, 0.040, 0.200), vec3(0.006, 0.020, 0.090), upper);
  col = mix(col, vec3(0.020, 0.090, 0.180), upper * 0.5 * smoothstep(0.3, 0.9, n1));
  // The sky behind the shooter, soft and teal-cyan through the coating.
  col = mix(col, vec3(0.04, 0.42, 0.58) * (0.75 + 0.30 * n2), band * 0.85);
  col += vec3(0.10, 0.16, 0.20) * band * smoothstep(0.7, 0.95, n2) * 0.35;
  // The convex glass: a little brighter in the middle.
  col *= 1.12 - 0.2 * r * r;
  // The real surroundings, faint, strongest at a grazing angle.
  vec3 world = glassWorld(Rw);
  float fres = pow(1.0 - ndv, 3.0);
  col += world * vec3(0.30, 0.50, 0.90) * (0.015 + 0.20 * fres);
  // Violet towards the edge; the glass is lit right out to its rim.
  col = mix(col, vec3(0.08, 0.06, 0.34), 0.45 * smoothstep(0.65, 1.0, r));
  col *= mix(1.0, 0.7, smoothstep(0.88, 1.02, r));
  col += vec3(0.004, 0.006, 0.016);
  // A faint ring from a lens element inside, and the soft glint of the light on the glass.
  float d1 = (length(vLens - 0.2 * R.xy) - 0.62) / 0.07;
  col += vec3(0.10, 0.18, 0.30) * exp(-d1 * d1) * 0.25;
  vec2 g = vLens - vec2(-0.38, 0.42) + 0.30 * R.xy;
  col += vec3(0.80, 0.88, 1.0) * exp(-dot(g, g) * 22.0) * 0.30;
  // The thin bright lip of the glass's edge, lit from above.
  float rim = smoothstep(0.84, 0.96, r) * (1.0 - smoothstep(0.99, 1.06, r));
  vec2 dir = vLens / max(r, 1e-3);
  float lit = 0.08 + 0.92 * max(0.0, dot(dir, vec2(0.55, -0.83)));
  col += vec3(0.62, 0.66, 0.72) * rim * lit * 0.22;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

/** The one scope glass material (shared by every lens; never cloned per model). */
export function scopeGlassMaterial() {
  if (!shared) {
    shared = new THREE.ShaderMaterial({
      name: "scope-glass",
      uniforms: THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      vertexShader,
      fragmentShader,
      fog: true,
    });
    shared.userData[KEY] = true;
  }
  return shared;
}

/** Whether a material is the scope glass (cloning code passes it on as is). */
export function isScopeGlass(m: THREE.Material) {
  return m.userData[KEY] === true;
}

/**
 * The lens's disc coordinates into `uv`: per end of the scope (a lens geometry holds both the
 * objective and the eyepiece), centred on that disc, 1 at its rim, y up.
 */
function writeLensUv(geometry: THREE.BufferGeometry) {
  if (geometry.userData[KEY]) return;
  const pos = geometry.getAttribute("position");
  const nrm = geometry.getAttribute("normal");
  if (!pos) return;
  // The optical axis: the normal direction most of the glass faces along.
  const sum = [0, 0, 0];
  for (let i = 0; i < pos.count; i++)
    if (nrm) for (let k = 0; k < 3; k++) sum[k]! += Math.abs(nrm.getComponent(i, k));
  const axis = nrm ? sum.indexOf(Math.max(...sum)) : 2;
  const [ua, va] = axis === 0 ? [2, 1] : axis === 1 ? [0, 2] : [0, 1];
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const mid = (box.min.getComponent(axis) + box.max.getComponent(axis)) / 2;
  const end = (i: number) => (pos.getComponent(i, axis) < mid ? 0 : 1);
  const n = [0, 0],
    cu = [0, 0],
    cv = [0, 0],
    rad = [0, 0];
  for (let i = 0; i < pos.count; i++) {
    const e = end(i);
    n[e]!++;
    cu[e]! += pos.getComponent(i, ua);
    cv[e]! += pos.getComponent(i, va);
  }
  for (let e = 0; e < 2; e++) {
    cu[e]! /= Math.max(1, n[e]!);
    cv[e]! /= Math.max(1, n[e]!);
  }
  for (let i = 0; i < pos.count; i++) {
    const e = end(i);
    rad[e] = Math.max(
      rad[e]!,
      Math.hypot(pos.getComponent(i, ua) - cu[e]!, pos.getComponent(i, va) - cv[e]!),
    );
  }
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const e = end(i);
    const r = rad[e]! || 1;
    uv[i * 2] = (pos.getComponent(i, ua) - cu[e]!) / r;
    uv[i * 2 + 1] = (pos.getComponent(i, va) - cv[e]!) / r;
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geometry.userData[KEY] = true;
}

/** A lens mesh: its disc coordinates written and the shared glass put on it. */
function glaze(mesh: THREE.Mesh) {
  writeLensUv(mesh.geometry);
  const old = mesh.material as THREE.Material;
  mesh.material = scopeGlassMaterial();
  if (old !== mesh.material && !isScopeGlass(old)) old.dispose();
}

/**
 * The 15×'s glass: the faces of its body that look along the tube at its two ends, inside the
 * lens rims, copied into a mesh of their own (the body keeps them, so a weapon skin's UV file
 * still fits it; the copy sits a hair in front and wins the depth test).
 */
function split15x(body: THREE.Mesh) {
  if (body.userData[KEY]) return;
  body.userData[KEY] = true;
  const g = body.geometry;
  const pos = g.getAttribute("position");
  const index = g.index;
  if (!pos || !index) return;
  g.computeBoundingBox();
  const box = g.boundingBox!;
  const half = (box.max.z - box.min.z) / 2,
    mid = (box.max.z + box.min.z) / 2;
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3(),
    n = new THREE.Vector3(),
    e = new THREE.Vector3();
  // (Measured on the model: the glass sits 3-7 % in from each end, the objective's 0.145 of
  // its half length across, the eyepiece's 0.11, both flat.)
  const picked: number[][] = [[], []];
  const centre = [new THREE.Vector2(), new THREE.Vector2()];
  const count = [0, 0];
  for (let t = 0; t < index.count; t += 3) {
    a.fromBufferAttribute(pos, index.getX(t));
    b.fromBufferAttribute(pos, index.getX(t + 1));
    c.fromBufferAttribute(pos, index.getX(t + 2));
    n.subVectors(c, b).cross(e.subVectors(a, b));
    if (n.lengthSq() === 0) continue;
    n.normalize();
    if (Math.abs(n.z) < 0.85) continue;
    const z = ((a.z + b.z + c.z) / 3 - mid) / half;
    if (Math.abs(z) < 0.9 || Math.abs(z) > 0.985) continue;
    const side = z < 0 ? 0 : 1;
    picked[side]!.push(t);
    for (const v of [a, b, c]) centre[side]!.add(new THREE.Vector2(v.x, v.y));
    count[side]! += 3;
  }
  const out: number[] = [],
    uvs: number[] = [],
    norms: number[] = [];
  const limit = [0.145, 0.11].map((f) => f * half);
  for (let side = 0; side < 2; side++) {
    if (!count[side]) continue;
    centre[side]!.divideScalar(count[side]!);
    const cx = centre[side]!.x,
      cy = centre[side]!.y;
    const lens = picked[side]!.filter((t) => {
      for (let k = 0; k < 3; k++) {
        const i = index.getX(t + k);
        if (Math.hypot(pos.getX(i) - cx, pos.getY(i) - cy) > limit[side]! * 1.05) return false;
      }
      return true;
    });
    let rad = 0;
    for (const t of lens)
      for (let k = 0; k < 3; k++) {
        const i = index.getX(t + k);
        rad = Math.max(rad, Math.hypot(pos.getX(i) - cx, pos.getY(i) - cy));
      }
    const lift = 0.004 * half * (side === 0 ? -1 : 1);
    for (const t of lens)
      for (let k = 0; k < 3; k++) {
        const i = index.getX(t + k);
        out.push(pos.getX(i), pos.getY(i), pos.getZ(i) + lift);
        uvs.push((pos.getX(i) - cx) / (rad || 1), (pos.getY(i) - cy) / (rad || 1));
        norms.push(0, 0, side === 0 ? -1 : 1);
      }
  }
  if (!out.length) return;
  const glass = new THREE.BufferGeometry();
  glass.setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
  glass.setAttribute("normal", new THREE.Float32BufferAttribute(norms, 3));
  glass.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  // Indexed, as the body is: the ground-loot merge joins only geometries alike.
  glass.setIndex(Array.from({ length: out.length / 3 }, (_, i) => i));
  glass.userData[KEY] = true;
  glass.computeBoundingSphere();
  const mesh = new THREE.Mesh(glass, scopeGlassMaterial());
  mesh.name = "Scope15xGlass";
  mesh.layers.mask = body.layers.mask;
  mesh.renderOrder = body.renderOrder;
  body.add(mesh);
}

/**
 * The scope glass on a loaded gun or accessory model (its source, before it is cloned):
 * the snipers' own lenses and the accessory pack's scopes. Idempotent.
 */
export function glazeScopes(root: THREE.Object3D) {
  const lenses: THREE.Mesh[] = [];
  const bodies: THREE.Mesh[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const name = (mesh.material as THREE.Material).name;
    if (GUN_LENSES.has(name)) lenses.push(mesh);
    else if (name === PACK_LENS && inPart(mesh, PACK_SCOPES)) lenses.push(mesh);
    else if (name === "Scope" && inPart(mesh, new Set([SCOPE_15X]))) bodies.push(mesh);
  });
  for (const m of lenses) glaze(m);
  for (const m of bodies) split15x(m);
}

/** Whether a mesh hangs under one of the pack's named parts (normalised as normPart does). */
function inPart(mesh: THREE.Object3D, parts: Set<string>) {
  for (let o: THREE.Object3D | null = mesh; o; o = o.parent)
    if (parts.has(o.name.replace(/[\s_.]/g, "").toLowerCase())) return true;
  return false;
}
