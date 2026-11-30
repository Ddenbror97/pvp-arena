import type { RecoilPattern } from "../combat";
import { GRENADE_NAMES, type GrenadeType } from "../grenades/rules";
import { AWP } from "../primary";
import { WEAPONS } from "../simulation";

/**
 * Battle royale items: the one central configuration (LOOT-SPEC §5, §36–37). Every gameplay
 * value the server applies and every number the inventory shows comes from here; the client UI
 * reads the same table, so nothing is restated elsewhere.
 *
 * Weapons reuse the 1v1/5v5 guns and their tuning (simulation.ts WEAPONS.rifle for the AK-47
 * and M4, primary.ts AWP) plus the battle-royale MP5 and Desert Eagle; armour extends the existing CS-style vest rule (combat.ts) with
 * helmet, vest and plate layers, see armor.ts. Shared deterministic module: no three.js.
 */
export type Rarity = "common" | "uncommon" | "rare" | "epic";
export const RARITY: Record<Rarity, { label: string; color: string; rank: number }> = {
  common: { label: "Common", color: "#c9cdc4", rank: 0 },
  uncommon: { label: "Uncommon", color: "#6fbf5a", rank: 1 },
  rare: { label: "Rare", color: "#4f9de0", rank: 2 },
  epic: { label: "Epic", color: "#b06be0", rank: 3 },
};

export type Category =
  | "weapon"
  | "ammo"
  | "helmet"
  | "vest"
  | "plate"
  | "heal"
  | "backpack"
  | "optic"
  | "muzzle"
  | "magazine"
  | "laser"
  | "grenade"
  | "tablet";

export type WeaponId = "ak47" | "m4" | "awp" | "hunting" | "mp5" | "deagle" | "spas12";
export type AmmoId = "ammo-rifle" | "ammo-sniper" | "ammo-9mm" | "ammo-50ae" | "ammo-12g";
export type OpticId = "sight-red" | "scope-4x" | "scope-6x" | "scope-15x";
export type MuzzleId = "silencer" | "compensator" | "flash-hider";

