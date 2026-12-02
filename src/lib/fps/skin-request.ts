import { isCharacterSkinId, type CharacterSkinId } from "./character-skins";
import { isWeaponSkinId, type WeaponSkinId } from "./weapon-skins";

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

/**
 * The admission request's cosmetic fields: `{ skin }` when a character skin is wanted and
 * `{ wskins }` when weapon skins are (requestedWeaponSkins below), else nothing.
 */
export function wantedSkin(): { skin?: CharacterSkinId; wskins?: WeaponSkinId[] } {
  const skin = requestedSkin();
  return { ...(skin && skin !== "default" ? { skin } : {}), ...wantedWeaponSkins() };
}

/**
 * Weapon skins, the same development mechanism: `?wskin=ak47_rainbow_overdrive,m4_galaxy_rift`
 * (empty to clear) or localStorage "fps.wskins". A request only: the server signs a skin into the
 * ticket only for its owner or an admin (fps_weapon_skins).
 */
export function requestedWeaponSkins(): WeaponSkinId[] {
  if (typeof window === "undefined") return [];
  try {
    const q = new URLSearchParams(window.location.search).get("wskin");
    if (q !== null) {
      const ids = q.split(",").filter(isWeaponSkinId);
      if (ids.length) window.localStorage.setItem("fps.wskins", ids.join(","));
      else window.localStorage.removeItem("fps.wskins");
    }
    return (window.localStorage.getItem("fps.wskins") ?? "")
      .split(",")
      .filter(isWeaponSkinId)
      .slice(0, 4);
  } catch {
    return [];
  }
}

/** The admission request's weapon skin field: `{ wskins }` when any are wanted, else nothing. */
export function wantedWeaponSkins(): { wskins?: WeaponSkinId[] } {
  const wskins = requestedWeaponSkins();
  return wskins.length ? { wskins } : {};
}
