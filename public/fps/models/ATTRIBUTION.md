# PVP spinArena — 3D asset credits

The following models are adapted for use within this game. Modifications include
material/UV changes, PVP finish and decals, skin/forearm adaptation, fitted headgear,
geometry extraction, scale normalization and runtime skeletal posing.

## Authored AK and gloved hands (ak47-authored.glb, ak47-wear.webp)

The rifle meshes were re-shaded (welded, smooth-by-angle + weighted normals), given a wear UV
set and baked (ambient occlusion, edge and cavity masks → ak47-wear.webp) in Blender; see
art/blender/README.md. The arm textures are now embedded in the GLB.

The first-person gloves, forearm skin, sleeves and wristwatch are original work built in
Blender for this project (art/blender/arms/README.md); only the arm skeleton below is reused.

- **Fps arms** (arm skeleton / bind pose), DJMaesen (bumstrum):
  https://sketchfab.com/3d-models/fps-arms-9452ce4cddde4110a4fd73e555a8e412
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
- **FPS AK-74m animations**, Cransh (ccransh) — arm rig/grip template:
  https://sketchfab.com/3d-models/fps-ak-74m-animations-94be8385c402474cacd39bc096c6ca14
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
- AK mesh via **AetherRadar / Operation Steel Tide**, underlying CC0 mesh
  sources credited there (nisu, taradavies, Quaternius Ultimate Guns):
  https://github.com/AetherRadar/operation-steel-tide
- Prepared and modified asset by **cktang88 / 3d-fps**, first-person asset credits:
  https://github.com/cktang88/3d-fps#credits--licences
  Asset derivative released there under CC BY 4.0 unless otherwise specified.
  No application code from that project is included.

## Police M4A1 (m4a1-authored.glb)

Built in Blender (art/blender/m4): optic and flip-up sight removed, tan furniture recoloured to
black polymer, metal darkened, magazine and charging handle separated for animation, carry
handle and suppressor mounted, PVPSPINARENA violet accents, rescaled and placed on the shared
first-person arm rig above (gloves, forearm, olive sleeve and watch are project work).

