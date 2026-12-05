"""
Blackwater Raider's textures (blackwater.py): one atlas (2048 colour / 1024 normal / 512
metal-rough), as Mad Joker's (mad_joker_tex): every painted part's UVs rastered to its bind-space
positions, so the paint is placed on the body in 3D.

  head      the fighter's own skin; a soot shadow round the eyes behind the goggles
  arms      the maritime tattoos (blackwater_ink: flat sheets wrapped round each arm); black
            leather fingerless gloves with a darker strap at the wrist
  wrap      the shemag's own map (its folds' shading kept), recoloured to black with a burgundy
            weave; antique-gold art painted on in place: a compass rose on the forehead and
            another over the mouth, a skull over crossed cutlasses on each side, a bordered band
            round the crown
  cloth     the neck turns and the tail down the back: the same black-and-burgundy weave (drawn),
            gold border lines along the tail's edges
  sash      plain burgundy cotton, darker in the folds, its tails' ends frayed (a dark fringe)
  tank      charcoal cotton, worn: dust and sweat salt, the hem darker
  trousers  dark olive-charcoal, mottled with dirt and oil, faded knees, seams, mud toward the hems
  sourced   the three leather pouches (Dominik Bialy's map, darkened to an aged black-brown), the
            skull pouch (its own map), the ship's wheel (its map turned antique gold)
  gear      small cells: black leather, black webbing, gold, brass, burgundy paint, the amber
            lens, the goggle frame, the watch face, wooden beads, the skull medallion
"""
import math
import os

import numpy as np
from PIL import Image, ImageDraw

import skintex as T
import sakura_design as D
import mad_joker_tex as MX
import blackwater_ink as INK
from sakura_tex import (raster, dilate, load, flat_normal, height_to_normal, blend, rng_noise, noise3, smart_uv)
from mad_joker_tex import smoothstep, normalize_uv, crop_map

CELLS = {
    "wrap": (0.0, 0.5, 0.5, 1.0), "arm": (0.5, 0.5, 1.0, 1.0), "trousers": (0.0, 0.0, 0.5, 0.5),
    "head": (0.5, 0.375, 0.625, 0.5), "body": (0.625, 0.375, 0.75, 0.5), "top": (0.75, 0.25, 1.0, 0.5),
    "cloth": (0.5, 0.25, 0.75, 0.375),
    "pouches": (0.5, 0.125, 0.625, 0.25), "skullpouch": (0.625, 0.125, 0.75, 0.25),
    "pendant": (0.75, 0.125, 0.875, 0.25), "medallion": (0.875, 0.125, 1.0, 0.25),
    "boots": (0.5, 0.0, 0.625, 0.125), "sash": (0.625, 0.0625, 0.75, 0.125),
    "lens": (0.625, 0.0, 0.6875, 0.0625), "frame": (0.6875, 0.0, 0.75, 0.0625),
    "leather": (0.75, 0.0, 0.8125, 0.0625), "webbing": (0.8125, 0.0, 0.875, 0.0625),
    "gold": (0.875, 0.0, 0.9375, 0.0625), "brass": (0.9375, 0.0, 1.0, 0.0625),
    "burgundy": (0.75, 0.0625, 0.8125, 0.125), "beads": (0.8125, 0.0625, 0.875, 0.125),
    "watch": (0.875, 0.0625, 0.9375, 0.125), "cordura": (0.9375, 0.0625, 1.0, 0.125),
}
# The small cell each remaining part takes, by its name (first match wins).
GEAR = {
    "webbing": ("hstrap", "rigband", "cord-R"),
    "cordura": ("rig",),
    "leather": ("belt", "wristband", "frame"),
    "gold": ("chain", "watchband"),
    "brass": ("adjuster", "buckle", "knuckles", "canister0", "canister1"),
    "burgundy": ("canister2",),
    "beads": ("beads",),
}
BURGUNDY = np.array([0.36, 0.035, 0.065], np.float32)
BLACKCLOTH = np.array([0.045, 0.035, 0.04], np.float32)
GOLD = np.array([0.78, 0.58, 0.24], np.float32)
BRASS = np.array([0.62, 0.48, 0.24], np.float32)
CHARCOAL = np.array([0.085, 0.085, 0.09], np.float32)
LEATHER = np.array([0.04, 0.036, 0.035], np.float32)
FATIGUE = np.array([0.24, 0.24, 0.17], np.float32)


