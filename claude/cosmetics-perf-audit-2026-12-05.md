# Cosmetics performance audit — 2026-12-05

Weapon skins, character skins and the animated backpack skins, measured in the battle royale on
the owner's laptop with two GPUs. Raw data: `claude/cosmetics-perf-audit/` (one CSV per run,
the skin micro-benchmark, `compare.py`). Fixes: branch `fix/cosmetics-perf-2026-12-05`.

## Setup

| | Environment A | Environment B |
|---|---|---|
| Browser | Claude desktop app's built-in browser | Google Chrome |
| GPU (WebGL `UNMASKED_RENDERER`, checked before every run) | ANGLE (NVIDIA GeForce RTX 2050 Direct3D11) | ANGLE (Intel UHD Graphics 0x46A3 Direct3D11) |
| Game tier chosen (quality-tier.ts) | standard (high) | low (performance) |
| Render size | 1536 × 730 (forced: `__labSize`), DPR 1.25 | same |

The perf lab (`scripts/br/perf-lab`, branch `perf/cosmetics-lab-2026-12-05`, bundle built with
`LAB_CDN=1`) runs the real client (br-arena.ts) against a match simulated in the page, on
https://pvpspinarena.com/robots.txt (production assets, no content policy). Only one browser ran
at a time; the other was parked on a static page. Every frame is timed; GPU time comes from
timer queries; long tasks from the Long Tasks API.

Scenarios (downtown, on the ground, a crowd of other players in front of you, the camera sweeping):

- **A baseline** `cos-*-none` · **B weapon skins** `cos-*-weapon` (every gun and Karambit skinned)
- **C character skins** `cos-*-character` (12 skins spread over the crowd, yours The Champion)
- **D backpack skins** `cos-*-backpack` (the three animated skins on level 1–3 packs)
- **E combined** `cos-*-combined` · each at crowds of 10 / 25 / 40, plus `cos-first-*` (the
  first 3 s after a set first comes into view: loading, uploads, shader links)
- **F stress** `cos-long-40-0…5` (40 players, combined, 3 minutes in 30 s parts)
- **G repeated switching** `cos-switch-25` (every 400 ms every player in a 25-crowd switches
  to the next set, 20 s), then `cos-after-switch-25` (settled: anything left behind?)

Not measurable from a page, so not reported: CPU / GPU utilisation percentages, VRAM use, GC
pause counts. Reported instead: script ms and GPU ms per frame, texture and geometry counts,
upload MB/s, JS heap min/max.

## A. Overall comparison (before the fixes)

Steady state (models already loaded), fps / 1 % low:

| Crowd | Set | Intel UHD (Chrome) | RTX 2050 (Claude browser) |
|---|---|---|---|
| 25 | none | 28.0 / 19.1 | 104.7 / 71.2 |
| 25 | weapon | 28.8 / 20.6 | 106.6 / 71.4 |
| 25 | character | 28.4 / 20.5 | 102.8 / 50.0 |
| 25 | backpack | 27.8 / 20.6 | 105.4 / 71.4 |
| 25 | combined | 27.6 / 20.5 | 101.6 / 52.0 |
| 40 | combined | 28.8 / 17.0 | 99.0 / 50.0 |

When the cosmetics are already loaded, **they cost nothing measurable** on either GPU. Draw
calls go down with character skins (one outfit mesh replaces several base meshes: 504 → 474),
triangles change by under 3 %, and GPU time per frame is unchanged (Intel ~17–19 ms, RTX ~6.2 ms).

**The cost is all in hitches:** the frames where a cosmetic is first loaded, or loaded again.

| First sight (3 s) | Intel worst frame | Intel long tasks | RTX worst frame | RTX long tasks |
|---|---|---|---|---|
| weapon skins | 49 ms | none | 21 ms | none |
| character skins | **556 ms** | 6, 1241 ms | **465 ms** | 9, 1188 ms |
| backpack skins | 56 ms | 1, 58 ms | 63 ms | 1, 58 ms |
| combined | **535 ms** | 5, 765 ms | **313 ms** | 3, 388 ms |
| G: switching (20 s) | **326 ms**, avg 21 fps | 22, 1695 ms | **313 ms**, avg 23 fps | 16, 1225 ms |

## B. Breakdown: where a character skin's first frame goes

Skin micro-benchmark (`skin-microbench.js`: three r186 as the game, the same files, timed with
a GPU sync after each step):