type Base = { name: string; category: Category; rarity: Rarity; short: string };
export type WeaponDef = Base & {
  category: "weapon";
  /** Which existing weapon this is (model, animations, sounds, recoil). */
  model: "ak47" | "m4a1s" | "awp" | "hunting" | "mp5" | "deagle" | "spas12";
  /** Main gun (two slots, keys 1–2) or the pistol (its own slot, key 3). */
  slot: "primary" | "pistol";
  /** Attachments it takes: every optic or only these, and whether a muzzle device fits. */
  fits: { optics: "all" | readonly OpticId[]; muzzle: boolean | readonly MuzzleId[] };
  /**
   * Spray pattern (combat.ts); a bolt action (AWP, Hunting Rifle) has none. No gun has a scope
   * of its own: magnification is a found optic (owner, 2026-11-29: "remove the scope for
   * AWP/Hunt rifle since player need to find a scope and attach on it otherwise to
   * overpower"); without one, aiming is the iron/rail view.
   */
  recoil: RecoilPattern | null;
  /** One shot per trigger pull (the Deagle); the others fire while the button is held. */
  semiAuto: boolean;
  /** Extra spread per shot in a burst (share of the base cone; rifles 0.075). */
  burstSpread: number;
  ammo: AmmoId;
  magazine: number;
  /** Extra rounds with the Extended Magazine fitted (owner, 2026-11-09). */
  extMag: number;
  reloadMs: number;
  /** Minimum time between shots. */
  intervalMs: number;
  damage: { head: number; chest: number; stomach: number; legs: number };
  /** Share of the armour's reduction this gun ignores (0 = full effect). */
  armorPierce: number;
  /** Maximum flight reach (muzzle speed × lifetime) on the island. */
  rangeM: number;
  /** Original BR tuning, independent of arena weapons; metres, seconds and degrees. */
  muzzleVelocityMps: number;
  gravityMps2: number;
  /** Linear air drag (1/s, ballistics.ts): with the muzzle speed it sets the drop with range. */
  dragPerS: number;
  hipSpreadDeg: number;
  adsSpreadDeg: number;
  adsSettleMs: number;
  /**
   * Shot heard within this range (direction cue; PLAN §6.4): the server sends the shot this far,
   * and the sound fades out over its last third (spatial-audio.ts). By class (owner, 2026-11-27:
   * "appropriate audible distances for different weapon categories"): the Desert Eagle 130 (was
   * 170, further than the rifles), MP5 110, SPAS-12 160 (was 190), AK-47 and M4 180 (were 140),
   * Hunting Rifle 240, AWP 300.
   */
  hearM: number;
  /**
   * A shotgun: this many pellets a shell (each does `damage`), thrown in a cone of this
   * half-angle round the shot's own direction; a pellet keeps its full damage out to `fullM`
   * and falls in a straight line to `min` of it at `endM`.
   */
  pellets?: { count: number; spreadDeg: number; fullM: number; endM: number; min: number };
  /**
   * A tube magazine loaded a shell at a time: the reload is a start (the gun turned over, the
   * hand off to the shells), one `insertMs` a shell, and an end (back on target). Each shell is
   * in the gun when its insert ends; firing breaks the reload off with what is loaded.
   */
  shells?: { startMs: number; insertMs: number; endMs: number; breakMs: number };
};
export type AmmoDef = Base & { category: "ammo"; stack: number; pickup: number };
export type ArmorDef = Base & {
  category: "helmet" | "vest" | "plate";
  level: 1 | 2 | 3;
  /** Share of eligible damage absorbed while durability lasts. */
  reduction: number;
  durability: number;
};
export type HealDef = Base & {
  category: "heal";
  heal: number;
  /** Heals up to this health (bandages stop short of full). */
  upTo: number;
  useMs: number;
  stack: number;
  pickup: number;
  /**
   * Health over time instead of at once (Painkillers, regen.ts): once taken, `ticks` of up to
   * `perTick` each, `everyMs` apart, the first a period after the use ends. One dose at a time.
   */
  regen?: { perTick: number; ticks: number; everyMs: number };
  /** Kept while hurt (Painkillers): damage does not stop the use, only the player can. */
  keepOnHit?: boolean;
  /** Its model (painkillers.glb): the floor pickup, the icon and the bottle in the hands. */
  mesh?: string;
};
export type BackpackDef = Base & { category: "backpack"; level: 1 | 2 | 3; slots: number };
export type OpticDef = Base & {
  category: "optic";
  /** Aim-down-sights magnification (a variable scope's highest, where it starts). */
  zoom: number;
  /**
   * A variable scope's settings, lowest to highest (owner, 2026-11-30: the 15× "possible to zoom
   * 4x-15x, like scrolling while scoping a more advanced scope"): the mouse wheel steps through
   * them while scoped.
   */
  zoomSteps?: readonly number[];
  /** Sight mesh in the accessories pack and its reticle. */
  mesh: string;
  reticle: "dot" | "duplex" | "mil-dot" | "precision";
};
export type MuzzleDef = Base & {
  category: "muzzle";
  mesh: string;
  /** Multiplier on the shot's hearing range. */
  hearScale: number;
  /** Multiplier on recoil kick. */
  recoilScale: number;
  hideFlash: boolean;
};
/** The Extended Magazine: one item for every gun; each gun's `extMag` says how many more. */
export type MagazineDef = Base & { category: "magazine" };
/**
 * The Laser Sight (owner, 2026-11-29): one item for every gun, on the side of a rifle's
 * handguard or under a pistol's frame (attachment-fit.ts). With it switched on (L) and the gun in
 * hand, the hip-fire cone narrows to `hipSpreadScale` of the gun's own (or `gunScale`'s figure
 * for that gun); aimed fire, recoil, damage, fire rate and bullet speed are unchanged. Its beam
 * is drawn for everyone who can see the player (laser-beam.ts), out to `rangeM`.
 */
export type LaserDef = Base & {
  category: "laser";
  mesh: string;
  hipSpreadScale: number;
  gunScale: Partial<Record<WeaponId, number>>;
  rangeM: number;
};
export type GrenadeDef = Base & {
  category: "grenade";
  /** The existing grenade (grenades/rules.ts): throw, fuse and effect rules come from there. */
  type: GrenadeType;
  stack: number;
  pickup: number;
};
export type TabletDef = Base & { category: "tablet" };
export type ItemDef =
  | WeaponDef
  | AmmoDef
  | ArmorDef
  | HealDef
  | BackpackDef
  | OpticDef
  | MuzzleDef
  | MagazineDef
  | LaserDef
  | GrenadeDef
  | TabletDef;

