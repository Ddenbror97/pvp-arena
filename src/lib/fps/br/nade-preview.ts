import * as THREE from "three";
import type { ThrowKind } from "../grenades/rules";
import {
  BR_NADE_TIMES,
  brNadeAdvance,
  brNadeStart,
  brThrowStart,
  findGlass,
  nadeSteps,
} from "./grenades";
import type { StaticWorld } from "./static-world";

/**
 * Where a grenade will go (owner, 2026-11-30: "Add a granade aim so its easier to throw granades
 * to see where they will land (re-search pubg)"). While the throw is held, the arc it will fly is
 * drawn from the hand, and a marker lies where it first comes down.
 *
 * The look (owner, 2026-11-30: "looks abit old design the white line. make it more mordern and
 * slim"): a slim, smooth line, white with a soft dark edge so it reads on snow and sky alike,
 * as thin as a thread in the world and so thinner with the distance (three pixels at the hand,
 * one and a half far off), fading in from the hand; where it lands a slim ring with a faint
 * fill and a dot at its middle. The old line was WebGL's own, a pixel wide and broken into
 * steps on a slant, thickened by a dot on every point of it: a jagged white rope. And the throw
 * leaves along the line of sight, so its arc, seen from the eye, stood edge on: one upright
 * stroke through the crosshair. Drawn from the hand (right of and below the eye) and onto the
 * throw's own path over the first metres, it sweeps in from the hand as a curve, and from
 * there on is exactly the path.
 *
 * The arc is the throw itself: the same start (brThrowStart, with Explosive Expert's range) and
 * the same deterministic flight against the island (brNadeAdvance) the room flies when it is
 * let go, so the marker is where it lands, bounces off walls and the windows it breaks included
 * (brNadeGlass). Only your own, only while you hold it; drawn over everything (it is a guide,
 * and the hand would hide its start).
 */
export const NADE_PREVIEW = {
  /** Flown at most this long (s): past it the arc ends in the air. */
  seconds: BR_NADE_TIMES.maxMs / 1000,
  /** A point every this many steps (1/128 s each). */
  every: 3,
  /** Worked out again at most this often (ms), or at once when the aim moves this much. */
  refreshMs: 50,
  /** The line through a point every this far along the arc (m), coming in over `fadeIn` m. */
  spacing: 0.2,
  fadeIn: 0.8,
  /** The line's width: `world` m, but `min` to `max` pixels (at a pixel ratio of 1). */
  line: { world: 0.015, min: 1.5, max: 3 },
  /** The hand the arc is drawn from: this far right of and below the eye (m), onto the path over `over` m of it. */
  hand: { right: 0.2, down: 0.16, over: 3.5 },
  /** The landing marker: its radius (m), the ring's width (m), the middle dot's radius (m). */
  ring: 0.5,
  stroke: 0.045,
  centre: 0.07,
} as const;

/** The arc's points (world, x y z) and where it first touches a floor (null: not within it). */
export function nadePath(
  world: StaticWorld,
  eye: { x: number; y: number; z: number },
  yaw: number,
  pitch: number,
  kind: ThrowKind,
  range = 1,
): { points: number[]; landing: { x: number; y: number; z: number } | null } {
  const { origin, velocity } = brThrowStart(eye, yaw, pitch, kind, world, range);
  const sim = brNadeStart(origin, velocity);
  const points = [sim.x, sim.y, sim.z];
  let landing: { x: number; y: number; z: number } | null = null;
  const steps = nadeSteps(NADE_PREVIEW.seconds);
  // (Through the windows it would break, slowed as the room will slow it: brNadeGlass.)
  const through = findGlass(world, []);
  while (sim.n < steps && !landing) {
    brNadeAdvance(
      sim,
      world,
      NADE_PREVIEW.every,
      (i) => {
        if (i.floor && !landing) landing = { x: i.x, y: i.y, z: i.z };
      },
      through,
    );
    points.push(sim.x, sim.y, sim.z);
    if (sim.rest) break;
  }
  if (landing) {
    const l = landing as { x: number; y: number; z: number };
    points.splice(points.length - 3, 3, l.x, l.y, l.z);
  }
  return { points, landing };
}

