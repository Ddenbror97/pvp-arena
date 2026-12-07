/**
 * What a cosmetic may cost to draw (final performance audit, 2026-12-07; owner: "A significant
 * amount of performance may be lost through individual cosmetic assets").
 *
 * Every number is a ceiling for one asset as it ships (scripts/fps/cosmetic-audit.mjs reads the
 * files; tests/cosmetic-budget.test.ts holds every asset to this). They are set a little over
 * what the heaviest asset of each kind costs today, where that cost was measured and found to
 * be carried (Intel UHD on the low tier and RTX 2050 on the standard tier, 1 to 98 players
 * dressed: claude/final-performance-audit-2026-12-07.md). An asset over a ceiling is not
 * forbidden for ever: it is a decision, taken by raising the number here with the measurement
 * that says the game carries it.
 *
 * What the numbers protect:
 *  - Triangles and draws: up to 16 other players are drawn as full models (br-arena.ts
 *    CHARACTERS), each with an outfit, a gun, a backpack and its gear. On integrated graphics
 *    the frame's GPU time follows the triangles sent (GPU breakdown, 2026-11-28); on a fast
 *    card it follows the draws (about 10 µs of script each).
 *  - Bones: every full model's bones are uploaded every frame.
 *  - Textures: counted as the GPU holds them (4 bytes a pixel with their mip chain; nothing
 *    here is block-compressed yet). The low tier holds world textures at half size and a
 *    skin's at 1024 at most (skin-pipeline.ts), so a 4096 px picture is paid for in download
 *    and decode time without ever being shown at that size.
 */
export const COSMETIC_BUDGET = {
  /** A character skin's outfit (public/fps/models/skins/<id>.glb), per rig. */
  characterSkin: {
    /** The full model (the locker, the store, a player within 8 m). */
    fullTriangles: 37_000,
    /**
     * A skin with no levels of detail is its full model at every distance: lighter, then.
     * (Skins made before the levels and still without them: SKINS_WITHOUT_LEVELS, now none.)
     */
    plainTriangles: 22_000,
    /**
     * Levels of detail (art/blender/skins/skin_lods.mjs): by `by` metres the level drawn has
     * at most this many triangles. A fight is at 20–100 m: 16 players there are under 110,000
     * triangles of outfits, where full models would be 590,000.
     */
    levels: [
      { by: 8, triangles: 13_000 },
      { by: 30, triangles: 7_000 },
      { by: 125, triangles: 3_000 },
    ],
    bones: 78,
    /** Bones that move one vertex. */
    influences: 4,
    /** Colour 2048, normal 1024, metal/rough 512. */
    textureMB: 28,
    largestTexture: 2048,
  },
  /** The two operators everyone wears under an outfit, or alone. */
  character: { triangles: 19_500, draws: 3, bones: 70, textureMB: 64, largestTexture: 2048 },
  /** A gun in your own hands (one on screen at a time, with the arms' 68 bones). */
  firstPersonGun: { triangles: 125_000, draws: 26, bones: 68, largestTexture: 2048 },
  /** A gun in another player's hands, on a back or on the ground (up to 16 + the loot's). */
  worldGun: { triangles: 15_000, draws: 14, largestTexture: 512 },
  /** A canopy (12 near ones are drawn as models, br-arena.ts NEAR_CANOPIES). */
  canopy: { triangles: 3_700, draws: 3, largestTexture: 2048 },
  /** Helmets, vests and backpacks together (one file: each player wears up to three). */
  gear: { triangles: 45_000, draws: 11, largestTexture: 512 },
  /**
   * A weapon skin's textures by quality tier (weapon-skins.ts): colour, mask and normal, and
   * the largest side. "high" is your own gun on the standard tier, "medium" on the balanced,
   * "low" on the low tier, "world" every other player's gun; `attachments` the same for a
   * skinned optic or muzzle device.
   */
  weaponSkin: {
    textures: 3,
    largest: { high: 2048, medium: 1024, low: 512, world: 512 },
    attachments: { high: 1024, low: 512 },
  },
} as const;

/**
 * Skins made before the levels of detail (2026-12-03) and still without them: the full model at
 * every distance. This list only gets shorter: a new skin ships with levels, and a skin given
 * its levels leaves the list (the test fails either way until it is true). Empty since
 * 2026-12-07: the eight it held were given theirs from their shipped files (skin_lods.mjs,
 * weighed in the game's own poses; art/blender/skins/README.md, "Levels for the older skins").
 */
export const SKINS_WITHOUT_LEVELS: readonly string[] = [];

/**
 * Pictures over their kind's largest side, known and to be made smaller: [file, side]. The M4's
 * own model carries one 4096 px picture (16 times the pixels of the largest any tier shows).
 */
export const OVERSIZED_TEXTURES: ReadonlyArray<readonly [string, number]> = [
  ["m4a1-authored.glb", 4096],
];
