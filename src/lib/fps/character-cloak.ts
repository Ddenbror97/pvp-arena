import * as THREE from "three";

/**
 * Azrael's torn cloak in motion (owner, 2026-12-01: "must not behave like a solid piece of
 * cardboard"): the outfit's own cosmetic bones (cloak_<R|M|L><1|2>, two per chain, hung from the
 * spine by character-skin-mesh.ts) swung each frame from what the character is already doing.
 * Nothing new goes over the network: the velocity is the character's own movement, the posture
 * its pose.
 *
 * Each chain hangs toward the world's down plus the air it moves through (it trails behind a
 * runner, lifts in a fall, flutters under a canopy), eased there with a frame-rate independent
 * spring, its swing bounded (from the cloak's rest along the back), and kept off the body: it
 * never swings in through the back (lying prone or swimming it lies along the body), sat on a
 * vehicle it lies back over the seat behind. The lower bone follows with a little more air and
 * lag than the upper. No cloth simulation: six bones and a few quaternions a frame.
 *
 * The Champion's robe skirt (robe_<A-D><1|2>: four chains of two, hung from the hips round the
 * skirt) moves the same way with its own tuning: stiffer, a smaller swing and less air (a
 * heavy satin skirt over the legs, which carry part of it themselves through its weights), and
 * each chain kept off the body by its own outward direction round the hips rather than the
 * back's. Seated it simply hangs (the seat is under it, the thighs carry its front).
 */
export type CloakPosture = {
  /** Sat on a vehicle (car, motorbike, aircraft). */
  seated?: boolean;
  /** Prone, swimming, rappelling, climbing: lying or pressed along a surface. */
  along?: boolean;
};

type Link = {
  bone: THREE.Bone;
  rest: THREE.Quaternion;
  /** The bone's hanging direction in its own space. */
  dir: THREE.Vector3;
  level: number;
  stiffness: number;
  maxAngle: number;
  air: number;
  phase: number;
  /** The body's outside for this chain, in `frame`'s space (the cloak: the back). */
  out: THREE.Vector3;
  /** The body bone `out` turns with (the cloak: the spine; the robe: the hips). */
  frame: THREE.Object3D;
  /** A robe chain: hangs when seated, a gentler breath. */
  robe: boolean;
};

/** Per kind: the upper bone's and the lower bone's stiffness, largest swing (rad) and air. */
const TUNING = {
  cloak: { stiffness: [9, 6.5], maxAngle: [1.15, 0.85], air: [0.11, 0.16], sway: 1 },
  robe: { stiffness: [11, 8.5], maxAngle: [0.55, 0.45], air: [0.05, 0.08], sway: 0.5 },
} as const;

const DOWN = new THREE.Vector3(0, -1, 0);
const _qp = new THREE.Quaternion(),
  _qpi = new THREE.Quaternion(),
  _qd = new THREE.Quaternion(),
  _qt = new THREE.Quaternion(),
  _rest = new THREE.Vector3(),
  _target = new THREE.Vector3(),
  _back = new THREE.Vector3(),
  _air = new THREE.Vector3(),
  _tmp = new THREE.Vector3();

export type Cloak = {
  /**
   * Swing the cloak: `seconds` since the last frame, `velocity` the character's world velocity
   * (m/s), `posture` from its pose. Call after the body is posed for the frame.
   */
  update(seconds: number, velocity: THREE.Vector3, posture?: CloakPosture): void;
  /** Back to the rest pose (respawn). */
  reset(): void;
};

