/**
 * Character skins (cosmetic only): one registry for every mode (1v1 duel, 5v5 Bomb Defusal,
 * battle royale), the server's validation, the client's loading and the first-person look.
 *
 * A skin is an outfit GLB built by art/blender/skins/build_skin.py: per rig ("police-rig",
 * "terrorist-rig") one skinned mesh "<rig>-outfit" on exactly the base character's skeleton.
 * The game binds it to the already loaded character's bones (authored-character.ts setSkin), so
 * every animation, IK, hitbox, gear fit and the camera stay the base character's. Skins never
 * change hitboxes, health, armour, speed, accuracy, recoil, footsteps, visibility or timing.
 *
 * Adding a skin: build its GLB (art/blender/skins/README.md), add an entry here (and its row in
 * the cosmetics table, see supabase/migrations/*_fps_character_skins.sql), nothing else.
 */
export const CHARACTER_SKIN_IDS = [
  "default",
  "shadow_operator",
  "desert_raider",
  "woodland_ghillie",
  "azrael_death_stalker",
  "the_enforcer",
  "neon_maverick",
  "sakura_rogue",
  "whiskey_rose",
  "mad_joker",
  "mad_queen",
  "the_undertaker",
  "the_champion",
  "battle_bunny",
  "officer_vice",
  "blackwater_raider",
] as const;
export type CharacterSkinId = (typeof CHARACTER_SKIN_IDS)[number];
export type SkinRig = "police" | "terrorist";
export type SkinMode = "duel" | "bomb" | "br";

export type CharacterSkin = {
  id: CharacterSkinId;
  /** The BR player row's skin code (match.ts playerRow): stable once released, 0 = default. */
  code: number;
  name: string;
  description: string;
  rarity: "common" | "uncommon" | "rare" | "epic" | "legendary" | "mythic";
  modes: readonly SkinMode[];
  rigs: readonly SkinRig[];
  /** The outfit GLB (both rigs); null: the base characters. */
  asset: string | null;
  /**
   * Base meshes still drawn under the outfit, by name suffix (the Police head and face: the
   * outfit only has the hands it recolours and, on the Terrorist, the masked head).
   */
  keepBase: Readonly<Record<SkinRig, readonly string[]>>;
  /**
   * First person: the gloves' and the sleeves' colours (sRGB), applied to the base textures;
   * `bareForearms`: no sleeves, the forearms drawn with this map (skin and ink) instead;
   * `gloveMaps`: the gloves drawn with these maps instead (by the shared glove texture they are
   * painted for, viewmodel-shared.json's key: the rifles' and the pistol's hands), as painted
   * (Whiskey Rose's fingerless gloves); a glove texture with none is recoloured to `gloves`.
   */
  firstPerson: {
    gloves: string;
    sleeves: string;
    bareForearms?: string;
    gloveMaps?: Readonly<Record<string, { map: string; normalMap: string }>>;
  } | null;
  /** Shown in previews and the collection. */
  preview: { swatch: readonly string[] };
  /** "dev": admins only (testing); "released": wearable when owned. */
  availability: "dev" | "released" | "retired";
  collection?: string;
};