# ---- gold art ---------------------------------------------------------------------------------

def motif(kind, size=512):
    """A gold motif's density (0..1, size x size), drawn with blackwater_ink's shapes."""
    img = Image.new("L", (size, size), 0)
    s = size / 2
    if kind == "compass":
        INK.compass_rose(img, s, s * 1.04, s * 0.78, ticks=True, fill_dark=255, fill_light=150)
    elif kind == "skull":
        d = ImageDraw.Draw(img)
        INK.cutlass(d, s * 0.25, s * 1.75, s * 1.75, s * 0.35, s * 0.55)
        INK.cutlass(d, s * 1.75, s * 1.75, s * 0.25, s * 0.35, s * 0.55)
        INK.skull(d, s, s * 0.95, s * 0.5, fill=255)
        # (the skull's sockets: ink lines and fills are inverted to holes for gold work)
        for sx in (-1, 1):
            d.ellipse((s + sx * s * 0.135 - s * 0.095, s * 0.95 - s * 0.075, s + sx * s * 0.135 + s * 0.095, s * 0.95 + s * 0.1), fill=0)
        d.polygon([(s, s * 0.95 + s * 0.11), (s - s * 0.04, s * 0.95 + s * 0.185), (s + s * 0.04, s * 0.95 + s * 0.185)], fill=0)
    elif kind == "medallion":
        d = ImageDraw.Draw(img)
        d.ellipse((4, 4, size - 4, size - 4), fill=110)
        d.ellipse((size * 0.06, size * 0.06, size * 0.94, size * 0.94), outline=255, width=int(size * 0.035))
        for k in range(16):
            a = k * math.tau / 16
            r0, r1 = size * 0.36, size * 0.44
            d.line([(s + r0 * math.cos(a), s + r0 * math.sin(a)), (s + r1 * math.cos(a), s + r1 * math.sin(a))],
                   fill=255, width=int(size * 0.02))
        INK.skull(d, s, s * 0.92, s * 0.62, fill=235)
        for sx in (-1, 1):
            d.ellipse((s + sx * s * 0.167 - s * 0.118, s * 0.92 - s * 0.09, s + sx * s * 0.167 + s * 0.118, s * 0.92 + s * 0.124), fill=20)
    a = np.asarray(img, np.float32) / 255
    return a


def gold_paint(col, dens, pos, seed, wear_amt=0.35):
    """Antique-gold work over `col` by density: brighter where solid, worn through in patches."""
    n = noise3(pos, 140, seed) * 0.5 + 0.5
    worn = np.clip((rng_noise(dens.shape, 40, seed) - 0.62) * 4, 0, 1) * wear_amt
    g = GOLD[None, None] * (0.72 + 0.35 * dens[..., None]) * (0.9 + 0.2 * n[..., None])
    a = np.clip(dens * 1.4, 0, 1) * (1 - worn)
    return blend(col, g, a), a


def decal(dens_img, az, el, az0, el0, size_deg):
    """Sample a motif placed at (az0, el0) on the head, `size_deg` across."""
    h, w = dens_img.shape
    u = (az - az0) / size_deg + 0.5
    v = 0.5 - (el - el0) / size_deg
    ok = (u > 0) & (u < 1) & (v > 0) & (v < 1)
    out = np.zeros(az.shape, np.float32)
    out[ok] = dens_img[(v[ok] * (h - 1)).astype(int), (u[ok] * (w - 1)).astype(int)]
    return out


# ---- cloth ------------------------------------------------------------------------------------

