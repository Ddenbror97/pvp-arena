import * as THREE from "three";
import { GRENADES } from "../grenades/rules";
import type { GrenadeView } from "../grenades/grenade-timeline";

/**
 * Taking Painkillers, as the hands show it (owner, 2026-11-29: "lower the weapon, bring the bottle
 * into view, open the cap, pills to the mouth, close and put it away, the weapon back"), over the
 * item's use time (items.ts `useMs`, 5 s; the Field Medic perk shortens it and the steps with it).
 * Pure: the same timeline drives the first-person hands (the grenade arms holding the bottle in
 * the smoke grenade's cylinder grip, the cap on the pin the left hand pulls: br-viewmodel.ts),
 * other players' characters (authored-character.ts `prop`) and the sounds (PAINKILLER_CUES).
 *
 * Steps, as shares of the whole (`u` 0–1):
 *   0.00–0.10  the bottle comes up (the grenade arms' draw);
 *   0.10–0.30  the left hand twists the cap off (the pin pull);
 *   0.30–0.44  up to the mouth;
 *   0.44–0.58  tipped, the pills taken, swallowed;
 *   0.58–0.70  back down in front of the chest;
 *   0.70–0.88  the cap back on (the pin pull backwards);
 *   0.88–1.00  away (the draw backwards); the gun comes back with its own draw.
 */
export const PAINKILLER_STEPS = {
  up: 0.1,
  capOff: 0.3,
  raise: 0.44,
  swallow: 0.58,
  lower: 0.7,
  capOn: 0.88,
} as const;

/** Sound cues at shares of the use (br-audio.ts painkiller sounds). */
export const PAINKILLER_CUES: ReadonlyArray<[number, PainkillerCue]> = [
  [0.02, "out"],
  [0.16, "cap"],
  [0.27, "rattle"],
  [0.47, "pour"],
  [0.56, "swallow"],
  [0.8, "cap"],
  [0.93, "away"],
];
export type PainkillerCue = "out" | "cap" | "rattle" | "pour" | "swallow" | "away";

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => {
  const k = clamp01(v);
  return k * k * (3 - 2 * k);
};
const span = (u: number, a: number, b: number) => clamp01((u - a) / (b - a));

/**
 * The grenade arms' view at share `u` of a use lasting `ms`, and how far the hands are lifted
 * to the mouth (`mouth` 0–1, eased) and tipped there (`tip` 0–1). `pinSeconds`: the arms'
 * pin pull length (their metadata).
 */
export function painkillerView(
  u: number,
  ms: number,
  pinSeconds: number,
): { view: GrenadeView; mouth: number; tip: number; lowered: number } {
  const s = PAINKILLER_STEPS;
  const equip = GRENADES.equipMs / 1000;
  // The draw takes its own time at most (a shortened use runs it faster, never slower).
  const upU = Math.min(s.up, (equip * 1000) / ms);
  // (The pull stops short of the clip's end, where the wind-up for a throw begins.)
  const pinPull = (k: number) => Math.max(0, pinSeconds - 0.02) * clamp01(k);
  const hold = (k: number): GrenadeView => ({
    kind: "hold",
    type: "smoke",
    t: pinPull(k),
    throw: "over",
  });
  let view: GrenadeView;
  if (u < s.up)
    view = { kind: "equip", type: "smoke", t: equip * Math.min(1, u / Math.max(1e-6, upU)) };
  else if (u < s.capOff) view = hold(span(u, s.up, s.capOff));
  else if (u < s.lower) view = hold(1);
  else if (u < s.capOn) view = hold(1 - span(u, s.lower, s.capOn));
  else view = { kind: "equip", type: "smoke", t: equip * (1 - span(u, s.capOn, 1)) };
  const mouth =
    u < s.raise ? ease(span(u, s.capOff, s.raise)) : 1 - ease(span(u, s.swallow, s.lower));
  const tip = u < s.swallow ? ease(span(u, s.raise, s.raise + 0.06)) : mouth;
  // Into view at the start, out of it at the end (the draw's own move, a little more).
  const lowered = 1 - ease(span(u, 0, s.up)) + ease(span(u, s.capOn + 0.04, 1));
  return { view, mouth, tip, lowered };
}

