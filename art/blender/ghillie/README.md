# Woodland Ghillie skin (`woodland_ghillie`)

A full woodland strip ghillie for both characters, fitted to each character's own skeleton.

Skin `woodland_ghillie` in the character-skin system (`src/lib/fps/character-skins.ts`, launch
collection). Shipped file: `public/fps/models/skins/woodland_ghillie.glb`, in the skin system's
layout: `police-rig` → `police-outfit` (Police skeleton, 70 joints, blue arm tape) and
`terrorist-rig` → `terrorist-outfit` (Terrorist skeleton, 47 joints, orange arm tape). First
person uses the skin system's glove/sleeve recolour (`firstPerson` in the registry).

## Sources (CC BY 4.0; only `license.txt` is committed)

| Folder                        | Asset                                     | Used for                                                                                                                                        |
| ----------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `sources/full-ghillie-suits`  | "Full Ghillie Suits" by darlak97          | The suit: ~10,700 strip/leaf cards over a plain base body (its woodland base layer and strip shell; the urban/desert/winter layers are dropped) |
| `sources/ghillie-suit-sniper` | "Ghillie Suit Sniper" by Mateusz Woliński | Reference for strip detail (nothing shipped)                                                                                                    |
| `sources/ghillie-character`   | "Ghillie Character" by Jake.Collinson     | Reference for the hood (nothing shipped)                                                                                                        |
| `sources/soldier-uniform`     | "soldier uniform" by Marko1937            | Reference for the woodland print (nothing shipped)                                                                                              |

Download each as glTF from Sketchfab into its folder (links in each `license.txt`).

## Pipeline (Blender 5.3 as `bpy`: `pip install bpy==5.3.0`, Python 3.13)

```bash
cd art/blender/ghillie
python3.13 prepare_suit.py sources/full-ghillie-suits/scene.gltf build/suit-static.glb
python3.13 fit.py ../../../public/fps/models/police-swat.glb       build/suit-static.glb build/fit-police.glb    1.835 0,-0.04,0.05
python3.13 fit.py ../../../public/fps/models/terrorist-fighter.glb build/suit-static.glb build/fit-terrorist.glb 1.835 0,0.05,0.05
python3 make_texture.py build 1024 7
for c in police terrorist; do
  python3.13 build_glb.py build/fit-$c.glb build/ghillie-basecolor-1024.png build/ghillie-normal-1024.png build/skin-$c.glb 0.70 $c
done
python3.13 combine.py build/skin-police.glb build/skin-terrorist.glb build/woodland-raw.glb 0
node pack.mjs build/woodland-raw.glb ../../../public/fps/models/skins/woodland_ghillie.glb 1024 85 --no-meshopt
# Eyes behind the face net (eyes.py; its input is the packed file above, git 20cda82d):
node unpack.mjs ../../../public/fps/models/skins/woodland_ghillie.glb build/woodland-unpacked.glb
node unpack.mjs ../../../public/fps/models/police-swat.glb build/police-unpacked.glb
python3.13 eyes.py build/woodland-unpacked.glb build/police-unpacked.glb build/woodland-eyes.glb
node pack.mjs build/woodland-eyes.glb ../../../public/fps/models/skins/woodland_ghillie.glb 1024 85 --no-meshopt
# (Distance LODs: build_glb.py 1,0.35,0.12 makes ghillie-lod0/1/2; the skin system draws one
#  outfit and has no LODs yet, so the shipped file keeps 70 % of the cards in one mesh.)
# A first-person sleeve with strips exists too (not shipped; the skin system recolours the
# stock sleeve): python3.13 ../arms/build_jacket_sleeve.py -- build/sleeve --variant ghillie
```

What each step does:

