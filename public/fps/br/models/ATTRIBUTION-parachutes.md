# Parachute skins (canopy-<skin>.glb)

Licensing manifest for the canopy skins in `src/lib/fps/parachute-skins.ts`. No third-party
assets are used.

- `canopy-purple_dominion.glb`: "Violet Descent" (built as "Purple Dominion") by PvPSpinArena, original work.
  - Mesh: the game's own procedural ram-air wing, built by
    `node art/blender/br/build_canopy.mjs --skin purple_dominion`. It has the same shape,
    lines, morph targets and far stand-in as `canopy.glb`, plus two smoke canisters.
  - Textures (`art/blender/br/canopy-skins/purple_dominion-*.webp`): painted procedurally by
    `art/blender/br/canopy_skin_textures.py`. The only artwork placed in them is the official
    PvPSpinArena logo (`public/brand/arena-logo-email.png`), the site's own brand.
- Smoke trails: procedural. `src/lib/fps/br/canopy-smoke.ts` makes its puff texture from noise
  at runtime; there is no image file.
- Store art (`public/store/parachutes/*.webp`): rendered from the game's canopy by
  `scripts/br/canopy-check/capture.mjs`. The pilot in it is the game's Police operator
  (`police-swat.glb`), credited in `public/fps/models/ATTRIBUTION.md`.
