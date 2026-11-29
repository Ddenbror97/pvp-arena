/**
 * Taking Painkillers, as it sounds (owner, 2026-11-29). No animation (owner, 2026-11-29: "remove
 * the animation of the painkillers, no need to use the character use it"): the gun stays in the
 * hands as with a bandage or a medkit, and the use is the HUD's progress and these sounds, at
 * shares of the item's use time (items.ts `useMs`, 5 s): yours unplaced, a nearby player's
 * placed at them (br-audio.ts painkiller, painkiller-audio.ts).
 */
export type PainkillerCue = "out" | "cap" | "rattle" | "pour" | "swallow" | "away";
export const PAINKILLER_CUES: ReadonlyArray<[number, PainkillerCue]> = [
  [0.02, "out"],
  [0.16, "cap"],
  [0.27, "rattle"],
  [0.47, "pour"],
  [0.56, "swallow"],
  [0.8, "cap"],
  [0.93, "away"],
];
