import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createCloak } from "@/lib/fps/character-cloak";

/**
 * Azrael's cloak motion (character-cloak.ts) on a small stand-in skeleton: a spine bone with a
 * neck above it and three cloak chains of two hanging behind it (bind places as the skin file
 * has them: +z is the character's back, as the game's root space faces −z).
 */
function rig() {
  const root = new THREE.Object3D();
  const spine = new THREE.Bone();
  spine.name = "Spine2";
  spine.position.set(0, 1.37, 0);
  root.add(spine);
  const neck = new THREE.Bone();
  neck.name = "Neck";
  neck.position.set(0, 0.14, 0);
  spine.add(neck);
  const bones: THREE.Bone[] = [];
  for (const [tag, x] of [
    ["R", -0.1],
    ["M", 0.03],
    ["L", 0.15],
  ] as const) {
    const b1 = new THREE.Bone();
    b1.name = `cloak_${tag}1`;
    b1.position.set(x, 0.07, 0.14);
    b1.userData["cosmetic"] = true;
    spine.add(b1);
    const b2 = new THREE.Bone();
    b2.name = `cloak_${tag}2`;
    b2.position.set(0, -0.46, 0.03);
    b2.userData["cosmetic"] = true;
    b1.add(b2);
    bones.push(b1, b2);
  }
  root.updateMatrixWorld(true);
  return { root, spine, bones };
}

/** World direction of a chain's upper bone (toward its child). */
function hang(b1: THREE.Bone) {
  const a = b1.getWorldPosition(new THREE.Vector3());
  const c = b1.children[0]!.getWorldPosition(new THREE.Vector3());
  return c.sub(a).normalize();
}

function run(seconds: number, frames: number, velocity: THREE.Vector3, posture = {}) {
  const r = rig();
  const cloak = createCloak(r.bones)!;
  for (let i = 0; i < frames; i++) {
    r.root.updateMatrixWorld(true);
    cloak.update(seconds, velocity, posture);
  }
  r.root.updateMatrixWorld(true);
  return r;
}

describe('Azrael\'s cloak (owner, 2026-12-01: "must not behave like a solid piece of cardboard")', () => {
  it("finds its chains, hangs at rest when still, and stays finite", () => {
    const r = run(1 / 60, 240, new THREE.Vector3());
    for (const b of r.bones) {
      expect(
        Number.isFinite(b.quaternion.x + b.quaternion.y + b.quaternion.z + b.quaternion.w),
      ).toBe(true);
    }
    // Still: only the idle breath, a few degrees from straight down.
    const d = hang(r.bones[2]!);
    expect(d.y).toBeLessThan(-0.95);
    expect(createCloak([])).toBeNull();
  });
  it("trails behind a runner and lifts in a fall, but no further than its bounds", () => {
    // Running forward (−z) at sprint speed: the cloak swings back (+z).
    const run6 = run(1 / 60, 180, new THREE.Vector3(0, 0, -6.5));
    const d = hang(run6.bones[2]!);
    expect(d.z).toBeGreaterThan(0.3);
    // Freefall (−55 m/s): it lifts, the upper bone at most ~66° from its rest.
    const fall = run(1 / 60, 180, new THREE.Vector3(0, -55, 0));
    const f = hang(fall.bones[2]!);
    expect(f.y).toBeGreaterThan(-0.6);
    expect(Math.acos(Math.max(-1, Math.min(1, -f.y)))).toBeLessThan(1.25);
  });
  it("is frame-rate independent", () => {
    const v = new THREE.Vector3(0, 0, -5);
    const a = hang(run(1 / 30, 60, v).bones[0]!),
      b = hang(run(1 / 144, 288, v).bones[0]!);
    expect(a.distanceTo(b)).toBeLessThan(0.06);
  });
  it("never swings in through the back (lying prone it lies along the body)", () => {
    const r = rig();
    // Prone: the body tipped forward onto its face (the back up).
    r.spine.rotation.x = -Math.PI / 2;
    r.root.updateMatrixWorld(true);
    const cloak = createCloak(r.bones)!;
    for (let i = 0; i < 200; i++) {
      r.root.updateMatrixWorld(true);
      cloak.update(1 / 60, new THREE.Vector3(), { along: true });
    }
    r.root.updateMatrixWorld(true);
    // The back faces up now: the cloak's chains stay on its side of the body (not down into it).
    for (const b1 of [r.bones[0]!, r.bones[2]!, r.bones[4]!])
      expect(hang(b1).y).toBeGreaterThan(-0.15);
  });
  it("lies back over the seat when sat on a vehicle", () => {
    const r = run(1 / 60, 200, new THREE.Vector3(0, 0, -15), { seated: true });
    const lower = r.bones[3]!;
    const a = lower.getWorldPosition(new THREE.Vector3());
    // The lower bone points back (+z) more than down.
    const tip = new THREE.Vector3(0, -0.3, 0).applyMatrix4(lower.matrixWorld);
    expect(tip.z - a.z).toBeGreaterThan(0.05);
  });
});
