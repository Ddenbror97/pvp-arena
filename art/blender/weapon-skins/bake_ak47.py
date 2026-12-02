"""Weapon skins (2026-12-01): bake "AK-47 | Rainbow Overdrive" into the repacked skin atlas.

Owner's direction (2026-12-01): the same all-over nebula vibe as the M4 Galaxy Rift, but in
RGB - the clouds glow in a rainbow that flows down the gun. No outline strips. The nebula is
evaluated in the gun's model space per texel (no seams, no repeats); the colour is not baked:
the shader turns the flow phase into a hue that moves with time, so every cloud cycles through
the rainbow in one coordinated wave.

Outputs (WebP):
  <out>-color.webp  base colour (sRGB): deep space, faint neutral cloud, white stars
  <out>-nrm.webp    R,G tangent normal, B roughness, A metalness
  <out>-mask.webp   R = rainbow glow amount, G = flow phase (0 muzzle .. 1 butt, swirled by the
                    clouds), B = white star glow

usage: python3 -I bake_ak47.py <dump.json> <uv2.npz> <size> <out prefix>
"""
import sys

import numpy as np

import gunmesh
from skinlib import Side, edge_curvature, fbm, hash_noise, nebula_field, smoothstep, spiral, stars, write

SPIRAL_PX = (690, 300)      # magazine spiral galaxy centre (ak-side.png pixels)
SWIRL = 0.35                # how far the clouds bend the rainbow bands


def main():
    dump, uvpath, size, out = sys.argv[1:5]
    size = int(size)
    parts = gunmesh.load(dump)
    z = np.load(uvpath)
    for i, p in enumerate(parts):
        p.uv2 = z[f"p{i}"]
    side = Side(parts)
    g = gunmesh.gbuffer(parts, "uv2", size)
    idx = np.nonzero(g["part"] >= 0)
    P = g["pos"][idx].astype(np.float64)
    texel = g["texel"][idx].astype(np.float64)
    pname = np.array([p.name for p in parts])[g["part"][idx]]
    n = len(P)
    zz, yy = P[:, 2], P[:, 1]
    mag = pname == "MagazineGeometry"

    # ---- nebula
    t, glow, warp = nebula_field(P)
    sp, r = spiral(zz, yy, side.zy([SPIRAL_PX])[0], tilt_deg=-20, P=P)
    sp = np.where(mag & (r < 0.08), sp, 0)
    glow = np.maximum(glow, np.clip(sp, 0, 1))
    # dim rainbow haze in the gaps so the dark space is never flat black (like the M4's blue fill)
    haze = 0.10 + 0.10 * smoothstep(0.3, 0.7, fbm(P, 0.12, 3, 61))
    glow = np.maximum(glow, haze)
    star = stars(P, texel)

    # ---- flow phase: down the gun, bent by the clouds so the bands swirl with them
    zlo, zhi = side.lo[2], side.hi[2]
    along = (zz - zlo) / (zhi - zlo)
    swirl = fbm(P + warp * 0.05, 0.06, 3, 201) - 0.5 + (warp[:, 0] + warp[:, 1]) * 0.5
    phase = along + SWIRL * swirl
    phase = np.where(mag & (r < 0.08), phase + np.clip(0.25 - r * 3, 0, 0.25), phase)
    phase = np.clip((phase + SWIRL * 0.6) / (1 + SWIRL * 1.2), 0, 1)

    # ---- base: glossy deep-space paint, faint neutral cloud, polished dark rims
    an = hash_noise(P, 0.0015, 5)
    base = np.zeros((n, 3)) + np.array([0.006, 0.006, 0.010]) * (0.9 + 0.2 * an[:, None])
    base += (t * 0.06)[:, None] * np.array([0.9, 0.9, 1.0])
    base += star[:, None] * 0.8
    rough = np.full(n, 0.2)
    metal = np.full(n, 0.05)
    height = np.zeros(n)
    curv = edge_curvature(g, size)[idx]
    edge = smoothstep(250, 600, curv) * 0.6
    base = base * (1 - edge[:, None]) + np.array([0.2, 0.2, 0.22]) * edge[:, None]
    rough = rough * (1 - edge) + 0.2 * edge
    metal = np.maximum(metal, edge)
    # buttpad stays a stippled rubber pad (it is what the shoulder sits on)
    pad = pname == "StockButtpadGeometry"
    st = hash_noise(P[pad], 0.0007)
    base[pad] = 0.022 + 0.01 * st[:, None]
    rough[pad] = 0.78
    metal[pad] = 0
    height[pad] = (st - 0.5) * 0.12e-3
    glow[pad] = 0
    star[pad] = 0

    write(out, size, g, idx, base, rough, metal, height, glow, phase, star, texel)


if __name__ == "__main__":
    main()
