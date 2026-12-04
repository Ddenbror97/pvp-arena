# Battle Bunny (legendary character skin, Mascot Mayhem)

Owner's brief, 2026-12-04. Internal id `battle_bunny`, code 13, subtitle "Hoppin' Havoc".
**On sale at $19.00** (owner, 2026-12-04): `20261204130000_fps_battle_bunny_skin.sql` adds the
cosmetic, `20261204131000_store_release_battle_bunny.sql` activates it and lists it in the store.

An original mascot (owner: "not a copy you can design it abit diffrence"). The reference image is
not reproduced or shipped. Its character's signature pieces (the hockey mask, the cartridge
bandolier, the slippers) are left out on purpose. Battle Bunny has its own stitched plush mascot
head, a white belly panel, one upright and one bent ear, a tactical belt, combat boots and a
pom-pom tail. No model from a commercial game, no paid asset, and no AI-generated or NoAI-tagged
download was used.

![Views on both rigs](battle-bunny/views.webp)

## What was built

| Area         | Build                                                                                                                                                              |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Suit         | The CC4 fighter's own skin pushed out along its normals by bone (torso 3.4 cm, limbs 1.5–2.4 cm, fingers under 3 mm), smoothed; one piece, so no joint can open    |
| Head         | Minimoku's Cute Bunny closed, remeshed and reshaped into a large mascot head: muzzle, cheeks, eye beads, lids, angled brows, nose, buck teeth, cheek repair stitch |
| Ears         | Stretched and thinned; the right upright, the left folded over at 46 %; inner panels; three cosmetic bones each (`ear_L1..3`, `ear_R1..3`, hung from `Head`)       |
| Neck         | A padded collar ring and a plush neck sleeve under the head's rim (its top rides the head), so no slit opens between collar and head on either rig                 |
| Belly        | A raised off-white panel, stitched round                                                                                                                           |
| Wear         | Seams, raglan and zip, denim/gingham/carrot repair patches on the knee, elbow and back, dirt and pile wear                                                         |
| Belt         | The Falcon B1 belt with two hip pouches and a back dump pouch                                                                                                      |
| Hands        | Padded pink five-finger gloves (the fighter's hands, padded), suede palms with a paw pad                                                                           |
| Boots        | The pipeline's closed combat boot in pink suede with charcoal rubber and white laces, fitted to each rig's own feet; the suit's feet removed inside them           |
| Tail         | A cream pom-pom on the seat                                                                                                                                        |
| First person | Pink plush sleeve and ribbed cuff on the forearms; padded pink gloves with suede palms for the rifle and pistol viewmodels                                         |

## Ears

`src/lib/fps/character-ears.ts`: a spring per ear driven by the head's acceleration, the air and
a small sway, lying back when running and tipping back when seated. Purely local and cosmetic: it
never reaches the network, the hitboxes or the camera. `COSMETIC_BONE` now also matches `ear_*`, so
the ear bones are added to the skin's skeleton without touching the rig's gameplay bones.

## Budget and levels of detail

| Rig       | LOD0   | LOD1 (8 m) | LOD2 (18 m) | LOD3 (42 m) |
| --------- | ------ | ---------- | ----------- | ----------- |
| Police    | 27,785 | 12,000     | 5,200       | ~2,700      |
| Terrorist | 27,766 | 12,000     | 5,200       | ~2,800      |

One material, three textures (colour, normal, roughness/metal). Teeth, brows, lids, the back pouch,
the patches and the tail drop out after LOD2.

## Checks

- `hole_check.py --escape` at every level on both rigs, rest/aim/crouch: 0 see-through rays.
- `gap_check.py` at every level on both rigs, rest/aim/turn: 0 gaps round the head and neck.
- In-game sheets (`scripts/fps/skin-preview/capture.mjs --sheets`): views, poses (run, crouch,
  prone, crawl, swim, canopy, bike, zip, reload, death), lighting presets, battle royale gear.

![Poses](battle-bunny/poses.webp)

![First person: rifle and knife](battle-bunny/first-person.webp)

## Rebuild

```
cd art/blender/skins
python bunny.py -- build/bb/battle_bunny.glb        # costume, both rigs, LODs, forearm map
python bunny_fp_gloves.py -- <plain rifle viewmodel> <plain shared pack> shared-702d3b47b2ef <out prefix>
node scripts/store/render-previews.mjs battle_bunny # store card and hero
```

Sources and licences: `art/blender/skins/battle_bunny.licenses.json` and
`public/fps/models/ATTRIBUTION.md`.
