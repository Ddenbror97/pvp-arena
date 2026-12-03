"""
Mad Joker's textures (mad_joker.py): one atlas (2048 colour / 1024 normal / 512 metal-rough),
every part's UVs rastered to its bind-space positions so the paint is placed on the body in 3D
(as Sakura Rogue's, sakura_tex).

  head      the fighter's own skin, paler; cracked white greasepaint over the face above the mask
            and up over the front of the shaved scalp (a ragged edge), dark diamond sockets round
            the eyes with smudges, a stubble shadow on the scalp, the diamond under his right jaw
  arms      the left full sleeve and the right arm's ace and script (mad_joker_ink: flat sheets
            wrapped round each arm by a texel's place along and round it); olive fingerless gloves
            with dark knuckle pads and a strap at the wrist
  tank      off-white ribbed cotton, grimy (sweat and dirt at the armpits, the hem and the chest
            under the rig), bound edges
  trousers  faded woodland camo (grey-khaki ground, olive and brown blobs, black branches, faded
            maroon), twill, seams, worn knees, dirt toward the hems
  mask      chalky white plastic, grime in its creases, the grin's mouth black, a grey line round it
  sourced   the belt (Falcon B1's own map), the shells (their red map), the side pouches
            (bronelovec's pouch recoloured from its digital camo to the rig's faded tan); boots
            (black lace-up combat boots, sakura_tex's boot painted with black laces)
  gear      small cells: the rig's tan cordura, olive webbing, black leather, steel, grenade paint
"""
import math
import os

import numpy as np
from PIL import Image

import skintex as T
import sakura_design as D
import mad_joker_design as MD
import mad_joker_ink as INK
from sakura_tex import (raster, dilate, load, flat_normal, height_to_normal, blend, rng_noise, noise3, seg_dist,
                        smart_uv)

CELLS = {
    "head": (0.0, 0.5, 0.5, 1.0), "arm": (0.5, 0.5, 1.0, 1.0), "trousers": (0.0, 0.0, 0.5, 0.5),
    "body": (0.5, 0.375, 0.75, 0.5), "top": (0.75, 0.25, 1.0, 0.5),
    "shells": (0.5, 0.25, 0.625, 0.375), "sidepouch": (0.625, 0.25, 0.75, 0.375),
    "mask": (0.5, 0.0625, 0.75, 0.25),
    "teeth": (0.5, 0.0, 0.5625, 0.0625), "nose": (0.5625, 0.0, 0.625, 0.0625), "hair": (0.625, 0.0, 0.6875, 0.0625),
    "eye": (0.6875, 0.0, 0.75, 0.0625),
    "boots": (0.75, 0.125, 0.875, 0.25), "belt": (0.875, 0.125, 1.0, 0.25), "rig": (0.75, 0.0, 0.875, 0.125),
    "leather": (0.875, 0.0, 0.9375, 0.0625), "nade": (0.9375, 0.0, 1.0, 0.0625),
    "olive": (0.875, 0.0625, 0.9375, 0.125), "metal": (0.9375, 0.0625, 1.0, 0.125),
}
# Which small cell each part takes (by its name after "src-").
GEAR = {  # (first match wins: "rigband" is olive webbing, not the rig's tan)
    "olive": ("hstrap", "rigband", "legstrap", "dropstrap", "pocket", "flap"),
    "rig": ("rig", "magpouch", "legpanel", "legpouch", "sidepouch-"),
    "leather": ("strap", "cuff", "band-R", "shellholder", "adjuster"),
    "metal": ("hoop", "stud", "chain", "spikes", "bracelet"),
    "nade": ("grenade",),
}
SKIN_TONE = np.array([0.80, 0.68, 0.60], np.float32)
OLIVE = np.array([0.19, 0.2, 0.13], np.float32)
TAN = np.array([0.42, 0.39, 0.32], np.float32)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def uv_into(o, cell, face_mask=None, inset=3 / 2048):
    u0, v0, u1, v1 = CELLS[cell]
    uv = o.data.uv_layers.active.data
    a = np.empty(len(uv) * 2)
    uv.foreach_get("uv", a)
    a = a.reshape(-1, 2)
    if face_mask is None:
        sel = np.ones(len(a), bool)
    else:
        sel = np.zeros(len(a), bool)
        for fi, p in enumerate(o.data.polygons):
            if face_mask[fi]:
                sel[list(p.loop_indices)] = True
    t = np.clip(a[sel], 0, 1)
    a[sel, 0] = u0 + inset + t[:, 0] * (u1 - u0 - 2 * inset)
    a[sel, 1] = v0 + inset + t[:, 1] * (v1 - v0 - 2 * inset)
    uv.foreach_set("uv", a.ravel())