const rifle = WEAPONS.rifle;
/**
 * Battle royale damage (owner, 2026-11-25: tiers A AK/M4/AWP, B SPAS/Hunting Rifle/MP5, C the
 * Desert Eagle; "headshot with any weapon without helmet takes a lot of damage, close to
 * death"; similar to PUBG and Warzone). Health is 100, as in PUBG.
 *
 * PUBG's shape: base damage on the chest, the head about 2.1–2.5 × (ARs 2.35, SMGs 2.1,
 * snipers 2.5), the stomach about 0.9 ×, limbs lower; helmets cut a head hit by 30/40/55 %,
 * vests a body hit by 30/40/55 % (here 20/28/35 % per vest and 5 % per plate, capped at 50 %).
 * Base damage there: AKM 47, M416 41, MP5K 33, Desert Eagle 62, Kar98k 79, AWM 105, shotgun
 * pellets 24–26 (9 a shell). Warzone keeps the same order (snipers kill on any headshot, ARs
 * three to four body hits of 100 health, shotguns one close shell, pistols last).
 *
 * Here, without armour (polished 2026-11-25: AWP 250/105, Hunting Rifle chest 75, MP5 65/29,
 * SPAS pellet 17/11):
 *   head (no helmet): AK 92 · M4 88 · Deagle 80 · MP5 65 · SPAS 136 a whole shell
 *                     · Hunting Rifle 150 and the AWP 250 kill;
 *   body hits to kill: AWP 1 · Hunting Rifle 2 · AK, M4, Deagle 3 · MP5 4 · SPAS 2 shells.
 * The 1v1/5v5 rifle table (head = chest, combat.ts HIT_DAMAGE) is not used here any more.
 */
const BR_AK = { head: 92, chest: 40, stomach: 36, legs: 26 };
const BR_M4 = { head: 88, chest: 38, stomach: 34, legs: 25 };