- **`prepare_suit.py`.** The source animates its layers' scale (an Alembic timeline). Each layer is baked at its first shown frame. The woodland base parts (hood, top, trousers, gloves, boots, base body) and the strip shell are kept.
- **`fit.py`.** Fits the suit to one character:
  1. Scales the suit onto the character.
  2. Poses a copy of the character's skeleton to the suit's T-pose: each upper arm aims at the suit's wrist and the arm is scaled to reach it. Police is aimed down 12.8° and stretched 3%. Terrorist is raised 40.6° from its A-pose.
  3. Copies the character's own skin weights onto the suit (nearest face, interpolated, at most 4 influences, normalised). No suit vertex is left unweighted.
  4. Carries the suit back to the character's bind pose by those weights.
  5. Binds it to the real skeleton.

  Bone names, hierarchy and bind pose are unchanged: the inverse bind matrices match the stock file within 2e-6. The character's own meshes are dropped: there is no duplicate body under the suit.

- **`make_texture.py`.** Paints the woodland atlas in the source's UV layout. Its contents:
  - Woodland blobs in the owner's palette (#35472B, #56663B, #6C7548, #92855D, #514636, #292F22).
  - Burlap fibre streaks along the strips, darker hollows, dried-grass flecks.
  - A dark net over the face hexagon and a drier lower patch.
  - Two team swatches.

  It also writes a matching normal map.

- **`build_glb.py`.** Assembles each character file:
  - **Material:** a single `woodland-ghillie` material (rough fabric, double-sided, opaque, not alpha-tested): no transparency sorting and no alpha shimmer at distance.
  - **Under-suit:** the base body stays under the strips, in camo, so gaps show cloth, never skin.
  - **Armbands:** team tape round both upper arms (5v5: Police and Terrorist are still told apart).
  - **LODs:** `ghillie-lod0/1/2` keep 100 / 35 / 12% of the cards, the biggest first, with a fixed seed.
- **`combine.py`.** Both rigs in one file, in the skin system's layout.
- **`eyes.py`** (owner, 2026-12-02: "the face is blocked, atleast show the eyes", "make sure
  the fit the entire face area"). The hood's face was a flat dark net a couple of centimetres
  in front of the under-suit's faceless head, stopping short of the hood's rim (the hood's lit
  inside showed over the brow). Now the net reaches up under the rim, an eye slit is cut through
  it and the under-suit's face, and behind it sit the game's own eyes: the Police head's eyes,
  lids and the skin round them (`police-swat.glb` Object_7, bound to the head), the skin under
  dark camouflage face paint in the suit's palette, their texture in a free strip of the atlas.
  The same eyes on both rigs (the Terrorist's suit head sits further back: moved with it). A
  file that has them is refused. `unpack.mjs` makes the packed file plain for it (dequantised,
  PNG textures); `unpack.mjs` and `pack.mjs` need glTF-Transform
  (`npm i --no-save @gltf-transform/core@4 @gltf-transform/extensions@4 @gltf-transform/functions@4 sharp`).
- **`pack.mjs`.** WebP textures (1024), quantised normals, UVs and weights (`--no-meshopt` for skin files). Positions stay float, because quantising them on a skinned mesh rewrites the bind matrices.

## Budget (shipped file, per rig)

|                        |                                  Stock Police | Stock Terrorist |                                            Woodland Ghillie |
| ---------------------- | --------------------------------------------: | --------------: | ----------------------------------------------------------: |
| Triangles drawn        |                                        19,450 |           4,503 | **17,074** (the whole body and the eyes; no base mesh kept) |
| Draw calls / materials |                                         3 / 2 |           1 / 1 |                                                   **1 / 1** |
| Textures               | 2048 diffuse + normal, 1024 MR, 3 × 1024 head |            1024 |                          **1024 base colour + 1024 normal** |
| Download               |                                       1.75 MB |         0.38 MB |                           **2.53 MB** (both rigs, one file) |

Not measured here: frame times on a real GPU (the checks ran in software rendering).

## Checks

- `tests/fps-character-skins.test.ts` (every registered skin): bones and bind pose as the base characters, at most 4 influences, one material, ≤ 3 WebP textures, < 16k triangles per rig, < 3 MB.
- `SKINS=woodland_ghillie node scripts/fps/skin-preview/capture.mjs <out> --sheets`: both rigs from every side, every pose (run, crouch, prone, crawl, swim, canopy, bike, zip, reload, death), the lighting presets and the battle royale gear.

## Open

- Distance LODs once the skin system has them (`build_glb.py` makes three).
- Real-hardware frame times (Intel UHD, RTX 2050).
