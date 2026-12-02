# Character skins (Shadow Operator, Desert Raider, Azrael — Death Stalker, The Enforcer)

Cosmetic outfits for the Police and Terrorist characters, built from downloaded Sketchfab
clothing (CC BY 4.0, credited in `public/fps/models/ATTRIBUTION.md`) and fitted offline to the
game's own skeletons. The runtime side is `src/lib/fps/character-skins.ts` (registry),
`character-skin-mesh.ts` (binding) and `first-person-skin.ts` (gloves and sleeves in first person).

| Output | Rigs | Triangles (outfit) | Textures |
| --- | --- | --- | --- |
| `public/fps/models/skins/shadow_operator.glb` | Police, Terrorist | 14.7k, 12.0k | 2048 colour, 1024 normal, 512 metal/rough (WebP) |
| `public/fps/models/skins/desert_raider.glb` | Police, Terrorist | 13.8k, 13.3k | same |

The Police outfit is drawn with the base Police head (6.4k) and without the base body (11.2k) or
helmet (1.8k); the Terrorist outfit replaces the whole base mesh (4.5k) and carries its masked
head and hands, recoloured.

## Sources

Download each as **glTF** from Sketchfab and unzip into `sources/<folder>` (only `license.txt`
is committed; the downloads are ignored):