export const ITEMS = {
  ak47: {
    name: "AK-47",
    short: "Assault rifle",
    category: "weapon",
    rarity: "uncommon",
    model: "ak47",
    slot: "primary",
    fits: { optics: "all", muzzle: true },
    recoil: "rifle",
    semiAuto: false,
    burstSpread: 0.075,
    ammo: "ammo-rifle",
    magazine: rifle.magazine,
    extMag: 10,
    reloadMs: rifle.reloadMs,
    intervalMs: 100,
    // A tier: the hardest-hitting rifle (PUBG AKM 47 against the M416's 41).
    damage: BR_AK,
    armorPierce: 0,
    // Bullet drop (2026-11-09, ballistics.ts): ≈ 0.6 m at 200 m, 1.4 m at 300 m.
    muzzleVelocityMps: 620,
    gravityMps2: 9.81,
    dragPerS: 0.6,
    hipSpreadDeg: 1.2,
    adsSpreadDeg: 0.08,
    adsSettleMs: 180,
    rangeM: 350,
    hearM: 180,
  },
  m4: {
    name: "M4",
    short: "Assault rifle",
    category: "weapon",
    rarity: "uncommon",
    model: "m4a1s",
    slot: "primary",
    fits: { optics: "all", muzzle: true },
    recoil: "rifle",
    semiAuto: false,
    burstSpread: 0.075,
    ammo: "ammo-rifle",
    magazine: rifle.magazine,
    extMag: 10,
    reloadMs: rifle.reloadMs,
    intervalMs: 100,
    // A tier: a little less per hit than the AK, flatter.
    damage: BR_M4,
    armorPierce: 0,
    // Flatter than the AK: ≈ 0.5 m at 200 m, 1.1 m at 300 m.
    muzzleVelocityMps: 680,
    gravityMps2: 9.81,
    dragPerS: 0.55,
    hipSpreadDeg: 1.2,
    adsSpreadDeg: 0.08,
    adsSettleMs: 180,
    rangeM: 350,
    // In the battle royale the M4 is unsuppressed by default (owner, 2026-11-03): the
    // suppressor is the Silencer attachment, as for every gun.
    hearM: 180,
  },
  awp: {
    name: "AWP",
    short: "Sniper rifle",
    category: "weapon",
    rarity: "epic",
    model: "awp",
    slot: "primary",
    fits: { optics: "all", muzzle: true },
    recoil: null,
    // No scope of its own in the battle royale (1v1/5v5 keep it): a found 4×, 6× or 15×.
    semiAuto: false,
    burstSpread: 0.075,
    ammo: "ammo-sniper",
    magazine: AWP.magazine,
    extMag: 5,
    reloadMs: AWP.reloadMs,
    intervalMs: AWP.cycleMs,
    // A tier, BR only (2026-11-25 polish): 105 chest still kills an unarmoured player in one
    // shot; 250 on the head is a kill through any helmet. (1v1/5v5 keep primary.ts AWP.)
    damage: { head: 250, chest: 105, stomach: 95, legs: 75 },
    armorPierce: 0.5,
    // The flattest: ≈ 0.65 m at 300 m, 1.2 m at 400 m, 2.8 m at 600 m.
    muzzleVelocityMps: 850,
    gravityMps2: 9.81,
    dragPerS: 0.25,
    hipSpreadDeg: 2.5,
    adsSpreadDeg: 0.035,
    adsSettleMs: 180,
    rangeM: 1000,
    hearM: 300,
  },
  // The Hunting Rifle (owner, 2026-11-13: "a less rare sniper for the battle royale, less damage
  // and less distance than the AWP"; the AWP's attachments and reload). A walnut-stocked
  // sporter: the AWP's bolt and both its reload clips, timings included, on a lighter
  // cartridge. Damage: two body shots to kill without armour (AWP one), a headshot kills only
  // a player without a helmet (AWP: any); it ignores 30 % of the armour (AWP 50 %). Its bullet
  // is slower and draggier (≈ 0.9 m drop at 300 m, 2.6 m at 450 m; AWP 0.65 and 1.6) and gives
  // out at 600 m (AWP 1000), and it is heard less far.
  hunting: {
    name: "Hunting Rifle",
    short: "Sniper rifle",
    category: "weapon",
    rarity: "rare",
    model: "hunting",
    slot: "primary",
    fits: { optics: "all", muzzle: true },
    recoil: null,
    // No scope of its own (owner, 2026-11-29; it had a 3× one): a found optic, as the AWP.
    semiAuto: false,
    burstSpread: 0.075,
    ammo: "ammo-sniper",
    magazine: 5,
    extMag: 3,
    reloadMs: AWP.reloadMs,
    intervalMs: AWP.cycleMs,
    // B tier (PUBG Kar98k: 79 base, × 2.5 on the head). Two body hits without a vest; a
    // headshot kills through a level 1–2 helmet and leaves a level 3 helmet's wearer near death.
    damage: { head: 150, chest: 75, stomach: 68, legs: 49 },
    armorPierce: 0.3,
    muzzleVelocityMps: 760,
    gravityMps2: 9.81,
    dragPerS: 0.4,
    hipSpreadDeg: 2.3,
    adsSpreadDeg: 0.05,
    adsSettleMs: 180,
    rangeM: 600,
    hearM: 240,
  },
  // Battle royale MP5 and Desert Eagle (2026-11-09). Damage is scaled from the rifle's 34 by the
  // guns' ratios in CS:GO (MP5-SD 27–28 vs AK 36; Deagle 53 vs 36) and PUBG (MP5K 33, Deagle 62
  // vs AKM 47 / M416 40), with the rifle table's own zone shape (head = chest, stomach ×0.88,
  // legs ×0.59): the MP5 kills in four body hits (rifles three) but fires every 80 ms (750 rpm,
  // CS:GO) with a tighter hip cone; the Deagle kills in two (267 rpm, 7 rounds, CS:GO) and
  // ignores a quarter of the armour (.50 AE; CS:GO 93 % penetration), with heavy per-shot kick
  // and bloom. Both are slow, draggy bullets (PUBG: MP5K 400, Deagle 450 m/s): close-range guns.
  mp5: {
    name: "MP5",
    short: "Submachine gun",
    category: "weapon",
    rarity: "common",
    model: "mp5",
    slot: "primary",
    // Not the airdrop's 15×: a long-range scope on a submachine gun.
    fits: { optics: ["sight-red", "scope-4x", "scope-6x"], muzzle: true },
    recoil: "mp5",
    semiAuto: false,
    burstSpread: 0.06,
    ammo: "ammo-9mm",
    magazine: 30,
    extMag: 10,
    // CS:GO 3.13 s against the AK's 2.43 s, on this game's 1.8 s rifle reload.
    reloadMs: 2300,
    intervalMs: 80,
    // B tier (PUBG MP5K 33): four body hits, fast; 65 on the head.
    damage: { head: 65, chest: 29, stomach: 26, legs: 19 },
    armorPierce: 0,
    muzzleVelocityMps: 400,
    gravityMps2: 9.81,
    // ≈ 0.37 m at 100 m, 1.9 m at 200 m.
    dragPerS: 1.0,
    hipSpreadDeg: 0.85,
    adsSpreadDeg: 0.11,
    adsSettleMs: 140,
    rangeM: 250,
    hearM: 110,
  },
  deagle: {
    name: "Desert Eagle",
    short: "Pistol",
    category: "weapon",
    rarity: "uncommon",
    model: "deagle",
    slot: "pistol",
    // A red dot on the barrel rail; the pistol accepts a silencer on its muzzle.
    fits: { optics: ["sight-red"], muzzle: ["silencer"] },
    recoil: "deagle",
    semiAuto: true,
    burstSpread: 0.6,
    ammo: "ammo-50ae",
    magazine: 7,
    extMag: 5,
    // CS:GO 2.17 s; here the length the overhand-rack clip is posed for.
    reloadMs: 1900,
    intervalMs: 225,
    // C tier (owner, 2026-11-25: the weakest): three body hits at 267 rpm, no armour piercing.
    damage: { head: 80, chest: 36, stomach: 32, legs: 22 },
    armorPierce: 0,
    muzzleVelocityMps: 420,
    gravityMps2: 9.81,
    // ≈ 0.33 m at 100 m, 1.6 m at 200 m.
    dragPerS: 0.9,
    hipSpreadDeg: 0.9,
    adsSpreadDeg: 0.07,
    adsSettleMs: 160,
    rangeM: 200,
    hearM: 130,
  },
  "ammo-rifle": {
    name: "Rifle ammo",
    short: "AK-47 and M4",
    category: "ammo",
    rarity: "common",
    stack: 90,
    /** One box: 30 rounds (owner, 2026-11-03). */
    pickup: 30,
  },
  "ammo-sniper": {
    name: "Sniper ammo",
    short: "AWP and Hunting Rifle",
    category: "ammo",
    rarity: "uncommon",
    stack: 60,
    pickup: 30,
  },
  "ammo-9mm": {
    name: "9mm ammo",
    short: "MP5",
    category: "ammo",
    rarity: "common",
    stack: 120,
    pickup: 30,
  },
  "ammo-50ae": {
    name: ".50 AE ammo",
    short: "Desert Eagle",
    category: "ammo",
    rarity: "common",
    stack: 35,
    pickup: 14,
  },
  "helmet-1": {
    name: "Helmet level 1",
    short: "Head protection",
    category: "helmet",
    rarity: "common",
    level: 1,
    reduction: 0.3,
    durability: 80,
  },
  "helmet-2": {
    name: "Helmet level 2",
    short: "Head protection",
    category: "helmet",
    rarity: "rare",
    level: 2,
    reduction: 0.45,
    durability: 150,
  },
  "helmet-3": {
    name: "Helmet level 3",
    short: "Head protection",
    category: "helmet",
    rarity: "epic",
    level: 3,
    reduction: 0.55,
    durability: 230,
  },
  "vest-1": {
    name: "Kevlar level 1",
    short: "Body armour",
    category: "vest",
    rarity: "common",
    level: 1,
    reduction: 0.2,
    durability: 100,
  },
  "vest-2": {
    name: "Kevlar level 2",
    short: "Body armour",
    category: "vest",
    rarity: "rare",
    level: 2,
    reduction: 0.28,
    durability: 150,
  },
  "vest-3": {
    name: "Kevlar level 3",
    short: "Body armour",
    category: "vest",
    rarity: "epic",
    level: 3,
    reduction: 0.35,
    durability: 200,
  },
  // One plate type (owner, 2026-11-04): up to three fit into a worn vest, spares ride in the bag.
  plate: {
    name: "Armour plate",
    short: "Armour plate",
    category: "plate",
    rarity: "uncommon",
    level: 1,
    reduction: 0.05,
    durability: 25,
  },
  bandage: {
    name: "Bandages",
    short: "Heals 15 (up to 75)",
    category: "heal",
    rarity: "common",
    heal: 15,
    upTo: 75,
    useMs: 3000,
    stack: 10,
    pickup: 5,
  },
  medkit: {
    name: "Medical kit",
    short: "Heals to full",
    category: "heal",
    rarity: "uncommon",
    heal: 100,
    upTo: 100,
    useMs: 7000,
    stack: 3,
    pickup: 1,
  },
  "backpack-1": {
    name: "Backpack level 1",
    short: "Inventory space",
    category: "backpack",
    rarity: "common",
    level: 1,
    slots: 10,
  },
  "backpack-2": {
    name: "Backpack level 2",
    short: "Inventory space",
    category: "backpack",
    rarity: "rare",
    level: 2,
    slots: 14,
  },
  "backpack-3": {
    name: "Backpack level 3",
    short: "Inventory space",
    category: "backpack",
    rarity: "epic",
    level: 3,
    slots: 18,
  },
  // The one red dot (owner, 2026-11-29: "this should be the only red-dot sight in battle
  // royale, remove the other models and this model take their loot"): the holographic and
  // reflex sights are gone; their share of the loot is this one's (loot.ts classItem).
  "sight-red": {
    name: "Red dot sight",
    short: "Optic 1.25×",
    category: "optic",
    rarity: "common",
    zoom: 1.25,
    mesh: "Sight 1",
    reticle: "dot",
  },
  "scope-4x": {
    name: "4× scope",
    short: "Optic 4×",
    category: "optic",
    rarity: "rare",
    zoom: 4,
    mesh: "Scope 1",
    reticle: "duplex",
  },
  "scope-6x": {
    name: "6× scope",
    short: "Optic 6×",
    category: "optic",
    rarity: "epic",
    zoom: 6,
    mesh: "Scope 3.001",
    reticle: "mil-dot",
  },
  silencer: {
    name: "Silencer",
    short: "Quieter shots",
    category: "muzzle",
    rarity: "rare",
    mesh: "Silencer 1",
    hearScale: 0.45,
    recoilScale: 1,
    hideFlash: true,
  },
  compensator: {
    name: "Compensator",
    short: "Less recoil",
    category: "muzzle",
    rarity: "uncommon",
    mesh: "Compensator 3",
    hearScale: 1.1,
    recoilScale: 0.85,
    hideFlash: false,
  },
  "flash-hider": {
    name: "Flash hider",
    short: "No muzzle flash",
    category: "muzzle",
    rarity: "common",
    mesh: "Flashhider",
    hearScale: 1,
    recoilScale: 0.95,
    hideFlash: true,
  },
  "grenade-he": {
    name: GRENADE_NAMES.he,
    short: "Explodes after 1.5 s",
    category: "grenade",
    rarity: "common",
    type: "he",
    stack: 2,
    pickup: 1,
  },
  "grenade-smoke": {
    name: GRENADE_NAMES.smoke,
    short: "Smoke screen, blocks sight",
    category: "grenade",
    rarity: "common",
    type: "smoke",
    stack: 2,
    pickup: 1,
  },
  "grenade-fire": {
    name: GRENADE_NAMES.fire,
    short: "Fire on the floor",
    category: "grenade",
    rarity: "common",
    type: "fire",
    stack: 2,
    pickup: 1,
  },
  tablet: {
    name: "Tactical Tablet",
    short: "Perks: press T to open it and choose up to 3",
    category: "tablet",
    rarity: "epic",
  },
  // Last, so the earlier items keep their wire codes.
  "mag-ext": {
    name: "Extended Mag",
    short: "More rounds per magazine",
    category: "magazine",
    rarity: "uncommon",
  },
  // Franchi SPAS-12 (owner, 2026-11-13: "automaticly shotgun, research how much weapon it
  // should do and compare it to our game so its balanced"), in its gas-operated mode: the
  // trigger held fires a shell every 350 ms (171 rpm: CS2's XM1014; the real gun cycles
  // 200-350 rpm), eight in the tube (the 8-round extension), loaded one at a time.
  //
  // Damage: eight 00-buck pellets of 13 on the chest (the rifle table's zone shape: head =
  // chest, stomach × 0.88, legs × 0.59), 104 with every pellet on: one shell kills an
  // unarmoured player at arm's length and nobody behind a vest, two behind full armour
  // (the body cap halves it: 52). Against the rifle's 34 a whole shell is 3.1 × (CS2:
  // XM1014 6 × 20 = 120 against the AK's 36, 3.3 ×; PUBG: S12K 9 × 24 against the AKM's 47,
  // 4.6 ×, on 100 health with stronger vests). What keeps it a close-range gun is the pattern
  // and the falloff: a 2.2° cone (PUBG and CS spread their shotguns far wider than a real
  // cylinder bore's 0.65°: 900 mm at 40 m) puts all eight on a chest at 6 m, about half at
  // 12 m and one or two at 25 m, and a pellet loses damage from 10 m to 35 % at 40 m. A rifle
  // out-damages it per second beyond roughly 12 m (AK: 340 a second on the chest; the SPAS:
  // 297 at point blank, about 150 at 12 m).
  spas12: {
    name: "SPAS-12",
    short: "Automatic shotgun",
    category: "weapon",
    rarity: "uncommon",
    model: "spas12",
    slot: "primary",
    // The receiver rail takes the unmagnified sights (owner: "silencer/red dot sights").
    fits: { optics: ["sight-red"], muzzle: true },
    recoil: "spas12",
    semiAuto: false,
    burstSpread: 0.2,
    ammo: "ammo-12g",
    magazine: 8,
    extMag: 2,
    // A full reload from empty: the start, eight shells, the end.
    reloadMs: 450 + 8 * 520 + 500,
    shells: { startMs: 450, insertMs: 520, endMs: 500, breakMs: 280 },
    intervalMs: 350,
    // B tier: a pellet is 11 on the body, 17 on the head (PUBG shotguns: head × 1.5): a whole
    // shell 88 on the chest, 136 on the head, so not every shell is a kill.
    damage: { head: 17, chest: 11, stomach: 10, legs: 7 },
    pellets: { count: 8, spreadDeg: 2.2, fullM: 10, endM: 40, min: 0.35 },
    armorPierce: 0,
    // 00 buck leaves at about 400 m/s and sheds speed fast; nothing reaches past 70 m.
    muzzleVelocityMps: 400,
    gravityMps2: 9.81,
    dragPerS: 1.8,
    hipSpreadDeg: 0.6,
    adsSpreadDeg: 0.25,
    adsSettleMs: 170,
    rangeM: 70,
    hearM: 160,
  },
  "ammo-12g": {
    name: "12 gauge shells",
    short: "SPAS-12",
    category: "ammo",
    rarity: "common",
    stack: 40,
    pickup: 16,
  },
  // (Appended: the items before it keep their wire codes, but for the two removed sights'.)
  // The airdrop's scope (owner, 2026-11-29: "a 15x sniper scope that only can be found in the
  // airdrop box, that will take the 6x scope spot"): never rolled on the island (loot.ts caps);
  // "Sniper Scope Rework" by Lyndschoko, CC BY 4.0 (art/blender/br/build_scope15.mjs).
  "scope-15x": {
    name: "15× scope",
    short: "Optic 4–15×, the mouse wheel zooms",
    category: "optic",
    rarity: "epic",
    zoom: 15,
    zoomSteps: [4, 6, 8, 10, 12, 15],
    mesh: "Scope 15x",
    reticle: "precision",
  },
  // (Appended, so the items before it keep their wire codes.) Owner, 2026-11-29: "Laser Sight —
  // improves hip-fire accuracy but may reveal your position to nearby enemies"; rare, "rare but
  // not super rare". Its balance (claude/laser-sight-2026-11-29.md): a quarter off the rifles',
  // the MP5's and the Desert Eagle's hip-fire cone (AK 1.2° → 0.9°, MP5 0.85° → 0.64°); a
  // fifth off the bolt actions' (AWP 2.5° → 2°: a no-scope stays a gamble); 15 % off the
  // SPAS-12's, whose pellets spread in their own cone anyway. Moving, jumping and spraying
  // widen it as before. "Laser Sight SBAL-PL" by Mikesaz, CC BY 4.0
  // (art/blender/br/build_laser.mjs).
  laser: {
    name: "Laser Sight",
    short: "Tighter hip fire · enemies may see the beam",
    category: "laser",
    rarity: "rare",
    mesh: "Laser",
    hipSpreadScale: 0.75,
    gunScale: { awp: 0.8, hunting: 0.8, spas12: 0.85 },
    rangeM: 150,
  },
  // (Appended.) Owner, 2026-11-29: Painkillers, "inspired by PUBG's health-over-time
  // consumables … 5 seconds to take, 2 HP a second for 30 seconds, up to 60"; rare ("rare but
  // not super rare"). Taken walking, with no sprint, jump, shot, reload or aim meanwhile; a
  // hit does not stop it; no animation (the gun stays in the hands, as with a bandage). "Pill Bottle_Morphine medicine bottle_3_MB" by Mehdi
  // Shahsavan, CC BY 4.0, with our own label (art/blender/br/build_painkillers.mjs).
  painkillers: {
    name: "Painkillers",
    short: "Restores 2 HP a second for 30 s (up to 60 HP)",
    category: "heal",
    rarity: "rare",
    heal: 0,
    upTo: 100,
    useMs: 5000,
    stack: 5,
    pickup: 1,
    regen: { perTick: 2, ticks: 30, everyMs: 1000 },
    keepOnHit: true,
    mesh: "Painkillers",
  },
} as const satisfies Record<string, ItemDef>;

