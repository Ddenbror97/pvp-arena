# Blackwater Raider — audit and external asset shortlist (for approval)

Owner's brief and concept image, 2026-12-05 (mythic, Blackwater Corsairs, suggested $19.99,
`availability: "dev"` until approved). This file covers steps 1–7 of the brief's workflow: the
audit of what we already have, the reference broken into parts, and the Sketchfab models to
download. Nothing is built yet.

## 1. Audit: what the skin is built on

| Area | What exists | Use for Blackwater Raider |
| --- | --- | --- |
| Skeletons | Two game rigs, `police` and `terrorist`; every outfit GLB carries both (`police-rig`, `terrorist-rig`). No skin has ever changed a bone. | Same. Bones, bind pose, hitboxes, capsules, camera height and IK stay the base characters'. |
| Male body | `sources/fighter` (Jungle Jim's CC4 "Mr Sexy Man", CC BY): Mad Joker, The Undertaker, The Champion. The Champion's body is drawn onto `sources/anatomy` (muscular anatomy) and bulked. | Reuse the Champion's method: fighter topology and weights, drawn onto the anatomy, a bit leaner than the boxer (athletic, not heavyweight). Face stays the fighter's under the wrap (the head is kept whole under it, never hollow). |
| Fitting | Designed in the body's bind space, fitted to each rig by the body's own weights (`sakura_body.py` lineage); garments take the skin's weights where they lie. | Same. |
| Secondary motion | Cosmetic bones swung by the game, never networked: `cloak_*` (Azrael, `character-cloak.ts`), `coat_*` (Undertaker, `character-coat.ts`), `robe_*` (Champion). | Bandana tails: 2 chains × 3 bones from the head. Sash ends: 2 chains × 2–3 bones from the hips, like `robe_*`. No cloth simulation. |
| Levels of detail | `skin_lods.mjs`: 4 levels, picked by size on screen; `LOD_RANGE`, `LOCK_RIMS`, `LOD_POSES`. Undertaker (mythic): 36.4k / 13k / 6k / 3k. | Same tool. Budget 34–36k LOD0, then about 13k, 6k, 3k. |
| Textures | One atlas per skin: 2048 colour, 1024 normal, 512 metal/rough (WebP). | Same. The bandana art may need a 2048 cell of its own: that is the first thing to test. |
| First person | No separate arm mesh per skin: the guns' own hands, with `bareForearms` (a forearm map: skin, tattoos) and `gloveMaps` (fingerless gloves painted in the viewmodel glove UVs: `whiskey_fp_gloves.py`, rifle and pistol hand textures). | Tattoos and the watch painted into the forearm map; black leather fingerless gloves with brass knuckle studs painted into both glove maps. A real watch mesh in first person would be new infrastructure across every viewmodel: see "Open points". |
| Equipment | In battle royale a character skin shows only the backpack: looted helmets and vests are not drawn over any skin (`br/character-gear.ts`). | Helmets never meet the bandana. The backpack levels and backpack skins must clear the bandana tails: checked with `layer_check.py`. |
| Checks | `hole_check.py`, `gap_check.py`, `layer_check.py`, `check_skin.py`, the 16 game poses in `game-poses.json`, `skin-preview/capture.mjs`, `turntable.mjs`, `store/render-previews.mjs`, `tests/fps-character-skins.test.ts`. | All of them, on every LOD and both rigs. |
| Registry | `CHARACTER_SKINS` in `src/lib/fps/character-skins.ts` (codes 0–13 used; Officer Vice is in progress on its own branch), a `public.cosmetics` row, store and locker read the registry. | Next free code at build time; row inactive (`dev`). |

## 2. The reference, part by part

| Part | What the concept shows | Plan |
| --- | --- | --- |
| Head wrap | Layered burgundy/black shemagh-style wrap over the crown, a band across the forehead, the lower face to the nose, wrapped round the neck and onto the shoulders, a tail hanging down the back. Gold compass roses on the forehead and over the mouth, skull-and-cutlass motifs, embroidered borders, fringed edges. | Built here on the head from the downloaded wraps' folds (below): closed layers, a knot at the back, two tails on cosmetic bones. Original textile art painted in bind space so the compasses land on the forehead and mouth. |
| Goggles | Wide wraparound dark amber lenses, black frame, side arms, strap. | Downloaded safety glasses reshaped wider, a strap added; amber lens shader (no reflection probes). |
| Shirt | Fitted charcoal sleeveless shirt. | Built from the torso's skin (the Mad Joker tank method) or the downloaded undershirt. |
| Chest rig | Black H-harness with three tall double pouches, a leather pouch with a skull, brass canisters, a burgundy canister, clips. | Harness straps built (Mad Joker's chest rig method); pouches from the downloads. |
| Necklaces | Two gold chains, a ship's-wheel compass pendant with a skull. | Pendant composed from a ship's wheel, a compass dial and PolyOne's skull; chains as flattened tubes with the links baked. |
| Arms | Heavy black-ink tattoos: left shoulder compass rose, sailing ship, waves, octopus round the forearm; right arm complementary nautical work. | Original art painted on the skin (third person and the forearm map). |
| Gloves | Black leather fingerless gloves, brass knuckle studs, wrist strap. | Third person from the fingerless glove sources; first person painted maps. |
| Watch, wristbands | Gold watch on the left wrist, leather and bead bands. | Watch built here (round gold case, bracelet; no real brand's design); bands from the downloads. |
| Belt, buckle | Wide black leather belt, rectangular brass buckle with an anchor. | Leather belt source plus a buckle plate built here with an anchor relief. |
| Sash | Burgundy cloth round the waist, knotted on the left hip, frayed ends to mid-thigh. | Built here (no usable free sash exists), ends on cosmetic bones. |
| Trousers | Dark olive/charcoal cargo trousers, cargo pockets, knee seams, straps. | Downloaded cargo trousers, or the Gorka trousers already in the pipeline. |
| Boots | Tall black leather lace-up combat boots. | Downloaded combat boot, fitted to each rig's feet. |
| Belt gear | Dagger in a sheath, leather pouches, a hook/carabiner. | Empty sheath only (no knife shape that reads as a second weapon), pouches, carabiner. |

## 3. Sketchfab shortlist

Checked 2026-12-05 through Sketchfab's own API for each listing: title, author, licence,
"downloadable", triangle count, and tags (models tagged as AI-made or NoAI were dropped). All
picks are **free** and **CC BY 4.0**: commercial use, changes and distribution inside a browser
game are allowed with credit (in `public/fps/models/ATTRIBUTION.md` and
`blackwater_raider.licenses.json`). Nothing needs buying.

**Format:** on each page, *Download 3D Model* → **glTF**, the same as every other skin source.
Texture sizes are only shown in that dialog after you sign in, so they are not listed here.

**Where to put them:** send the zips here as before (or unzip each into
`art/blender/skins/sources/<folder>`). Folder names are below.

### Head wrap (the most important part)

| Pick | Folder | Model | Author | Tris | Why / what changes |
| --- | --- | --- | --- | ---: | --- |
| **1** | `bw_shemag` | [shemag](https://sketchfab.com/3d-models/shemag-ba78a5809c1f41a9bdb55d12ed8a3c29) | finnishssovec | 2.5k | A shemagh wrapped over the head and face in red/black: the closest shape to the concept. Its layers are the starting folds; refitted to our head, thickened, the eye gap opened for the goggles, extra neck turns and two tails added. Retextured with our own art. |
| alt | `bw_turban` | [Turban (Open)](https://sketchfab.com/3d-models/turban-open-069b38c215a94b47af85c02757f0e818) | shimtimultimedia | 26.6k | Sculpted cloth winding: real fold geometry for the crown and forehead band. Folds baked into the normal map; not its religious form. |
| alt | `bw_shemagh_pack` | [Helmet Mask Shemagh Pack](https://sketchfab.com/3d-models/helmet-mask-shemagh-pack-1d1889514b5047189d64ea690777134a) | 00amza | 34.3k | Low-poly shemagh pieces among helmets and masks. Evaluated for Azrael and not used then; listed as a fallback. |
| alt | `bw_bandana_mask` | [Bandana Mask](https://sketchfab.com/3d-models/bandana-mask-1d39e7ae6b5748acb2ffddf420893f5a) | Tactical_Beard | 0.6k | A face bandana (triangle over the mouth): a guide for the lower-face layer. |
| alt | `bw_knot` | [KNOTTED FABRIC](https://sketchfab.com/3d-models/knotted-fabric-60d95d517d5143c68e8998c9bbd826ac) | tobia.cecchin | 215k | A sculpted fabric knot: baked onto the knot at the back of the head. |

### Goggles

| Pick | Folder | Model | Author | Tris | Why / what changes |
| --- | --- | --- | --- | ---: | --- |
| **1** | `bw_glasses` | [Glasses yellow](https://sketchfab.com/3d-models/glasses-yellow-2c38a0d71fc64064b162b33154334265) | vinigor | 14.8k | Wraparound safety glasses with a one-piece tinted lens: the reference's shape. Widened, frame thickened and made black, rubber edge and strap added, amber/bronze lens; reduced to about 2k. |
| alt | `bw_eyepro` | [Eye protection glasses](https://sketchfab.com/3d-models/eye-protection-glasses-0ba6c4545fe14f0d9b8406ff030fd042) | vinigor | 35.9k | Sealed goggle form with a rubber surround. |
| alt | `bw_ski` | [Ski Goggles](https://sketchfab.com/3d-models/ski-goggles-29bf30fb9c4d43548106c095505054a2) | BlurryRender | 5.7k | Goggle with a strap; flatter than the concept. |

### Shirt, chest rig and pouches

| Pick | Folder | Model | Author | Tris | Why / what changes |
| --- | --- | --- | --- | ---: | --- |
| **1** shirt | `bw_undershirt` | [Undershirt](https://sketchfab.com/3d-models/undershirt-2b27f3d96703411187aad64dde3e1f05) | Crezy3D | 11.4k | Male sleeveless undershirt with folds. Fitted, darkened to charcoal, worn edges and salt stains. Fallback: built from the torso's skin as Mad Joker's tank was. |
| alt shirt | `bw_sleeveless` | [sleeveless shirt](https://sketchfab.com/3d-models/sleeveless-shirt-77de2bf888f5415d85f8fb672227fa20) | zyadelbrdan74 | 19.8k | Fitted male tank. |
| **1** pouches | `bw_leather_pouches` | [Ammo Pouches PBR asset](https://sketchfab.com/3d-models/ammo-pouches-pbr-asset-e1c37b67c44f4e6391431fd11c99a46f) | Dominik Biały | 4.0k | Three worn leather pouches in a row: exactly the concept's front pouches. Darkened, brass snaps, a skull ornament on one. |
| **2** pouch | `bw_leather_pouch` | [Leather Ammo Pouch (ww1)](https://sketchfab.com/3d-models/leather-ammo-pouch-ww1-70ba62f647e940e691e78bf0b61997f7) | Janovich | 22.6k | Detailed single leather pouch with flap; reduced, for the skull pouch and belt pouches. |
| alt rig | `bw_vest_pack` | [Vest Armor Holster LowPoly GameReady Pack](https://sketchfab.com/3d-models/vest-armor-holster-lowpoly-gameready-pack-7c41d35e505c4057abe60f89537408bd) | 00amza | 18.2k | Includes harness straps and holsters; a guide for the H-harness. The harness itself is planned as built geometry (Mad Joker's chest rig method), since no free chest rig matched. |
| reuse | `magpouch` | [Tactical pouch](https://sketchfab.com/3d-models/tactical-pouch-522c43fcc586486c893f723956803852) | bronelovec | 4.2k | Already in the pipeline (re-download needed). |

### Trousers, sash, boots

| Pick | Folder | Model | Author | Tris | Why / what changes |
| --- | --- | --- | --- | ---: | --- |
| **1** trousers | `bw_cargo` | [Cargo Pants](https://sketchfab.com/3d-models/cargo-pants-15af6dd7d5274fc5be6e09e245154761) | Alexandru Jardan | 18.9k | Retopologised Marvelous Designer cargo trousers with real folds and pockets. Recoloured olive/charcoal, knee seams, straps, wear; tucked into the boots. |
| alt trousers | `bw_cargo_m` | [Male Cargo pants](https://sketchfab.com/3d-models/male-cargo-pants-3b54687837684dfea0552291c0ab88bc) | Alexander Kurmanin | 10.0k | Male cargo trousers (MetaHuman fit), lighter. |
| alt trousers | `gorka` | Gorka trousers already in the pipeline | DanlyVostok | — | Proven fit, but plainer pockets. |
| sash | — | none suitable | — | — | Searched (sash, waist sash, scarf, obi): nothing usable. Built here: wrapped band, knot, two frayed ends on cosmetic bones. |
| **1** boots | `bw_boot` | [military combat boot](https://sketchfab.com/3d-models/military-combat-boot-fb5e38ab2dc840ebbc03ad01d95a17c2) | denj666 | 70.9k | Tall black lace-up combat boot, as in the concept. Reduced to about 4k a pair, mirrored, fitted to each rig's feet. |
| alt boots | `ut_steel_cap_boot` | [Steel Cap Boot](https://sketchfab.com/3d-models/steel-cap-boot-a25f2b93c2904282a91e9388527ee998) | Adel Belloulhi | 16.7k | Already in the pipeline (Undertaker); re-download needed. |

### Gloves and wrists

| Pick | Folder | Model | Author | Tris | Why / what changes |
| --- | --- | --- | --- | ---: | --- |
| **1** | `ut_fgloves_mads` | [Fingerless Gloves](https://sketchfab.com/3d-models/fingerless-gloves-339107d2f199454099412ea673148036) | madsstensrud | 15.3k | Already evaluated for the Undertaker. Third-person glove shell; black leather. |
| **2** | `bw_brass_knuckle` | [Glove - Brass knuckle](https://sketchfab.com/3d-models/glove-brass-knuckle-96144ab7335f4a2e9ff1939ef8b5c204) | POLYTRICITY | 19.9k | Leather glove with brass knuckle plates (4k maps): the knuckle studs and panels are baked from it for third and first person. |
| **3** | `fpgloves` | [First-Person Arm & Hand - Fingerless Gloves](https://sketchfab.com/3d-models/first-person-arm-hand-fingerless-gloves-1db487dc4cda4c2e93e79e7989eb587d) | Exactly | 16.4k | **Already in project files** (Officer Vice). Hard-knuckle fingerless glove for FPS view, baked into our glove maps. |
| reuse | `fglove` | [fingerless glove](https://sketchfab.com/3d-models/fingerless-glove-9f608265ed4540bdbd05f8b7a1f3f959) | DJMaesen | 1.9k | Light fallback, already in the pipeline. |
| band | `bw_bracelet` | [Bracelet](https://sketchfab.com/3d-models/bracelet-f1526584726d4e87a735d9732c227a74) | BehNaM | 1.5k | Braided leather wristband. |
| watch | — | built here | — | — | The free gold watches found copy real luxury models' designs (and one listing is tagged NoAI). An original round gold watch is simple to build and paint. |

### Gold, brass and belt

| Pick | Folder | Model | Author | Tris | Why / what changes |
| --- | --- | --- | --- | ---: | --- |
| pendant frame | `bw_wheel` | [Ship's wheel](https://sketchfab.com/3d-models/ships-wheel-7db785e378c848ba9c14f90f60d0c356) | galaxxxy | 6.8k | Brass-hubbed ship's wheel: the pendant's outer ring and spokes, shrunk to 6 cm, gilded. |
| pendant dial | `bw_compass` | [Compass, brass in Victorian style](https://sketchfab.com/3d-models/compass-brass-in-victorian-style-glass-copper-e31ff1e1715d4fffad5634919c83c6dc) | Rylae Shylna | 0.8k | Compass case and dial for the pendant's centre. |
| pendant skull | `skull` | [Free Pack - Human Skull](https://sketchfab.com/3d-models/free-pack-human-skull-16c47e71dc594ae2ac81ed99a8e3f94c) | PolyOne Studio | 36.6k | Already in the pipeline (Azrael, Undertaker); a small gold skull over the dial. |
| alt wheel | `bw_wheel2` | [Ship Wheel](https://sketchfab.com/3d-models/ship-wheel-eda936bf1f0a4b2b8adb8548cb92f880) | demidrew | 17.8k | Wooden ship's wheel, cleaner spokes. |
| chain | `bw_chain` | [Gold necklace / chain](https://sketchfab.com/3d-models/gold-necklace-chain-8bb2ebea4fbd4a3a9b21cba9f5d5fdc8) | Mckai | 26.3k | A gold chain hanging free: its link pattern is baked onto a light tube. |
| belt | `ut_leather_belt` | [leather belt](https://sketchfab.com/3d-models/leather-belt-8cba1fb2d0b6442cb0b7aa903025676c) | Cyril43 | 8.0k | Already in the pipeline. Widened, black, stitched. |
| buckle | `ut_belt_buckle` | [Belt Buckle](https://sketchfab.com/3d-models/belt-buckle-59752114f2f8430b8974ae40532fc048) | oparaskos | 3.1k | Already in the pipeline. The plate is rebuilt rectangular; the anchor relief below is set on it. |
| anchor | `bw_anchor` | [Medieval Anchor (Free)](https://sketchfab.com/3d-models/medieval-anchor-free-5896ac54d63e4b84bd32e0b232619dfd) | wolfgar74 | 2.4k | A classic anchor shape, flattened into the buckle's relief (and the tattoo reference). |
| alt anchor | `bw_anchor2` | [Old Bronze Anchor](https://sketchfab.com/3d-models/old-bronze-anchor-cdd15e90d30d4b07a3ff38eaa20bf896) | Daniel Bobrowski | 3.2k | Bronze game asset. |
| carabiner | `bw_carabiner` | [Carabiner](https://sketchfab.com/3d-models/carabiner-76df2133137847febdb4d5fbe92b3ac2) | Swingly | 0.6k | Recoloured antique brass, on the rig and belt. |
| sheath | `bw_sheath` | [Dagger & Sheath](https://sketchfab.com/3d-models/dagger-sheath-9ce4964f9a424ede9a92239b240b147c) | avmkrj | 3.0k | **Sheath only** (the dagger is left out): leather on the belt, empty. |
| skull ornaments | `ut_skull_ring` | [Skull Ring](https://sketchfab.com/3d-models/skull-ring-cbf799fad63e40d48cca3c9d5c67d337) | Binhou | 3.5k | Already in the pipeline; the skull for pouch and rig ornaments. |

### Body (already in the pipeline, re-download needed)

| Folder | Model | Author | Tris | Use |
| --- | --- | --- | ---: | --- |
| `fighter` | [Mr Sexy Man (Fighter with 13 Animations)](https://sketchfab.com/3d-models/mr-sexy-man-fighter-with-13-animations-127cc242790c422fb9599f774b1c9642) | Jungle Jim | 254k | Topology, weights, hands, feet, head (as Mad Joker, Undertaker, Champion). |
| `anatomy` | [Male base muscular anatomy](https://sketchfab.com/3d-models/male-base-muscular-anatomy-0954aa04666d45aab9633009318f7b66) | CharacterZone (credited before as Harshit Prajapati: same listing, renamed account) | 37.6k | The muscular shape the body is drawn onto (as the Champion). |
| `bodybuilder` | [Bodybuilder Man Anatomy Practice Basemesh](https://sketchfab.com/3d-models/bodybuilder-man-anatomy-practice-basemesh-67f60a34b71e497ead72645e8c5e9151) | AaronJOlson | 48.0k | Arm definition reference (The Enforcer's arms). Optional. |

Only `license.txt` of the pipeline's sources is committed; the model files themselves are not in
the repository, so these must be downloaded again.

### Excluded

AI-generated listings (e.g. *Tactical Gear Pouch* by yronthal, made with Meshy; the
s8819296/"Pigcraft" desert assassin models); NoAI-tagged ones (*scarf* by Axiengine, the Chopard
watches); real brands or franchises (*Free Sunglasses Set* with Ray-Ban and others, the
Royal-Oak-style watches, the Slytherin locket); NonCommercial licences (*Military boots* by
D.art); Sketchfab "Free Standard" listings (licence differs from CC BY; not needed); the
*Palestinian Scarf* and *Sikh Turban* (real cultural/political garments: only the neutral
turban's folds are used, with our own art); "gold Compass 3d" (actually a pocket watch).

## 4. Built here (no suitable free asset)

The textile art (compass roses, skulls, crossed cutlasses, anchors, borders, gold thread), the
tattoos, the sash, the chest harness straps, the watch, the buckle plate, the brass and burgundy
canisters, the bandana's tails and knot, and every texture. Fabric, leather and metal surfaces
are procedural as in the other skins; ambientCG / Poly Haven (CC0) maps only if a surface needs
them.

## 5. Open points for the owner

- **First-person watch.** Today first-person skins change only textures on the guns' own hands.
  The watch and wristbands can be painted (with a normal map) into the forearm map at no cost and
  match the third-person ones, or a real watch mesh can be added to the viewmodels, which touches
  every weapon's hands and is a bigger change. Plan: painted first, unless you want the mesh.
- **Helmets.** No change needed: a skin is never drawn with a looted helmet (only the backpack).
- **Budget.** 34–36k triangles at LOD0, as the Undertaker (the brief's 30–40k).
