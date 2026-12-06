/**
 * The SPAS-12 shell-by-shell reload's timing (no three.js): the clip's parts and where a server
 * stage puts the clip. The poses are in spas12-animation.ts; this half is shared with the audio
 * and the HUD, which load before (and on the server, without) the renderer.
 */

/** The clip's three parts (fractions of the clip; the server's stage times map onto them). */
export const SPAS12_RELOAD = {
  /** The start ends and the first shell's pass begins. */
  insertFrom: 0.3,
  /** A pass ends: another one starts over at `insertFrom`, or the end plays on to 1. */
  insertTo: 0.65,
  /** Where in a pass the shell's rim snaps past the shell stop (the click). */
  seatAt: 0.6,
  /** Where in the end part an open bolt runs home (empty reload). */
  boltHomeAt: 0.3,
} as const;

const { insertFrom: A, insertTo: B } = SPAS12_RELOAD;

/**
 * The clip time of a shell-by-shell reload: `stage` 0 the start, 1 a shell going in, 2 the end
 * (br/combat.ts), each `progress` 0 → 1 of its own length.
 */
export function spas12ClipTime(stage: 0 | 1 | 2, progress: number) {
  const k = Math.min(1, Math.max(0, progress));
  const t = stage === 0 ? A * k : stage === 1 ? A + (B - A) * k : B + (1 - B) * k;
  // Strictly inside the clip: 0 and 1 are the viewmodel's "not reloading".
  return Math.min(0.9999, Math.max(1e-4, t));
}