def normalize_uv(o):
    """A sourced part's UVs (they may run past 0..1 or use a corner of its map) to fill 0..1;
    returns the crop (u0, v0, u1, v1) of the source map they used."""
    uv = o.data.uv_layers.active.data
    a = np.empty(len(uv) * 2)
    uv.foreach_get("uv", a)
    a = a.reshape(-1, 2)
    lo, hi = a.min(0), a.max(0)
    a = (a - lo) / np.maximum(hi - lo, 1e-6)
    uv.foreach_set("uv", a.ravel())
    return lo[0], lo[1], hi[0], hi[1]


def crop_map(path, crop, size):
    """The part of a map a part's UVs use (UV crop with v up), at size x size."""
    im = Image.open(path).convert("RGB")
    w, h = im.size
    u0, v0, u1, v1 = crop
    if u0 >= 0 and v0 >= 0 and u1 <= 1 and v1 <= 1:
        im = im.crop((int(u0 * w), int((1 - v1) * h), int(math.ceil(u1 * w)), int(math.ceil((1 - v0) * h))))
    return np.asarray(im.resize((size, size), Image.LANCZOS)).astype(np.float32) / 255


# ---- the head ----------------------------------------------------------------------------------


def head_angles(P, centre):
    d = P - centre
    r = np.linalg.norm(d, axis=-1)
    az = np.degrees(np.arctan2(d[..., 0], -d[..., 1]))
    el = np.degrees(np.arcsin(np.clip(d[..., 2] / np.maximum(r, 1e-9), -1, 1)))
    return az, el


def pale(col):
    """The fighter's tan toward the reference's pale, slightly grey skin."""
    g = col.mean(-1, keepdims=True)
    out = col * 0.55 + g * 0.25 + SKIN_TONE * 0.22
    return np.clip(out * 1.04, 0, 1)


def paint_head(col, pos, nrm, mask, marks, mask_info):
    """Greasepaint, sockets, stubble, the neck mark. Returns (colour, roughness, paint mask)."""
    sh = mask.shape
    az, el = head_angles(pos, marks["centre"])
    n1 = noise3(pos, 90, 3)
    n2 = noise3(pos, 26, 4)
    # Stubble: the shaved scalp above the ears and round the back (fine dark speckle).
    hl = np.interp(np.abs(az), [0, 40, 70, 95, 130, 180], [40, 38, 26, 14, -4, -22])
    scalp = smoothstep(hl - 2, hl + 4, el) * mask
    speck = np.clip(rng_noise(sh, 300, 9) * 1.6 - 0.55, 0, 1)
    stub = scalp * (0.22 + 0.25 * speck)
    col = blend(col, [0.16, 0.15, 0.15], stub)
    # Greasepaint: the face above the mask and the front of the skull, a ragged edge.
    edge = np.minimum(74 - np.abs(az) + 7 * n2 + 3 * n1, 66 - el + 9 * n2 + 4 * n1)
    under = el > -40  # down under the mask's top edge (no bare strip at its rim)
    white = smoothstep(-1.5, 1.5, edge) * under * mask
    # Not the ears: they stay skin.
    for k in ("earL", "earR"):
        dd = np.linalg.norm(pos - marks[k]["out"], axis=-1)
        white *= smoothstep(0.022, 0.034, dd)
    crack = np.clip(1 - np.abs(noise3(pos, 160, 7)) * 9, 0, 1) * np.clip(noise3(pos, 30, 8) + 0.2, 0, 1)
    paint = np.array([0.9, 0.89, 0.86], np.float32) * (0.95 + 0.05 * n1[..., None])
    col = blend(col, paint, white * 0.96)
    col = blend(col, [0.55, 0.53, 0.5], white * crack * 0.55)
    # Thin, dry at the edge: patchy coverage there.
    thin = white * (1 - smoothstep(0, 6, edge)) * np.clip(rng_noise(sh, 60, 12) * 1.4 - 0.3, 0, 1)
    col = blend(col, SKIN_TONE * 0.9, thin * 0.5)
    # Sockets: a dark diamond round each eye (taller above), its points up over the brow and
    # down the cheek; smudged.
    sock = np.zeros(sh, np.float32)
    for k, sx in (("eyeL", 1), ("eyeR", -1)):
        e = marks[k]
        dx = (pos[..., 0] - e[0]) * sx
        dz = pos[..., 2] - e[2]
        front = pos[..., 1] < e[1] + 0.03
        ax = np.where(dx > 0, 0.032, 0.024)
        az_ = np.where(dz > 0, 0.05, 0.034)
        dia = np.abs(dx) / ax + np.abs(dz + 0.002) / az_
        s = (1 - smoothstep(0.78, 1.0, dia + 0.08 * n2)) * front
        drip = (dz < 0) & (np.abs(dx - 0.004) < 0.004 + 0.002 * n1) & (dz > -0.05)
        s = np.maximum(s, drip * 0.7 * np.clip(1 + dz / 0.05, 0, 1))
        sock = np.maximum(sock, s)
    sock *= mask
    col = blend(col, [0.05, 0.045, 0.05], sock * 0.92)
    # The diamond under his right jaw.
    neck = INK.neck_mark(128)
    c = np.array([-0.052, marks["chin"][1] + 0.05 if np.ndim(marks["chin"]) else -0.02, marks["eyes"][2] - 0.15])
    q = pos - c
    u = q[..., 1] / 0.032 * 0.5 + 0.5
    v = 0.5 - q[..., 2] / 0.032 * 0.5
    side = (pos[..., 0] < -0.03) & (np.abs(q[..., 0]) < 0.04)
    ok = side & (u > 0) & (u < 1) & (v > 0) & (v < 1) & mask
    ink = np.zeros(sh, np.float32)
    ink[ok] = neck[(v[ok] * 127).astype(int), (u[ok] * 127).astype(int)]
    col = blend(col, [0.07, 0.08, 0.09], ink * 0.85)
    rough = 0.52 * (1 - white) + 0.78 * white
    rough = rough * (1 - sock) + 0.6 * sock
    return col, rough.astype(np.float32), white


