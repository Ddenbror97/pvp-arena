import type { PainkillerCue } from "./painkiller-anim";

/**
 * Painkiller sounds: the owner's recording only (2026-11-30: "only use the MP4 file sound for
 * the pain killers, remove the sound you have generated like beeps"). The recording ("Pills
 * shake in a bottle sound effect", ATTRIBUTION.md) is cut into the shakes that tip the
 * capsules out (`rattle`) and one knock as the bottle comes up (`shake`): br-audio.ts FILES
 * "pk-rattle" and "pk-shake". The other moments of the use (the bottle out, the lid, the
 * capsules in the palm, the swallow, the bottle away) make no sound of their own any more:
 * from 2026-11-29 they were synthesised here, and read as beeps and clicks.
 *
 * Others hear a nearby player taking them, quietly (PAINKILLER_RANGE_M).
 */
export const PAINKILLER_RANGE_M = 14;

/** The cues that have a recording; the rest of the timeline (painkiller-anim.ts) is silent. */
export const PAINKILLER_RECORDED: ReadonlySet<PainkillerCue> = new Set(["shake", "rattle"]);