| Step, one skin (e.g. The Champion, 107 k tris, 3.0 MB) | Intel UHD | RTX 2050 |
|---|---|---|
| GLB parse (meshopt, WebP decode off-thread) | 61–67 ms, async (≤9 ms blocking) | 56–58 ms, async |
| Upload 2048² base colour (+ mipmaps) | **30–47 ms** | **52–69 ms** |
| Upload 1024² / 512² | 14–15 / 5–6 ms | 18–25 / 6–9 ms |
| Same 2048² resized to 1024 first (createImageBitmap) | resize 15 ms async + upload 14–21 ms | resize 14 ms + upload 17–21 ms |
| First draw (geometry upload) | 29–66 ms | 50–78 ms |
| First draw of the first skin in a match (+ shader programs) | ~227 ms | ~186 ms |

(The texture upload is CPU-bound in the browser, which is why the RTX is no faster than the Intel.)

All of that landed on the one frame an outfit was put on. Several skins appearing together
added up to the 300–550 ms frames above.

## C. Bottlenecks

| # | Severity | Issue | Root cause | Files | Impact |
|---|---|---|---|---|---|
| 1 | **High** | Character skin first-sight freeze | Texture upload (a 2048² is 30–70 ms), geometry upload and the first shader link all on the frame the outfit is bound | `authored-character.ts` (applySkin), `character-skin-mesh.ts` | 465–556 ms frames when skinned players come into view |
| 2 | **High** | Skins loaded again and again | A skin file is ref-counted and disposed when its last wearer goes. The BR's 16 full bodies are a pool handed between players, so a skin left and came back many times a match, each time parsed and uploaded again | `authored-assets.ts`, `br-arena.ts` (actor pool), `character-skin-mesh.ts` | Repeats #1 throughout a match; G ran at 21–23 fps |
| 3 | Medium | Many outfits put on in one frame | Putting an outfit on (bind, back measurement for the worn gear, cloak) is ~7 ms; the pool's 16 bodies changing at once was 100–160 ms | `authored-character.ts` | Frame spikes when a crowd changes (G) |
| 4 | Low | Skin request restarted every frame | BR calls `setSkin` every frame; while a skin loaded, each call started a new request | `authored-character.ts` (setSkin) | Wasted work. With #3's fix it would never finish, so it is fixed too |
| 5 | Low | Backpack skin first sight: one long task | First pack skin's textures and material set-up on first sight (shaders are already warmed) | `backpack-skin-material.ts` | One 55–80 ms frame, once |
| 6 | None | Weapon skins | Already tiered (world tier 512) and warmed | — | Nothing measurable |
| 7 | Low (store only) | Store backpack preview rebuilds everything per level | `ItemTurntable` effect depends on `level`: a new WebGL context and a refetch of gear.glb each time you click a pack level; it preloads the **high**-tier pack textures even on a low-tier machine and keeps them for the game | `components/store/ItemTurntable.tsx` | Store only; no effect in matches |

## D. TanStack Query / React

Reviewed in code, not profiled:

- No query runs during a BR match. Cosmetics reach the game once, at admission (`BrMatch.tsx`:
  `setOwnSkin`, `setOwnPack`, knife and canopy), as calls to the arena. Other players'
  cosmetics come in their rows. No React state changes when a cosmetic is drawn, so cosmetics
  cause no re-renders in gameplay.
- Store and locker: one `store-catalog` query (`staleTime` 15 s). Equipping or buying invalidates
  it by prefix (`["store-catalog"]`). That is broader than needed but harmless (one user's
  catalog is cached). The purchase dialog refetching when it opens is intentional (the balance).
  Nothing to change.
