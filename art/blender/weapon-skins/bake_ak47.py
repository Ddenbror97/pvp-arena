"""Weapon skins (2026-12-01): bake "AK-47 | Rainbow Overdrive" into the repacked skin atlas.

Every pattern is defined in the gun's model space (x = side, y = up, z = length, muzzle at
-z), evaluated per texel from a UV-space G-buffer, so there are no seams and no visible
repeats. Strip paths are authored in the coordinates of the side silhouette made by
preview_profile.py (pixels of ak-side.png) because that is what they were designed on.

Outputs (WebP, size given on the command line):
  <out>-color.webp  base colour (sRGB)
  <out>-nrm.webp    R,G = tangent-space normal X,Y (+v down the image), B = roughness, A = metalness
  <out>-mask.webp   R = RGB strip (0..0.5 halo, 0.5..1 core), G = rainbow flow phase (muzzle 0 -> butt 1),
                    B = static accent

usage: python3 -I bake_ak47.py <dump.json> <uv2.npz> <carbon dir> <size> <out prefix>
"""
import sys

import numpy as np
from PIL import Image

import gunmesh
from skinlib import MM, Side, edge_curvature, hash_noise, offset_curve, seg_dist, smoothstep, triplanar, write


# ---------------------------------------------------------------- design (side-view pixels)
# Polylines in ak-side.png pixels. Each: (parts it may paint, points, closed?)
STRIPS_SIDE = [
    # lower handguard: long run back, kink up, run to the receiver
    (("FurnitureGeometry",), [(432, 162), (548, 162), (572, 143), (640, 143)], False),
    # lower handguard: short parallel underline at the front
    (("FurnitureGeometry",), [(440, 174), (520, 174), (534, 162)], False),
    # pistol grip: accents down the back and front edges
    (("FurnitureGeometry",), [(1037, 224), (1047, 270), (1060, 328)], False),
    (("FurnitureGeometry",), [(978, 232), (996, 284), (1018, 334)], False),
    # receiver: above the stamped panel, step down behind the magazine well, run to the stock
    (("ReceiverGeometry",), [(668, 128), (788, 128), (806, 171), (1040, 171), (1062, 150)], False),
    # receiver: second line under the rear sight block, and a frame around the stamped panel
    (("ReceiverGeometry",), [(830, 112), (1000, 112), (1050, 112), (1066, 128)], False),
    (("ReceiverGeometry",), [(670, 137), (793, 137), (793, 167), (670, 167)], True),
    # gas tube: a long band down its side
    (("WeaponBodyGeometry",), [(262, 90), (392, 90)], False),
    # stock: double inset outline (skeleton look) plus three speed slashes in the nose
    (("StockWoodGeometry",), [(1096, 150), (1194, 150), (1224, 163), (1406, 181), (1406, 278),
                              (1102, 192)], True),
    (("StockWoodGeometry",), [(1112, 161), (1190, 161), (1220, 174), (1393, 190), (1393, 266),
                              (1114, 184)], True),
]
# Short slanted dashes on the upper handguard ("///") and slashes in the stock nose
DASHES = [((x, 96), (x + 16, 72)) for x in (432, 458, 484, 510, 536)]
STOCK_SLASHES = [((x, 178), (x + 14, 166)) for x in (1132, 1150, 1168)]
# Barrel rings (side-view x pixels): three behind the front sight, two in front of the gas block
RINGS_PX = (150, 160, 170, 222, 232)
# Optic rail: a light line down each side
RAIL = (-0.46, -0.31, 0.0925)
# Magazine: four strips that follow its forward curve (side-view pixels, top -> bottom)
MAG_FRONT = [(742, 190), (731, 240), (708, 292), (672, 342), (628, 384)]
MAG_OFFSETS_PX = (16, 30, 44, 58)

STRIP_HALF = 1.9 * MM     # glowing core half-width
GROOVE_HALF = 2.8 * MM    # dark recessed channel the strip sits in
HALO = 2.2 * MM           # baked glow falloff onto the carbon around the strip