/** The arc's points again a fixed `step` apart along it, from its first (the last within a step of its end). */
export function evenly(points: readonly number[], step: number): number[] {
  const out = points.length >= 3 ? [points[0]!, points[1]!, points[2]!] : [];
  let carry = 0;
  for (let k = 3; k + 2 < points.length; k += 3) {
    const ax = points[k - 3]!,
      ay = points[k - 2]!,
      az = points[k - 1]!;
    const dx = points[k]! - ax,
      dy = points[k + 1]! - ay,
      dz = points[k + 2]! - az;
    const len = Math.hypot(dx, dy, dz);
    let at = step - carry;
    while (at <= len) {
      const t = at / len;
      out.push(ax + dx * t, ay + dy * t, az + dz * t);
      at += step;
    }
    carry = len - (at - step);
  }
  return out;
}

/**
 * The arc's points (a `step` apart) again drawn from the hand (NADE_PREVIEW.hand): moved right
 * of and below the eye (facing `yaw`) by all of it at the first and none from `over` m on.
 */
export function fromHand(points: readonly number[], yaw: number, step = NADE_PREVIEW.spacing) {
  const { right, down, over } = NADE_PREVIEW.hand;
  const rx = Math.cos(yaw),
    rz = -Math.sin(yaw);
  const out = points.slice();
  for (let i = 0; i * 3 + 2 < out.length; i++) {
    const t = Math.min(1, (i * step) / over);
    const w = 1 - t * t * (3 - 2 * t);
    if (w <= 0) break;
    out[i * 3] = out[i * 3]! + rx * right * w;
    out[i * 3 + 1] = out[i * 3 + 1]! - down * w;
    out[i * 3 + 2] = out[i * 3 + 2]! + rz * right * w;
  }
  return out;
}

// A ribbon facing the eye: each point twice (side −1, +1), pushed apart across the line on
// screen by its width there (NADE_PREVIEW.line) and a pixel more for its edge.
const LINE_VERTEX = /* glsl */ `
  attribute vec3 other;
  attribute float side;
  attribute float along;
  uniform vec3 uWidth;
  uniform vec2 uViewport;
  uniform float uFadeIn;
  varying float vAcross;
  varying float vHalf;
  varying float vFade;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec4 a = projectionMatrix * mv;
    vec4 b = projectionMatrix * modelViewMatrix * vec4(other, 1.0);
    vec2 d = (b.xy / max(b.w, 1e-4) - a.xy / max(a.w, 1e-4)) * uViewport;
    d = length(d) > 1e-4 ? normalize(d) : vec2(1.0, 0.0);
    float px = clamp(uWidth.x * projectionMatrix[1][1] * uViewport.y * 0.5 / max(-mv.z, 0.01), uWidth.y, uWidth.z);
    vHalf = px * 0.5;
    vAcross = side * (vHalf + 1.0);
    vFade = clamp(along / uFadeIn, 0.0, 1.0);
    a.xy += vec2(-d.y, d.x) * vAcross / (uViewport * 0.5) * a.w;
    gl_Position = a;
  }
`;
const LINE_FRAGMENT = /* glsl */ `
  varying float vAcross;
  varying float vHalf;
  varying float vFade;
  void main() {
    float r = abs(vAcross);
    float core = 1.0 - smoothstep(vHalf - 0.5, vHalf + 0.5, r);
    float edge = 1.0 - smoothstep(vHalf, vHalf + 1.0, r);
    float a = max(core * 0.95, edge * 0.35) * vFade;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vec3(core * 0.95 * vFade / a), a);
  }
`;

