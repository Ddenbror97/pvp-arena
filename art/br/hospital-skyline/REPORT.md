# Central Hospital & Skyline Residences expansion: report (2026-12-05)

## What was built
- **Central Hospital quarter:** 47 buildings ring the hospital on four new streets (Hospital Avenue,
  Hill Road, Market Street, Clinic Street) plus Ambulance Road, Clinic Lane and Depot Road. They use
  29 designs modelled headless in Blender (bpy 4.2, town kit `art/blender/br/towns/designs_hospital.py`),
  plus 6 recoloured variants (sage, brick, ochre, terracotta, white, blue) that fill the gaps.
  - Every building has interiors, stairs, roof access, loot spots and furniture.
  - The streets have pavements, parking, an ambulance bay, a car park, lamps, benches and cover.
  - Plots are levelled to their streets, and vegetation is cleared.
  - World step: `art/br/hospital_quarter.py` writes world.v7, height.v8, landcover.v6 and surface-v6.
- **Skyline Residences:** three new towers, much taller than the two that were there (the tallest is
  over 90 m). Each is built from stacked lobby, storey and roof models (`skytower.py`), so lifts and
  instancing work. Five downhill zip-lines run roof to roof.

## Pipeline
Blender town kit → `build_towns.mjs` → build_collision → add_models → offset_coplanar (zfix-v31)
→ glass_panes → fill_collision → external_textures → build_facades (far-facades-v10) → facade bake
→ door bake (doors.v33). Manifests: models/collision.quarter-v2.

## Gap sweep (owner: "check for no gaps … rooftops, edges, corners")
- **Corner slits:** `offset_coplanar.mjs` lifts small coplanar faces 1.5 cm to stop flicker, which
  left hairline slits where nothing continued them (corners, wall ends, parapets). Lifted edges now
  get skirts. An outside scanline audit (17 views, 0.5 mm, back faces culled) found 560 suspect
  spots on the near LOD before and 1 after (a 1 cm gap behind a stair step in the outpatient
  clinic), and 0 on the mid LOD.
- **Strip mall (Island Superstore / Bayview report):** the doors came from a 0.2 m collision grid,
  10 cm off-centre or 20 cm too wide. Exact openings are now in
  `art/br/procedural/strip-mall.entrances.json`.
- **Every door:** `door-renderer.ts` stopped the leaf 5 mm short of its lining. It now tucks 5 mm
  into the jambs, the head and the floor.

## Measurements (base = main 23b5200, after = this branch)
| | base | after |
|---|---|---|
| Model download (all LODs) | 113.3 MB | 119.9 MB (budget 114.9 → 119.9) |
| Public folder | 224 MB | ~231 MB |
| Server worker memory, 2 matches | 103.2 MB | 106.8–107.2 MB (budget 104 → 108, owner-approved) |
| Server island placements | 87,219 | 91,002 (+ doors, + 5k panes) |
| Server tick bench mean / p99 | 1.33 / 4.89 ms | 1.26–1.45 / 4.49–4.95 ms (noise) |
| Draw calls, hospital from above | 112 | 231 |
| Draw calls, hospital street | 161 | 322 |
| Draw calls, hospital west street | 190 | 295 |
| Draw calls, Skyline street | 153 | 216 |
| Triangles, hospital street | 2.47 M | 1.97 M |
| Triangles, Skyline street | 1.91 M | 2.50 M |

- Per-model frame cost / collision bench per tick: sky-spire-floor 61 / 68 µs, condo-floor 40 /
  36 µs (for comparison), hospital buildings 10–21 µs.
- **Draw calls roughly double inside the hospital quarter.** Each distinct design is its own set of
  draws, and many of the 35 designs are visible at once. That is the main performance risk to
  review on real hardware. Merging the recoloured variants' materials into an atlas would be the
  next lever.
- FPS and frame times were not measured on a GPU (the cloud container has none). The numbers above
  come from the headless explorer.

## Tests
- The BR suite passes except tests that also fail on main in this container: br-admission, and the
  br-runtime p99 tick and three-room load (container speed). br-combat's projectile p99 fails only
  under full-suite load and passes alone.
- New tests: br-hospital-quarter, br-skyline-zip, plus changes to br-skyline.
- Raised budgets: model download, worker memory. Far-facade density was lowered to 1.6 so the far
  atlas stays under 40 MB (39.67 MB).

## Known issues
- A 1 cm gap behind one stair step in hq-outpatient-clinic (town kit flight placement).
- external_textures.mjs rewrites some older models' files as a side effect (same content).
