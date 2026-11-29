/**
 * The battle royale's stance keys (owner, 2026-11-29: "so player no need to hold down the keybind
 * to crouch/crawl", then "use seperate keybind for crawl ex Z and crouch C no double click on
 * C"; "for 1v1/5v5 only crouch and need to be hold down to crouch"). Each is pressed, not held,
 * and the stance stays:
 *
 *   Crouch (C)   on the feet: crouch      crouching: up       lying: up to a crouch
 *   Prone (Z)    on the feet or crouching: lie down           lying: up onto the feet
 *
 * Jump gets up from either, and a sprint gets up from a crouch. This is only what the player
 * asks for: the room decides whether the body may lie down or stand (movement.ts), from the same
 * `crouch` and `prone` inputs as a held key. 1v1 and 5v5 are not touched: their crouch is held.
 */
export type StanceKeys = {
  /** Asked to crouch. */
  crouch: boolean;
  /** Asked to lie down. */
  prone: boolean;
};

export const newStanceKeys = (): StanceKeys => ({ crouch: false, prone: false });

/** Crouch pressed: down to a crouch or up from one; lying, up to a crouch. */
export function crouchPressed(k: StanceKeys) {
  k.crouch = k.prone || !k.crouch;
  k.prone = false;
}

/** Prone pressed: down, or up onto the feet. `canLie`: the body may lie down where it is. */
export function pronePressed(k: StanceKeys, canLie: boolean) {
  if (k.prone) k.prone = false;
  else if (canLie) k.prone = true;
  else return;
  k.crouch = false;
}

/** Up onto the feet (a jump, leaving the ground, a seat, death). */
export function stanceCleared(k: StanceKeys) {
  k.crouch = k.prone = false;
}