def recolor_wrap(src):
    """The shemag's red-and-white map to black with a burgundy weave: the red threads burgundy,
    the white ground near black, each texel's brightness kept for the folds' shading."""
    r, g, b = src[..., 0], src[..., 1], src[..., 2]
    lum = src.mean(-1)
    red = np.clip((r - g) * 2.4, 0, 1)
    shade = np.clip(lum / max(np.percentile(lum, 70), 1e-3), 0.25, 1.4)[..., None]
    col = BLACKCLOTH * (1 - red[..., None]) + BURGUNDY * red[..., None] * 1.25
    return np.clip(col * shade * 1.05, 0, 1)


def weave(shape, period=14, seed=0):
    """A shemagh's small check in burgundy on black (pixels), with a woven grain."""
    yy, xx = np.indices(shape).astype(np.float32)
    f = (np.floor(xx / period) + np.floor(yy / period)) % 2
    tooth = ((xx % period) < period * 0.35) & ((yy % period) < period * 0.65)
    k = np.clip(f * 0.85 + tooth * 0.4, 0, 1)
    grain = 0.88 + 0.12 * np.sin(xx * 1.9) * np.sin(yy * 1.9)
    n = rng_noise(shape, 12, seed)
    col = BLACKCLOTH[None, None] * (1 - k[..., None]) + BURGUNDY[None, None] * k[..., None]
    return col * (grain * (0.85 + 0.3 * n))[..., None], k


def paint_wrap(o, size, centre):
    """The wrap: its own map recoloured, the gold art in place by the head's angles."""
    crop = normalize_uv(o)
    src = crop_map(o["image"], crop, size) if o.get("image") else np.full((size, size, 3), 0.5, np.float32)
    col = recolor_wrap(src)
    pos, nrm, mask = raster(o, size)
    az, el = MX.head_angles(pos, np.asarray(centre))
    dens = np.zeros(mask.shape, np.float32)
    comp, sk = motif("compass"), motif("skull")
    dens = np.maximum(dens, decal(comp, az, el, 0, 30, 34))  # forehead
    dens = np.maximum(dens, decal(comp, az, el, 0, -22, 40))  # over the mouth
    for sx in (1, -1):
        dens = np.maximum(dens, decal(sk, az, el, 72 * sx, 14, 34))
    # A bordered band round the crown (two lines, a running dot between) behind the forehead's rose.
    band_el = 44 - 6 * np.cos(np.radians(az))
    behind = np.abs(az) > 22
    lines = (np.abs(el - band_el - 3.2) < 0.7) | (np.abs(el - band_el + 3.2) < 0.7)
    dots = (np.abs(el - band_el) < 1.2) & (np.mod(az, 6) < 2.2)
    dens = np.maximum(dens, ((lines | dots) & behind).astype(np.float32))
    dens *= mask
    col, gold = gold_paint(col, dens, pos, 7)
    col = dilate(col, mask)
    H = gold * 0.6 + MX.smoothstep(0.2, 0.8, src.mean(-1)) * 0.2
    nm = height_to_normal(dilate(H.astype(np.float32), mask), 1.2)
    rough = 0.92 - 0.5 * gold
    metal = 0.85 * gold
    return col, nm, dilate(rough.astype(np.float32), mask), dilate(metal.astype(np.float32), mask)


def paint_cloth(w=512, h=256):
    """The neck turns' and the back tail's cell (u along the cloth, v across it): the weave, a
    burgundy-and-gold border near each edge, darker toward the edges (the roll's folds)."""
    col, k = weave((h, w), 12, 21)
    v = np.linspace(0, 1, h, dtype=np.float32)[:, None].repeat(w, 1)
    edge = (np.abs(v - 0.08) < 0.018) | (np.abs(v - 0.92) < 0.018)
    stripe = (np.abs(v - 0.13) < 0.035) | (np.abs(v - 0.87) < 0.035)
    col = blend(col, BURGUNDY * 1.2, stripe.astype(np.float32) * 0.9)
    col = blend(col, GOLD * 0.85, edge.astype(np.float32) * 0.9)
    fold = 0.75 + 0.25 * np.sin(v * math.pi * 6 + rng_noise((h, w), 4, 22) * 3)
    col = col * fold[..., None]
    H = k * 0.3 + edge * 0.5 + (fold - 0.75) * 2
    rough = np.where(edge, 0.45, 0.93).astype(np.float32)
    metal = np.where(edge, 0.8, 0.0).astype(np.float32)
    return np.clip(col, 0, 1), height_to_normal(H.astype(np.float32), 1.5), rough, metal


