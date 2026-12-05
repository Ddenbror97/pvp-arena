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

1. **Shared skin pipeline** (`src/lib/fps/skin-pipeline.ts`): the battle royale's handling (#524)
   moves into one module, and the 1v1 and 5v5 renderers use it too. It keeps the match's skins
   loaded, readies a skin seen for the first time a frame at a time (textures capped at 1024 below
   the high tier, one upload per frame, shader compiled), and puts outfits on one per frame. The
   battle royale behaves as before through it (Intel re-run: outfits worn, first sight 160 ms
   against 132 ms in #524's measurement, within run spread).
2. **Weapon-skin shaders compiled before the skin is put on** (`weapon-skin-material.ts`,
   `setWeaponSkinCompiler`): compiled with `compileAsync`, in the scene that draws the gun (yours
   in the first-person scene). A weapon skin's shader is large. Compiled on the frame the skin
   appeared, it took 200–400 ms on Intel UHD (slow frames of 222, 327, 354 and 395 ms at a 1v1
   start with only weapon skins).
3. **Known skins put on behind the loading screen** (`skins.settled`): 1v1 and 5v5 wait, at most
   3 s, before their loading compile until the skins already asked for are on. Their programs,
   textures and outfits are then ready when play starts.

No gameplay or hitbox changes. A skin can appear a few frames later than before. Load time with
skins is +0 to +0.8 s (Intel 4.6–4.9 s against 4.1–4.7 s without; RTX 4.7–5.2 s against
4.1–4.2 s), and part of that is downloading the skins.

## After

| Scenario | RTX worst frame | RTX long tasks | Intel worst frame | Intel long tasks |
|---|---|---|---|---|
| 1v1 match start, both skinned + weapon skins | 139 → **49 ms** | 77 → **0** | 118 → **42 ms** | 234 → **0** |
| 1v1 character skins first put on | 49 → 21 ms | 0 → 0 | 35 → 21 ms | 0 → 0 |
| 1v1 weapon skins first put on | 63 → 56 ms | 62 → 50 ms | 28 → 42 ms | 0 → 0 |
| 1v1 half-time swap | 63 → 63 ms | 63 → 61 ms | 63 → 70 ms | 66 → 70 ms |
| 5v5 nine skinned players come into view | 285 → **125 ms** | 179 → **0** | 209 → **132 ms** | 276 → **0** |
| 5v5 half-time swap | 70 → **49 ms** | 119 → **0** | 70 → **42 ms** | 65 → **0** |
| 5v5 stress (every 400 ms) | 201 → 125 ms | 3939 → **550 ms** | 195 → 104 ms | 3445 → **536 ms** |

1v1 start, each part alone after the fix (Intel / RTX worst frame): your skin 35 / 28 ms, the
opponent's 56 / 49 ms, weapon skins 41 / 14 ms, all together 42 / 42 ms, no cosmetics 42 / 21 ms.

Notes:
- Steady play still costs nothing in either mode. The RTX 5v5 run after the fix read ~10 %
  lower in every set, "none" included (138 → 122–127 fps): that is the machine between runs
  (warmer), not cosmetics.
- Start-of-match windows are noisy: the same "no cosmetics" start measured 49–83 ms (Intel) in
  different runs. Compare the long-task totals there, which are steadier.
- Weapon-skin shader compiles depend on the browser's shader cache: the worst case (200–400 ms)
  is the first time a machine meets a skin.

## Still left

- **1v1 half-time swap, ~60–70 ms once per match.** Putting the other player's outfit on
  measures the back for the worn gear by CPU-skinning every second vertex of the full outfit
  (`authored-character.ts` measureBack). It could sample fewer vertices or be measured once per
  skin, but either changes where gear sits by a little, so it needs a visual check.
- **Weapon skins put on mid-match, ~50–60 ms once.** The textures and the skinned gun's geometry
  upload on first draw. Rare in 1v1 and 5v5, since skins come with the ticket.

## Verdict

- **5v5:** the same problem as the battle royale. The long freezes are gone: first sight of
  skinned players 285 → 125 ms (RTX) and 209 → 132 ms (Intel), with no long tasks, and the
  half-time swap no longer freezes.
- **1v1:** the match-start freeze is gone, 139 → 49 ms (RTX) and 118 → 42 ms (Intel). In the
  worst, uncached case the weapon-skin shaders had cost 200–400 ms there.
