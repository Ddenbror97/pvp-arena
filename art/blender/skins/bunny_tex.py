"""
Battle Bunny's textures (bunny.py): one atlas (2048 colour / 1024 normal / 512 metal-rough). Every
part's UVs are rastered to its bind-space positions, so the paint is placed on the body in 3D (as
The Champion's, champion_tex).

  plush     the suit, head, ears, lids, collar: candy-pink pile in two tones; the pile itself is
            BannedSteak's Teddy Bear normal map (`sources/bb_teddy_hi`, CC BY; a clean square of
            its plush) laid on by position, so it has no UV seams to follow; matted where it rubs
            (elbows, knees, the seat, the palms), dust and grey-brown dirt rising from the boots
  seams     sewn where a costume maker would put them: up the front (a zip from the belly panel
            to the collar), down the back, the sides, round the shoulders (raglan), under the
            arms, the inside and outside of the legs, round the wrists; each a pressed groove with
            a running stitch either side; the head's crown seam, the face's muzzle panel and the
            ears' roots
  gloves    the hands a deeper pink, the palms and finger pads reinforced in rosy suede with a
            stitched border and a paw pad, ribbed cuffs (hectopod's knit normal map, `bb_teddies`)
  face      a pale-pink muzzle, a stitched mouth below the nose, an X-stitched repair under the
            right eye, felt lids with a dark lash stitch; glossy bead eyes with a highlight
  belly     off-white plush, its perimeter stitched twice, greyed where it is handled
  patches   original repair art: a denim square with cross stitches (left knee), a mint gingham
            oval (right elbow), a yellow carrot appliqué (back, left)
  boots     pink suede uppers, a charcoal rubber toe cap, heel counter and lug sole, white laces
  belt      the Falcon belt's own map, darkened to a worn black; the pouches coyote tan
"""
import math
import os

import bpy
import numpy as np
from PIL import Image, ImageDraw

import skinlib as S
import skintex as T
import sakura_design as D
import sakura_geo as G
from sakura_tex import raster, dilate, load, flat_normal, height_to_normal, blend, rng_noise, noise3, smooth01
from champion_tex import uv_into as _uv_into, smart_uv, limb_coords, flat_cell

U = 1 / 8
CELLS = {
    "arm": (0, 4 * U, 4 * U, 1), "body": (4 * U, 4 * U, 1, 1), "leg": (0, U, 3 * U, 4 * U),
    "head": (3 * U, 2 * U, 5 * U, 4 * U), "ears": (5 * U, 2 * U, 7 * U, 4 * U), "neck": (7 * U, 3 * U, 1, 4 * U),
    "tail": (7 * U, 2 * U, 1, 3 * U), "belly": (3 * U, 0, 5 * U, 2 * U), "boots": (5 * U, U, 6 * U, 2 * U),
    "belt": (6 * U, U, 7 * U, 2 * U), "pouch": (7 * U, U, 1, 2 * U), "patch": (5 * U, 0, 6 * U, U),
    "eye": (6 * U, 0, 6.5 * U, U / 2), "nose": (6.5 * U, 0, 7 * U, U / 2), "teeth": (6 * U, U / 2, 6.5 * U, U),
    "brow": (6.5 * U, U / 2, 7 * U, U), "collar": (7 * U, 0, 1, U), "lid": (0, 0, U, U), "inner": (U, 0, 2 * U, U),
    "spare": (2 * U, 0, 3 * U, U),
}

PINK = np.array([0.86, 0.34, 0.55], np.float32)       # the suit (sRGB-ish, as painted)
PINK_DEEP = np.array([0.74, 0.25, 0.45], np.float32)  # the gloves, the shadowed tone
PINK_PALE = np.array([0.96, 0.72, 0.80], np.float32)  # the inner ears, the muzzle
CREAM = np.array([0.93, 0.90, 0.84], np.float32)      # the belly panel, the tail, the teeth
SUEDE = np.array([0.62, 0.30, 0.38], np.float32)      # the palms
THREAD = np.array([0.98, 0.86, 0.90], np.float32)
DARK_THREAD = np.array([0.20, 0.07, 0.12], np.float32)
DIRT = np.array([0.36, 0.30, 0.27], np.float32)
PILE_SRC = os.path.join(S.HERE, "sources", "bb_teddy_hi", "textures", "BearMaterial_normal.png")
PILE_CROP = (365, 100, 633, 368)  # a clean square of the bear's plush (no island edge in it)
KNIT_SRC = os.path.join(S.HERE, "sources", "bb_teddies", "textures", "fabric_brown_normal.png")


def uv_into(o, cell, face_mask=None, inset=3 / 2048):
    import champion_tex as CT
    old = CT.CELLS
    CT.CELLS = CELLS
    try:
        _uv_into(o, cell, face_mask, inset)
    finally:
        CT.CELLS = old