export function createNadePreview(scene: THREE.Scene) {
  const MAX = 800;
  const positions = new Float32Array(MAX * 2 * 3),
    others = new Float32Array(MAX * 2 * 3),
    sides = new Float32Array(MAX * 2),
    alongs = new Float32Array(MAX * 2);
  const index: number[] = [];
  for (let i = 0; i < MAX; i++) {
    sides[i * 2] = -1;
    sides[i * 2 + 1] = 1;
    if (i + 1 < MAX) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const geometry = new THREE.BufferGeometry();
  const dynamic = (array: Float32Array, size: number) =>
    new THREE.BufferAttribute(array, size).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("position", dynamic(positions, 3));
  geometry.setAttribute("other", dynamic(others, 3));
  geometry.setAttribute("side", new THREE.BufferAttribute(sides, 1));
  geometry.setAttribute("along", dynamic(alongs, 1));
  geometry.setIndex(index);
  const overlay = { depthTest: false, depthWrite: false, transparent: true, toneMapped: false };
  const lineMaterial = new THREE.ShaderMaterial({
    vertexShader: LINE_VERTEX,
    fragmentShader: LINE_FRAGMENT,
    uniforms: {
      uWidth: { value: new THREE.Vector3() },
      uViewport: { value: new THREE.Vector2(1280, 720) },
      uFadeIn: { value: NADE_PREVIEW.fadeIn },
    },
    side: THREE.DoubleSide,
    ...overlay,
  });
  const line = new THREE.Mesh(geometry, lineMaterial);
  // (Pixels on screen: the drawing buffer's, at whatever scale the frame is drawn.)
  line.onBeforeRender = (renderer) => {
    const k = renderer.getPixelRatio(),
      { world, min, max } = NADE_PREVIEW.line;
    (lineMaterial.uniforms["uWidth"]!.value as THREE.Vector3).set(world, min * k, max * k);
    renderer.getDrawingBufferSize(lineMaterial.uniforms["uViewport"]!.value as THREE.Vector2);
  };
  // The landing marker, lying flat: a slim ring with a soft dark edge outside it, a faint
  // fill, and a dot in its middle.
  const R = NADE_PREVIEW.ring,
    W = NADE_PREVIEW.stroke;
  const flat = (g: THREE.BufferGeometry) => g.rotateX(-Math.PI / 2);
  const basic = (color: number, opacity: number) =>
    new THREE.MeshBasicMaterial({ color, opacity, side: THREE.DoubleSide, ...overlay });
  const parts = [
    new THREE.Mesh(flat(new THREE.RingGeometry(R, R + W * 0.8, 48)), basic(0x000000, 0.28)),
    new THREE.Mesh(flat(new THREE.CircleGeometry(R - W, 48)), basic(0xffffff, 0.1)),
    new THREE.Mesh(flat(new THREE.RingGeometry(R - W, R, 48)), basic(0xffffff, 0.95)),
    new THREE.Mesh(flat(new THREE.CircleGeometry(NADE_PREVIEW.centre, 20)), basic(0xffffff, 0.95)),
  ];
  const ring = new THREE.Group();
  parts.forEach((p, k) => {
    p.renderOrder = 20 + k;
    p.frustumCulled = false;
    ring.add(p);
  });
  line.frustumCulled = false;
  line.renderOrder = 25;
  for (const o of [line, ring]) {
    o.visible = false;
    scene.add(o);
  }
  let last = { at: -Infinity, key: "" };
  return {
    /** Show the arc of a throw held now (`kind`), or hide it (null). */
    update(
      now: number,
      world: StaticWorld,
      held: {
        eye: { x: number; y: number; z: number };
        yaw: number;
        pitch: number;
        kind: ThrowKind;
        range: number;
      } | null,
    ) {
      if (!held) {
        line.visible = ring.visible = false;
        last = { at: -Infinity, key: "" };
        return;
      }
      const { eye, yaw, pitch, kind, range } = held;
      const key = `${kind}|${range}|${eye.x.toFixed(2)},${eye.y.toFixed(2)},${eye.z.toFixed(2)}|${yaw.toFixed(3)},${pitch.toFixed(3)}`;
      if (key === last.key || (now - last.at < NADE_PREVIEW.refreshMs && line.visible)) return;
      last = { at: now, key };
      const { points, landing } = nadePath(world, eye, yaw, pitch, kind, range);
      const even = fromHand(evenly(points, NADE_PREVIEW.spacing), yaw);
      const n = Math.min(MAX, even.length / 3);
      for (let i = 0; i < n; i++) {
        // (Toward the next point; from the last, on the way it came.)
        for (let k = 0; k < 2; k++) {
          for (let c = 0; c < 3; c++) {
            const p = even[i * 3 + c]!;
            positions[(i * 2 + k) * 3 + c] = p;
            others[(i * 2 + k) * 3 + c] =
              i + 1 < n ? even[(i + 1) * 3 + c]! : 2 * p - even[Math.max(0, i - 1) * 3 + c]!;
          }
          alongs[i * 2 + k] = i * NADE_PREVIEW.spacing;
        }
      }
      geometry.setDrawRange(0, Math.max(0, n - 1) * 6);
      for (const a of ["position", "other", "along"]) geometry.attributes[a]!.needsUpdate = true;
      line.visible = n > 1;
      ring.visible = !!landing;
      if (landing) ring.position.set(landing.x, landing.y + 0.04, landing.z);
    },
    dispose() {
      line.removeFromParent();
      ring.removeFromParent();
      lineMaterial.dispose();
      geometry.dispose();
      for (const p of parts) {
        p.geometry.dispose();
        (p.material as THREE.Material).dispose();
      }
    },
  };
}
