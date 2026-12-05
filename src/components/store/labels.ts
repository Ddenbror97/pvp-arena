import type { SkinMode } from "@/lib/fps/character-skins";
import { CHARACTER_SKINS, type CharacterSkinId } from "@/lib/fps/character-skins";
import { PARACHUTE_SKINS, type ParachuteSkinId } from "@/lib/fps/parachute-skins";
import { BACKPACK_SKINS, type BackpackSkinId } from "@/lib/fps/backpack-skins";
import { WEAPON_SKINS, type SkinnableGun, type WeaponSkinId } from "@/lib/fps/weapon-skins";
import type {
  BackpackProduct,
  ParachuteProduct,
  StoreProduct,
  WeaponSkinProduct,
} from "@/lib/store/api";

/** Anything the Store sells. */
export type AnyProduct = StoreProduct | ParachuteProduct | WeaponSkinProduct | BackpackProduct;

/** Store categories, in rail order. A category shows only when it has products. */
export const STORE_CATEGORIES = [
  { id: "character_skin", label: "Characters", short: "Characters" },
  { id: "weapon_skin", label: "Weapons", short: "Weapons" },
  { id: "parachute_skin", label: "Parachutes", short: "Parachutes" },
  { id: "backpack_skin", label: "Backpacks", short: "Backpacks" },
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

/** A backpack skin's accent (backpack-skins.ts palette). */
export function packAccent(pack: BackpackSkinId) {
  const swatch = BACKPACK_SKINS[pack]?.preview.swatch ?? [];
  return swatch[3] ?? swatch[2] ?? "#8b35ec";
}

/** The Store's line for a backpack skin: one purchase, every pack level. */
export const BACKPACK_TAGLINE = "One skin. All three backpack levels.";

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
  hunting: "Hunting Rifle",
  karambit: "Karambit",
};

/** A weapon skin's accent for glows (weapon-skins.ts). */
export function weaponAccent(id: WeaponSkinId) {
  return WEAPON_SKINS[id]?.accent ?? "#8b35ec";
}

export function productCategory(p: StoreProduct): StoreCategory {
  return p.kind;
}

/** The glow behind an item's art: its own palette colour. */
export function itemAccent(p: AnyProduct) {
  return p.kind === "character_skin"
    ? skinAccent(p.skin)
    : p.kind === "parachute_skin"
      ? chuteAccent(p.chute)
      : p.kind === "backpack_skin"
        ? packAccent(p.pack)
        : weaponAccent(p.weaponSkin);
}

/** What the item is, in a few words: "Character · All modes", "AK-47", "Parachute · BR". */
export function itemSubtitle(p: AnyProduct) {
  if (p.kind === "weapon_skin") return `${GUN_LABEL[p.gun]} · ${modesShort(p.modes)}`;
  if (p.kind === "parachute_skin") return "Parachute · Battle Royale";
  if (p.kind === "backpack_skin") return "Backpack · Levels 1–3 · BR";
  return `Character · ${modesShort(p.modes)}`;
}

/** "AK-47 | Rainbow Overdrive" reads as "Rainbow Overdrive" (the gun is in the subtitle). */
export function displayName(p: { kind: string; name: string }) {
  return p.kind === "weapon_skin" ? (p.name.split("|").pop()?.trim() ?? p.name) : p.name;
}