def paint_sash(w=256, h=128):
    yy, xx = np.indices((h, w)).astype(np.float32)
    v = 1 - yy / h
    u = xx / w
    grain = 0.9 + 0.1 * np.sin(xx * 2.1) * np.sin(yy * 1.3)
    fold = 0.78 + 0.22 * np.sin(v * math.pi * 5 + rng_noise((h, w), 5, 31) * 4)
    col = BURGUNDY[None, None] * 1.15 * (grain * fold)[..., None]
    col = blend(col, [0.2, 0.15, 0.13], np.clip(rng_noise((h, w), 10, 32) * 2 - 1.2, 0, 1) * 0.5)
    # The fringe: the last few percent of the cloth's length (the tails run 0 at the knot to 1
    # at the hem along u: see swap_uv) as dark threads.
    fringe = (u > 0.93) & (np.sin(yy * 2.4) > 0.1)
    col = np.where(fringe[..., None], col * 0.45, col)
    H = (fold - 0.78) * 2 + fringe * 0.3
    return np.clip(col, 0, 1), height_to_normal(H.astype(np.float32), 1.5), 0.93


def swap_uv(o):
    """A lofted part's UVs (u round its section, v along it) turned so u runs along it."""
    uv = o.data.uv_layers.active.data
    a = np.empty(len(uv) * 2)
    uv.foreach_get("uv", a)
    a = a.reshape(-1, 2)[:, ::-1].copy()
    uv.foreach_set("uv", a.ravel())


# ---- garments -----------------------------------------------------------------------------------

def paint_tank(pos, nrm, mask, field):
    sh = mask.shape
    az = np.arctan2(pos[..., 0], -pos[..., 1])
    rib = 0.5 + 0.5 * np.sin(az * 260)
    col = CHARCOAL * (0.92 + 0.08 * rib[..., None])
    z = pos[..., 2]
    dust = np.clip(0.5 * noise3(pos, 14, 31) + 0.5 * noise3(pos, 45, 32), -1, 1)
    d = np.clip(dust * 0.5 + 0.1, 0, 1) * 0.35
    d += np.clip(1 - np.abs(np.abs(np.degrees(az)) - 90) / 25, 0, 1) * smoothstep(1.25, 1.36, z) * 0.3  # salt at the armpits
    col = blend(col, [0.3, 0.28, 0.25], np.clip(d, 0, 0.5))
    col = blend(col, [0.04, 0.04, 0.045], smoothstep(1.2, 1.05, z)[..., None][..., 0] * 0.5)
    f = np.zeros(sh, np.float32)
    f[mask] = field(pos[mask])
    edge = mask & (np.abs(f) < 0.007)
    col = blend(col, [0.05, 0.05, 0.055], edge.astype(np.float32) * 0.8)
    H = rib * 0.4 + edge * 0.6
    col = dilate(col, mask)
    nm = height_to_normal(dilate(H.astype(np.float32), mask), 1.4)
    return col, nm, np.full(sh, 0.9, np.float32)


def fatigues(pos):
    """Dark olive-charcoal cotton, mottled with dirt and oil (stands in for Mad Joker's camo)."""
    col = np.zeros(pos.shape, np.float32) + FATIGUE
    for f, seed, th, c, a in ((5, 41, 0.15, [0.15, 0.15, 0.12], 0.55), (9, 43, 0.35, [0.33, 0.3, 0.23], 0.4),
                              (16, 45, 0.5, [0.08, 0.08, 0.07], 0.45)):
        n = noise3(pos * [2.4, 2.4, 1.8], f, seed) + 0.25 * noise3(pos, f * 4, seed + 1)
        col = blend(col, c, smoothstep(th - 0.06, th + 0.06, n) * a)
    return col


