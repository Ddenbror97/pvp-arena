import { isCharacterSkinId, type CharacterSkinId } from "./character-skins";
import { isWeaponSkinId, type WeaponSkinId } from "./weapon-skins";
import { isParachuteSkinId, type ParachuteSkinId } from "./parachute-skins";
import { isBackpackSkinId, type BackpackSkinId } from "./backpack-skins";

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
      .slice(0, 8);
  } catch {
    return [];
  }
}

/** The admission request's weapon skin field: `{ wskins }` when any are wanted, else nothing. */
export function wantedWeaponSkins(): { wskins?: WeaponSkinId[] } {
  const wskins = requestedWeaponSkins();
  return wskins.length ? { wskins } : {};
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

/**
 * The battle royale's backpack skin wanted for testing (`?pack=`), like `?chute=`: the server
 * signs the equipped, owned skin anyway; an admin may try any (backpack-skins.ts).
 */
export function wantedPack(): { pack?: BackpackSkinId } {
  if (typeof window === "undefined") return {};
  try {
    const q = new URLSearchParams(window.location.search).get("pack");
    return isBackpackSkinId(q) && q !== "default" ? { pack: q } : {};
  } catch {
    return {};
  }
}
