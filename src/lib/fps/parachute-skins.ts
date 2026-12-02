/**
 * Parachute skins (cosmetic only): the battle royale's ram-air canopy in another look, and its
 * smoke trails. One registry for the server's validation (the admission ticket's `chute`), the
 * match's player row (match.ts: the gear field's bits 18–19) and the client's canopies.
 *
 * A skin is the same wing (art/blender/br/build_canopy.mjs --skin <id>: the same shape, the same
 * deploy, steering, dive and landing) with its own textures; gameplay never reads it: glide,
 * descent, steering, deployment, landing, collision, hitboxes and audio are the default's.
 * Smoke is drawn by every client from the canopy it already draws (canopy-smoke.ts): only the
 * skin's code is synced, never a particle.
 *
 * Adding one: build its canopy, add it here (a free code: two bits, 0 = the default) and its
 * cosmetics row and store product (supabase/migrations/*_parachute_skins.sql).
 */
export const PARACHUTE_SKIN_IDS = ["default", "purple_dominion"] as const;
export type ParachuteSkinId = (typeof PARACHUTE_SKIN_IDS)[number];

export type ParachuteSkin = {
  id: ParachuteSkinId;
  /** The BR player row's code (match.ts playerRow, bits 18–19): stable once released. */
  code: number;
  name: string;
  description: string;
  rarity: "common" | "uncommon" | "rare" | "epic" | "legendary";
  /** The canopy GLB (under public/); null: the default canopy. */
  asset: string | null;
  /** Twin trails from the wingtips: a violet core fading to softer edges. */
  smoke: { core: string; edge: string } | null;
  preview: { swatch: readonly string[] };
  /** "dev": admins only (testing); "released": wearable when owned. */
  availability: "dev" | "released" | "retired";
};

export const PARACHUTE_SKINS: Readonly<Record<ParachuteSkinId, ParachuteSkin>> = {
  default: {
    id: "default",
    code: 0,
    name: "Standard Canopy",
    description: "The olive and black ram-air canopy everyone jumps with.",
    rarity: "common",
    asset: null,
    smoke: null,
    preview: { swatch: [] },
    availability: "released",
  },
  purple_dominion: {
    id: "purple_dominion",
    code: 1,
    name: "Purple Dominion",
    description:
      "Own the skies. Descend beneath the signature PVPspinArena canopy, leaving twin trails of violet smoke across the battlefield.",
    rarity: "legendary",
    // Matte black with purple gradients and banding toward the tips, the official PvPspinArena
    // logo across the top, stitched seams, silver piping, a violet glow along the trailing edge;
    // smoke canisters under the wingtips.
    asset: "/fps/br/models/canopy-purple_dominion.glb",
    smoke: { core: "#8a2be2", edge: "#c9a6ff" },
    preview: { swatch: ["#0E0C14", "#7C2BEA", "#B067FF", "#3B1078", "#B9BEC8"] },
    availability: "released",
  },
};

export function isParachuteSkinId(value: unknown): value is ParachuteSkinId {
  return typeof value === "string" && (PARACHUTE_SKIN_IDS as readonly string[]).includes(value);
}

/** Any input → a known skin id; unknown, malformed or retired ids fall back to the default. */
export function parseParachuteSkinId(value: unknown): ParachuteSkinId {
  if (!isParachuteSkinId(value)) return "default";
  return PARACHUTE_SKINS[value].availability === "retired" ? "default" : value;
}

export function parachuteSkinFromCode(code: number): ParachuteSkinId {
  for (const id of PARACHUTE_SKIN_IDS) if (PARACHUTE_SKINS[id].code === code) return id;
  return "default";
}
