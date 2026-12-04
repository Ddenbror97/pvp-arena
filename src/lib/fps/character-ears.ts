import * as THREE from "three";
import type { Cloak, CloakPosture } from "./character-cloak";

/**
 * Battle Bunny's ears in motion (owner's brief, 2026-12-04: 2–4 cosmetic bones per ear,
 * inertia, damping, limits, a smooth return to rest, no cloth or soft-body simulation, nothing
 * over the network): the outfit's own bones ear_<L|R><1-3> (a chain of three up each ear, hung
 * from Head by character-skin-mesh.ts) turned each frame from what the character already does.
 *
 * Each chain has one small spring of its own: a lean (a world-space vector across the ear) that
 * the head's acceleration pushes the other way (the ears lag a start, swing on a stop, dip and
 * bounce on a landing) and the air leans back (a sprint or a fall tips them back a little), eased
 * back to nothing with a damped, frame-rate independent spring. The lean turns each bone of the
 * chain from its rest a share at a time, more toward the tip, so the ear bends rather than pivots,
 * and the whole turn is capped (no cartoon flapping). The folded ear keeps its fold: its bones
 * turn from their own rest, which is the fold.
 *
 * Lying down, swimming or climbing the ears lie back along the head (out of the ground and the
 * water); seated they tip back (under a car roof). Six bones and a few vectors a frame.
 */
type Link = {
  bone: THREE.Bone;
  rest: THREE.Quaternion;
  /** Toward the next bone (the tip for the last), in the bone's own space. */
  dir: THREE.Vector3;
  /** How much of the chain's lean this bone takes (the tip the most). */
  share: number;
};

type Chain = {
  links: Link[];
  head: THREE.Object3D;
  lean: THREE.Vector3;
  vel: THREE.Vector3;
  phase: number;
};

/** Spring stiffness (1/s²), damping (1/s), how far the head's acceleration and the air lean the
 * ears (m of lean per m/s² and per m/s), the largest turn of a bone (rad). */
const TUNE = {
  stiffness: 70,
  damping: 9,
  inertia: 0.014,
  air: 0.012,
  maxAngle: 0.5,
  maxLean: 0.9,
} as const;

const _qp = new THREE.Quaternion(),
  _qpi = new THREE.Quaternion(),
  _qd = new THREE.Quaternion(),
  _qh = new THREE.Quaternion(),
  _qt = new THREE.Quaternion(),
  _rest = new THREE.Vector3(),
  _target = new THREE.Vector3(),
  _back = new THREE.Vector3(),
  _up = new THREE.Vector3(),
  _acc = new THREE.Vector3(),
  _want = new THREE.Vector3(),
  _tmp = new THREE.Vector3();

