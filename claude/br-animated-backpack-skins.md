# Premium Animated Backpack Collection: Molten Core, Cosmic Infinity, RGB Hyperdrive

Branch `feat/br-animated-backpack-skins`. Owner's brief (2026-12-05): three animated backpack skins
for the battle royale, each working on all three backpack levels. **Released at $9.99 each** on the
owner's word ("put backpacks in the store, 9,99 each"): migration 20261205020000.

![The nine combinations](backpack-skins-qa/nine-combinations.jpg)

## 1. What was built

| Skin | Look | Animation |
|---|---|---|
| **Molten Core** (`molten_core`, product `molten_core_backpack`) | Black and charcoal obsidian plates with relief. Large magma channels, medium branching fractures, fine cracks. Scorched red-brown around the hot channels. Gunmetal hardware with orange edges. Black webbing with ember stitch lines. | Heat drifts through the rock as two noise fields at different speeds and headings. Brighter magma pulses travel along the channels. The crust stays still. |
| **Cosmic Infinity** (`cosmic_infinity`, `cosmic_infinity_backpack`) | Deep-space nebulae in midnight blue, violet, magenta, cyan and warm pink, with dark dust lanes. Two star layers at depth. A spiral galaxy centerpiece on the outer face. A lit planet with an atmosphere rim on levels 2 and 3. | The nebula layers drift at different speeds. The far layer slides against the near one with the view (parallax, no ray marching). The galaxy turns once in two minutes. Stars twinkle gently and never flash. |
| **RGB Hyperdrive** (`rgb_hyperdrive`, `rgb_hyperdrive_backpack`) | Liquid rainbow chrome over 90 %+ of the panels: the full spectrum visible at once, bright saturated crests, dark violet valleys. A mirrored studio and thin-film colour shift with the angle. Dark fabric and hardware stay dark. | A domain-warped flow field. The waves travel and bend, and the hue runs along them. No strobing and no whole-pack colour cycling. |

- All three are Mythic, in the Elemental Energy collection.
- Each skin is **one** cosmetic and **one** product. It unlocks the look on levels 1, 2 and 3.
- The level a player loots decides the model and capacity. The skin only decides how that model is drawn.

## 2. Audit of the existing system, and the choices it led to

- **Models.** `gear.glb` has `backpack-1`, `backpack-2` and `backpack-3`:
  - Level 1: one mesh, 845 vertices.
  - Level 2: two meshes, 1,873 vertices.
  - Level 3: one mesh, 6,154 vertices.
  - Each has one material with a 512 px photo texture and a normal map.
  - There is **no LOD**: the worn packs are a single model each.
  - `character-gear.ts` fits them on the `Spine2` bone per character kind, presses them to the body (`slimModel`), and shows the level from the row's gear bits 4–5.
- **UVs.** The packs are photo-scanned. Their UV atlases are cut into hundreds of small islands (level 3 especially). A pattern painted in UV space would break at every island, and re-unwrapping three scanned meshes would change the assets the brief says to preserve. So the skins are laid in each pack's own space, projected on three planes and blended by facing (triplanar):
  - nothing stretches across a seam;
  - the pattern is stable on the pack while the wearer moves (no swimming);
  - each level gets its own scale and composition from one shared set of tiling textures.
  - No UVs or geometry were changed.
- **Construction kept.** Every skin keeps the pack's own normal map (seams, webbing, zippers, stitching, folds) and the shading from its photo texture. The trim, strap and hardware masks are derived at run time:
  - the photo's darkest texels (relative to each pack's own mean) and the strap side behind the back panel are drawn as trim;
  - level 2's black mesh fabric material is all trim;
  - level 3's light, unsaturated texels (buckles, hooks) are drawn as gunmetal hardware.
- **Reused infrastructure:**
  - the parachute skin's pipeline end to end: two bits in the BR player row, a ticket claim, an ownership-checked RPC, Locker equip, Store category and 3D preview;
  - the weapon skins' approach: one shared clock uniform read at draw time, tiered material variants, fade-out by on-screen size;
  - `asset-cache.ts` for downloads;
  - the arena's shader warm-up.
  - No new equipment or settings system.

## 3. Level adaptation (`backpack-skin-material.ts` LEVEL_LOOK)

| | Level 1 (daypack) | Level 2 (assault pack) | Level 3 (three-day pack) |
|---|---|---|---|
| Molten Core | A bold channel network at a scale readable on the small pack | Denser fractures across the pouches; black mesh harness | The largest pack's longest channels and most crust detail; gunmetal buckles |
| Cosmic Infinity | A compact galaxy centred on the face, nebula around it | A galaxy on the lower pouch, a small planet beside it | The widest galaxy (top pocket), the largest planet, the most nebula depth |
| RGB Hyperdrive | Waves scaled down to its size | Richer composition across its pouches | The largest waves, the most iridescent hardware |

