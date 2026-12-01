import { isCharacterSkinId, type CharacterSkinId } from "./character-skins";

/**
 * Development equipping (owner: "an authorized development mechanism"): the wanted skin is read
 * from `?skin=` or localStorage "fps.skin" and sent with the admission request; the server wears
 * it only for an admin or an owner (fps_character_skin), so this is a request, never a grant.
 */
export function requestedSkin(): CharacterSkinId | null {
  if (typeof window === "undefined") return null;
  try {
    const q = new URLSearchParams(window.location.search).get("skin");
    if (q !== null) {
      if (isCharacterSkinId(q)) window.localStorage.setItem("fps.skin", q);
      else window.localStorage.removeItem("fps.skin");
    }
    const v = window.localStorage.getItem("fps.skin");
    return isCharacterSkinId(v) ? v : null;
  } catch {
    return null;
  }
}

/** The admission request's skin field: `{ skin }` when one is wanted, else nothing. */
export function wantedSkin(): { skin?: CharacterSkinId } {
  const skin = requestedSkin();
  return skin && skin !== "default" ? { skin } : {};
}
