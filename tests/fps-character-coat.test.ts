import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createCoat } from "@/lib/fps/character-coat";

/**
 * The Undertaker's duster in motion (character-coat.ts) on a small stand-in skeleton: hips with a
 * spine above and two legs below, and four coat chains of two round the hips (A on his left side,
 * B back left, C back right, D on his right side; +x his left, +z his back, as the skin file
 * places the bones). Each chain hangs from Hips with a little flare.
 */
function rig() {
  const root = new THREE.Object3D();
  const hips = new THREE.Bone();
  hips.name = "Hips";
  hips.position.set(0, 1.0, 0);
  root.add(hips);
  const spine = new THREE.Bone();
  spine.name = "Spine";
  spine.position.set(0, 0.1, 0);
  hips.add(spine);
  const legs: Record<string, THREE.Bone> = {};
  for (const [side, x] of [
    ["Left", 0.09],
    ["Right", -0.09],
  ] as const) {
    const up = new THREE.Bone();
    up.name = `${side}UpLeg`;
    up.position.set(x, -0.06, 0);
    hips.add(up);
    const knee = new THREE.Bone();
    knee.name = `${side}Leg`;
    knee.position.set(0, -0.42, 0);
    up.add(knee);
    const foot = new THREE.Bone();
    foot.name = `${side}Foot`;
    foot.position.set(0, -0.42, 0);
    knee.add(foot);
    legs[side] = up;
  }
  const bones: THREE.Bone[] = [];
  const outs: Record<string, THREE.Vector3> = {};
  for (const [tag, deg] of [
    ["A", 90],
    ["B", 148],
    ["C", -148],
    ["D", -90],
  ] as const) {
    const a = (deg * Math.PI) / 180;
    const out = new THREE.Vector3(Math.sin(a), 0, -Math.cos(a));
    outs[tag] = out;
    const b1 = new THREE.Bone();
    b1.name = `coat_${tag}1`;
    b1.position.copy(out.clone().multiplyScalar(0.17)).setY(-0.03);
    b1.userData["cosmetic"] = true;
    hips.add(b1);
    const b2 = new THREE.Bone();
    b2.name = `coat_${tag}2`;
    b2.position.copy(out.clone().multiplyScalar(0.04)).setY(-0.4);
    b2.userData["cosmetic"] = true;
    b1.add(b2);
    bones.push(b1, b2);
  }
  root.updateMatrixWorld(true);
  return { root, hips, legs, bones, outs };
}

/** World direction of a chain's upper bone (toward its child). */
function hang(b1: THREE.Bone) {
  const a = b1.getWorldPosition(new THREE.Vector3());
  const c = b1.children[0]!.getWorldPosition(new THREE.Vector3());
  return c.sub(a).normalize();
}

/** World direction of a chain's lower bone (its hanging direction, straight down at bind). */
function hangLower(b2: THREE.Bone) {
  const a = b2.getWorldPosition(new THREE.Vector3());
  const tip = new THREE.Vector3(0, -0.3, 0).applyMatrix4(b2.matrixWorld);
  return tip.sub(a).normalize();
}

function simulate(
  r: ReturnType<typeof rig>,
  seconds: number,
  frames: number,
  velocity: THREE.Vector3,
  posture = {},
) {
  const coat = createCoat(r.bones)!;
  for (let i = 0; i < frames; i++) {
    r.root.updateMatrixWorld(true);
    coat.update(seconds, velocity, posture);
  }
  r.root.updateMatrixWorld(true);
  return r;
}

const B = (r: ReturnType<typeof rig>, tag: string, level: 1 | 2) =>
  r.bones.find((b) => b.name === `coat_${tag}${level}`)!;