- `ItemTurntable` (store preview) is the only React-side cost found (#7).

## E. Fixes made (branch `fix/cosmetics-perf-2026-12-05`)

1. **Keep recently worn skins for the match** (`keepSkinAssets`): the 4 / 8 / 13 (low /
   balanced / high tier) most recently put on stay loaded until the match ends. Fixes #2.
   Memory cost: ~7.5 MB textures per kept skin on low and balanced (after fix 2), ~29 MB on high,
   plus its geometry.
2. **Ready a skin before it is first drawn** (`setSkinPreparer`): below the high tier, textures
   over 1024 are resized off the main thread first. Then each texture is uploaded on its own
   frame and the shader compiled (`compileAsync`) before the outfit is bound. Fixes most of #1.
   The outfit appears a few frames later. On low and balanced the skin's 2048 base colour shows
   at 1024. That matters only up close, the low tier already uses 512 weapon-skin textures, and
   it saves ~16 MB of video memory per skin.
3. **One outfit put on per frame** (`setSkinBindGate`). Fixes #3.
4. **Do not restart a pending skin request** (`pendingSkin`). Fixes #4.

Hitboxes, gameplay, the game modes' renderers and earlier FPS work are untouched. Only the BR
arena turns these on; the store preview and 1v1/5v5 behave as before.

## F. Before / after

Same plan, same bundles but for the fixes, same render size. Hitch metrics compare directly.
Average fps compares only within a run. Between the Intel runs the Chrome window changed size
(1536 → 936 px wide; the render size stays forced), so its whole baseline moved up ~25 %,
"none" included.

Intel UHD (Chrome):

| Scenario | Worst frame | Long tasks | 1 % low | Uploads MB/s |
|---|---|---|---|---|
| first sight: character | 556 → **132 ms** | 1241 → 698 ms (max 430 → 91) | 1.8 → 7.6 | 97 → 51 |
| first sight: combined | 535 → **139 ms** | 765 → 51 ms | 1.9 → 7.2 | 91 → 39 |
| G switching | 326 → **146 ms** | 1695 → 300 ms (22 → 5) | 4.2 → 6.9 | 33 → 59 |
| steady 40 combined | 62 → 35 ms | 59 → 0 ms | 17 → 29 | — |
| F stress, worst 30 s part (rerun) | 243 → 84 ms | 719 → 213 ms | — | — |

RTX 2050 (Claude browser):

| Scenario | Worst frame | Long tasks | Avg fps | 1 % low |
|---|---|---|---|---|
| first sight: character | 465 → **188 ms** | 1188 → 519 ms (max 359 → 81) | 29.5 → 31.9 | 2.1 → 5.3 |
| first sight: combined | 313 → **48 ms** | 388 → 0 ms | 52.9 → 67.8 | 4.3 → 22.2 |
| G switching | 313 → **69 ms** | 1225 → 902 ms (max 211 → 67) | 22.7 → **69.3** | 4.5 → 15.5 |
| after switching | 28 → 28 ms | 0 → 0 | 89 → 98 | 46 → 50 |
| steady 25 combined | 28 → 28 ms | 0 → 0 | 101.6 → 94.3 | 52 → 52 |

Notes:
- Each run counted the outfits actually worn at the end of each part (`outfits`: 11 at crowd 10,
  17 at 25 / 40, i.e. the 16 bodies plus yours), so these are not empty frames.
- The work is spread out, not removed. The 3 s after the first character skins appear still
  carry some of it into the next part (RTX `cos-first-backpack`: 92 → 52 fps, 1 long task of 81 ms).
- RTX steady state reads 2–9 % lower after, "none" included (101–105 → 95–100 fps). That is
  within the run-to-run spread here: the frame pacer at 144 Hz flips between 7 ms and 14 ms
  medians. It is not cosmetics: nothing changes per frame once the skins are on.
- The first Intel "after" stress run had two stalls (7.4 s and 1.9 s) with no long task and no
  GPU spike, while the Chrome window was being resized on the desktop. A rerun of F alone had
  none (worst 83 ms); the rerun is the one in the table.
- `cos-long-40-0` has 7 shader links and a 245–300 ms frame in every run, before and after:
  the stress pan turns towards buildings not yet seen (scenery, not cosmetics).

## G. Recommendations, ranked

1. **Merge the fixes** (E 1–4). The biggest wins are the first sight of character skins and
   switching.
2. **Still left on the first skinned frame: geometry upload (30–65 ms per skin).** Next step:
   upload each skin's geometry ahead of time with a hidden one-frame draw in the preparer (three
   has no public geometry pre-upload).
3. **Prefetch skins from rows.** Every player's skin is in their row from the plane on. Load and
   ready the skins in the match during the flight (the preparer already spreads the cost), so
   none loads in a fight. Cap it on low (memory).
4. **Ship 1024 character-skin textures for low** at build time (art pipeline), instead of
   resizing them in the browser. That saves the download too.
5. **Backpack skin first sight (55–80 ms, once):** preload the equipped pack skins' textures
   during the flight, as the shaders already are.
6. **Store preview (#7):** keep one renderer per dialog and switch the pack level inside it;
   preload the pack skin at the machine's own tier.
7. Weapon skins: no action.

Verdict: once loaded, the cosmetics are free on both GPUs. The problem was loading: character
skins froze the game for up to half a second when they first appeared, and again each time they
moved between nearby players. With the fixes, the worst frames drop 3–4×, switching on the RTX
runs at 3× the frame rate, and nothing in steady play gets slower.
