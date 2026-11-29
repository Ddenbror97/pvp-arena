import * as THREE from "three";

/**
 * Taking Painkillers: the one timeline that the first-person hands, other players' figures and
 * the sounds all keep (owner, 2026-11-29: rebuilt from scratch; "do not introduce multiplayer
 * animation desynchronization").
 *
 * The moments below are those of the baked first-person clip (painkiller-clip.ts, made by
 * scripts/br/painkiller-lab; tests/br-painkillers-pov.test.ts holds the two together), in
 * seconds of the item's five-second use (items.ts `useMs`; a shortened use plays it all faster):
 *
 *   0.00–0.50  the gun goes down; the right hand brings the bottle up, already in its grip;
 *   0.88–1.02  the left hand comes in beside the lid: fingertip behind it, thumb at the tab;
 *   1.12–1.48  the thumb pushes the lid up and over on its hinge;
 *   1.76–2.08  the right forearm rolls the bottle over the cupped left palm;
 *   2.27, 2.41 two shakes, a capsule each (in the palm at 2.44 and 2.58);
 *   2.64–3.10  the left hand takes them to the mouth; swallowed at 3.16;
 *   2.66–2.96  the bottle comes upright again;
 *   3.64–3.78  the left hand back to the standing lid;
 *   3.88–4.14  the lid brought down shut;
 *   4.26–4.72  the bottle away; the gun comes back up from 4.64 and is ready before 5.00.
 */
export const PAINKILLER_SECONDS = 5;
export const PAINKILLER_MARKS = {
  up: 0.5,
  open: 1.12,
  opened: 1.48,
  tip: 1.76,
  tipped: 2.08,
  upright: 2.96,
  lift: 2.64,
  mouth: 3.1,
  swallow: 3.16,
  lower: 3.24,
  close: 3.88,
  closed: 4.14,
  stow: 4.26,
  away: 4.72,
} as const;
/** The gun is out of the hands between these (seconds). */
export const PAINKILLER_GUN = { down: 0, up: 4.64 } as const;

export type PainkillerCue = "out" | "cap" | "shake" | "rattle" | "pour" | "swallow" | "away";
/**
 * Sounds, each where the hands do it (seconds; br-audio.ts painkiller): the bottle out, a first
 * knock of the capsules as it comes up, the lid's snap open, the capsules shaken out (the
 * owner's recording), each landing in the palm, the swallow, the lid's snap shut, the bottle away.
 */
export const PAINKILLER_CUE_SECONDS: ReadonlyArray<[number, PainkillerCue]> = [
  [0.12, "out"],
  [0.36, "shake"],
  [1.14, "cap"],
  [2.2, "rattle"],
  [2.44, "pour"],
  [2.58, "pour"],
  [3.19, "swallow"],
  [4.12, "cap"],
  [4.42, "away"],
];
/** The same as shares of the use (0–1). */
export const PAINKILLER_CUES: ReadonlyArray<[number, PainkillerCue]> = PAINKILLER_CUE_SECONDS.map(
  ([t, c]) => [t / PAINKILLER_SECONDS, c],
);

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => {
  const k = clamp01(v);
  return k * k * k * (k * (k * 6 - 15) + 10);
};
const span = (t: number, a: number, b: number) => ease((t - a) / (b - a));
type Vec = [number, number, number];
const mix = (out: Vec, a: Vec, b: Vec, k: number) => {
  out[0] = a[0] + (b[0] - a[0]) * k;
  out[1] = a[1] + (b[1] - a[1]) * k;
  out[2] = a[2] + (b[2] - a[2]) * k;
  return out;
};
/** The lid's angle when open (radians): the clip's. */
export const PAINKILLER_LID_OPEN = THREE.MathUtils.degToRad(106);

const LOW_R: Vec = [0.2, 0.86, -0.1],
  CHEST: Vec = [0.08, 1.27, -0.3],
  POUR: Vec = [0.05, 1.31, -0.3],
  LOW_L: Vec = [-0.18, 0.95, -0.2],
  MOUTH: Vec = [-0.03, 1.5, -0.13];
/**
 * Another player's hands at share `u` of the use (character space: feet at the origin, facing
 * −z, standing; crouching lowers it all, the caller's offset): where the right hand holds the
 * bottle, how far it is rolled over to pour (radians), the lid's angle on its hinge, and the
 * left hand's place: at the lid while it opens and closes, cupped under the mouth of the
 * bottle while it pours, at the mouth, low otherwise.
 */
export function painkillerHold(u: number) {
  const m = PAINKILLER_MARKS,
    t = clamp01(u) * PAINKILLER_SECONDS;
  const hand: Vec = [0, 0, 0];
  mix(hand, LOW_R, CHEST, span(t, 0.05, m.up));
  const pour = span(t, m.tip, m.tipped) * (1 - span(t, m.lift + 0.02, m.upright));
  mix(hand, hand, POUR, pour);
  mix(hand, hand, LOW_R, span(t, m.stow, m.away));
  const lid = PAINKILLER_LID_OPEN * span(t, m.open, m.opened) * (1 - span(t, m.close, m.closed));
  const atLid: Vec = [hand[0] - 0.07, hand[1] + 0.07, hand[2] + 0.01],
    cup: Vec = [hand[0] - 0.12, hand[1] - 0.07, hand[2] + 0.02];
  const left: Vec = [...LOW_L];
  // To the lid, to the cup, to the mouth, back to the lid, away: each from where the last left it.
  mix(left, left, atLid, span(t, 0.3, m.open - 0.1));
  mix(left, left, cup, span(t, m.opened + 0.14, m.tipped + 0.14));
  mix(left, left, MOUTH, span(t, m.lift, m.mouth));
  mix(left, left, atLid, span(t, m.lower, m.close - 0.1));
  mix(left, left, LOW_L, span(t, m.closed + 0.1, m.away));
  return { hand, roll: 1.7 * pour, lid, left, shown: t > 0.05 && t < m.away };
}

/**
 * The bottle to hold, for a figure (painkillers.glb's "Painkillers" node, or a scene with it): a
 * clone with its base on its origin, and its lid's hinge node to turn (about −X). Null without it.
 */
export function painkillerProp(src: THREE.Object3D) {
  const top = src.name === "Painkillers" ? src : src.getObjectByName("Painkillers");
  if (!top) return null;
  const body = new THREE.Group();
  const copy = top.clone(true);
  copy.position.set(0, 0, 0);
  copy.quaternion.identity();
  body.add(copy);
  return { body, lid: copy.getObjectByName("Lid") ?? null };
}
