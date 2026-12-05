import {
  isCharacterSkinId,
  skinForMode,
  type CharacterSkinId,
  type SkinMode,
} from "./character-skins";
import { WEAPON_SKINS, isWeaponSkinId, type SkinnableGun, type WeaponSkinId } from "./weapon-skins";
import { isParachuteSkinId, parseParachuteSkinId, type ParachuteSkinId } from "./parachute-skins";
import { isBackpackSkinId, parseBackpackSkinId, type BackpackSkinId } from "./backpack-skins";

type Rpc = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: unknown }>;
};

/**
 * The character skin a player may wear in this match (server side, before the admission ticket
 * is signed): fps_character_skin answers from the database, as the caller (auth.uid()): the skin
 * they asked for if they own it (or, for testing, if they are an admin), else the skin they have
 * equipped in the Locker and own, else none; only a skin enabled for this mode. Any failure (the function not yet migrated, a timeout) is the
 * default: a cosmetic never stops a player joining.
 */
export async function resolveCharacterSkin(
  supabase: unknown,
  requested: unknown,
  mode: SkinMode,
): Promise<CharacterSkinId> {
  try {
    const want = isCharacterSkinId(requested) && requested !== "default" ? requested : null;
    const { data, error } = await (supabase as Rpc).rpc("fps_character_skin", {
      p_requested: want,
      p_mode: mode,
    });
    if (error) return "default";
    return skinForMode(data, mode);
  } catch {
    return "default";
  }
}

/** The ticket claim for a resolved skin (nothing for the default). */
export const skinClaim = (skin: CharacterSkinId) => (skin === "default" ? {} : { skin });

export type WeaponSkinClaim = Partial<Record<SkinnableGun, WeaponSkinId>>;

/**
 * The weapon skins a player's guns carry in this match (server side, before signing): per gun,
 * fps_weapon_skins answers as the caller: a requested skin they own (or, for testing, any if
 * they are an admin), else the one they equipped and own. Any failure is no skins: a cosmetic
 * never stops a player joining.
 */
export async function resolveWeaponSkins(
  supabase: unknown,
  requested: unknown,
): Promise<WeaponSkinClaim> {
  try {
    const want = Array.isArray(requested) ? requested.filter(isWeaponSkinId).slice(0, 8) : [];
    const { data, error } = await (supabase as Rpc).rpc("fps_weapon_skins", {
      p_requested: want.length ? want : null,
    });
    if (error) return {};
    return sanitizeWeaponSkins(data);
  } catch {
    return {};
  }
}

/** Keep only known skins on the gun they are for (also the ticket's check). */
export function sanitizeWeaponSkins(value: unknown): WeaponSkinClaim {
  const out: WeaponSkinClaim = {};
  if (!value || typeof value !== "object") return out;
  for (const [gun, id] of Object.entries(value as Record<string, unknown>))
    if (isWeaponSkinId(id) && WEAPON_SKINS[id].gun === gun) out[gun as SkinnableGun] = id;
  return out;
}

/** The ticket claim for resolved weapon skins (nothing when there are none). */
export const weaponSkinClaim = (skins: WeaponSkinClaim) =>
  Object.keys(skins).length ? { wskins: skins } : {};

/**
 * The parachute skin a player may fly in this battle royale match (server side, before the
 * ticket is signed): fps_parachute_skin answers from the database as the caller, like
 * fps_character_skin (the requested canopy if owned, or any for an admin testing; else the
 * equipped, owned one; else none). Any failure is the default: a cosmetic never stops a player
 * joining.
 */
export async function resolveParachuteSkin(
  supabase: unknown,
  requested: unknown,
): Promise<ParachuteSkinId> {
  try {
    const want = isParachuteSkinId(requested) && requested !== "default" ? requested : null;
    const { data, error } = await (supabase as Rpc).rpc("fps_parachute_skin", {
      p_requested: want,
    });
    if (error) return "default";
    return parseParachuteSkinId(data);
  } catch {
    return "default";
  }
}

/** The ticket claim for a resolved parachute skin (nothing for the default). */
export const chuteClaim = (chute: ParachuteSkinId) => (chute === "default" ? {} : { chute });

/**
 * The backpack skin a player wears in this battle royale match (server side, before the ticket
 * is signed): fps_backpack_skin answers from the database as the caller, like
 * fps_parachute_skin (the requested skin if owned, or any for an admin testing; else the
 * equipped, owned one; else none). One skin covers all three pack levels. Any failure is the
 * default: a cosmetic never stops a player joining.
 */
export async function resolveBackpackSkin(
  supabase: unknown,
  requested: unknown,
): Promise<BackpackSkinId> {
  try {
    const want = isBackpackSkinId(requested) && requested !== "default" ? requested : null;
    const { data, error } = await (supabase as Rpc).rpc("fps_backpack_skin", {
      p_requested: want,
    });
    if (error) return "default";
    return parseBackpackSkinId(data);
  } catch {
    return "default";
  }
}

/** The ticket claim for a resolved backpack skin (nothing for the default). */
export const packClaim = (pack: BackpackSkinId) => (pack === "default" ? {} : { pack });
