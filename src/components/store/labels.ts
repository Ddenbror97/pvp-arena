import type { SkinMode } from "@/lib/fps/character-skins";
import { CHARACTER_SKINS, type CharacterSkinId } from "@/lib/fps/character-skins";
import { PARACHUTE_SKINS, type ParachuteSkinId } from "@/lib/fps/parachute-skins";
import { WEAPON_SKINS, type SkinnableGun, type WeaponSkinId } from "@/lib/fps/weapon-skins";
import type { StoreProduct } from "@/lib/store/api";

/** Store categories, in rail order. A category shows only when it has products. */
export const STORE_CATEGORIES = [
  { id: "character_skin", label: "Character Skins", short: "Skins" },
  { id: "weapon_skin", label: "Weapon Skins", short: "Weapons" },
  { id: "parachute_skin", label: "Parachutes", short: "Parachutes" },
] as const;
export type StoreCategory = (typeof STORE_CATEGORIES)[number]["id"];

export const MODE_LABEL: Record<SkinMode, string> = {
  duel: "1v1 Duel",
  bomb: "5v5 Bomb",
  br: "Battle Royale",
};

export function modesText(modes: readonly SkinMode[]) {
  return modes.map((m) => MODE_LABEL[m]).join(" · ");
}

/** Compact, for cards: "All modes" or "1v1 · BR". */
export function modesShort(modes: readonly SkinMode[]) {
  if (modes.length === 3) return "All modes";
  const short: Record<SkinMode, string> = { duel: "1v1", bomb: "5v5", br: "BR" };
  return modes.map((m) => short[m]).join(" · ");
}

export function rarityLabel(rarity: string) {
  return rarity ? rarity[0]!.toUpperCase() + rarity.slice(1) : "";
}

/** Rarity tag colours (the cosmetic's tier, never a time limit or a discount). */
export function rarityClass(rarity: string) {
  return rarity === "legendary"
    ? "border-amber-300/40 bg-amber-300/10 text-amber-200"
    : rarity === "epic"
      ? "border-fuchsia-300/40 bg-fuchsia-400/10 text-fuchsia-200"
      : "border-sky-300/40 bg-sky-400/10 text-sky-200";
}

/** A skin's accent for glows and borders, from its palette (character-skins.ts). */
export function skinAccent(skin: CharacterSkinId) {
  const swatch = CHARACTER_SKINS[skin]?.preview.swatch ?? [];
  return swatch[2] ?? swatch[0] ?? "#8b35ec";
}

/** A canopy's accent (parachute-skins.ts palette). */
export function chuteAccent(chute: ParachuteSkinId) {
  const swatch = PARACHUTE_SKINS[chute]?.preview.swatch ?? [];
  return swatch[2] ?? swatch[1] ?? "#8b35ec";
}

/** The default outfit's art (Locker). */
export const DEFAULT_ART = "/store/skins/default-card.webp";

/** The gun a weapon skin is for, as players know it. */
export const GUN_LABEL: Record<SkinnableGun, string> = {
  ak47: "AK-47",
  m4: "M4",
  awp: "AWP",
  deagle: "Desert Eagle",
  spas12: "SPAS-12",
  mp5: "MP5",
};

/** A weapon skin's accent for glows (weapon-skins.ts). */
export function weaponAccent(id: WeaponSkinId) {
  return WEAPON_SKINS[id]?.accent ?? "#8b35ec";
}

export function productCategory(p: StoreProduct): StoreCategory {
  return p.kind;
}
