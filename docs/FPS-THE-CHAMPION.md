# The Champion (legendary character skin, Hall of Champions)

Owner's brief and reference image, 2026-12-04. Internal id `the_champion`, code 12. Unreleased:
`availability: "dev"` (admins only) and an inactive cosmetic until the owner approves the look,
performance and price (suggested $19.99).

An original fictional heavyweight boxing champion. He is not modelled on any real boxer: the
face, beard, scars and tattoos are designed here, and nothing carries a real fighter's name,
likeness or branding. No model from a commercial game, no paid asset, and no AI-generated or
NoAI-tagged download was used.

![Reference beside the build](the-champion/compare-reference.webp)

## Reference analysis

The brief asked for "Mythic"; the game has no Mythic tier, so the owner chose Legendary
(2026-12-04). The name is only "The Champion" (owner).

| Area    | Reference                                                                               | Build                                                                                                                                                 |
| ------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Face    | Dark brown skin, heavy brow, broad nose, thick black beard, scars, sweat                | A bust's face grafted onto the body, then a heavier brow, broader nose, jaw and chin; a full beard as a lifted, painted shell; two scars; sweat sheen |
| Build   | Heavyweight, very muscular                                                              | The base drawn onto a muscular anatomy, then thicker neck, traps, chest, arms and thighs, inside the base characters' hitboxes                        |
| Tattoos | Dark ornamental tattoos on the arms, chest and legs                                     | Original designs: lions, crowns, laurels and bands, painted on the skin and on the first-person forearms                                              |
| Robe    | Black satin hooded robe, open front, gold embroidery and laurels, gold lapels and cuffs | Built on the body: open front, elbow sleeves, gold lapels and cuffs, gold laurel garlands, satin sheen, a gold-edged hood round the head              |
| Back    | Crown, laurel wreath, "THE CHAMPION", glove emblem                                      | Crown, open wreath, THE CHAMPION lettering (DejaVu Serif Bold) and two gloves on the back; a great wreath and crown on the skirt                      |
| Hem     | Gold fringe                                                                             | A gold fringe band on the skirt's hem                                                                                                                 |
| Trunks  | Black trunks with gold stripes and a crown                                              | Closed trunks, gold bands at the waist and hem, laurels and a gold crown                                                                              |
| Belt    | A large gold championship belt with a lion, crown, laurels and red stones               | A 3D belt: band, centre plate with the lion relief, the crown over it and the wreath round it, side plates and red stones                             |
| Chain   | Heavy gold chain with a lion medallion                                                  | A gold chain (links in the texture) and a disc medallion with a lion relief                                                                           |
| Hands   | White distressed hand wraps, fingers free                                               | Wraps painted on the hands' own skin, lifted slightly; fingers bare; the same in first person                                                         |
| Boots   | Black-and-gold high-top boxing boots, gold laces, lion ornaments                        | High-top boots fitted to each rig's own feet: black with gold trim, gold laces and eyelets, lion reliefs, black rubber soles                          |