# ---------------------------------------------------------------- bake
def main():
    dump, uvpath, carbon_dir, size, out = sys.argv[1:6]
    size = int(size)
    parts = gunmesh.load(dump)
    z = np.load(uvpath)
    for i, p in enumerate(parts):
        p.uv2 = z[f"p{i}"]
    side = Side(parts)
    g = gunmesh.gbuffer(parts, "uv2", size)
    cov = g["part"] >= 0
    idx = np.nonzero(cov)
    P = g["pos"][idx].astype(np.float64)
    N = g["nor"][idx].astype(np.float64)
    part = g["part"][idx]
    texel = g["texel"][idx].astype(np.float64)
    names = np.array([p.name for p in parts])
    pname = names[part]
    n = len(P)

    def is_(*nm):
        return np.isin(pname, nm)

    # outward-facing side surfaces (strips must not paint inner faces)
    centre_x = 0.0
    outward = N[:, 0] * np.sign(P[:, 0] - centre_x + 1e-9) > 0.55

    # ---- carbon weave
    cc = np.asarray(Image.open(f"{carbon_dir}/metal_0047_color_2k.jpg").convert("L"), np.float32) / 255
    ch = np.asarray(Image.open(f"{carbon_dir}/metal_0047_height_2k.png").convert("L"), np.float32) / 255
    carbon_tile = 0.20  # 32 tows per tile -> ~6 mm tows
    weave = triplanar(cc, P, N, carbon_tile)
    weave_h = triplanar(ch, P, N, carbon_tile)

    base = np.zeros((n, 3))
    rough = np.zeros(n)
    metal = np.zeros(n)
    height = np.zeros(n)          # metres, for the normal map
    accent = np.zeros(n)

    carbon = is_("FurnitureGeometry", "StockWoodGeometry", "MagazineGeometry")
    w = np.clip((weave - 0.25) / 0.5, 0, 1)
    tint = np.array([0.020, 0.021, 0.026])
    base[carbon] = tint + w[carbon, None] * np.array([0.050, 0.052, 0.062])
    rough[carbon] = 0.22 + 0.16 * (1 - w[carbon])
    metal[carbon] = 0.0
    height[carbon] = (weave_h[carbon] - 0.5) * 0.25 * MM

    # magazine feed lips and the top 2.5 cm: polished steel
    lips = is_("MagazineGeometry") & (P[:, 1] > -0.025)
    base[lips] = [0.32, 0.33, 0.35]
    rough[lips] = 0.24
    metal[lips] = 1.0
    height[lips] = 0

    # receiver: matte black with faint machining (fine noise along z)
    recv = is_("ReceiverGeometry")
    mach = hash_noise(P[recv] * [1, 1, 0.08], 0.0012)
    base[recv] = 0.030 + 0.012 * mach[:, None]
    rough[recv] = 0.58 + 0.08 * mach
    metal[recv] = 0.35

    # barrel / gas tube / dust cover / front sight block: dark gunmetal
    body = is_("WeaponBodyGeometry")
    gn = hash_noise(P[body], 0.004)
    base[body] = np.array([0.105, 0.11, 0.12]) * (0.9 + 0.2 * gn[:, None])
    rough[body] = 0.34 + 0.06 * gn
    metal[body] = 1.0

    # bolt and charging handle: brushed gunmetal (lines along the gun)
    brushed = is_("BoltHardwareGeometry", "ChargingHandleGeometry")
    br = hash_noise(P[brushed] * [1, 1, 0.02], 0.0004)
    base[brushed] = np.array([0.26, 0.27, 0.29]) * (0.85 + 0.3 * br[:, None])
    rough[brushed] = 0.26 + 0.1 * br
    metal[brushed] = 1.0
    height[brushed] = (br - 0.5) * 0.02 * MM

    # sights and optic rail: matte black
    irons = is_("FrontIronGeometry", "RearIronGeometry", "OpticRailAdapterGeometry")
    base[irons] = 0.028
    rough[irons] = 0.55
    metal[irons] = 0.3

    # buttpad: stippled polymer
    pad = is_("StockButtpadGeometry")
    st = hash_noise(P[pad], 0.0007)
    base[pad] = 0.022 + 0.01 * st[:, None]
    rough[pad] = 0.78
    height[pad] = (st - 0.5) * 0.12 * MM

    # polished edges on metal: where the smooth normal bends fast (bevels, rims)
    curv = edge_curvature(g, size)[idx]
    edge = smoothstep(250, 600, curv) * (is_("WeaponBodyGeometry", "ReceiverGeometry", "BoltHardwareGeometry",
                                          "ChargingHandleGeometry", "FrontIronGeometry", "RearIronGeometry",
                                          "OpticRailAdapterGeometry")).astype(float)
    base = base * (1 - edge[:, None]) + np.array([0.55, 0.56, 0.58]) * edge[:, None]
    rough = rough * (1 - edge) + 0.18 * edge
    metal = np.maximum(metal, edge)

    # ---- RGB strips
    strip = np.zeros(n)      # emissive mask value (0..1, 0.5+ = core)
    groove = np.zeros(n)     # 0..1 channel depth
    zy = P[:, [2, 1]]
    halfw = STRIP_HALF

    def add_strip(dist, sel):
        core = 1 - smoothstep(halfw - texel[sel] * 0.7, halfw + texel[sel] * 0.7, dist)
        centre = 1 - np.clip(dist / halfw, 0, 1)
        halo = np.exp(-np.maximum(dist - halfw, 0) / (HALO * 0.45)) * (dist < halfw + HALO)
        val = np.maximum(core * (0.5 + 0.5 * centre), 0.5 * halo * (1 - core))
        strip[sel] = np.maximum(strip[sel], val)
        gr = 1 - smoothstep(GROOVE_HALF - texel[sel], GROOVE_HALF + texel[sel], dist)
        groove[sel] = np.maximum(groove[sel], gr)

    for pnames, pts, closed in STRIPS_SIDE:
        sel = is_(*pnames) & outward
        d, _ = seg_dist(zy[sel], side.zy(pts), closed)
        add_strip(d, sel)
    for a, b in DASHES:
        sel = is_("FurnitureGeometry") & outward
        d, _ = seg_dist(zy[sel], side.zy([a, b]), False)
        add_strip(d, sel)
    front = np.array(MAG_FRONT, np.float64)
    for off in MAG_OFFSETS_PX:
        sel = is_("MagazineGeometry") & outward & ~lips
        d, _ = seg_dist(zy[sel], side.zy(offset_curve(front, off)), False)
        add_strip(d, sel)
    for a, b in STOCK_SLASHES:
        sel = is_("StockWoodGeometry") & outward
        d, _ = seg_dist(zy[sel], side.zy([a, b]), False)
        add_strip(d, sel)
    # optic rail sides
    rail = is_("OpticRailAdapterGeometry") & outward
    d = np.abs(P[rail, 1] - RAIL[2])
    d = np.where((P[rail, 2] > RAIL[0]) & (P[rail, 2] < RAIL[1]), d, np.inf)
    add_strip(d * 1.5, rail)
    # barrel rings
    barrel = is_("WeaponBodyGeometry") & (np.abs(P[:, 1] - 0.006) < 0.016) & (np.abs(P[:, 0]) < 0.016)
    for px in RINGS_PX:
        zr = side.zy([(px, 0)])[0, 0]
        d = np.abs(P[barrel, 2] - zr)
        add_strip(d * 1.5, barrel)

    # inside the groove: dark satin, sunk; the strip itself is a frosted light pipe
    core = strip >= 0.5
    gsel = groove > 0
    base[gsel] = base[gsel] * (1 - groove[gsel, None]) + 0.012 * groove[gsel, None]
    rough[gsel] = rough[gsel] * (1 - groove[gsel]) + 0.5 * groove[gsel]
    metal[gsel] = metal[gsel] * (1 - groove[gsel])
    height = height - groove * 0.35 * MM
    base[core] = [0.55, 0.55, 0.58]
    rough[core] = 0.35
    metal[core] = 0.0
    height[core] = -0.35 * MM + 0.15 * MM * (strip[core] - 0.5) * 2

    # flow phase: one coordinate down the gun (muzzle 0 -> butt 1); the magazine flows downward
    zlo, zhi = side.lo[2], side.hi[2]
    phase = (P[:, 2] - zlo) / (zhi - zlo)
    mag = is_("MagazineGeometry")
    phase[mag] = phase[mag] + (-P[mag, 1]) * 0.9
    phase = np.clip(phase * 0.97, 0, 1)

    # ---- write images
    write(out, size, g, idx, base, rough, metal, height, strip, phase, accent, texel)


if __name__ == "__main__":
    main()