/** A cloak for the outfit's cosmetic bones (null when the outfit has none). */
export function createCloak(bones: readonly THREE.Bone[]): Cloak | null {
  const chains = new Map<string, { kind: "cloak" | "robe"; bones: THREE.Bone[] }>();
  for (const b of bones) {
    const m = /^(cloak|robe)_([A-Z])(\d)$/.exec(b.name);
    if (!m) continue;
    const key = `${m[1]}_${m[2]}`;
    const chain = chains.get(key) ?? { kind: m[1] as "cloak" | "robe", bones: [] };
    chain.bones[Number(m[3]) - 1] = b;
    chains.set(key, chain);
  }
  const links: Link[] = [];
  let backLocal: THREE.Vector3 | null = null,
    spine: THREE.Object3D | null = null;
  let k = 0;
  for (const { kind, bones: chain } of chains.values()) {
    const top = chain[0];
    if (!top || !top.parent) continue;
    const kids = top.parent.children.filter(
      (c) => (c as THREE.Bone).isBone && !c.userData["cosmetic"],
    );
    let out: THREE.Vector3, frame: THREE.Object3D;
    if (kind === "cloak") {
      spine ??= top.parent;
      // The back's direction in the spine's space: from the spine out to the cloak's top, less
      // its share along the spine (toward its first child, the neck).
      if (!backLocal) {
        const up = kids.find((c) => c.name.startsWith("Neck")) ?? kids[0];
        const u = up ? up.position.clone().normalize() : new THREE.Vector3(0, 1, 0);
        const p = top.position.clone();
        backLocal = p.sub(u.multiplyScalar(p.dot(u))).normalize();
      }
      out = backLocal;
      frame = spine;
    } else {
      // Round the hips: from the hips out to this chain's top, less its share up the spine.
      const up = kids.find((c) => c.name.startsWith("Spine"));
      const u = up ? up.position.clone().normalize() : new THREE.Vector3(0, 1, 0);
      const p = top.position.clone();
      out = p.sub(u.multiplyScalar(p.dot(u)));
      if (out.lengthSq() < 1e-8) out.set(0, 0, 1);
      out.normalize();
      frame = top.parent;
    }
    const t = TUNING[kind];
    for (let i = 0; i < chain.length; i++) {
      const bone = chain[i];
      if (!bone) continue;
      const child = chain[i + 1];
      // Down the chain: toward the next bone; the last continues the one before it.
      const dir = child
        ? child.position.clone().normalize()
        : i > 0
          ? links[links.length - 1]!.dir.clone().applyQuaternion(bone.quaternion.clone().invert())
          : new THREE.Vector3(0, -1, 0);
      const level = i === 0 ? 0 : 1;
      links.push({
        bone,
        rest: bone.quaternion.clone(),
        dir,
        level: i,
        stiffness: t.stiffness[level],
        maxAngle: t.maxAngle[level],
        air: t.air[level],
        phase: k * 1.7 + i * 0.9,
        out,
        frame,
        robe: kind === "robe",
      });
    }
    k++;
  }
  if (!links.length) return null;
  let time = 0;
  return {
    update(seconds, velocity, posture = {}) {
      const dt = Math.min(0.1, Math.max(0, seconds));
      time += dt;
      // The air the cloak moves through (bounded: a freefall lifts it, it does not tear it off).
      _air.copy(velocity).multiplyScalar(-1);
      const speed = _air.length();
      if (speed > 22) _air.multiplyScalar(22 / speed);
      for (const l of links) {
        const parent = l.bone.parent!;
        parent.getWorldQuaternion(_qp);
        _qpi.copy(_qp).invert();
        // Where the bone hangs at rest now (the body's pose) and the body's outside, in the world.
        _rest.copy(l.dir).applyQuaternion(l.rest).applyQuaternion(_qp);
        l.frame.getWorldQuaternion(_qt);
        _back.copy(l.out).applyQuaternion(_qt);
        if (posture.seated && !l.robe) {
          // Over the seat behind: the upper bone along the back, the lower one laid back.
          _target.copy(_rest);
          if (l.level > 0) _target.addScaledVector(_back, 1.6).normalize();
        } else {
          _target.copy(DOWN).addScaledVector(_air, l.air);
          // A breath of movement when still.
          const sway = (0.06 + Math.min(0.08, speed * 0.01)) * (l.robe ? TUNING.robe.sway : 1);
          _target.addScaledVector(_back, Math.sin(time * 1.3 + l.phase) * sway * 0.6);
          _tmp.crossVectors(_back, DOWN);
          if (_tmp.lengthSq() > 1e-6)
            _target.addScaledVector(
              _tmp.normalize(),
              Math.sin(time * 0.9 + l.phase * 1.3) * sway * 0.4,
            );
          _target.normalize();
          // Never in through the body: past a little inward lean it falls back to lying along it.
          const floor = _rest.dot(_back) - (posture.along ? 0.02 : 0.14);
          const d = _target.dot(_back);
          if (d < floor) {
            const f = Math.min(1, (floor - d) / Math.max(0.05, floor + 1));
            _target.lerp(_rest, f).normalize();
            if (_target.dot(_back) < floor) _target.copy(_rest);
          }
        }
        // Bounded swing from the rest.
        _qd.setFromUnitVectors(_rest, _target);
        const angle = 2 * Math.acos(Math.min(1, Math.abs(_qd.w)));
        if (angle > l.maxAngle) _qd.slerp(_qt.identity(), 1 - l.maxAngle / angle);
        // Into the bone's own space: rest, turned by the swing (in the parent's frame).
        _qt.copy(_qpi).multiply(_qd).multiply(_qp).multiply(l.rest);
        l.bone.quaternion.slerp(_qt, 1 - Math.exp(-l.stiffness * dt));
        // (The lower bone reads its parent's new turn this frame.)
        l.bone.updateMatrixWorld(false);
      }
    },
    reset() {
      for (const l of links) l.bone.quaternion.copy(l.rest);
    },
  };
}
