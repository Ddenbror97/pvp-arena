# Battle Royale: the audit's remaining items, 2026-12-07

Follow-up to `claude/final-performance-audit-2026-12-07.md` (section 6 of the summary the owner worked from: "remaining optimization opportunities, also fix those"). Branch `perf/remaining-2026-12-07`.

## 0. Bottom line

| Item                                      | State                                               | Result                                                                                                                       |
| ----------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Intel UHD one-hour test                   | **Done**                                            | No leak, no steady slowdown. Two levels all hour: the display's 48 and 36 steps (section 1).                                 |
| Shader compilation after Ready            | **Fixed**                                           | One cause found: the first vehicle near you. Programs compiled inside a frame after Ready: 4 -> 0 (section 2).               |
| Building draw calls and material switches | **Part fixed**                                      | 23 to 38 draws a frame gone everywhere (5 to 30 %): they drew nothing. Merging buildings' own draws is not done (section 3). |
| First-sight skin spikes                   | **Fixed in code, not yet measured on the two GPUs** | The cause was script, not the driver. Three changes; script while 16 outfits arrive 2,128 -> 1,458 ms headless (section 4).  |
| Identical tower materials                 | **Not done, on purpose**                            | Worth 11 material set-ups a frame Downtown, not 86 (section 5).                                                              |
| LODs for the eight older skins            | **Not done**                                        | The tool refuses them: all eight have a vest range. What it takes is in section 6.                                           |
| Collision, frontend clean-up              | Not touched                                         | Very low priority in the list.                                                                                               |

## 1. Intel UHD, one hour (Low, 1280 x 720, display clock, sound not started)

`claude/final-performance-audit/intel-session-60min.csv` (23 laps of the same 29 places) and `-counters.csv`.

|                     | Laps |  fps | Script ms | GPU ms |
| ------------------- | ---: | ---: | --------: | -----: |
| Laps on the 48 step |   10 | 45.4 |      6.82 |  14.95 |
| Laps on the 36 step |   13 | 34.6 |      7.24 |  16.15 |

- **No progressive slowdown.** Laps 15 to 17 (minute 41 to 48) ran at 47.7 to 49.2 fps with 6.5 ms of script: as fast as lap 0 (47.9 fps, 6.7 ms). The slow stretches came and went (laps 4 to 10, 12 to 13, 19 to 22).
- **Why two levels.** A frame here is the script plus the GPU, about 21 to 22 ms, against the 20.8 ms that 48 fps allows on this 144 Hz panel. In the slow stretches both got 6 to 8 % slower together, which tips the frame over the line and the pacer holds 36. Script and GPU slowing by the same share at once is what the laptop's power or heat state does, not what a leak does. Not proven: nothing on the machine was logged.
- **No leak.** Heap 1,151 to 1,287 MB at the lap marks (1,445 once), lower at the end than at the start. Textures 1,559 to 1,647, the same peak at lap 6 and lap 21. Shader programs 451 to 454. Geometries 3,516 -> 3,614 in the first lap, one step of 65 at lap 11, level after.
- **The audio fix holds on this machine**: script time did not climb with the minutes (before the fix it climbed from 8.0 to 16.4 ms in 44 minutes at Downtown).
- The raw per-place rows were deleted from the browser with the rest of the benchmark data; the per-lap table is what is kept.

## 2. Shader compilation after Ready

Counted in the real client, in a real match's order (plane, drop, crowds, combat), every program whose compile happened inside a draw:

|        | Programs at Ready | Compiled inside a frame after Ready |
| ------ | ----------------: | ----------------------------------: |
| Before |               334 |                                   4 |
| After  |               343 |                                   0 |

