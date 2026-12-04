import * as THREE from "three";
import type { Cloak, CloakPosture } from "./character-cloak";

/**
 * The Undertaker's duster in motion (owner's brief, 2026-12-04: coat tails on 6–10 cosmetic bones
 * with secondary motion, no cloth simulation, nothing over the network): the outfit's own bones
 * coat_<A-D><1|2> (four chains of two round the hips, hung from Hips by character-skin-mesh.ts)
 * swung each frame from what the character is already doing.
 *
 * Each chain hangs toward the world's down plus the air it moves through (the skirt trails behind
 * a runner, lifts in a fall), with a frame-rate independent spring and bounded swing, like
 * Azrael's cloak (character-cloak.ts). Unlike a cloak on the back, each chain has its own outward
 * direction round the hips, and the legs push it: the chain stays outside the thigh on its side
 * (and the shin, for its lower bone) along that direction, so a stride, a crouch or a kneel lifts
 * the skirt over the leg instead of through it. It never swings in through the body. Eight bones
 * and a few quaternions a frame.
 */
type Link = {
  bone: THREE.Bone;
  rest: THREE.Quaternion;
  /** The bone's hanging direction in its own space. */
  dir: THREE.Vector3;
  /** The chain's outward direction round the hips, in the hips' space. */
  out: THREE.Vector3;
  level: number;
  stiffness: number;
  maxAngle: number;
  air: number;
  phase: number;
  /** The leg on the chain's side: hip, knee and ankle bones. */
  leg: readonly [THREE.Object3D, THREE.Object3D, THREE.Object3D] | null;
  /** How far outside the leg (along `out`) the bone hangs at rest. */
  clear: number;
};

const DOWN = new THREE.Vector3(0, -1, 0);
const _qp = new THREE.Quaternion(),
  _qpi = new THREE.Quaternion(),
  _qd = new THREE.Quaternion(),
  _qt = new THREE.Quaternion(),
  _qh = new THREE.Quaternion(),
  _rest = new THREE.Vector3(),
  _target = new THREE.Vector3(),
  _out = new THREE.Vector3(),
  _air = new THREE.Vector3(),
  _a = new THREE.Vector3(),
  _b = new THREE.Vector3(),
  _c = new THREE.Vector3(),
  _tmp = new THREE.Vector3(),
  _perp = new THREE.Vector3();

const base = (name: string) => name.replace(/_\d+$/, "");

/**
 * Turn a unit direction toward `out` until its share along `out` is at least `need`, keeping its
 * heading round `out` (the exact unit vector, not a nudge that normalising would undo).
 */
function atLeast(target: THREE.Vector3, out: THREE.Vector3, need: number) {
  const d = target.dot(out);
  if (d >= need) return;
  const n = Math.min(0.98, need);
  _perp.copy(target).addScaledVector(out, -d);
  if (_perp.lengthSq() < 1e-8) _perp.copy(DOWN).addScaledVector(out, -DOWN.dot(out));
  if (_perp.lengthSq() < 1e-8) return;
  _perp.normalize();
  target
    .copy(out)
    .multiplyScalar(n)
    .addScaledVector(_perp, Math.sqrt(1 - n * n));
}

/** The leg (hip, knee, ankle) among the hips' children nearest a point in the hips' space. */
function legNear(
  hips: THREE.Object3D,
  p: THREE.Vector3,
): readonly [THREE.Object3D, THREE.Object3D, THREE.Object3D] | null {
  let best: readonly [THREE.Object3D, THREE.Object3D, THREE.Object3D] | null = null;
  let bestD = Infinity;
  for (const up of hips.children) {
    if (!/^(Left|Right)UpLeg$/.test(base(up.name))) continue;
    const knee = up.children.find((c) => /^(Left|Right)Leg$/.test(base(c.name)));
    const ankle = knee?.children.find((c) => /^(Left|Right)Foot$/.test(base(c.name)));
    if (!knee || !ankle) continue;
    const d = up.position.distanceToSquared(p);
    if (d < bestD) {
      bestD = d;
      best = [up, knee, ankle];
    }
  }
  return best;
}