def paint_gloves(col, pos, nrm, mask, J):
    """Black leather fingerless gloves (Mad Joker's shapes in black, a dark-brown strap)."""
    olive = MX.OLIVE
    MX.OLIVE = LEATHER * 1.4
    try:
        return MX.paint_gloves(col, pos, nrm, mask, J)
    finally:
        MX.OLIVE = olive


def paint_head(col, pos, mask, J):
    """Soot round the eyes (the goggles' shadow), so nothing pale shows through the amber."""
    for k in ("CC_Base_L_Eye", "CC_Base_R_Eye"):
        e = np.asarray(J[k], float)
        d = np.linalg.norm((pos - e) * [1, 1, 1.3], axis=-1)
        a = (1 - smoothstep(0.02, 0.04, d)) * mask
        col = blend(col, [0.04, 0.03, 0.03], a * 0.85)
    return col


def flat(color, size, seed, amount=0.12, rough=0.6, metal=0.0, scale=8, height=0.4):
    return MX.flat_cell(color, size, seed, amount, rough, metal, scale, height)


def projected(o, size, axes, img_dens, base, seed):
    """A small part's cell painted by projecting a motif onto it along its facing (x, z axes
    across it): used for the skull medallion."""
    smart_uv(o)
    pos, nrm, mask = raster(o, size)
    P = pos - np.asarray(axes[0])
    u = (P @ np.asarray(axes[1])) / axes[3] + 0.5
    v = 0.5 - (P @ np.asarray(axes[2])) / axes[3]
    ok = mask & (u > 0) & (u < 1) & (v > 0) & (v < 1)
    h, w = img_dens.shape
    dens = np.zeros(mask.shape, np.float32)
    dens[ok] = img_dens[(v[ok] * (h - 1)).astype(int), (u[ok] * (w - 1)).astype(int)]
    col = np.zeros(pos.shape, np.float32) + base
    col = col * (0.45 + 0.75 * dens[..., None])
    col = dilate(col, mask)
    nm = height_to_normal(dilate(dens, mask), 2.0)
    return col, nm


