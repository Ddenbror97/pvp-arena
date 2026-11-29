# Mixamo rifle locomotion (source clips, not in git)

The characters' walk, run, strafe, backward and crouch gaits come from Adobe Mixamo
(mixamo.com). Mixamo's licence allows the animations in games, commercial ones included, but
not redistributing the animation files themselves, and this repository is public, so the FBX
files are ignored (.gitignore). Only the baked foot paths ship:
`public/fps/locomotion/rifle-v1.json` (scripts/fps/locomotion/bake.mjs).

To re-bake, download these into this folder (FBX Binary, Without Skin, 30 fps; "In Place"
either way, the bake removes the travel):

| File | Mixamo search |
|---|---|
| Rifle_Idle.fbx | Rifle Idle |
| Rifle_Walk.fbx | Rifle Walk |
| Rifle_Run.fbx | Rifle Run |
| Backwards_Rifle_Walk.fbx | Walking Backwards (rifle) |
| Strafe_Left.fbx | Strafe Left (rifle) |
| Rifle_Crouch_Walk.fbx | Rifle Crouch Walk |
| Death_From_The_Front.fbx | Death From The Front |
| Swimming.fbx | Swimming |
| Climbing_Ladder.fbx | Climbing Ladder |
| Prone_Forward.fbx | Prone Forward |
| Crawl_Backwards_In_Prone.fbx | Crawl Backwards In Prone |
| Prone_Idle.fbx | Prone Idle |
| Prone_Left_Turn.fbx | Prone Left Turn |
| Prone_Right_Turn.fbx | Prone Right Turn |
| Crouch_To_Prone.fbx | Crouch To Prone |
| Prone_Death.fbx | Prone Death |
| Crouch_Death.fbx | Crouch Death |

The right strafe is the left one mirrored (Mixamo's "Strafe Right" is a single step, not a
cycle). Then: `node scripts/fps/locomotion/bake.mjs` (gaits, `rifle-v1.json`) and
`node scripts/fps/locomotion/bake-death.mjs` (death, `death-front-v1.json`) and
`node scripts/fps/locomotion/bake-swim.mjs` (the battle royale's swimming stroke, `swim-v1.json`)
and `node scripts/fps/locomotion/bake-ladder.mjs` (the battle royale's ladder climb, `ladder-v1.json`).

The battle royale's prone set (owner, 2026-11-29; the eight Prone and Crouch files above, as
downloaded with skin): `node scripts/fps/locomotion/bake-prone.mjs` (lying, the crawls, the
turns, the way down and up, the prone death: `prone-v1.json`) and
`node scripts/fps/locomotion/bake-death.mjs crouch` (the death of a crouching body,
`death-crouch-v1.json`). There is no clip for crawling sideways: the bake makes `left` and
`right` from the lying pose. Getting down from the feet has no clip of its own either: the body
is blended down into the start of "Crouch To Prone".

The climbing ropes use no clip: the climb is worked out in `src/lib/fps/rope-climb.ts`
(checked with `node scripts/fps/rope-check/capture.mjs`).
