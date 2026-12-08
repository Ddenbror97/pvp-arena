/**
 * The hit marker's pop (owner, 2026-12-08: "the hit marker should move/bounce out/in", as
 * Warzone's): the four strokes appear pushed out, snap in past their place, settle, then drift
 * a little outwards as they fade. A new hit starts it over, so a burst reads as a pulse per hit.
 *
 * The strokes are the marker's four <i> (duel.css .duel-hit-marker / br.css .br-hitmark), each
 * on its diagonal (45, 135, 225, 315 degrees) and pushed out from the centre by the spread.
 */
const TURNS = [45, 135, 225, 315];

/** Spread (px from the centre to each stroke's middle) over the pop, and when (0..1). */
const POP = [
  { at: 0, spread: 16 },
  { at: 0.16, spread: 8.5 },
  { at: 0.32, spread: 11 },
  { at: 0.46, spread: 10.5 },
  { at: 1, spread: 12.5 },
];

export const HIT_MARKER_MS = 260;

/** Play the pop on `marker` (its strokes and its fade); `scale` widens it (a kill: 1.25). */
export function popHitMarker(marker: HTMLElement | null | undefined, scale = 1) {
  if (!marker) return;
  marker.getAnimations({ subtree: true }).forEach((a) => a.cancel());
  marker.animate([{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }], {
    duration: HIT_MARKER_MS,
    fill: "forwards",
  });
  marker.querySelectorAll<HTMLElement>(":scope > i").forEach((stroke, k) => {
    const turn = TURNS[k % 4];
    stroke.animate(
      POP.map((p) => ({
        offset: p.at,
        transform: `rotate(${turn}deg) translateY(${-p.spread * scale}px)`,
      })),
      { duration: HIT_MARKER_MS, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)", fill: "forwards" },
    );
  });
}