| Folder | Model | Author | Used for |
| --- | --- | --- | --- |
| `gorka` | Low Poly Gorka Set Pants Top military form | DanlyVostok | shirt and trousers (both skins) |
| `vest` | Tactical Plate Carrier Vest - Game Ready | Exactly | plate carrier (both skins, recoloured) |
| `boot` | Military Boot low poly | Gulgolet | boots (mirrored for the left foot) |
| `pack` | clothing asset pack | Marko1937 | knit fabric detail of the balaclava and gaiter |
| `gloves` | Tactical Combat Gloves - Game Ready | Exactly | reference only (the game's own hands are recoloured) |

Evaluated and not used: *Military Tactical Suit* (DanlyVostok; 31.8k triangles, its glTF's node
transforms import broken), *Gloves for fps game* (bobeer; the game keeps its own hands),
*Soldier Uniform* (Marko1937; licence not confirmed). The pack's own mask is a face cover: fitted
onto the Police head it tore into patches, so the balaclava is made from the head itself.

## Build

```bash
pip install bpy   # Blender 5.x as a Python module (or run with Blender's own Python)
python build_skin.py -- shadow_operator build/shadow_operator.glb --checks build/checks
python build_skin.py -- desert_raider  build/desert_raider.glb  --checks build/checks
cp build/*.glb ../../../public/fps/models/skins/
# Look at the result the way the game binds it (base skeleton, any pose, any side):
python check_skin.py -- build/desert_raider.glb police build/dr-police --poses rest,aim,crouch,bike,prone
# In the game's own renderer and animation (headless Chromium):
node ../../../scripts/fps/skin-preview/capture.mjs build/preview --sheets --bench
```

`build_skin.py` (per rig, the skeleton never changed):

1. imports the game's character GLB and the garments;
2. **warps** each garment from its landmarks (`garments.json`: shoulders, elbows, wrists, hips,
   knees, ankles, measured on the garment's sleeve and leg centre lines) onto the rig's joints:
   a linear blend of per-segment transforms (`skinlib.warp`), the shirt's sleeves split from its
   torso at the seam so the Police T pose does not drag the torso's sides up;
3. trims the Gorka's funnel hood, draws its wide neckline in to the neck, lifts its low crotch to
   the body's, and tucks the trousers into the boots;
4. fits the plate carrier round the shirt (scaled to the chest, then pushed out of it), the
   boots to the feet (length and width of the game's foot, sole on the floor), the headwear
   (Shadow Operator: a balaclava offset 4 mm from the head with the eye opening cut, and a knit
   neck gaiter; Desert Raider: the same balaclava, gaiter and knit neck seal in sand-brown, with an even
   procedural knit (`knit_procedural`); its shemagh is off until it is modelled as a garment);
5. keeps layers apart (`skinlib.push_out`: collar off the neck, cuffs off the gloves, shirt over
   the trousers, vest over the shirt), relaxing only what moved;
6. **transfers the body's skin weights** (nearest face, interpolated), smooths them, limits them
   to 4 influences and normalises them; the trousers never take arm bones, the shirt never leg
   bones, the vest is stiff (spine bones by height), boots follow only leg/foot/toe bones;
7. keeps from the base body only what the outfit does not cover (the hands; the Terrorist's
   masked head), recoloured;
8. packs everything into one atlas and one material (the vest's triangles last: the battle
   royale draws without them, `vestStart` in the node's extras);
9. exports both rigs in one GLB (`police-rig`, `terrorist-rig`) and checks: no unweighted
   vertices, sums of 1, ≤ 4 influences, no bones outside the rig.

Colours, roughness, wear and fit settings per skin are in `skins.json` (the owner's palettes).

## Adding a skin

1. Download the garments (CC0 / CC BY only) into `sources/`, add their landmarks to
   `garments.json` if they are new garments (`measure`: the sleeve/leg centre lines are printed
   by `skinlib`'s helpers; check with `check_skin.py`).
2. Add the skin's look to `skins.json` (palette, roughness, vest fit, headwear).
3. Build, check every pose and side, copy the GLB to `public/fps/models/skins/`.
4. Add the skin to `CHARACTER_SKINS` in `src/lib/fps/character-skins.ts` (a new BR `code`, 1–7,
   never reused) and its row in `public.cosmetics` (type `character_skin`, `metadata.skin` = the
   id, `active = false` until it is released).
5. Credit the sources in `public/fps/models/ATTRIBUTION.md`; run `tests/fps-character-skins.test.ts`.

Nothing else changes: every mode, the server's checks and the sync read the registry.


## Premium skins (premium.py): Azrael — Death Stalker, The Enforcer

Same pipeline and the same garments (shirt, trousers, vest, boots), plus parts of their own,
each baked from a procedural Cycles shader into its atlas cell (`cells` in `skins.json`; both rigs
share each part's UV layout, so it is baked once):

| Skin | Parts |
| --- | --- |
| `azrael_death_stalker` | skull mask (the front of PolyOne's skull cut to a mask: brow to jaw, open sockets, fitted to the face, 7 mm off it, 4 mm thick, bone shader); hood and cowl (a grid round the head cast in onto the head, the mask and the shoulders, a tunnel and brim round the face, torn hem); torn cloak down the back (asymmetrical, long on the left) on six cosmetic bones `cloak_<R|M|L><1|2>` hung from `Spine2` (swung in game by `src/lib/fps/character-cloak.ts`); black balaclava without eye holes (the sockets read dark) |
| `the_enforcer` | bare muscular arms (AaronJOlson's bodybuilder study: cut at the deltoids, resized to `ARM_PROFILE`, warped onto the arm bones, the body's arm weights, skin and original tattoos); welded gunmetal face plate with an eye slit, vents and rivets, on a strap; three-lame shoulder plates (drawn with the vest: not in the battle royale); sleeveless shirt (`sleeveless`: the Gorka's sleeves cut at its seam); the first-person forearm map `the_enforcer-forearm.webp` |

`neck_seal` (both, and Shadow Operator): a knit neck from inside the collar up under the jaw,
the collar drawn in round it (owner, 2026-12-01: "Ensure there is no gap at the head/neck
section"). Check it with:

```bash
python gap_check.py -- build/the_enforcer.glb police     # rays at the neck and head from all round,
python gap_check.py -- build/the_enforcer.glb terrorist  # rest / aim / head turned: 0 see-through
```

`SKIN_FAST=1` skips the bakes (flat maps) for quick geometry iterations.

Sources (download as glTF into `sources/<folder>`; CC BY 4.0, credited in ATTRIBUTION.md):
`skull` (Free Pack - Human Skull, PolyOne Studio), `bodybuilder` (bodybuilder man anatomy
practice basemesh, AaronJOlson). Evaluated and not used: `suit`, `tactchar`, `carbon`
(DanlyVostok), `balaclava` (Tijerín Art Studio), the helmet/mask/shemagh pack (00amza).

## Neon Maverick (stylized.py)

A stylized cartoon operator (owner's brief and concept, 2026-12-01). Same pipeline and the Gorka
trousers (`pants_top`: cut under the hoodie, its bib showed through), with its own parts:

| Part | How |
| --- | --- |
| head | Jungle Jim's swept-back blond, grinning head (`toonheads`, Object_72–74): welded, scaled eye to chin (`head_scale`: cartoon heads run big), its eyes at the rig's eyes, cut at the collar, `head_faces`; replaces the base head (no base mesh kept) |
| sunglasses, headset | modelled here: angular wraparound glasses; over-ear cups (the PvP mark on each) on a band over the hair |
| hoodie | Pieter Ferreira's `hoodie` (twice life size: scaled, then warped like the Gorka; a seam down the torso's side below the armpit), its hood cut off and a rolled hood modelled round the neck's back (`hood_roll`), sleeves cut at `roll_at` of the forearm with a rolled cuff; unwrapped in the download's own space (the same layout on both rigs) and baked (`fabric_shader`) |
| forearms | the bodybuilder arms (no tattoos) from inside the rolled cuff to the wrist |
| gloves | fingerless: a shell over the kept hands' palm, back and first finger joints (the kept hands recoloured to skin); a wrist band |
| chest rig | instead of the plate carrier (owner: no backpack): a panel with four pouches across the belly, a band round the back, H shoulder straps; drawn as the vest (not in the battle royale), baked per rig (`vest-police`, `vest-terrorist`) |
| belt, holster, knee pads, drawstrings | modelled here |
| sneakers | Alexei Ostapenko's high tops (`sneakers`, `boot_source`): one shoe's parts in flat bands (purple upper, white sole and heel cup, black collar, counter and strap), the PvP mark on the tongue (turned back to read on the mirrored right shoe) |
| marks | the site's PvP mark (`public/brand/arena-logo-email.png`) on the chest, the hoodie's back, the knee pads, the headset; chevrons on the sleeves |

First person: `neon_maverick-forearm.webp` (cartoon skin, the rolled purple sleeve's edge at the
elbow, a wrist band), black gloves.
