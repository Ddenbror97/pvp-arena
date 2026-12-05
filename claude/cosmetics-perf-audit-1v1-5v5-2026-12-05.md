# Cosmetics performance audit, 1v1 and 5v5 — 2026-12-05

The battle royale part (merged in PR #524) is in `cosmetics-perf-audit-2026-12-05.md`. This part
covers 1v1 and 5v5 (Bomb Defusal) with the same machines: RTX 2050 in the Claude app's browser
and Intel UHD in Chrome. The WebGL renderer was checked before each run. The render size is
fixed at 1536 × 730 by the lab.

Raw data: `claude/cosmetics-perf-audit/duel-bomb/`. The lab (`scripts/fps/cosmetics-lab`) is on
the branches `perf/cosmetics-lab-duel-bomb` (before) and `perf/cosmetics-lab-duel-bomb-after`.
It runs the real 1v1 renderer (`renderer.ts`, Dustfront) and the real 5v5 renderer
(`bomb-renderer.ts`, Sandgate), each fed by its match simulation in the page, on
pvpspinarena.com (production assets). In 1v1 the other player stands 8 m in front of you. In
5v5 the nine others stand in a fan along your longest open line. The lab records each frame and
counts whether the other players are actually drawn (1v1: 100 % of frames; 5v5: 9 players).

Scenarios: `*-start-none` / `*-start-combined` (the first seconds after a match loads, without
and with every player skinned), `*-none` / `*-weapon` / `*-combined` (steady), `*-first-*` (a set
first put on mid-match), `*-side-swap` (half time: every body takes another, loaded skin),
`*-switch` (every 400 ms every player's skin changes: a stress test, not something a match does),
`*-after-switch`, `*-none-again`.

## Before the fix

| Scenario | RTX worst frame | RTX long tasks | Intel worst frame | Intel long tasks |
|---|---|---|---|---|
| 1v1 match start, no skins | 35 ms | 0 | 49 ms | 0 |
| 1v1 match start, both skinned + weapon skins | **139 ms** | 77 ms | **118 ms** | 234 ms |
| 1v1 character skins first put on | 49 ms | 0 | 35 ms | 0 |
| 1v1 weapon skins first put on | 63 ms | 62 ms | 28 ms | 0 |
| 1v1 half-time swap | 63 ms | 63 ms | 63 ms | 66 ms |
| 5v5 match start, everyone skinned | 28 ms | 0 | 83 ms | 173 ms (same as no skins: 83 ms, 205 ms) |
| 5v5 nine skinned players come into view | **285 ms** | 179 ms | **209 ms** | 276 ms |
| 5v5 half-time swap | 70 ms | 119 ms | 70 ms | 65 ms |
| 5v5 stress: skins change every 400 ms | 201 ms, avg 65 fps | 3.9 s | 195 ms, avg 64 fps | 3.4 s |

Steady play costs nothing in either mode (RTX 1v1 144 fps with or without skins, 5v5 138–139;
Intel within run noise). Weapon skins are cheap except for one 60 ms frame when first put on.

5v5 hides most skin loading at match start, because the players' skins arrive during the loading
screen. The freeze comes mid-match, when skinned players first come into view.

## Fix (branch `fix/duel-bomb-skin-hitches`)

The battle royale's skin handling moves into one shared module, `src/lib/fps/skin-pipeline.ts`,
and the 1v1 and 5v5 renderers start it too. It keeps the skins worn in the match loaded. A skin
seen for the first time is readied a frame at a time: textures capped at 1024 below the high
tier, one upload per frame, then its shader compiled. Outfits are put on one per frame. The
battle royale code behaves the same, now through the shared module. No gameplay or hitbox
changes. Skin outfits can appear a few frames later.

## After (Intel UHD)

| Scenario | Worst frame | Long tasks |
|---|---|---|
| 5v5 nine skinned players come into view | 209 → **118 ms** | 276 → **0 ms** |
| 5v5 half-time swap | 70 → **42 ms** | 65 → **0 ms** |
| 5v5 stress (every 400 ms) | 195 → **104 ms** | 3445 → **516 ms**; avg 64 → 70 fps |
| 5v5 weapon skins first put on | 56 → 49 ms | 109 → 0 ms |
| 1v1 character skins first put on | 35 → 28 ms | 0 → 0 |
| 1v1 half-time swap | 63 → 63 ms | 66 → 62 ms |
| 1v1 stress | 70 → 63 ms | 288 → 164 ms |
| 1v1 match start, all skinned | 118 → 132 ms | 234 → 277 ms (unchanged, see below) |

The RTX "after" run is in `claude-rtx-after.csv` once it has run (the Claude app's browser was
behind Chrome when this was written).

**1v1 match start, the part not fixed.** Each cosmetic alone at match start lands within the
start's own noise (Intel, after the fix: your skin 56 ms, the opponent's 56 ms, weapon skins
69 ms, no cosmetics 63 ms). When everything lands at once, it adds up to 120–140 ms. The
weapon skins link 4 shader programs then (programs 77 → 81), and your first-person arms recolour
their textures on the CPU (`first-person-skin.ts`: canvas `getImageData`, up to 512²) and load
glove maps through an image element (decoded on the main thread at upload). Next steps: warm
the weapon-skin programs during the 1v1 loading screen, as the battle royale does, and move
the arm recolour off the main thread or precompute it. Both happen once per match, at the start.

## Verdict

- **5v5:** the same problem as the battle royale, and the shared fix removes the long freezes. The
  worst first-sight frame drops by 45 %, and the half-time swap no longer freezes.
- **1v1:** with only two players, cosmetics cost little. The one noticeable frame (~120–140 ms)
  is at match start, from weapon-skin shaders and first-person arm textures; the pipeline does
  not address it. That is a small follow-up.