/**
 * Where another player's right hand holds the bottle at share `u` (character space, feet at
 * the origin, facing −z, standing), its tilt (radians, the top towards the face), the left
 * hand's place (at the cap while it comes off and goes back on, else low in front), and whether
 * the cap is off. Crouching lowers it all (the caller subtracts its crouch offset).
 */
export function painkillerHold(u: number) {
  const s = PAINKILLER_STEPS;
  const carry: Vec = [0.17, 1.02, -0.22],
    chest: Vec = [0.07, 1.24, -0.27],
    mouth: Vec = [0.03, 1.5, -0.13];
  const hand: Vec = [0, 0, 0];
  if (u < s.up) mix(hand, [0.2, 0.85, -0.1], carry, ease(u / s.up));
  else if (u < s.capOff) mix(hand, carry, chest, ease(span(u, s.up, s.up + 0.08)));
  else if (u < s.raise) mix(hand, chest, mouth, ease(span(u, s.capOff, s.raise)));
  else if (u < s.swallow) mix(hand, mouth, mouth, 0);
  else if (u < s.lower) mix(hand, mouth, chest, ease(span(u, s.swallow, s.lower)));
  else if (u < s.capOn) mix(hand, chest, chest, 0);
  else mix(hand, chest, [0.2, 0.85, -0.1], ease(span(u, s.capOn, 1)));
  const tilt =
    u < s.raise
      ? 0
      : u < s.swallow
        ? 1.1 * ease(span(u, s.raise, s.raise + 0.06))
        : 1.1 * (1 - ease(span(u, s.swallow, s.lower)));
  const capping = (u >= s.up && u < s.capOff) || (u >= s.lower && u < s.capOn);
  const left: Vec = capping
    ? [hand[0] - 0.02, hand[1] + 0.11, hand[2] - 0.02]
    : [-0.16, 0.98, -0.22];
  const capOff =
    (u >= s.up + (s.capOff - s.up) * 0.6 && u < s.lower + (s.capOn - s.lower) * 0.4) || false;
  return { hand, tilt, left, capOff, shown: u > 0.01 && u < 0.99 };
}
type Vec = [number, number, number];
function mix(out: Vec, a: Vec, b: Vec, k: number) {
  out[0] = a[0] + (b[0] - a[0]) * k;
  out[1] = a[1] + (b[1] - a[1]) * k;
  out[2] = a[2] + (b[2] - a[2]) * k;
}

/**
 * The bottle and its cap apart, to hold (painkillers.glb's "Painkillers" node, or a scene with
 * it): `body` with its base on its origin, `cap` with its own base on its origin and its height
 * on the bottle in `userData.capY` (the node's extras `cap`). The meshes' own offsets are kept
 * (the packed file moves each mesh's centre into its node). Clones; null without the nodes.
 */
export function painkillerProp(src: THREE.Object3D) {
  const top = src.name === "Painkillers" ? src : src.getObjectByName("Painkillers");
  const bottle = top?.getObjectByName("Bottle"),
    cap = top?.getObjectByName("Cap");
  if (!top || !bottle || !cap) return null;
  const capAt = (top.userData["cap"] as number[] | undefined) ?? [0, 0.083, 0];
  const body = new THREE.Group();
  body.add(bottle.clone(true));
  const c = cap.clone(true);
  c.position.x -= capAt[0]!;
  c.position.y -= capAt[1]!;
  c.position.z -= capAt[2]!;
  const capGroup = new THREE.Group();
  capGroup.add(c);
  capGroup.userData["capY"] = capAt[1]!;
  return { body, cap: capGroup };
}