export const CHARACTER_SKINS: Readonly<Record<CharacterSkinId, CharacterSkin>> = {
  default: {
    id: "default",
    code: 0,
    name: "Standard Issue",
    description: "The side's own kit.",
    rarity: "common",
    modes: ["duel", "bomb", "br"],
    rigs: ["police", "terrorist"],
    asset: null,
    keepBase: { police: [], terrorist: [] },
    firstPerson: null,
    preview: { swatch: [] },
    availability: "released",
  },
  shadow_operator: {
    id: "shadow_operator",
    code: 1,
    name: "Shadow Operator",
    description:
      "Matte black combat shirt, charcoal cargo trousers, black plate carrier and balaclava.",
    rarity: "legendary",
    modes: ["duel", "bomb", "br"],
    rigs: ["police", "terrorist"],
    asset: "/fps/models/skins/shadow_operator.glb",
    keepBase: { police: ["Object_7"], terrorist: [] },
    firstPerson: { gloves: "#1b1d20", sleeves: "#25282c" },
    preview: { swatch: ["#17191C", "#292D32", "#34383D", "#50545A"] },
    availability: "released",
    collection: "launch",
  },
  desert_raider: {
    id: "desert_raider",
    code: 2,
    name: "Desert Raider",
    description:
      "Olive combat shirt, sand cargo trousers with reinforced knees, coyote plate carrier and a sand-brown balaclava.",
    rarity: "epic",
    modes: ["duel", "bomb", "br"],
    rigs: ["police", "terrorist"],
    asset: "/fps/models/skins/desert_raider.glb",
    keepBase: { police: ["Object_7"], terrorist: [] },
    firstPerson: { gloves: "#9c8763", sleeves: "#6f7249" },
    preview: { swatch: ["#B4A080", "#777A50", "#96815F", "#655541"] },
    availability: "released",
    collection: "launch",
  },
  woodland_ghillie: {
    id: "woodland_ghillie",
    code: 3,
    name: "Woodland Ghillie",
    description:
      "Full woodland ghillie suit: layered burlap strips and leaf cloth over a camouflage under-suit, with a netted hood and team-coloured arm tape.",
    rarity: "legendary",
    modes: ["duel", "bomb", "br"],
    rigs: ["police", "terrorist"],
    // art/blender/ghillie: the suit replaces the whole body (its hood has its own face net, with
    // an eye slit and the Police head's eyes behind it: eyes.py), so
    // no base mesh is kept. No vest (nothing to drop in the battle royale). Team tape on both
    // upper arms: blue on Police, orange on Terrorist (5v5 sides stay apart).
    asset: "/fps/models/skins/woodland_ghillie.glb",
    keepBase: { police: [], terrorist: [] },
    firstPerson: { gloves: "#4a5034", sleeves: "#56663b" },
    preview: { swatch: ["#35472B", "#56663B", "#6C7548", "#92855D", "#514636"] },
    availability: "released",
    collection: "launch",
  },
  azrael_death_stalker: {
    id: "azrael_death_stalker",
    code: 4,
    name: "Azrael — Death Stalker",
    description:
      "Weathered charcoal hood and torn cloak over dark tactical kit, behind a fitted bone skull mask.",
    rarity: "legendary",
    modes: ["duel", "bomb", "br"],
    rigs: ["police", "terrorist"],
    // art/blender/skins premium.py: the skull mask, the hood with its cowl and the torn cloak
    // (its six cosmetic bones swung by character-cloak.ts) over a black balaclava (Police) or the
    // Terrorist's own masked head; no base mesh kept. POLICE patch on the Police vest.
    asset: "/fps/models/skins/azrael_death_stalker.glb",
    keepBase: { police: [], terrorist: [] },
    firstPerson: { gloves: "#151617", sleeves: "#2a2c30" },
    preview: { swatch: ["#202226", "#52545A", "#C8C1AF", "#151617", "#383D35"] },
    availability: "released",
    collection: "launch",
  },
  the_enforcer: {
    id: "the_enforcer",
    code: 5,
    name: "The Enforcer",
    description:
      "Gunmetal welded face plate, bare tattooed arms, industrial shoulder plates and a heavy plate carrier.",
    rarity: "legendary",
    modes: ["duel", "bomb", "br"],
    rigs: ["police", "terrorist"],
    // premium.py: bare muscular arms (original tattoos), the face plate on its strap and the
    // shoulder plates over a sleeveless shirt. The shoulder plates go with the vest (not drawn
    // in the battle royale, where armour is loot).
    asset: "/fps/models/skins/the_enforcer.glb",
    keepBase: { police: [], terrorist: [] },
    firstPerson: {
      gloves: "#141516",
      sleeves: "#1c1e20",
      bareForearms: "/fps/models/skins/the_enforcer-forearm.webp",
    },
    preview: { swatch: ["#45494D", "#41483A", "#1C1E20", "#777B7D", "#594B3D"] },
    availability: "released",
    collection: "launch",
  },
  neon_maverick: {
    id: "neon_maverick",
    code: 6,
    name: "Neon Maverick",
    description:
      "Purple hoodie with rolled sleeves, black chest rig, camo cargo trousers, high-tops, shades and a gaming headset.",
    rarity: "legendary",
    modes: ["duel", "bomb", "br"],
    rigs: ["police", "terrorist"],
    // art/blender/skins stylized.py, finished by neon_finish.py (a closed hoodie, cuffs, hem
    // band, painted gloves): a stylized cartoon operator. His own head (swept-back
    // blond hair, grin) replaces the base head, so no base mesh is kept. The open chest rig is
    // the vest (not drawn in the battle royale, where armour is loot); no backpack, no POLICE
    // patch (owner). Every emblem is the site's PvP mark. On sale at $14.99 (20261202080000).
    asset: "/fps/models/skins/neon_maverick.glb",
    keepBase: { police: [], terrorist: [] },
    firstPerson: {
      gloves: "#1b1b22",
      sleeves: "#7825d9",
      bareForearms: "/fps/models/skins/neon_maverick-forearm.webp",
    },
    preview: { swatch: ["#7825D9", "#A64DFF", "#18181F", "#F1EFF7", "#E9AD42"] },
    availability: "released",
    collection: "stylized_operators",
  },
  sakura_rogue: {
    id: "sakura_rogue",
    code: 7,
    name: "Sakura Rogue",
    description:
      "Founder Exclusive: black tactical crop top with sakura embroidery, cargo trousers marked 桜, pink-laced combat boots, cherry-blossom tattoos and a high pink-streaked ponytail.",
    rarity: "legendary",
    modes: ["duel", "bomb", "br"],
    rigs: ["police", "terrorist"],
    // art/blender/skins sakura.py: a female mercenary (CC4 base "Anna", CC BY) fitted to both
    // rigs by her own weights, the skeletons unchanged, so hitboxes, animation and camera are
    // the base characters'. Her own head, hair and body replace the base meshes (none kept).
    // Never sold: the launch reward for winning one Battle Royale from 6 Dec 2026 to 6 Mar
    // 2027 (20261202160000_br_launch_reward_sakura_rogue.sql). No vest (nothing to hide in BR).
    asset: "/fps/models/skins/sakura_rogue.glb",
    keepBase: { police: [], terrorist: [] },
    firstPerson: {
      gloves: "#141416",
      sleeves: "#16161a",
      bareForearms: "/fps/models/skins/sakura_rogue-forearm.webp",
    },
    preview: { swatch: ["#141416", "#2A2A30", "#EE549E", "#B07258", "#B9205F"] },
    availability: "released",
    collection: "founders_legacy",
  },
  whiskey_rose: {
    id: "whiskey_rose",
    code: 8,
    name: "Whiskey Rose",
    description:
      "A modern Western bounty hunter: brown leather cowboy hat, ivory tank top, cartridge bandolier, worn dark denim, a tooled belt with an engraved silver buckle, a thigh holster, stitched Western boots, turquoise jewellery and a rose tattoo.",
    rarity: "legendary",
    modes: ["duel", "bomb", "br"],
    rigs: ["police", "terrorist"],
    // art/blender/skins whiskey.py: her own face and build on the CC4 base "Anna" (CC BY), as
    // Sakura Rogue's, fitted to both rigs by her own weights; the skeletons are unchanged, so
    // hitboxes, animation and camera are the base characters'. The hat is part of the outfit
    // (cosmetic, no hitbox); in the battle royale only her backpack shows of the loot (owner,
    // 2026-12-03), like every skin. Unreleased: admins only until the owner approves (store
    // product unpublished, suggested $14.99, Western Legends).
    asset: "/fps/models/skins/whiskey_rose.glb",
    keepBase: { police: [], terrorist: [] },
    firstPerson: {
      gloves: "#5C3820",
      sleeves: "#5C3820",
      bareForearms: "/fps/models/skins/whiskey_rose-forearm.webp",
      // Fingerless leather gloves: her fingers bare from just past the first knuckle.
      gloveMaps: {
        "shared-702d3b47b2ef": {
          map: "/fps/models/skins/whiskey_rose-gloves-rifle.webp",
          normalMap: "/fps/models/skins/whiskey_rose-gloves-rifle-normal.webp",
        },
        "shared-77627a72bccc": {
          map: "/fps/models/skins/whiskey_rose-gloves-pistol.webp",
          normalMap: "/fps/models/skins/whiskey_rose-gloves-pistol-normal.webp",
        },
      },
    },
    preview: { swatch: ["#5C3820", "#EFE8DA", "#27344F", "#B9B9BE", "#2FA89A"] },
    availability: "released",
    collection: "western_legends",
  },
  mad_joker: {
    id: "mad_joker",
    code: 9,
    name: "Mad Joker",
    description:
      "Grinning white half-mask with a red nose, cracked greasepaint, red horn tufts, a black-and-grey tattoo sleeve, a chest rig with a chain of grenades, red shells on the belt and faded woodland cargo trousers.",
    rarity: "legendary",
    modes: ["duel", "bomb", "br"],
    rigs: ["police", "terrorist"],
    // art/blender/skins mad_joker.py: a tattooed clown mercenary (CC4 base "fighter", CC BY; no
    // other skin uses him) fitted to both rigs by his own weights, as Sakura Rogue: skeletons,
    // hitboxes, animation and camera unchanged. His own head and body replace the base meshes.
    // No vest range: the battle royale draws him whole (only a looted backpack is added).
    // Code 9 (8 is Whiskey Rose's). On sale at $19.99 (owner, 2026-12-03):
    // 20261203215000_fps_mad_joker_skin.sql, 20261203215100_store_release_mad_joker.sql.
    asset: "/fps/models/skins/mad_joker.glb",
    keepBase: { police: [], terrorist: [] },
    firstPerson: {
      gloves: "#30331f",
      sleeves: "#a89386",
      bareForearms: "/fps/models/skins/mad_joker-forearm.webp",
      // Olive fingerless gloves, open from the middle joint (whiskey_fp_gloves.py, his options).
      gloveMaps: {
        "shared-702d3b47b2ef": {
          map: "/fps/models/skins/mad_joker-gloves-rifle.webp",
          normalMap: "/fps/models/skins/mad_joker-gloves-rifle-normal.webp",
        },
        "shared-77627a72bccc": {
          map: "/fps/models/skins/mad_joker-gloves-pistol.webp",
          normalMap: "/fps/models/skins/mad_joker-gloves-pistol-normal.webp",
        },
      },
    },
    preview: { swatch: ["#E6E3DA", "#B3201C", "#4A4D33", "#6B6352", "#141414"] },
    availability: "released",
    collection: "chaos",
  },
  mad_queen: {
    id: "mad_queen",
    code: 10,
    name: "Mad Queen",
    description:
      "Platinum twin ponytails dipped in crimson, a gold crown under the left eye, a cropped black-and-crimson biker jacket, a torn crown crop top, laced leather shorts, torn fishnets and platform combat boots.",
    rarity: "legendary",
    modes: ["duel", "bomb", "br"],
    rigs: ["police", "terrorist"],
    // art/blender/skins mad_queen.py: an original punk queen with her own face (CC4 "javer" head
    // on the Anna body, both CC BY; no other skin uses that head), fitted to both rigs by her own
    // weights, as Sakura Rogue: skeletons, hitboxes, animation and camera unchanged. Levels of
    // detail (skin_lods.mjs). No vest range: the battle royale draws her whole (only a looted
    // backpack is added; the ponytails clear it). Code 10 (8 and 9 are Whiskey Rose's and Mad
    // Joker's). On sale at $19.99 (owner, 2026-12-04): 20261204000000_fps_mad_queen_skin.sql,
    // 20261204001000_store_release_mad_queen.sql.
    asset: "/fps/models/skins/mad_queen.glb",
    keepBase: { police: [], terrorist: [] },
    firstPerson: {
      gloves: "#131113",
      sleeves: "#8E1324",
      bareForearms: "/fps/models/skins/mad_queen-forearm.webp",
      // Black fingerless leather gloves (whiskey_fp_gloves.py, her skin and black leather).
      gloveMaps: {
        "shared-702d3b47b2ef": {
          map: "/fps/models/skins/mad_queen-gloves-rifle.webp",
          normalMap: "/fps/models/skins/mad_queen-gloves-rifle-normal.webp",
        },
        "shared-77627a72bccc": {
          map: "/fps/models/skins/mad_queen-gloves-pistol.webp",
          normalMap: "/fps/models/skins/mad_queen-gloves-pistol-normal.webp",
        },
      },
    },
    preview: { swatch: ["#EDE3CC", "#A3142B", "#D4A23A", "#141214", "#F2F0EA"] },
    availability: "released",
    collection: "chaos",
  },
  the_undertaker: {
    id: "the_undertaker",
    code: 11,
    name: "The Undertaker",
    description:
      "Reaper Marshal. A long black leather duster with a torn hem, burgundy lining and a Gothic cross on the back, silver skull hat and rings, a skull-print mask, crossed cartridge bandoliers and an empty holster on each thigh.",
    rarity: "mythic",
    modes: ["duel", "bomb", "br"],
    rigs: ["police", "terrorist"],
    // art/blender/skins undertaker.py: a Gothic Western gunslinger (CC4 base "fighter", CC BY, as
    // Mad Joker) fitted to both rigs by his own weights: skeletons, hitboxes, animation and camera
    // unchanged. The duster's skirt has eight cosmetic bones of its own (coat_*), swung by the
    // game from the character's movement and legs (character-coat.ts). No vest range.
    // Code 11 (10 is Mad Queen's). On sale at $19.99 (owner, 2026-12-04):
    // 20261204090000_fps_the_undertaker_skin.sql, 20261204091000_store_release_the_undertaker.sql.
    asset: "/fps/models/skins/the_undertaker.glb",
    keepBase: { police: [], terrorist: [] },
    firstPerson: {
      gloves: "#151414",
      sleeves: "#141313",
      // The duster's black leather sleeve and the tooled brown forearm guard with its straps
      // and silver buckles (undertaker_tex.forearm_texture), on the game's forearms.
      bareForearms: "/fps/models/skins/the_undertaker-forearm.webp",
      // Black leather fingerless gloves, open from the middle joint (whiskey_fp_gloves.py, his
      // options).
      gloveMaps: {
        "shared-702d3b47b2ef": {
          map: "/fps/models/skins/the_undertaker-gloves-rifle.webp",
          normalMap: "/fps/models/skins/the_undertaker-gloves-rifle-normal.webp",
        },
        "shared-77627a72bccc": {
          map: "/fps/models/skins/the_undertaker-gloves-pistol.webp",
          normalMap: "/fps/models/skins/the_undertaker-gloves-pistol-normal.webp",
        },
      },
    },
    preview: { swatch: ["#141313", "#5A0F18", "#7A1A24", "#B9B9BE", "#5C3820"] },
    availability: "released",
    collection: "dark_frontier",
  },
  the_champion: {
    id: "the_champion",
    code: 12,
    name: "The Champion",
    description:
      "A heavyweight champion in a hooded black satin robe embroidered in gold (THE CHAMPION, a crown and laurels on the back, a fringed hem), gold-trimmed trunks, a lion championship belt, a gold chain with a lion medallion, white hand wraps and black-and-gold boxing boots.",
    rarity: "legendary",
    modes: ["duel", "bomb", "br"],
    rigs: ["police", "terrorist"],
    // art/blender/skins champion.py: an original heavyweight boxer (Jungle Jim's CC4 "fighter"
    // for the topology and weights, as Mad Joker, but his body drawn onto a muscular anatomy and
    // his face grafted from a bust: no other skin's face or build), fitted to both rigs by his
    // own weights: skeletons, hitboxes, animation and camera unchanged. The robe's skirt swings
    // on eight cosmetic bones (robe_*, character-cloak.ts). Levels of detail (skin_lods.mjs). No
    // vest range: the battle royale draws him whole. Code 12 (10 is Mad Queen's, 11 the
    // Undertaker's). On sale at $19.99 (owner, 2026-12-04):
    // 20261204120000_fps_the_champion_skin.sql, 20261204121000_store_release_the_champion.sql.
    asset: "/fps/models/skins/the_champion.glb",
    keepBase: { police: [], terrorist: [] },
    firstPerson: {
      gloves: "#D1CCC0",
      sleeves: "#5B3C2D",
      bareForearms: "/fps/models/skins/the_champion-forearm.webp",
      // White hand wraps to the knuckles, the fingers bare (whiskey_fp_gloves.py: his skin, the
      // wraps' white, --cover=0.1).
      gloveMaps: {
        "shared-702d3b47b2ef": {
          map: "/fps/models/skins/the_champion-gloves-rifle.webp",
          normalMap: "/fps/models/skins/the_champion-gloves-rifle-normal.webp",
        },
        "shared-77627a72bccc": {
          map: "/fps/models/skins/the_champion-gloves-pistol.webp",
          normalMap: "/fps/models/skins/the_champion-gloves-pistol-normal.webp",
        },
      },
    },
    preview: { swatch: ["#0E0D10", "#D4A23A", "#5B3C2D", "#EDEAE2", "#8E1324"] },
    availability: "released",
    collection: "hall_of_champions",
  },
  battle_bunny: {
    id: "battle_bunny",
    code: 13,
    name: "Battle Bunny",
    description:
      "Hoppin' Havoc. A battered pink plush rabbit mascot suit with a white belly panel, a big stitched mascot head with one upright ear and one bent, buck teeth and a repaired cheek, patched knees and elbows, a tactical belt with pouches, padded pink gloves, pink combat boots and a pom-pom tail.",
    rarity: "legendary",
    modes: ["duel", "bomb", "br"],
    rigs: ["police", "terrorist"],
    // art/blender/skins bunny.py: an original mascot (owner's brief, 2026-12-04: "not a copy you
    // can design it abit diffrence"). The suit is the CC4 "fighter"'s own skin padded out (as Mad
    // Joker's topology and weights), so every joint bends with his weights and nothing opens
    // between pieces; the mascot head is built over Minimoku's Cute Bunny (CC BY). Fitted to both
    // rigs: skeletons, hitboxes, animation and camera unchanged. Each ear hangs on three cosmetic
    // bones (ear_*, character-ears.ts), swung locally, never sent over the network. Levels of
    // detail (skin_lods.mjs). Code 13 (12 is the Champion's). On sale at $19.00 (owner, 2026-12-04):
    // 20261204130000_fps_battle_bunny_skin.sql, 20261204131000_store_release_battle_bunny.sql.
    asset: "/fps/models/skins/battle_bunny.glb",
    keepBase: { police: [], terrorist: [] },
    firstPerson: {
      gloves: "#BD4073",
      sleeves: "#DB578C",
      // The suit's pink plush sleeve and ribbed cuff (bunny_tex.forearm_texture), on the game's
      // forearms.
      bareForearms: "/fps/models/skins/battle_bunny-forearm.webp",
      // Padded pink plush gloves, five fingers, a suede palm with a heart pad (bunny_fp_gloves.py).
      gloveMaps: {
        "shared-702d3b47b2ef": {
          map: "/fps/models/skins/battle_bunny-gloves-rifle.webp",
          normalMap: "/fps/models/skins/battle_bunny-gloves-rifle-normal.webp",
        },
        "shared-77627a72bccc": {
          map: "/fps/models/skins/battle_bunny-gloves-pistol.webp",
          normalMap: "/fps/models/skins/battle_bunny-gloves-pistol-normal.webp",
        },
      },
    },
    preview: { swatch: ["#DB578C", "#EDE6D6", "#BD4073", "#9E4D61", "#2E2B2A"] },
    availability: "released",
    collection: "mascot_mayhem",
  },
  officer_vice: {
    id: "officer_vice",
    code: 14,
    name: "Officer Vice",
    description:
      "Vice City Patrol. A cropped navy vinyl uniform jacket with short sleeves and VICE PATROL patches, a navy halter top with a silver shield badge, high-cut navy briefs, a leather choker and harness, a duty belt with radio, cuffs and pouch, a thigh holster, garters, fishnets, black over-the-knee boots, a peaked police cap and a long blonde ponytail.",
    rarity: "legendary",
    modes: ["duel", "bomb", "br"],
    rigs: ["police", "terrorist"],
    // art/blender/skins officer_vice.py: an original, fictional police glamour character (owner's
    // brief, 2026-12-05; no real department). Her own face: Alexander Antipov's "Female Head
    // Textured" (CC BY) with Anna's CC4 head wrapped onto it (no other skin's face), on the Anna
    // body (CC BY). Fitted to both rigs by her own weights: skeletons, hitboxes, animation and
    // camera unchanged. Levels of detail (skin_lods.mjs). No vest range. Code 14 (13 is Battle
    // Bunny's). On sale at $19.99 (owner, 2026-12-05: "put in store for 19,99 when done"):
    // 20261205180000_fps_officer_vice_skin.sql, 20261205181000_store_release_officer_vice.sql.
    asset: "/fps/models/skins/officer_vice.glb",
    keepBase: { police: [], terrorist: [] },
    firstPerson: {
      gloves: "#131214",
      sleeves: "#121A3D",
      bareForearms: "/fps/models/skins/officer_vice-forearm.webp",
      // Black fingerless leather gloves (whiskey_fp_gloves.py, her skin and black leather).
      gloveMaps: {
        "shared-702d3b47b2ef": {
          map: "/fps/models/skins/officer_vice-gloves-rifle.webp",
          normalMap: "/fps/models/skins/officer_vice-gloves-rifle-normal.webp",
        },
        "shared-77627a72bccc": {
          map: "/fps/models/skins/officer_vice-gloves-pistol.webp",
          normalMap: "/fps/models/skins/officer_vice-gloves-pistol-normal.webp",
        },
      },
    },
    preview: { swatch: ["#121A3D", "#F2D18C", "#131214", "#C9CBD0", "#B3121F"] },
    availability: "released",
    collection: "vice_city_patrol",
  },
  blackwater_raider: {
    id: "blackwater_raider",
    code: 15,
    name: "Blackwater Raider",
    description:
      "A modern maritime raider: a black-and-burgundy shemagh wrapped over his head and face with gold compass roses and skull-and-cutlass art, amber wraparound goggles, a charcoal tank under a black chest rig with worn leather pouches and brass canisters, gold chains with a ship's-wheel pendant, nautical tattoo sleeves, black fingerless gloves with brass knuckles, a gold watch, a burgundy waist sash, an anchor-buckle belt, dark cargo trousers and black lace-up boots.",
    rarity: "mythic",
    modes: ["duel", "bomb", "br"],
    rigs: ["police", "terrorist"],
    // art/blender/skins blackwater.py (owner's brief and concept image, 2026-12-05): the CC4
    // "fighter" (topology and weights) drawn onto the muscular anatomy as The Champion's, but
    // athletic; the wrap built from finnishssovec's shemag, original textile art and tattoos.
    // Fitted to both rigs by his own weights: skeletons, hitboxes, animation and camera
    // unchanged. The scarf's tail down the back swings on a cloak chain (cloak_M*) and the sash's
    // two tails on robe chains (robe_A*, robe_B*), character-cloak.ts. Levels of detail
    // (skin_lods.mjs). No vest range: the battle royale draws him whole. Code 15 (14 is Officer
    // Vice's). Mythic, Blackwater Corsairs, on sale at $19.99 (owner,
    // 2026-12-05): 20261205150000_fps_blackwater_raider_skin.sql,
    // 20261205151000_store_release_blackwater_raider.sql.
    asset: "/fps/models/skins/blackwater_raider.glb",
    keepBase: { police: [], terrorist: [] },
    firstPerson: {
      gloves: "#151314",
      sleeves: "#AD7863",
      // His tanned forearm with the octopus sleeve, the gold link watch and the bead bracelet
      // painted at the wrist (blackwater.py forearm_texture).
      bareForearms: "/fps/models/skins/blackwater_raider-forearm.webp",
      // Black leather fingerless gloves (whiskey_fp_gloves.py: his skin, black leather).
      gloveMaps: {
        "shared-702d3b47b2ef": {
          map: "/fps/models/skins/blackwater_raider-gloves-rifle.webp",
          normalMap: "/fps/models/skins/blackwater_raider-gloves-rifle-normal.webp",
        },
        "shared-77627a72bccc": {
          map: "/fps/models/skins/blackwater_raider-gloves-pistol.webp",
          normalMap: "/fps/models/skins/blackwater_raider-gloves-pistol-normal.webp",
        },
      },
    },
    preview: { swatch: ["#5C0911", "#0E0B0C", "#C79436", "#3D3D2C", "#AD7863"] },
    availability: "released",
    collection: "blackwater_corsairs",
  },
};

export function isCharacterSkinId(value: unknown): value is CharacterSkinId {
  return typeof value === "string" && (CHARACTER_SKIN_IDS as readonly string[]).includes(value);
}

/** Any input → a known skin id; unknown, malformed or retired ids fall back to the default. */
export function parseSkinId(value: unknown): CharacterSkinId {
  if (!isCharacterSkinId(value)) return "default";
  return CHARACTER_SKINS[value].availability === "retired" ? "default" : value;
}

/** The skin a player is drawn in for this mode (an outfit not made for the mode: default). */
export function skinForMode(value: unknown, mode: SkinMode): CharacterSkinId {
  const id = parseSkinId(value);
  return CHARACTER_SKINS[id].modes.includes(mode) ? id : "default";
}

export function skinFromCode(code: number): CharacterSkinId {
  for (const id of CHARACTER_SKIN_IDS) if (CHARACTER_SKINS[id].code === code) return id;
  return "default";
}
