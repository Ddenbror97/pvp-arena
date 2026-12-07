# Data of the final performance audit (2026-12-07)

The report is `../final-performance-audit-2026-12-07.md`. Every file here left a lab page as text; the tables were checked against
their column sums. Lab: `scripts/br/perf-lab/lab.md`. "Before" is main e89f1e24, "after" is this branch.

| File | What |
|---|---|
| `intel-game-low-before-after.csv` | Intel UHD, real client, Low, 1280 x 720, 144 Hz: 190 rows, before (B) and after (A) side by side |
| `intel-game-low-first-run-sound-not-started.csv` | The first Intel baseline, set aside: the sound had not started and the page slowed as it ran (finding 2) |
| `intel-controls-uncapped-after.csv` | Intel, the four control places uncapped: a frame is the script's time plus the GPU's |
| `intel-session-60min.csv`, `intel-session-60min-counters.csv` | Intel, the hour that was missing (2026-12-07, later): 23 laps of 29 places; textures, geometries, programs and heap at each lap |
| `intel-skin-first-sight-gl-time.csv` | Intel: the slow frames while a crowd in mixed skins appears, and how little of them is spent inside WebGL calls |
| `draws-after-empty-pools.csv` | Draws a frame before and after empty pools and empty batches stopped being drawn |
| `intel-world-low-720-base.txt`, `-after.txt` | Intel, the world alone, 307 views: before and after (the heatmaps) |
| `intel-ab-provoking.csv` | Intel, one page, the first-vertex rule switched back and forth |
| `intel-audio-listener-fix.csv` | Intel, the page that had slowed down: schedules cleared before each write |
| `rtx-game-std-1080-before.csv`, `-after.csv` | RTX 2050, real client, High, 1920 x 1080, uncapped: the clean pair, 114 rows each |
| `rtx-game-std-1080-after-first-run-slow-page.csv` | The first after-run (190 rows): its page still held the page before it, script 5 % slow. Cosmetics and first-person rows come from here |
| `rtx-game-std-1080-first-run-disturbed.csv` | The first RTX baseline, set aside: the Intel page was being worked on beside it |
| `rtx-controls-base.csv`, `rtx-controls-after.csv` | RTX, the four control places, uncapped, before and after |
| `rtx-game-std-1080-display-after.csv` | RTX at the display's 144 Hz, after: per location, and the control places |
| `rtx-ab-and-view-distance.csv` | RTX, one page: the rule switched back and forth; view distance 1300 / 1800 / 2400 m |
| `rtx-world-std-1080-ab-last.txt`, `-ab-first.txt` | RTX, the world alone, 100 grid cells and 29 centres, one page: how main draws, how this branch draws (the heatmaps) |
| `rtx-world-std-1080-base.txt` | RTX, the world alone, 307 views, main, at midnight |
| `rtx-msaa-variants.csv` | RTX, eight views with 4x MSAA, 2x and none |
| `rtx-react.csv` | RTX, React's commits and time in a match (profiling build) |
| `rtx-session-60min.csv` | RTX, 60 minutes at 144 Hz, a row a lap; the sound suspended for the second half; leaving the match at the end |
| `census-low.csv`, `census-standard.csv` | Draws, materials, programs and geometries a frame at each location (headless) |
| `collision-cost.txt` | The cost of movement and reconciliation at the densest collision spots |
| `cosmetic-assets.md` | Every shipped skin, gun and worn item: triangles, draws, bones, textures |