/** A coat for the outfit's cosmetic coat bones (null when the outfit has none). */
export function createCoat(bones: readonly THREE.Bone[]): Cloak | null {
  const chains = new Map<string, THREE.Bone[]>();
  for (const b of bones) {
    const m = /^coat_([A-Z])(\d)$/.exec(b.name);
    if (!m) continue;
    const list = chains.get(m[1]!) ?? [];
    list[Number(m[2]) - 1] = b;
    chains.set(m[1]!, list);
  }
  const links: Link[] = [];
  let hips: THREE.Object3D | null = null;
  let k = 0;
  for (const chain of chains.values()) {
    const top = chain[0];
    if (!top || !top.parent) continue;
    hips ??= top.parent;
    // Out from the hips to the chain's top, less its share along the spine (the hips' child that
    // is not a leg and not cosmetic).
    const spine = top.parent.children.find(
      (c) => (c as THREE.Bone).isBone && !c.userData["cosmetic"] && /^Spine/.test(base(c.name)),
    );
    const u = spine ? spine.position.clone().normalize() : new THREE.Vector3(0, 1, 0);
    const out = top.position.clone();
    out.sub(u.clone().multiplyScalar(out.dot(u)));
    if (out.lengthSq() < 1e-8) continue;
    out.normalize();
    const leg = legNear(top.parent, top.position);
    for (let i = 0; i < chain.length; i++) {
      const bone = chain[i];
      if (!bone) continue;
      const child = chain[i + 1];
      const dir = child
        ? child.position.clone().normalize()
        : i > 0
          ? links[links.length - 1]!.dir.clone().applyQuaternion(bone.quaternion.clone().invert())
          : new THREE.Vector3(0, -1, 0);
      // At rest, in the hips' space: the bone's hanging direction and its leg's thigh and shin.
      const restH = dir.clone().applyQuaternion(bone.quaternion);
      if (i > 0) restH.applyQuaternion(top.quaternion);
      let clear = 0.12;
      if (leg) {
        const thigh = leg[1].position.clone().applyQuaternion(leg[0].quaternion).normalize();
        const shin = leg[2].position
          .clone()
          .applyQuaternion(leg[1].quaternion)
          .applyQuaternion(leg[0].quaternion)
          .normalize();
        const reach = i > 0 ? Math.max(thigh.dot(out), shin.dot(out)) : thigh.dot(out);
        clear = Math.min(0.25, Math.max(0.03, restH.dot(out) - reach));
      }
      links.push({
        bone,
        rest: bone.quaternion.clone(),
        dir,
        out,
        level: i,
        stiffness: i === 0 ? 10 : 7,
        maxAngle: i === 0 ? 1.05 : 0.8,
        air: i === 0 ? 0.09 : 0.14,
        phase: k * 1.9 + i * 0.8,
        leg,
        clear,
      });
    }
    k++;
  }
  if (!links.length || !hips) return null;
  const pelvis = hips;
  let time = 0;
  return {
    update(seconds: number, velocity: THREE.Vector3, posture: CloakPosture = {}) {
      const dt = Math.min(0.1, Math.max(0, seconds));
      time += dt;
      _air.copy(velocity).multiplyScalar(-1);
      const speed = _air.length();
      if (speed > 22) _air.multiplyScalar(22 / speed);
      pelvis.getWorldQuaternion(_qh);
      for (const l of links) {
        const parent = l.bone.parent!;
        parent.getWorldQuaternion(_qp);
        _qpi.copy(_qp).invert();
        _rest.copy(l.dir).applyQuaternion(l.rest).applyQuaternion(_qp);
        _out.copy(l.out).applyQuaternion(_qh);
        _target.copy(DOWN);
        if (!posture.seated) _target.addScaledVector(_air, l.air);
        // A breath of movement when still, round the hips.
        const sway = 0.04 + Math.min(0.07, speed * 0.01);
        _target.addScaledVector(_out, Math.sin(time * 1.2 + l.phase) * sway * 0.5);
        _tmp.crossVectors(_out, DOWN);
        if (_tmp.lengthSq() > 1e-6)
          _target.addScaledVector(
            _tmp.normalize(),
            Math.sin(time * 0.8 + l.phase * 1.3) * sway * 0.4,
          );
        _target.normalize();
        // The leg on its side pushes it: outside the thigh (and, for the lower bone, the shin)
        // along the chain's own outward direction.
        if (l.leg) {
          l.leg[0].getWorldPosition(_a); // hip
          l.leg[1].getWorldPosition(_b); // knee
          l.leg[2].getWorldPosition(_c); // ankle
          _c.sub(_b).normalize(); // the shin
          _b.sub(_a).normalize(); // the thigh
          let reach = _b.dot(_out);
          if (l.level > 0) reach = Math.max(reach, _c.dot(_out));
          atLeast(_target, _out, reach + l.clear);
        }
        // Never in through the body: no more than a little inward of its rest.
        atLeast(_target, _out, _rest.dot(_out) - (posture.along ? 0.02 : 0.14));
        // Bounded swing from the rest.
        _qd.setFromUnitVectors(_rest, _target);
        const angle = 2 * Math.acos(Math.min(1, Math.abs(_qd.w)));
        if (angle > l.maxAngle) _qd.slerp(_qt.identity(), 1 - l.maxAngle / angle);
        _qt.copy(_qpi).multiply(_qd).multiply(_qp).multiply(l.rest);
        l.bone.quaternion.slerp(_qt, 1 - Math.exp(-l.stiffness * dt));
        l.bone.updateMatrixWorld(false);
      }
    },
    reset() {
      for (const l of links) l.bone.quaternion.copy(l.rest);
    },
  };
}