def build(objs, boots, Lc, J, top_field, head_centre, fast=False):
    """Paint every cell, move every part's UVs into its cell; the atlas material."""
    A = T.Atlas("blackwater_raider", {"cells": CELLS})
    MX.CELLS = CELLS
    k = 2 if fast else 1
    skin = objs["skin"]
    part = D.part_of_faces(skin)
    imgs = {m.name.replace("part-", ""): (m.get("image", ""), m.get("normal_image", "")) for m in skin.data.materials}
    sheets = {k: np.clip(v * 1.3, 0, 1) ** 0.8 for k, v in INK.sheets().items()}
    for name, size in (("head", 1024 // k), ("arm", 2048 // k), ("body", 512 // k)):
        fm = part == name
        if not fm.any():
            continue
        pos, nrm, mask = raster(skin, size, fm)
        img, nimg = imgs.get(name, ("", ""))
        col = load(img, size) if img else np.zeros((size, size, 3), np.float32) + [0.62, 0.45, 0.35]
        col = np.clip(col * 0.72 + np.array([0.24, 0.16, 0.11], np.float32), 0, 1)  # a sunburnt sailor's tan
        rough = np.full((size, size), 0.5, np.float32)
        if name == "head":
            col = paint_head(col, pos, mask, J)
        if name in ("arm", "body"):
            col, ink = MX.paint_tattoos(col, pos, mask, Lc, sheets)
        if name == "arm":
            col, gm = paint_gloves(col, pos, nrm, mask, J)
            rough = rough * (1 - gm) + 0.55 * gm
        col = dilate(col, mask)
        normal = load(nimg, size // 2) if nimg else flat_normal(size // 2)
        m2 = mask.reshape(size // 2, 2, size // 2, 2).all(axis=(1, 3))
        A.paste(name, color=col, normal=dilate(normal, m2), rough=dilate(rough, mask))
        MX.uv_into(skin, name, fm)
    legf = part == "leg"
    if legf.any():
        MX.uv_into(skin, "body", legf)
    uv_into = MX.uv_into
    # The wrap.
    w = objs["wrap-head"]
    col, nm, rough, metal = paint_wrap(w, 1024 // k, head_centre)
    A.paste("wrap", color=col, normal=nm, rough=rough, metal=metal)
    uv_into(w, "wrap")
    # The neck turns and the back tail (their loft UVs, turned to run along the cloth).
    col, nm, rough, metal = paint_cloth()
    A.paste("cloth", color=col, normal=nm, rough=rough, metal=metal)
    for key in ("wrap-neck-upper", "wrap-neck-lower", "backtail"):
        swap_uv(objs[key])
        uv_into(objs[key], "cloth")
    col, nm, rough = paint_sash()
    A.paste("sash", color=col, normal=nm, rough=rough)
    for key in ("sash", "sashknot", "sashtail0", "sashtail1"):
        if key.startswith("sashtail"):
            swap_uv(objs[key])
        else:
            smart_uv(objs[key])
        uv_into(objs[key], "sash")
    # The tank.
    top = objs["top"]
    smart_uv(top)
    pos, nrm, mask = raster(top, 512 // k)
    col, nm, rough = paint_tank(pos, nrm, mask, top_field)
    A.paste("top", color=col, normal=nm, rough=rough)
    uv_into(top, "top")
    # The trousers (Mad Joker's painter with the fatigues for its camo) and the cargo pockets.
    camo = MX.camo
    MX.camo = fatigues
    try:
        smart_uv(objs["trousers"], 0.006)
        pos, nrm, mask = raster(objs["trousers"], 2048 // k)
        col, nm, rough = MX.paint_trousers(pos, nrm, mask, Lc)
    finally:
        MX.camo = camo
    A.paste("trousers", color=col, normal=nm, rough=rough)
    uv_into(objs["trousers"], "trousers")
    pockets = [o for key, o in objs.items() if key.startswith(("pocket", "flap-"))]
    for o in pockets:
        smart_uv(o)
        uv = o.data.uv_layers.active.data
        a = np.empty(len(uv) * 2)
        uv.foreach_get("uv", a)
        uv.foreach_set("uv", (0.42 + a * 0.16).ravel())
        uv_into(o, "trousers")
    # Sourced maps.
    o = objs["pouches"]
    crop = normalize_uv(o)
    src = crop_map(o["image"], crop, 512)
    col = np.clip(src * [0.62, 0.56, 0.54], 0, 1)  # aged, darker leather
    A.paste("pouches", color=col, normal=load(o["normal_image"], 256) if o.get("normal_image") else flat_normal(256),
            rough=0.72)
    uv_into(o, "pouches")
    o = objs["skullpouch"]
    crop = normalize_uv(o)
    src = crop_map(o["image"], crop, 512)
    A.paste("skullpouch", color=np.clip(src * 0.8, 0, 1),
            normal=load(o["normal_image"], 256) if o.get("normal_image") else flat_normal(256), rough=0.72)
    uv_into(o, "skullpouch")
    o = objs["pendant"]
    crop = normalize_uv(o)
    img = o.get("image") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "sources", "bw_wheel", "textures",
                                         "material_0_diffuse.png")
    src = crop_map(img, crop, 512)
    lum = src.mean(-1, keepdims=True)
    col = np.clip(GOLD[None, None] * (0.35 + 1.1 * lum), 0, 1)
    A.paste("pendant", color=col, normal=height_to_normal(lum[..., 0], 2.0), rough=0.35, metal=1.0)
    uv_into(o, "pendant")
    # The skull medallion on the wheel's hub (the motif projected along y).
    m = objs["medallion"]
    P = np.asarray([*m.data.vertices[0].co])
    cen = np.array([0.0, 0.0, 0.0])
    from skinlib import verts
    V = verts(m)
    cen = (V.max(0) + V.min(0)) / 2
    col, nm = projected(m, 256, (cen, (1, 0, 0), (0, 0, 1), np.ptp(V[:, 0]) * 1.02), motif("medallion", 256), GOLD, 3)
    A.paste("medallion", color=col, normal=nm, rough=0.35, metal=1.0)
    uv_into(m, "medallion")
    # The boots: black, black laces.
    import sakura_tex as ST
    pink = ST.PINK
    ST.PINK = np.array([0.05, 0.05, 0.055], np.float32)
    try:
        col, nm, rough, metal = ST.paint_boot(256)
    finally:
        ST.PINK = pink
    A.paste("boots", color=col, normal=nm, rough=rough, metal=metal)
    for b in boots["objects"]:
        uv_into(b, "boots")
    # Small cells.
    h = 128
    for cell, args in (("leather", (LEATHER, h, 93, 0.25, 0.5, 0.0, 4)),
                       ("gold", (GOLD, h, 94, 0.15, 0.3, 1.0, 6, 0.15)),
                       ("brass", (BRASS, h, 95, 0.22, 0.42, 1.0, 5, 0.2)),
                       ("burgundy", (BURGUNDY * 1.3, h, 96, 0.15, 0.4, 0.2, 6, 0.1)),
                       ("beads", ([0.12, 0.08, 0.05], h, 97, 0.3, 0.5, 0.0, 3, 0.4)),
                       ("lens", ([0.85, 0.42, 0.04], h, 98, 0.04, 0.08, 0.3, 4, 0.0)),
                       ("frame", ([0.03, 0.03, 0.032], h, 99, 0.1, 0.45, 0.0, 4, 0.1))):
        col, nm, rough, metal = flat(*args)
        A.paste(cell, color=col, normal=nm, rough=rough, metal=metal)
    yy, xx = np.indices((h, h)).astype(np.float32)
    web = 0.5 + 0.5 * np.sin(yy * 1.2) * np.sin(xx * 0.5)
    A.paste("webbing", color=LEATHER * 1.3 * (0.8 + 0.4 * web[..., None]), normal=height_to_normal(web * 0.5, 2.0), rough=0.85)
    cw = 0.5 + 0.5 * np.sin(xx * 1.7) * np.sin(yy * 1.7)
    A.paste("cordura", color=np.array([0.06, 0.06, 0.062]) * (0.8 + 0.4 * cw[..., None]), normal=height_to_normal(cw * 0.5, 2.0),
            rough=0.9)
    # The watch face: a gold bezel, a cream dial with a compass rose, dark hands.
    wd = motif("compass", h)
    r = np.hypot(xx - h / 2, yy - h / 2) / (h / 2)
    face = np.where((r < 0.78)[..., None], np.array([0.85, 0.8, 0.66]) * (1 - 0.6 * wd[..., None]), GOLD * (0.8 + 0.3 * (1 - r))[..., None])
    A.paste("watch", color=np.clip(face, 0, 1), normal=height_to_normal((r > 0.78).astype(np.float32), 2.0),
            rough=np.where(r < 0.78, 0.15, 0.3).astype(np.float32), metal=np.where(r < 0.78, 0.0, 1.0).astype(np.float32))
    done = {id(o) for o in [skin, w, top, objs["trousers"], objs["pouches"], objs["skullpouch"], objs["pendant"], m]
            + pockets + [objs[x] for x in ("wrap-neck-upper", "wrap-neck-lower", "backtail", "sash", "sashknot",
                                           "sashtail0", "sashtail1")]}
    for key, o in objs.items():
        if id(o) in done:
            continue
        if key == "goggle-lens":
            cell = "lens"
        elif key == "goggle-frame" or key == "head-core":
            cell = "frame"
        elif key == "watchface":
            cell = "watch"
        else:
            cell = next((c for c, names in GEAR.items() if any(key.startswith(n) for n in names)), "leather")
        if key == "watchface":
            # The dial: a planar projection of the face's top onto the cell.
            smart_uv(o)
        else:
            smart_uv(o)
        uv_into(o, cell)
    A.done = set(CELLS)
    mat = A.material()
    for o in list(objs.values()) + list(boots["objects"]):
        o.data.materials.clear()
        o.data.materials.append(mat)
    return mat
