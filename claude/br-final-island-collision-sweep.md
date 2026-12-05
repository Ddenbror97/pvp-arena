# Battle Royale — final island collision and movement smoothness sweep (2026-12-04)

Branch `fix/br-final-island-collision-sweep`. **Not merged, not deployed.**

Scope, as asked: the Northfield buildings first, then the parts of the island that no earlier
collision audit has covered. Places that were already audited (below) got focused regression
checks only, not a second full sweep.

## 1. Previous collision audit coverage

| Audit | What it covered | How |
| --- | --- | --- |
| 2026-11-27, `docs/BR-BUILDING-COLLISION-AUDIT-2026-11-27.md` (#385) | All 125 building models with a doorway, but **from their first doorway only**. Blackwater and the Old Fortress whole (`area-slide`). Swimming. | `wall-slide`, `view-smooth`, `area-slide`, `swim`, `collision-bench`, `frame-cost` |
| 2026-11-29/30, PR #423 (`claude/br-new-buildings-collision-audit-2026-11-29.md`) | The 107 town-kit designs at **every one of their 1,592 placements**, including Northfield's 23. La Shopping's mall and garage. Reconciliation. | `scripts/br/map-audit/new-buildings.ts` (sweep, doors, access, envelope, reconcile) |
| 2026-11-30/12-01, #437, #441 | Iron Peak Mines | `mine` |

Changed since those audits, so not covered by them:

- `movement.ts`, 2026-12-01 (`9fef949c`): no jumping off steep terrain. This is shared movement code, so it gets a regression check.
- World `crates-v1`, 2026-12-01: four crate-pile models' collision rebuilt on a 10 cm grid. Never swept.
- World `seams-v1`, 2026-12-04: new boxes in `military-hq`, `ns-colonial`, `nf-colonial-revival` and `nf-prairie-house` (two Northfield designs), and corners closed at the military base, the village and the harbour.
- World `bands-v1`, `caps-v1`, `tjunc-v1` and `jambs-v1`: meshes only, collision relabelled.
- The client's reconciliation now replays after the room's bridged steps (`you.lead`, 2026-12-04). The audit tool's simulator did not know about this.

**Not covered by any earlier audit:** the interiors of the older (non-town-kit) buildings anywhere on the island. The 11-27 audit started from one doorway of one placement of each model. Most of Northfield is exactly these buildings: 129 of its building placements are older models (bungalows, houses, garages, townhouses, rural houses, sheds, apartment blocks, a strip mall, church, police station, Bauhaus block), against 23 town-kit placements. The furniture in their rooms was added on 2026-11-29, after the 11-27 audit.

Inventory (`new-buildings inventory --any --poi=northfield`): 955 placements in Northfield. Of these, 152 are buildings (129 older, 23 town kit), 197 are furniture pieces and about 400 are lot walls and fences.

## 2. Northfield — inventory and findings

All runs use the real `stepDrop` on the published island (world `jambs-v1`) with doors open and panes whole. Each standing point has a wall within reach, on a 2.5 m grid over every placement plus 2.5 m round it, on every level. From each point the body moves at 24 headings, every 15°, for 2 s.

**Older buildings, 129 placements**, walk, run and sprint, camera at 144 fps:

| | Count |
| --- | ---: |
| runs / ticks | 212,400 / 12,744,000 |
| steps back, inside a wall, faster than the pace | 0 / 0 / 0 |
| side-to-side bounces | 34 |
| stick-and-slip stutters on the ground | 0 |
| snags (a tick caught between ticks at pace) | 1 in 8,729 ticks |
| slide retention along walls | 99.0 % |
| camera, 9,876,600 frames: backward / shakes / far from body | 0 / 0 / 0 |
| camera hitches | 2 |
| camera height snaps | 2,250 (2,042 on the `house` model's pitched roofs) |
| cost | 11.6 µs a step |

For comparison, PR #423 measured snags at 1 in 9,924 on the town-kit buildings and 1 in 9,028 on the older ones. Snags are spread thinly (at most 32 at any one spot), with no doorway or corridor standing out.

**Town-kit placements in Northfield (23)**, re-swept because seams-v1 changed two of the designs: 3,291,840 ticks. Back 0, inside 0, fast 0, snag 1 in 9,487. Camera: 2.55 M frames, back 0, shake 0, far 0.

**Crouching and jumping** (`--stance`), older buildings: 8.39 M ticks, back 0, inside 0, fast 0.
- Snags while jumping are 1 in 2,027 ticks, against 1 in 3,947 for the town kit. Traced: a jump through a doorway meets the door head at the top of the jump, and the body holds for two ticks before carrying on (apartment stairwell doors, every storey). This is a real head-bump, not a defect. See section 10.
- Crouching: 162 snags in 4.2 M ticks.

**Doors shut** (`envelope`): 4,544 walk-ins, of which 197 count as "got in". Every one of them runs along a wall face just inside the collision footprint (house eaves, rural-house porch corners, apartment corners), not through a wall. None is an escape.

**Northfield conclusion:** the collision geometry of Northfield's buildings has no defect a body or the camera can measure. There are no steps back, nothing inside a wall, no overspeed and no camera shake. Two things do differ there from open ground:

1. **Reconciliation corrections (section 9).** Corrections are as frequent indoors as in the open, but a 25 cm pull-back at a wall 35 cm from the eye is far more visible than in a field. This is the most likely source of the "laggy" feel on a real connection.
2. **The bullet fill.** Two Northfield designs (`nf-colonial-revival`, `nf-prairie-house`) had none in use since seams-v1 (section 4.2). That affects shots and sight, not movement.

## 3. Previously unaudited buildings and locations (island-wide)

**Older building interiors.** All 161 older building models outside Northfield, Blackwater and the fortress: the first placement of each model at each of its turns (`--combos`), 307 placements, same grid and headings, 1,517,421 runs, 91.0 M ticks.

| | Count |
| --- | ---: |
| steps back | 7 (6 at the roadside motel, then 1) |
| faster than the pace | 11 (10 at the roadside motel) |
| inside a wall, in the air | 55 (all falls past a tree trunk, section 10) |
| inside a wall, on the ground | 0 |
| snags | 1 in 9,856 |
| slide retention | 99.4 % |
| cost | 10.4 µs a step |

**Crate piles (`crates-v1`).** Ammo-stack, crates-barrels, wooden-boxes and cove-tarp-crates, 220,320 ticks: back 0, inside 0, fast 0. Snags are 1 in 6,120, and slide retention along the ammo stacks is 95.0 % (the 10 cm columns). Cost is 17–19 µs a step beside the larger piles. That is acceptable and needs no change.

## 4. Confirmed issues and root causes

### 4.1 Roadside motel: a 0.40 m lurch and three steps back off the annex roof (fixed)

- **Where:** the roadside motel by the downtown gateway, placement 43663, at (955.76, 17.33, 324.32). Head at yaw 4.454–4.715 or 5.501, walking, running or sprinting off the motel's edge onto its annex roof. The same model stands at placements 65726 and 66178, with the same pane.
- **What it did:** −36 mm three ticks running, then one tick of 0.40 m at a run (2.4 × the pace).
- **Root cause:** an upper window's glass pane (a breakable pane: it blocks bodies but is not something to stand on) stands 0.227 m proud of the annex roof.
  - The step was tested at the feet's old height (17.03 m), where the hull clears the glass.
  - The vertical part of the same tick then set the body down 0.3 m onto the roof (16.73 m), with its lower 23 cm inside the glass.
  - The next tick's stuck-body rescue (`unstick`) moved it out to a ring 0.25 m away, which produced the lurch and the steps back.
- **Found by:** the sweep, then `scripts/br/map-audit/pane-floors.ts` (new). It checks every one of the 114,928 panes for glass standing proud of a floor a body can reach. These three are the only such panes on the island.
- **Fix (`movement.ts` `attempt`):** a grounded step down that the snap would set inside something that blocks but is not a floor is refused where the body would stand, and the corner assist takes the body round it. This covers glass, trunks and door leaves anywhere, not only this pane.
- **After:** the motel's fast 10 → 0, back 6 → 0, bounces 25 → 17.

### 4.2 Bullet fill dropped for four models since seams-v1 (fixed)

- **What:** `tests/br-bulletproof.test.ts` fails on `main` ("fits this revision's boxes for every model it fills"). The bullet fill is keyed to a fingerprint of each model's collision boxes. seams-v1 changed the boxes of `military-hq`, `ns-colonial`, `nf-colonial-revival` and `nf-prairie-house` without running the fill again, so since 2026-12-04 none of their fill is used. Shots and sight pass through the drawn surfaces it covered.
- **Fix:** `art/blender/br/fill_collision.mjs` run again for the four models, with default options, against `jambs-v1`:

| Model | Fill boxes |
| --- | ---: |
| military-hq | 2 |
| ns-colonial | 181 |
| nf-colonial-revival | 50 |
| nf-prairie-house | 54 |

  (Checked: the same run on `fire-station` and `car-showroom` reproduces their published fill byte for byte.) The fill stops shots and sight only; bodies are unaffected (`br-bulletproof`: "a body walks where it walked before").

### 4.3 The audit's reconciliation simulator was stale (tooling, fixed)

`sweep-core.ts` `reconcileSession` replayed every unacknowledged input. The real client replays after the room's bridged steps (`brReplayAfter(pending, you.lead)`, 2026-12-04), so the tool counted corrections the game no longer makes: about 3 × too many under jitter and loss. It now sends `lead` with each snapshot and replays as `br-arena.ts` does.

## 5. Exact fixes and affected files

| File | Change |
| --- | --- |
| `src/lib/fps/br/movement.ts` | `attempt`: refuse a grounded step down whose snapped height leaves the hull blocked |
| `src/lib/fps/br/ruleset.ts` | `BR_RULESET_VERSION` 43 → 44 |
| `src/lib/fps/br/collision-fill.json` | Fill for the four seams-v1 models |
| `scripts/br/map-audit/new-buildings.ts` | `--poi=<id>` (one place's placements; with `--any` older buildings too) |
| `scripts/br/map-audit/sweep-core.ts` | Reconciliation as the client does it (`lead`, `brReplayAfter`) |
| `scripts/br/map-audit/pane-floors.ts` | New: panes standing proud of a reachable floor |
| `tests/br-building-movement.test.ts` | New test: the motel step-down, never faster than the pace, never back, never inside the glass. Fails on `main` |

No asset, collision file, layout or world revision changes.

## 6. Before / after movement statistics (identical conditions)

| | Before | After |
| --- | ---: | ---: |
| Roadside motel, 4 turns: fast / back / bounce | 10 / 6 / 25 | 0 / 0 / 17 |
| Northfield older buildings, 12.74 M ticks | back 0, inside 0, fast 0, bounce 34, snag 1 in 8,729 | identical, every count |
| Northfield camera, 9.88 M frames | back 0, shake 0, far 0 | identical |

## 7. Collision and server performance

`collision-bench`, µs per tick (same machine, back to back):

| Place | Before | After |
| --- | ---: | ---: |
| open country | 10.4 | 14.6 * |
| house: door → middle, pressed | 11.1 | 11.0 |
| house: 30° off | 19.6 | 20.3 |
| apartment: 30° off | 26.6 | 26.2 |
| condo-floor: pressed | 29.7 | 29.1 |
| prison-block: pressed | 24.3 | 22.6 |
| superstore: pressed | 14.7 | 13.6 |

\* Run-to-run noise: the open country is the first case measured after loading, and it moves both ways between runs. The new check costs one extra collision query only on a tick that steps down.

Sweep cost per step: Northfield older buildings 11.6 → 11.2 µs. Collider counts are unchanged. There is no island-wide search, and no allocation in the stepper.

Not measured here: full server tick costs with 5–40 players, rendering, and GPU (Intel UHD / RTX 2050). This sandbox has neither a browser GPU nor a live room. The change adds no rendering work. PR #423 measured 40 players in the mall at about 0.8 ms of the 33.3 ms tick with the same stepper.

## 8. Browser and multiplayer validation

- **Not done in a browser.** No real GPU or live connection here.
- **Multiplayer:** the shared prediction and reconciliation path was simulated with the room's own `BrInputQueue` and `Cadence`: LAN, 30–60 ms, 100–150 ms and 200 ms, jitter with late snapshots, and 2 % loss with resends, at snapshot rates of 10, 15 and 30 Hz. Results are in section 9.

## 9. Reconciliation (Northfield buildings against open country)

Corrections per snapshot, with the client's replay after `lead` modelled:

| Link | Pressed into a wall | Steering by the walls | Open country |
| --- | --- | --- | --- |
| LAN | 0–0.01 % | 0–0.04 % | 0 % |
| 30–60 ms | 0.08–0.18 % | 0.04–0.16 % | 0.06–0.32 % |
| 100–150 ms | 0.07–0.34 % | 0.11–0.29 % | 0.15–0.42 % |
| 200 ms | 0.05–0.18 % | 0.06–0.18 % | 0.13–0.26 % |
| jitter + late snapshots | 1.2–2.4 % (mean 22–26 cm) | 1.5–3.6 % (mean 16–20 cm) | 1.9–4.8 % (mean 23–29 cm) |
| 2 % loss, resent | 1.6–3.9 % (mean 30–33 cm) | 4.8–8.6 % (mean 19–27 cm) | 5.6–11.3 % (mean 23–34 cm) |

- Indoors is **not worse** than open country. 98–100 % of corrections follow an input-timing event in the room: an input repeated through a gap, or one skipped to drain a backlog. The remaining 0–26 per run follow one by more than a snapshot.
- Most corrections are exactly one step: 16.7 cm at a run, 25 cm at a sprint. They are **pushed back**: the room skipped a movement input the client had already taken (`BrInputQueue.take`, `TARGET_BACKLOG`), so the room is one step behind.
- That is a netcode matter, not collision. Per the brief it is **not changed here**. A proposal for a separate PR: drain a backlog by taking two queued movement inputs in one tick (both stepped, so the room stays with the prediction) instead of skipping one. Bound it by a per-player step allowance (one step per room tick, banked for at most a few ticks) so a client sending inputs too fast gains nothing.

## 10. Follow-up fixes (owner, 2026-12-04: "finish" the remaining items) and what remains

**Falling past a tree trunk (fixed, `movement.ts`).** A fall into the top of something that
blocks but is no floor (a trunk under its crown) now slides off it sideways at most 0.15 m a
tick, held at that height for the tick and keeping the fall's speed (no softer landing). A
move in the air over such a top is refused if this tick's fall would take the body into it.
Before: the body hung inside the trunk until it landed and the rescue moved it out. Sweep of
the eight models where it happened (6.5 M ticks): inside a wall 55 → 0; 5 ticks a little over
the pace remain, the slide off the trunk mid-fall.

**Jumping through a doorway (fixed, `movement.ts` `attempt`).** In the air, a move blocked by an
edge overhead (a door's head, a beam) puts the body down under it, at most 0.4 m and never
below what it would land on, and ends the jump's rise; the body goes on at its pace instead of
standing two ticks in the air. Northfield's older buildings, crouch and jump sweep (8.39 M
ticks): snags 1 in 2,027 → 1 in 2,483, air stutters 4,069 → 1,613, stalls 45,401 → 39,650,
back / inside / fast still 0. (The rest of the jump snags are landings on furniture and steps.)

**Pitched roofs (fixed, owner: "fix roof"; world revision pitch-v1).** *Update before merge:* the slices are 10 cm, not 5 cm, and `fire-lookout` and `hosp-main` are left as they were (the hospital's roof stair head stands inside one of its roof planes, and cutting the plane broke the climb onto the roof, `br-hospital`). The 5 cm version made the server's baked island 3.5 MB bigger (62.0 → 65.5 MiB), and CI's `br-worker-memory` measured the room at 105.3 MB against its 104 MB budget. At 10 cm the island is 63.5 MiB. On the house roof the feet now rise 0.10 / 0.20 m on alternate ticks (before: 0 / 0.30); the test checks it. The sweep table below was measured with the 5 cm slices. The roofs of `house`
and of eleven other older models collided as a 30 cm voxel staircase of the drawn slope: walking
on them the feet rose or fell 0.3 m every other tick ("tread jolts").

- `art/blender/br/roof_ramps.mjs` reads each model's near LOD, finds its sloped roof planes
  (15–55°, more than 2 m up), and lays each one as a ramp of 5 cm slices on the drawn plane. The
  voxel steps that stood up into the roof are cut down under it. Walls, gables, floors,
  chimneys and vents are kept. Only collision changes: the meshes are the same.
- Models: `house`, `hangar-j`, `rural-wood-1`, `old-barn`, `rural-wood-4`, `barn`, `lighthouse`,
  `cabin`, `rural-quonset`, `hosp-main`, `cottage-wood`, `fire-lookout` (the models with the most
  tread jolts that have drawn roof planes). Patch: `art/br/collision-patch-pitch-v1.json`.
- Collision surface against the drawn roof (mean distance): `house` 0.26 → 0.02 m, `barn` 0.29 →
  0.01, `cabin` 0.20 → 0.02, `hangar-j` 0.21 → 0.02, `rural-wood-1` 0.21 → 0.01. No holes. The
  sagging `old-barn` (0.25 → 0.05) and the small `lighthouse` cap (0.32 → 0.10) are closest to
  the old shape.
- On a house roof, at a run: before 0 / 0.30 / 0 / 0.30 m a tick, now 0.15 m every tick, up and
  down (new test in `br-building-movement`; it fails on the old collision).
- Sweep of the twelve models at every placement on the island (`new-buildings sweep --any
  --view`, about 850,000 runs, same conditions):

  | | before | after |
  |---|---|---|
  | tread jolts | 249,828 | 39,716 (−84 %) |
  | jolts | 1,047,562 | 242,578 (−77 %) |
  | camera height snaps | 16,973 | 12,718 |
  | back / inside / fast | 0 / 0 / 0 | 0 / 0 / 0 |
  | stalls | 17,092 | 16,034 |
  | snags | 4,808 | 5,241 |
  | bounces | 89 | 102 |

  The run counts differ slightly: the sweep starts from the walkable surfaces, and the roofs
  are walkable in other places now. The extra stalls on `rural-quonset` and `house` are runs
  that start in new places against walls that were already there (the same run on the old
  collision stalls the same way). On `house` the camera's "height snaps" rose (2,623 → 7,211).
  These are 6 cm frames of a steady climb at 144 fps on the 53° annex roof, not snaps: the
  8–13 cm ones are gone.
- The bullet fill was rebuilt for the models in its scope whose boxes changed (`house`,
  `hangar-j`, `rural-wood-4`, `barn`, `fire-lookout`). `cottage-wood` no longer needs any.
  `old-barn`, `hosp-main`, `rural-wood-1`, `lighthouse` and `rural-quonset` had no fill before
  (shots already passed where nothing covered them) and still have none.
- Left as they were: models whose roofs have no drawn sloped planes (`ruin-great-temple`,
  `mb-command-bunker`, `ew-chimney`, `bungalow`, `ruin-arcade-b`, `conservatory`,
  `mb-ops-tower`; their steps are carved stone or flat roofs), and `arena`, whose sloped faces
  are stands, not roofs.

Also unverified: actual browser play, real GPUs, live rooms with 5–40 players, crawling (prone)
in the narrowest rooms, closed-door gameplay beyond the envelope screen. The motel's ground-floor
low glass (inside the wall's thickness, unreachable) is a look for an art pass.

## 11. Regression tests

The repository's `vitest` cannot be installed in this sandbox (no package network). The tests were run with a small local stand-in for vitest's `describe`, `it` and `expect` (not committed), against the real code:

- New tests, each failing before its fix and passing now: the motel step-down; a jump through
  the Northfield apartment block's stairwell door (a sprint's step every tick, never inside);
  a fall off the silo cluster past a tree (never inside the trunk).
- `br-building-movement` 16/16 (with the roof test), `br-drop` 23/23, `br-static-world` 15/15, `br-ladder` 6/6, `br-rope` 11/11, `br-prone` 15/15, `br-prone-match` 5/5, `br-stair-sides` 2/2, `br-collision-grid` 2/2, `br-wall-surfaces` 4/4, `br-steep-jump` 1/1.
- `br-bulletproof`: 5/5. It fails 2/5 on `main`.
- The whole `br-*` suite (185 files) was run through the same stand-in: 152 files and 2,068 tests pass.
  - 29 files could not run here (they need `vi` mocks, `sharp`, `miniflare` or `postgres`) and are left to CI.
  - Four files have failures. `br-extended-mag` and `br-painkillers` use `expect.arrayContaining` / `expect.any`, which the stand-in lacks.
  - `br-model-textures` fails on `main` as well: the fort `stairfill-v1` files carry pictures inside, and a texture was removed by tjunc-v1. Both are asset issues outside this branch.
  - `br-settings` exercises browser storage and does not touch the changed code.
- 1v1 and 5v5: their movement and collision do not import `src/lib/fps/br/movement.ts`, so they are untouched. CI runs their suites.

## 12. Deployment

- `BR_RULESET_VERSION` 43 → 44. The client's prediction and the room both run the movement change and the bullet fill, so **the site and the BR Worker must be deployed together**. Older clients are told to reload.
- World revision `pitch-v1`: new `collision.pitch-v1.json` and `models.pitch-v1.json` (the meshes are unchanged; jambs-v1's two files are removed). The room and the client load the same revision, so the site and the BR Worker go out together, as for the ruleset.
