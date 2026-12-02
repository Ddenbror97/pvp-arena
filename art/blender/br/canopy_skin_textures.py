"""
Parachute canopy skins: the textures of a skinned canopy (build_canopy.mjs --skin <id>).

  python3 art/blender/br/canopy_skin_textures.py purple_dominion     (from the repo root)

Writes art/blender/br/canopy-skins/<id>-color.webp (2048²) and <id>-emissive.webp (1024²), in
the canopy's UV layout (build_canopy.mjs, glTF image space, y down):

  top surface   x: across the span (left tip 0, right tip 1), y 0–0.5: leading edge to trailing
  underside     x: as above, y 0.5–0.875
  ribs          y 0.875–0.953: rib r in x [r/10, (r+1)/10], upper edge at the top
  inlet lips    y 0.953–0.977
  wingtip smoke canisters  y 0.977–1

Seen from behind and above (the parachute camera), the top surface's left is the canopy's left
(−x), its leading edge away from the viewer: the logo reads upright with its top toward the
leading edge. Distances below are metres on the canopy (8.93 m of arc across the span, 3 m of
chord), so the logo keeps its own proportions whatever the texture's aspect.

Purple Dominion (owner's brief, 2026-12-01): matte black, rich purple gradients toward the tips
with black diagonal bands, the official PvPspinArena logo (public/brand/arena-logo-email.png,
never redrawn) large across the middle cells, stitched cell and panel seams, reinforced edges with
silver piping, a violet glow line along the trailing edge and the bands' edges (emissive), the
underside dark violet.
"""
import math
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
LOGO = os.path.join(REPO, "public", "brand", "arena-logo-email.png")
OUT = os.path.join(HERE, "canopy-skins")

SPAN, ARC_R, CHORD, CELLS = 8.4, 7.4, 3.0, 9
ARC = 2 * math.asin(SPAN / 2 / ARC_R) * ARC_R  # 8.93 m
# Regions (y, fractions of the image height).
TOP = (0.0, 0.5)
BOTTOM = (0.5, 0.875)
RIBS = (0.875, 0.953)
INLET = (0.953, 0.977)
CANISTER = (0.977, 1.0)


def hexrgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def noise(rng, shape, cells):
    a = rng.random((cells, cells)).astype(np.float32)
    return np.asarray(Image.fromarray((a * 255).astype(np.uint8)).resize((shape[1], shape[0]), Image.BICUBIC)).astype(np.float32) / 255


PURPLE_DOMINION = {
    "black": "#0E0C14", "black_hi": "#1A1724", "purple": "#7C2BEA", "purple_hi": "#B067FF",
    "purple_deep": "#3B1078", "silver": "#B9BEC8", "stitch": "#5D5870", "glow": "#9D4DFF",
    "under": "#1C1030", "rib": "#4A1C8C", "inlet": "#07060A",
}


def logo_rgba():
    return Image.open(LOGO).convert("RGBA")