- This work is based on "M4A1 Assault Rifle Game Ready"
  (https://sketchfab.com/3d-models/m4a1-assault-rifle-game-ready-c2a3c7b3ed4844b895a504f1bbe4f931)
  by polupan.andrew (https://sketchfab.com/polupan.andrew), licensed under CC BY 4.0
  (http://creativecommons.org/licenses/by/4.0/).
- This work is based on "M4/AR-15 Carry Handle Sight attachment"
  (https://sketchfab.com/3d-models/m4ar-15-carry-handle-sight-attachment-912b75802e6648cc904b4b8f57b6cb03)
  by SSMProductions (https://sketchfab.com/SSMProductions), licensed under CC BY 4.0
  (http://creativecommons.org/licenses/by/4.0/). Modified: bevelled, rescaled, refinished.
- "HuxWrx HX-QD 556 Suppressor (4K)"
  (https://sketchfab.com/3d-models/huxwrx-hx-qd-556-suppressor-4k-556bc7d8294d493386a9f637480de39c)
  by xylvnking (https://sketchfab.com/xylvnking), Sketchfab Standard license
  (https://sketchfab.com/licenses): used inside this game, not redistributed as a standalone
  asset. Modified: decimated, rescaled, refinished, violet front cap.

## Terrorist first-person jacket (in ak47-authored.glb)

The white duty-jacket sleeve on the Terrorist (AK) arms is original work built in Blender
(art/blender/arms/build_jacket_sleeve.py).

## Police character (police-swat.glb)

This work is based on "Game Ready Swat Character"
(https://sketchfab.com/3d-models/game-ready-swat-character-15e16f4b988f4dd1b0e71eeff4362e5c)
by dolon56 (https://sketchfab.com/dolon56), licensed under CC BY 4.0
(http://creativecommons.org/licenses/by/4.0/). Modified: skeleton renamed and refitted,
materials converted to metal/rough PBR, textures resized, animation removed
(art/blender/chars/fit_sourced.py).

## Terrorist character (terrorist-fighter.glb)

This work is based on "Terrorist 1 Rig"
(https://sketchfab.com/3d-models/terrorist-1-rig-dac4e93003804d23b8fc8927435b34e8)
by fake gman (https://sketchfab.com/tricky_modeler), listed under CC BY 4.0. Modified as above.
Note: the uploader states the mesh is not their own work ("all credits goes to the people who
made counter strike"); the listed license may therefore not be valid. Review before public
release.

## Woodland Ghillie skin (skins/woodland_ghillie.glb)

This work is based on "Full Ghillie Suits"
(https://sketchfab.com/3d-models/full-ghillie-suits-d9120c3d7bcd478a9af85143ffd27ebf)
by darlak97 (https://sketchfab.com/darlak97), licensed under CC BY 4.0
(http://creativecommons.org/licenses/by/4.0/). Modified: the woodland strip shell and base layers
baked from its animation, fitted and skinned to the Police and Terrorist skeletons, re-textured
(new woodland atlas and normal map), team armbands added, thinned to 70 % of the strips
(art/blender/ghillie).

## CROSSFIRE helicopter wreck (in crossfire.glb)

This work is based on "helicopter mi-8"
(https://sketchfab.com/3d-models/helicopter-mi-8-aaa58674609e40feafe816909de65ff9)
by mamont nikita (https://sketchfab.com/mamontnikita62), licensed under CC BY 4.0
(http://creativecommons.org/licenses/by/4.0/). Modified: landing gear, weapon pylons and rotor
blades removed, rescaled, cabin doors and window slits cut open, inner skin added, rear closed,
tail boom broken into pieces, paint weathered (art/blender/crossfire/heli.py).
Note: the file's internal names match Call of Duty asset naming, so the uploader's right to
license it is uncertain. Review before public release.

All other CROSSFIRE geometry and textures are project work (art/blender/crossfire).

## Project-owned visuals

PVP spinArena branding and reference artwork were supplied by the project/user.
The forearm skin surface texture was generated for this project with imagegen.
The new anatomical forearm geometry, fitting, material work and runtime integration
are project work. Third-party attribution does not imply creator endorsement.

## Karambit (karambit.glb)

Rebuilt in Blender (art/blender/karambit): meshes joined, scaled to 19 cm, origin moved to the
finger-ring centre, textures reduced to 1K WebP, ring/handle/guard/tip markers and the
first-person animation clips (control rig, project work) added. It replaces the pistol and is
held by each team's existing first-person and third-person arms.

- This work is based on "Karambit"
  (https://sketchfab.com/3d-models/karambit-dfd7606f189a413681305a39b8841ce8)
  by Diamonddogkz (https://sketchfab.com/Diamonddogkz), licensed under CC BY 4.0
  (http://creativecommons.org/licenses/by/4.0/).

## SUBURBAN SHOWDOWN (suburbia.glb)

The houses, garages, fences, the delivery truck's cargo box, the storage container, the trailer,
the street, the perimeter and the neighbourhood are project work (art/blender/suburbia). The
following Sketchfab models are used, modified as listed in art/blender/suburbia/source/README.md
(parts removed, decimated, rescaled, textures reduced, PVPSPINARENA wraps added). All are licensed
under CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/).

- "School Bus" (https://sketchfab.com/3d-models/school-bus-a959ee8ce17d434f9fdbc93cad199a21) by Macaroni (https://sketchfab.com/Macaroniii)
- "Box Truck [Game Asset]" (https://sketchfab.com/3d-models/box-truck-game-asset-959e25ad21014bcf9066d3f6f7e7ecb2) by Jen S Abbott (https://sketchfab.com/jsabbott)
- "Duke '69 - Low Poly Model" (https://sketchfab.com/3d-models/duke-69-low-poly-model-46fed79f600c4fc69e060991f9e3e4f9) by Daniel Zhabotinsky (https://sketchfab.com/DanielZhabotinsky)
- "Negotiator '80 - Low poly model" (https://sketchfab.com/3d-models/negotiator-80-low-poly-model-892b2684fb37442299bfad9222cf331c) by Daniel Zhabotinsky (https://sketchfab.com/DanielZhabotinsky)
- "Fairheaven SW '84 - Low poly model" (https://sketchfab.com/3d-models/fairheaven-sw-84-low-poly-model-aa0becb6e854422596cac6b21bf79787) by Daniel Zhabotinsky (https://sketchfab.com/DanielZhabotinsky)
- "Green & white picket fence" (https://sketchfab.com/3d-models/green-white-picket-fence-35858549c7e947e9859cd335f671f586) by Shuckwaffles (https://sketchfab.com/shuckwaffles14)
- "Worn Shed PBR Game-Ready" (https://sketchfab.com/3d-models/worn-shed-pbr-game-ready-be6edd62e55a4f9a99da940fc164a5b9) by donnichols (https://sketchfab.com/donnichols)
- "Utility Pole (PBR)" (https://sketchfab.com/3d-models/utility-pole-pbr-92f4d3b0ef38472d8c1c62a28fe15135) by SLASH / RENDAR (https://sketchfab.com/SLASH-RENDAR)
- "Old US mailbox" (https://sketchfab.com/3d-models/old-us-mailbox-6cf41ee1a60143efb983b74c0d69a9a4) by PXBR (https://sketchfab.com/pixabar)
- "Picnic Table - Low Poly" (https://sketchfab.com/3d-models/picnic-table-low-poly-fe35acda3a5245da8459d1a062e28190) by Derek Flanagan (https://sketchfab.com/derek_flanagan)
- "Radio tower" (https://sketchfab.com/3d-models/radio-tower-4b3c733d8bfd4ee2b91dcbcd02670686) by Gunnar Correa (https://sketchfab.com/gunnarcorrea)
- "Oak Tree | Game Ready" (https://sketchfab.com/3d-models/oak-tree-game-ready-2f4ae6b907fd4741abda5d1b71c83b10) by Maple (https://sketchfab.com/aaloktrolllol)
- "Bush pack - Game Ready 3d plants (FBX,OBJ,GLB)" (https://sketchfab.com/3d-models/bush-pack-game-ready-3d-plants-fbxobjglb-673f15f2511345c8992d7b9517a9f224) by Rudransh_3d (https://sketchfab.com/Rudransh_3d)
- "PBR Street Props Pack (Game Ready)" (https://sketchfab.com/3d-models/pbr-street-props-pack-game-ready-8013d8e6af4645d1a7c3d5b24054bfc8) by MadeByYeshe (https://sketchfab.com/MadeByYeshe)
- "Street Asset Pack" (https://sketchfab.com/3d-models/street-asset-pack-f3eb47d02e2e4ab290e66752fa354b48) by vmatthew (https://sketchfab.com/vmatthew)
- "Low Poly Furnitures Full Bundle" (https://sketchfab.com/3d-models/low-poly-furnitures-full-bundle-05d29572fef94794803365bdbfd7afa9) by Taha Kaya (https://sketchfab.com/tkaya.ist)

The SUBURBAN SHOWDOWN loading art (src/assets/fps/suburbia-loading.webp) was supplied by the
project owner. Third-party attribution does not imply creator endorsement.

## C4 (c4.glb) — Bomb Defusal plant / defuse device and the planted bomb

- **C4**, photon (that one larry) (Professor_E12):
  https://sketchfab.com/3d-models/c4-f9637de2f42246e0927a84c722cebc78
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  This work is based on "C4" by photon (that one larry), licensed under CC BY 4.0.
  Changes: un-skinned into static parts, keypad keys given press morph targets, the LCD replaced
  by a runtime-drawn display, the specular maps dropped, textures downscaled and re-encoded, a
  control rig and plant clips added (art/blender/c4).
  Provenance note: the download's internal names (`v_ied_source2`, `v_weapon.c4`, Bip01 bones)
  suggest it was extracted from a commercial game; the project owner chose to use it as
  licensed on Sketchfab.

## AWP sniper rifle (awp-terrorist.glb, awp-police.glb, awp-world.glb)

- **Sniper**, stevennvh: https://sketchfab.com/3d-models/sniper-f56c13d3653c43eabc44ecd59e5e9d3a
  (author: https://sketchfab.com/stevennvh)
  CC BY 4.0: http://creativecommons.org/licenses/by/4.0/
  This work is based on "Sniper" by stevennvh, licensed under CC BY 4.0.
  Changes (art/blender/awp): bipod, open lens caps, piggy-back red-dot sight and side-saddle
  cartridges removed; slab fore-end replaced by a new rounded fore-end with the barrel
  free-floated above it; pistol grip and barrel section added; magazine enlarged; bolt, bolt
  handle, magazine and trigger separated for animation; recoloured to an olive-polymer /
  black-steel / green-scope finish (source textures re-tinted); rescaled and placed on the
  project's first-person arm rig (credited above); simplified for the third-person model.

## Hunting Rifle (hunting-police.glb, hunting-terrorist.glb, hunting-world.glb)

Original work, built from scratch in Blender for this project (`art/blender/hunting`): walnut
sporter stock with cut checkering, blued round receiver and barrel, polished bolt, polymer
5-round magazine and a 3–9×36 scope. No third-party model data: the owner's "low poly stylized
sniper gun" (Sketchfab Standard licence) was looked at for proportions only and is not shipped
or used as geometry. Placed on the project's first-person arm rig (credited above).

## Grenades (grenades.glb) — HE (RGD-5), smoke (M18), incendiary (AN-M14)

- **Game ready grenades set**, Riskyerick: https://sketchfab.com/3d-models/game-ready-grenades-set-28730661f0b14cd39aed24c830120db5
  (author: https://sketchfab.com/Riskyerick)
  Licence: Sketchfab Standard (from the download's license.txt): use worldwide, in all media,
  commercially or not, and in derivative works; no attribution required (credited anyway); the
  model files may not be redistributed on their own (they ship only inside the game).
  Used: the RGD-5, M18 and M14 ("AN-M14") only; the pack's F1 and M84 are deleted on import and
  never exported.
  Changes (art/blender/grenades): each grenade split into its body, the safety pin with its pull
  ring, and the safety lever, for animation; turned to a common model space; textures
  downscaled and re-encoded; a first-person control rig and clips added for the project's own
  Police and Terrorist arms (credited above).

## MP5 submachine gun (mp5-terrorist.glb, mp5-police.glb, mp5-world.glb)

- **HK MP5 SMG**, dani-zzz: https://sketchfab.com/3d-models/hk-mp5-smg-fad0226e1dcf4af180f707a5509d3a4e
  (author: https://sketchfab.com/dani-zzz)
  CC BY 4.0: http://creativecommons.org/licenses/by/4.0/
  This work is based on "HK MP5 SMG" by dani-zzz, licensed under CC BY 4.0.
  Changes (art/blender/mp5): magazine, cocking lever, trigger and sights separated for
  animation; a claw optic mount added (shown only with a battle royale optic); rescaled and
  placed on the project's first-person arm rigs (credited above); simplified for the
  third-person model; textures re-encoded.

## Desert Eagle pistol (deagle-terrorist.glb, deagle-police.glb, deagle-world.glb)

- **Desert Eagle**, ELIZION: https://sketchfab.com/3d-models/desert-eagle-cabde59f5cf24effaf80536e35d04e95
  (author: https://sketchfab.com/ELIZION)
  CC BY 4.0: http://creativecommons.org/licenses/by/4.0/
  This work is based on "Desert Eagle" by ELIZION, licensed under CC BY 4.0.
  Changes (art/blender/deagle): slide, hammer, trigger and magazine separated for animation;
  the loose display cartridge removed; rescaled and placed on the project's first-person arm
  rigs (credited above); simplified for the third-person model; textures re-encoded.

## SPAS-12 shotgun (spas12-police.glb, spas12-terrorist.glb, spas12-world.glb; battle royale, 1v1 and 5v5)

- **Franchi SPAS-12**, FamousUnityHubSoldier:
  https://sketchfab.com/3d-models/franchi-spas-12-6796092519464cc58527db42e865b2b0
  **Sketchfab Standard licence** (not Creative Commons): the one model here that is not CC0 or
  CC BY, used on the owner's decision (2026-11-13). The licence allows use inside a product
  but not passing the model on; the source download is not in this repository.
  Open point, reported to the owner: the kit's bone and material names (`j_bolt`, `j_carrier`,
  `tag_barrel_attach`, `Reclaimer18_*`) are those of a commercial game's weapon rig, so the
  uploader may not hold the rights the licence grants. To be replaced by a CC0 / CC BY model
  if that cannot be cleared; `art/blender/spas12/README.md` lists what a replacement has to
  provide.
  Changes (art/blender/spas12): posed from its rig and split into the bolt, the shell carrier,
  the trigger, the fore-end and a shell to load; the long barrel, the fixed stock and the
  parts inside the tube removed; simplified from 73.7k to 31.7k triangles; metal and polymer
  factors given to its base-colour-only materials; an optic rail added (shown only with a
  battle royale optic); placed on the project's first-person arm rig (credited above);
  simplified again for the third-person model; textures re-encoded.

## Character skins (skins/shadow_operator.glb, skins/desert_raider.glb)

Clothing fitted in Blender to the Police and Terrorist skeletons (art/blender/skins/README.md):
warped to the characters' proportions and poses, hood removed, neckline, crotch and hems refitted,
re-weighted from the characters' bodies, recoloured into each skin's palette and packed into one
texture atlas. The flag and ID patches on the plate carrier were painted out; the POLICE patches,
the balaclava (made from the Police head), the neck gaiter and the shemagh are original.

- **Low Poly Gorka Set Pants Top military form** (shirt, trousers), DanlyVostok:
  https://sketchfab.com/3d-models/low-poly-gorka-set-pants-top-military-form-5f8c7d15f5ad48fbb3685e634df76304
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
- **Tactical Plate Carrier Vest - Game Ready** (plate carrier), Exactly (txyrm70):
  https://sketchfab.com/3d-models/tactical-plate-carrier-vest-game-ready-3b51e6329dbb4b0aa14e43f12eb6c42a
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
- **Military Boot low poly** (boots), Gulgolet:
  https://sketchfab.com/3d-models/military-boot-low-poly-77816f1c617541d9b67c1ee4db9a0197
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
- **clothing asset pack** (knit fabric texture of the balaclava and gaiter), Marko1937:
  https://sketchfab.com/3d-models/clothing-asset-pack-74d6c1687d764468a9a427732ca664ab
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
- The base characters under the outfits: see "Police and Terrorist characters" (dolon56, fake gman).

## Premium character skins (skins/azrael_death_stalker.glb, skins/the_enforcer.glb)

Built with the same pipeline (art/blender/skins, premium.py) on the Police and Terrorist
skeletons, from the Gorka, plate carrier and boot above plus the parts below. Original designs:
the skull mask is cut from a skull mesh to a fitted face mask (brow to jaw, open sockets), 4 mm
thick, its bone texture baked from our own shader; the hood with its cowl, the torn cloak and its
cosmetic bones, the Enforcer's welded face plate and strap, his shoulder plates, all the tattoos,
the metal and skin textures and the knit neck are made for this project. No downloaded texture is
used on the new parts.

- **Free Pack - Human Skull** (the skull mask's shape), PolyOne Studio:
  https://sketchfab.com/3d-models/free-pack-human-skull-16c47e71dc594ae2ac81ed99a8e3f94c
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: one skull's front cut to a mask, fitted to each character's face, decimated, thickened.
- **bodybuilder man anatomy practice basemesh** (the Enforcer's bare arms), AaronJOlson:
  https://sketchfab.com/3d-models/bodybuilder-man-anatomy-practice-basemesh-67f60a34b71e497ead72645e8c5e9151
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: the arms cut off at the deltoids, resized to a human profile, warped to each
  character's arm bones, decimated, skinned to the characters' arm bones, textured with our own
  skin and tattoos.
- Downloaded and evaluated, not used: _Military tactical suit_, _Game Ready low poly character
  tactical_, _Carbon Mask Low Poly_ (DanlyVostok), _Balaclava - scarf as a hood - 3D scan_
  (Tijerín Art Studio), _Helmet Mask Shemagh Pack_ (00amza); all CC BY 4.0.

## Neon Maverick (skins/neon_maverick.glb)

A stylized cartoon operator (owner's brief and concept), built with the same pipeline
(art/blender/skins, stylized.py) on the Police and Terrorist skeletons, from the Gorka trousers
above, the bodybuilder arms above (no tattoos) and the parts below. Made for this project: the
sunglasses, the gaming headset, the rolled-down hood, the rolled cuffs, the open chest rig and its
pouches, the belt, thigh holster, knee pads, drawstrings, fingerless glove shells, every texture
(the hoodie's cotton, the camouflage, the sneakers' colours, the skin) and the emblems, which are
the site's own PvP mark (public/brand).

- **18x Stylized Men's Heads** (the head and its hair), Jungle Jim:
  https://sketchfab.com/3d-models/18x-stylized-mens-heads-355aa1074b38452d92176f90a1aa8bb2
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: one head (swept-back blond hair, grin) welded, cut at the collar, fitted to each
  character's head, decimated, skinned to the head and neck bones; its own texture.
- **Hoodie**, Pieter Ferreira:
  https://sketchfab.com/3d-models/hoodie-6dca9cd855a8441881f0b324236cf325
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: the hood cut off (a rolled hood modelled in its place), resized and warped to each
  character, sleeves cut and rolled, decimated, unwrapped, skinned; our own purple cotton texture.
- **Futuristic High Top Sneakers**, Alexei Ostapenko:
  https://sketchfab.com/3d-models/futuristic-high-top-sneakers-39ee9f7b201a4c1f9138fa0fd6d163c0
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: one shoe's parts decimated and joined, fitted to each character's feet (the right one
  mirrored), skinned; flat purple, white and black, the PvP mark on the tongue.
- Downloaded and evaluated, not used: _Anubis high-top sneakers_ (lpriep), _Stylized Gaming
  Headphones with Microphone_ (navyasngl), _Free Cartoon Game Man Character (Rigged)_ (Canino3d),
  _First-Person Arm & Hand - Fingerless Gloves_ (Exactly); all CC BY 4.0.

## Sakura Rogue (skins/sakura_rogue.glb)

A female mercenary, the Founder's Legacy launch reward (owner's brief and concept), built with
the same pipeline (art/blender/skins, sakura.py) on the unchanged Police and Terrorist skeletons.
Made for this project: the hair (the scalp lifted and painted, the high ponytail, the scrunchie),
the lashes, the makeup and the sakura face mark, the face's reshaping, the crop top, the cargo
trousers, the belt and pouches, the harness, the dog tags, the arm bands, the bracers, the
drop-leg holster, the pink thigh strap, the knee pads, the combat boots, the tattoos, the
fingerless gloves (painted), every garment texture and the first-person forearm map.

- **Anna Ipati (animated)** (the body, the head and the eyes, and their skin weights), Jungle Jim:
  https://sketchfab.com/3d-models/anna-ipati-animated-9ef7dbea47854f49b496e8c0a8332157
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: read in its bind pose and fitted to each character's skeleton by its own weights;
  the face reshaped (lips, nose, cheekbones, jaw); the hair, eyelashes, teeth, tongue, nails,
  underwear and the skin under the clothes removed; decimated; its skin textures warmed, the
  face made up, hair, tattoos and gloves painted on, the irises browned.
- The 桜 printed on the trousers is set in **Noto Serif CJK JP Bold** (Google, Adobe; SIL Open
  Font License 1.1: https://openfontlicense.org), rendered into the texture.
- Downloaded and evaluated, not used: 24 other CC BY 4.0 models (female bases, ponytail hair,
  tops, trousers, boots, gloves, first-person arms, dog tags); none of their geometry or
  textures ships.

## Whiskey Rose (skins/whiskey_rose.glb, skins/whiskey_rose-*.webp)

A modern Western bounty hunter, the first of the Western Legends collection (owner's brief),
built with the same pipeline as Sakura Rogue (art/blender/skins, whiskey.py) on the unchanged
Police and Terrorist skeletons, with her own face. Made for this project: the face's reshaping,
the brows, freckles and makeup, the hair and ponytail, the ivory tank top, the jeans, the belt,
pouches and keeper, the thigh holster (empty), the harness, the turquoise pendant and rings, the
wrist cuffs and concho, the rose tattoo, the fingerless gloves (third person painted on the skin;
first person painted in the game's own glove UV layouts), every garment texture and the
first-person forearm map. License manifest: art/blender/skins/whiskey_rose.licenses.json.

- **Anna Ipati (animated)** (the body, the head and the eyes, and their skin weights), Jungle Jim:
  https://sketchfab.com/3d-models/anna-ipati-animated-9ef7dbea47854f49b496e8c0a8332157
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: read in its bind pose and fitted to each character's skeleton by its own weights;
  the face reshaped (nose, brow, cheekbones, jaw, chin, mouth, eye corners); the hair, eyelashes,
  teeth, tongue, nails, underwear and the skin under the clothes removed; decimated; its skin
  textures lightened, freckled and made up, its brows repainted, the irises turned hazel-green,
  the tattoo and gloves painted on.
- **Cowboy Hat**, MadeByYeshe:
  https://sketchfab.com/3d-models/cowboy-hat-15fd37f4e03c447b995b5851cac52801
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: turned, its crown widened to her head and hair, tilted forward, rigid on the head; its
  maps resampled into the skin's atlas.
- **cowboy boot**, alixor22:
  https://sketchfab.com/3d-models/cowboy-boot-910a6094700a4d27a562ee732d04c774
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: decimated, mirrored for the right foot, fitted to each character's feet and skinned;
  repainted from its own leather (dark brown, Western stitching, a silver toe tip).
- **Low-Poly Western Buckle**, dmnscrm:
  https://sketchfab.com/3d-models/low-poly-western-buckle-1df89b6fa1fc47069c1e6a4cd7302c2c
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: decimated, set on the belt, rigid on the hips; its texture placed in the atlas.
- Downloaded and evaluated, not used: _Cowboy Boots_ (MykleKorvin, CC BY 4.0); none of its
  geometry or textures ships.

## Mad Joker (skins/mad_joker.glb)

A legendary Chaos Collection skin (owner's brief and reference image, 2026-12-03; unreleased),
built with the same pipeline (art/blender/skins, mad_joker.py) on the unchanged Police and
Terrorist skeletons. Made for this project: the half-mask, its teeth and strap, the red nose,
the red tufts, the face paint and stubble, the earrings, the tank top, the camo cargo trousers
and pocket, the chest rig's panel, pouches, side straps and H straps, the chain and its three
grenades, the thigh rig, the wrist cuff, band and bracelet, the combat boots (Sakura Rogue's
procedural boot), every tattoo, the fingerless gloves (painted), every garment texture, the
levels of detail and the first-person forearm map.

- **Mr Sexy Man (Fighter with 13 Animations)** (the body, the head, the ears and the hands, and
  their skin weights), Jungle Jim:
  https://sketchfab.com/3d-models/mr-sexy-man-fighter-with-13-animations-127cc242790c422fb9599f774b1c9642
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: read in its bind pose and fitted to each character's skeleton by its own weights; the
  arms bulked; the nails, the skin under the clothes and under the mask removed; decimated; its
  skin textures paled, the head shaved, painted and tattooed, gloves painted on the hands.
- **Tactical Belt "Falcon B1"** (the battle belt and its buckle), Mayess:
  https://sketchfab.com/3d-models/tactical-belt-falcon-b1-fef926b200b34bb1bcdaeaa8b23bf00d
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: the belt ring and buckle kept, refitted round the trousers' waist and lowered,
  decimated; its texture rebaked into the atlas.
- **Tactical pouch** (the two side pouches of the chest rig), bronelovec:
  https://sketchfab.com/3d-models/tactical-pouch-522c43fcc586486c893f723956803852
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: decimated, narrowed and placed on the rig's sides; its texture recoloured tan.
- **Shotgun shell - game-ready** (the four red shells on the belt), kamsz:
  https://sketchfab.com/3d-models/shotgun-shell-game-ready-e213dfda76834d1a85dfe9410167cc2c
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: decimated, four copies in an original holder; its red texture in the atlas.
- The tattoo lettering is set in **DejaVu Serif Bold** (DejaVu fonts licence, free:
  https://dejavu-fonts.github.io/License.html) and **FreeSerif Bold Italic** (GNU FreeFont,
  GPL 3 with the font exception: https://www.gnu.org/software/freefont/license.html), rendered
  into the texture.
- Downloaded and evaluated, not used: _fingerless glove_ (DJMaesen / bumstrum; a reference for
  the painted gloves) and _combat boots_ (Marko1937; open at the sole), both CC BY 4.0; none of
  their geometry or textures ships.

## Mad Queen (skins/mad_queen.glb, skins/mad_queen-*.webp)

A legendary Chaos Collection skin (owner's brief and reference image, 2026-12-03; palette
"crimson and gold"; unreleased), built with the same pipeline (art/blender/skins, mad_queen.py)
on the unchanged Police and Terrorist skeletons, with her own face. Made for this project: the
hair, the two ponytails and their gold crown cuffs, the makeup, the gold crown mark and the
crimson streak under the left eye, the torn white crop top and its crown print, the leather
shorts with crimson laced side panels, the studded belt and crown buckle, the hip pouch, thigh
straps and drop pouch, the knee pad's straps, the studded wristbands, the studded choker with its
crown charm, the crown pendant and chain, the gold hoops, the platform combat boots, the
fishnets and tattoos, the fingerless gloves (third person painted on the skin; first person
painted in the game's own glove UV layouts), every garment texture, the levels of detail and the
first-person forearm map. License manifest: art/blender/skins/mad_queen.licenses.json.

- **Anna Ipati (animated)** (the body below the neck, and its skin weights), Jungle Jim:
  https://sketchfab.com/3d-models/anna-ipati-animated-9ef7dbea47854f49b496e8c0a8332157
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: read in its bind pose and fitted to each character's skeleton by its own weights; its
  head replaced (below); the hair, eyelashes, teeth, tongue, nails, underwear and the skin under
  the clothes removed; decimated; fishnets, tattoos and gloves painted on its skin textures.
- **Rigged Female Character: Leather Jacket & Boots** (the head, ears and eyes, and their
  textures), massimojaver:
  https://sketchfab.com/3d-models/rigged-female-character-leather-jacket-boots-05c240d89fb34089ad6491ba9499ad0c
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: the head set on Anna's neck (the same CC4 topology) and welded at the seam; its outfit,
  boots and hair not used; decimated; the scalp painted as platinum hair, makeup, the crown mark
  and the crimson streak painted on.
- **Women's cropped Leather Jacket**, srgallimore:
  https://sketchfab.com/3d-models/womens-cropped-leather-jacket-cbea02f813454fdb88ddf695dad0ba95
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: seams welded, warped onto her body and opened at the front, rolled cuffs added, kept
  clear of the top and the skin, weighted from her body, decimated; recoloured black with crimson
  sleeves and collar, gold hardware and a gold crown on the back.
- **knee pad**, RivierKlee:
  https://sketchfab.com/3d-models/knee-pad-2fa6ad0bcc434593a0e9b176823813b2
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: scaled and set on the knee, weighted from the leg, decimated; recoloured crimson; new
  straps.
- Downloaded and evaluated, not used: _Punker Girl Boots (Free)_ (wolfgar74),
  _Hairstyle-Two-Girlish-Pigtails_ (Joanne Chew), _Tactical Belt "Falcon B1"_ (Mayess) and
  _fingerless glove_ (DJMaesen), all CC BY 4.0; none of their geometry or textures ships in this
  skin.

## The Undertaker (skins/the_undertaker.glb, skins/the_undertaker-*.webp)

A mythic Dark Frontier Collection skin, "Reaper Marshal" (owner's brief and reference image,
2026-12-04; unreleased), built with the same pipeline (art/blender/skins, undertaker.py) on the
unchanged Police and Terrorist skeletons. Made for this project: the skull-print face mask, the
long hair, the waistcoat, the scarf, the trousers, the waist belt and its skull buckle plate, the
gun belt, the crossed bandoliers and their brass cartridges, the drop straps and tie-downs, the
engraved knee plates and their straps, the engraved shoulder pieces, the tooled forearm guards,
the shin guards, the rings' bands, the hat band and feathers, every garment texture, the levels
of detail (with their dark core and mask backing) and the first-person forearm and glove maps.
License manifest: art/blender/skins/the_undertaker.licenses.json.

- **Mr Sexy Man (Fighter with 13 Animations)** (the body, the head, the ears and the hands, and their skin weights), Jungle Jim:
  https://sketchfab.com/3d-models/mr-sexy-man-fighter-with-13-animations-127cc242790c422fb9599f774b1c9642
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: read in its bind pose and fitted to each character's skeleton by its own weights; the face reshaped (deep-set eyes, heavier brow, cheekbones and jaw); the skin under the clothes, the mask and the hat removed; decimated; its skin weathered, two scars painted, the brows darkened, black fingerless gloves painted on the hands.
- **Cowboy Hat** (the hat), MadeByYeshe:
  https://sketchfab.com/3d-models/cowboy-hat-15fd37f4e03c447b995b5851cac52801
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: turned and fitted to his head and hair, rigid on the head; its maps resampled into the skin's atlas and dyed black; an original hat band with an engraved silver skull and three dark red feathers added.
- **Free Pack - Human Skull** (the skulls on the hat, the belt buckle and the two rings), PolyOne Studio:
  https://sketchfab.com/3d-models/free-pack-human-skull-16c47e71dc594ae2ac81ed99a8e3f94c
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: decimated to about 300 triangles each, scaled and set on the hat band, the buckle plate and two finger rings; silver in the atlas.
- **Long Leather Coat** (the duster), sui:
  https://sketchfab.com/3d-models/long-leather-coat-764454f39058428aa156b12020df27d1
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: warped to his body on both skeletons, the skirt swept back and lengthened, the hem torn, cleared off everything under it; its inside drawn as a quilted burgundy lining; decimated; repainted in the atlas (black leather, seams, tears and fraying, a Gothic cross on the back); eight cosmetic bones for the skirt's motion.
- **Western Holster** (the two thigh holsters, empty), Blue Spirit:
  https://sketchfab.com/3d-models/western-holster-106f20f3b8f2451680602814585bf5d8
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: the holster only (not its belt), decimated, mirrored for the left thigh, hung from an original gun belt by drop straps and tied round each thigh; its maps resampled into the atlas.
- **Steel Cap Boot** (the boots), Adel Belloulhi:
  https://sketchfab.com/3d-models/steel-cap-boot-a25f2b93c2904282a91e9388527ee998
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: the boot, its straps and buckles joined, decimated, mirrored for the right foot, fitted to each character's feet and skinned; its maps packed into the atlas; an original engraved steel shin guard on each shaft.
- Downloaded and evaluated, not used: _Belt Buckle_ (oparaskos), _Birds feather_ (Idmental), _Skull Pirate Bracers_ (GetDeadEntertainment), _.44 Magnum Cartridges - 24 Round Box_ (farty84), _Cowboy boots_ (joe-69), _Cowboy Hat (Free)_ (wolfgar74), _Face Mask_ (Jacob.Elhatmi), _3 Great Feathers Pack_ (Incg5764), _Fingerless Gloves_ (madsstensrud), _First-Person Arm & Hand - Fingerless Gloves_ (Exactly), _Gothic Cross_ (W0lffrang), _Black Long Hair_ (zHairezt), _Long hair variants_ (Jan Bláha), _knee pad_ (RivierKlee), _leather belt_ (Cyril43), _Military Character Kit 1.1 (CC0)_ (britdawgmasterfunk), _Neckerchief_ (hectopod), _Old Cowboy Boot_ (telziel), _Scarf Neck_ (relaxnoname), _Skull pendant - Jewellery - 50mm_ (Printed Obsession), _Skull Ring_ (Binhou), _Leather Trench Coat Low Poly_ (parkvisual), _Western Cowboy (Rigged)_ (human being), _WOD Leg Armor_ (TheTimelessPC); all CC BY 4.0; none of their geometry or
  textures ships.

## The Champion (skins/the_champion.glb, skins/the_champion-*.webp)

A legendary Hall of Champions skin (owner's brief and reference image, 2026-12-04; on sale at $19.99):
an original, fictional heavyweight boxing champion, built with the same pipeline
(art/blender/skins, champion.py) on the unchanged Police and Terrorist skeletons, with his own
face and build. Made for this project: the boxer's features, beard, stubble, scars and every
tattoo (lions, crowns, laurels, ornamental bands: original designs), the hooded black satin robe
(gold lapels and cuffs, laurel garlands, the back's crown, wreath, THE CHAMPION lettering and
glove emblem, the skirt's laurels, the gold fringe) and its eight swinging bones, the trunks, the
championship belt's band, plates and stones, the gold chain and the medallion's disc, the hand
wraps (third and first person), the black-and-gold boxing boots, every texture, the levels of
detail and the first-person forearm map. License manifest:
art/blender/skins/the_champion.licenses.json.

- **Mr Sexy Man (Fighter with 13 Animations)** (the base topology and skin weights), Jungle Jim:
  https://sketchfab.com/3d-models/mr-sexy-man-fighter-with-13-animations-127cc242790c422fb9599f774b1c9642
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: fitted to each character's skeleton by its own weights; its body drawn onto the
  anatomy below and bulked; its head replaced by the bust's face; retoned, scars and tattoos
  painted; the skin under the clothes removed; decimated.
- **Male base muscular anatomy** (the body's shape, as a target only), Harshit Prajapati:
  https://sketchfab.com/3d-models/male-base-muscular-anatomy-0954aa04666d45aab9633009318f7b66
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: warped onto the fighter's joints and sampled as a shape; none of its own triangles or
  textures ship.
- **African Male Bust** (the face, and its colour and normal maps), Nick Scott:
  https://sketchfab.com/3d-models/african-male-bust-99e84a66505544d0b100516da6303eb8
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: grafted onto the fighter's neck and welded; brow, nose, jaw and chin reshaped; beard,
  stubble, scars and sweat painted; decimated.
- **(FREE) Golden Lion Head Sculpture** (the belt's and the medallion's lions, the lion reliefs
  and the lion tattoo), TahmidTauz:
  https://sketchfab.com/3d-models/free-golden-lion-head-sculpture-ad94817c0b6f4960be1a3b301cae29e2
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: decimated and squashed to reliefs; recoloured to polished gold; its depth rendered
  into the sleeve, boot and tattoo artwork.
- **A royal crown – a prop** (the belt's crown, the crown tattoo), Virtual Museums of Małopolska:
  https://sketchfab.com/3d-models/a-royal-crown-a-prop-fcd365eacab747d58b8a54ccd178bcb4
  CC0 1.0 (credit not required): https://creativecommons.org/publicdomain/zero/1.0/
  Changes: closed by a remesh, decimated and squashed to a relief; polished gold.
- **Laurel Wreath** (the wreath round the belt's lion), Sleepingcattoo:
  https://sketchfab.com/3d-models/laurel-wreath-3f68ca39015b421299d2b05a9ae189af
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: laid flat on the plate, decimated and squashed to a relief; recoloured to gold.
- The robe's back lettering is set in DejaVu Serif Bold (DejaVu fonts licence: free, rendering
  and embedding allowed), drawn into the texture.
- Downloaded and evaluated, not used (all CC BY 4.0; none of their geometry or textures ships in
  this skin): the other 18 models listed in the manifest's `evaluated_not_used`, each with why.

## Battle Bunny (skins/battle_bunny.glb, skins/battle_bunny-*.webp)

A legendary Mascot Mayhem skin, "Hoppin' Havoc" (owner's brief, 2026-12-04; on sale at
$19.00): an original, fictional rabbit mascot built with the same pipeline
(art/blender/skins, bunny.py) on the unchanged Police and Terrorist skeletons. Not any existing
game's character: no hockey mask, bandolier, logo or likeness from one. Made for this project: the
padded pink plush suit and its seams, zip and stitching, the white belly panel, the mascot head's
shape, eye beads, lids, brows, nose, buck teeth and the stitched cheek repair, the upright and
bent ears and their six swinging bones, the neck collar, the pom-pom tail, the denim, gingham and
carrot repair patches, the dirt and wear, the pink suede combat boots, the padded plush gloves
(third and first person), every texture, the levels of detail and the first-person forearm map.
License manifest: art/blender/skins/battle_bunny.licenses.json.

- **Mr Sexy Man (Fighter with 13 Animations)** (the base topology and skin weights), Jungle Jim:
  https://sketchfab.com/3d-models/mr-sexy-man-fighter-with-13-animations-127cc242790c422fb9599f774b1c9642
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: fitted to each character's skeleton by its own weights; pushed out into a padded suit;
  the head removed; repainted as pink plush; decimated.
- **Cute Bunny** (the starting shape of the mascot head and ears), Minimoku:
  https://sketchfab.com/3d-models/cute-bunny-7d30845d69c4474ebeddd177df6b7f02
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: closed and remeshed; enlarged and reshaped into a mascot head; new eyes, lids, brows,
  nose and teeth; the ears stretched, thinned and one folded; decimated; repainted.
- **Teddy Bear** (the plush pile normal detail), BannedSteak:
  https://sketchfab.com/3d-models/teddy-bear-2b9bb705374848fcb1006ef7cd21c80f
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: a square of its normal map cropped, retiled and sampled across the atlas; its geometry
  and colour map not used.
- **Teddy bears** (the knit rib normal detail on the cuffs and collar), hectopod:
  https://sketchfab.com/3d-models/teddy-bears-e84b12b4ac20402aaf4d40f2219cd0e2
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: its fabric normal map sampled at reduced strength; nothing else used.
- **Tactical Belt "Falcon B1"** (the belt), Mayess:
  https://sketchfab.com/3d-models/tactical-belt-falcon-b1-fef926b200b34bb1bcdaeaa8b23bf00d
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: fitted round the suit's waist and re-weighted; decimated.
- **Tactical pouch** (the belt's pouches), bronelovec:
  https://sketchfab.com/3d-models/tactical-pouch-522c43fcc586486c893f723956803852
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: decimated, scaled and set on the belt.
- Downloaded and evaluated, not used (all CC BY 4.0; none of their geometry or textures ships in
  this skin): the other 8 models listed in the manifest's `evaluated_not_used`, each with why.

## Officer Vice (skins/officer_vice.glb, skins/officer_vice-*.webp)

A legendary Vice City Patrol skin (owner's brief, 2026-12-05; on sale at $19.99): an original,
fictional police glamour character built with the same pipeline (art/blender/skins,
officer_vice.py) on the unchanged Police and Terrorist skeletons. No real department, agency,
insignia or likeness. Made for this project: her face's sculpting and makeup, the halter top,
briefs, harness, choker, garters, leg straps, earrings and duty belt, the over-the-knee boots,
the ponytail, the VICE PATROL patches, every texture, the levels of detail, the first-person
gloves and forearm map. License manifest: art/blender/skins/officer_vice.licenses.json.

- **Anna Ipati (animated)** (the body below the neck, its skin weights and skin texture, and the head's topology (wrapped onto the new face)), Jungle Jim:
  https://sketchfab.com/3d-models/anna-ipati-animated-9ef7dbea47854f49b496e8c0a8332157
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: fitted to the game's Police and Terrorist skeletons; her head reshaped onto Female Head Textured's face; hair, lashes, teeth, tongue, nails, underwear and the skin under the clothes removed; the nipples painted out; decimated; the top, briefs and jacket fronts cut from her surface; fishnets and fingerless gloves painted on.
- **Female Head Textured** (her face: its shape (Anna's head wrapped onto it) and its colour map (sampled onto her face)), Alexander Antipov:
  https://sketchfab.com/3d-models/female-head-textured-e774147bf2224e6f83ec89f67ec2ecb6
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: aligned and wrapped, its colour resampled per texel and toned to her body; the jaw slimmed, the lips fuller, the nose tip smaller; smoky eye makeup, liner, brows, blush and red gloss lips painted on; its eyes, teeth and own mesh not shipped.
- **Women's cropped Leather Jacket** (the cropped uniform jacket (mesh and its leather maps)), srgallimore:
  https://sketchfab.com/3d-models/womens-cropped-leather-jacket-cbea02f813454fdb88ddf695dad0ba95
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: seams welded, warped onto her body, cut to short sleeves and a bolero hem, opened wide at the front, rolled cuffs added, kept clear of the top and skin, weighted from her body, decimated; recoloured navy vinyl with silver hardware and our own VICE PATROL patches.
- **POLICE CAP 1** (the peaked cap), alexhanks:
  https://sketchfab.com/3d-models/police-cap-1-8c0da39338e645e8aae8e3dc27972d3e
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: its logo and second crown left out, each piece decimated, scaled and set on her head, tilted back; flat navy crown, black visor, leather band and silver cord; our own badge on it.
- **Police Badge** (the shield badges on the cap and the top), oparaskos:
  https://sketchfab.com/3d-models/police-badge-283ad36c25c7438299922707fc17690e
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: decimated, scaled and set on; plain silver (no department marks).
- **Belt Buckle** (the duty belt's buckle), oparaskos:
  https://sketchfab.com/3d-models/belt-buckle-59752114f2f8430b8974ae40532fc048
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: decimated, scaled and set on the belt; silver.
- **Portable Radio – Walkie Talkie (Dual Band)** (the radio on the belt), oblivionhero:
  https://sketchfab.com/3d-models/portable-radio-walkie-talkie-dual-band-0b44c0e7c01c4ba883d748640c022d8e
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: decimated, scaled and set on the belt; black.
- **Nederlandse Politie Handboeien** (the handcuffs on the belt), Jan Koorteman:
  https://sketchfab.com/3d-models/nederlandse-politie-handboeien-3c705cd9cd0b436dbc2987fac27af7aa
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: decimated, scaled and hung on the belt; silver.
- **Tactical pouch** (the belt pouch), bronelovec:
  https://sketchfab.com/3d-models/tactical-pouch-522c43fcc586486c893f723956803852
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: decimated, scaled and set on the belt; black.
- **Western Holster** (the thigh holster (empty)), Blue Spirit:
  https://sketchfab.com/3d-models/western-holster-106f20f3b8f2451680602814585bf5d8
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: only the holster piece kept, decimated, set on the right thigh with new straps and a drop strap; black leather.
- Downloaded and evaluated, not used (all CC BY 4.0; none of their geometry or textures ships in
  this skin): the other 7 models listed in the manifest's `evaluated_not_used`, each with why.

## Blackwater Raider (skins/blackwater_raider.glb, skins/blackwater_raider-*.webp)

A mythic Blackwater Corsairs skin (owner's brief and concept image, 2026-12-05; on sale at
$19.99): an original modern maritime raider built with the same pipeline (art/blender/skins,
blackwater.py) on the unchanged Police and Terrorist skeletons. Not any existing game's character.
Made for this project: the neck turns, the scarf's tail, the chest rig's harness, placard and
canisters, the gold chains and the medallion, the belt and buckle plate, the burgundy sash with
its knot and tails, the watch, wristbands, bead bracelet and brass knuckles, the tank and cargo
trousers (from his own skin), the textile art, the maritime tattoos, every texture, the levels of
detail, the first-person forearm and glove maps. License manifest:
art/blender/skins/blackwater_raider.licenses.json.

- **Mr Sexy Man (Fighter with 13 Animations)** (the base topology and skin weights), Jungle Jim:
  https://sketchfab.com/3d-models/mr-sexy-man-fighter-with-13-animations-127cc242790c422fb9599f774b1c9642
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: fitted to each character's skeleton by its own weights; drawn onto the anatomy below;
  retoned, tattoos and gloves painted; the skin under the clothes removed; decimated.
- **Male base muscular anatomy** (the body's shape), Harshit Prajapati:
  https://sketchfab.com/3d-models/male-base-muscular-anatomy-0954aa04666d45aab9633009318f7b66
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: used as a shape target only (none of its triangles or textures ship).
- **shemag** (the head wrap's layers and folds), finnishssovec:
  https://sketchfab.com/3d-models/shemag-ba78a5809c1f41a9bdb55d12ed8a3c29
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: fitted to the head and kept off the skin; recoloured black and burgundy with original
  gold art painted over it; decimated.
- **Glasses yellow** (the goggles), vinigor:
  https://sketchfab.com/3d-models/glasses-yellow-2c38a0d71fc64064b162b33154334265
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: widened to a wraparound fit; decimated; repainted amber and black.
- **Ammo Pouches PBR asset** (the three chest pouches), Dominik Biały:
  https://sketchfab.com/3d-models/ammo-pouches-pbr-asset-e1c37b67c44f4e6391431fd11c99a46f
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: placed on the chest rig; decimated; its map darkened.
- **Leather Ammo Pouch (ww1)** (the skull pouch), Janovich:
  https://sketchfab.com/3d-models/leather-ammo-pouch-ww1-70ba62f647e940e691e78bf0b61997f7
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: the pouch alone, decimated, its map darkened.
- **Ship's wheel** (the ship's-wheel pendant), galaxxxy:
  https://sketchfab.com/3d-models/ships-wheel-7db785e378c848ba9c14f90f60d0c356
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: shrunk to a 6 cm pendant; decimated; turned antique gold; a medallion added on the hub.
- **Medieval Anchor (Free)** (the anchor relief on the buckle), wolfgar74:
  https://sketchfab.com/3d-models/medieval-anchor-free-5896ac54d63e4b84bd32e0b232619dfd
  CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
  Changes: flattened into a relief on the buckle plate; decimated; brass.
