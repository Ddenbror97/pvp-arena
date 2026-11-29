# Painkiller lab

The first-person Painkillers animation is not keyed by eye. It is solved here, on the game's own
arm rig, against the bottle's own geometry, checked frame by frame, and baked to the clip the game
plays (`public/fps/br/models/painkillers-pov.bin`).

    node scripts/br/painkiller-lab/audit.mjs [out.json]     the measurements below
    node scripts/br/painkiller-lab/lab.mjs bake             solve, check, write the clip and report.json
    node scripts/br/painkiller-lab/lab.mjs evidence         24 viewpoints, timelines, films (both sleeves)
    node scripts/br/painkiller-lab/lab.mjs game             the game's own viewmodel: gun down/up, cancels
    node scripts/br/painkiller-lab/lab.mjs perf             cost
    node scripts/br/painkiller-lab/lab.mjs sheet pov|at|close|body …   working sheets

`author.ts` is the animation (grips, timeline, arms); `validate.ts` the checks; `entry.ts` the
inspection room; `report.json` the last bake's results with the clip's hash
(`tests/br-painkillers-pov.test.ts` holds the shipped clip to it).

## Measurements (audit.mjs, metres)

First-person arms. Police (M4 rig) and Terrorist (AK rig) are the SAME glove mesh and skeleton
(10,292 vertices, every number below equal on both); they differ in the sleeve: the Police duty
shirt and watch, the Terrorist's snow-camo smock. So one clip fits both; both are checked.

| hand (gloved)                        | m                                       |
| ------------------------------------ | --------------------------------------- |
| wrist to middle knuckle              | 0.111                                   |
| knuckle line, index to little        | 0.067–0.070                             |
| palm width / thickness (glove)       | 0.091–0.093 / 0.065–0.082               |
| index: 3 phalanges, total, thickness | 0.038 0.022 0.029 · 0.089 · 0.022–0.024 |
| middle                               | 0.035 0.026 0.025 · 0.087 · 0.021–0.025 |
| ring                                 | 0.030 0.026 0.024 · 0.080 · 0.020–0.025 |
| little                               | 0.022 0.022 0.020 · 0.064 · 0.018–0.023 |
| thumb (with its metacarpal)          | 0.037 0.031 0.032 · 0.100 · 0.024–0.033 |
| glove cuff behind the wrist          | 0.028–0.030                             |

Characters (third person, 1.80 m): upper arm 0.280 (Police) / 0.286 (Terrorist), forearm 0.282 /
0.281, shoulder 0.187 / 0.189 out and 1.463 / 1.430 up; eyes at 1.60. The arm solver uses 0.28 +
0.28 from shoulders 0.19 out, 0.15 below and 0.10 behind the eye.

Bottle: 0.0921 tall with the lid, body 0.0494 across (0.155 round), neck 0.033, lid 0.034 across
and 0.0091 thick on a hinge at the back, a 13 × 6 mm tab at the front, mouth at 0.0883. Capsule
0.0228 × 0.0081. Against the hand: the body is a little over half the palm's width; the fist
closes round it with the fingertips a finger's width short of the thumb.

## How a grip is made

- Right hand on the bottle: the palm is brought to the glass until its own skin touches; each
  finger closes knuckle first until the skin of that phalanx touches, then the knuckle is eased
  and the finger curled round; the thumb comes round the other side until it meets the glass.
  Result: knuckle / middle joint 51°/42° (index), 55°/36°, 53°/35°, 52°/33° (little); every
  finger, the thumb and the palm 0.8 mm into the glass (the padding's give), none off it.
- Left hand on the lid: the index fingertip behind the lid (above the hinge), the thumb at the
  tab; as the lid goes over, both contacts slide (thumb in along the underside, fingertip up onto
  the top) and the fingers are solved on every frame so the nearest skin of each fingertip just
  presses the lid. The hand itself makes 24% of the lid's turn and 86% of the thumb's travel.
- Arms: two-bone solve from the shoulder to the wrist, the elbow down and out and drawn towards
  where the hand's own forearm line points (a straight wrist), so wrists stay inside their range.

## Tolerances (validate.ts)

From the gloves, not from the picture: 0.8 mm is what a contact is solved to; over 1.6 mm into
the bottle or lid is a sink; a contact over 1.5 mm off is a gap. Wrist: 65° back, 70° in, 22° to
the thumb, 36° to the little finger. Elbow 28–168°. A frame (1/60 s): wrist 9°, finger joint 14°,
forearm 6°. Nothing of the hands within 4.5 cm of the eye inside the picture.
