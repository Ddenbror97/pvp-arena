/**
 * Weapon skins (cosmetic only, 2026-12-01): one registry for every mode (1v1 duel, 5v5 Bomb
 * Defusal, battle royale), the server's validation and the client's look.
 *
 * A skin is a set of textures baked by art/blender/weapon-skins (build_skins.py) for one gun's
 * existing models: the same meshes, bones, animations and attachment sockets, drawn with a
 * different material through an extra UV set (the runtime UV sidecar). Skins never change a
 * gun's damage, recoil, spread, sounds, muzzle flash, tracers, timing, hitboxes or anything
 * that hides or reveals a player.
 *
 * A skin belongs to the gun, not the hand holding it (owner, 2026-12-01: "players should be able
 * to pick up other players weapon skins like csgo and warzone"): a dropped skinned gun keeps its
 * skin on the ground and in whoever picks it up.
 *
 * Adding a skin: bake it (art/blender/weapon-skins/README.md), add an entry here and its row in
 * the cosmetics table (supabase/migrations/*_fps_weapon_skins.sql), nothing else.
 */
export const WEAPON_SKIN_IDS = ["ak47_rainbow_overdrive", "m4_galaxy_rift"] as const;
export type WeaponSkinId = (typeof WEAPON_SKIN_IDS)[number];
/** The guns that can carry a skin, by the weapon ids the match code uses. */
export type SkinnableGun = "ak47" | "m4";
export type WeaponSkinLook = "rainbow" | "galaxy";

export type WeaponSkin = {
  id: WeaponSkinId;
  /** Network code (u8): stable once released, 0 = no skin. */
  code: number;
  gun: SkinnableGun;
  name: string;
  description: string;
  rarity: "rare" | "epic" | "legendary";
  look: WeaponSkinLook;
  /** File stem under /fps/models/weapon-skins/ for the textures. */
  textures: string;
  /**
   * Meshes the skin takes off the gun unless an attachment needs them (the M4's built-in
   * suppressor, owner 2026-12-01: shown again only with the battle royale Silencer fitted).
   */
  hides: readonly string[];
  /** "dev": admins only (testing); "released": usable when owned. */
  availability: "dev" | "released" | "retired";
  collection?: string;
};

export const WEAPON_SKINS: Readonly<Record<WeaponSkinId, WeaponSkin>> = {
  ak47_rainbow_overdrive: {
    id: "ak47_rainbow_overdrive",
    code: 1,
    gun: "ak47",
    name: "AK-47 | Rainbow Overdrive",
    description: "A deep-space nebula over the whole rifle, its clouds cycling through one rainbow.",
    rarity: "legendary",
    look: "rainbow",
    textures: "ak47-rainbow-overdrive",
    hides: [],
    availability: "dev",
    collection: "launch",
  },
  m4_galaxy_rift: {
    id: "m4_galaxy_rift",
    code: 2,
    gun: "m4",
    name: "M4 | Galaxy Rift",
    description: "Violet and blue nebulae, drifting star fields and a spiral galaxy on the magazine.",
    rarity: "legendary",
    look: "galaxy",
    textures: "m4a1-galaxy-rift",
    hides: ["Silencer__low001_Silencer001_0001", "Silencer__low001_Silencer001_0001_1"],
    availability: "dev",
    collection: "launch",
  },
};

/** Gun model files the skins have UV sidecars for (the runtime's file key). */
export const SKIN_MODEL_FILES = {
  ak47: { firstPerson: "ak47-authored", world: "ak47-world" },
  m4: { firstPerson: "m4a1-authored", world: "m4a1-world" },
} as const satisfies Record<SkinnableGun, { firstPerson: string; world: string }>;

export const isWeaponSkinId = (v: unknown): v is WeaponSkinId =>
  typeof v === "string" && (WEAPON_SKIN_IDS as readonly string[]).includes(v);

const BY_CODE = new Map(Object.values(WEAPON_SKINS).map((s) => [s.code, s]));
/** The skin for a network code; null for 0 and for codes this build does not know. */
export const weaponSkinByCode = (code: number): WeaponSkin | null => BY_CODE.get(code) ?? null;
export const weaponSkinCode = (id: WeaponSkinId | null | undefined) =>
  id ? WEAPON_SKINS[id].code : 0;

/** The skin a player equipped for one gun, if it is for that gun (anything else: none). */
export function skinForGun(
  equipped: Partial<Record<SkinnableGun, WeaponSkinId>> | null | undefined,
  gun: string,
): WeaponSkinId | null {
  const id = equipped?.[gun as SkinnableGun];
  return id && WEAPON_SKINS[id]?.gun === gun ? id : null;
}