describe("The Undertaker's duster (owner's brief, 2026-12-04: coat tails with secondary motion)", () => {
  it("finds its four chains of two, hangs at rest when still, and stays finite", () => {
    const r = simulate(rig(), 1 / 60, 240, new THREE.Vector3());
    for (const b of r.bones)
      expect(
        Number.isFinite(b.quaternion.x + b.quaternion.y + b.quaternion.z + b.quaternion.w),
      ).toBe(true);
    // Still: only a breath of sway, close to straight down.
    for (const tag of ["A", "B", "C", "D"]) expect(hang(B(r, tag, 1)).y).toBeLessThan(-0.95);
    expect(createCoat([])).toBeNull();
    // Not Azrael's cloak bones: the coat reads only coat_<letter><n>.
    const cloak = new THREE.Bone();
    cloak.name = "cloak_M1";
    expect(createCoat([cloak])).toBeNull();
  });
  it("trails behind a runner and lifts in a fall, but no further than its bounds", () => {
    // Sprinting forward (−z): the back chains' lower bones swing back (+z).
    const run = simulate(rig(), 1 / 60, 180, new THREE.Vector3(0, 0, -6.5));
    expect(hangLower(B(run, "B", 2)).z).toBeGreaterThan(0.25);
    expect(hangLower(B(run, "C", 2)).z).toBeGreaterThan(0.25);
    // Freefall (−55 m/s): it lifts, the upper bone at most 60° from its rest (+ its flare).
    const fall = simulate(rig(), 1 / 60, 180, new THREE.Vector3(0, -55, 0));
    for (const tag of ["A", "B", "C", "D"]) {
      const f = hang(B(fall, tag, 1));
      expect(f.y).toBeGreaterThan(-0.9);
      expect(Math.acos(Math.max(-1, Math.min(1, -f.y)))).toBeLessThan(1.2);
    }
  });
  it("is lifted over the leg on its side, not through it", () => {
    // His left leg kicked out sideways by 55°: chain A (on his left side) stays outside the thigh.
    const r = rig();
    r.legs["Left"]!.rotation.z = (55 * Math.PI) / 180;
    simulate(r, 1 / 60, 240, new THREE.Vector3());
    const thigh = new THREE.Vector3(0, -1, 0).applyQuaternion(r.legs["Left"]!.quaternion);
    const out = r.outs["A"]!;
    expect(hang(B(r, "A", 1)).dot(out)).toBeGreaterThan(thigh.dot(out));
    // The other side is not pushed: chain D still hangs close to down.
    expect(hang(B(r, "D", 1)).y).toBeLessThan(-0.9);
  });
  it("never swings in through the body", () => {
    // A strong wind from his left (moving right, −x, fast): chain A is blown inward, but no more
    // than a little inside its rest.
    const r = simulate(rig(), 1 / 60, 240, new THREE.Vector3(-20, 0, 0));
    const out = r.outs["A"]!;
    expect(hang(B(r, "A", 1)).dot(out)).toBeGreaterThan(-0.15);
    // Lying prone along the ground (posture.along), the back up: the back chains fall off to
    // the sides round the body, never down into it (almost nothing inward of their rest).
    const p = rig();
    p.hips.rotation.x = -Math.PI / 2;
    p.root.updateMatrixWorld(true);
    const rest = Object.fromEntries(
      ["B", "C"].map((tag) => [
        tag,
        hang(B(p, tag, 1)).dot(p.outs[tag]!.clone().applyQuaternion(p.hips.quaternion)),
      ]),
    );
    simulate(p, 1 / 60, 240, new THREE.Vector3(), { along: true });
    for (const tag of ["B", "C"]) {
      const outW = p.outs[tag]!.clone().applyQuaternion(p.hips.quaternion);
      expect(hang(B(p, tag, 1)).dot(outW)).toBeGreaterThan(rest[tag]! - 0.05);
      // and it does fall (gravity still acts): no longer along the legs
      expect(hang(B(p, tag, 1)).y).toBeLessThan(-0.2);
    }
  });
  it("is frame-rate independent", () => {
    const v = new THREE.Vector3(0, 0, -5);
    const a = hangLower(B(simulate(rig(), 1 / 30, 60, v), "B", 2)),
      b = hangLower(B(simulate(rig(), 1 / 144, 288, v), "B", 2));
    expect(a.distanceTo(b)).toBeLessThan(0.06);
  });
});