# ---- arms: tattoos and gloves -----------------------------------------------------------------


def arm_sheet_coords(Q, Lc, side):
    """(x, y) in the ink sheet for points Q on one arm: y down from the shoulder cap to the
    wrist, x round it (the outside of the arm at the middle, the seam on the inside)."""
    sh, el, wr = Lc[side + "Arm"], Lc[side + "ForeArm"], Lc[side + "Hand"]
    u1 = (el - sh) / np.linalg.norm(el - sh)
    start = sh - u1 * 0.07
    pts = [start, el, wr]
    L1, L2 = np.linalg.norm(el - start), np.linalg.norm(wr - el)
    d1, t1 = seg_dist(Q, start, el)
    d2, t2 = seg_dist(Q, el, wr)
    on2 = d2 < d1
    t = np.where(on2, (L1 + t2 * L2) / (L1 + L2), t1 * L1 / (L1 + L2))
    a = np.where(on2[:, None], el, start)
    b = np.where(on2[:, None], wr, el)
    u = (b - a) / np.linalg.norm(b - a, axis=1, keepdims=True)
    up = np.array([0, 0, 1.0])
    e1 = up - (u @ up)[:, None] * u
    e1 /= np.linalg.norm(e1, axis=1, keepdims=True)
    e2 = np.cross(u, e1)
    r = Q - a
    phi = np.arctan2((r * e2).sum(1) * (1 if side == "Left" else -1), (r * e1).sum(1))
    x = (phi / (2 * math.pi) + 0.5)
    dist = np.minimum(d1, d2)
    return x, t, dist


def paint_tattoos(col, pos, mask, Lc, sheets):
    out = col.copy()
    Q = pos[mask]
    ink = np.zeros(len(Q), np.float32)
    for side, key in (("Left", "left"), ("Right", "right")):
        x, y, dist = arm_sheet_coords(Q, Lc, side)
        sx = 1 if side == "Left" else -1
        on = (Q[:, 0] * sx > 0.11) & (dist < 0.1) & (y >= 0) & (y <= 1)
        sheet = sheets[key]
        Hh, Ww = sheet.shape
        xi = np.clip((x * (Ww - 1)).astype(int), 0, Ww - 1)
        yi = np.clip((y * (Hh - 1)).astype(int), 0, Hh - 1)
        ink = np.where(on, np.maximum(ink, sheet[yi, xi]), ink)
    full = np.zeros(mask.shape, np.float32)
    full[mask] = ink
    inkcol = np.array([0.05, 0.06, 0.08], np.float32)
    return blend(out, inkcol, full * 0.9), full