- The four were the police car's near model (body paint, decal, glass, plates), the first time a vehicle was within reach: the vehicles' near models were clones of templates that were never in the scene, so the loading screen's compile never saw them. Probably part of the 28 to 77 ms single frames of the audit's 3.6 (those were seen in the lab's order, not traced to a draw).
- Now each kind's near model, a wreck's material and the health bar's sprites are in the scene, hidden, when the loading compile runs (`vehicle-renderer.ts`).
- About 50 more programs are built after Ready through `compileAsync` (skins, streamed LODs). Those do not stall a frame and were left.

## 3. Draw calls

### Fixed: draws that drew nothing

three.js draws an instanced mesh with zero instances like any other: program bound, the material's uniforms sent, a draw of nothing.

- **Empty pools, 15 a frame everywhere**: shell casings (5 materials), bullet holes (4), window panes, glass shards, blood marks, the mover mask, grenades, far parachutes, zip-line trolleys, far players' stand-ins. `empty-pool.ts` leaves a pool out by the view test while its count is 0. Still compiled at loading (it stays visible).
- **Empty far-LOD batches**: all 26 batches were drawn every frame. 8 showed no instance Downtown, 16 at the Old Dam, 18 at Pine Ridge, 23 at Iron Peaks. A batch showing none is now hidden (`props-renderer.ts`).

| Place (standard tier, headless count) | Draws before | Of them drawing nothing | Share | Draws after |
| ------------------------------------- | -----------: | ----------------------: | ----: | ----------: |
| Iron Peaks                            |          126 |                      38 |  30 % |          88 |
| Pine Ridge                            |          189 |                      33 |  17 % |         156 |
| Old Dam                               |          174 |                      31 |  18 % |         148 |
| Downtown                              |          429 |                      23 |   5 % |         393 |

(Before and after are two counts some hours apart: loot and players in view move a place's total by ten or so. The empty draws themselves are exact: 15 pools and 8 to 23 batches before, none after.)

By the audit's own fit (9.4 to 11.2 µs a draw) that is 0.3 to 0.4 ms of script a frame on both machines. Too small to show as fps in one run on either GPU; not measured there.

### Not done: merging the buildings' own draws

Downtown's 266 building and prop draws, counted: 112 far LODs and 107 middle LODs, almost all one draw per model, plus 20 near and 26 batches.

- The far LODs already share one material (87 of them draw back to back with no material change). Putting them in batches was measured on 2026-11-09 as a loss on this driver for models placed many times; that limit (32 placements) stands.
- The middle LODs are 2 to 6 draws a model because each has several materials (facade atlas, plain colour, glass). One draw each needs the plain parts moved onto the atlas when the models are built: an art-pipeline change with a look to check per model.
- A dropped gun on the ground is 12 to 14 draws (up to 24 guns shown): 26 of Downtown's draws. Merging a gun's parts cuts across skins and attachments, which change parts' materials one by one.

Each is a few days with its own visual check, not a step to take blind. In order of return: ground guns, then middle LODs on the atlas.

## 4. Skins seen for the first time

**Where it is.** `intel-skin-first-sight-gl-time.csv`: with 10 to 98 players in mixed skins appearing, 4 to 14 frames of 45 to 200 ms each time; 4 to 65 ms of those 360 to 1,260 ms is spent inside WebGL calls. The rest is script: about 90 ms a newly seen skin. It happens only with many different skins at once; one skin on everyone costs nothing. The Low tier keeps 4 skin files loaded (Standard 13), so a crowd in a dozen skins loads most of them as it appears.

**What the script was doing** (profile of the real client, low tier, 16 outfits arriving):

| Step                                                                                                             |  ms | Change                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------- | --: | ----------------------------------------------------------------------------------------------------------------- |
| Making each 2048 picture 1024 from the decoded bitmap, on the main thread                                        | 418 | Decoded at 1024 from the file's bytes, off the main thread (`sized-pictures.ts`). Same 1024/1024/512 on the GPU.  |
| three skinning every vertex of an outfit in script the frame it is first drawn, per mesh and per level of detail |  58 | Worked out once per skin file and rig, when the outfit is put on (one a frame); every wearer and level shares it. |
| Reading and unpacking the files (unpack 109, copy 99, read 78, weights 56)                                       | 342 | Not cheaper, but no longer bunched: files begin loading one every other frame (`skin-pipeline.ts`).               |

Script outside rendering over the same window: 2,128 -> 1,458 ms. Outfits checked after the change: on Low 16 drawn at 1024/1024/512 as before; on High 2048/1024/512, untouched (a crowd of 6: headless runs out of memory with more, on `main` as well); bounds as three worked them out before (0.91 to 1.11 m round the body's middle).

**Not done:** the measurement on the Intel and the RTX after the change. The owner needed the machine; it takes about 6 minutes a GPU.

## 5. Identical tower materials

The audit said 86 of Downtown's 324 materials "look the same as another". Counted again with the whole shader key instead of its first 60 characters, it is 43 among the buildings, and most cannot be shared:

- 20 are the batches' own copies of materials the instanced LODs already share (a batch needs its own).
- 12 are the tower kit's near LOD (walls and five floor finishes): each carries its building's own room shade.
- 11 are plain glass, the only ones safe to share: 11 material set-ups a frame Downtown, about 0.1 ms.

Left alone: the gain does not pay for the risk in the per-building paint.

## 6. LODs for the eight older skins

`art/blender/skins/skin_lods.mjs` stops on all eight ("has a vest range: its levels would need it kept apart"). These outfits carry the vest as a marked range of triangles that the battle royale leaves out, and the game does not use levels for such an outfit either. Doing it means: reducing the vest and the rest separately in the tool, a vest range per level in the file, the loader cutting each level's vest, and checking every level in the game's poses (the newer skins carry posed copies from their Blender build for that; these do not, and there is no Blender in this environment). No frame-rate cost was measurable from the missing levels (16 full bodies at most), so it stays Medium.

## 7. Tests

- New: `tests/fps-empty-pool.test.ts`, `tests/fps-sized-pictures.test.ts`. Updated: `tests/br-mover-mask.test.ts` (an empty mask is left out).
- The suites round the changed modules pass locally (235 tests in 26 files), `tsc`, ESLint, Prettier.
- CI on this branch needs #548 (the 23 tests failing on `main`) merged first.