Known differences from the reference (see the sheets): the robe's front is plainer (gold lapels,
cuffs and garlands, not the reference's dense all-over embroidery); the hood is black with a gold
rim rather than embroidered; the beard reads as one dense mass from close up; the tattoos are
subtle from a distance; in the game's aim pose the robe's sleeve stretches at the shoulder (the
sleeve follows the upper arm's weights).

![Details](the-champion/details.webp)

## Assets and licences

Every third-party source is CC BY 4.0 or CC0 (commercial use allowed). Each was checked on its
Sketchfab page: downloadable, not tagged NoAI, not marked AI-generated. Credits are in
`public/fps/models/ATTRIBUTION.md`, and each licence is in
`art/blender/skins/sources/<folder>/license.txt`. The full manifest (files, sources, changes,
fonts, everything evaluated and not used, what was not found) is
`art/blender/skins/the_champion.licenses.json`. Nothing was bought.

| Folder     | Model                                                                                                                                               | Author                        | Licence | Ships as                                                                         |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | ------- | -------------------------------------------------------------------------------- |
| `fighter`  | [Mr Sexy Man (Fighter with 13 Animations)](https://sketchfab.com/3d-models/mr-sexy-man-fighter-with-13-animations-127cc242790c422fb9599f774b1c9642) | Jungle Jim                    | CC BY   | topology, skin weights, hands and feet (shared with Mad Joker for topology only) |
| `anatomy`  | [Male base muscular anatomy](https://sketchfab.com/3d-models/male-base-muscular-anatomy-0954aa04666d45aab9633009318f7b66)                           | Harshit Prajapati             | CC BY   | the body's shape (a target only; none of its triangles ship)                     |
| `bust`     | [African Male Bust](https://sketchfab.com/3d-models/african-male-bust-99e84a66505544d0b100516da6303eb8)                                             | Nick Scott                    | CC BY   | the face and its maps, reshaped into his own                                     |
| `lionhead` | [(FREE) Golden Lion Head Sculpture](https://sketchfab.com/3d-models/free-golden-lion-head-sculpture-ad94817c0b6f4960be1a3b301cae29e2)               | TahmidTauz                    | CC BY   | the belt's and medallion's lion; the lion reliefs and tattoo ink                 |
| `crown`    | [A royal crown – a prop](https://sketchfab.com/3d-models/a-royal-crown-a-prop-fcd365eacab747d58b8a54ccd178bcb4)                                     | Virtual Museums of Małopolska | CC0     | the crown over the belt's lion; the crown tattoo's ink                           |
| `laurel`   | [Laurel Wreath](https://sketchfab.com/3d-models/laurel-wreath-3f68ca39015b421299d2b05a9ae189af)                                                     | Sleepingcattoo                | CC BY   | the wreath round the belt's lion                                                 |

Font rendered into the robe's texture: DejaVu Serif Bold ([licence](https://dejavu-fonts.github.io/License.html)).

Evaluated and not used: 18 more downloads (boots, robes, chains, belts, base meshes, a bandaged
hand, a bearded head), each with its reason in the manifest. Not found or excluded: the belt
named in the brief (deleted from Sketchfab before download), copies of real title belts, models
of real fighters, ripped game models, and AI-generated or NoAI models.

Original work (modelled and painted here): the face's features, beard, stubble, scars and sweat;
every tattoo; the robe and hood with all their embroidery, lettering, emblem and fringe; the
trunks; the belt's band, plates and stones; the chain and medallion disc; the hand wraps; the
boots; every texture; the robe's bones and weights; the levels of detail; the first-person maps.

## Build

`art/blender/skins/champion.py` (Blender 5.3 as a Python module, in the cloud container; see
`art/blender/skins/README.md`), with `champion_body.py` (body and face), `champion_design.py`
(the outfit) and `champion_tex.py` (the atlas). The Sakura Rogue and Mad Joker pipeline: built in
the fighter's bind space, fitted to the Police and Terrorist skeletons by his own weights, every
garment a closed solid over what it covers, the skin under the clothes cut away. The robe and
hood are single sheets given thickness, a lining and a rim (`solidify`). One material, one 2048
atlas (colour, normal, roughness and metalness). The skeletons, bone names, hitboxes, camera and
animations are the game's own and unchanged.

Shipped file: `public/fps/models/skins/the_champion.glb`, 3,107,428 bytes (the test limit is
3 MiB, 3,145,728 bytes), 1 material, 3 webp images.

### The robe's bones

The robe's skirt swings on eight cosmetic bones per rig, `robe_A1` to `robe_D2`: four chains
of two bones hung from the hips (front left and right at ±80°, back left and right at ±150°),
weighted from the waist down to the hem, blended with the thighs' weights so the skirt follows
the legs. `src/lib/fps/character-cloak.ts` swings them as it does the cape (no cloth
simulation): stiffer and with a smaller swing than the cape, each chain swinging outward from
the hips, and no lay-back when seated. `COSMETIC_BONE` (`character-skin-mesh.ts`) now matches
`cloak_*` and `robe_*`. Hitboxes come from the game's own bones only.

## Levels of detail

`art/blender/skins/skin_lods.mjs` adds three levels per rig (`--levels
12000:0.006,5200:0.018,2500:0.027`). The gems, laurels, crown, medallion, beard, wraps, fringe
and lion reliefs leave after LOD2 (`LOD_RANGE`); the boot collars are locked so the shins stay
closed.

| Rig       | LOD0   | LOD1            | LOD2            | LOD3            |
| --------- | ------ | --------------- | --------------- | --------------- |
| Police    | 32,476 | 11,998 from 8 m | 6,712 from 28 m | 2,499 from 42 m |
| Terrorist | 32,449 | 11,991 from 8 m | 6,797 from 28 m | 2,514 from 42 m |

Brief: LOD0 under 35k, LOD1 10–15k, LOD2 4–7k, LOD3 1.5–3k. All in range.

![Levels of detail](the-champion/lods.webp)

## Checks

Run on the shipped file, both rigs (`hole_check.py --escape --lod N` in rest, aim and crouch;
`gap_check.py --lod N` in rest, aim and turn), 2026-12-04. The robe's bones are folded into the
hips for the checks (`skinlib.fold_robe`).

- Gaps at the head and neck: 0 see-through rays on every level, both rigs.
- Holes, LOD0 and LOD1: 0 rays on the torso, arms and legs in every pose, both rigs.
- Holes, LOD2 and LOD3: 0 on Police. On Terrorist, rest pose only, 1 to 2 rays of about 3,700
  at each upper arm. They start inside the robe, between the skirt and the back, and leave
  through the open hem: no camera can stand there. Aim and crouch are 0.
- `check_skin.py --no-base` renders rest, aim, crouch, arms-up, seated (bike) and prone.
- No alpha cards: nothing sorts or shimmers.

![Poses](the-champion/poses.webp)

## Performance

Skin preview harness (`capture.mjs --bench`), software WebGL (SwiftShader), mixed seats at
several distances, the same scene for each skin. Frame times are only comparable inside a row.

| Players | Default             | Mad Queen           | The Champion        |
| ------- | ------------------- | ------------------- | ------------------- |
| 1       | 2.8 ms              | 2.2 ms              | 2.4 ms              |
| 10      | 22.9 ms             | 23.8 ms             | 25.6 ms             |
| 25      | 31.6 ms             | 35.3 ms             | 36.8 ms             |
| 50      | 38.0 ms (551 draws) | 35.5 ms (501 draws) | 34.2 ms (501 draws) |

He draws in 9 calls per player (one material), the same as Mad Queen. He has more triangles at
LOD0 (32.5k), and the levels bring that down from 8 m.

## Store, locker and first person

- Registry: `src/lib/fps/character-skins.ts`, `the_champion`, code 12, legendary, all modes,
  both rigs, `availability: "dev"`, collection `hall_of_champions`. Code 10 is Mad Queen's; 11 is
  kept for the Undertaker (in progress on another branch).
- Store art: `public/store/skins/the_champion-card.{webp,avif}` and
  `the_champion-hero.{webp,avif}` (`node scripts/store/render-previews.mjs the_champion`).
- Database: `supabase/migrations/20261204120000_fps_the_champion_skin.sql` adds the cosmetic
  inactive (`active = false`). It has not been applied. No store product is added.
- First-person wraps: white wraps to the knuckles, fingers bare, in the game's two shared glove
  layouts (`the_champion-gloves-{rifle,pistol}[-normal].webp`, `whiskey_fp_gloves.py
--leather=0.82,0.8,0.753 --cover=0.1 --nail=0.55,0.4,0.34`, his skin 0.357,0.235,0.176).
- First-person forearms: `the_champion-forearm.webp` (his skin and tattoos).

## Tests

- `tests/fps-character-skins.test.ts`: code 12, name, rarity, availability, collection; eight
  robe bones per rig matching `COSMETIC_BONE`; the licence manifest's files exist, its sources
  are CC BY or CC0 with committed licences and credits; plus the shared checks (file size,
  budgets, levels, one material, textures).
- `tests/fps-character-cloak.test.ts`: the robe's four chains are found and hang at rest; a
  runner's trail stays well below the cape's swing; lying prone, no chain swings in through the
  legs; seated, the robe hangs (the cape's lay-back is the cape's alone); a cape and a robe on
  one character each keep their own tuning. The cape's own tests are unchanged.

## Release

Not released. To release after the owner approves: apply the migration, set it active, add a
store product, and set `availability: "released"` (as Mad Joker's
`20261203215100_store_release_mad_joker.sql`).