def paint_gloves(col, pos, nrm, mask, J):
    """Olive fingerless gloves: the palm, the back and the first finger joint covered, open
    past it; dark knuckle pads on the back; a darker strap round the wrist."""
    out = col.copy()
    Q = pos[mask]
    N = nrm[mask]
    glove = np.zeros(len(Q), np.float32)
    pad = np.zeros(len(Q), np.float32)
    strap = np.zeros(len(Q), np.float32)
    for s in ("L", "R"):
        wr = J[f"CC_Base_{s}_Hand"]
        fa = J[f"CC_Base_{s}_ForearmTwist02"]
        u = (wr - fa) / np.linalg.norm(wr - fa)
        t = (Q - wr) @ u
        hand = (t > -0.03) & (np.linalg.norm(Q - wr, axis=1) < 0.16)
        best = np.full(len(Q), np.inf)
        seg = np.zeros(len(Q), int)
        for f in ("Thumb", "Index", "Mid", "Ring", "Pinky"):
            j1, j2, j3 = (J[f"CC_Base_{s}_{f}{k}"] for k in (1, 2, 3))
            tip = j3 + (j3 - j2) * 0.85
            for k, (a, b) in enumerate(((j1, j2), (j2, j3), (j3, tip))):
                d, tt = seg_dist(Q, a, b)
                better = d < best
                best = np.where(better, d, best)
                seg = np.where(better, k + (1 if f == "Thumb" else 0), seg)
        palm_d, _ = seg_dist(Q, wr, (J[f"CC_Base_{s}_Mid1"] + J[f"CC_Base_{s}_Ring1"]) / 2)
        open_ = (seg >= 1) & (best < palm_d + 0.004)
        g = hand & ~open_ & (t > -0.025)
        glove = np.maximum(glove, g.astype(np.float32))
        back = np.cross(J[f"CC_Base_{s}_Index1"] - J[f"CC_Base_{s}_Pinky1"], u) * (1 if s == "L" else -1)
        back /= np.linalg.norm(back)
        knuck = [J[f"CC_Base_{s}_{f}1"] for f in ("Index", "Mid", "Ring", "Pinky")]
        kd, _ = seg_dist(Q, knuck[0], knuck[-1])
        pad = np.maximum(pad, (g & (kd < 0.016) & ((N @ back) > 0.2)).astype(np.float32))
        strap = np.maximum(strap, (hand & (t > -0.025) & (t < -0.008)).astype(np.float32))
    from scipy import ndimage
    gm = np.zeros(mask.shape, np.float32)
    gm[mask] = glove
    gm = ndimage.gaussian_filter(gm, 1.0)
    weave = 0.88 + 0.12 * rng_noise(mask.shape, 120, 5)
    out = blend(out, OLIVE[None, None] * weave[..., None], np.clip(gm * 1.6, 0, 1))
    for arr, c, a in ((pad, [0.06, 0.065, 0.05], 0.9), (strap, [0.1, 0.11, 0.08], 0.85)):
        m = np.zeros(mask.shape, np.float32)
        m[mask] = arr
        m = ndimage.gaussian_filter(m, 0.8)
        out = blend(out, c, np.clip(m * 1.5, 0, 1) * a)
    inner = np.clip(1 - np.abs(gm - 0.8) * 12, 0, 1)
    yy, xx = np.indices(mask.shape)
    dash = (np.sin((xx + yy) * 0.9) > 0).astype(np.float32)
    out = blend(out, [0.09, 0.09, 0.07], inner * dash * 0.7)
    # Dirt under the bare fingertips' nails.
    return out, gm


# ---- garments ----------------------------------------------------------------------------------


def paint_tank(pos, nrm, mask, field):
    sh = mask.shape
    az = np.arctan2(pos[..., 0], -pos[..., 1])
    rib = 0.5 + 0.5 * np.sin(az * 260)
    base = np.array([0.8, 0.78, 0.71], np.float32)
    n = noise3(pos, 14, 31)
    grime = np.clip(0.5 * n + 0.5 * noise3(pos, 45, 32), -1, 1)
    col = base * (0.93 + 0.06 * rib[..., None])
    dirt = np.clip(grime * 0.5 + 0.15, 0, 1) * 0.5
    z = pos[..., 2]
    dirt += smoothstep(1.2, 1.05, z) * 0.35  # toward the hem (under the rig and the belt)
    dirt += np.clip(1 - np.abs(np.abs(np.degrees(az)) - 90) / 25, 0, 1) * smoothstep(1.25, 1.36, z) * 0.35  # armpits
    col = blend(col, [0.5, 0.45, 0.36], np.clip(dirt, 0, 0.75))
    stain = np.clip(noise3(pos, 9, 33) * 2 - 1.2, 0, 1)
    col = blend(col, [0.45, 0.38, 0.3], stain * 0.5)
    f = np.zeros(sh, np.float32)
    f[mask] = field(pos[mask])
    edge = mask & (np.abs(f) < 0.007)
    col = blend(col, [0.68, 0.66, 0.6], edge.astype(np.float32) * 0.8)
    H = rib * 0.4 + edge * 0.6
    col = dilate(col, mask)
    nm = height_to_normal(dilate(H.astype(np.float32), mask), 1.4)
    return col, nm, np.full(sh, 0.88, np.float32)


