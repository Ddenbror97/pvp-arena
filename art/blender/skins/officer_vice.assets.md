# Officer Vice — external asset shortlist (for approval)

Researched 2026-12-05. Every model below was checked on its own Sketchfab page (title, author,
licence, "Download 3D Model" button, triangle count, no "Generated with AI" label, no NoAI tag),
except where marked *search listing only* (the page did not render for the checker; the licence
and counts come from Sketchfab's own search listing). All are free. None is paid, ripped, AI-generated
or NoAI. Every licence is **CC BY 4.0**: commercial use, modification and distribution in a browser
game are allowed with credit (public/fps/models/ATTRIBUTION.md, `officer_vice.licenses.json`).
Formats: Sketchfab offers every downloadable model as **glTF** (download that one, as for the other
skins) plus the author's original upload.

Excluded on purpose: NoAI-tagged models (e.g. *Officer Hat* by A1); AI-generated ones (several
holsters, harnesses and swimsuits); paid/royalty-free market assets (CGTrader, RenderHub,
Superhive: would need your approval and purchase); zHairezt's hair (credits Zepeto: provenance
unclear); NonCommercial licences (*Choker "Ada"*, *Handheld Portable Radio* by abg_3d).

Folder = where to unzip it: `C:\Users\Wesc9\Projects\pvp-arena\officer-vice-sources\<folder>\`.

## Primary picks (download these)

| # | Component | Folder | Model (link) | Author | Tris | Notes / changes |
|---|---|---|---|---|---|---|
| 1 | **Face / head (new)** | `head` | [Female Head Textured](https://sketchfab.com/3d-models/female-head-textured-e774147bf2224e6f83ec89f67ec2ecb6) | Alexander Antipov (Dessen) | 44.2k | *search listing only.* Realistic textured head: 4096 head maps (colour, bump, specular), 2048 eyes and teeth. Retopologised to ~6–8k, set on the body's neck, makeup (smoky eyes, gloss lips, blush), blue eyes, lashes and brows rebuilt. Not Sakura's/Mad Queen's face. |
| 2 | Body | `anna` | [Anna Ipati (animated)](https://sketchfab.com/3d-models/anna-ipati-animated-9ef7dbea47854f49b496e8c0a8332157) | Jungle Jim | 403k | Our validated female body (Mad Queen, Whiskey Rose, Sakura). Body only, below the neck; reshaped to the hourglass with mesh edits; skeleton untouched. |
| 3 | Ponytail | `haircards` | [Hair Cards_FBX](https://sketchfab.com/3d-models/hair-cards-fbx-ad1ac6f162ff43a3ae175982bf770c3e) | POLYTRICITY | 1.3k | 11 hair strips, 4096 maps (root/tip/tone mask, normal, AO, depth). The ponytail, hairline and loose face strands are laid out from these strips (blonde, darker roots). Cosmetic tail bones like the cloak/coat ones. |
| 4 | Police cap | `cap` | [POLICE CAP 1](https://sketchfab.com/3d-models/police-cap-1-8c0da39338e645e8aae8e3dc27972d3e) | alexhanks | 210k | Peaked police cap. Decimated/retopologised to ~3k, navy crown, glossy black visor, leather band, our own badge. |
| 5 | Cropped jacket | `cropjacket` | [Women's cropped Leather Jacket](https://sketchfab.com/3d-models/womens-cropped-leather-jacket-cbea02f813454fdb88ddf695dad0ba95) | srgallimore | 2.2k | Already in the pipeline (Mad Queen). Cut to short sleeves, police collar, navy vinyl, shoulder patches, epaulettes. |
| 6 | Top and briefs | `swimsuit` | [Swimsuit](https://sketchfab.com/3d-models/swimsuit-407ad753558b423abb4e71a6de96ac6a) | Nerabwyn | 11.1k | Rigged, textured garment base. Refitted as the navy vinyl top and high-cut briefs, with coverage as in the reference. Fallback: built from the body's surface, as Sakura's crop top was. |
| 7 | Choker | `collar` | [Leather collar](https://sketchfab.com/3d-models/leather-collar-aac1fff2db8e4b808c1a553f9146d261) | LavinaHusky | 33.8k | Leather choker with buckle and O-ring. Decimated to ~1k. |
| 8 | Radio | `radio` | [Portable Radio – Walkie Talkie (Dual Band)](https://sketchfab.com/3d-models/portable-radio-walkie-talkie-dual-band-0b44c0e7c01c4ba883d748640c022d8e) | KrylatovKim | 4.8k | Game-ready, 4k base + 2k screen maps. Black housing, clip, on the belt. |
| 9 | Handcuffs | `cuffs` | [Nederlandse Politie Handboeien](https://sketchfab.com/3d-models/nederlandse-politie-handboeien-3c705cd9cd0b436dbc2987fac27af7aa) | Jan Koorteman (andy.heuvel) | 8.6k | Hinged police cuffs. Reduced to ~2k, brushed silver, hung from the belt. |
| 10 | Thigh holster | `holster` | [Western Holster](https://sketchfab.com/3d-models/western-holster-106f20f3b8f2451680602814585bf5d8) | Blue Spirit | 16k | Leather holster (Blender + Substance). Re-cut as a black drop-leg holster with thigh straps. **Empty**: the decorative holster shows no second gun. |
| 11 | Gloves (first person) | `fpgloves` | [First-Person Arm & Hand – Fingerless Gloves](https://sketchfab.com/3d-models/first-person-arm-hand-fingerless-gloves-1db487dc4cda4c2e93e79e7989eb587d) | Exactly | 16.4k | *search listing only.* Hard-knuckle fingerless gloves made for FPS view. Their panels, knuckles and strap are baked into black-leather glove maps for our viewmodel hands. |
| 12 | Gloves (third person) | `fglove` | [fingerless glove](https://sketchfab.com/3d-models/fingerless-glove-9f608265ed4540bdbd05f8b7a1f3f959) | DJMaesen | 1.9k | Already in the pipeline. 2k maps. Black leather, wrist strap. |
| 13 | Boots | `boots` | [Black boots](https://sketchfab.com/3d-models/black-boots-fcca2bfba5be404c996b3fccdcb7dee8) | Toxic (wutianci) | 45.4k | Female black leather boots. Shaft extended over the knee to match the reference; reduced to ~4k per pair. |
| 14 | Badge | `badge` | [Police Badge](https://sketchfab.com/3d-models/police-badge-283ad36c25c7438299922707fc17690e) | oparaskos | 1.2k | Generic shield badge with a normal map. Our own fictional department art (no real agency). |

Already in the repo's pipeline, no new download needed: duty belt ([Tactical Belt "Falcon B1"](https://sketchfab.com/3d-models/tactical-belt-falcon-b1-fef926b200b34bb1bcdaeaa8b23bf00d), Mayess), pouch ([Tactical pouch](https://sketchfab.com/3d-models/tactical-pouch-522c43fcc586486c893f723956803852), bronelovec) and buckles ([Belt Buckle](https://sketchfab.com/3d-models/belt-buckle-59752114f2f8430b8974ae40532fc048), oparaskos). Only their `license.txt` is committed, though: the model files must be downloaded again into `falcon`, `magpouch` and `ut_belt_buckle`.

## Alternatives

| Component | Model | Author | Tris | Why not first |
|---|---|---|---|---|
| Face | [Realistic female head study](https://sketchfab.com/3d-models/realistic-female-head-study-14597fdaf88f4636b3c79420d8422652) | CoryRichards | 50k | Good sculpt ("free to use for whatever"), but untextured: skin maps would be painted from scratch |
| Face | [Woman head](https://sketchfab.com/3d-models/woman-head-34af2e5bf1464a5fa87ef37db5389f23) | zhuoyi0904 | 210k | Includes hair; no texture info; heavier |
| Cap | [German WW1 Officer's Cap](https://sketchfab.com/3d-models/german-ww1-officers-cap-d6a9124ca56545aaba5c282456f22f35) | dawiderodawid | 15.7k | Right peaked-cap form and lighter, but military; re-textured navy/black |
| Jacket | [T-Shirt for Female](https://sketchfab.com/3d-models/t-shirt-for-female-fbd56879e5c54b53b3d75d987342c8f8) | DaaGHrii | 11.1k | Short sleeves already, 4K textures; no collar or structure |
| Radio | [Handheld Radio](https://sketchfab.com/3d-models/handheld-radio-2d2dcaae656145b7911c3a34b3af01c6) | bryanv7 | 2.9k | Lighter, simpler |
| Handcuffs | [Low Poly Handcuffs](https://sketchfab.com/3d-models/low-poly-handcuffs-da1c82132ae64c13914904329799f56e) | fynxie | 2.4k | Already light; less detail |
| Holster | [Holster](https://sketchfab.com/3d-models/holster-847aa2b4c5ac4f41b1abb5d58f86c224) | Vlad.Mojaev | 23.7k | Tactical nylon with a mag pouch (less leather) |
| Boots | [high heel boots](https://sketchfab.com/3d-models/high-heel-boots-99c8cc9c1f3d4b97bbca725d74a02dba) | Toxic | 103k | Heels: would shift the drawn foot off the game's flat-foot pose |
| Boots | [Rufus Thigh High Heel Ballet Boots](https://sketchfab.com/3d-models/rufus-thigh-high-heel-ballet-boots-b90eafc654d14eaea3e7a95f54d0bdc5) | raulbila95 | 232k (low/med/high) | Thigh-high, but ballet heels |
| Boots | [Boots](https://sketchfab.com/3d-models/boots-3a5e3f5d289d4a8a88181087347b1b15) | dynastro | 7.3k | Long female boots, light; plainer |
| Fishnet | [Fabric Lace 050](https://3dtextures.me/2026/05/04/fabric-lace-050-free-seamless-pbr-texture/) (3dtextures.me) | Katsukagi | — | CC0, 1k free maps; a lace, not a plain diamond net |

## Built in the pipeline (no suitable free asset)

- **Leather harness and garters**: every harness found was paid, AI-generated or the wrong kind
  (sword/dog harness). Built as strap geometry on the body, with the buckles above. The same goes
  for the thigh straps and garters.
- **Fishnet**: a procedural diamond net baked into the leg texture, with no geometry or alpha, in
  three mip-safe densities so it does not shimmer at distance (as Mad Queen's).
- **Earrings, epaulette buttons, patches**: small parts. The patches and badge use original
  fictional art: "VICE PATROL" with a star, no real department.
