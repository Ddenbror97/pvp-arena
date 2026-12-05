/**
 * Backpack skins (cosmetic only, 2026-12-05): the battle royale's worn backpack in another
 * look. One registry for the server's validation (the admission ticket's `pack`), the match's
 * player row (match.ts: the gear field's bits 20–21) and the client's packs.
 *
 * A skin is a look, not a backpack: the level a player has looted decides the model (level 1, 2
 * or 3: its shape, size and capacity, inventory.ts), the skin only how that model is drawn. So
 * one skin covers all three levels (owner's brief: "One skin. All three backpack levels."), each
 * level with its own composition and scale (backpack-skin-material.ts LEVEL_LOOK). Gameplay never
 * reads it: capacity, weight, movement, hitboxes, visibility and the ground loot are unchanged
 * (a pack on the ground is drawn as everyone's).
 *
 * The look is drawn on the client by a material over the existing models (no new geometry): the
 * animation runs on the client's own clock; only the skin's code is synced.
 *
 * Adding one: its look in backpack-skin-material.ts, an entry here (a free code: two bits, 0 =
 * the default) and its cosmetics row and store product (supabase/migrations/*_backpack_skins.sql).
 */
export const BACKPACK_SKIN_IDS = [
  "default",
  "molten_core",
  "cosmic_infinity",
  "rgb_hyperdrive",
] as const;
export type BackpackSkinId = (typeof BACKPACK_SKIN_IDS)[number];
/** The looks the material draws (backpack-skin-material.ts). */
export type BackpackSkinLook = "molten" | "galaxy" | "rgb";

export type BackpackSkin = {
  id: BackpackSkinId;
  /** The BR player row's code (match.ts playerRow, bits 20–21): stable once released. */
  code: number;
  name: string;
  description: string;
  rarity: "common" | "uncommon" | "rare" | "epic" | "legendary" | "mythic";
  collection: string | null;
  /** null: the pack as modelled (the default). */
  look: BackpackSkinLook | null;
  preview: { swatch: readonly string[] };
  /** "dev": admins only (testing); "released": wearable when owned. */
  availability: "dev" | "released" | "retired";
};

export const BACKPACK_SKINS: Readonly<Record<BackpackSkinId, BackpackSkin>> = {
  default: {
    id: "default",
    code: 0,
    name: "Standard Pack",
    description: "The field backpack as issued, in its own canvas and webbing.",
    rarity: "common",
    collection: null,
    look: null,
    preview: { swatch: [] },
    availability: "released",
  },
  molten_core: {
    id: "molten_core",
    code: 1,
    name: "Molten Core",
    description:
      "Cracked obsidian over a living core: molten lava creeps through its channels, heating and cooling as you move.",
    rarity: "mythic",
    collection: "Elemental Energy",
    look: "molten",
    preview: { swatch: ["#0B0907", "#2A2522", "#7A0E06", "#FF5A0A", "#FFC83D"] },
    availability: "released",
  },
  cosmic_infinity: {
    id: "cosmic_infinity",
    code: 2,
    name: "Cosmic Infinity",
    description:
      "A living universe on your back: drifting nebulae, a slowly turning spiral galaxy and deep starfields in violet, magenta and cyan.",
    rarity: "mythic",
    collection: "Elemental Energy",
    look: "galaxy",
    preview: { swatch: ["#070818", "#3A0E8C", "#8B2BE8", "#E63AC8", "#3AD6FF"] },
    availability: "released",
  },
  rgb_hyperdrive: {
    id: "rgb_hyperdrive",
    code: 3,
    name: "RGB Hyperdrive",
    description:
      "Liquid rainbow chrome: full-spectrum waves flow across every panel and strap, shifting with the light.",
    rarity: "mythic",
    collection: "Elemental Energy",
    look: "rgb",
    preview: { swatch: ["#FF2A2A", "#FFC21A", "#2AF06A", "#1AB8FF", "#B02CFF"] },
    availability: "released",
  },
};

/** The store's and the database's ids (cosmetics.metadata.skin): the brief's internal names. */
export const BACKPACK_SKIN_PRODUCT: Readonly<Record<Exclude<BackpackSkinId, "default">, string>> =
  {
    molten_core: "molten_core_backpack",
    cosmic_infinity: "cosmic_infinity_backpack",
    rgb_hyperdrive: "rgb_hyperdrive_backpack",
  };

export function isBackpackSkinId(value: unknown): value is BackpackSkinId {
  return typeof value === "string" && (BACKPACK_SKIN_IDS as readonly string[]).includes(value);
}

/** Any input → a known skin id; unknown, malformed or retired ids fall back to the default. */
export function parseBackpackSkinId(value: unknown): BackpackSkinId {
  if (!isBackpackSkinId(value)) return "default";
  return BACKPACK_SKINS[value].availability === "retired" ? "default" : value;
}

export function backpackSkinFromCode(code: number): BackpackSkinId {
  for (const id of BACKPACK_SKIN_IDS) if (BACKPACK_SKINS[id].code === code) return id;
  return "default";
}

/**
 * The BR player row's gear field (match.ts playerRow): the backpack skin's code at bits 26–27
 * (× BR_PACK_SKIN_UNIT), beside the worn levels (bits 0–5: the pack's level at bits 4–5).
 */
export const BR_PACK_SKIN_UNIT = 67108864;
/** The backpack skin a gear field carries (match.ts playerRow; the client's own figure too). */
export function packSkinOfGear(gear: number | undefined): BackpackSkinId {
  return backpackSkinFromCode(Math.floor((gear ?? 0) / BR_PACK_SKIN_UNIT) & 3);
}
/** A gear field with a backpack skin's bits set (the levels and every other bit kept). */
export function withPackSkin(gear: number, skin: BackpackSkinId): number {
  const old = Math.floor(gear / BR_PACK_SKIN_UNIT) & 3;
  return gear - old * BR_PACK_SKIN_UNIT + (BACKPACK_SKINS[skin]?.code ?? 0) * BR_PACK_SKIN_UNIT;
}