def camo(pos):
    """Faded woodland: khaki-grey ground, olive and brown blobs, black branches, faded maroon."""
    P = pos * [2.6, 2.6, 1.9]  # blobs a hand across (woodland's scale)
    ground = np.array([0.43, 0.42, 0.36], np.float32)
    col = np.zeros(pos.shape, np.float32) + ground
    layers = (
        (noise3(P, 7, 41) + 0.25 * noise3(P, 28, 42), 0.25, [0.27, 0.29, 0.2]),
        (noise3(P, 8, 43) + 0.25 * noise3(P, 30, 44), 0.42, [0.31, 0.24, 0.19]),
        (noise3(P, 9, 47) + 0.25 * noise3(P, 32, 48), 0.55, [0.38, 0.24, 0.24]),
        (noise3(P, 11, 45) + 0.3 * noise3(P, 36, 46), 0.62, [0.1, 0.1, 0.09]),
    )
    for n, th, c in layers:
        a = smoothstep(th - 0.03, th + 0.03, n)
        col = blend(col, c, a)
    return col


def paint_trousers(pos, nrm, mask, Lc):
    sh = mask.shape
    col = camo(pos)
    # Faded: washed toward grey, lighter on the knees and the thighs' fronts.
    g = col.mean(-1, keepdims=True)
    col = col * 0.8 + g * 0.2
    yy, xx = np.indices(sh).astype(np.float32)
    twill = 0.5 + 0.5 * np.sin((xx + yy) * 1.3)
    col = col * (0.92 + 0.08 * twill[..., None])
    Q = pos
    knee = np.zeros(sh, np.float32)
    for s in ("Left", "Right"):
        k = Lc[s + "Leg"]
        d = np.linalg.norm((Q - k) * [1, 1, 0.7], axis=-1)
        knee = np.maximum(knee, (1 - smoothstep(0.03, 0.08, d)) * (Q[..., 1] < k[1]))
    col = blend(col, [0.55, 0.53, 0.48], knee * 0.35)
    dirt = smoothstep(0.45, 0.22, Q[..., 2]) * (0.4 + 0.3 * noise3(pos, 20, 51))
    col = blend(col, [0.3, 0.26, 0.2], np.clip(dirt, 0, 0.6))
    # Seams: the outer side seam and the inseam of each leg; the waistband's top seam.
    side = np.where(Q[..., 0] >= 0, 1, -1)
    seam = np.zeros(sh, bool)
    for s, sg in (("Left", 1), ("Right", -1)):
        hip, kn = Lc[s + "UpLeg"], Lc[s + "Leg"]
        c = hip + (kn - hip) * np.clip((hip[2] - Q[..., 2]) / max(hip[2] - kn[2], 1e-3), 0, 2)[..., None] * 0
        rel = Q - np.array([hip[0], hip[1], 0])
        a = np.degrees(np.arctan2(rel[..., 0] * sg, -rel[..., 1]))
        seam |= (side == sg) & ((np.abs(a - 90) < 1.0) | (np.abs(np.abs(a) - 180) < 1.2)) & (Q[..., 2] < hip[2])
    top = MD.trouser_top(Q.reshape(-1, 3)).reshape(sh)
    band = (Q[..., 2] > top - 0.035)
    seam |= np.abs(Q[..., 2] - (top - 0.035)) < 0.0015
    col = np.where(band[..., None], col * 0.92, col)
    col = blend(col, [0.12, 0.12, 0.1], seam.astype(np.float32) * 0.6)
    H = twill * 0.25 + seam * 0.8
    col = dilate(col, mask)
    nm = height_to_normal(dilate(H.astype(np.float32), mask), 1.6)
    return col, nm, np.full(sh, 0.9, np.float32)


def paint_mask(pos, nrm, mask, info):
    """Chalky white, grime in the creases and round the rim, the grin's mouth black with a grey
    line round it, scuffs."""
    sh = mask.shape
    C = info["C"]
    az, el = head_angles(pos, C)
    up, lo, inside = MD.grin(az, el)
    mouth = (el < up) & (el > lo) & inside
    rel = MD.mask_relief(az, el)
    col = np.zeros(pos.shape, np.float32) + [0.86, 0.85, 0.81]
    n = noise3(pos, 120, 61)
    col *= (0.96 + 0.04 * n)[..., None]
    crease = np.clip(-rel / 0.004, 0, 1)
    col = blend(col, [0.42, 0.4, 0.37], crease * 0.45)
    f = MD.mask_field(az, el)
    rim = 1 - smoothstep(0, 5, f)
    col = blend(col, [0.5, 0.48, 0.44], rim * 0.4)
    m = mouth.astype(np.float32)
    from scipy import ndimage
    mm = ndimage.gaussian_filter(m, 1.2)
    line = np.clip(1 - np.abs(mm - 0.5) * 3, 0, 1) * (mm > 0.05)
    col = blend(col, [0.04, 0.03, 0.03], np.clip(mm * 1.4, 0, 1))
    col = blend(col, [0.25, 0.24, 0.23], line * 0.7)
    scuff = np.clip(noise3(pos, 70, 62) * 3 - 2.2, 0, 1)
    col = blend(col, [0.6, 0.58, 0.54], scuff * 0.5)
    H = crease * 0.4 + scuff * 0.2
    col = dilate(col, mask)
    nm = height_to_normal(dilate(H.astype(np.float32), mask), 1.2)
    rough = np.where(mm > 0.5, 0.85, 0.55).astype(np.float32)
    return col, nm, dilate(rough, mask)