The colours, animation, strap, trim and hardware treatments are the same on every level, so all three read as one collection.

## 4. Integration

- **Registry:** `src/lib/fps/backpack-skins.ts`.
  - Codes 1–3. Bits 26–27 of the BR player row's gear field (`BR_PACK_SKIN_UNIT`), above every existing bit.
  - Tested against every combination of the levels, laser, Painkillers, character, parachute, weapon and Karambit bits. The field stays below 2^31.
- **Ticket and room:**
  - `fps_backpack_skin` resolves the skin and checks ownership (the requested skin if owned; any skin for an admin testing; otherwise the equipped owned one).
  - The claim is `pack`. `verifyAdmission` drops unknown or default ids without refusing the player.
  - The room keeps the skin from boarding to the end of the match (`workers/fps/br.ts`, as for the parachute). Bots never have one.
- **Client:**
  - `fitCharacterGear` draws the worn level in the row's skin.
  - Your own figure and inventory picture use the ticket's skin (`setOwnPack`).
  - Upgrading, downgrading or re-equipping a pack keeps the skin. No pack shows none.
  - A pack on the ground keeps the default look for everyone: ground loot is unchanged.
- **Network:** nothing new. The two bits ride in the gear field, which is sent with the player and on a change only. No animation time or material parameter is ever sent.
- **Store and My Locker:**
  - A Backpacks category.
  - The preview is the game's own pack in the live, animating material, with **Level 1 / Level 2 / Level 3** buttons, front, side and back angles, and drag to rotate. It draws at up to 30 fps while open.
  - "One skin. All three backpack levels." appears in the purchase dialog.
  - My Locker has a Backpacks section: equip or unequip, applied from the next match.
- **Database:** `supabase/migrations/20261205010000_fps_backpack_skins.sql`.
  - Adds the `backpack_skin` type and kind, three cosmetics (**inactive**) and three products (**hidden, unavailable, blocked** by `release_blocker`).
  - The price column must be 1–50,000, so it holds a $9.99 placeholder that is never charged while a product is unavailable. **No final price is set.**
  - Adds `user_prestige.equipped_backpack_skin_id`, `locker_equip_backpack`, `fps_backpack_skin`, and `store_catalog` (`owned_backpacks`, `equipped_backpack`).
- **Testing in a match:** `?pack=<id>` on the BR page. Admins may wear any skin.

## 5. Performance

All of these numbers come from headless Chromium on **SwiftShader** (a software rasterizer): they are relative numbers only, not a graphics card. The tool is `scripts/br/backpack-check/capture.mjs --bench`, with the packs alone, each skin against the default pack. Raw results are in `backpack-skins-qa/bench/`.

| Scene (high tier) | Default | Molten | Cosmic | RGB | All three mixed |
|---|---|---|---|---|---|
| 10 packs at 8 m (gameplay framing) | 62.5 ms | 71.8 ms (+15 %) | 73.5 ms (+18 %) | 54.9 ms (−12 %) | 63.2 ms (+1 %) |
| 25 packs at 8 m | 143 ms | 166 ms (+16 %) | 179 ms (+25 %) | 128 ms (−16 %) | 155 ms (+2 %) |
| 1 pack filling the picture | 14.1 ms | 32.4 ms | 32.4 ms | 20.4 ms | 30.9 ms |

Medium and low tiers at 8 m, 50 packs:

- medium: molten +1 %, cosmic +10 %, RGB −19 %;
- low: every skin cheaper than the default pack (−10 to −23 %).

The skins' material is a plain standard material. The default level-2 pack uses a physical material with a specular texture, which is why RGB costs less than the default.

What this means and what it does not:

- **Draw calls, triangles and geometry: unchanged.** The same meshes are used, so there is one draw per mesh as before.
- **Programs:** at most 9 (3 looks × 3 tiers); a machine compiles only its own tier's 3, behind the loading screen.
- **Network: unchanged.**
- **Downloads:**
  - 1.3 MB of shared textures (both tiers). A machine fetches only its own tier: 0.45–0.9 MB for the skins actually in view.
  - Nothing is fetched until someone in view wears a skin.
  - Store art: 0.4 MB, loaded only on the Store page.
- **GPU cost:** it scales with the pixels a skinned pack covers. In these pack-only scenes the costliest skin (Cosmic, high tier) adds 18–25 % to the cost of drawing the packs themselves. A pack at gameplay distance covers well under 1 % of the screen, so its share of a whole battle royale frame is far smaller. **That share was not measured in a full match or on a real GPU.**
- Optimisations made during the work:
  - triplanar planes that hardly count are skipped (about 1.3 reads per texture instead of 3);
  - the dust is in the nebula's alpha;
  - the planet is sampled only where it is.
  - Measured effect: five packs filling the picture, Molten went from 109 to 70 ms and Cosmic from 136 to 89 ms (the default pack drew in 58–62 ms in the same runs). At 25 packs at 8 m, Cosmic went from +38 % to +25 %.
