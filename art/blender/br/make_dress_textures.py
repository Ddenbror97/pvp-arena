#!/usr/bin/env python3
"""Detail textures for the older procedural buildings' walls (2026-11-29; owner: "no blank grey
buildings that generic … diffrent textures and slitage").

The apartment block, the townhouse, the bungalow, the police station, the strip mall and the
estate's modern house were painted in flat vertex colours (procedural-kit.mjs COLOURS), each
wall one colour. dress_generic.mjs gives their near LOD real surfaces while keeping each part's
own colour: the colour stays the tint, and these textures carry only the surface (brick courses
and mortar, siding boards, a render's trowel marks, cast concrete, wood grain) in grey, their
average 0.86 (linear), so that tint ÷ 0.86 × texture averages the colour the part had. Its far
and middle LODs, flat, then look the same from where they take over.

Made from the textured kit's own set (art/br/blackwater/tex: brick, siding, stucco,
castconcrete, wood), written beside it as dress-<name>.jpg.

    python3 art/blender/br/make_dress_textures.py
"""
import numpy as np
from PIL import Image

TEX = "art/br/blackwater/tex"
MEAN = 0.86
SOURCES = {
    "dress-brick": "brick",
    "dress-siding": "siding",
    "dress-render": "stucco",
    "dress-concrete": "castconcrete",
    "dress-wood": "wood",
}
# How much of each source's light and dark to keep (a render is barely mottled, brick and wood
# are all pattern).
CONTRAST = {"dress-brick": 0.6, "dress-siding": 1.0, "dress-render": 1.6, "dress-concrete": 1.0, "dress-wood": 0.9}

for out, src in SOURCES.items():
    img = np.asarray(Image.open(f"{TEX}/{src}.jpg").convert("RGB"), dtype=np.float64) / 255.0
    lin = img**2.2
    lum = lin @ np.array([0.2126, 0.7152, 0.0722])
    rel = lum / lum.mean()
    rel = 1.0 + (rel - 1.0) * CONTRAST[out]
    # Scaled until its average is MEAN (what clips at white is made up by the rest).
    k = MEAN
    for _ in range(40):
        v = np.clip(rel * k, 0.0, 1.0)
        k *= MEAN / v.mean()
    grey = (v ** (1 / 2.2) * 255).round().astype(np.uint8)
    Image.fromarray(np.stack([grey] * 3, axis=-1)).save(f"{TEX}/{out}.jpg", quality=88)
    print(out, img.shape[:2], "mean", round(float(v.mean()), 3))