def flat_cell(color, size, seed, amount=0.12, rough=0.6, metal=0.0, scale=8, height=0.4):
    n = rng_noise((size, size), scale, seed)
    col = np.asarray(color, np.float32)[None, None] * (1 - amount + 2 * amount * n[..., None])
    return np.clip(col, 0, 1), height_to_normal(n * height, 1.5), rough, metal


def paint_hair(size=128):
    """The tufts (v along each lock, root to tip): a deep red, darker at the root, brighter
    streaks toward the tip."""
    v, u = np.mgrid[0:size, 0:size].astype(np.float32) / size
    v = 1 - v
    streak = 0.5 + 0.5 * np.sin(u * 2 * math.pi * 9 + rng_noise((size, size), 6, 71) * 4)
    col = np.array([0.55, 0.04, 0.035], np.float32) * (0.75 + 0.35 * streak[..., None])
    col = col * (0.55 + 0.45 * smoothstep(0.0, 0.35, v))[..., None]
    return np.clip(col, 0, 1), height_to_normal(streak * 0.6, 2.0), 0.5


def recolor_tan(img):
    """The pouch's digital camo to a faded tan (its luminance kept for the detail), its red
    patch toned down."""
    lum = img.mean(-1, keepdims=True)
    red = (img[..., 0] > img[..., 1] * 1.6) & (img[..., 0] > 0.3)
    out = TAN[None, None] * (0.55 + 0.9 * lum)
    out = np.where(red[..., None], TAN * 0.6, out)
    return np.clip(out, 0, 1).astype(np.float32)


