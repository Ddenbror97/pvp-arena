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
# Last step for every shipped skin: meshopt-compress it (positions, UVs, joints, triangle order and
# bind matrices exact; ~40% smaller). Checks that read a shipped file with numpy (hole_check.py,
# gap_check.py, layer_check.py ...) take it decoded: node fp_decode.mjs <shipped.glb> /tmp/plain.glb
node compress_skins.mjs ../../../public/fps/models/skins/*.glb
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

### Finishing pass (neon_finish.py)

Owner, 2026-12-02: "this skin is sloopy / incorrect built with holes in it. please audit and re
build to look completed". The audit found an open zip hoodie with a dark recessed panel, a torn
neckline, open armhole seams and pocket slits; its long hem under the belt, with the baggy
trousers poking through it; rolled cuffs that left the sleeve's sawtoothed end and the forearm
showing under them; open wristbands; decimated glove shells as jagged shards; patches floating
off the cloth; trousers split along both inseams and the crotch seams; the chest rig's band a
quarter turn out (`stylized.chest_rig` measured its radii from the front, `ring` lays them from
+x: fixed there). `neon_finish.py` takes `build_skin.py`'s output and rebuilds, per rig on its
bind pose:

| Part | How |
| --- | --- |
| hoodie | the torso (rings round the spine, each the convex hull of the fitted cloth; the shoulders and collar from the upper chest), both sleeves (tubes along the arm) and a collar round the neck as closed solids, united by a voxel remesh, thinned, then cut clean at the waist, the rolled sleeves and round the neck; the fitted hoodie's weights; one bake per rig (each rig its own cell) with the chest and back marks and the shoulder chevrons printed in it |
| hem band | a closed ribbed band (rounded edges) just above the belt, over the hoodie's edge and the trousers' top; the trousers are drawn in under the hoodie and stop inside the band |
| rolled cuffs | a closed roll round the clean sleeve end that tightens onto the forearm; the cuff and the sleeve's last 5 cm on the forearm's own weights (with the elbow bent the arm tore through it) |
| hood, drawstrings | a smooth roll round the back of the neck on the new neckline, its ends tucked in; the cords out of the neckline |
| wrists, hands | sweatbands closed over the wrist; the gloves painted on the kept hands (no shells), the skin in the forearms' tone; the hands trimmed under the band (the Terrorist's ran up into the forearm) |
| forearms, trousers | each forearm's ragged top swept up into the cuff; the trousers' split seams zipped and filled (only the waist and the hems stay open) |
| belt, holster, chest rig | the belt on the drawn-in trousers; a drop-leg holster (rounded body, pistol grip, flap, leg straps) hung from the belt; the chest rig refitted to the torso, its pouches rounded, on the hoodie's weights |

The input is the file `build_skin.py` writes; a finished file is refused (the hoodie would be
remeshed twice). The last build_skin output is in git (`6d4abb5`):

```bash
git show 6d4abb5:public/fps/models/skins/neon_maverick.glb > build/neon_maverick-built.glb
python neon_finish.py -- build/neon_maverick-built.glb ../../../public/fps/models/skins/neon_maverick.glb
python hole_check.py -- ../../../public/fps/models/skins/neon_maverick.glb police    # see-through
python hole_check.py -- ../../../public/fps/models/skins/neon_maverick.glb terrorist # rays at the body's axes
node ../../../scripts/store/render-previews.mjs neon_maverick                       # the store art
```

`hole_check.py` (rest, aim, crouch; rays from all round at the spine and each limb) before →
after: torso 351–550 → 0 see-through rays of ~4,300, forearms 54–241 → 0, legs up to 131 → 0–18
(a few look into the sneakers' collars), upper arms 0–22 (rays up the open waist inside the
hoodie, not holes). Triangles: Police 21.0k → 21.6k, Terrorist 19.8k → 20.6k; the GLB 2.4 → 2.2 MB.

## Legs and the cape (legs_finish.py, cloak_clear.py)

Owner, 2026-12-02: "now to those characters legs/boot" (gaps between the trousers and the boots)
and "the cape looks like it have a hole in it". Two passes on the built files, in this order
(each refuses a file it has already finished: `legs`, `cloakClear` in the node's extras), every
other byte of the file kept (`glbedit.py`):

1. `legs_finish.py` (every skin on the Gorka trousers, and Neon Maverick): each trouser hem
   drawn into its boot's shaft (bloused over the rim, the boot's weights blended in above it),
   the trousers' split seams filled. Neon Maverick's input is `neon_finish.py`'s output (only
   its hems: its trousers end in the sneakers' collars). `hole_check.py` at the legs: 0 to a few
   rays of ~4,300 at rest, aiming and crouching (up to 131 before).
2. `cloak_clear.py` (Azrael): the cowl's shoulders bound to the body, not the head (a turn of
   the head took them off it and the shirt and the carrier came through), the cloak's swing
   started under the cowl's hem; the layers put in order at rest; what lies deep under the cowl
   not drawn; and, in each of the game's poses, what still comes out through the cowl or the
   cloak drawn in under it.

```bash
git show ba8619e:public/fps/models/skins/azrael_death_stalker.glb > build/azrael.glb  # (the last file before both)
python legs_finish.py -- build/azrael.glb build/azrael-legs.glb
python cloak_clear.py -- build/azrael-legs.glb ../../../public/fps/models/skins/azrael_death_stalker.glb
python layer_check.py -- ../../../public/fps/models/skins/azrael_death_stalker.glb   # per pose, what comes through
python hole_check.py -- ../../../public/fps/models/skins/azrael_death_stalker.glb police
```

The game's poses for these (`game-poses.json`: per rig and pose, every bone's matrix from the
game's own characters and update loop, the cloak's swing included) come from
`node scripts/fps/skin-preview/poses.mjs` (run it again when the animation or the cloak's motion
changes); `gamepose.py` poses an outfit's vertices with them in Python, and `layering.py` looks
at a cover (the cowl, the cloak) the way anyone sees it: rays from just outside it in through it,
every ~1 cm of it.

`layer_check.py` before → after (Azrael, triangles out through the cowl or the cloak, per pose):
on foot (idle, aim, run, sprint, strafe, crouch, reload, jump) Police 147–219 → 2–28, Terrorist
150–256 → 11–18 (specks a few millimetres across where the arm lifts the shirt's shoulder under
the cowl's edge); on the bike, the zip line and under the canopy 20–123 → 1–31. Lying down
(prone, crawl, swim) and falling dead are better but not clean: there the cloak lies along the
body and the head is thrown about (Police prone 256 → 91, Terrorist 390 → 220). `gap_check.py`
(neck): 0 see-through. `hole_check.py`: the torso and legs as before; at the upper arms a few
more rays of ~3,700 get out (Police right upper arm in aim 31 → 73, crouching 67 → 120;
Terrorist 93 → 101, 88 → 98): up between the arm and the cowl's edge, where the shoulder's shirt
under it is no longer drawn.

## Sakura Rogue (sakura.py)

A female mercenary, the Founder's Legacy launch reward (owner's brief and concept, 2026-12-02;
never sold: won in one Battle Royale from 6 Dec 2026 to 6 Mar 2027). Unlike the other skins it
is a whole new character on the unchanged skeletons: the CC4 base `sources/anna` (Jungle Jim,
CC BY) read in its bind pose straight from its glTF (`gltfnp.py`: the file's node rest pose is
not its bind pose; its parts sit in UDIM tiles), and everything designed round her in that
space, then fitted to each rig (`sakura_body.py`): every one of her bones gets a map from her
joint landmarks to the rig's (the bone's axis rotated and stretched along itself, so limbs keep
their girth; the head rigid; the Terrorist's three finger chains take thumb, index + middle,
ring + little), and each vertex moves by her own weights' blend of them, then takes those weights
renamed to the rig's bones. Garments take her weights where they lie on her, so cloth and skin
bend together. Same height and joints as the base characters: hitboxes, animation, IK, camera
unchanged.

| Part     | How (`sakura_design.py`, `sakura_geo.py`)                                                                                                                                                                                                                                                                  |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| face     | reshaped by a few millimetres (fuller lips with lifted corners, slimmer nose, higher cheekbones, a V jaw, the eyes' outer corners up); solid lashes on each upper lid (no alpha)                                                                                                                           |
| hair     | the scalp lifted 2–14 mm (thin at the forehead, gathered at the crown) and painted: strands converging on the ponytail, a soft irregular hairline; a high ponytail (lobed tube, rigid on the head at its base, blending into the neck and upper back toward its tip: no hair simulation), a pink scrunchie |
| crop top | the torso's skin cut along a smooth field (scoop neck, armholes by azimuth, straps along surface paths into a racer back), pulled taut over the bust (the front is the convex envelope across and down), decimated, then a 3 mm closed shell                                                               |
| trousers | closed tubes round each leg and the hips (the skin's radius plus a looseness, a straight leg under the knee), united by a voxel remesh, the front draped, the seat drawn in (owner: "should it be this big"), cut low on the hips and tucked into the boots per rig                                        |
| gear     | belt, pouches, buckle, harness, dog tags and chain, arm bands, bracers, holster and grip, leg straps, pink drop strap, knee pads: closed solids laid on the surfaces under them                                                                                                                            |
| boots    | a procedural lace-up combat boot (one closed solid with a lined collar and a floor), fitted to each rig's own feet; the downloaded scans crumpled at this budget                                                                                                                                           |
| skin     | decimated while still closed, each region keeping its share (face and eyes most, then hands, ears, arms and torso; the scalp and legs least), folds relaxed, then removed under the garments (a face goes only if every corner is well inside), the margin under each edge drawn in 2.5 mm                 |

Textures (`sakura_tex.py`): every part's UVs rastered to bind-space positions, so the paint is
placed on the body in 3D: makeup (smoothed skin, blush, contour, a smoky winged eye, brows,
glossy mauve lips), the sakura mark on her right cheekbone, the hair, the cherry-branch tattoo on
her right shoulder and upper arm, fingerless gloves with pink stitching and mauve nails; the top's
knit, rib band and sakura embroidery; the trousers' twill, seams, pockets, petals, the branch
round the right shin and 桜 on the left (Noto Serif CJK, OFL); the boots' leather, pink laces and
pull tab; the bracers' strap and buckle. One atlas (2048 / 1024 / 512); 21.96k triangles per rig.

```bash
python sakura.py -- build/sakura_rogue.glb      # (--fast: half-size paint for quick looks)
cp build/sakura_rogue.glb build/sakura_rogue-forearm.webp ../../../public/fps/models/skins/
python hole_check.py -- ../../../public/fps/models/skins/sakura_rogue.glb police      # and terrorist
python gap_check.py -- ../../../public/fps/models/skins/sakura_rogue.glb terrorist
python check_skin.py -- build/sakura_rogue.glb police build/sr --no-base --poses rest,aim,crouch
node ../../../scripts/store/render-previews.mjs sakura_rogue   # card, hero, portrait (homepage)
```

`hole_check.py` skips torso points where the hips-to-neck line has left the body (her slim
waist bent forward in the crouch: nothing behind it to see), and `gap_check.py` the heights where
the straight collar-to-crown line leaves her turned head; both say so in their output. Results:
0 see-through on the torso, forearms, thighs and shins in rest, aim and crouch on both rigs, and
at the head and neck; 2–7 rays of ~4,000 at the top of each upper arm in aim/crouch, where the
game's shoulder joint sits outside her slimmer armpit (renders from below show it closed).

## Whiskey Rose (whiskey.py)

A modern Western bounty hunter, the first of the Western Legends collection (owner's brief,
2026-12-03; legendary, suggested $14.99, `availability: "dev"` until approved). Built exactly as
Sakura Rogue (the same base, `sources/anna`, and the same bind-space fitting to both rigs, so
hitboxes, animation, IK and the camera stay the base characters'), but with her own face, hair
and outfit: the owner asked that every skin have its own face.

| Part | How (`whiskey_design.py`, `whiskey_tex.py`) |
| --- | --- |
| face | reshaped with smooth displacements: a higher, longer bridge and a narrower nose, a brow ridge, high cheekbones over a hollow, a squarer jaw, a longer lower face and chin, a wider mouth with thinner lips, the eye sockets turned up at the outer corners; Anna's painted brows erased (local contrast) and new, straighter ones drawn hair by hair; lighter sun-kissed skin, freckles, hazel-green irises, natural Western makeup |
| hair | chocolate brunette, swept back under the hat into a low ponytail with a leather tie (rigid on the head at its base, riding the neck and back toward its tip) |
| hat | MadeByYeshe's leather cowboy hat (CC BY), fitted to her head, rigid on it; always worn (a character skin shows only the backpack in battle royale: character-gear.ts) |
| top | a fitted ivory sleeveless tank, tucked in |
| jeans | dark denim, closed tubes round each leg united and draped, tucked into the boots per rig by a ray-cast shaft wall (`tuck_hems`: every vertex near the shaft pulled inside it) |
| gear | tooled brown belt with pouches and dmnscrm's engraved Western buckle (CC BY), an empty leather thigh holster (no firearm), a slim harness, a turquoise pendant and rings, laced leather wrist cuffs with a concho |
| boots | alixor22's cowboy boot (CC BY), mirrored for the right foot and fitted to each rig's feet |
| skin | decimated while closed, then removed under the garments with a margin drawn in under every edge; the rose tattoo on her right shoulder and upper arm, fingerless gloves painted on |

One atlas (2048 colour, 1024 normal, 512 metal/rough); 21.3k triangles per rig (budget 22k).

```bash
python whiskey.py -- build/whiskey_rose.glb            # also writes build/whiskey_rose/whiskey_rose-forearm.webp
cp build/whiskey_rose.glb build/whiskey_rose/whiskey_rose-forearm.webp ../../../public/fps/models/skins/
python whiskey_check.py -- ../../../public/fps/models/skins/whiskey_rose.glb build/wr-check   # 16 game poses, both rigs
node ../../../scripts/store/render-previews.mjs whiskey_rose   # store card and hero
```

`whiskey_check.py` poses the GLB in all 16 of the game's poses (game-poses.json) on both rigs:
see-through (a ray from a point on the body's axes, inside the body, out to 3 m that meets
nothing is a hole a far viewer could look into), poke-through of each layer through the one over
it, and render sheets. Result: 0 see-through on both rigs in every pose.

### First-person fingerless gloves (whiskey_fp_gloves.py)

The first-person hands are the guns' own (every viewmodel shares its glove textures through
`viewmodel-shared.glb`, by key), so her gloves are maps painted in those textures' UV layouts:
the glove mesh rasterised in UV space (rest position and finger-bone weights per texel), the
leather ending just past half of each proximal phalanx (the thumb's at half) with a rolled,
stitched hem, her skin and nude nails beyond, the leather keeping the source glove's seams and
padding in saddle brown. `first-person-skin.ts` swaps in a skin's `gloveMaps` by the glove
texture's shared key. Every viewmodel uses one of two glove textures (viewmodel-shared.json: the
rifles, shotgun, AWP, SMG and the knife, grenades and C4 hands share one; the Deagle has its own),
so both are painted; any other glove texture would be recoloured as for every skin.

```bash
node fp_decode.mjs ../../../public/fps/models/m4a1-authored.glb /tmp/m4_plain.glb          # meshopt and quantisation off
node fp_decode.mjs ../../../public/fps/models/deagle-police.glb /tmp/deagle_plain.glb
node fp_decode.mjs ../../../public/fps/models/viewmodel-shared.glb /tmp/vshared.glb
python whiskey_fp_gloves.py -- /tmp/m4_plain.glb /tmp/vshared.glb shared-702d3b47b2ef \
  ../../../public/fps/models/skins/whiskey_rose-gloves-rifle 0.76,0.57,0.48 shared-fd8a5b914ab7
python whiskey_fp_gloves.py -- /tmp/deagle_plain.glb /tmp/vshared.glb shared-77627a72bccc \
  ../../../public/fps/models/skins/whiskey_rose-gloves-pistol 0.76,0.57,0.48 shared-c9db72450b69
node ../../../scripts/fps/viewmodel-capture/capture.mjs m4 /tmp/fp shots.json --weapon=rifle --skin=whiskey_rose
```

`fp_decode.mjs` needs `@gltf-transform/core`, `extensions` and `functions` with
`meshoptimizer` (installed in a scratch folder, not in this repository's package.json).

## Mad Joker (mad_joker.py)

A legendary, unreleased Chaos Collection skin (owner's brief and reference image, 2026-12-03;
`docs/FPS-MAD-JOKER.md`). The Sakura Rogue pipeline on a heavier CC4 base, `sources/fighter`
(Jungle Jim, CC BY): his own face, not hers. Everything is designed in his bind space
(`mad_joker_design.py`), painted (`mad_joker_tex.py`, the tattoos in `mad_joker_ink.py`) and
fitted to each rig.

| Part     | How                                                                                                                                                                                                                                     |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| head     | his own head, shaved and painted: cracked white greasepaint, diamond sockets, stubble; two red tufts of 13 solid locks each (no alpha)                                                                                                  |
| mask     | an original lower-face half-mask (grin, cheek ridges), 23 modelled teeth, a red foam nose, a strap to the ears; the skin cut away under it                                                                                              |
| tank     | the torso's skin cut along a field, decimated, pushed 4.5 mm out, a 3 mm closed shell                                                                                                                                                   |
| trousers | closed tubes round each leg and the hips, the inner thighs kept apart; tucked into the boots                                                                                                                                            |
| gear     | the chest rig (panel, four pouch boxes, side pouches, H straps), the chain of links with three grenades, the Falcon belt, the shell holder, the thigh rig, the cuff, band and bracelet: closed solids, each lifted over what it lies on |
| boots    | Sakura's procedural combat boot (the downloaded ones were open at the sole)                                                                                                                                                             |

Levels of detail (`skin_lods.mjs`, run by the build): 12k, 5.5k and 2.9k triangles from 8, 23–24
and 42 m, each a triangle list over the full mesh's own vertices (the file grows by the lists
alone). The build tags every part's levels (`LOD_RANGE`: the teeth and tufts give way to
convex-hull stand-ins far away, the chain links and spikes leave), the tank's rim over the
skin's cut edges (`LOCK_RIMS`), and the outfit's shape in three poses (`LOD_POSES`), so a level
holds when posed, not just at rest. The game picks the level by size on screen
(`character-skin-mesh.ts` OutfitLod: a scope's narrow view keeps the detail).

```bash
python mad_joker.py -- build/mad_joker.glb      # (--fast: half-size paint; ~50 s in full)
cp build/mad_joker.glb build/mad_joker-forearm.webp ../../../public/fps/models/skins/
G=../../../public/fps/models/skins/mad_joker.glb
for r in police terrorist; do for l in 0 1 2 3; do
  python hole_check.py -- $G $r --escape --lod $l; python gap_check.py -- $G $r --lod $l
done; done
python check_skin.py -- $G terrorist build/mj --lod 2 --poses rest,aim,crouch
node ../../../scripts/fps/skin-preview/capture.mjs build/preview --lods   # the levels in the game
node ../../../scripts/store/render-previews.mjs mad_joker
```

`--escape` counts a ray only if it starts in the open: under his closed tank the torso's skin
is cut away, and a start sealed inside it would aim through the open shoulder at the upper
arm's line with nothing to stop it, yet no camera can stand there. Results (2026-12-03): 0
see-through rays on every level, both rigs, rest, aim and crouch; 0 at the head and neck.

## Mad Queen (mad_queen.py)

A legendary, unreleased Chaos Collection skin (owner's brief and reference image, 2026-12-03;
palette "crimson and gold"). The Sakura Rogue pipeline on the CC4 Anna body with a different
CC4 head, `sources/javer` (massimojaver, CC BY), set on her neck: her own face, not Sakura
Rogue's or Whiskey Rose's. Everything is designed in her bind space (`mad_queen_design.py`),
painted (`mad_queen_tex.py`) and fitted to each rig.

| Part     | How                                                                                                                                              |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| head     | Javer's head and eyes welded onto Anna's neck; platinum hair painted on the lifted scalp, ears kept clear; makeup, gold crown and crimson streak |
| hair     | two high ponytails (platinum dipped crimson) in gold crown cuffs, weighted from the head down to the chest: they clear a looted backpack         |
| top      | a torn white crop top with a crown print; its straps and sides cut where the jacket always hides them                                            |
| jacket   | srgallimore's cropped leather jacket, welded, warped onto her and opened, rolled cuffs; black with crimson sleeves and collar, gold hardware      |
| shorts   | one leather sheet (the closed solid's lining dropped, its triangles moved to the outside), crimson laced side panels                             |
| gear     | studded belt with a crown buckle, hip pouch, thigh straps, drop pouch, knee pad (RivierKlee), studded wristbands and choker, pendant, hoops      |
| boots    | platform combat boots built here (crimson laces, gold eyelets), fitted to each rig's own feet, their tops over the leg skin's cut edge           |

What keeps the layers apart in every game pose: the skin left under the top's hem and the
shorts' edges takes their weights (`follow_top`, `follow_shorts`), the top under the jacket
takes the jacket's (`follow_jacket`), the belt the shorts'; on each rig the shorts are smoothed
and kept off the skin, the belt cleared off the shorts and the boots raised over the leg skin's
cut edge. `mad_queen_check.py` checks every layer (jacket over top and skin, top over skin,
shorts over skin, belt over shorts, boots, knee pad) at rest and in all the game's poses
(game-poses.json); `mad_queen_poses.py` renders the GLB posed with its own atlas.

Levels of detail (`skin_lods.mjs`, run by the build): the full outfit is 28k triangles (the
brief's 25-35k), then 12k, 5.2k and about 3k from 8, 18 and 42 m. As Mad Joker's: the small
gear leaves after level 1 or 2 (`LOD_RANGE`), the rims over the skin's cut edges stay put
(`LOCK_RIMS`, the boots' tops included) and the aim, crouch and arms-up shapes weigh in
(`LOD_POSES`).

```bash
python mad_queen.py -- build/mq/mad_queen.glb      # (--fast: half-size paint; ~55 s in full)
cp build/mq/mad_queen.glb build/mq/mad_queen-forearm.webp ../../../public/fps/models/skins/
G=../../../public/fps/models/skins/mad_queen.glb
for r in police terrorist; do for l in 0 1 2 3; do
  python hole_check.py -- $G $r --escape --lod $l; python gap_check.py -- $G $r --lod $l
done; done
python mad_queen_check.py -- $G --where            # every layer, every game pose
python mad_queen_poses.py -- $G terrorist build/mq/look --poses idle,aim,crouch
node ../../../scripts/store/render-previews.mjs mad_queen
```

First-person gloves: `whiskey_fp_gloves.py` (Whiskey Rose's fingerless cut) with her skin and
black leather (`--leather`), for the rifles' and the pistol's hands:

```bash
python whiskey_fp_gloves.py -- /tmp/m4_plain.glb /tmp/vshared.glb shared-702d3b47b2ef \
  ../../../public/fps/models/skins/mad_queen-gloves-rifle 0.659,0.455,0.376 shared-fd8a5b914ab7 --leather=0.075,0.068,0.072
python whiskey_fp_gloves.py -- /tmp/deagle_plain.glb /tmp/vshared.glb shared-77627a72bccc \
  ../../../public/fps/models/skins/mad_queen-gloves-pistol 0.659,0.455,0.376 shared-c9db72450b69 --leather=0.075,0.068,0.072
```

## The Undertaker (undertaker.py)

A mythic, unreleased Dark Frontier Collection skin, "Reaper Marshal" (owner's brief and
reference image, 2026-12-04; `docs/FPS-THE-UNDERTAKER.md`). The Mad Joker pipeline on the same
CC4 base, `sources/fighter`, his face reshaped and weathered. Everything is designed in his bind
space (`undertaker_design.py`; the coat in `undertaker_coat.py`), painted (`undertaker_tex.py`)
and fitted to each rig.

| Part   | How                                                                                                                                                                        |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| head   | his own head, reshaped (deep-set eyes, heavy brow and jaw), weathered with two scars; a cloth mask 2.5 mm off the face with a skull print; the skin cut under it           |
| hat    | MadeByYeshe's hat (as Whiskey Rose's) dyed black, an original band, PolyOne's skull and three feathers                                                                     |
| hair   | a closed curtain round the back and sides, locks over it, two framing the face (solid)                                                                                     |
| coat   | sui's Long Leather Coat warped onto him, the skirt swept back, the hem torn, cleared off every layer under it (`clear_coat`), its inside a burgundy lining (`shell_sides`) |
| layers | waistcoat, scarf roll and bib, trousers, two belts and buckles, crossed bandoliers with cartridges, holsters on drop straps, knee and shoulder plates, forearm guards      |
| boots  | Adel Belloulhi's Steel Cap Boot on each rig's own feet, an engraved shin guard on each shaft (`shin_plates`)                                                               |

The skirt has eight cosmetic bones (`coat_A1..D2`, `add_coat_bones`, weights by angle round
the hips and height: `chain_weights`), swung by the game (`src/lib/fps/character-coat.ts`).

Levels of detail (`skin_lods.mjs`, run by the build): 36.4k, then 13k, 6k and about 3k from 8,
19 and 110 m. As Mad Joker's (`LOD_RANGE`, `LOD_POSES`), plus a dark core along the spine and
limbs (`far_core`, locked, LOD2 and LOD3 only) and a coarse backing under the mask
(`undertaker_design.mask_far`), which keep the far levels' collapses from showing daylight
through the hollow body.

```bash
python undertaker.py -- ../../../public/fps/models/skins/the_undertaker.glb   # ~30 s, writes the forearm map beside it
G=../../../public/fps/models/skins/the_undertaker.glb
for r in police terrorist; do for l in 0 1 2 3; do
  python hole_check.py -- $G $r --escape --lod $l; python gap_check.py -- $G $r --lod $l
done; done
SKINS=the_undertaker node ../../../scripts/fps/skin-preview/capture.mjs build/ut --sheets
node ../../../scripts/fps/skin-preview/turntable.mjs the_undertaker build/ut/turntable.mp4
node ../../../scripts/store/render-previews.mjs the_undertaker
```

First-person gloves (black leather, his skin), for the rifles' and the pistol's hands:

```bash
python whiskey_fp_gloves.py -- /tmp/m4_plain.glb /tmp/vshared.glb shared-702d3b47b2ef \
  ../../../public/fps/models/skins/the_undertaker-gloves-rifle 0.7,0.55,0.47 shared-fd8a5b914ab7 \
  --leather=0.045,0.042,0.044 --cover=0.95 --nail=0.7,0.58,0.52
python whiskey_fp_gloves.py -- /tmp/deagle_plain.glb /tmp/vshared.glb shared-77627a72bccc \
  ../../../public/fps/models/skins/the_undertaker-gloves-pistol 0.7,0.55,0.47 shared-c9db72450b69 \
  --leather=0.045,0.042,0.044 --cover=0.95 --nail=0.7,0.58,0.52
```

## The Champion (champion.py)

A legendary Hall of Champions skin, on sale at $19.99 (owner's brief and reference image, 2026-12-04):
an original heavyweight boxer, no real fighter's likeness, tattoos or branding. Mad Joker's
fighter (`sources/fighter`) for the topology and weights only: the body is drawn onto a muscular
anatomy (`sources/anatomy`, `champion_body.py`) and bulked, and the face is a bust's
(`sources/bust`) grafted on and reshaped into his own. The outfit is designed in his bind space
(`champion_design.py`), painted into one atlas (`champion_tex.py`) and fitted to each rig.
Licences and everything evaluated: `the_champion.licenses.json`; the full write-up:
`docs/FPS-THE-CHAMPION.md`.

| Part   | How                                                                                                                                 |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| head   | the bust's face grafted onto the fighter's neck; heavier brow, broader nose, jaw and chin; scars, stubble, sweat                    |
| beard  | a shell lifted off the face, painted as tight coils                                                                                 |
| robe   | one sheet built on the body (open front, elbow sleeves, skirt), solidified with a lining and a rim; satin, gold lapels and garlands |
| back   | crown, open wreath, THE CHAMPION (DejaVu Serif Bold) and two gloves projected onto the back; a great wreath and crown on the skirt  |
| hood   | built round the head, capped at the crown, solidified; a gold rim                                                                   |
| trunks | closed trunks, gold bands, laurels and a crown                                                                                      |
| belt   | band, plates and red stones built here round the lion (`sources/lionhead`), crown (`sources/crown`) and wreath (`sources/laurel`)   |
| chain  | a flattened gold tube (links in the paint) and a disc medallion with the lion                                                       |
| wraps  | the hands' own skin lifted and painted white, the fingers bare                                                                      |
| boots  | high-top boxing boots fitted to each rig's own feet (sakura.py's way); gold laces, eyelets and lion reliefs                         |

The robe's skirt swings on eight cosmetic bones per rig, `robe_<A-D><1|2>`, hung from the hips
(`add_robe_bones`, `robe_weights`; swung by `src/lib/fps/character-cloak.ts`). The checks fold
them into the hips (`skinlib.fold_robe`).

Levels of detail: 32.5k triangles, then 12k, 6.8k and 2.5k from 8, 28 and 42 m (`LOD_LEVELS`,
passed to `skin_lods.mjs --levels`). The small gold parts, beard, wraps and fringe leave after
LOD2 (`LOD_RANGE`), and the boot collars are locked (`lock_thin`) so the shins stay closed.

```bash
mkdir -p build/champ
python champion.py -- build/champ/the_champion.glb      # (--fast: half-size paint; ~65 s in full)
cp build/champ/the_champion.glb build/champ/the_champion-forearm.webp ../../../public/fps/models/skins/
G=../../../public/fps/models/skins/the_champion.glb
for r in police terrorist; do for l in 0 1 2 3; do
  python hole_check.py -- $G $r --escape --lod $l --poses rest,aim,crouch; python gap_check.py -- $G $r --lod $l
done; done
python check_skin.py -- $G police build/champ/look --no-base --poses rest,aim,crouch,arms-up,bike,prone
node ../../../scripts/store/render-previews.mjs the_champion
```

First-person wraps: `whiskey_fp_gloves.py` with his skin, the wraps' white (`--leather`), the
cover at the knuckles (`--cover=0.1`) and darker nails, for the rifles' and the pistol's hands
(the plain inputs as in Whiskey Rose's section):

```bash
python whiskey_fp_gloves.py -- /tmp/m4_plain.glb /tmp/vshared.glb shared-702d3b47b2ef \
  ../../../public/fps/models/skins/the_champion-gloves-rifle 0.357,0.235,0.176 shared-fd8a5b914ab7 \
  --leather=0.82,0.8,0.753 --cover=0.1 --nail=0.55,0.4,0.34
python whiskey_fp_gloves.py -- /tmp/deagle_plain.glb /tmp/vshared.glb shared-77627a72bccc \
  ../../../public/fps/models/skins/the_champion-gloves-pistol 0.357,0.235,0.176 shared-c9db72450b69 \
  --leather=0.82,0.8,0.753 --cover=0.1 --nail=0.55,0.4,0.34
```

## Officer Vice (officer_vice.py)

A legendary Vice City Patrol skin (owner's brief, 2026-12-05). Her own face: Anna's CC4 head
wrapped onto Alexander Antipov's "Female Head Textured" (officer_vice_face.py: aligned by the eyes
and nose, the face ray-projected onto it, its colour sampled per texel), then sculpted
(`glam`) and made up (officer_vice_tex.paint_makeup; the wrapped head has no lid edges, so the lid
lines are arcs round each eye). The outfit (officer_vice_design.py): the top and briefs cut from
her surface by fields (`top_field`, `briefs_field`, the gusset closed between the thighs), the
cropped jacket warped on and cut 1 cm clear of the top (`jacket_body_field`, which also decides
the skin cut under it), the cap's pieces each one flat swatch, built boots and gear.
No holes: the skin round every garment's edge takes that garment's weights (`follow_*`), the skin
under the cups is cut and pulled deep, the nipples are painted out (`paint_modesty`). The far
level draws plain stand-ins of the top, jacket and cap (`stand_ins`, LOD_RANGE).

```bash
pip install bpy scipy pillow && npm ci
python officer_vice.py -- build/ov/officer_vice.glb            # --fast for half-size textures
python officer_vice.py -- build/ov/x.glb --shape build/ov/s.png # flat colours, bind pose
G=build/ov/officer_vice.glb
for r in police terrorist; do for l in 0 1 2 3; do python hole_check.py -- $G $r --escape --lod $l; done
  python gap_check.py -- $G $r; done
python mad_queen_check.py -- $G                                  # same atlas cells (shorts = briefs, band = belt)
python mad_queen_poses.py -- $G police build/ov/look --poses idle,aim,crouch
cp $G build/ov/officer_vice-forearm.webp ../../../public/fps/models/skins/
python whiskey_fp_gloves.py -- /tmp/m4_plain.glb /tmp/vshared.glb shared-702d3b47b2ef \
  ../../../public/fps/models/skins/officer_vice-gloves-rifle 0.651,0.443,0.361 shared-fd8a5b914ab7 --leather=0.075,0.068,0.072
python whiskey_fp_gloves.py -- /tmp/deagle_plain.glb /tmp/vshared.glb shared-77627a72bccc \
  ../../../public/fps/models/skins/officer_vice-gloves-pistol 0.651,0.443,0.361 shared-c9db72450b69 --leather=0.075,0.068,0.072
node ../../../scripts/store/render-previews.mjs officer_vice
```

Result (2026-12-05): 0 see-through in every pose on both rigs at every level; 30.6k triangles,
levels 12k / 5.2k / 2.95k, 2.8 MB.

## Blackwater Raider (blackwater.py)

A mythic Blackwater Corsairs skin, on sale at $19.99 (owner's brief and concept image,
2026-12-05): an original modern maritime raider. The fighter (`sources/fighter`) on the muscular
anatomy (`blackwater_body.py`), the look designed in his bind space (`blackwater_design.py`),
painted into one atlas (`blackwater_tex.py`, tattoos `blackwater_ink.py`) and fitted to each rig.
Sources and everything evaluated: `blackwater_raider.assets.md`, `blackwater_raider.licenses.json`.

| Part       | How                                                                                                   |
| ---------- | ----------------------------------------------------------------------------------------------------- |
| wrap       | the shemagh download (`sources/bw_shemag`) recoloured burgundy and black; gold compass, skull and band |
| neck rolls | two procedural lobed, twisted tubes on the neck                                                        |
| goggles    | `sources/bw_glasses`, amber lens                                                                       |
| tank       | Mad Joker's tank built on his body (a vest here: the field's cut is NaN on this body), charcoal ribs   |
| chest rig  | H-straps snapped to the outermost surface, band, pouches (`bw_leather_pouches`, `bw_leather_pouch`)    |
| chains     | procedural gold strands; the ship's-wheel pendant (`bw_wheel`), a disc medallion                       |
| belt, sash | leather belt, anchor buckle (`bw_anchor`); a burgundy band, knot and two tails                          |
| wrists     | watch, beads, wristband and cord; brass knuckle bars over the gloves                                    |
| trousers   | Mad Joker's trousers with cargo pockets, dark fatigues; the pipeline's boots (`SK.boot_source`)        |

Cosmetic bones: the back tail on `cloak_M1/M2` (Spine2), the sash tails on `robe_A*` and
`robe_B*` (Hips), swung by `src/lib/fps/character-cloak.ts`.

Levels of detail: 34.1k triangles, then 13k, 6.5k and 2.7k (`LOD_LEVELS`). The far levels draw
The Undertaker's dark core (head, neck, torso, arms, forearms, thighs, shins; `far_core`, sized
in `tag_lods`) so collapsed slits never show through; the skin under the tank is sunk 1 to 2.5 cm
(`sink_under`) so the 1.5 cm error at LOD2 never lifts it through the tank.

```bash
python blackwater.py -- build/blackwater_raider.glb        # ~55 s
cp build/blackwater_raider.glb build/blackwater_raider-forearm.webp ../../../public/fps/models/skins/
G=../../../public/fps/models/skins/blackwater_raider.glb
for r in police terrorist; do for l in 0 1 2 3; do
  python hole_check.py -- $G $r --escape --lod $l --poses rest,aim,crouch,arms-up,prone; python gap_check.py -- $G $r --lod $l
done; done
node ../../../scripts/store/render-previews.mjs blackwater_raider
```

First-person gloves: `whiskey_fp_gloves.py` with his skin (0.678,0.471,0.388) and black leather
(`--leather=0.045,0.04,0.038`), for the rifles' and the pistol's hands as in Whiskey Rose's section.

## Shared glove normal maps

Skins whose first-person gloves share a glove base use one normal map file: Mad Queen, Officer
Vice and Blackwater Raider point at `whiskey_rose-gloves-{rifle,pistol}-normal.webp`, The
Undertaker at `mad_joker-gloves-{rifle,pistol}-normal.webp` (byte-identical copies removed,
frontend audit 2026-12-06). A skin given its own normal map gets its own file again.

## Levels for the older skins (2026-12-07)

The eight skins made before the levels of detail (Shadow Operator, Desert Raider, Azrael — Death
Stalker, The Enforcer, Neon Maverick, Sakura Rogue, Whiskey Rose, Woodland Ghillie) were given
theirs from their shipped files, not from a new Blender build: decoded with every attribute in
a view of its own, run through `skin_lods.mjs`, compressed again.

```bash
# From the repository's root (skin_lods.mjs loads the game's meshoptimizer from there).
S=art/blender/skins; P=public/fps/models/skins
for s in shadow_operator desert_raider neon_maverick sakura_rogue the_enforcer whiskey_rose \
         azrael_death_stalker woodland_ghillie; do
  node $S/fp_decode.mjs $P/$s.glb /tmp/$s.plain.glb --separate
done
for s in shadow_operator desert_raider neon_maverick sakura_rogue the_enforcer whiskey_rose; do
  node $S/skin_lods.mjs /tmp/$s.plain.glb --out $P/$s.glb
done
# Azrael: the first level at 5 mm, so it takes over at 8 m (the budget's first distance).
node $S/skin_lods.mjs /tmp/azrael_death_stalker.plain.glb --out $P/azrael_death_stalker.glb \
  --levels 12000:0.005,5200:0.015,2600:0.027
# Woodland Ghillie: its strands are cards (islands of ≤ 16 triangles, 11.8k of its 17k), thinned
# furthest-out first; the levels at the top of their budgets, so as many strands stay as can.
node $S/skin_lods.mjs /tmp/woodland_ghillie.plain.glb --out $P/woodland_ghillie.glb \
  --levels 12800:0.005,6800:0.015,2950:0.027 --cards 16 --pose-weight 1
node $S/compress_skins.mjs $P/*.glb
```

(Each needs the file as it was before: `skin_lods.mjs` stops on a file that already has levels.)

- **Poses.** Their builds wrote no posed copies, so `skin_lods.mjs` poses them itself in the game's
  own poses (`game-poses.json`: aim, crouch, canopy, run) and weighs every collapse in them, as
  the newer builds' `_pose_*` attributes do.
- **Vest.** Their vests are a marked range of triangles the battle royale leaves out. Each level
  reduces the vest apart, after the rest, and records its own range (`vestStart`);
  `character-skin-mesh.ts` cuts each level's vest as it cuts the full outfit's (and draws an
  outfit whole if a level has no range of its own). On the far level the vest may also collapse
  across its UV seams (its pieces' seams held Azrael's at 1,300 triangles).
- **Triangles** per rig (full / 8 m / 23 m / 40 m): about 12.5–22k / 12k / 5.2k / 2.6k; the
  Woodland Ghillie 17.1k / 12.8k / 6.8k / 2.95k. The files grew by their index lists, about
  0.1 MB each.
- **Checked:** `tests/fps-character-skins.test.ts` and `tests/cosmetic-budget.test.ts` (budgets,
  distances, shared vertex buffers, sizes), `tests/fps-skin-lod.test.ts` (each level's vest cut
  in the battle royale), and every skin before and after at 10, 22, 30, 45 and 60 m in the
  game's renderer (`capture.mjs --lods`): the same figure at every distance; the Ghillie's
  outline holds, its far level a little darker where fewer strands cover the suit.
