import * as THREE from "three";

/**
 * Scope glass (owner, 2026-12-11: "fix the scopes for all 3 fps games to not be black in the
 * scope while not scoping ... looks more realistic the scope glas"). The lenses were a near-black
 * mirror (metalness 0, roughness 0.05, base colour ~0.01) and the viewmodels draw without a
 * reflection probe in battle royale, so from the hip the eyepiece read as a black hole.
 *
 * Now every scope lens (the AWP's and the Hunting Rifle's own scopes in 1v1 and Bomb Defusal,
 * the battle royale's 4×, 6× and 15× optics in hand, on other players and on the ground) is one
 * shared, unlit material: dark tinted glass under a multi-coating that throws blue, violet and
 * teal reflections that drift as the gun moves, a soft sky/ground reflection, the faint rings
 * of the lens elements inside, a small glint and a bright rim. No textures, no lights, no
 * environment map: a handful of arithmetic per pixel on a few hundred pixels of lens, one
 * program for every scope in every mode.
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
void main() {
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vViewNormal);
  N = gl_FrontFacing ? N : -N;
  vec3 V = normalize(-vViewPos);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  vec3 R = reflect(-V, N);
  // The reflection in world space (the view matrix is a rotation: its transpose undoes it).
  vec3 Rw = (vec4(R, 0.0) * viewMatrix).xyz;
  float r = length(vLens);

  // What the glass mirrors: a dim sky above the horizon, dark ground below.
  float h = Rw.y;
  vec3 sky = mix(vec3(0.30, 0.35, 0.42), vec3(0.12, 0.17, 0.28), smoothstep(0.05, 0.8, h));
  vec3 env = mix(vec3(0.030, 0.028, 0.026), sky, smoothstep(-0.10, 0.10, h));
  float fres = mix(0.10, 1.0, pow(1.0 - ndv, 4.0));

  // Multi-coating: the hue drifts with the angle, across the lens and with where it faces.
  float t = 0.9 * ndv + 0.45 * r + 0.30 * Rw.x + 0.20 * h;
  float s1 = 0.5 + 0.5 * sin(6.2832 * t);
  float s2 = 0.5 + 0.5 * sin(6.2832 * (1.6 * t + 0.35));
  vec3 coat = mix(vec3(0.02, 0.55, 0.62), vec3(0.08, 0.22, 0.95), s1);
  coat = mix(coat, vec3(0.46, 0.12, 0.82), 0.45 * s2);

  // The lens elements inside: a broad bloom and two rings, shifted by the view (parallax).
  vec2 p = vLens - 0.45 * R.xy;
  float bloom = exp(-dot(p, p) * 3.0);
  float d1 = (length(p) - 0.42) / 0.11;
  float d2 = (length(vLens * 1.5 - 0.25 * R.xy) - 0.55) / 0.08;
  float rings = 0.55 * exp(-d1 * d1) + 0.35 * exp(-d2 * d2);

  vec3 col = vec3(0.004, 0.006, 0.012);
  col += coat * (0.12 * bloom + 0.34 * rings);
  col += mix(env, coat * 0.5, 0.35) * fres * 0.35;
  // Dark towards the edge, inside the barrel's shadow.
  col *= mix(1.0, 0.45, smoothstep(0.55, 0.95, r));

  // A small hard glint, up and to the left, sliding as the gun turns.
  vec2 g = vLens - vec2(-0.34, 0.38) + 0.35 * R.xy;
  col += vec3(0.85, 0.90, 1.0) * exp(-dot(g, g) * 70.0) * 0.55;
  // The bright rim of the glass's edge, lit from above.
  float rim = smoothstep(0.80, 0.95, r) * (1.0 - smoothstep(0.985, 1.05, r));
  vec2 dir = vLens / max(r, 1e-3);
  float lit = 0.30 + 0.70 * max(0.0, dot(dir, vec2(-0.45, 0.89)));
  col += mix(vec3(0.70, 0.82, 1.0), coat, 0.35) * rim * lit * 0.40;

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