/** Ears for the outfit's cosmetic ear bones (null when it has none). */
export function createEars(bones: readonly THREE.Bone[]): Cloak | null {
  const byEar = new Map<string, THREE.Bone[]>();
  for (const b of bones) {
    const m = /^ear_([A-Z])(\d)$/.exec(b.name);
    if (!m) continue;
    const list = byEar.get(m[1]!) ?? [];
    list[Number(m[2]) - 1] = b;
    byEar.set(m[1]!, list);
  }
  const chains: Chain[] = [];
  let k = 0;
  for (const list of byEar.values()) {
    const top = list[0];
    if (!top || !top.parent) continue;
    const links: Link[] = [];
    const n = list.length;
    for (let i = 0; i < n; i++) {
      const bone = list[i];
      if (!bone) continue;
      const child = list[i + 1];
      const dir = child
        ? child.position.clone().normalize()
        : links.length
          ? links[links.length - 1]!.dir.clone()
          : new THREE.Vector3(0, 1, 0);
      links.push({ bone, rest: bone.quaternion.clone(), dir, share: (i + 1) / n });
    }
    chains.push({
      links,
      head: top.parent,
      lean: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      phase: k * 2.1,
    });
    k++;
  }
  if (!chains.length) return null;
  // The head's up and back in its own space, from the ears themselves: up from the head to the
  // ears' roots, the side from the right root to the left (bind: left +x, up +z, the face -y, so
  // back = up × side).
  const roots = new Map<string, THREE.Vector3>();
  for (const [side, list] of byEar) if (list[0]) roots.set(side, list[0].position.clone());
  const upLocal = new THREE.Vector3();
  for (const r of roots.values()) upLocal.add(r);
  if (upLocal.lengthSq() < 1e-10) upLocal.set(0, 1, 0);
  upLocal.normalize();
  const backLocal = new THREE.Vector3(0, 0, -1);
  const L = roots.get("L"),
    R = roots.get("R");
  if (L && R) {
    const side = L.clone().sub(R);
    side.addScaledVector(upLocal, -side.dot(upLocal));
    if (side.lengthSq() > 1e-10) backLocal.crossVectors(upLocal, side.normalize()).normalize();
  }
  const lastVel = new THREE.Vector3();
  let primed = false,
    time = 0;
  return {
    update(seconds: number, velocity: THREE.Vector3, posture: CloakPosture = {}) {
      const dt = Math.min(0.05, Math.max(0, seconds));
      if (dt <= 0) return;
      time += dt;
      // The head's acceleration (from the body's own velocity; bounded so a teleport or a
      // respawn does not throw the ears).
      if (!primed) {
        lastVel.copy(velocity);
        primed = true;
      }
      _acc.copy(velocity).sub(lastVel).divideScalar(dt);
      lastVel.copy(velocity);
      if (_acc.lengthSq() > 60 * 60) _acc.setLength(60);
      for (const c of chains) {
        c.head.getWorldQuaternion(_qh);
        _up.copy(upLocal).applyQuaternion(_qh);
        _back.copy(backLocal).applyQuaternion(_qh);
        // Where the spring wants the lean: against the acceleration, back with the air, and
        // a breath of sway when still. Only its part across the head's up counts.
        _want.copy(_acc).multiplyScalar(-TUNE.inertia).addScaledVector(velocity, -TUNE.air);
        const speed = velocity.length();
        _want.addScaledVector(
          _back,
          Math.sin(time * 1.1 + c.phase) * 0.012 + Math.min(0.12, speed * 0.008),
        );
        if (posture.along) _want.addScaledVector(_back, 0.75);
        else if (posture.seated) _want.addScaledVector(_back, 0.45);
        _want.addScaledVector(_up, -_want.dot(_up));
        if (_want.length() > TUNE.maxLean) _want.setLength(TUNE.maxLean);
        // Damped spring toward it (semi-implicit Euler; stable at the clamped step).
        _tmp
          .copy(_want)
          .sub(c.lean)
          .multiplyScalar(TUNE.stiffness)
          .addScaledVector(c.vel, -TUNE.damping);
        c.vel.addScaledVector(_tmp, dt);
        c.lean.addScaledVector(c.vel, dt);
        if (c.lean.length() > TUNE.maxLean) {
          c.lean.setLength(TUNE.maxLean);
          c.vel.multiplyScalar(0.5);
        }
        for (const l of c.links) {
          const parent = l.bone.parent!;
          parent.getWorldQuaternion(_qp);
          _qpi.copy(_qp).invert();
          _rest.copy(l.dir).applyQuaternion(l.rest).applyQuaternion(_qp);
          _target.copy(_rest).addScaledVector(c.lean, l.share).normalize();
          _qd.setFromUnitVectors(_rest, _target);
          const angle = 2 * Math.acos(Math.min(1, Math.abs(_qd.w)));
          if (angle > TUNE.maxAngle) _qd.slerp(_qt.identity(), 1 - TUNE.maxAngle / angle);
          // Into the bone's own space: its rest turned by the bend (in the parent's frame).
          l.bone.quaternion.copy(_qpi).multiply(_qd).multiply(_qp).multiply(l.rest);
          l.bone.updateMatrixWorld(false);
        }
      }
    },
    reset() {
      primed = false;
      for (const c of chains) {
        c.lean.set(0, 0, 0);
        c.vel.set(0, 0, 0);
        for (const l of c.links) l.bone.quaternion.copy(l.rest);
      }
    },
  };
}
