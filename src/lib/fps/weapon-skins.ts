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
export const WEAPON_SKIN_IDS = [
  "ak47_rainbow_overdrive",
  "m4_galaxy_rift",
  "awp_chroma_venom",
  "deagle_holo_fade",
  "spas12_cosmic_marble",
  "mp5_crystal_chrome",
] as const;
export type WeaponSkinId = (typeof WEAPON_SKIN_IDS)[number];
/** The guns that can carry a skin, by the weapon ids the match code uses. */
export const SKINNABLE_GUNS = ["ak47", "m4", "awp", "deagle", "spas12", "mp5"] as const;
export type SkinnableGun = (typeof SKINNABLE_GUNS)[number];
/**
 * rainbow: the colour is a hue flowing down the gun; galaxy: self-lit nebula / marble with
 * depth stars; iridescent: chrome whose sheen changes with the view angle; crystal: chrome
 * with glowing crystal inlays.
 */
export type WeaponSkinLook = "rainbow" | "galaxy" | "iridescent" | "crystal";
type Rgb = readonly [number, number, number];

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
  /** iridescent and crystal: the four colours the sheen cycles through (linear RGB). */
  palette?: readonly [Rgb, Rgb, Rgb, Rgb];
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
    description:
      "A deep-space nebula over the whole rifle, its clouds cycling through one rainbow.",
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
    description:
      "Violet and blue nebulae, drifting star fields and a spiral galaxy on the magazine.",
    rarity: "legendary",
    look: "galaxy",
    textures: "m4a1-galaxy-rift",
    hides: ["Silencer__low001_Silencer001_0001", "Silencer__low001_Silencer001_0001_1"],
    availability: "dev",
    collection: "launch",
  },
  awp_chroma_venom: {
    id: "awp_chroma_venom",
    code: 3,
    gun: "awp",
    name: "AWP | Chroma Venom",
    description: "Polished chrome with an oil-slick sheen of pink, violet, teal and green.",
    rarity: "legendary",
    look: "iridescent",
    textures: "awp-chroma-venom",
    palette: [
      [1.0, 0.52, 0.72],
      [0.75, 0.38, 1.0],
      [0.2, 0.85, 0.85],
      [0.85, 0.95, 0.35],
    ],
    hides: [],
    availability: "dev",
    collection: "launch",
  },
  deagle_holo_fade: {
    id: "deagle_holo_fade",
    code: 4,
    gun: "deagle",
    name: "Desert Eagle | Holo Fade",
    description:
      "Holographic chrome in copper, rose, violet and cyan, with a glowing grain on the grip.",
    rarity: "legendary",
    look: "iridescent",
    textures: "deagle-holo-fade",
    palette: [
      [1.0, 0.6, 0.5],
      [1.0, 0.4, 0.85],
      [0.65, 0.45, 1.0],
      [0.35, 0.85, 1.0],
    ],
    hides: [],
    availability: "dev",
    collection: "launch",
  },
  spas12_cosmic_marble: {
    id: "spas12_cosmic_marble",
    code: 5,
    gun: "spas12",
    name: "SPAS-12 | Cosmic Marble",
    description: "Blue and violet marble swirled with light and scattered stars.",
    rarity: "epic",
    look: "galaxy",
    textures: "spas12-cosmic-marble",
    hides: [],
    availability: "dev",
    collection: "launch",
  },
  mp5_crystal_chrome: {
    id: "mp5_crystal_chrome",
    code: 6,
    gun: "mp5",
    name: "MP5 | Crystal Chrome",
    description: "Liquid chrome wrapped in ribbons of black-set blue, violet and cyan crystal.",
    rarity: "legendary",
    look: "crystal",
    textures: "mp5-crystal-chrome",
    palette: [
      [0.05, 0.15, 1.0],
      [0.45, 0.1, 1.0],
      [0.05, 0.7, 1.0],
      [0.15, 0.2, 0.9],
    ],
    hides: [],
    availability: "dev",
    collection: "launch",
  },
};

/**
 * Gun model files the skins have UV sidecars for (the runtime's file key). The two arm rigs of
 * a gun (police, terrorist) carry the same gun meshes, so they share one sidecar.
 */
export const SKIN_MODEL_FILES = {
  ak47: { firstPerson: "ak47-authored", world: "ak47-world" },
  m4: { firstPerson: "m4a1-authored", world: "m4a1-world" },
  awp: { firstPerson: "awp-police", world: "awp-world" },
  deagle: { firstPerson: "deagle-police", world: "deagle-world" },
  spas12: { firstPerson: "spas12-police", world: "spas12-world" },
  mp5: { firstPerson: "mp5-police", world: "mp5-world" },
} as const satisfies Record<SkinnableGun, { firstPerson: string; world: string }>;

/**
 * Which gun a model file is (by its name: "/fps/models/awp-terrorist.glb" is the AWP), and
 * whether it is the lighter third-person model. Null for models without skins (the Hunting
 * Rifle shares the AWP's rig, not its model).
 */
export function skinTargetOf(asset: string): { gun: SkinnableGun; world: boolean } | null {
  const stem =
    asset
      .split("/")
      .pop()
      ?.replace(/\.glb$/, "") ?? "";
  const world = stem.endsWith("-world");
  const prefix = stem.split("-")[0];
  const gun = prefix === "m4a1" ? "m4" : prefix;
  return (SKINNABLE_GUNS as readonly string[]).includes(gun ?? "")
    ? { gun: gun as SkinnableGun, world }
    : null;
}

export const isSkinnableGun = (v: string): v is SkinnableGun =>
  (SKINNABLE_GUNS as readonly string[]).includes(v);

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
