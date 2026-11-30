import * as THREE from "three";
import type { ThrowKind } from "../grenades/rules";
import { BR_NADE_TIMES, brNadeAdvance, brNadeStart, brThrowStart, nadeSteps } from "./grenades";
import type { StaticWorld } from "./static-world";

/**
 * Where a grenade will go (owner, 2026-11-30: "Add a granade aim so its easier to throw granades
 * to see where they will land (re-search pubg)"). As in PUBG, while the throw is held the arc it
 * will fly is drawn from the hand, a thin white line, and a ring lies where it first comes down.
 *
 * The arc is the throw itself: the same start (brThrowStart, with Explosive Expert's range) and
 * the same deterministic flight against the island (brNadeAdvance) the room flies when it is
 * let go, so the ring is where it lands, bounces off walls included. Only your own, only while
 * you hold it; drawn over everything (it is a guide, and the hand would hide its start).
 */
export const NADE_PREVIEW = {
  /** Flown at most this long (s): past it the arc ends in the air. */
  seconds: BR_NADE_TIMES.maxMs / 1000,
  /** A point every this many steps (1/128 s each). */
  every: 3,
  /** Worked out again at most this often (ms), or at once when the aim moves this much. */
  refreshMs: 50,
  /** The ring's radius (m). */
  ring: 0.55,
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
  while (sim.n < steps && !landing) {
    brNadeAdvance(sim, world, NADE_PREVIEW.every, (i) => {
      if (i.floor && !landing) landing = { x: i.x, y: i.y, z: i.z };
    });
    points.push(sim.x, sim.y, sim.z);
    if (sim.rest) break;
  }
  if (landing) {
    const l = landing as { x: number; y: number; z: number };
    points.splice(points.length - 3, 3, l.x, l.y, l.z);
  }
  return { points, landing };
}

export function createNadePreview(scene: THREE.Scene) {
  const MAX = Math.ceil(nadeSteps(NADE_PREVIEW.seconds) / NADE_PREVIEW.every) + 2;
  const positions = new Float32Array(MAX * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage),
  );
  const overlay = { depthTest: false, depthWrite: false, transparent: true, toneMapped: false };
  const line = new THREE.Line(
    geometry,
    new THREE.LineBasicMaterial({ color: 0xffffff, opacity: 0.85, ...overlay }),
  );
  // (WebGL draws a line a pixel wide: the same points as dots three pixels across thicken it.)
  const dots = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      color: 0xffffff,
      size: 3,
      sizeAttenuation: false,
      opacity: 0.85,
      ...overlay,
    }),
  );
  const ringGeometry = new THREE.RingGeometry(NADE_PREVIEW.ring * 0.78, NADE_PREVIEW.ring, 32);
  ringGeometry.rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(
    ringGeometry,
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      opacity: 0.9,
      side: THREE.DoubleSide,
      ...overlay,
    }),
  );
  for (const o of [line, dots, ring]) {
    o.frustumCulled = false;
    o.renderOrder = 20;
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
        line.visible = dots.visible = ring.visible = false;
        last = { at: -Infinity, key: "" };
        return;
      }
      const { eye, yaw, pitch, kind, range } = held;
      const key = `${kind}|${range}|${eye.x.toFixed(2)},${eye.y.toFixed(2)},${eye.z.toFixed(2)}|${yaw.toFixed(3)},${pitch.toFixed(3)}`;
      if (key === last.key || (now - last.at < NADE_PREVIEW.refreshMs && line.visible)) return;
      last = { at: now, key };
      const { points, landing } = nadePath(world, eye, yaw, pitch, kind, range);
      const n = Math.min(MAX, points.length / 3);
      positions.set(points.slice(0, n * 3), 0);
      geometry.setDrawRange(0, n);
      geometry.attributes["position"]!.needsUpdate = true;
      line.visible = dots.visible = true;
      ring.visible = !!landing;
      if (landing) ring.position.set(landing.x, landing.y + 0.05, landing.z);
    },
    dispose() {
      for (const o of [line, dots, ring]) {
        o.removeFromParent();
        (o.material as THREE.Material).dispose();
      }
      geometry.dispose();
      ringGeometry.dispose();
    },
  };
}
