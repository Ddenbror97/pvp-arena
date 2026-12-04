# The Undertaker — Reaper Marshal (mythic character skin, Dark Frontier Collection)

Owner's brief and reference image, 2026-12-04. Internal id `the_undertaker`, skin code 11,
rarity **Mythic** (new, above legendary). **On sale at $19.99** (owner, 2026-12-04).

## Reference analysis

A Gothic Western gunslinger: black and burgundy, tarnished silver, brown leather. The build
follows the image and the brief's list item by item.

| Area      | Reference                                                                       | Build                                                                                                                                                                                                      |
| --------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hat       | Black cowboy hat, engraved silver skull on the band, dark red feathers          | MadeByYeshe's hat fitted to his head and dyed black; an original band, a silver skull (PolyOne's skull, decimated) and three widened dark red feathers                                                     |
| Face      | Weathered, scarred, deep-set eyes                                               | His own head (CC4 fighter) reshaped: deeper sockets, heavier brow and jaw; weathered skin, two scars, darker brows                                                                                         |
| Mask      | Black lower-face mask with a skull pattern                                      | An original cloth mask modelled 2.5 mm off the face, a 1.5 mm shell; a painted skull print (maxilla, nose cavity, cheek hollows, teeth rows, jaw line)                                                     |
| Hair      | Long dark brown hair                                                            | A closed curtain round the back and sides with separate locks over it and two framing the face (solid, no alpha cards)                                                                                     |
| Scarf     | Burgundy scarf                                                                  | A closed roll round the neck and a bib down the chest, burgundy wool                                                                                                                                       |
| Duster    | Long black leather duster: torn burgundy lining, torn hem, Gothic cross on back | sui's Long Leather Coat warped onto him, the skirt swept back and lengthened, the hem torn into tongues, the inside a quilted burgundy lining; a Gothic cross in a ring on the back, seams, wear and slits |
| Shoulders | Engraved silver shoulder pieces                                                 | Two-layer engraved steel plates on each shoulder, rigid on the upper arm                                                                                                                                   |
| Chest     | Crossed bandoliers with brass cartridges                                        | Two crossed leather bandoliers, a row of brass cartridges on each                                                                                                                                          |
| Waist     | Layered brown belts, a big skull buckle                                         | A waist belt with a silver plate and skull, and a tilted gun belt over it with its own buckle                                                                                                              |
| Thighs    | An empty holster on each thigh                                                  | Blue Spirit's Western holster (holster only), mirrored, each on a drop strap and a tie-down; empty (the weapon is the player's)                                                                            |
| Trousers  | Black reinforced trousers                                                       | Closed trousers, black twill with double knees and seat, tucked into the boots                                                                                                                             |
| Knees     | Engraved knee armour with crosses                                               | Engraved steel plates with a cross, each on two straps                                                                                                                                                     |
| Forearms  | Leather forearm guards with engravings                                          | Tooled brown leather guards over the sleeves, two straps with silver buckles each                                                                                                                          |
| Hands     | Black fingerless gloves, silver skull rings                                     | Gloves painted on his hands (fingers bare from the middle joint); silver rings with skulls on the left middle and right ring fingers                                                                       |
| Boots     | Heavy black boots with straps, buckles and engraved shin armour                 | Adel Belloulhi's Steel Cap Boot (boot, straps, buckles) fitted to each rig's feet; an engraved steel shin guard with a cross on each shaft                                                                 |

Proportions: an adult male of the fighter base; height and joints stay the base characters'
(hitboxes, camera and animation unchanged). Colour, roughly: black leather and cloth 60 %,
brown leather 15 %, burgundy 10 %, steel and silver 8 %, skin 5 %, brass and red 2 %. Dark like
the Shadow Operator: no brighter than other operators, so no visibility advantage either way.

## Assets and licences

Every model used is CC BY 4.0 (commercial use, modification and redistribution in a game allowed
with credit). The coat, holster and boot pages were checked on 2026-12-04: CC BY 4.0,
downloadable, no NoAI tag, made by hand (Blender, ZBrush, Substance Painter). The fighter, the hat
and the skull were already in shipped skins (Mad Joker, Whiskey Rose, Azrael) and checked then.
Nothing was bought, nothing comes from a commercial game. Credits:
`public/fps/models/ATTRIBUTION.md`; manifest: `art/blender/skins/the_undertaker.licenses.json`
(the test checks every file exists and every licence and credit is there); each licence:
`art/blender/skins/sources/<folder>/license.txt`.

