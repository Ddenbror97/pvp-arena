import { isCharacterSkinId, type CharacterSkinId } from "./character-skins";
import { isParachuteSkinId, type ParachuteSkinId } from "./parachute-skins";

/**
 * The equipped skin lives on the server (the Locker, locker_equip): the admission request sends
 * nothing and the server signs the equipped, owned skin into the ticket. `?skin=` on the page
 * stays as a testing request (admins may wear any skin; a player only one they own), never a
 * grant. It is not remembered: a Locker change is not overridden by an old browser setting.
 */
export function requestedSkin(): CharacterSkinId | null {
  if (typeof window === "undefined") return null;
  try {
    // Earlier builds remembered the testing request here; the Locker replaces it.
    window.localStorage.removeItem("fps.skin");
    const q = new URLSearchParams(window.location.search).get("skin");
    return isCharacterSkinId(q) ? q : null;
  } catch {
    return null;
  }
}

/** The admission request's skin field: `{ skin }` when one is requested, else nothing. */
export function wantedSkin(): { skin?: CharacterSkinId } {
  const skin = requestedSkin();
  return skin && skin !== "default" ? { skin } : {};
}

/**
 * The battle royale's parachute skin wanted for testing (`?chute=`), like `?skin=`: the server
 * signs the equipped, owned canopy anyway; an admin may try any (parachute-skins.ts).
 */
export function wantedChute(): { chute?: ParachuteSkinId } {
  if (typeof window === "undefined") return {};
  try {
    const q = new URLSearchParams(window.location.search).get("chute");
    return isParachuteSkinId(q) && q !== "default" ? { chute: q } : {};
  } catch {
    return {};
  }
}
