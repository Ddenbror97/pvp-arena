# Woodland Ghillie skin (`woodland_ghillie`)

A full woodland strip ghillie for both characters, fitted to each character's own skeleton.

**Status:** art only. The skin system (another branch) loads it, syncs it and decides who may wear it.

| File                                            | What                                                                                                                                  |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `public/fps/models/skins/ghillie-police.glb`    | The suit on the Police skeleton (`police-rig`, 70 joints), blue team armbands                                                         |
| `public/fps/models/skins/ghillie-terrorist.glb` | The suit on the Terrorist skeleton (`terrorist-rig`, 47 joints), orange team armbands                                                 |
| `public/fps/models/skins/ghillie-sleeve.glb`    | First-person sleeve `GhillieSleeve` (+ `GhillieSleeveStrips`) in the canonical arm frame, for the arm dress (`authored-viewmodel.ts`) |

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
  python3.13 build_glb.py build/fit-$c.glb build/ghillie-basecolor-1024.png build/ghillie-normal-1024.png build/ghillie-$c-raw.glb 1,0.35,0.12 $c
  node pack.mjs build/ghillie-$c-raw.glb ../../../public/fps/models/skins/ghillie-$c.glb 1024 85
done
# First-person sleeve (arms/build_jacket_sleeve.py, ghillie variant, ~2 min):
cd .. && python3.13 arms/build_jacket_sleeve.py -- ghillie/build/sleeve --variant ghillie --size 1024 [--preview]
cp ghillie/build/sleeve/ghillie-sleeve.glb ../../public/fps/models/skins/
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
- **`pack.mjs`.** WebP textures (1024), quantised normals, UVs and weights, and meshopt. Positions stay float, because quantising them on a skinned mesh rewrites the bind matrices.

## Budget (measured on the shipped files)

|                              |                                  Stock Police |        Stock Terrorist |                   Ghillie (either) |
| ---------------------------- | --------------------------------------------: | ---------------------: | ---------------------------------: |
| Triangles (close)            |                                        19,450 |                  4,503 |                  **21,452** (LOD0) |
| Triangles mid / far          |                                     (no LODs) |              (no LODs) |                  **8,093 / 3,365** |
| Draw calls / materials       |                                         3 / 2 |                  1 / 1 |                          **1 / 1** |
| Textures                     | 2048 diffuse + normal, 1024 MR, 3 × 1024 head |                   1024 | **1024 base colour + 1024 normal** |
| Texture memory (RGBA8, mips) |                                        ~67 MB |                  ~6 MB |                         **~11 MB** |
| File                         |                                       1.75 MB |                0.38 MB |              **1.92 MB / 1.89 MB** |
| First-person sleeve          |                        (inside each gun file) | (inside each gun file) | **0.67 MB**, 9,000 + 360 triangles |

Not measured here: frame times on a real GPU (the checks ran in software rendering), skinning cost in crowds, and shadows.

## Checks

- `tests/fps-ghillie-assets.test.ts`: skeleton and bind pose as the stock characters, one material, three LODs within budget, weights normalised with at most 4 influences, textures ≤ 1024.
- `node scripts/fps/ghillie-check/capture.mjs <out>`: both characters through the game's own update in every gait, crouch, prone, crawl and death, from a ring of cameras, at any LOD.

## Left for the integration (skin system)

- Draw one LOD at a time. The file holds all three; drawing all of them triples the cost.
- Equipment:
  - BR helmet: drawn over the hood (the hood's strips are wider than the helmet shell).
  - Backpack: may sink into the back strips.
  - Vest: hide or keep, as decided for the other skins.
- First-person sleeve: an arm dress `ghillie` (`meshesOf("GhillieSleeve")`, its `Strips` child included).
- Gloves: the stock gloves, optionally tinted olive.
- Fairness, per the owner's spec:
  - same hitboxes, speed and sound;
  - same look at every graphics level;
  - LOD2 keeps the silhouette.
