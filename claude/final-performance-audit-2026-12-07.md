# Final Battle Royale performance audit, 2026-12-07

Whole-map FPS, GPU, CPU, frontend and cosmetics audit on the owner's laptop (Intel UHD in Chrome, RTX 2050 in the Claude browser), run overnight, with the fixes the measurements support. Brief: "FINAL BATTLE ROYALE: Full-Map FPS, GPU, CPU, Frontend & Cosmetics Performance Audit"; owner: "when you have done all tests, found issue proceed with implament [...] then write a full report before vs now".

PR #547, branch `perf/final-audit-2026-12-07` (from main e89f1e24). **Not merged, not deployed.** Client only: no world revision, no worker, no database. Raw data: `claude/final-performance-audit/` in the same branch.

## 0. Bottom line

- **Three faults found and fixed. None of the fixes changes a pixel.**
  1. On Windows every tree, and every building while it changed LOD, was drawn through a geometry shader. Gone. Intel UHD: 42.3 -> 45.1 fps on average over the map, the forests 36 -> 45 to 47, locations under 40 fps 12 -> 5 of 29, frames over 33 ms along the nine routes 797 -> 107. RTX: 0.6 to 1.0 ms of GPU time in the forests (Murder Cabins 112 -> 126 fps), nothing elsewhere.
  2. A page whose sound had not started got slower with every frame: 8 ms of script after eight minutes, 30 after forty-five. Fixed: half an hour in that state now costs nothing (5.58 ms a frame against 5.59). It reached spectators and pages loaded by a tool, not a player who had clicked.
  3. Ground loot measured the same AK again, and left a geometry behind, for every clone its pool made. Fixed.
- **The two targets are not met, and nothing safe would meet them.**
  - *Intel UHD, 60 fps.* The panel is 144 Hz: it shows 72, 48 or 36, never 60. After the fixes 19 of 29 locations average 45 fps or more (13 before), five 40 to 45, five under 40 (Northstar 29.5; Crossroads, Riverwood, the Hospital and Millhaven 36 to 38). On this chip a frame is the script's time plus the GPU's, 7 + 14 ms in the middle of the map; 72 needs 13.9. That is 7 ms, and only a change of look buys milliseconds now (3.4 lists what, and how many; none was taken).
  - *RTX 2050, 144 fps.* At 144 Hz seven of twenty locations hold 141 to 144, twelve run at 118 to 136 and Northstar at 94; the hour-long session's laps average 135. The limit is the script (three.js sending 300 to 450 draws a frame), then the GPU among trees at 4x MSAA (3.5). The lab's own in-page server takes 3 to 6.5 % of the thread, so a real match runs a little better than these numbers.
- **An hour of play: no slowdown, no leak** (RTX, section 12). The Intel's hour was not run: the Chrome window I was left with is hidden behind the others and needs one click on the laptop (section 12).
- **Cosmetics** cost nothing measurable once loaded, up to 98 players in five kits; a budget and a test now hold every shipped asset to it. **React** takes 0.2 to 0.3 % of a second. **Collision** is under half a percent of a frame.
- **Open, by worth:** fewer draws and material changes, which pays on both GPUs (3.5, 3.8); the frames lost when skins are first seen (3.6); LODs for eight older skins (3.7).
- **CI.** Main fails 18 unit tests of its own, and its workflow had stopped at Lint since 2026-12-06, so nothing after Lint was running on any pull request (section 16). Neither is this branch's doing; the lint line is fixed here, the 18 tests are untouched.
- **Nothing is merged or deployed.** #547 holds the fixes, the lab, this report and its data; #546 the rail fences from the flicker list.

## 1. Setup and method