def smoothstep(e0, e1, x):
    t = np.clip((np.asarray(x, np.float32) - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


# ---- the plush --------------------------------------------------------------------------------------

_PILE = {}


def pile_tile():
    """The bear's plush as slopes (dH/dx, dH/dy) from its normal map, mirrored to tile."""
    if "g" not in _PILE:
        n = np.asarray(Image.open(PILE_SRC).convert("RGB").crop(PILE_CROP)).astype(np.float32) / 255 * 2 - 1
        gx = -n[..., 0] / np.maximum(n[..., 2], 0.3)
        gy = n[..., 1] / np.maximum(n[..., 2], 0.3)
        g = np.stack([gx, gy], -1)
        g -= g.mean((0, 1))
        _PILE["g"] = g
        k = np.asarray(Image.open(KNIT_SRC).convert("RGB")).astype(np.float32) / 255 * 2 - 1
        _PILE["knit"] = np.stack([-k[..., 0] / np.maximum(k[..., 2], 0.3), k[..., 1] / np.maximum(k[..., 2], 0.3)], -1)
    return _PILE["g"]


def tri_sample(img, pos, nrm, mask, tile):
    """Sample a (h, w, ...) tile by position: the plane the normal faces most, mirrored repeat
    every `tile` metres (no seam where the UVs break)."""
    h, w = img.shape[:2]
    a = np.abs(nrm)
    ax = np.argmax(a, -1)
    uu = np.where(ax == 0, pos[..., 1], pos[..., 0])
    vv = np.where(ax == 2, pos[..., 1], pos[..., 2])

    def mir(x, n):
        f = (x / tile) % 2.0
        f = np.where(f > 1, 2 - f, f)
        return np.clip((f * (n - 1)).astype(int), 0, n - 1)
    out = img[mir(vv, h), mir(uu, w)]
    out[~mask] = 0
    return out


def plush(pos, nrm, mask, base, deep=None, seed=0, pile=1.0, tile=0.035, mottle=0.08):
    """(colour, slope x, slope y, roughness) of pink pile fabric: two tones in soft clouds, the
    pile's own light and dark, and its slopes."""
    deep = PINK_DEEP if deep is None else deep
    P = pos.reshape(-1, 3)
    cloud = (noise3(P, 18, seed) * 0.6 + noise3(P, 55, seed + 1) * 0.4).reshape(mask.shape)
    t = smoothstep(-0.6, 0.9, cloud) * mottle * 4
    col = base[None, None] * (1 - t[..., None] * 0.5) + deep[None, None] * (t[..., None] * 0.5)
    g = tri_sample(pile_tile(), pos, nrm, mask, tile) * pile
    lum = 1.0 + 0.06 * (g[..., 0] + g[..., 1]) - 0.025 * np.abs(g[..., 0])
    fine = noise3(P, 900, seed + 2).reshape(mask.shape)
    col = col * (lum + 0.035 * fine)[..., None]
    rough = np.full(mask.shape, 0.9, np.float32) - 0.04 * smoothstep(0.4, 1.0, cloud)
    return col.astype(np.float32), g[..., 0].astype(np.float32), g[..., 1].astype(np.float32), rough.astype(np.float32)


def seam(d, s, width=0.0024, stitch_off=0.0042, pitch=0.0062, groove=1.0):
    """A sewn seam at signed distance d (m) with s along it (m): (groove depth 0..1, stitch
    coverage 0..1)."""
    g = np.exp(-(d / width) ** 2) * groove
    dash = ((s / pitch) % 1.0) < 0.58
    st = (np.abs(np.abs(d) - stitch_off) < 0.00085) & dash
    return g.astype(np.float32), st.astype(np.float32)


def apply_seam(col, Hh, g, st, thread=THREAD, depth=1.0):
    col = col * (1 - 0.22 * g[..., None])
    col = blend(col, thread * 0.95, st * 0.85)
    return col, Hh - 0.0014 * depth * g + 0.0005 * st


def dirt_field(pos, mask, seed, Lc):
    """Where the costume is dirty: low on the legs (rising from the boots), the knees, the seat,
    the elbows, the cuffs; broken up."""
    P = pos.reshape(-1, 3)
    n = (noise3(P, 40, seed) * 0.6 + noise3(P, 140, seed + 1) * 0.4).reshape(mask.shape)
    z = pos[..., 2]
    low = smoothstep(0.55, 0.22, z)
    knee = np.zeros(mask.shape, np.float32)
    for side in ("Left", "Right"):
        k = Lc[side + "Leg"]
        knee = np.maximum(knee, np.exp(-np.sum((pos - (k + [0, -0.06, 0])) ** 2, -1) / 0.06 ** 2))
        e = Lc[side + "ForeArm"]
        knee = np.maximum(knee, 0.7 * np.exp(-np.sum((pos - (e + [0, 0.05, -0.02])) ** 2, -1) / 0.05 ** 2))
    seat = np.exp(-np.sum(((pos - [0, 0.12, 0.95]) / [0.14, 0.08, 0.1]) ** 2, -1))
    f = np.clip(0.7 * low + 0.6 * knee + 0.4 * seat, 0, 1)
    return np.clip(f * (0.55 + 0.6 * smoothstep(-0.3, 0.6, n)), 0, 1).astype(np.float32)


def finish(col, gx, gy, Hh, rough, mask, strength=1.0, size=None):
    """Colour, normal (the pile's slopes plus the painted height's), roughness; dilated. The
    normal at half size."""
    hx = np.gradient(Hh, axis=1)
    hy = np.gradient(Hh, axis=0)
    px = size or Hh.shape[0]
    # Height in metres per texel: the texel's size is about 1/px of the cell's span (~0.5 m).
    k = px / 0.5
    nx = gx * 0.28 * strength + hx * k * 1.0
    ny = gy * 0.28 * strength - hy * k * 1.0
    v = np.dstack([-nx, ny, np.ones_like(nx)])
    v /= np.linalg.norm(v, axis=-1, keepdims=True)
    nm = (v * 0.5 + 0.5).astype(np.float32)
    h = nm.shape[0] // 2
    m2 = mask.reshape(h, 2, h, 2).any(axis=(1, 3))
    nm2 = nm.reshape(h, 2, h, 2, 3).mean(axis=(1, 3))
    nm2 /= np.linalg.norm(nm2 * 2 - 1, axis=-1, keepdims=True) * 0 + 1
    return dilate(np.clip(col, 0, 1), mask), dilate(nm2, m2), dilate(rough, mask)


# ---- the suit's seams by part ---------------------------------------------------------------------


def body_paint(pos, nrm, mask, Lc, J, seed):
    col, gx, gy, rough = plush(pos, nrm, mask, PINK, seed=seed)
    Hh = np.zeros(mask.shape, np.float32)
    x, y, z = pos[..., 0], pos[..., 1], pos[..., 2]
    # The zip up the front from the belly panel's top to the collar: a dark tape, silver teeth.
    zipm = (np.abs(x) < 0.009) & (y < 0) & (z > 1.38) & (z < 1.70)
    teeth = zipm & (np.abs(x) < 0.0045) & (((z / 0.0042) % 1.0) < 0.55)
    col = np.where(zipm[..., None], np.array([0.12, 0.08, 0.1])[None, None], col)
    col = np.where(teeth[..., None], np.array([0.72, 0.72, 0.76])[None, None], col)
    Hh = np.where(zipm, Hh + 0.0006, Hh)
    g, st = seam(np.abs(x) - 0.0125, z)
    side = (y < 0) & (z > 1.38) & (z < 1.70)
    col, Hh = apply_seam(col, Hh, g * side, st * side)
    # The back's centre seam.
    back = (y > 0.02) & (z > 0.98) & (z < 1.70)
    g, st = seam(x, z)
    col, Hh = apply_seam(col, Hh, g * back, st * back)
    # Side seams: where the torso turns from front to back (y about its middle), at its sides.
    yc = 0.02 + 0.0 * z
    sidem = (np.abs(x) > 0.1) & (z > 1.0) & (z < 1.45)
    g, st = seam(y - yc, z)
    col, Hh = apply_seam(col, Hh, g * sidem, st * sidem)
    rough = np.where(zipm, 0.45, rough)
    return col, gx, gy, Hh, rough, zipm.astype(np.float32)


def arm_paint(pos, nrm, mask, Lc, seed, dom_hand):
    col, gx, gy, rough = plush(pos, nrm, mask, PINK, seed=seed)
    Hh = np.zeros(mask.shape, np.float32)
    for side, sx in (("Left", 1), ("Right", -1)):
        m = mask & ((pos[..., 0] * sx) > 0.05)
        sh, el, wr = Lc[side + "Arm"], Lc[side + "ForeArm"], Lc[side + "Hand"]
        t1, a1 = limb_coords(pos, sh, el)
        t2, a2 = limb_coords(pos, el, wr)
        upper = m & (t1 <= 1.0)
        fore = m & (t1 > 1.0)
        L1 = np.linalg.norm(el - sh)
        L2 = np.linalg.norm(wr - el)
        # Raglan: a ring round the top of the arm.
        d = (t1 - 0.12) * L1
        g, st = seam(d, np.radians(a1) * 0.06)
        col, Hh = apply_seam(col, Hh, g * upper * (t1 < 0.35), st * upper * (t1 < 0.35))
        # Under the arm: the seam along its underside (the normal pointing most down/back).
        u1 = (sh - el) / L1
        nd = nrm - (nrm @ u1)[..., None] * u1
        nd /= np.maximum(np.linalg.norm(nd, axis=-1, keepdims=True), 1e-6)
        under = np.arccos(np.clip(-nd[..., 2] * 0.85 + nd[..., 1] * 0.5, -1, 1)) * 0.045
        g, st = seam(under, t1 * L1)
        both = m & (t2 < 0.86)
        col, Hh = apply_seam(col, Hh, g * both, st * both)
        # The ribbed cuff over the wrist (t2 0.86..0.98), then the glove.
        cuff = m & (t2 > 0.84) & (t2 < 0.985) & ~dom_hand
        knit = tri_sample(_PILE.get("knit", pile_tile() * 0) if "knit" in _PILE else np.zeros((4, 4, 2), np.float32),
                          pos, nrm, mask, 0.03)
        gx = np.where(cuff, knit[..., 0] * 0.6, gx)
        gy = np.where(cuff, knit[..., 1] * 0.6, gy)
        col = np.where(cuff[..., None], col * 0.93, col)
        ring = np.abs(t2 - 0.84) * L2
        g, st = seam(ring, np.radians(a2) * 0.05, stitch_off=0.0035)
        col, Hh = apply_seam(col, Hh, g * m, st * m)
    return col, gx, gy, Hh, rough


def hand_paint(col, gx, gy, Hh, rough, pos, nrm, mask, Lc, hand, seed):
    """The gloves: deeper pink, suede palms and finger pads with a stitched border and a paw pad,
    lightly grimed."""
    P = pos.reshape(-1, 3)
    for side, sx in (("Left", 1), ("Right", -1)):
        m = hand & ((pos[..., 0] * sx) > 0)
        if not m.any():
            continue
        w = Lc[side + "Hand"]
        mid = Lc[side + "FMid1"]
        thumb = Lc[side + "FThumb2"]
        ax = (mid - w) / np.linalg.norm(mid - w)
        # The palm's normal: away from the back of the hand (the back faces up and out in the
        # bind pose); across from the index to the pinky.
        across = Lc[side + "FIndex1"] - Lc[side + "FPinky1"]
        across /= np.linalg.norm(across)
        pn = np.cross(ax, across) * sx
        if pn[2] > 0:
            pn = -pn
        g2 = plush(pos, nrm, mask, PINK_DEEP * 1.04, PINK_DEEP * 0.88, seed=seed + 7, pile=0.7, tile=0.035)
        col = np.where(m[..., None], g2[0], col)
        gx = np.where(m, g2[1], gx)
        gy = np.where(m, g2[2], gy)
        facing = nrm @ pn
        palm = m & (facing > 0.25)
        edge = m & (np.abs(facing - 0.25) < 0.06)
        n2 = noise3(P, 300, seed + 9).reshape(mask.shape)
        suede = SUEDE[None, None] * (0.92 + 0.08 * n2[..., None])
        col = np.where(palm[..., None], suede, col)
        gx = np.where(palm, gx * 0.25, gx)
        gy = np.where(palm, gy * 0.25, gy)
        rough = np.where(palm, 0.78, rough)
        dash = (((pos[..., 0] + pos[..., 1] + pos[..., 2]) / 0.004) % 1.0) < 0.55
        col = blend(col, THREAD * 0.9, (edge & dash) * 0.8)
        # A paw pad in the middle of the palm: a rounded heart of darker suede.
        c = w + ax * 0.045 + pn * 0.01
        q = pos - c
        a1 = q @ ax
        a2 = q @ across
        r = np.sqrt((a1 / 0.026) ** 2 + (a2 / 0.03) ** 2)
        pad = palm & (r < 1.0)
        col = np.where(pad[..., None], SUEDE * 0.78, col)
        Hh = np.where(pad, Hh + 0.0008 * (1 - r ** 2), Hh)
        # The grip's wear: grey on the palm and the finger pads.
        wear = palm * smoothstep(-0.2, 0.7, n2) * 0.35
        col = blend(col, DIRT * 1.1, wear)
    return col, gx, gy, Hh, rough


def leg_paint(pos, nrm, mask, Lc, seed):
    col, gx, gy, rough = plush(pos, nrm, mask, PINK, seed=seed)
    Hh = np.zeros(mask.shape, np.float32)
    for side, sx in (("Left", 1), ("Right", -1)):
        m = mask & ((pos[..., 0] * sx) > 0)
        hip, knee, ank = Lc[side + "UpLeg"], Lc[side + "Leg"], Lc[side + "Foot"]
        t1, a1 = limb_coords(pos, hip, knee)
        L1 = np.linalg.norm(knee - hip)
        # Inseam: the side facing the other leg; outseam: the outside.
        for target, w in ((-sx, 1.0), (sx, 1.0)):
            nd = nrm.copy()
            nd[..., 2] = 0
            nd /= np.maximum(np.linalg.norm(nd, axis=-1, keepdims=True), 1e-6)
            ang = np.arccos(np.clip(nd[..., 0] * target, -1, 1)) * 0.07
            g, st = seam(ang, pos[..., 2])
            ok = m & (pos[..., 2] < hip[2] - 0.02 if target == -sx else m & (pos[..., 2] < hip[2] + 0.08))
            col, Hh = apply_seam(col, Hh, g * ok, st * ok)
        # A worn, matted knee (lighter, the pile flattened).
        kn = np.exp(-np.sum((pos - (knee + [0, -0.055, 0])) ** 2, -1) / 0.045 ** 2) * m
        gx = gx * (1 - 0.6 * kn)
        gy = gy * (1 - 0.6 * kn)
        col = col * (1 + 0.08 * kn[..., None])
    return col, gx, gy, Hh, rough


# ---- the head and face ----------------------------------------------------------------------------


def head_paint(pos, nrm, mask, centre, eyes, nose, seed):
    col, gx, gy, rough = plush(pos, nrm, mask, PINK, seed=seed)
    Hh = np.zeros(mask.shape, np.float32)
    x, y, z = pos[..., 0] - centre[0], pos[..., 1] - centre[1], pos[..., 2] - centre[2]
    nc = nose.mean(0)
    # The muzzle panel: pale pink, round the nose and down to the chin; a seam round it.
    q = pos - (nc + [0, 0.02, -0.018])
    r = np.sqrt((q[..., 0] / 0.062) ** 2 + (q[..., 2] / 0.052) ** 2) * (y < 0.0)
    r = np.where(y < 0.0, r, 9)
    mz = r < 1.0
    col = np.where(mz[..., None], plush(pos, nrm, mask, PINK_PALE, PINK_PALE * 0.9, seed + 3, pile=0.8)[0], col)
    g, st = seam((r - 1.0) * 0.06, np.arctan2(q[..., 2], q[..., 0]) * 0.06)
    col, Hh = apply_seam(col, Hh, g * (y < 0.0), st * (y < 0.0))
    # The crown seam, front to back over the top.
    top = (z > 0.03) & ~mz
    g, st = seam(x, y)
    col, Hh = apply_seam(col, Hh, g * top, st * top)
    # The mouth: from under the nose down 1.2 cm, then two curves out (a stitched w), dark thread.
    from sakura_tex import stroke
    bot = nc + [0, -0.004, -0.012]
    path_c = np.array([nc + [0, -0.008, -0.004], bot])
    cov = stroke(pos, mask, path_c, 0.0032, 0.0032)
    for s in (-1, 1):
        path = np.array([bot, bot + [s * 0.008, 0.001, -0.006], bot + [s * 0.018, 0.004, -0.006],
                         bot + [s * 0.026, 0.008, 0.0]])
        cov = np.maximum(cov, stroke(pos, mask, path, 0.0032, 0.0026))
    # (Wide enough to read at play distance: at 1.8 mm it vanished behind the teeth.)
    col = blend(col, DARK_THREAD * 0.8, np.clip(cov * 1.3, 0, 1))
    Hh -= 0.0012 * cov
    # An X-stitched repair under the right eye (the costume's mark): a small square of paler
    # felt with two crossing stitches.
    er = eyes[np.argmin(eyes[:, 0])] + [0.0, -0.004, -0.034]
    q = pos - er
    sq = (np.abs(q[..., 0]) < 0.014) & (np.abs(q[..., 2]) < 0.012) & (y < 0)
    col = np.where(sq[..., None], np.array([0.93, 0.66, 0.74])[None, None] * col.mean(-1, keepdims=True) / col.mean() * 0 +
                   PINK_PALE * 0.95, col)
    Hh = np.where(sq, Hh + 0.0004, Hh)
    xs = (np.abs(np.abs(q[..., 0]) - np.abs(q[..., 2]) * 1.1) < 0.0012) & sq
    col = blend(col, DARK_THREAD, xs * 0.9)
    edge = sq & ((np.abs(np.abs(q[..., 0]) - 0.012) < 0.0009) | (np.abs(np.abs(q[..., 2]) - 0.010) < 0.0009)) & \
        ((((q[..., 0] + q[..., 2]) / 0.004) % 1.0) < 0.55)
    col = blend(col, DARK_THREAD * 1.5, edge * 0.8)
    # Grime: a little round the mouth and under the chin.
    d = smoothstep(0.02, -0.07, z) * 0.25 * smoothstep(-0.3, 0.7, noise3(pos.reshape(-1, 3), 60, seed).reshape(mask.shape))
    col = blend(col, DIRT, d)
    return col, gx, gy, Hh, rough


def ears_paint(pos, nrm, mask, inner_mask, roots, seed):
    col, gx, gy, rough = plush(pos, nrm, mask, PINK, seed=seed)
    Hh = np.zeros(mask.shape, np.float32)
    pale = plush(pos, nrm, mask, PINK_PALE, PINK_PALE * 0.92, seed + 5, pile=0.5)
    col = np.where(inner_mask[..., None], pale[0], col)
    gx = np.where(inner_mask, pale[1], gx)
    gy = np.where(inner_mask, pale[2], gy)
    # The ears' roots: a stitched ring (repaired: one side in a darker thread).
    for k, rt in enumerate(roots):
        d = np.linalg.norm(pos - rt, axis=-1)
        g, st = seam(d - 0.03, np.arctan2(pos[..., 1] - rt[1], pos[..., 0] - rt[0]) * 0.03)
        col, Hh = apply_seam(col, Hh, g, st, thread=THREAD if k == 0 else DARK_THREAD * 2.0)
    return col, gx, gy, Hh, rough


def eye_cell(size=128):
    """Glossy black bead with a warm rim and a soft highlight (the eyes' UVs: smart-projected;
    the highlight is placed in 3D, see build)."""
    col = np.zeros((size, size, 3), np.float32) + 0.025
    return col


# ---- small cells -----------------------------------------------------------------------------------


def felt_cell(color, size=128, seed=1, rough=0.85):
    col, nm, ro, me = flat_cell(color, size, seed, 0.1, rough, 0.0, 6, 0.3)
    return col, nm, ro, me


def boot_paint(size=512, rings=17):
    """The combat boot (sakura_design.combat_boot's UVs: u round from the heel, 0.5 at the front;
    v up the rings): pink suede uppers, charcoal rubber toe cap, heel counter and lug sole, white
    laces over a pink tongue with dark eyelets, scuffs and dust low down."""
    h = w = size
    v, u = np.mgrid[0:h, 0:w].astype(np.float32)
    v = 1 - (v + 0.5) / h
    u = (u + 0.5) / w
    ring = v * (rings - 1)
    grain = rng_noise((h, w), 3, 231) * 0.6 + rng_noise((h, w), 12, 232) * 0.4
    col = PINK[None, None] * 0.92 * (0.88 + 0.22 * grain[..., None])
    Hh = grain * 0.12
    rough = np.full((h, w), 0.82, np.float32)
    fu = np.abs(u - 0.5)
    rubber = np.array([0.08, 0.075, 0.08], np.float32)
    sole = ring < 2.0
    lug = (np.sin(ring * np.pi * 6) > 0.1) & sole
    col = np.where(sole[..., None], rubber * (0.9 + 0.3 * lug[..., None]), col)
    Hh = np.where(sole, lug * 0.8, Hh)
    rough = np.where(sole, 0.88, rough)
    cap = (ring >= 2) & (ring < 5.0) & (fu < 0.24)
    heel = (ring >= 2) & (ring < 6.0) & (fu > 0.34)
    col = np.where((cap | heel)[..., None], rubber * 1.6 * (0.9 + 0.2 * grain[..., None]), col)
    rough = np.where(cap | heel, 0.6, rough)
    edge = ((np.abs(ring - 5.0) < 0.07) & (fu < 0.24)) | ((np.abs(ring - 6.0) < 0.07) & (fu > 0.34))
    st = edge & (np.sin((u + v) * 700) > 0)
    col = np.where(st[..., None], THREAD * 0.9, col)
    welt = (ring >= 2.0) & (ring < 2.6) & (np.sin(u * 900) > 0)
    col = np.where(welt[..., None], THREAD * 0.7, col)
    lw = 0.06
    s = (u - 0.5) / lw
    lacing = (np.abs(s) < 1.25) & (ring > 4.6) & (ring < 12.0)
    col = np.where(lacing[..., None], PINK_DEEP * 0.8, col)
    pitch = 0.75
    t = ((ring - 4.6) / pitch) % 1.0
    l1 = np.abs(s - (2 * t - 1))
    l2 = np.abs(s + (2 * t - 1))
    lace = lacing & (np.abs(s) < 1.0) & ((l1 < 0.16) | (l2 < 0.16))
    col = np.where(lace[..., None], np.array([0.94, 0.93, 0.9]) * (0.85 + 0.15 * np.sin(ring * 40)[..., None]), col)
    Hh = np.where(lace, 1.0, Hh)
    eyelet = lacing & (np.abs(np.abs(s) - 1.12) < 0.1) & (np.abs(t) < 0.12)
    col = np.where(eyelet[..., None], np.array([0.15, 0.15, 0.17]), col)
    metal = np.where(eyelet, 0.9, 0.0).astype(np.float32)
    # The collar's pull tab at the back.
    tab = (fu > 0.47) & (ring > 12.5)
    col = np.where(tab[..., None], rubber * 1.4, col)
    dust = smoothstep(7, 2, ring) * (0.3 + 0.5 * rng_noise((h, w), 20, 233))
    col = blend(col, DIRT * 1.2, dust * 0.5)
    return np.clip(col, 0, 1).astype(np.float32), height_to_normal(Hh[::2, ::2].astype(np.float32), 2.5), rough, metal


def patch_art(kind, size=128):
    """A patch's own art in its plane (-1..1 square): (colour, height)."""
    y, x = np.mgrid[0:size, 0:size].astype(np.float32)
    x = (x + 0.5) / size * 2 - 1
    y = 1 - (y + 0.5) / size * 2
    n = rng_noise((size, size), 6, hash(kind) % 1000)
    if kind == "knee-L":  # washed denim, cross stitches round the border
        col = np.array([0.24, 0.36, 0.55])[None, None] * (0.85 + 0.25 * n[..., None])
        twill = (np.sin((x + y) * 90) > 0.3)
        col = col * (0.95 + 0.07 * twill[..., None])
        e = np.maximum(np.abs(x), np.abs(y))
        cross = (e > 0.78) & (e < 0.9) & ((np.abs(((x + y) * 9) % 2 - 1) < 0.18) | (np.abs(((x - y) * 9) % 2 - 1) < 0.18))
        col = np.where(cross[..., None], np.array([0.96, 0.86, 0.3]), col)
        H = 0.3 * twill + 0.7 * cross
    elif kind == "elbow-R":  # mint gingham
        a = (np.sin(x * 25) > 0).astype(np.float32)
        b = (np.sin(y * 25) > 0).astype(np.float32)
        tone = (a + b) / 2
        col = np.array([0.93, 0.97, 0.94])[None, None] * (1 - tone[..., None]) + np.array([0.45, 0.78, 0.66])[None, None] * tone[..., None]
        e = np.sqrt(x ** 2 + y ** 2)
        run = (np.abs(e - 0.82) < 0.05) & (np.sin(np.arctan2(y, x) * 18) > 0)
        col = np.where(run[..., None], np.array([0.25, 0.08, 0.14]), col)
        H = 0.6 * run
    else:  # back: a yellow carrot appliqué on pink felt, its leaves green, blanket-stitched
        col = PINK_PALE[None, None] * (0.95 + 0.08 * n[..., None]) + np.zeros((size, size, 3), np.float32)
        im = Image.new("L", (size, size), 0)
        dr = ImageDraw.Draw(im)
        s = size
        dr.polygon([(s * 0.3, s * 0.42), (s * 0.7, s * 0.42), (s * 0.5, s * 0.92)], fill=255)
        car = np.asarray(im).astype(np.float32) / 255 > 0.5
        im2 = Image.new("L", (size, size), 0)
        dr = ImageDraw.Draw(im2)
        for dx in (-0.12, 0.0, 0.12):
            dr.ellipse([s * (0.44 + dx), s * 0.12, s * (0.56 + dx), s * 0.44], fill=255)
        leaf = np.asarray(im2).astype(np.float32) / 255 > 0.5
        col = np.where(car[..., None], np.array([0.97, 0.58, 0.12]), col)
        col = np.where((leaf & ~car)[..., None], np.array([0.33, 0.62, 0.25]), col)
        ridge = car & (np.abs(((y * 14) % 1) - 0.5) < 0.06)
        col = np.where(ridge[..., None], np.array([0.8, 0.42, 0.08]), col)
        e = np.maximum(np.abs(x), np.abs(y))
        bl = (e > 0.86) & (np.sin((x + y) * 40) > 0.4)
        col = np.where(bl[..., None], np.array([0.25, 0.08, 0.14]), col)
        H = 0.5 * car + 0.3 * leaf + 0.6 * bl
    return np.clip(col, 0, 1).astype(np.float32), H.astype(np.float32)


# ---- the atlas -------------------------------------------------------------------------------------


def frame_of(o):
    """A patch's plane: centre, two in-plane axes and half sizes (PCA of its points)."""
    P = S.verts(o)
    c = P.mean(0)
    _, _, Vt = np.linalg.svd(P - c, full_matrices=False)
    a, b = Vt[0], Vt[1]
    ha = np.abs((P - c) @ a).max()
    hb = np.abs((P - c) @ b).max()
    if b[2] < 0:
        b = -b
    return c, a, b, ha, hb


def build(objs, boots, Lc, J, fast=False):
    """Paint every cell, move every part's UVs into its cell; the atlas material."""
    A = T.Atlas("battle_bunny", {"cells": CELLS})
    k = 2 if fast else 1
    pile_tile()
    suit = objs["skin"]
    part = D.part_of_faces(suit)
    vdom = D.dominant(suit)
    # The suit: body, arms (and hands), legs in the fighter's own layouts; the neck's leftover.
    for name, size in (("body", 1024 // k), ("arm", 1024 // k), ("leg", 768 // k)):
        fm = part == name
        if not fm.any():
            continue
        pos, nrm, mask = raster(suit, size, fm)
        if name == "body":
            col, gx, gy, Hh, rough, _ = body_paint(pos, nrm, mask, Lc, J, 11)
        elif name == "arm":
            # Which texels are glove: the hand's own faces (dominant hand or finger bones).
            hf = np.zeros(len(suit.data.polygons), bool)
            for i, p in enumerate(suit.data.polygons):
                names = [vdom[v] for v in p.vertices]
                hf[i] = fm[i] and sum(D.has(n or "", ("Hand", "Thumb", "Index", "Mid", "Ring", "Pinky")) for n in names) >= 2
            _, _, hmask = raster(suit, size, hf)
            col, gx, gy, Hh, rough = arm_paint(pos, nrm, mask, Lc, 12, hmask)
            col, gx, gy, Hh, rough = hand_paint(col, gx, gy, Hh, rough, pos, nrm, mask, Lc, hmask & mask, 13)
        else:
            col, gx, gy, Hh, rough = leg_paint(pos, nrm, mask, Lc, 14)
        dirt = dirt_field(pos, mask, 20 + len(name), Lc)
        col = blend(col, DIRT, dirt * 0.45)
        rough = rough + 0.04 * dirt
        c, nm, ro = finish(col, gx, gy, Hh, rough, mask)
        A.paste(name, color=c, normal=nm, rough=ro, metal=0.0)
        uv_into(suit, name, fm)
    rest = part == "head"
    if rest.any():
        smart_uv([suit], [rest])
        pos, nrm, mask = raster(suit, 256, rest)
        col, gx, gy, rough = plush(pos, nrm, mask, PINK, seed=15)
        c, nm, ro = finish(col, gx, gy, np.zeros(mask.shape, np.float32), rough, mask)
        A.paste("neck", color=c, normal=nm, rough=ro)
        uv_into(suit, "neck", rest)
    # The mascot head.
    h = objs["head"]
    smart_uv([h], margin=0.006)
    size = 1024 // k
    pos, nrm, mask = raster(h, size)
    eyes = S.verts(objs["eyes"])
    eye_c = np.array([eyes[eyes[:, 0] < 0].mean(0), eyes[eyes[:, 0] > 0].mean(0)])
    col, gx, gy, Hh, rough = head_paint(pos, nrm, mask, S.verts(h).mean(0), eye_c, S.verts(objs["nose"]), 31)
    c, nm, ro = finish(col, gx, gy, Hh, rough, mask)
    A.paste("head", color=c, normal=nm, rough=ro)
    uv_into(h, "head")
    # Ears: the outer shells and inner panels in one cell.
    ears = [objs["ear-L"], objs["ear-R"], objs["inner-L"], objs["inner-R"]]
    smart_uv(ears, margin=0.006)
    size = 1024 // k
    pos = np.zeros((size, size, 3), np.float32)
    nrm = np.zeros_like(pos)
    mask = np.zeros((size, size), bool)
    inner = np.zeros((size, size), bool)
    for o in ears:
        p, n, m = raster(o, size)
        pos = np.where(m[..., None], p, pos)
        nrm = np.where(m[..., None], n, nrm)
        mask |= m
        if o.name.startswith("src-inner"):
            inner |= m
    roots = []
    for o in (objs["ear-L"], objs["ear-R"]):
        P = S.verts(o)
        t = np.empty(len(P), np.float32)
        o.data.attributes["ear_t"].data.foreach_get("value", t)
        roots.append(P[t < 0.08].mean(0))
    col, gx, gy, Hh, rough = ears_paint(pos, nrm, mask, inner, roots, 41)
    c, nm, ro = finish(col, gx, gy, Hh, rough, mask)
    A.paste("ears", color=c, normal=nm, rough=ro)
    for o in ears:
        uv_into(o, "ears")
    # Lids, collar: plush in their own cells.
    for key, cell, base, seed in (("lids", "lid", PINK * 0.97, 51), ("collar", "collar", PINK, 52), ("tail", "tail", CREAM, 53)):
        o = objs[key]
        smart_uv([o], margin=0.01)
        pos, nrm, mask = raster(o, 256)
        col, gx, gy, rough = plush(pos, nrm, mask, base, base * 0.9, seed=seed, pile=1.6 if key == "tail" else 1.0,
                                   tile=0.03)
        Hh = np.zeros(mask.shape, np.float32)
        if key == "lids":
            # A dark lash stitch along each lid's lower edge (the lowest band of the lid).
            P = S.verts(o)
            zlow = np.where(pos[..., 0] > 0, P[P[:, 0] > 0, 2].min(), P[P[:, 0] < 0, 2].min())
            lash = mask & (pos[..., 2] < zlow + 0.0025)
            col = blend(col, DARK_THREAD, lash * 0.9)
        if key == "collar":
            knit = tri_sample(_PILE["knit"], pos, nrm, mask, 0.02)
            gx, gy = knit[..., 0] * 0.8, knit[..., 1] * 0.8
        c, nm, ro = finish(col, gx, gy, Hh, rough, mask)
        A.paste(cell, color=c, normal=nm, rough=ro)
        uv_into(o, cell)
    # Belly panel: cream plush, stitched round twice, handled grey.
    b = objs["belly"]
    smart_uv([b], margin=0.01)
    size = 512 // k
    pos, nrm, mask = raster(b, size)
    col, gx, gy, rough = plush(pos, nrm, mask, CREAM, CREAM * 0.9, seed=61, pile=1.2)
    P = S.verts(b)
    c0 = (P.min(0) + P.max(0)) / 2
    hw, hh = (P[:, 0].max() - P[:, 0].min()) / 2, (P[:, 2].max() - P[:, 2].min()) / 2
    e = ((np.abs(pos[..., 0] - c0[0]) / hw) ** 2.2 + (np.abs(pos[..., 2] - c0[2]) / hh) ** 2.2) ** (1 / 2.2)
    Hh = np.zeros(mask.shape, np.float32)
    ang = np.arctan2(pos[..., 2] - c0[2], pos[..., 0] - c0[0])
    for ring in (0.9, 0.95):
        dash = (((ang * 0.14) / 0.0055) % 1.0) < 0.55
        st = (np.abs(e - ring) < 0.006) & dash
        col = blend(col, PINK * 0.95, st * 0.9)
        Hh += 0.0004 * st
    g = np.exp(-((e - 0.86) / 0.02) ** 2)
    col = col * (1 - 0.12 * g[..., None])
    Hh -= 0.001 * g
    grime = smoothstep(-0.2, 0.9, noise3(pos.reshape(-1, 3), 30, 62).reshape(mask.shape)) * 0.22 + \
        smoothstep(c0[2], c0[2] - hh, pos[..., 2]) * 0.18
    col = blend(col, DIRT * 1.3, grime)
    c, nm, ro = finish(col, gx, gy, Hh, rough, mask)
    A.paste("belly", color=c, normal=nm, rough=ro)
    uv_into(b, "belly")
    # Patches: each its own art in its plane (one cell, smart-projected together).
    pts = [o for kk, o in objs.items() if kk.startswith("patch-")]
    smart_uv(pts, margin=0.02)
    size = 256
    col = np.zeros((size, size, 3), np.float32) + 0.5
    Hh = np.zeros((size, size), np.float32)
    mask_all = np.zeros((size, size), bool)
    for o in pts:
        kind = o.name.replace("src-patch-", "")
        pos, nrm, mask = raster(o, size)
        c_, a, bb, ha, hb = frame_of(o)
        art, aH = patch_art(kind, 128)
        xx = ((pos - c_) @ a) / ha
        yy = ((pos - c_) @ bb) / hb
        xi = np.clip(((xx + 1) / 2 * 127).astype(int), 0, 127)
        yi = np.clip(((1 - yy) / 2 * 127).astype(int), 0, 127)
        col = np.where(mask[..., None], art[yi, xi], col)
        Hh = np.where(mask, aH[yi, xi] * 0.0006, Hh)
        mask_all |= mask
    c, nm, ro = finish(col, np.zeros_like(Hh), np.zeros_like(Hh), Hh, np.full(Hh.shape, 0.85, np.float32), mask_all)
    A.paste("patch", color=c, normal=nm, rough=ro)
    for o in pts:
        uv_into(o, "patch")
    # Face parts: eyes (glossy black, a highlight up and out), nose (rosy felt), teeth, brows.
    e = objs["eyes"]
    smart_uv([e], margin=0.02)
    pos, nrm, mask = raster(e, 128)
    col = np.zeros((128, 128, 3), np.float32) + 0.02
    for cc in eye_c:
        q = pos - (cc + [0.0, -0.006, 0.0])
        rim = mask & (np.abs(np.linalg.norm(q[..., [0, 2]], axis=-1) - 0.011) < 0.0016)
        hl = mask & (np.linalg.norm(q - [0.0045 * np.sign(cc[0]) * -1, 0, 0.005], axis=-1) < 0.0028)
        col = np.where(rim[..., None], np.array([0.12, 0.04, 0.08]), col)
        col = np.where(hl[..., None], np.array([0.95, 0.95, 0.95]), col)
    A.paste("eye", color=dilate(col, mask), normal=flat_normal(64), rough=0.08, metal=0.0)
    uv_into(e, "eye")
    for key, cell, color, rough in (("nose", "nose", [0.62, 0.16, 0.30], 0.55), ("teeth", "teeth", list(CREAM), 0.8),
                                     ("brows", "brow", [0.42, 0.1, 0.22], 0.85)):
        o = objs[key]
        smart_uv([o], margin=0.02)
        col, nm, ro, me = felt_cell(color, 128, hash(key) % 997, rough)
        if key == "teeth":
            pos, nrm, mask = raster(o, 128)
            gap = mask & (np.abs(pos[..., 0]) < 0.0012)
            col = np.where(gap[..., None], np.array([0.5, 0.45, 0.42]), col)
        A.paste(cell, color=col, normal=nm, rough=ro, metal=me)
        uv_into(o, cell)
    # Belt and pouches.
    import mad_joker_tex as MX
    bt = objs["belt"]
    crop = MX.normalize_uv(bt)
    col = MX.crop_map(bt["image"], crop, 256)
    l = col.mean(-1, keepdims=True)
    col = np.clip(l * np.array([0.38, 0.34, 0.33]) * 1.15 + 0.02, 0, 1).astype(np.float32)
    A.paste("belt", color=col, normal=flat_normal(128), rough=0.7, metal=0.0)
    uv_into(bt, "belt")
    pouches = [o for kk, o in objs.items() if kk.startswith("pouch-")]
    for o in pouches:
        crop = MX.normalize_uv(o)
    if pouches:
        col = MX.crop_map(pouches[0]["image"], crop, 256)
        l = col.mean(-1, keepdims=True)
        col = np.clip(np.array([0.62, 0.5, 0.36]) * (0.55 + 0.75 * l), 0, 1).astype(np.float32)
        A.paste("pouch", color=col, normal=flat_normal(128), rough=0.85)
        for o in pouches:
            uv_into(o, "pouch")
    # Boots.
    col, nm, ro, me = boot_paint(512 // k)
    A.paste("boots", color=col, normal=nm, rough=ro, metal=me)
    for btt in boots["objects"]:
        uv_into(btt, "boots")
    A.paste("spare", color=np.zeros((8, 8, 3), np.float32) + PINK, normal=flat_normal(4), rough=0.9)
    A.done = set(CELLS)
    mat = A.material()
    for o in list(objs.values()) + list(boots["objects"]):
        o.data.materials.clear()
        o.data.materials.append(mat)
    return mat


def forearm_texture(w=1024, h=512, seed=12):
    """The first-person forearm (fitted-rifle-hands.ts UVs: u round the arm, 0.5 toward the
    camera; v from the wrist, 0, to the elbow, 1): the pink plush sleeve with its underarm seam,
    a ribbed cuff at the wrist and a little grime."""
    u = np.linspace(0, 1, w, dtype=np.float32)[None, :].repeat(h, 0)
    v = np.linspace(1, 0, h, dtype=np.float32)[:, None].repeat(w, 1)
    n1 = rng_noise((h, w), 30, seed)
    n2 = rng_noise((h, w), 2, seed + 1)
    g = pile_tile()
    th, tw = g.shape[:2]
    yi = (np.arange(h)[:, None] * 2) % th
    xi = (np.arange(w)[None, :] * 2) % tw
    pile = g[yi, xi]
    lum = 1.0 + 0.10 * (pile[..., 0] + pile[..., 1])
    col = PINK[None, None] * (0.9 + 0.08 * n1[..., None]) * (lum + 0.03 * n2)[..., None]
    side = np.abs(u - 0.5) * 2
    col = col * (1 - 0.12 * side[..., None] ** 1.5)
    # The underarm seam (away from the camera: u near 0/1).
    d = np.minimum(u, 1 - u)
    seam_g = np.exp(-(d / 0.006) ** 2)
    col = col * (1 - 0.25 * seam_g[..., None])
    st = (np.abs(d - 0.012) < 0.0025) & (((v / 0.012) % 1.0) < 0.55)
    col = blend(col, THREAD, st * 0.8)
    # The ribbed cuff at the wrist.
    cuff = v < 0.12
    rib = 0.9 + 0.1 * np.sin(u * 2 * np.pi * 70)
    col = np.where(cuff[..., None], col * 0.92 * rib[..., None], col)
    ring = np.abs(v - 0.12) < 0.006
    col = np.where(ring[..., None], col * 0.75, col)
    dirt = smoothstep(0.5, 0.0, v) * 0.25 * rng_noise((h, w), 25, seed + 2)
    col = blend(col, DIRT, dirt)
    return Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8))