export type ItemId = keyof typeof ITEMS;
export const ITEM_IDS = Object.keys(ITEMS) as ItemId[];

/** Does this attachment fit this gun? */
export function fitsGun(gun: WeaponId, attachment: ItemId): boolean {
  const w = ITEMS[gun] as WeaponDef;
  const a = ITEMS[attachment];
  // Every gun takes the Extended Magazine and the Laser Sight.
  if (a.category === "magazine" || a.category === "laser") return true;
  if (a.category === "muzzle")
    return (
      w.fits.muzzle === true ||
      (Array.isArray(w.fits.muzzle) && w.fits.muzzle.includes(attachment as MuzzleId))
    );
  if (a.category !== "optic") return false;
  return w.fits.optics === "all" || w.fits.optics.includes(attachment as OpticId);
}

/**
 * The hip-fire cone's scale for a gun in hand: the Laser Sight's while it is fitted and switched
 * on, else 1. One laser per gun (its one slot), so the bonus never stacks.
 */
export function laserHipScale(gun: { item: WeaponId; laser?: ItemId | null }, off: boolean) {
  if (!gun.laser || off) return 1;
  const l = ITEMS[gun.laser] as ItemDef;
  if (l.category !== "laser") return 1;
  return l.gunScale[gun.item] ?? l.hipSpreadScale;
}