def build(objs, boots, Lc, J, marks, mask_info, top_field, fast=False):
    """Paint every cell, move every part's UVs into its cell; the atlas material."""
    A = T.Atlas("mad_joker", {"cells": CELLS})
    skin = objs["skin"]
    part = D.part_of_faces(skin)
    imgs = {m.name.replace("part-", ""): (m.get("image", ""), m.get("normal_image", "")) for m in skin.data.materials}
    sheets = INK.sheets()
    k = 2 if fast else 1
    for name, size in (("head", 2048 // k), ("arm", 2048 // k), ("body", 1024 // k), ("eye", 256)):
        fm = part == name
        if not fm.any():
            continue
        pos, nrm, mask = raster(skin, size, fm)
        img, nimg = imgs.get(name, ("", ""))
        rough = np.full((size, size), 0.52, np.float32)
        if name == "eye":
            col = load(img, size) if img else np.full((size, size, 3), 0.8, np.float32)
            rough[:] = 0.2
        else:
            col = pale(load(img, size)) if img else np.zeros((size, size, 3), np.float32) + SKIN_TONE
            if name == "head":
                col, rough, _ = paint_head(col, pos, nrm, mask, marks, mask_info)
            if name in ("arm", "body"):
                col, ink = paint_tattoos(col, pos, mask, Lc, sheets)
            if name == "arm":
                col, gm = paint_gloves(col, pos, nrm, mask, J)
                rough = rough * (1 - gm) + 0.8 * gm
        col = dilate(col, mask)
        normal = load(nimg, size // 2) if nimg else flat_normal(size // 2)
        m2 = mask.reshape(size // 2, 2, size // 2, 2).all(axis=(1, 3))
        normal = dilate(normal, m2)
        A.paste(name, color=col, normal=normal, rough=dilate(rough, mask))
        uv_into(skin, name, fm)
    # The legs' last faces (under the trousers' waistband margin): the body's skin.
    legf = part == "leg"
    if legf.any():
        uv_into(skin, "body", legf)
    # The tank.
    top = objs["top"]
    smart_uv(top)
    pos, nrm, mask = raster(top, 1024 // k)
    col, nm, rough = paint_tank(pos, nrm, mask, top_field)
    A.paste("top", color=col, normal=nm, rough=rough)
    uv_into(top, "top")
    # The trousers and the cargo pocket (one camo, painted in place).
    smart_uv(objs["trousers"], 0.006)
    pos, nrm, mask = raster(objs["trousers"], 2048 // k)
    col, nm, rough = paint_trousers(pos, nrm, mask, Lc)
    A.paste("trousers", color=col, normal=nm, rough=rough)
    uv_into(objs["trousers"], "trousers")
    # The cargo pocket and its flap take a patch of the same camo (a small window of the cell).
    pockets = [o for key, o in objs.items() if key.startswith(("pocket", "flap-"))]
    for o in pockets:
        smart_uv(o)
        uv = o.data.uv_layers.active.data
        a = np.empty(len(uv) * 2)
        uv.foreach_get("uv", a)
        uv.foreach_set("uv", (0.42 + a * 0.16).ravel())
        uv_into(o, "trousers")
    # The mask (its UVs: the angle grid), teeth, nose, tufts.
    m = objs["mask"]
    pos, nrm, mask = raster(m, 1024 // k)
    col, nm, rough = paint_mask(pos, nrm, mask, mask_info)
    A.paste("mask", color=col, normal=nm, rough=rough)
    uv_into(m, "mask")
    for key, cell, args in (("teeth", "teeth", ([0.82, 0.78, 0.66], 128, 81, 0.15, 0.45)),
                            ("nose", "nose", ([0.62, 0.04, 0.04], 128, 82, 0.12, 0.85))):
        col, nm, rough, metal = flat_cell(*args)
        A.paste(cell, color=col, normal=nm, rough=rough, metal=metal)
        smart_uv(objs[key])
        uv_into(objs[key], cell)
    col, nm, rough = paint_hair()
    A.paste("hair", color=col, normal=nm, rough=rough)
    uv_into(objs["tufts"], "hair")
    # Sourced maps.
    for key, cell, size in (("belt", "belt", 512), ("shells", "shells", 256)):
        o = objs[key]
        crop = normalize_uv(o)
        col = crop_map(o["image"], crop, size)
        A.paste(cell, color=col, normal=flat_normal(size // 2), rough=0.7 if key == "belt" else 0.4,
                metal=0.0)
        uv_into(o, cell)
    side = [o for key, o in objs.items() if key.startswith("sidepouch")]
    if side:
        crop = (0, 0, 1, 1)
        for o in side:
            crop = normalize_uv(o)
        col = recolor_tan(crop_map(side[0]["image"], crop, 256))
        A.paste("sidepouch", color=col, normal=flat_normal(128), rough=0.85)
        for o in side:
            uv_into(o, "sidepouch")
    import sakura_tex as ST
    pink = ST.PINK
    ST.PINK = np.array([0.05, 0.05, 0.055], np.float32)  # black laces and pull tab
    try:
        col, nm, rough, metal = ST.paint_boot(256)
    finally:
        ST.PINK = pink
    A.paste("boots", color=col, normal=nm, rough=rough, metal=metal)
    for b in boots["objects"]:
        uv_into(b, "boots")
    # Gear cells.
    s = 256
    yy, xx = np.indices((s, s)).astype(np.float32)
    weave = 0.5 + 0.5 * np.sin(xx * 1.7) * np.sin(yy * 1.7)
    cord = TAN * (0.82 + 0.18 * weave[..., None]) * (0.88 + 0.24 * rng_noise((s, s), 5, 91)[..., None])
    cord = blend(cord, [0.3, 0.27, 0.22], np.clip(rng_noise((s, s), 9, 92) * 2 - 1.1, 0, 1) * 0.6)
    A.paste("rig", color=cord, normal=height_to_normal(weave * 0.5, 2.0), rough=0.88)
    h = 128
    yy, xx = np.indices((h, h)).astype(np.float32)
    web = 0.5 + 0.5 * np.sin(yy * 1.2) * np.sin(xx * 0.5)
    A.paste("olive", color=OLIVE * (0.8 + 0.3 * web[..., None]), normal=height_to_normal(web * 0.5, 2.0), rough=0.85)
    col, nm, rough, metal = flat_cell([0.035, 0.033, 0.035], h, 93, 0.2, 0.45, 0.0, 4)
    A.paste("leather", color=col, normal=nm, rough=rough)
    col, nm, rough, metal = flat_cell([0.62, 0.62, 0.64], h, 94, 0.15, 0.3, 0.9, 6, 0.1)
    A.paste("metal", color=col, normal=nm, rough=rough, metal=metal)
    col, nm, rough, metal = flat_cell([0.2, 0.23, 0.13], h, 95, 0.18, 0.55, 0.0, 6, 0.2)
    A.paste("nade", color=col, normal=nm, rough=rough)
    done = {id(o) for o in [skin, top, objs["trousers"], m, objs["teeth"], objs["nose"], objs["tufts"], objs["belt"],
                            objs["shells"]] + side + pockets}
    for key, o in objs.items():
        if id(o) in done:
            continue
        cell = next((c for c, names in GEAR.items() if any(key.startswith(n) for n in names)), None)
        if cell is None:
            cell = "olive" if key.startswith(("pocket", "flap")) else "leather"
        smart_uv(o)
        uv_into(o, cell)
    A.done = set(CELLS)
    mat = A.material()
    for o in list(objs.values()) + list(boots["objects"]):
        o.data.materials.clear()
        o.data.materials.append(mat)
    return mat


def forearm_texture(sheets, skin_rgb, right=False, w=1024, h=512, seed=12):
    """The first-person bare forearm (fitted-rifle-hands.ts UVs: u round the arm, 0.5 toward the
    camera; v from the wrist, 0, to the elbow, 1). One map serves both forearms
    (first-person-skin.ts), so it is his left one, the one the rifle's handguard puts in front of
    the camera: his pale skin, the sleeve's lower half (the right arm's script stays a third
    person detail) and the spiked cuff as a painted band at the wrist: black leather, stitched
    edges, two rows of steel studs (the spikes seen end on)."""
    u = np.linspace(0, 1, w, dtype=np.float32)[None, :].repeat(h, 0)
    v = np.linspace(1, 0, h, dtype=np.float32)[:, None].repeat(w, 1)
    n1 = rng_noise((h, w), 30, seed)
    skin = np.asarray(skin_rgb, np.float32)[None, None] * (0.94 + 0.08 * n1[..., None])
    side = np.abs(u - 0.5) * 2
    col = skin * (1 - 0.15 * side[..., None] ** 1.5)
    sheet = sheets["right" if right else "left"]
    Hh, Ww = sheet.shape
    # The sheet's forearm: from the elbow (about 0.5 of the sheet) to the wrist (1.0); the
    # sheet's middle (the outer arm, where the designs sit) toward the camera, its seam (the
    # inner arm) away from it.
    ys = 0.52 + (1 - v) * 0.46
    xs = u
    ink = sheet[np.clip((ys * (Hh - 1)).astype(int), 0, Hh - 1), np.clip((xs * (Ww - 1)).astype(int), 0, Ww - 1)]
    col = blend(col, [0.05, 0.06, 0.08], ink * 0.9)
    # The cuff (third person: 74-93 % of the forearm from the elbow).
    lo, hi = 0.06, 0.26
    cuff = (v > lo) & (v < hi)
    a = np.clip((v - lo) / (hi - lo), 0, 1)
    grain = rng_noise((h, w), 3, seed + 2)
    leather = np.array([0.045, 0.04, 0.042], np.float32)[None, None] * (0.8 + 0.4 * grain[..., None])
    leather = leather * (1 - 0.25 * side[..., None] ** 1.5)
    stitch = (np.abs(a - 0.08) < 0.02) | (np.abs(a - 0.92) < 0.02)
    stitch &= np.sin(u * 2 * np.pi * 70) > 0.2
    leather = np.where(stitch[..., None], np.array([0.32, 0.3, 0.28]), leather)
    # Two rows of studs, offset half a step (9 round the arm, as the spikes).
    px = (hi - lo) * h  # the cuff's height in pixels
    for row, off in ((0.32, 0.0), (0.68, 0.5)):
        cu = ((u * 9 + off) % 1.0 - 0.5) * (w / 9)  # pixels from the stud's centre, round the arm
        cv = (a - row) * px
        r = np.sqrt(cu ** 2 + cv ** 2) / (0.11 * px)
        stud = r < 1
        shade = np.clip(1 - r, 0, 1) ** 0.5
        hl = np.clip(1 - np.sqrt((cu + 0.03 * px) ** 2 + (cv - 0.03 * px) ** 2) / (0.05 * px), 0, 1)
        steel = (0.35 + 0.4 * shade)[..., None] * np.array([0.78, 0.8, 0.84]) + hl[..., None] * 0.5
        ring = (r >= 1) & (r < 1.25)
        leather = np.where(stud[..., None], steel, np.where(ring[..., None], leather * 0.55, leather))
    col = np.where(cuff[..., None], leather, col)
    # A soft shadow on the skin round the cuff's edges.
    d = np.minimum(np.abs(v - lo), np.abs(v - hi))
    col = np.where(cuff[..., None], col, col * (0.72 + 0.28 * np.clip(d / 0.03, 0, 1))[..., None])
    return Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8))