| Folder              | Model                                                                                                                                               | Author         | Ships as                                |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | --------------------------------------- |
| `fighter`           | [Mr Sexy Man (Fighter with 13 Animations)](https://sketchfab.com/3d-models/mr-sexy-man-fighter-with-13-animations-127cc242790c422fb9599f774b1c9642) | Jungle Jim     | body, head, hands and their weights     |
| `cowboyhat`         | [Cowboy Hat](https://sketchfab.com/3d-models/cowboy-hat-15fd37f4e03c447b995b5851cac52801)                                                           | MadeByYeshe    | the hat                                 |
| `skull`             | [Free Pack - Human Skull](https://sketchfab.com/3d-models/free-pack-human-skull-16c47e71dc594ae2ac81ed99a8e3f94c)                                   | PolyOne Studio | the skulls on the hat, buckle and rings |
| `ut_long_coat`      | [Long Leather Coat](https://sketchfab.com/3d-models/long-leather-coat-764454f39058428aa156b12020df27d1)                                             | sui            | the duster (geometry; repainted)        |
| `ut_holster`        | [Western Holster](https://sketchfab.com/3d-models/western-holster-106f20f3b8f2451680602814585bf5d8)                                                 | Blue Spirit    | the two holsters                        |
| `ut_steel_cap_boot` | [Steel Cap Boot](https://sketchfab.com/3d-models/steel-cap-boot-a25f2b93c2904282a91e9388527ee998)                                                   | Adel Belloulhi | the boots                               |

Downloaded and evaluated, not shipped (24 models, all CC BY 4.0, listed in the manifest): the
other hats, hair, masks, scarves, buckles, bracers, feathers, cartridges, rings, crosses, knee
and leg armour, boots, coats and first-person arms. Original parts beat them on fit, triangle
budget or closed geometry.

Original work: the mask and its skull print, the hair, the waistcoat, the scarf, the trousers,
both belts and the buckle plate, the bandoliers and cartridges, the drop straps and tie-downs,
the knee, shoulder and shin plates and straps, the forearm guards, the rings' bands, the hat
band and feathers, every garment texture, the levels of detail and the first-person maps.

## Build

`art/blender/skins/undertaker.py` (with `undertaker_design.py`, `undertaker_coat.py`,
`undertaker_tex.py`; Blender 5.3 as a Python module, about 30 s). The Mad Joker pipeline: the
fighter is read in his bind pose, every part is designed on him, weighted from his skin and
fitted to the Police and Terrorist skeletons by those weights; the skin under the clothes, the
mask and the hat is cut away. The coat is cleared off everything under it (2 of about 4,000
points stay a hair short) and its lining kept inside the leather. One material, one atlas
(colour 2048, normal 1024, metal-rough 512). Skeletons, bone names, hitboxes, camera and
animations are the game's own and unchanged.

Shipped file: `public/fps/models/skins/the_undertaker.glb`, 2,690,256 bytes (test limit 3 MiB).
Weights: none unweighted, none over four bones, no foreign bones, on both rigs.

## The coat's motion

Eight cosmetic bones, `coat_A1..D2`: four chains of two round the hips (his left side, back
left, back right, his right side), each from the belt to above the knee and on to the hem,
parented to Hips and added to each rig in the skin file only. The game binds them like Azrael's
cloak bones (`COSMETIC_BONE` in `character-skin-mesh.ts`) and swings them in
`src/lib/fps/character-coat.ts`:

- each chain hangs toward gravity plus the air it moves through (it trails behind a runner,
  lifts in a fall), with a frame-rate independent spring and a bounded swing;
- the leg on its side pushes it: the chain stays outside the thigh (and the shin, for the lower
  bone) along its own outward direction, so a stride, crouch or kneel lifts the skirt over the
  leg instead of through it;
- it never swings in through the body (at most a little inside its rest; prone, almost none).

No cloth simulation and nothing over the network: every client computes it from what the
character is already doing. Eight bones and a few quaternions per frame.

## Levels of detail

`skin_lods.mjs` (run by the build, `--levels 13000:0.006,6000:0.02,2600:0.072`):

| Rig       | LOD0   | LOD1            | LOD2            | LOD3             |
| --------- | ------ | --------------- | --------------- | ---------------- |
| Police    | 36,423 | 12,999 from 8 m | 5,978 from 19 m | 2,952 from 110 m |
| Terrorist | 36,432 | 12,994 from 8 m | 5,971 from 19 m | 2,995 from 111 m |

In the game (skin preview harness, `capture.mjs --lods`; triangles include the weapon):

| Distance | 70° view | 4x scope |
| -------- | -------- | -------- |
| 3–6 m    | LOD0     | LOD0     |
| 10–16 m  | LOD1     | LOD0     |
| 22–90 m  | LOD2     | LOD0–1   |
| 110 m +  | LOD3     | LOD2     |

Police triangles per level: 48,788, 25,364, 18,343; Terrorist: 43,026, 19,588, 12,565.

Targets from the brief: LOD0 30–40k, LOD1 12–18k, LOD2 5–8k, distant 1.5–3k. As Mad Joker's:
small parts leave after LOD1 or LOD2 (`LOD_RANGE`: rings, skulls, cartridges, then feathers,
straps, buckles, knee, shoulder and shin plates), the aim, crouch and arms-up shapes weigh in
(`LOD_POSES`) and the skin's cut edges stay put. Two things are his own:

- **A dark core at LOD2 and LOD3**: under the clothes his body is hollow, and the far levels'
  coarse collapses opened slits at the shoulders and ankles. Those levels draw a small closed
  tube along the spine, each upper arm, thigh and shin, about half as deep as the innermost
  layer, rigid on its bones, in black leather and kept whole (140 triangles). LOD0 and LOD1
  never draw it.
- **A mask backing at LOD2 and LOD3**: a coarse black sheet under the mask, so where the thin
  mask folds at 7 cm of error the hole stays black.

## Checks

Shipped file, every level, both rigs, 2026-12-04:

- Holes (`hole_check.py --escape --lod N`, torso, upper arms, forearms, thighs, shins; rest, aim,
  crouch): **0** see-through rays on LOD0, LOD1, LOD2 and LOD3, Police and Terrorist.
- Head and neck (`gap_check.py --lod N`, rest, aim, turn): **0** on LOD0, LOD1 and LOD2, both
  rigs. LOD3: 11 of 16,020 rays on Police and 1 of 13,500 on Terrorist, at the sides of the jaw
  under the turned head where the hair and the mask's edge fold. LOD3 is drawn from 110 m, where
  a pixel is about 13 cm (1080p, 70°): below one pixel.
- Clipping: the coat is cleared off every layer under it at rest (2 points short), and the coat
  bones keep the skirt outside the legs in motion (`tests/fps-character-coat.test.ts`); pose
  sheets in all 15 game poses looked clean.
- No transparent parts (no alpha cards): nothing sorts or shimmers.

## Performance

Skin preview harness (`capture.mjs --bench`), software WebGL (SwiftShader), mixed seats at
several distances, the same scene per row; compared with Mad Joker (on sale, 33.8k LOD0).

| Players | Mad Joker                  | The Undertaker             |
| ------- | -------------------------- | -------------------------- |
| 1       | 3.0 ms (9 draws, 46k tris) | 3.1 ms (9 draws, 49k tris) |
| 2       | 10.1 ms                    | 9.8 ms                     |
| 10      | 36.1 ms                    | 32.8 ms                    |
| 25      | 42.9 ms                    | 46.8 ms                    |
| 50      | 53.2 ms (501 draws, 2.16M) | 51.4 ms (501 draws, 2.29M) |

Triangles include the weapons and the scene. The differences are within the harness's run-to-run
noise on software rendering.

He draws in 9 calls per player, one material, the same as Mad Joker. LOD0 has 8 % more
triangles than Mad Joker's, but the levels take over from 8 m.

## Store, locker and first person

- Store art: `public/store/skins/the_undertaker-card.{webp,avif}` and
  `the_undertaker-hero.{webp,avif}` (`scripts/store/render-previews.mjs`, game renders).
- Locker and match preview: the registry entry (`src/lib/fps/character-skins.ts`,
  `the_undertaker`, code 11, rarity `mythic`, `availability: "released"`, collection
  `dark_frontier`). Mythic shows in red (`#ff4d5e`) in the prestige and collection views.
- First-person gloves: black leather fingerless gloves open from the middle joint in the game's
  two shared glove layouts (`the_undertaker-gloves-{rifle,pistol}[-normal].webp`,
  `whiskey_fp_gloves.py --leather=0.045,0.042,0.044 --cover=0.95 --nail=0.7,0.58,0.52`, his skin
  0.7,0.55,0.47), so every weapon keeps its own hands.
- First-person forearms: `the_undertaker-forearm.webp`, the duster's black sleeve and the tooled
  guard with its straps and silver buckles.

## Database

- `20261204090000_fps_the_undertaker_skin.sql` widens the `cosmetics.rarity` check to allow
  `mythic` and adds the cosmetic `skin:the_undertaker` inactive, with collection
  `dark_frontier`, modes and `suggested_price_usd` 19.99 in its metadata.
- `20261204091000_store_release_the_undertaker.sql` sets it active and adds the store product
  at $19.99 (see Release).

## Tests

- `tests/fps-character-coat.test.ts`: the coat finds its chains, hangs still at rest, trails a
  runner, lifts in a fall within its bounds, clears the leg on its side, never swings in
  through the body (also prone), and is frame-rate independent.
- `tests/fps-character-skins.test.ts`: file size, one material, budgets by rarity (mythic:
  LOD0 under 40k, LOD1 12–18k, LOD2 5–8k, LOD3 1.5–3k), the cosmetic bones, code 11, and the
  licence manifest.

## Release

On sale at $19.99 (owner, 2026-12-04): `availability: "released"`, the cosmetic set active and
the store product `the_undertaker` added by `20261204091000_store_release_the_undertaker.sql`
(sort order 100, after Mad Queen). Price, visibility and order stay editable in the admin
console.