- **Not measured:**
  - real GPUs (Intel UHD class included);
  - Chrome versus Firefox;
  - 1 % low FPS in a real match;
  - GPU memory;
  - cold versus warm cache over a real network.
  - The brief's 2 % frame-time budget is therefore **unverified**. If a real-GPU profile shows Cosmic over budget, it can drop its second nebula layer on the high tier (the medium tier's look).

## 6. Quality scaling and stability

- **Tiers follow the game's own** (`quality-tier.ts`):
  - high: triplanar, two cloud or heat layers, parallax depth, lava relief;
  - medium: triplanar, one layer;
  - low: the facing plane only (one read per texture), half-size textures, no relief, the same colours and motion.
  - Every tier is still recognisably the skin (see `*-lights-tiers-distance.jpg`).
- **Distance:** fine cracks, stars, relief and sharp chrome highlights fade by the pattern's size on screen (`fwidth`). There is no material swap, so nothing pops. Every texture is mipmapped with 4× anisotropy.
- **Animation** runs on the clock, so its speed does not depend on FPS. Every period divides the 600 s loop, so there is no visible jump.
- **Emissive light** never makes the pack a light source: no lights are attached. It is depth-tested like any opaque surface, so it never shows through walls. Its brightness is held so the material's detail still shows at night (see the `dark` shots).
- **Purely cosmetic:** no capacity, collision, hitbox, movement, visibility or fog change. The tests check that capacity and worn levels are unaffected.

## 7. Validation

- **Screenshots** (`claude/backpack-skins-qa/`):
  - all nine combinations from the front, rear, side and three-quarter, plus a close-up (`*-views.jpg`);
  - daylight, indoor, shadow and dark lighting, high and low tiers, medium and long distance (`*-lights-tiers-distance.jpg`);
  - worn on the Police and Terrorist rigs at every level (`*-worn-levels.jpg`);
  - level 3 in the run, sprint, crouch, crouch-walk, prone, crawl, swim, parachute, bike seat, zip-line, jump and death poses (`*-poses.jpg`);
  - **every registered character skin**: 14 skins on both rigs (`every-character-skin.jpg`);
  - side by side with the three references (`reference-*.jpg`).
- **Videos:** `*-realtime.mp4` and `*-timelapse-4x.mp4`, 8 s each, rendered from the game's material with the pack turning slowly. Frame-to-frame change is smooth: 3–5 levels of mean pixel difference a frame.
- **Tests:**
  - `tests/fps-backpack-skins.test.ts`, 17 tests:
    - the registry and its fallbacks;
    - the row bits against all other bits;
    - upgrade, downgrade, removal and re-equip keep the skin;
    - capacity is unchanged;
    - admission keeps only known skins; resolution falls back to the default on any failure;
    - the Store catalog;
    - the migration is unpublished;
    - all nine materials resolve; the default and unknown skins restore the pack;
    - a clone of a skinned pack is set right; stand-in packs are left alone;
    - one program per look and tier, with every shader hook present;
    - one shared clock;
    - no download during warm-up; a missing texture is safe;
    - asset sizes.
  - DB tests (CI only, needs Postgres):
    - the skins are hidden and unbuyable while unpublished; admins can test them;
    - after a simulated release, one purchase, a refused second purchase, equip and sign; the slot is separate from outfits;
    - the new functions are in the security allow-list.
- **Run here** (vitest is not installable in this sandbox, so a small local stand-in for `describe`, `it` and `expect` was used):
  - `fps-backpack-skins` 17/17, `fps-parachute-skins` 10/10, `fps-ticket` 3/3, `br-match` 16/16, `br-render-budget` 16/16, `br-carried-row` 4/4, `fps-skin-lod` 4/4, `br-building-movement` 12/12, `fps-rope-climb` 12/12, `fps-hit-effects-modes` 9/9.
  - `fps-character-skins` and `fps-weapon-skins` need `vi` mocks; they are left to CI with the DB suite.

## 8. Not verified (needs a person or real hardware)

- Real browsers and GPUs (Chrome and Firefox, Intel UHD), anti-aliasing on and off, a live match with many players. The shots are from the game's code and character rig in a headless renderer, not from a running match.
- Vehicle and airplane seats, entry and exit, the spectator camera and the inventory picture in the running game. The code paths are the same `fitCharacterGear` call, but they were not captured.
- The strap detection is approximate: the scanned packs have no strap material of their own. On RGB the straps' outer padding keeps most of the coat, as the brief asks.

## 9. Release

Done on the owner's word (2026-12-05): `20261205020000_fps_backpack_skins_release.sql` makes all three cosmetics active and all three products visible and available at **$9.99**, with the blocker cleared and none featured. To change a price later, use the admin console.

The game side needs no further change.

Deploy the site, the BR Worker and the migration together: the room must keep the `pack` claim and the client must read bits 26–27.