/** A carried gun's magazine size: its own, plus `extMag` with the Extended Magazine fitted. */
export function magSize(gun: { item: WeaponId; extMag?: ItemId | null }): number {
  const w = ITEMS[gun.item] as WeaponDef;
  return w.magazine + (gun.extMag ? w.extMag : 0);
}

/** Inventory and equipment limits (LOOT-SPEC §9, §11). */
export const INVENTORY = {
  /** Slots carried without a backpack. */
  baseSlots: 6,
  plateSlots: 3,
  weaponSlots: 2,
  /** The pistol's own slot (index 2 of the guns). */
  pistolSlot: 2,
  /** Pickup reach from the eye, metres (LOOT-SPEC §3). */
  reachM: 2.6,
  maxHealth: 100,
} as const;

/**
 * Armour rules: total body reduction from the vest and its plates never exceeds this, so full
 * armour at most doubles a rifle's body shots to kill (3 → 6) and nobody is close to
 * invulnerable. Every intact plate (up to three, vest or not since 2026-11-14) adds its share.
 *
 * AK (40 chest) body shots to kill: none 3 · vest 1/2/3 → 4/4/4 · vest 3 + three plates (the
 * cap) → 5. Each intact plate adds 5 %; the first plate takes the wear until it breaks (25
 * durability), then the next. AK headshot (92): helmet 1/2/3 → 64/51/41. The AWP (armour pierce
 * 0.5) kills on any headshot; a level 2–3 vest, or any vest with plates, lets a full-health
 * player survive one body shot. Full table: claude/br-weapon-balance-2026-11-25.md.
 */
export const ARMOR_RULES = { bodyCap: 0.5 } as const;