def paint(skin):
    P = PURPLE_DOMINION if skin == "purple_dominion" else None
    if P is None:
        raise SystemExit(f"unknown canopy skin {skin}")
    W = H = 2048
    rng = np.random.default_rng(7)
    color = np.zeros((H, W, 3), np.float32)
    glow = np.zeros((H, W), np.float32)

    def region(r):
        return int(r[0] * H), int(r[1] * H)

    # ---- top surface -------------------------------------------------------------------
    y0, y1 = region(TOP)
    h = y1 - y0
    xs = (np.arange(W, dtype=np.float32) + 0.5) / W  # 0..1 across the span
    ts = (np.arange(h, dtype=np.float32) + 0.5) / h  # chord fraction, LE 0
    U = xs[None, :] * 2 - 1  # −1 (left tip) .. 1
    T = ts[:, None] * np.ones((1, W), np.float32)
    X = U * ARC / 2  # metres from the middle along the span
    Z = T * CHORD  # metres from the leading edge
    cellf = (U + 1) / 2 * CELLS
    fc = cellf - np.floor(cellf)  # 0..1 across a cell
    base = hexrgb(P["black"])
    col = np.broadcast_to(base, (h, W, 3)).copy()
    # Quilting: a little lighter in each cell's middle (the puffed fabric).
    col *= (0.86 + 0.22 * np.sin(np.pi * fc) ** 0.8)[..., None]
    # Purple toward the tips (the outer two cells a side and a half), deepening inward.
    a = np.abs(U)
    pz = smooth(0.48, 0.78, a)
    grad = hexrgb(P["purple_deep"]) * (1 - smooth(0.6, 1.0, a))[..., None] + hexrgb(P["purple"]) * smooth(0.6, 1.0, a)[..., None]
    grad = grad + (hexrgb(P["purple_hi"]) - hexrgb(P["purple"])) * (smooth(0.85, 1.0, a) * (0.4 + 0.6 * T))[..., None] * 0.6
    col = col * (1 - pz[..., None]) + grad * (0.9 + 0.2 * np.sin(np.pi * fc) ** 0.8)[..., None] * pz[..., None]
    # Black diagonal bands across the purple, slanting in toward the middle at the trailing edge
    # (a chevron when the two sides are seen together), each with a glowing edge.
    side = np.sign(U)
    d = (np.abs(X) - (CHORD - Z) * 0.9)  # along the band's normal (metres)
    period, width = 1.15, 0.42
    ph = np.mod(d, period)
    band = (smooth(0.0, 0.025, ph) * (1 - smooth(width, width + 0.025, ph))) * pz
    col = col * (1 - 0.92 * band[..., None]) + hexrgb(P["black"]) * 0.92 * band[..., None]
    edge = (np.exp(-((ph - 0.0) / 0.03) ** 2) + np.exp(-((ph - width - 0.0125) / 0.03) ** 2)) * pz
    glow_top = 0.75 * edge * smooth(0.55, 0.7, a)
    # The boundary of the purple zone: a thin silver line.
    zb = np.exp(-((a - 0.5) * ARC / 2 / 0.018) ** 2)
    col = col * (1 - 0.7 * zb[..., None]) + hexrgb(P["silver"]) * 0.7 * zb[..., None]
    # The trailing edge: a deep purple fade and a glowing line 12 cm in.
    te = smooth(0.8, 1.0, T)
    col = col * (1 - 0.65 * te[..., None]) + hexrgb(P["purple_deep"]) * 0.65 * te[..., None]
    gl = np.exp(-((Z - (CHORD - 0.16)) / 0.025) ** 2)
    col = col * (1 - 0.8 * gl[..., None]) + hexrgb(P["glow"]) * 0.8 * gl[..., None]
    glow_top += gl
    # Reinforced edges: a darker 7 cm band at the leading and the trailing edge, silver piping
    # on it, two stitch lines.
    for z0, inward in ((0.0, 1), (CHORD, -1)):
        dd = (Z - z0) * inward  # metres in from the edge
        tape = (dd < 0.07).astype(np.float32)
        col = col * (1 - 0.45 * tape[..., None])
        pipe = np.exp(-((dd - 0.012) / 0.006) ** 2)
        col = col * (1 - 0.8 * pipe[..., None]) + hexrgb(P["silver"]) * 0.8 * pipe[..., None]
        for sd in (0.035, 0.058):
            dash = (np.mod(X, 0.06) < 0.032).astype(np.float32) * np.exp(-((dd - sd) / 0.0045) ** 2)
            col = col * (1 - 0.7 * dash[..., None]) + hexrgb(P["stitch"]) * 0.7 * dash[..., None]
    # Cell seams (where the ribs are sewn in) and the panel seams across the chord: a dark seam
    # line with a stitch row either side.
    cw = ARC / CELLS
    ds = np.minimum(fc, 1 - fc) * cw  # metres from the nearest rib seam
    seam = np.exp(-(ds / 0.009) ** 2)
    col = col * (1 - 0.75 * seam[..., None])
    st = (np.mod(Z, 0.055) < 0.03).astype(np.float32) * np.exp(-((ds - 0.03) / 0.0045) ** 2)
    col = col * (1 - 0.55 * st[..., None]) + hexrgb(P["stitch"]) * 0.55 * st[..., None]
    for zs in (CHORD * 0.36, CHORD * 0.68):
        dz = np.abs(Z - zs)
        sl = np.exp(-(dz / 0.007) ** 2)
        col = col * (1 - 0.5 * sl[..., None])
        st = (np.mod(X, 0.055) < 0.03).astype(np.float32) * np.exp(-((dz - 0.022) / 0.004) ** 2)
        col = col * (1 - 0.45 * st[..., None]) + hexrgb(P["stitch"]) * 0.45 * st[..., None]
    # Fabric grain.
    col *= (0.95 + 0.1 * noise(rng, (h, W), 64))[..., None]
    col *= (0.97 + 0.06 * noise(rng, (h, W), 400))[..., None]
    # The logo: the official artwork as it is, on the middle cells, 4.1 m across, a little behind
    # the chord's middle (the flatter part the camera behind and above looks down on).
    logo = logo_rgba()
    lw = 4.1
    lh = lw * logo.height / logo.width
    px_x, px_z = W / ARC, h / CHORD  # pixels per metre across and along
    wpx, hpx = int(round(lw * px_x)), int(round(lh * px_z))
    lim = logo.resize((wpx, hpx), Image.LANCZOS).filter(ImageFilter.UnsharpMask(radius=1.6, percent=60, threshold=2))
    la = np.asarray(lim).astype(np.float32) / 255
    cx, cz = W / 2, CHORD * 0.56 * px_z
    lx0, ly0 = int(round(cx - wpx / 2)), int(round(cz - hpx / 2))
    # a soft dark halo so the white reads on the quilting
    halo = np.asarray(Image.fromarray((la[..., 3] * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(10))).astype(np.float32) / 255
    sub = col[ly0:ly0 + hpx, lx0:lx0 + wpx]
    sub *= (1 - 0.35 * halo)[..., None]
    sub[:] = sub * (1 - la[..., 3:]) + la[..., :3] * la[..., 3:]
    # the logo's purple glows a little (its own purple pixels)
    lp = la[..., 3] * np.clip((la[..., 2] - la[..., 1]) * 2.2, 0, 1)
    glow_top[ly0:ly0 + hpx, lx0:lx0 + wpx] += 0.45 * lp
    color[y0:y1] = col
    glow[y0:y1] = np.clip(glow_top, 0, 1)

    # ---- underside -------------------------------------------------------------------------
    y0, y1 = region(BOTTOM)
    h = y1 - y0
    ts = (np.arange(h, dtype=np.float32) + 0.5) / h
    T = ts[:, None] * np.ones((1, W), np.float32)
    Z = T * CHORD
    col = np.broadcast_to(hexrgb(P["under"]), (h, W, 3)).copy()
    col *= (0.8 + 0.3 * np.sin(np.pi * fc[:1]) ** 0.7)[..., None]
    a = np.abs(U[:1])
    col = col * (1 - 0.5 * smooth(0.5, 1.0, a)[..., None]) + hexrgb(P["purple_deep"]) * 0.5 * smooth(0.5, 1.0, a)[..., None]
    # subtle purple chevrons along the cells' middles
    Xu = U[:1] * ARC / 2
    chev = np.mod(np.abs(Xu) * 0.0 + Z + np.abs(np.mod(Xu, ARC / CELLS) - ARC / CELLS / 2) * 0.8, 0.5)
    ch = (chev < 0.06).astype(np.float32) * 0.35
    col = col * (1 - ch[..., None]) + hexrgb(P["purple"]) * ch[..., None]
    seam = np.exp(-((np.minimum(fc[:1], 1 - fc[:1]) * ARC / CELLS) / 0.012) ** 2)
    col *= (1 - 0.7 * seam)[..., None]
    col *= (0.95 + 0.1 * noise(rng, (h, W), 48))[..., None]
    color[y0:y1] = col

    # ---- ribs, inlets, canisters -------------------------------------------------------
    y0, y1 = region(RIBS)
    col = np.broadcast_to(hexrgb(P["rib"]), (y1 - y0, W, 3)).copy()
    col *= (0.75 + 0.35 * np.sin(np.linspace(0, np.pi, y1 - y0))[:, None, None] ** 0.5)
    color[y0:y1] = col
    y0, y1 = region(INLET)
    color[y0:y1] = hexrgb(P["inlet"])
    y0, y1 = region(CANISTER)
    q = np.linspace(0, 1, W, dtype=np.float32)[None, :] * np.ones((y1 - y0, 1), np.float32)
    can = np.where((np.mod(q * 8, 1) > 0.55)[..., None], hexrgb(P["silver"]) * 0.8, hexrgb(P["black_hi"]))
    color[y0:y1] = can
    glow[y0:y1] = (np.mod(q * 8, 1) < 0.08).astype(np.float32) * 0.8

    os.makedirs(OUT, exist_ok=True)
    c = Image.fromarray((np.clip(color, 0, 1) * 255).astype(np.uint8))
    c.save(os.path.join(OUT, f"{skin}-color.webp"), quality=86, method=6)
    g = np.clip(glow, 0, 1)[..., None] * hexrgb(P["glow"])
    e = Image.fromarray((g * 255).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS)
    e.save(os.path.join(OUT, f"{skin}-emissive.webp"), quality=80, method=6)
    print("wrote", os.path.join(OUT, f"{skin}-color.webp"), os.path.getsize(os.path.join(OUT, f"{skin}-color.webp")) // 1024, "KB")


if __name__ == "__main__":
    paint(sys.argv[1] if len(sys.argv) > 1 else "purple_dominion")