| | Intel | RTX |
|---|---|---|
| Browser | Google Chrome 158.0.8127.108 | Claude desktop app's built-in browser (Chromium 156.0.8078.129) |
| Adapter (WebGL `UNMASKED_RENDERER`, read at every load) | ANGLE (Intel UHD Graphics 0x46A3, Direct3D 11) | ANGLE (NVIDIA GeForce RTX 2050, Direct3D 11) |
| Tier the game picks | low ("performance") | standard ("high") |
| Picture | 1280 x 720, FXAA, the lite steadying pass | 1920 x 1080, 4x MSAA, the full steadying pass |
| View distance | 1300 m (the tier's default) | 1800 m (default); 1300 and 2400 measured apart |
| Frame clock | the display's (144 Hz, as he plays); the control places also uncapped | uncapped ("fence": frames back to back), plus a run at 144 Hz |

One laptop ("msi", Windows, 12 logical processors, 16 GB, 1920 x 1080 at 144 Hz, scaling 125 %), so both GPUs share one CPU.

- **Tools.** The perf lab (`scripts/br/perf-lab`): `game.js` is the real client (br-arena.ts and its React HUD) against a 100-seat match run in the page; `world.js` is the island renderer alone. Both run on `https://pvpspinarena.com/robots.txt` with production assets. Every displayed frame is recorded: interval, script time (split into three's rendering and the client's own update), the arena's GPU timer queries, draw calls, triangles, long tasks, heap, textures and programs. The tables left the pages as text and were checked against their column sums; DevTools was not used.
- **One browser at a time.** The other page was paused or idle. Measured: the RTX page drawing uncapped next to the Intel page raised the Intel's GPU time from about 16 to 20 ms, and with both long sessions started together the RTX page's script took 16 ms a frame where it takes 5 to 6 alone (so they were not run together: section 12).
- **Runs.** At least 6 s per row; the four control places 60 s each; first run after a load thrown away. Single runs: differences under about 5 % are noise unless an A/B in one page says otherwise.
- **Not done on his account:** no cash match, no purchase, no real match at all. Every number is from the lab page.

Four things about the night's own measurements that the reader should know:

1. **The first Intel baseline was wrong in a useful way.** A page loaded by a tool has had no click, so its sound never starts. With the sound not started the client slowed down with every frame (finding 2). The Intel baseline was run again with the sound running, and "before" below is that second run.
2. **The first RTX baseline is not used.** I was diagnosing finding 2 on the Intel page while it ran, on the same CPU. It was run again with the other page paused.
3. **The first RTX run played the game's sound aloud** for 23 minutes (01:05 to 01:28): the Claude browser starts audio without a click, and I had not muted it. Every later run is silent (the lab now sends all sound through a gain of nothing).
4. **The first RTX "after" run was slow for a reason of its own.** It ran in a page that still held the page before it in memory (script heap 2.1 to 2.4 GB where a clean page has 1.1 to 1.4), and its script read 5 % slower than the baseline's for that alone. It was run again clean (script 5.71 -> 5.67 ms: no change, as the code says), and the tables below use the clean pair. Only the RTX rows for cosmetics and first-person guns (section 9) still come from the first run: read them against each other, not against other tables.

Two properties of the numbers themselves:

- **The lab's match runs in the page.** The stand-in for the server takes 3 to 6.5 % of the main thread (30 to 66 ms of every second); a real match has that work on Cloudflare. On the Intel it hides behind the GPU; on the RTX, where the script is the limit, every frame rate below is that much pessimistic (with the server's time taken out, the uncapped median over the map is 144 fps where the table's rows give 134).
- **Uncapped frame rates on the RTX scatter by several percent between two runs of the same build** (the same script and GPU time giving 95 fps in one run and 88 in the next). The script and GPU columns are the comparison between builds; the 144 Hz run (3.5) is what he sees.

## 2. Previous work, reviewed and not redone

| Work | What it already settled |
|---|---|
| #436 (fixes A-F), #438, #442 | Hidden-weapon matrices, the gun batch walk, opaque draws ordered by program, shared LOD materials, the view cut for props, grass cuts and buffers, the frame pacer, pane and door uploads |
| Intel UHD breakdown, 2026-11-28 | Roads, runways and bridges cut into culled cells; the frame is geometry-bound on this GPU |
| Release audit 2026-11-24 | The lite steadying pass for the low tier (its writes, not its taps, were the cost) |
| #543, #545 (2026-12-06) | The edge hold and the thin-bar rule against flicker; no measurable GPU cost then |
| Cosmetics audit, 2026-12-05 | Skins cost nothing once loaded; first-sight hitches cut 3-4x (keep, prepare, one outfit a frame) |
| Collision audits, 2026-11-27, 11-29/30, 12-01, 12-04 | Every building and placement swept for movement smoothness |
| Perf audit 2026-11-11; frontend clean-ups 11-13, 11-30 | Fixed 30 Hz steps with per-frame interpolation; the HUD through React at 15 Hz; route-level code splitting; nothing warmed during a match; tactical map in a worker |
| "Not worth doing" list (optimization investigation, 11-30) | Grass scatter worker, far stand-ins, tree index reorder, fixed grass tiles |

Owner-protected looks (grass range and density, tree quality, the steadying pass) were measured and left alone.

## 3. Findings

Severity: P0 = every player, large; P1 = large for a hardware class or place; P2 = real but narrower; P3 = small or tidy-up.

**No P0 was found.**

### 3.1 P1, fixed: every tree was drawn through a geometry shader on Windows

- **Root cause.** The tree shaders (and every building while it changes LOD) declare `flat` varyings. WebGL takes a flat value from a triangle's last vertex, Direct3D from its first; Chrome on Windows keeps WebGL's rule by putting a geometry shader behind every such program. A geometry shader is the slowest stage there is on an integrated GPU.
- **Fix.** `provoking-vertex.ts` asks for the first-vertex rule (`WEBGL_provoking_vertex`), and the geometry shader goes. Every flat varying in the game has the same value at all three vertices of a triangle, so the picture is identical by construction; a test holds the shaders to that.
- **Evidence, Intel, one page with the rule switched back and forth** (real client, two rounds each): GPU time a frame 16.51 -> 15.20 ms in the pine forest (48.8 -> 52.4 fps), 17.13 -> 16.54 in open fields, 15.53 -> 14.97 Downtown, 16.02 -> 15.80 in Northstar.
- **Measured over the map.** Section 4 and 5. Intel, real client, the 87 location rows: 42.3 -> 45.1 fps on average, 0.81 ms of GPU time saved a frame, rows at 37 fps or under 28 -> 13. The forests gain most (Pine Ridge and Murder Cabins 36 -> 45 to 47 fps). The nine routes at speed go from 45.8 to 50.4 fps, with frames over 33 ms down from 797 to 107. Intel, the world alone over the 100 grid cells: median 63.3 -> 67.6 fps, slowest cell 44.6 -> 51.8. RTX, one page with the rule switched back and forth: GPU time over the grid 6.38 -> 6.11 ms (median), a dense forest in the real client about 117 -> 130 fps; towns unchanged.
- **Limits.** Nothing for towns without trees in view. Browsers without the extension draw as before.
- **Risk.** Low. Checked: three's own shaders have no flat varyings.

### 3.2 P2, fixed: a page whose sound has not started slowed down with every frame

- **Root cause.** The audio listener's place and facing are nine `AudioParam`s written every frame. Setting `.value` also puts an event on the parameter's schedule. Chrome drops events as the audio clock passes them, but while the AudioContext is suspended its clock stands still: every write is kept and each new one is checked against all the others (Chromium `audio_param_handler.cc`, `InsertEvent`; the same code in 156 and 158).
- **Who has a suspended context.** A page that has had no click or key press: one opened in a new tab or restored by the browser and then only watched (a spectator, a second screen), and every page loaded by a tool, which is how this audit met it and how any automated benchmark of the game would. Chrome 158 carries a click or a key over to the next page of the same site in the same tab (seen tonight), so a player who reloads mid-match keeps a running context. Not a player who has clicked: with the context running, Chrome keeps the schedules short itself (measured: 24,000 writes over 100 s, 0.7 µs each, first to last).
- **Evidence.** Intel page, 45 minutes in, no input ever: the nine writes took 21.7 ms of every frame; the frame's script was 30 ms where it had been 8.0 ms at eight minutes; the frame pacer had stepped from 48 fps to 36 and then 29. With the schedules cleared before each write: 10.7 to 11.3 ms.
- **Fix.** `audio-schedule.ts` `placeParam`: a parameter is written only when its value changes and nothing is left on its schedule. The aircraft's bus is faded once as an aircraft leaves hearing, not every frame.
- **Measured after.** RTX page, the second half of the 60-minute session (section 12): 30 minutes at 131 to 140 fps with the AudioContext suspended, the script 5.58 ms a frame against 5.59 in the first half with the sound running. No growth. Before the fix the Intel page gained 22 ms a frame in 45 minutes at a third of that frame rate. And earlier, on the Intel page that had already slowed down: clearing the schedules before each write, which is what the fix does, took the script from 30 to 11 ms on the spot (`intel-audio-listener-fix.csv`).
- **Limits / risk.** None found. BR only: 1v1 and 5v5 do not write listener parameters every frame.

### 3.3 P3, fixed: ground loot measured the same AK again and again

- **Root cause.** The AK's side rail is set down on its dust cover and given a riser by casting 80 rays into the gun's meshes. That ran for every clone of the gun, and the loot renderer makes a new clone whenever its pool of 24 models hands one over to another kind of gun: every time the loot is laid out again round a player on the move. Each clone also left a new riser geometry behind.
- **Evidence.** Route profile: half of a layout's time. The test's scenario (24 AKs, over to 24 M4s, back): 3,840 rays and 48 riser geometries before; none and one after.
- **Fix.** The template is measured once; clones carry the result (`loot-renderer.ts`).
- **Risk.** Low; the ground AK looks as before (same code path, run once).

### 3.4 P1, open: the Intel UHD's frame, and what "60 fps" means on this panel

- **The panel decides the steps.** At 144 Hz a frame is shown for a whole number of refreshes: 72, 48, 36 or 28.8 fps. There is no 60. A frame must finish in 13.9 ms for 72 and in 20.8 ms for 48. In the towns and forests the world alone takes 14 to 17 ms on this GPU (section 5), so the game sits at 48 and falls to 36 where the frame crosses 20.8 ms. The frame pacer holds one beat rather than alternating two.
- **Where a frame goes** (GPU ms saved by hiding one part at a time, before the fixes; Low, 1280 x 720):

| Part | Pine Ridge | Murder Cabins | Northstar | Downtown | Open field |
|---|---:|---:|---:|---:|---:|
| Whole frame | 16.4 | 16.0 | 17.8 | 15.9 | 18.3 |
| Trees | 2.0 | 2.5 | 0.3 | 0.5 | 0.8 |
| Grass | 0.45 | 1.6 | 1.9 | 0.06 | 5.1 |
| Buildings and props | 1.0 | 1.2 | 2.1 | 3.5 | 1.7 |
| Terrain | 1.85 | 1.2 | 1.1 | 0.6 | 1.0 |
| Roads | 0.85 | 0.9 | 0.7 | 0.6 | 0.75 |
| Sky, small things, players, weapon | under 0.4 each | | | | |

  What is left, 8 to 11 ms on the display's clock, is shared: the fullscreen passes, the cost of a frame with nothing in it, and a GPU that clocks down when it is not the limit. Uncapped, a view of sky alone is 5.2 ms GPU, the sea 6.5, a mine tunnel 6.9.
- **The steadying pass costs 1.0 to 1.4 ms a frame** (Downtown 15.4 -> 14.1 ms a frame with it off, Pine Ridge 16.8 -> 15.8, the airfield 9.5 -> 8.2, Northstar 15.0 -> 14.0; two rounds each). Its options (`cross`, `edge`) cost nothing measurable. It is what stops the flicker: left alone.
- **Pixels are not the lever.** A quarter of the pixels (640 x 360) takes Downtown from 15.3 to 11.4 ms a frame and Pine Ridge from 16.9 to 14.4: the frame is bound by geometry, as on 2026-11-28.
- **The HUD costs nothing measurable**: Downtown 40.9 / 42.8 fps with it, 42.7 with it hidden.
- **What would reach the next step** (72 fps: a frame of 13.9 ms, where the middle location of the map takes 21.7) is 7 to 8 ms a frame, and nothing that large is left without changing what is drawn. Options, each a look decision for the owner: (a) the steadying pass off on Low: 1.0 to 1.4 ms, and the flicker it was built against comes back; (b) shorter or thinner grass on Low: up to 5 ms in open fields and 1.6 to 1.9 ms in the villages, a look the owner has protected; (c) fewer buildings and props drawn far away on Low: they are 2 to 3.5 ms of a town's frame in all, and the 1300 m stop already draws them at 0.7 of the default distance, so less shows as pop-in; (d) a view distance under 1300 m: the slider stops there, and nothing shorter was measured. None was taken: each trades a look for a third of a step at most.
- **The script is the other half of this frame.** On this laptop a frame is close to the sum of the script's time and the GPU's (the 87 location rows after the fixes: median 6.9 + 14.2 ms; measured frame 21.7 ms), not the larger of the two. So section 3.5's lever, fewer draws, pays here as well. Uncapped (frames back to back) the real client's frame at the four control places is 22.7 to 25 ms (40 to 43 fps), and in every row it is the script's time plus the GPU's plus about a millisecond (`intel-controls-uncapped-after.csv`): on this chip the two do not overlap. It is also no faster than what the display's clock shows at the same places (45 to 52 fps, measured later in a match with fewer players about), so no headroom is hiding above the 48 step.

### 3.5 P1, open: the RTX 2050 against 144 fps: the script in the towns, the GPU among trees

- **What 144 fps needs.** A frame's script and its GPU work each have to fit in 6.9 ms. Uncapped, after the fixes, the 87 location rows run at a median of 134 fps (106 to 188); in 55 of them both fit.
- **The script.** Median 5.5 ms a frame: 3.8 in three's `render`, 1.6 in the client's own update. Over 6.9 ms in 13 rows: Millhaven, Northstar, Crossroads, the Hospital and Downtown, the towns with the most draws (310 to 440 a frame), and one row at Blackwater Prison. Section 7 says why: 1.5 ms plus 9.4 µs a draw.
- **The GPU.** Median 5.86 ms; over 6.9 ms in 25 rows: the forests and what stands among trees (Pine Ridge, Murder Cabins, Riverside Park, Fisher's Cove, Riverwood, the Ruins, the Old Fortress, Northstar, Millhaven: 7.3 to 8.7 ms at 1080p with 4x MSAA). Of that, 4x MSAA is 0.9 to 1.5 ms in views full of trees and nothing measurable Downtown or on the airfield (`rtx-msaa-variants.csv`: the world alone, the same eight views with 4x, 2x and no MSAA).
- **At 144 Hz, as he plays** (`rtx-game-std-1080-display-after.csv`): with nobody else in view, 20 locations run at a median of 135 fps: seven hold 141 to 144, twelve run at 118 to 136 (a frame in every ten to twenty takes two refreshes instead of one), and Northstar is the one place far off (94 fps: script 7.7 ms and GPU 8.1 ms, both over what a refresh allows). The nine locations measured while the match's other 98 players were dropping over them (26 to 73 in view, 16 as full bodies) ran at 108 to 132. The four control places, a minute each after the drop: Crossroads 138 to 143, the Hospital 131 to 139, the dense forest 131 to 138, the Superstore's floor 142. Where a frame is late it waits for the next refresh, so the 1 % lows read 71 fps (one missed refresh) at most places; seven places read 16 to 36, each with one to three frames over 33 ms in its rows (the first sight of a place's models is the usual cause; not traced row by row).
- **The fixes move this GPU little** (section 4.2): GPU time 6.18 -> 6.03 ms on average over the 87 rows, the script unchanged (5.71 -> 5.67 ms). The forests gain most: Murder Cabins 8.7 -> 7.7 ms (112 -> 126 fps), Pine Ridge 8.3 -> 7.7. Uncapped frame rates on this GPU scatter by several percent between two runs of the same build, so single rows of 4.2 are not verdicts; the script and GPU columns are the steadier measure.
- **View distance is not the lever** (`rtx-ab-and-view-distance.csv`): Downtown 122 / 123 / 117 fps at 1300 / 1800 / 2400 m, a dense forest 137 / 138 / 134, Northstar 126 / 124 at 1800 / 2400.
- **What would move it** (not done): fewer draws and fewer changes of material in the towns. 3.8 is the first step; merging a building's pieces into fewer draws is the larger one. Both change how the island's models are built and drawn and want their own test pass, not a night's. On the GPU side, 2x MSAA instead of 4x would give back 0.4 to 0.7 ms in the forests (the worst cell 7.6 -> 6.9 ms) and FXAA alone 0.9 to 1.5 ms (7.6 -> 6.1): a change to how High looks, so the owner's call, and thin edges are what the flicker work is about.

### 3.6 P2, open: frames lost when cosmetics and programs are first seen

- A mixed crowd of skins appearing at once still costs frames of 111 to 174 ms on the Intel and 29 to 109 ms on the RTX (the 99th percentile of the first three seconds) (section 9): the geometry upload and first shader link of each skin, as the 2026-12-05 audit left it (its recommendations 2 and 3: upload a skin's geometry ahead of time; load every player's skin during the flight).
- In the lab's order the plane and the jump link about 90 shader programs after "Ready" (372 -> 462 on the RTX), with single frames of 28 to 77 ms. The lab visits the airfield first and the plane second, a real match the other way round, so this is a pointer, not a measurement of a real match's first seconds: worth one look with the real loading screen.

### 3.7 P2, open: eight character skins have no LODs, and one texture is over its budget

Section 9. No frame-rate cost was measurable (16 full bodies at most are drawn), so nothing was changed; the new budget test lists them by name (the eight skins, and the M4's 4096 px texture) so that nothing joins them unseen.

### 3.8 P3, open: the tower kit's materials are made once per piece

Downtown draws 324 materials a frame of which 86 look the same as another: 18 identical glass materials, 12 marble floors, 12 facades, 6 decks, one per kit piece (`condo-floor`, `office-lobby`, ...). Sharing them would take about a quarter of the material switches out of Downtown's frame (CPU only). Not done: each goes through the per-model paint, weather and glass steps, and proving them equal after those needs more care than a night allows.

## 4. Before and after

"Before" is main e89f1e24; "after" is this branch. Both with the sound running, the same plan, the other browser paused.

### 4.1 Intel UHD, every location (Low, 1280 x 720, 144 Hz; a look round, a run and a fast turn averaged)

| Location | FPS before | FPS after | 1 % low before | 1 % low after | GPU ms before | GPU ms after | GPU ms saved |
|---|---:|---:|---:|---:|---:|---:|---:|
| northstar-town | 29.4 | 29.5 | 20.7 | 20.3 | 19.11 | 18.71 | 0.4 |
| iron-peaks | 48 | 48.7 | 37 | 33.5 | 13.39 | 13.05 | 0.34 |
| pine-ridge | 35.5 | 45.5 | 29 | 31.1 | 18.75 | 16.33 | 2.41 |
| redstone-quarry | 47.7 | 47.9 | 39.9 | 37.4 | 13.25 | 12.77 | 0.48 |
| millhaven | 36.1 | 37.8 | 31 | 27.4 | 17.17 | 16.39 | 0.78 |
| crossroads | 36.5 | 36 | 33.3 | 34.3 | 16.27 | 15.61 | 0.66 |
| central-hospital | 35.5 | 37.6 | 29.7 | 23 | 15.31 | 14.56 | 0.75 |
| old-dam | 49.9 | 49.1 | 45.7 | 43.4 | 10.93 | 10.31 | 0.61 |
| murder-cabins | 36 | 46.3 | 35.6 | 33.4 | 19.54 | 15.82 | 3.72 |
| blackwater-prison | 47.7 | 48 | 43.4 | 45 | 12.3 | 11.53 | 0.77 |
| riverwood | 36 | 36 | 34.3 | 35.6 | 16.95 | 16.51 | 0.44 |
| southern-military-base | 47 | 46.8 | 38.4 | 34.4 | 13.4 | 12.92 | 0.47 |
| east-works | 47.3 | 45.5 | 30.4 | 25.1 | 10.87 | 12.36 | -1.48 |
| island-superstore | 48.8 | 47.2 | 34.6 | 41.9 | 12.06 | 12.14 | -0.08 |
| island-village | 47.8 | 47.9 | 39.6 | 41.4 | 12.41 | 12.19 | 0.21 |
| west-point | 48 | 47.8 | 47.1 | 38.7 | 12.56 | 11.34 | 1.22 |
| island-airfield | 45.8 | 49.5 | 31.2 | 45.2 | 12.86 | 11.34 | 1.52 |
| bayview | 44.8 | 47.9 | 28.7 | 42.1 | 13.46 | 11.64 | 1.82 |
| northfield | 45.1 | 46.1 | 24.1 | 30 | 14.29 | 13.62 | 0.68 |
| fishers-cove | 36.9 | 43.3 | 31.2 | 29.4 | 16.36 | 15.29 | 1.06 |
| eastport | 44.2 | 46.5 | 35.6 | 33.4 | 13.21 | 13.02 | 0.2 |
| skyline | 42.2 | 45 | 26.3 | 31.1 | 15.69 | 14.7 | 0.99 |
| downtown | 37.4 | 41.5 | 29.4 | 27.1 | 16.01 | 15.17 | 0.84 |
| southgate | 43.4 | 44.6 | 30.2 | 34.3 | 15.74 | 15.19 | 0.56 |
| east-yards | 47.6 | 56.1 | 39.6 | 35.9 | 12.42 | 12.05 | 0.38 |
| riverside-park | 39.5 | 43.1 | 27.4 | 33.3 | 17.93 | 17.32 | 0.61 |
| stadium | 49.4 | 59.9 | 42.5 | 40.4 | 12.29 | 11.43 | 0.86 |
| forgotten-ruins | 35.3 | 40.2 | 30.1 | 28.7 | 19.01 | 18.42 | 0.59 |
| old-fortress | 39.2 | 45.8 | 33.1 | 35.7 | 17.35 | 15.59 | 1.76 |

### 4.2 RTX 2050, every location (High, 1920 x 1080, uncapped)

| Location | FPS before | FPS after | 1 % low before | 1 % low after | GPU ms before | GPU ms after | GPU ms saved |
|---|---:|---:|---:|---:|---:|---:|---:|
| northstar-town | 109.7 | 111.5 | 66.3 | 60.9 | 8.19 | 8.13 | 0.06 |
| iron-peaks | 143.8 | 154 | 69.5 | 99 | 6.02 | 6.05 | -0.03 |
| pine-ridge | 116 | 118.6 | 81.6 | 64.6 | 8.29 | 7.7 | 0.59 |
| redstone-quarry | 145.6 | 148.5 | 92.3 | 95.2 | 5.64 | 5.6 | 0.04 |
| millhaven | 107.5 | 110.6 | 64.1 | 72.8 | 7.67 | 7.56 | 0.11 |
| crossroads | 111.4 | 123.1 | 58.2 | 78.3 | 6.99 | 6.79 | 0.2 |
| central-hospital | 102.5 | 113.3 | 46.8 | 74.9 | 5.88 | 5.65 | 0.23 |
| old-dam | 135.9 | 147 | 79.5 | 92.9 | 3.98 | 3.82 | 0.16 |
| murder-cabins | 112 | 126.2 | 69.1 | 83.4 | 8.7 | 7.74 | 0.96 |
| blackwater-prison | 139.1 | 126.4 | 86.4 | 62.2 | 4.06 | 3.85 | 0.21 |
| riverwood | 129.1 | 112.5 | 83.9 | 49.7 | 7.44 | 7.61 | -0.17 |
| southern-military-base | 157.6 | 154.3 | 92.2 | 90.6 | 4.87 | 4.9 | -0.02 |
| east-works | 171.8 | 169.3 | 73.3 | 75.5 | 4.19 | 4.13 | 0.05 |
| island-superstore | 167.3 | 165.2 | 88.6 | 92 | 4.91 | 4.79 | 0.12 |
| island-village | 159 | 159.5 | 99.8 | 98 | 5.37 | 5.32 | 0.05 |
| west-point | 152 | 160.3 | 85.1 | 80.9 | 5.56 | 5.29 | 0.27 |
| island-airfield | 150.7 | 173.9 | 66.6 | 106.5 | 4.75 | 4.75 | 0 |
| bayview | 147.4 | 143.5 | 78.1 | 78.7 | 4.96 | 5.03 | -0.07 |
| northfield | 139.1 | 133.7 | 70.9 | 60.2 | 6.17 | 6.06 | 0.1 |
| fishers-cove | 121.7 | 126.1 | 66.8 | 73.6 | 7.49 | 7.28 | 0.21 |
| eastport | 148.2 | 144 | 89.6 | 85.5 | 5.55 | 5.51 | 0.04 |
| skyline | 133.6 | 132 | 76.3 | 78.1 | 6.75 | 6.58 | 0.17 |
| downtown | 130.1 | 120.4 | 71.6 | 61 | 6.02 | 5.93 | 0.09 |
| southgate | 144.3 | 133.4 | 86.7 | 66.4 | 6.32 | 6.13 | 0.19 |
| east-yards | 165.7 | 161.1 | 100.2 | 82.1 | 5.03 | 4.94 | 0.09 |
| riverside-park | 120.7 | 118.3 | 79.7 | 65.3 | 7.97 | 7.93 | 0.04 |
| stadium | 175.6 | 173.3 | 94.1 | 91.4 | 4.58 | 4.34 | 0.24 |
| forgotten-ruins | 101.7 | 115.5 | 44.8 | 65.1 | 8.32 | 8.17 | 0.15 |
| old-fortress | 128.3 | 124.2 | 88.3 | 69 | 7.48 | 7.2 | 0.29 |

Both columns are clean re-runs with one plan (section 1, points 2 and 4). Read the GPU columns: the frame rates of two runs of one build differ by more than these two builds do.

### 4.3 The four control places, a minute each (30 s looking round, 15 s running, 15 s turning fast)

Intel:

| Scenario | FPS before | FPS after | 1 % low before | 1 % low after | Script ms before | after | GPU ms before | after |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| control · crossroads · look | 43.9 | 45.9 | 32 | 35.1 | 6.3 | 6.2 | 15.15 | 14.5 |
| control · crossroads · run | 47 | 49.2 | 32.3 | 34.6 | 6.1 | 5.9 | 14.04 | 13.33 |
| control · crossroads · spin | 43.1 | 44.6 | 35.7 | 34.5 | 6.8 | 6.7 | 14.97 | 14.31 |
| control · central-hospital · look | 45.5 | 47.3 | 33.4 | 34.5 | 7 | 6.9 | 13.59 | 13.03 |
| control · central-hospital · run | 43.2 | 46.1 | 24.6 | 35.7 | 7.3 | 7.1 | 14.21 | 13.66 |
| control · central-hospital · spin | 45.8 | 46.9 | 35.7 | 34.5 | 7.3 | 7 | 13.91 | 13.35 |
| control · dense-forest · look | 47.2 | 51.3 | 28.7 | 34.1 | 4 | 4 | 16.62 | 15.02 |
| control · dense-forest · run | 45.8 | 52 | 35.7 | 42.3 | 4.4 | 4.2 | 17.19 | 14.54 |
| control · dense-forest · spin | 45.5 | 49.7 | 33.3 | 34.5 | 4.4 | 4.3 | 17.13 | 14.73 |
| control · dense-interior · look | 49.8 | 50.9 | 34.6 | 35.9 | 6 | 5.6 | 13.13 | 12.66 |
| control · dense-interior · run | 50.7 | 51.6 | 32.8 | 39.4 | 6.2 | 5.8 | 12.75 | 12.46 |
| control · dense-interior · spin | 50 | 50.6 | 35.7 | 35.8 | 6.2 | 5.9 | 13.03 | 12.68 |

RTX:

| Scenario | FPS before | FPS after | 1 % low before | 1 % low after | Script ms before | after | GPU ms before | after |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| control · crossroads · look | 106.6 | 100.6 | 19 | 15 | 6.8 | 7.1 | 6.82 | 6.77 |
| control · crossroads · run | 143.4 | 143.9 | 61 | 81.9 | 5.5 | 5.5 | 6.51 | 6.42 |
| control · crossroads · spin | 142.3 | 140.5 | 93.4 | 75.5 | 5.6 | 5.6 | 6.58 | 6.58 |
| control · central-hospital · look | 147.9 | 145.5 | 99.5 | 93.2 | 6.2 | 6.3 | 5.68 | 5.53 |
| control · central-hospital · run | 143.8 | 137.7 | 74.8 | 82.6 | 6.3 | 6.5 | 5.64 | 5.43 |
| control · central-hospital · spin | 179.3 | 170.1 | 67.9 | 57 | 4.8 | 4.7 | 3.78 | 3.73 |
| control · dense-forest · look | 119.1 | 105.7 | 85.4 | 55.7 | 5.8 | 7.6 | 8.07 | 7.84 |
| control · dense-forest · run | 111.7 | 122 | 63.1 | 74.8 | 6.1 | 6 | 8.33 | 7.71 |
| control · dense-forest · spin | 111.9 | 112.8 | 67.2 | 50.6 | 5.9 | 6.1 | 8.27 | 7.81 |
| control · dense-interior · look | 119.7 | 121.1 | 65.9 | 66.2 | 7.1 | 7.2 | 5.39 | 5.25 |
| control · dense-interior · run | 116 | 118.3 | 39.3 | 65.9 | 7.3 | 7.3 | 5 | 5.02 |
| control · dense-interior · spin | 126.8 | 126.9 | 71.4 | 74.1 | 6.9 | 6.8 | 5.19 | 5.12 |

### 4.4 Gameplay scenarios

Intel:

| Scenario | FPS before | FPS after | 1 % low before | 1 % low after | Script ms before | after | GPU ms before | after |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| plane | 83.7 | 85.4 | 21.4 | 23.6 | 7.4 | 7.1 | 9.42 | 8.94 |
| canopy | 51.5 | 54.5 | 47.4 | 33.7 | 8.4 | 6.9 | 12.78 | 12.21 |
| canopy-dive | 53.2 | 48 | 42.9 | 46.9 | 7.6 | 7.1 | 12 | 11.2 |
| downtown-crowd-5 | 38.5 | 39.4 | 33 | 35.4 | 8.8 | 8.6 | 16.12 | 15.62 |
| downtown-crowd-10 | 37.2 | 38.2 | 28.7 | 28.7 | 9.8 | 9.6 | 16.56 | 16.03 |
| downtown-crowd-20 | 36.5 | 37.3 | 23.9 | 23.9 | 10.8 | 10.5 | 16.94 | 16.4 |
| downtown-crowd-40 | 36.1 | 37.2 | 26.8 | 28.7 | 10.6 | 10.3 | 17.05 | 16.48 |
| fire-ak | 36.2 | 36.4 | 28.6 | 28.7 | 10.1 | 10 | 17.07 | 16.62 |
| grenades | 38.3 | 39.4 | 31.9 | 30.2 | 9.6 | 9.3 | 15.98 | 15.49 |
| awp-scope | 37.1 | 38 | 28.6 | 28.7 | 9.8 | 9.5 | 16.5 | 16.02 |
| reload-switch | 37.2 | 38.1 | 28.7 | 35.6 | 9.7 | 9.4 | 16.64 | 16.1 |
| inventory | 44.7 | 45.5 | 35.7 | 20.5 | 6.9 | 6.8 | 14.39 | 13.8 |
| tactical-map | 41.5 | 44.2 | 13.1 | 35.6 | 7 | 6.9 | 14.47 | 13.76 |
| water-entry | 61.7 | 64.5 | 47.4 | 47.3 | 4.2 | 4.1 | 11.62 | 11.09 |
| swim | 66.9 | 68.2 | 47.5 | 47.6 | 4 | 4 | 10.26 | 10.44 |
| zipline | 44.3 | 46.1 | 30.6 | 35.7 | 5.8 | 5.5 | 17.53 | 16.73 |
| drive | 43.2 | 45.4 | 35.6 | 33.8 | 7.2 | 6.8 | 14.79 | 14.2 |
| route-downtown-shopping | 34.3 | 41 | 14.6 | 18.4 | 8.9 | 8.7 | 20.31 | 15.92 |
| route-shopping-military | 51.8 | 57.8 | 22.4 | 25.1 | 8.4 | 8.2 | 13.37 | 11.86 |
| route-into-mall | 40.8 | 44.2 | 28.7 | 35 | 6.7 | 6.5 | 17.26 | 15.4 |
| route-downtown-crossroads | 40.7 | 44.4 | 17 | 23.8 | 8.4 | 8.3 | 18.21 | 16.14 |
| route-crossroads-millhaven | 41.7 | 45.9 | 22.3 | 24.7 | 8.3 | 8.3 | 18.31 | 15.99 |
| route-millhaven-northstar | 42 | 46.9 | 27.2 | 29 | 8.4 | 8.3 | 18.59 | 15.85 |
| route-forest | 37.7 | 43.3 | 19.6 | 29 | 6.9 | 6.8 | 20.25 | 16.82 |
| route-into-superstore | 47.5 | 50.7 | 33.4 | 35.8 | 6.2 | 6 | 14.21 | 13 |
| route-mine | 76.1 | 79.3 | 46.1 | 47.4 | 3.6 | 3.3 | 10.6 | 10.21 |

RTX:

| Scenario | FPS before | FPS after | 1 % low before | 1 % low after | Script ms before | after | GPU ms before | after |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| plane | 126.3 | 119.4 | 28.3 | 30.8 | 5.5 | 5.9 | 2.94 | 3.24 |
| canopy | 129.7 | 140.4 | 42.1 | 51.4 | 5.9 | 5.5 | 4.73 | 4.68 |
| canopy-dive | 170.9 | 174.3 | 106.2 | 115.6 | 4.9 | 4.8 | 4.7 | 4.61 |
| downtown-crowd-5 | 111.5 | 103.1 | 68.8 | 51 | 7.9 | 8.1 | 6.54 | 6.49 |
| downtown-crowd-10 | 100.4 | 94.4 | 71.1 | 48.8 | 8.9 | 8.9 | 6.81 | 6.67 |
| downtown-crowd-20 | 94.2 | 87.7 | 50 | 38.9 | 9.6 | 9.7 | 7.1 | 6.98 |
| downtown-crowd-40 | 94.7 | 86.2 | 70.4 | 46.7 | 9.7 | 9.8 | 7.1 | 7.01 |
| fire-ak | 95.8 | 88.9 | 61.3 | 52.7 | 9.4 | 9.5 | 6.93 | 6.86 |
| grenades | 105.3 | 98.6 | 70.4 | 47.9 | 8.6 | 8.6 | 6.13 | 6.03 |
| awp-scope | 120.7 | 126.8 | 70.1 | 89.1 | 7.3 | 7 | 4.88 | 4.84 |
| reload-switch | 104 | 105.6 | 70.2 | 69.3 | 8.8 | 8.6 | 6.8 | 6.64 |
| inventory | 137.8 | 135.2 | 71.4 | 72.7 | 6.4 | 6.4 | 5.18 | 5.04 |
| tactical-map | 137.5 | 130.1 | 79.3 | 73.8 | 6.5 | 6.7 | 5.17 | 5.08 |
| water-entry | 179.8 | 162.8 | 109.5 | 83.6 | 4.3 | 4.6 | 5.05 | 4.95 |
| swim | 200.7 | 175.8 | 124.4 | 81.3 | 4.2 | 4.5 | 3.47 | 3.37 |
| zipline | 129.5 | 128 | 82.6 | 76 | 4.5 | 4.9 | 7.59 | 7.41 |
| drive | 122.1 | 110.2 | 67.1 | 33.1 | 6.7 | 6.9 | 5.11 | 4.98 |
| route-downtown-shopping | 108 | 116.6 | 49.7 | 66.6 | 7.4 | 7.2 | 7.35 | 6.21 |
| route-shopping-military | 130.2 | 137.8 | 53.5 | 64.4 | 6.1 | 5.9 | 5.37 | 5.11 |
| route-into-mall | 134.2 | 136.6 | 87.3 | 84.9 | 5.6 | 5.6 | 6.82 | 6.33 |
| route-downtown-crossroads | 117.3 | 117 | 64.4 | 57.5 | 6.2 | 6.4 | 8.12 | 7.8 |
| route-crossroads-millhaven | 111.1 | 115.2 | 53.9 | 58.7 | 6.7 | 6.6 | 8.22 | 7.77 |
| route-millhaven-northstar | 112.5 | 116 | 67.4 | 70.6 | 6.3 | 6.5 | 8.08 | 7.58 |
| route-forest | 114.3 | 114.6 | 62 | 53.4 | 5.5 | 5.7 | 8.8 | 8.2 |
| route-into-superstore | 160.5 | 155.7 | 100.2 | 82.2 | 5.2 | 5.4 | 5.58 | 5.24 |
| route-mine | 246.5 | 243.6 | 85 | 94.3 | 2.1 | 2.2 | 3.75 | 3.74 |

## 5. Heatmaps (A-J by 1-10, the tactical map's grid)

The world alone at each cell's own spot (or the sea, marked ~), uncapped: what the renderer can do there, without players, weapon or HUD. Frames a second.

**Intel UHD, before** (🟩 72 and over, 🟨 60, 🟧 48, 🟥 under 48):

| | A | B | C | D | E | F | G | H | I | J |
|---|---|---|---|---|---|---|---|---|---|---|
| **1** | 🟩 111 | 🟨 61 | 🟨 64 | 🟩 86 | 🟩 94 | 🟩 91 | 🟨 61 | 🟩 77 | 🟨 60 | 🟨 61 |
| **2** | 🟩 92 | 🟩 74 | 🟩 74 | 🟧 54 | 🟧 55 | 🟧 57 | 🟧 55 | 🟩 72 | 🟩 93 | 🟨 62 |
| **3** | 🟩 128 | 🟧 54 | 🟨 62 | 🟧 55 | 🟧 54 | 🟧 58 | 🟨 70 | 🟧 58 | 🟧 55 | 🟨 66 |
| **4** | 🟧 59 | 🟧 51 | 🟧 58 | 🟨 60 | 🟨 68 | 🟨 63 | 🟩 72 | 🟨 67 | 🟧 55 | 🟩 83 |
| **5** | 🟨 65 | 🟨 71 | 🟧 56 | 🟧 55 | 🟧 57 | 🟩 73 | 🟨 60 | 🟨 66 | 🟨 64 | 🟨 65 |
| **6** | 🟨 61 | 🟧 58 | 🟥 47 | 🟥 45 | 🟧 59 | 🟥 47 | 🟨 66 | 🟧 56 | 🟧 58 | 🟩 81 |
| **7** | 🟨 68 | 🟧 55 | 🟧 56 | 🟧 51 | 🟧 51 | 🟨 62 | 🟧 58 | 🟧 48 | 🟩 80 | 🟨 65 |
| **8** | 🟩 100 | 🟧 54 | 🟧 55 | 🟨 62 | 🟨 70 | 🟩 116 | 🟩 72 | 🟩 88 | 🟨 69 | 🟨 63 |
| **9** | 🟩 132 | 🟩 94 | 🟩 115 | 🟨 70 | 🟨 61 | 🟩 83 | 🟧 59 | 🟨 70 | 🟩 90 | 🟩 125 |
| **10** | 🟩 192~ | 🟩 143~ | 🟩 90 | 🟨 62 | 🟨 60 | 🟩 78 | 🟧 59 | 🟨 68 | 🟨 67 | 🟩 132 |

**Intel UHD, after:**

| | A | B | C | D | E | F | G | H | I | J |
|---|---|---|---|---|---|---|---|---|---|---|
| **1** | 🟩 119 | 🟨 64 | 🟨 66 | 🟩 88 | 🟩 96 | 🟩 92 | 🟨 66 | 🟩 85 | 🟨 69 | 🟨 71 |
| **2** | 🟩 93 | 🟩 74 | 🟩 74 | 🟨 62 | 🟨 62 | 🟨 68 | 🟨 64 | 🟩 72 | 🟩 95 | 🟨 62 |
| **3** | 🟩 128 | 🟨 63 | 🟨 69 | 🟨 64 | 🟧 59 | 🟨 68 | 🟩 72 | 🟨 67 | 🟨 63 | 🟨 71 |
| **4** | 🟨 65 | 🟧 55 | 🟨 61 | 🟨 63 | 🟨 71 | 🟨 64 | 🟩 74 | 🟨 65 | 🟧 59 | 🟩 73 |
| **5** | 🟨 65 | 🟨 67 | 🟧 53 | 🟧 55 | 🟧 57 | 🟨 68 | 🟨 60 | 🟨 64 | 🟨 68 | 🟨 67 |
| **6** | 🟨 69 | 🟨 65 | 🟧 58 | 🟧 55 | 🟨 67 | 🟧 58 | 🟩 72 | 🟨 61 | 🟨 60 | 🟩 83 |
| **7** | 🟨 70 | 🟨 60 | 🟨 64 | 🟧 53 | 🟧 55 | 🟨 62 | 🟧 57 | 🟧 52 | 🟩 78 | 🟨 67 |
| **8** | 🟩 101 | 🟨 66 | 🟨 63 | 🟨 68 | 🟩 72 | 🟩 118 | 🟩 74 | 🟩 90 | 🟩 72 | 🟨 68 |
| **9** | 🟩 137 | 🟩 110 | 🟩 118 | 🟨 71 | 🟨 62 | 🟩 83 | 🟨 61 | 🟩 74 | 🟩 90 | 🟩 125 |
| **10** | 🟩 185~ | 🟩 175~ | 🟩 89 | 🟨 65 | 🟨 63 | 🟩 83 | 🟨 63 | 🟨 68 | 🟩 72 | 🟩 133 |

Median 63.3 -> 67.6 fps; slowest cell 44.6 -> 51.8; cells at 60 fps or over 63 -> 85 of 100; under 48: 3 -> 0. GPU time saved: 0.82 ms a cell on average, 3 to 4 ms in the forest cells (C6, D6, F6, B8). This is the world alone and uncapped: the real client adds players, the weapon and the HUD, and the display shows it in its own steps (section 3.4), which is why section 4.1's numbers are lower.

**RTX 2050, before** (🟩 200 and over, 🟨 144, 🟧 100, 🟥 under 100):

| | A | B | C | D | E | F | G | H | I | J |
|---|---|---|---|---|---|---|---|---|---|---|
| **1** | 🟩 261 | 🟨 178 | 🟨 163 | 🟩 276 | 🟩 306 | 🟩 265 | 🟨 183 | 🟩 263 | 🟨 144 | 🟨 174 |
| **2** | 🟩 265 | 🟨 192 | 🟨 168 | 🟨 153 | 🟨 164 | 🟨 171 | 🟨 154 | 🟩 258 | 🟩 240 | 🟨 181 |
| **3** | 🟩 272 | 🟨 167 | 🟨 190 | 🟨 163 | 🟧 141 | 🟨 170 | 🟩 203 | 🟨 162 | 🟨 161 | 🟨 156 |
| **4** | 🟩 230 | 🟨 162 | 🟨 171 | 🟩 219 | 🟨 163 | 🟨 169 | 🟨 184 | 🟩 215 | 🟨 164 | 🟩 219 |
| **5** | 🟩 200 | 🟩 246 | 🟨 159 | 🟨 161 | 🟨 152 | 🟨 192 | 🟨 156 | 🟨 167 | 🟨 170 | 🟨 179 |
| **6** | 🟨 174 | 🟨 148 | 🟨 158 | 🟨 145 | 🟩 215 | 🟨 162 | 🟨 198 | 🟨 178 | 🟨 181 | 🟩 219 |
| **7** | 🟨 169 | 🟨 159 | 🟨 181 | 🟧 140 | 🟨 154 | 🟩 211 | 🟨 150 | 🟨 155 | 🟩 215 | 🟨 177 |
| **8** | 🟩 309 | 🟨 160 | 🟨 170 | 🟨 189 | 🟩 248 | 🟩 274 | 🟩 210 | 🟩 229 | 🟩 202 | 🟧 140 |
| **9** | 🟩 311 | 🟩 279 | 🟩 258 | 🟩 216 | 🟨 156 | 🟩 225 | 🟨 164 | 🟨 192 | 🟩 226 | 🟩 340 |
| **10** | 🟩 379~ | 🟩 334~ | 🟩 296 | 🟨 180 | 🟨 180 | 🟩 248 | 🟨 162 | 🟨 181 | 🟩 200 | 🟩 336 |

**RTX 2050, after:**

| | A | B | C | D | E | F | G | H | I | J |
|---|---|---|---|---|---|---|---|---|---|---|
| **1** | 🟩 282 | 🟨 173 | 🟨 185 | 🟩 283 | 🟩 304 | 🟩 307 | 🟨 148 | 🟩 273 | 🟨 162 | 🟩 215 |
| **2** | 🟩 283 | 🟩 210 | 🟨 176 | 🟨 170 | 🟨 169 | 🟩 246 | 🟨 171 | 🟩 270 | 🟩 258 | 🟨 145 |
| **3** | 🟩 279 | 🟨 174 | 🟩 206 | 🟨 185 | 🟧 142 | 🟨 189 | 🟩 202 | 🟨 155 | 🟨 175 | 🟨 171 |
| **4** | 🟩 225 | 🟨 175 | 🟨 182 | 🟩 220 | 🟨 172 | 🟨 195 | 🟨 199 | 🟩 205 | 🟨 166 | 🟩 224 |
| **5** | 🟩 218 | 🟩 237 | 🟨 161 | 🟨 157 | 🟨 158 | 🟩 225 | 🟨 162 | 🟨 183 | 🟨 166 | 🟨 179 |
| **6** | 🟨 184 | 🟨 169 | 🟨 165 | 🟨 168 | 🟩 225 | 🟨 161 | 🟨 188 | 🟨 164 | 🟨 173 | 🟩 228 |
| **7** | 🟨 169 | 🟨 159 | 🟨 192 | 🟨 158 | 🟨 152 | 🟩 216 | 🟨 158 | 🟨 164 | 🟩 212 | 🟨 199 |
| **8** | 🟩 315 | 🟨 175 | 🟨 182 | 🟨 193 | 🟩 248 | 🟩 253 | 🟩 218 | 🟩 232 | 🟩 204 | 🟨 152 |
| **9** | 🟩 319 | 🟩 272 | 🟩 272 | 🟩 238 | 🟨 162 | 🟩 225 | 🟨 171 | 🟩 208 | 🟩 221 | 🟩 316 |
| **10** | 🟩 341~ | 🟩 339~ | 🟩 302 | 🟨 171 | 🟨 178 | 🟩 242 | 🟨 187 | 🟨 172 | 🟩 202 | 🟩 310 |

Median 180.7 -> 190.5 fps, slowest cell 140.1 -> 142.2; GPU time 6.38 -> 6.11 ms (median). Both halves are from one page with the vertex rule switched (how main draws, then how this branch draws), four minutes apart; the sweep of main at midnight is from another page load, hours earlier, so it is kept in the data folder and not set against this one. The world alone is over 144 fps nearly everywhere on this GPU; what the real client adds (section 3.5) is what takes it under.

## 6. Coverage

- **World sweep, 307 views a GPU, before and after:** all 29 named locations (centre, densest block, edge), 38 rooms and interiors, the 100 grid cells, 62 sites (roads, bridges, rivers, shores, the motel, power and rail yards, the cenote), the 6 mine tunnels, 14 routes in the air (the plane's two lines, the canopy at 250 m and 60 m over six places).
- **Real client, 190 rows a GPU** (the RTX's clean before/after pair: 114 of them, without the cosmetics and first-person sets): warm-up; the plane with 100 aboard; the canopy and the dive; a look, a run and a fast turn at each of the 29 locations; crowds of 1, 10, 25, 50 and 98 in five kits (and each kit's first three seconds); seven guns in the hands with and without skins; Downtown with 5 to 40 players, firing, grenades, the AWP scope, reloads; the inventory and the tactical map; water entry and swimming; the zip line; driving; nine routes at speed (town to town, into the mall and the Superstore, the forest, the mine); the four control places.
- **Shared control places** (both GPUs, a minute each): Crossroads, the Central Hospital's densest block, Pine Ridge's densest stand, the Superstore's floor.
- **Not covered:** see section 15.

## 7. GPU and CPU: what a frame is made of

| Tier | Places | Draws a frame (median / most) | Materials (median / most) | Shader programs (median / most) | Geometries (median) | Materials that look the same as another (median) |
|---|---:|---:|---:|---:|---:|---:|
| low | 29 | 319 / 467 | 234 / 329 | 119 / 145 | 306 | 16 % |
| standard | 29 | 312 / 460 | 216 / 307 | 112 / 142 | 294 | 15 % |

(Counted headless in the real client at each location; the counts do not depend on the GPU.)

- Nearly every draw has its own material and its own geometry: 0.72 materials a draw. three.js works out and sends a material's uniforms again at every change of material, which is why its `setProgram` is 30 to 36 % of a frame's script (CPU profiles of the real client: rendering 59 to 68 %, of that `setProgram` half; the island's selection 6 to 11 %; the characters 11 % with 16 in view; the first-person weapon 8 %).
- Textures on the GPU after the whole plan: 1,759 (Intel, Low) and 1,764 (RTX); shader programs 461 and 483. The script heap: 1.1 to 1.2 GB on the Intel page (Low), 1.4 to 1.7 GB on the RTX page (High), level over an hour (section 12).
- **What a draw costs.** Over the 190 rows the time inside three's `render` fits a straight line: 1.5 ms plus 9.4 µs a draw on the RTX page (R² 0.93), 1.3 ms plus 11.2 µs a draw on the Intel page (R² 0.81). A town's 400 to 450 draws are 5 to 6 ms of script before the client has done anything of its own: on the Intel that hides behind a 15 ms GPU frame, on the RTX it is most of the 6.9 ms that 144 fps allows.

## 8. LOD, culling and visibility

- Counted, not changed. Island parts are frustum-culled per cell or per instanced model; the interior of a building is drawn at its near LOD only; doors, panes and linings follow their building's LOD (#545); the mine draws 27 to 68 calls. No place was found drawing what it cannot show: the costliest views are the ones with the most in sight (Northstar from its edge, the canopy at 60 m over a town).
- The far LOD of a model placed more than 32 times is instanced, not batched, by design (a BatchedMesh draws every instance's triangles); nothing to gain there was measured.
- Pine's middle LOD is 2.4 times the other species' (1,652 triangles, per-face normals, 15 % duplicate vertices). With the geometry shader gone the pine forest gained more than any other place; welding its duplicates is a small further step that changes no pixel, left for a pass with the art pipeline.

## 9. Cosmetics

The 2026-12-05 audit stands: **once loaded, cosmetics cost nothing measurable**, and tonight's larger crowds agree.

Frames a second (script ms a frame) by how many players are in view and what they wear, after the fixes. Intel:

| Players in view | default | plain-skin | lod-skin | mixed | full | worst frame when a mixed crowd first appears (p99 ms) |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 52.2 (6) | 50.2 (6.1) | 50.3 (6.1) | 51.4 (6) | 50.8 (6.2) | 35 |
| 10 | 44.8 (8.9) | 45.1 (8.3) | 45.7 (9.1) | 43.6 (8.8) | 46.3 (9.9) | 174 |
| 25 | 42.5 (10.9) | 43.8 (9.8) | 44.9 (11.7) | 43.4 (10.5) | 44.8 (11.7) | 111 |
| 50 | 42.2 (11) | 43.4 (10.7) | 44.6 (12.4) | 43.3 (11.8) | 44.9 (12) | 125 |
| 98 | 41.3 (11.2) | 43.1 (10.9) | 44.5 (12.4) | 43.4 (11.7) | 45.1 (12) | 118 |

RTX (from the first after-run, whose page was about 5 % slow in script: section 1, point 4):

| Players in view | default | plain-skin | lod-skin | mixed | full | worst frame when a mixed crowd first appears (p99 ms) |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 160.6 (5.4) | 157.4 (5.5) | 157.4 (5.5) | 160.2 (5.4) | 154.8 (5.7) | 10 |
| 10 | 113.6 (7.9) | 113.5 (7.7) | 110.7 (8) | 90.5 (9.2) | 110.6 (7.9) | 109 |
| 25 | 97 (9.1) | 102.3 (8.7) | 96.8 (9.3) | 101.9 (8.8) | 96.5 (9.3) | 35 |
| 50 | 98 (9.3) | 99.2 (9.1) | 87.9 (10.3) | 92.1 (9.7) | 88.4 (10) | 30 |
| 98 | 93.1 (9.8) | 97.5 (9.4) | 89.7 (10.2) | 93.8 (9.8) | 93.2 (9.8) | 29 |

- From 25 players on the cost is flat: at most 16 full bodies are drawn, the rest are stand-ins.
- A crowd in skins is not slower than one in the default kit (one outfit mesh replaces several base meshes: fewer draws).
- First person, seven guns with and without a skin: no difference on either GPU.

**Assets** (`claude/final-performance-audit/cosmetic-assets.md`, every shipped file): 15 character skins, 7 with three LOD levels (95 to 117 thousand triangles in the file, 30 to 37 thousand drawn up close, 3 thousand from 30 m) and 8 without (28 to 44 thousand at every distance: `azrael_death_stalker`, `desert_raider`, `neon_maverick`, `sakura_rogue`, `shadow_operator`, `the_enforcer`, `whiskey_rose`, `woodland_ghillie`). A skin's textures are three 2048 squares, 28 MB unpacked (prepared at 1024 on the low and balanced tiers since 12-05). First-person guns are 76 to 124 thousand triangles in 14 to 26 draws; `m4a1-authored.glb` carries one 4096 texture.

**Budget, new** (`src/lib/fps/cosmetic-budget.ts`, held by `tests/cosmetic-budget.test.ts` over every shipped file):

| Kind | Limit |
|---|---|
| Character skin | 37,000 triangles up close (22,000 without LODs); with LODs at most 13,000 by 8 m, 7,000 by 30 m, 3,000 by 125 m; 78 bones; 4 influences; textures 28 MB, none over 2048 |
| Base character | 19,500 triangles, 3 draws, 70 bones |
| First-person gun | 125,000 triangles, 26 draws, 68 bones, textures to 2048 |
| World gun | 15,000 triangles, 14 draws, textures to 512 |
| Canopy / worn gear | 3,700 triangles, 3 draws / 45,000 triangles, 11 draws |
| Weapon skin | 3 textures; 2048 high, 1024 medium, 512 low and in the world |

The test fails when a new asset is over, and names the ones over today (the 8 skins without LODs; the M4's 4096 texture) so that they are a list to shorten, not a surprise.

**Recommended, not done** (art pipeline, owner's decision): LODs for the 8 older skins (`art/blender/skins/skin_lods.mjs` makes them); 1024 textures shipped for the low tier instead of resized in the browser; the M4's 4096 texture at 2048.

## 10. TanStack Start, React and the frontend

Installed: `@tanstack/react-start` 1.168.60, `@tanstack/react-router` 1.170.41, `@tanstack/react-query` 5, React 19.2, Vite 8. References read against the code: the Start execution-model and selective-SSR guides, the Router code-splitting guide, `react.dev` on `memo`.

- **The engine does not go through React.** The arena hands the HUD one snapshot at most every 66 ms (`br-arena.ts`, `now - lastHud > 66`); positions, the camera, the mouse and network snapshots never reach React.
- **React's cost in a match, measured** (profiling build, RTX page): 14 to 19 commits a second (the HUD's 15 Hz) taking 2.0 to 2.8 ms of every second of play in all, which is 0.2 to 0.3 % of the time; the longest single commit was 0.4 ms. Measured with 5 to 40 players in Downtown, firing, grenades, the scope and reloads. With the inventory open: 4.7 ms a second, longest commit 0.9 ms; with the tactical map open: 3.1 ms a second, longest 0.5 ms. Nothing here is worth a `memo` or a restructuring: there is no cost to remove.
- **Nothing else runs.** No query, no realtime subscription and no route loader runs during a match; the router warms other pages only outside matches (`warm-policy.ts`, tested); the match route is its own chunk; the site header is not mounted. All as the 11-13 and 11-30 clean-ups left it.
- **Main thread.** Long tasks in steady play: none at most places (the tables' 1 % lows are the pacer's beats). The ones seen are first sights: a skin, a program, a location's models.
- No framework change is proposed. SSR, SEO and authentication are untouched.

## 11. Collision and interiors

Nothing changed. Cost of the local player's movement at the densest collision spots of the places named in the brief (`scripts/br/map-audit`, the published island):

| Place (densest model) | Movement a frame | A reconciliation (12 inputs replayed) |
|---|---:|---:|
| Open country | 9 µs | 79 µs |
| Skyline Residences (concierge desk, kitchens) | 35 to 44 µs | 355 to 390 µs |
| Downtown towers (condo and office floors) | 25 to 38 µs | 308 to 487 µs |
| Northfield (furnished houses) | 24 µs | 234 µs |
| Island Superstore (pallets) | 20 µs | 189 µs |
| Central Hospital's neighbourhood | 9 to 14 µs | 92 to 112 µs |
| Blackwater Prison | 5 to 13 µs | 43 to 125 µs |
| East Works | 12 µs | 120 µs |

Under half a percent of a frame everywhere: collision is not what a player sees as a frame-rate drop indoors. Smoothness against walls was swept on 11-27, 11-29/30 and 12-04 and was not repeated.

## 12. Long sessions and leaks

**RTX 2050, 60 minutes, this branch, 144 Hz, nothing else running** (`rtx-session-60min.csv`). 23 laps of the island's 29 locations: a jump to each, a look round (3 s measured), a crowd of 16 in a different kit at every fourth. The sound ran for the first half; from minute 31 the AudioContext was suspended, the condition of finding 2.

| Minute | FPS | Script ms | of it update / render | GPU ms | Script heap MB | Textures | Geometries | Programs |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 4 | 130 | 5.9 | 2.5 / 3.7 | 6.09 | 1,401 | 1,576 | 3,637 | 473 |
| 15 | 141 | 5.4 | 1.5 / 3.8 | 6.13 | 1,539 | 1,630 | 3,745 | 476 |
| 31 | 131 | 5.9 | 1.5 / 4.1 | 6.37 | 1,539 | 1,632 | 3,748 | 476 |
| 44 | 134 | 5.7 | 1.5 / 4.2 | 6.76 | 1,506 | 1,632 | 3,809 | 476 |
| 60 | 137 | 5.5 | 1.5 / 4.0 | 6.80 | 1,386 | 1,638 | 3,802 | 476 |

(The medians of one lap each; every lap is in the file.)

- **No slowdown.** Every lap from the third on ran at 131 to 141 fps, and the script took 5.3 to 5.9 ms throughout: 5.59 on average with the sound running, 5.58 with it suspended.
- **No leak.** Textures 1,611 to 1,638 and shader programs 476 from the second lap to the last. The script heap moved between 1.38 and 1.68 GB with the garbage collector: 1.40 GB at minute 4, 1.39 at minute 60. Geometries stepped once, by about 65 between minutes 31 and 36, and stayed at 3,800 to 3,817 for the 25 minutes after: something loaded once, not something growing (not traced to what).
- **One change in the hour, and I read it as the laptop, not the game.** Around minute 17 to 20 the GPU's time at light locations went from 4 to 5 ms to 6.8 ms, which is one refresh of the display, with their frame rate unchanged at 144; the places the GPU limits lost 3 to 6 % (Murder Cabins 107 -> 100 fps with its GPU time 8.4 -> 8.7 ms, Riverside Park 132 -> 126; Pine Ridge unchanged at 131), and three's `render` went from 3.7 to 4.0 ms. The script's own update did not move, draws did not move, and nothing kept growing after that step: the last ten laps are level. That is the pattern of a GPU and CPU settling to a lower clock once warm. It was not isolated further.
- **Frames over 33 ms**: 22 to 64 a lap, at arrivals (the session jumps to a place and measures at once, while its models and textures come in). No trend.
- **Leaving the match after the hour**, on the hardware: the page's own count of what it had asked the GPU to hold went from 1,620 textures to 91 and from 23,882 buffers to 447, the rest going with the WebGL context, which the arena gives up on purpose; no canvas left; the AudioContext closed.

**Intel UHD: no hour.** To get a page that had had no click or key (Chrome carries one over to the next page in the same tab) I opened a new tab and closed the old one; the extension's tab group went with it, and the window Chrome then opened for the new group came up behind the other windows. Chrome draws a hidden window once a second, slows its timers and puts its tab to sleep, and nothing I can reach brings a window forward: that takes a click on the laptop. A try on the lab's uncapped clock in the hidden window got through one lap in three minutes and a quarter of the next in seven, and was stopped. What the Intel has instead: its two 26-minute plans (190 rows each, before and after) ended at 1,759 textures, 4,570 geometries and 461 programs with the script heap at 1.1 to 1.2 GB, and the control places, measured in the last minutes of each plan, ran faster than the same places twenty minutes earlier, not slower (Crossroads 45 to 49 fps against 36, with fewer players about). That is not an hour. A full hour is one click away: bring Chrome to the front and ask.

The two sessions were first started together and stopped after four minutes: side by side the RTX page's script took 16 ms a frame where it takes 5 to 6 alone, and the Intel's rose from 8.8 to 10.3.

**Leaving a match, object by object** (headless, the arena disposed after play): geometries 787 -> 14, textures 580 -> 17, programs 377 -> 6, the WebGL context lost on purpose, both canvases gone, no animation frame running, the AudioContext closed, the worker ended, the resize observer disconnected. One listener of the game's was left (this branch's own, on the renderer's canvas); it is now removed too.

## 13. Multiplayer density

- The plane with 100 aboard, the canopy and the dive: section 4.4.
- Downtown with 5, 10, 20 and 40 players and a firefight: flat from 20 on (16 full bodies), script 8.6 to 10.3 ms on the Intel page (39 to 37 fps) and 8.1 to 9.8 ms on the RTX page (103 to 86 fps, uncapped); firing an AK into the crowd is the same frame as watching it.
- 98 players in view: section 9.
- Spectating was not measured (section 15). Server authority, visibility and update rates were not touched.

## 14. 1v1 and 5v5

No shared code changed: every changed file is under `src/lib/fps/br/` or is new. 1v1 and 5v5 have no flat varyings (the test scans every source file) and do not write the audio listener each frame. Their suites: in CI the `fps-` family fails only the 10 tests it fails on main (`fps-match-result` 9, `fps-bomb-scoreboard` 1: result-screen tests in files this branch does not touch); the sandbox run of the family agrees (1,184 pass, the same 10 fail).

## 15. Not measured, and limits

- A real match on the live server: network jitter, the room's real snapshots, another player's machine.
- The Balanced tier (no such GPU here), other browsers, macOS.
- Native resolution on the Intel (the low tier renders at 0.83 of the CSS size by design) and memory pressure from other programs.
- Cold cache against warm: every run after the first was warm.
- Spectator mode; smoke-heavy fights beyond the grenades scenario; several moving vehicles at once.
- An hour on the Intel (section 12; run later the same day: `claude/remaining-work-2026-12-07.md`), and entering and leaving several matches in one page: the lab runs one match a page, and leaving was checked once per page (section 12).
- GPU memory in megabytes (a page cannot read it): counts of textures, geometries and programs instead.
- The lab's window was half the screen on each side, so the browser composited half of what a fullscreen match does.
- Single runs. Where a row moved by a few percent without a reason, it is noise (East Works read 1 to 2 ms worse after; switched back and forth in one page it is 9.4 against 9.7 ms, better).

## 16. Pull requests, tests, data

- **#547** `perf/final-audit-2026-12-07`: the three fixes, the cosmetic budget, the lab, this report and its data. Not merged.
- **#546** `fix/br-flicker-leftovers`: the rail fences (the flicker list's "your call"), `claude/rail-fences-2026-12-07.md`. Not merged.
- **Tests.** New: `br-provoking-vertex` (8), `br-audio-schedule` (7), `br-loot-gun-pool` (1), `cosmetic-budget` (7). All 23 pass. **CI on this pull request** (`full-release`, once the one-line lint fix was in): Lint passed; the type check of the site and the match Workers passed; the unit suite ran 4,292 tests, 4,274 passed and 18 failed; the SQL integration suite and the site build come after the unit suite in that workflow and did not run. **The 18 failures are main's own**: the same 18 fail on #546, a branch that shares nothing with this one but main (`fps-match-result` 9, `br-bulletproof` 3, `br-furnish`, `br-building-movement`, `br-admission`, `fps-bomb-scoreboard`, `guide-removals`, `layout-stability`). None is in a file either branch touches, and I left them alone: they want the owner's eye, `br-bulletproof` first (its message asks for the collision fill to be rebuilt for the current models). Since 760db498 (2026-12-06) the workflow had stopped at Lint on every pull request, so CI had not been showing them.
- **Data** (`claude/final-performance-audit/`): the Intel before/after table (190 rows), the RTX's clean before and after runs (114 rows each) and its first after-run (190), the 144 Hz run, the world sweeps and the RTX grid's one-page A/B, the first runs that were set aside (Intel with the sound not started, RTX disturbed), the A/B, audio, MSAA and React measurements, the 60-minute session, the census, the collision costs, the cosmetic asset tables. `README.md` there says what each file is.
- **To repeat:** `scripts/br/perf-lab/lab.md`.
- The throwaway branch `bench/edge-hold-2026-12-06` holds only test bundles and can be deleted. The raw runs are in the browsers' `localStorage` for pvpspinarena.com under keys starting `audit:`: in Chrome 0.8 MB from tonight and 2.1 MB left by earlier audits (the site's own data there is 0.5 MB, and 1.7 MB of the browser's limit is free), in the Claude browser 1 MB. They can be cleared; I did not delete them.
