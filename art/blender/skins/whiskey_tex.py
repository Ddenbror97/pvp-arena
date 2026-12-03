"""
Whiskey Rose's atlas (whiskey.py), painted as Sakura Rogue's (sakura_tex): every part's texels
located in Anna's bind space (a raster of its UVs), so paint is placed on the body in 3D: the
freckles across the nose, the hair's strands flowing back to the ponytail, the rose tattoo
wrapping her left shoulder and arm across texture seams, the denim's wear on the knees. One atlas
for both rigs: 2048 colour, 1024 normal, 512 metal/roughness, as every skin.

The downloaded parts keep their own UVs and maps, resampled into their cells: the hat
(MadeByYeshe), the buckle (dmnscrm); the boots (alixor22) are repainted from their own leather's
grain in dark brown with Western stitching.
"""
import math, os
import numpy as np
from PIL import Image

import skinlib as S
import skintex as T
import sakura_design as D
import sakura_tex as X
import whiskey_design as W

CELLS = {
    "head": (0.0, 0.5, 0.5, 1.0), "arm": (0.5, 0.5, 1.0, 1.0), "jeans": (0.0, 0.1875, 0.5, 0.5),
    "body": (0.5, 0.25, 0.75, 0.5), "top": (0.75, 0.25, 1.0, 0.5), "boots": (0.5, 0.0, 0.75, 0.25),
    "hat": (0.75, 0.0, 1.0, 0.25),
    "hair": (0.0, 0.0, 0.125, 0.125), "buckle": (0.125, 0.0, 0.25, 0.125),
    "belt": (0.25, 0.0625, 0.5, 0.125), "bandolier": (0.25, 0.0, 0.5, 0.0625),
    "leather": (0.0, 0.125, 0.0625, 0.1875), "cuff": (0.0625, 0.125, 0.1875, 0.1875),
    "eye": (0.1875, 0.125, 0.25, 0.1875), "silver": (0.25, 0.125, 0.3125, 0.1875),
    "turquoise": (0.3125, 0.125, 0.375, 0.1875), "dark": (0.375, 0.125, 0.4375, 0.1875),
}
ROSE = np.array([0.56, 0.035, 0.06], np.float32)
ROSE_DEEP = np.array([0.3, 0.012, 0.03], np.float32)
INK = np.array([0.06, 0.055, 0.065], np.float32)
LEATHER = np.array([0.24, 0.13, 0.065], np.float32)
LEATHER_DARK = np.array([0.12, 0.065, 0.035], np.float32)
DENIM = np.array([0.075, 0.11, 0.2], np.float32)
IVORY = np.array([0.86, 0.82, 0.73], np.float32)
GOLD_THREAD = np.array([0.72, 0.5, 0.2], np.float32)

blend, stroke, smooth01, rng_noise = X.blend, X.stroke, X.smooth01, X.rng_noise
soft, surface_normal_at, raster, dilate = X.soft, X.surface_normal_at, X.raster, X.dilate
height_to_normal, load, flat_normal = X.height_to_normal, X.load, X.flat_normal


def sunkissed(col):
    """Anna's skin (median sRGB 0.64, 0.47, 0.39) to Whiskey's own: fair with warm peach, much
    lighter than Sakura's tan (owner, 2026-12-03: her own face), the texture's detail kept
    (per-channel gain, highlights rolled off)."""
    out = col * np.array([1.24, 1.3, 1.29], np.float32)
    return np.clip(out / (1 + 0.18 * np.clip(out - 0.75, 0, None)), 0, 1)


# ---- hair -------------------------------------------------------------------------------------------


def paint_hair(col, pos, nrm, mask, base_pt, seed=21):
    """Dark brunette hair on the scalp: strands sweeping back from the hairline to the low ponytail's
    gather at the nape, chestnut lights in the clumps, a soft irregular hairline with fine baby
    hairs. Returns (colour, hair amount)."""
    Q = pos[mask]
    h = W.hair_amount(Q).astype(np.float32)
    a = base_pt - D.HEAD_C
    a /= np.linalg.norm(a)
    e1 = np.cross(a, [1.0, 0, 0])
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(a, e1)
    v = Q - D.HEAD_C
    w = v - (v @ a)[:, None] * a
    psi = np.arctan2(w @ e2, w @ e1)
    s = (v @ a) / np.maximum(np.linalg.norm(v, axis=1), 1e-6)
    r = np.random.default_rng(seed)
    n = np.zeros(len(Q), np.float32)
    for f, amp in ((120, 0.35), (230, 0.3), (410, 0.25), (690, 0.2)):
        n += amp * np.sin(psi * f + r.uniform(0, 6.3) + 0.9 * np.sin(s * 8 + r.uniform(0, 6))).astype(np.float32)
    n = 0.5 + 0.5 * np.tanh(n * 1.6)
    dark = np.array([0.085, 0.05, 0.03], np.float32)
    light = np.array([0.3, 0.175, 0.095], np.float32)
    hair = dark + (light - dark) * n[:, None]
    clump = np.sin(psi * 31 + 1.4 * np.sin(s * 4)) * 0.5 + 0.5
    hair = hair * (0.78 + 0.45 * clump[:, None])
    jag = 0.5 + 0.5 * np.sin(psi * 480 + r.uniform(0, 6)) * np.sin(psi * 167 + r.uniform(0, 6))
    hh = smooth01(h * 1.6 - 0.45 * jag) ** 0.8
    fringe = np.clip(1 - np.abs(hh - 0.45) * 2.2, 0, 1)
    hair = hair * (1 - 0.3 * fringe[:, None]) + np.array([0.2, 0.12, 0.07]) * (0.3 * fringe[:, None])
    hh = hh * (0.55 + 0.45 * smooth01(h * 2.5))
    out = col.copy()
    sub = out[mask]
    out[mask] = sub * (1 - hh[:, None]) + hair * hh[:, None]
    return out, h


def paint_tail(shape, tie_s, seed=8):
    """The ponytail's strands along it (v), dark brunette with chestnut lights brightening toward
    the tip; under the tie the hair is gathered tight (darker, finer)."""
    h, w = shape
    v, u = np.mgrid[0:h, 0:w].astype(np.float32)
    u /= w
    v = 1 - v / h
    r = np.random.default_rng(seed)
    n = np.zeros(shape, np.float32)
    for f, amp in ((19, 0.4), (37, 0.3), (71, 0.25), (127, 0.2)):
        n += amp * np.sin(2 * np.pi * (u * f + 0.35 * np.sin(v * 7 + r.uniform(0, 6)) * f / 60) + r.uniform(0, 6))
    n = 0.5 + 0.5 * np.tanh(n * 1.5)
    dark = np.array([0.08, 0.047, 0.028], np.float32)
    light = np.array([0.32, 0.185, 0.1], np.float32)
    col = dark + (light - dark) * n[..., None] * (0.8 + 0.4 * v[..., None])
    for c0, wd in ((0.2, 0.06), (0.62, 0.05)):
        d = np.abs(((u - c0 + 0.5) % 1.0) - 0.5)
        k = smooth01((wd - d) / (wd * 0.6)) * (0.3 + 0.5 * v) * n
        col = col * (1 - k[..., None]) + np.array([0.42, 0.25, 0.12]) * k[..., None]
    gathered = np.clip(1 - np.abs(v - tie_s) / 0.05, 0, 1)
    col = col * (1 - 0.35 * gathered[..., None])
    H = n * 0.8
    return col, height_to_normal(H, 3.0), np.full(shape, 0.5, np.float32)


# ---- face -------------------------------------------------------------------------------------------


def paint_face(col, pos, nrm, mask, lids, tree):
    """Natural Western makeup on a real face: skin softened only a little (texture kept), freckles
    across the nose and cheeks, a warm bronze blush and contour, soft brown shadow and a smudged
    brown-black liner, mascara-dark lash line, full natural brunette brows, rose-nude lips.
    Returns (colour, lip coverage)."""
    from scipy import ndimage
    out = col.copy()
    front = mask & (nrm[..., 1] < 0.25)
    face = front & (np.abs(pos[..., 0]) < 0.075) & (pos[..., 2] > 1.44) & (pos[..., 2] < 1.62)
    blur = np.stack([ndimage.gaussian_filter(out[..., c], 1.6) for c in range(3)], -1)
    fw = ndimage.gaussian_filter(face.astype(np.float32), 6) * 0.35
    out = out * (1 - fw[..., None]) + blur * fw[..., None]
    eL, eR = lids["L"][0], lids["R"][0]
    mid = (eL + eR) / 2
    # The base head's own brows (baked dark, Sakura has the same) are taken out: the texels above
    # each eye darker than the skin round them are refilled from that skin (normalised blur),
    # with the skin's fine grain kept; her own brows are painted below.
    L = out.mean(-1)
    zone = np.zeros(mask.shape, bool)
    for ec in (eL, eR):
        d = pos - ec
        zone |= front & (d[..., 2] > 0.007) & (d[..., 2] < 0.034) & (np.abs(d[..., 0]) < 0.033) & (d[..., 1] < -0.004)
    if zone.any():
        ref = np.median(L[zone])
        px = mask.shape[0] / 1024  # texels per 1024-cell texel
        # The brow's hairs: darker than the skin a few millimetres round them (not the brow
        # bone's baked shade, which is broad), and darker than the zone's skin overall.
        Lf = np.where(front, L, ref)
        local = ndimage.gaussian_filter(Lf, 7 * px)
        dark = zone & (L < local * 0.92) & (L < ref * 1.02)
        dark = ndimage.binary_opening(dark, iterations=1)
        dark = ndimage.binary_dilation(dark, iterations=max(1, int(round(3 * px)))) & front
        keep = (front & ~dark).astype(np.float32)
        den = ndimage.gaussian_filter(keep, 7 * px)
        # Refill only where there is skin round about to take it from (not at an island's edge).
        m = ndimage.gaussian_filter(dark.astype(np.float32), 1.5 * px) * smooth01((den - 0.05) / 0.1)
        fill = np.stack([ndimage.gaussian_filter(out[..., c] * keep, 7 * px) for c in range(3)], -1) / np.maximum(den, 0.05)[..., None]
        grain = (L - ndimage.gaussian_filter(L, 2.0))[..., None]
        fill = np.clip(fill + 0.35 * np.clip(grain, -0.03, 0.03), 0, 1)
        out = out * (1 - m[..., None]) + fill * m[..., None]
    for side, ec in ((1, eL), (-1, eR)):
        out = blend(out, [0.86, 0.5, 0.44], soft(pos, front, ec + np.array([0.018 * side, -0.016, -0.032]), 0.018) * 0.2)
        out = blend(out, [0.55, 0.37, 0.29], soft(pos, front, ec + np.array([0.035 * side, 0.0, -0.05]), 0.014) * 0.16)
        out = blend(out, [1.0, 0.86, 0.72], soft(pos, front, ec + np.array([0.014 * side, -0.016, -0.014]), 0.008) * 0.1)
    # Freckles: small irregular warm-brown dots over the nose's bridge and across the cheeks,
    # densest on the bridge and the cheek tops, varied in size and strength.
    rng = np.random.default_rng(42)
    fr = np.zeros(mask.shape, np.float32)
    centres = []
    for _ in range(420):
        side = rng.choice([-1, 1])
        t = rng.random()
        if t < 0.3:  # the bridge
            c = mid + np.array([rng.normal(0, 0.009), -0.045, -0.018 + rng.normal(0, 0.006)])
        else:  # across a cheek
            c = mid + np.array([side * rng.uniform(0.012, 0.05), -0.035, -0.03 + rng.normal(0, 0.008)])
        centres.append((c, rng.uniform(0.00035, 0.0008), rng.uniform(0.2, 0.55)))
    Q = pos[front]
    sub = np.zeros(len(Q), np.float32)
    for c, rad, k in centres:
        loc, _ = surface_normal_at(tree, c)
        d = np.linalg.norm(Q - loc, axis=1)
        sub = np.maximum(sub, k * smooth01((rad - d) / (rad * 0.6) + 0.5))
    fr[front] = sub
    out = blend(out, [0.55, 0.32, 0.2], fr * 0.6)
    # Sun on the nose's bridge (a warm flush across it).
    out = blend(out, [0.85, 0.52, 0.45], soft(pos, front, mid + np.array([0.0, -0.04, -0.022]), 0.012) * 0.16)
    for key, side in (("L", 1), ("R", -1)):
        ec, up, lo = lids[key]
        if len(up) >= 3:
            outer = up[-1]
            lid = up + np.array([0, -0.0012, 0.0035])
            cov = stroke(pos, front, lid, 0.004, 0.006, soft=0.005)
            out = blend(out, [0.36, 0.22, 0.15], cov * 0.4)
            tail = outer + np.array([0.006 * side, -0.001, 0.0025])
            cov = stroke(pos, front, np.vstack([up, tail]), 0.0011, 0.0019, soft=0.0007)
            out = blend(out, [0.06, 0.035, 0.03], cov * 0.92)
        if len(lo) >= 3:
            cov = stroke(pos, front, lo, 0.0008, 0.0013, soft=0.0009)
            out = blend(out, [0.18, 0.1, 0.08], cov * 0.5)
        brow = np.array([ec + np.array([-0.017 * side, -0.02, 0.0145]), ec + np.array([-0.004 * side, -0.022, 0.0168]),
                         ec + np.array([0.01 * side, -0.02, 0.0178]), ec + np.array([0.023 * side, -0.013, 0.0145])])
        for i in range(len(brow)):
            brow[i], _ = surface_normal_at(tree, brow[i])
        brow = D.G.catmull(brow, 24)
        out = brow_hairs(out, pos, front, brow, tree, seed=7 if side > 0 else 11)
    mouth = front & (np.abs(pos[..., 0]) < 0.03) & (pos[..., 2] > 1.484) & (pos[..., 2] < 1.524)
    ratio = col[..., 0] / np.maximum(col[..., 1], 0.02)
    skin_ratio = np.median(ratio[mouth]) if mouth.any() else 1.4
    red = np.clip((ratio - skin_ratio - 0.06) / 0.12, 0, 1) * mouth
    red = ndimage.gaussian_filter(red.astype(np.float32), 1.2)
    edge = np.clip(red * (1 - red) * 4, 0, 1)
    out = blend(out, [0.74, 0.43, 0.41], np.clip(red * 1.25, 0, 1) * 0.65)
    out = blend(out, [0.55, 0.3, 0.28], edge * 0.22)
    return out, np.clip(red * 1.25, 0, 1)


def brow_hairs(out, pos, front, brow, tree, seed):
    """A full, natural, nearly straight brow (owner: her own face): a soft brown powder under some
    240 single hairs, the inner ones rising, the rest lying along the brow toward a fine tail."""
    rng = np.random.default_rng(seed)
    seg = np.linalg.norm(np.diff(brow, axis=0), axis=1)
    L = np.r_[0, np.cumsum(seg)] / seg.sum()
    out = blend(out, [0.36, 0.24, 0.16], stroke(pos, front, brow, 0.0036, 0.0011, soft=0.0022) * 0.42)
    cov = np.zeros(front.shape, np.float32)
    up = np.array([0.0, 0.0, 1.0])
    for _ in range(240):
        t = rng.random() ** 0.8
        k = min(int(np.searchsorted(L, t, side="right")) - 1, len(brow) - 2)
        f = (t - L[k]) / max(L[k + 1] - L[k], 1e-9)
        p = brow[k] + (brow[k + 1] - brow[k]) * f
        T = brow[k + 1] - brow[k]
        T /= np.linalg.norm(T)
        U = up - T * (up @ T)
        U /= np.linalg.norm(U)
        h = 0.0036 * (1 - t) + 0.001 * t
        start = p + U * rng.uniform(-1.0, 0.55) * h
        rise = np.clip(1 - t / 0.3, 0, 1)  # the inner third's hairs rise
        d = T * (1 - 0.75 * rise) + U * (0.3 + 0.75 * rise) + rng.normal(0, 0.12, 3)
        d /= np.linalg.norm(d)
        end = start + d * rng.uniform(0.003, 0.0055)
        mid = (start + end) / 2 + U * 0.0003
        pts = np.array([surface_normal_at(tree, q)[0] for q in (start, mid, end)])
        cov = np.maximum(cov, stroke(pos, front, pts, 0.0004, 0.00015, soft=0.00035) * rng.uniform(0.55, 0.95))
    return blend(out, [0.16, 0.095, 0.055], cov * 0.92)


def paint_eye(path, size):
    """Anna's iris to hazel-green: green-olive outside, an amber-gold ring round the pupil, a
    darker limbal ring."""
    col = load(path, size)
    yy, xx = np.indices((size, size)).astype(np.float32)
    r = np.hypot(xx / size - 0.5, yy / size - 0.5)
    iris = smooth01((0.112 - r) / 0.012)
    L = col.mean(-1, keepdims=True)
    green = np.array([0.3, 0.42, 0.22], np.float32) * (0.45 + 1.3 * L)
    amber = np.array([0.55, 0.36, 0.12], np.float32) * (0.4 + 1.25 * L)
    t = smooth01((r - 0.038) / 0.022)[..., None]
    hazel = amber * (1 - t) + green * t
    ring = np.exp(-((r - 0.106) / 0.008) ** 2)
    out = col * (1 - iris[..., None]) + hazel * iris[..., None]
    out = out * (1 - 0.55 * ring[..., None])
    return np.clip(out, 0, 1)


# ---- the rose tattoo -----------------------------------------------------------------------------


def plane_coords(pos, mask, centre, normal):
    n = np.asarray(normal, float)
    n /= np.linalg.norm(n)
    ref = np.array([0, 0, 1.0]) if abs(n[2]) < 0.9 else np.array([1.0, 0, 0])
    e1 = np.cross(n, ref)
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(n, e1)
    Q = pos[mask] - centre
    return Q @ e1, Q @ e2, Q @ n


def rose(pos, nrm, mask, centre, normal, size, rot=0.0):
    """A traditional rose seen from above on the surface plane at `centre` (radius `size`): cupped
    petals in three rings round a spiral heart. Returns (fill, shade, line) coverage."""
    x, y, z = plane_coords(pos, mask, centre, normal)
    near = (np.abs(x) < size * 1.3) & (np.abs(y) < size * 1.3) & (np.abs(z) < size) & ((nrm[mask] @ normal) > 0.2)
    fill = np.zeros(mask.shape, np.float32)
    shade = np.zeros(mask.shape, np.float32)
    line = np.zeros(mask.shape, np.float32)
    if not near.any():
        return fill, shade, line
    r = np.hypot(x[near], y[near]) / size
    th = np.arctan2(y[near], x[near]) + rot
    outline = 1 - 0.1 * np.abs(np.sin(2.5 * th))
    f = smooth01((outline - r) / 0.05)
    ln = np.exp(-((outline - r) / 0.035) ** 2)
    sh = np.zeros_like(r)
    for k, (rk, nk, ph) in enumerate(((0.78, 5, 0.3), (0.55, 4, 1.4), (0.33, 3, 2.2))):
        edge = rk * (1 - 0.13 * np.cos(nk * (th - ph)))
        arc = np.sin(nk * (th - ph) / 2) ** 2 > 0.15  # the petals' cupped edges, overlapping
        ln = np.maximum(ln, np.exp(-((r - edge) / 0.03) ** 2) * arc)
        sh = np.maximum(sh, smooth01((r - edge + 0.12) / 0.12) * (r < edge + 0.02) * 0.6)
    spiral = (np.log(np.maximum(r, 1e-3) / 0.05) / 0.35 - th / (2 * np.pi)) % 1.0
    heart = (r < 0.24) & (np.abs(spiral - 0.5) < 0.12)
    ln = np.maximum(ln, heart * 0.9)
    sh = np.maximum(sh, (r < 0.2) * 0.8)
    for arr, val in ((fill, f), (shade, sh * f), (line, np.clip(ln, 0, 1) * (r < outline + 0.06))):
        tmp = np.zeros(int(mask.sum()), np.float32)
        tmp[near] = val
        arr[mask] = tmp
    return fill, shade, line


def leaf(pos, nrm, mask, base, tip, width):
    """A pointed leaf from base to tip on the surface (fill, line)."""
    axis = tip - base
    L = np.linalg.norm(axis)
    u = axis / L
    Q = pos[mask] - base
    t = Q @ u
    perp = np.linalg.norm(Q - t[:, None] * u, axis=1)
    s = np.clip(t / L, 0, 1)
    half = width * np.sin(np.pi * s) ** 0.8 * (1 - 0.3 * s)
    inside = (t > 0) & (t < L) & (perp < half + 0.0006)
    f = np.zeros(mask.shape, np.float32)
    ln = np.zeros(mask.shape, np.float32)
    tmp = (inside & (perp < half)).astype(np.float32)
    f[mask] = tmp
    edge = inside & (np.abs(perp - half) < 0.0005)
    vein = (t > 0) & (t < L * 0.9) & (perp < 0.00035)
    ln[mask] = (edge | vein).astype(np.float32)
    return f, ln


def tattoo_prims(tree, Lc):
    """Her left shoulder and upper arm: a dark thorned branch from the collarbone's end over the
    shoulder, winding down the outer arm to above the elbow, two roses on it (a large one on the
    shoulder cap, a smaller one mid-arm), a bud, leaves; on the left outer forearm a small rose
    on a short stem (seen in first person too)."""
    sh, el, wr = Lc["LeftArm"], Lc["LeftForeArm"], Lc["LeftHand"]
    cl = Lc["LeftShoulder"]
    u = (el - sh) / np.linalg.norm(el - sh)
    ref = np.array([0, -1.0, 0])
    e1 = ref - (ref @ u) * u
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(u, e1)

    def on_arm(a, b, t, ang, reach=0.2):
        uu = (b - a) / np.linalg.norm(b - a)
        f1 = ref - (ref @ uu) * uu
        f1 /= np.linalg.norm(f1)
        f2 = np.cross(uu, f1)
        c = a + (b - a) * t
        d = f1 * math.cos(ang) + f2 * math.sin(ang)
        loc, _ = D.G.cast(tree, c, d, reach)
        return loc
    top, _ = D.G.outer_point(tree, (cl + sh) / 2, np.array([0.15, 0.1, 1.0]) / np.linalg.norm([0.15, 0.1, 1.0]), 0.2)
    pts = [top] + [on_arm(sh, el, t, a) for t, a in ((0.05, -0.6), (0.2, 0.3), (0.4, 1.0), (0.6, 1.7), (0.8, 2.2))]
    pts = [p for p in pts if p is not None]
    stem = D.G.catmull(np.array(pts), 70)
    L, _, _ = D.G.nearest(tree, stem, 0.1)
    stems = [L]
    roses = []
    p_big = on_arm(sh, el, 0.06, 0.4)
    if p_big is not None:
        roses.append((p_big, 0.03, 0.4))
    p_mid = on_arm(sh, el, 0.48, 1.3)
    if p_mid is not None:
        roses.append((p_mid, 0.021, 1.9))
    leaves = []
    for k, side in ((0.25, 1), (0.42, -1), (0.62, 1), (0.78, -1), (0.9, 1)):
        i = int(k * (len(L) - 1))
        p = L[i]
        tng = L[min(len(L) - 1, i + 3)] - L[max(0, i - 3)]
        tng /= np.linalg.norm(tng)
        _, nn = surface_normal_at(tree, p)
        out = np.cross(nn, tng) * side
        tip = p + (out * 0.75 + tng * 0.5) * 0.024
        tip, _ = surface_normal_at(tree, tip)
        leaves.append((p, tip, 0.0055))
    thorns = []
    for k in np.linspace(0.12, 0.95, 9):
        i = int(k * (len(L) - 1))
        p = L[i]
        tng = L[min(len(L) - 1, i + 2)] - L[max(0, i - 2)]
        tng /= np.linalg.norm(tng)
        _, nn = surface_normal_at(tree, p)
        side = 1 if int(k * 20) % 2 else -1
        thorns.append(np.array([p + np.cross(nn, tng) * side * 0.002, p + (np.cross(nn, tng) * side * 0.7 + tng * 0.5) * 0.006]))
    bud = on_arm(sh, el, 0.86, 2.4)
    if bud is not None:
        roses.append((bud, 0.009, 0.8))
    # Forearm: a small rose on the outer forearm, its stem toward the wrist.
    fa = on_arm(el, wr, 0.38, 2.0)
    fstem = []
    if fa is not None:
        roses.append((fa, 0.014, 2.6))
        s2 = [on_arm(el, wr, t, 2.0 + 0.3 * (t - 0.38)) for t in (0.42, 0.5, 0.58)]
        s2 = [p for p in s2 if p is not None]
        if len(s2) >= 3:
            fstem = [D.G.catmull(np.array(s2), 20)]
    return stems + fstem, roses, leaves, thorns


def paint_tattoos(col, pos, nrm, mask, tree, prims):
    stems, roses, leaves, thorns = prims
    out = col.copy()
    ink = np.zeros(mask.shape, np.float32)
    for k, p in enumerate(stems):
        ink = np.maximum(ink, stroke(pos, mask, p, 0.0018 if k == 0 else 0.0012, 0.0009, soft=0.0005))
    for p in thorns:
        ink = np.maximum(ink, stroke(pos, mask, p, 0.0011, 0.0002, soft=0.0004))
    lf = np.zeros(mask.shape, np.float32)
    ll = np.zeros(mask.shape, np.float32)
    for b, t, w in leaves:
        f, ln = leaf(pos, nrm, mask, b, t, w)
        lf = np.maximum(lf, f)
        ll = np.maximum(ll, ln)
    out = blend(out, [0.13, 0.17, 0.13], lf * 0.7)  # dark botanical leaves (blue-green black)
    ink = np.maximum(ink, ll)
    for c, sz, rot in roses:
        cc, nn = surface_normal_at(tree, c)
        fill, shade, line = rose(pos, nrm, mask, cc, nn, sz, rot)
        out = blend(out, ROSE, fill * 0.85)
        out = blend(out, ROSE_DEEP, shade * 0.8)
        # Ink settles into skin: a little of the skin's own light comes through.
        out = blend(out, col * 0.9, fill * 0.12)
        ink = np.maximum(ink, line * fill.clip(0, 1) + line * 0.0)
        ink = np.maximum(ink, line)
    out = blend(out, INK, ink * 0.85)
    return out


# ---- gloves -----------------------------------------------------------------------------------------


def paint_gloves(col, pos, nrm, mask, J):
    """Fingerless brown leather gloves: palm, back and the first finger joint covered, the
    fingers bare past it with natural nails (a soft nude polish); a stitched edge round each
    opening and the cuff, the palms and the knuckles worn lighter, a darker strap with a snap on
    the back of the wrist. Returns (colour, glove coverage)."""
    from scipy import ndimage
    out = col.copy()
    Q = pos[mask]
    glove = np.zeros(len(Q), np.float32)
    nail = np.zeros(len(Q), np.float32)
    palmside = np.zeros(len(Q), np.float32)
    knuck = np.zeros(len(Q), np.float32)
    for s in ("L", "R"):
        wr = J[f"CC_Base_{s}_Hand"]
        fa = J[f"CC_Base_{s}_ForearmTwist02"]
        u = (wr - fa) / np.linalg.norm(wr - fa)
        t = (Q - wr) @ u
        hand = (t > -0.03) & (np.linalg.norm(Q - wr, axis=1) < 0.16)
        best = np.full(len(Q), np.inf)
        seg = np.zeros(len(Q), int)
        tip_t = np.zeros(len(Q))
        for f in ("Thumb", "Index", "Mid", "Ring", "Pinky"):
            j1, j2, j3 = (J[f"CC_Base_{s}_{f}{k}"] for k in (1, 2, 3))
            tip = j3 + (j3 - j2) * 0.85
            for k, (a, b) in enumerate(((j1, j2), (j2, j3), (j3, tip))):
                d, tt = X.seg_dist(Q, a, b)
                better = d < best
                best = np.where(better, d, best)
                seg = np.where(better, k + (1 if f == "Thumb" else 0), seg)
                tip_t = np.where(better, tt if k == 2 else 0, tip_t)
        palm_d, _ = X.seg_dist(Q, wr, (J[f"CC_Base_{s}_Mid1"] + J[f"CC_Base_{s}_Ring1"]) / 2)
        open_ = (seg >= 1) & (best < palm_d + 0.004)
        g = hand & ~open_ & (t > -0.025)
        glove = np.maximum(glove, g.astype(np.float32))
        across = J[f"CC_Base_{s}_Index1"] - J[f"CC_Base_{s}_Pinky1"]
        back = np.cross(across, u) * (1 if s == "L" else -1)
        back /= np.linalg.norm(back)
        dorsal = (nrm[mask] @ back) > 0.3
        nail = np.maximum(nail, ((seg == 2) & (tip_t > 0.45) & dorsal & hand).astype(np.float32))
        palmside = np.maximum(palmside, (((nrm[mask] @ back) < -0.4) & g).astype(np.float32))
        for f in ("Index", "Mid", "Ring", "Pinky"):
            knuck = np.maximum(knuck, (np.linalg.norm(Q - J[f"CC_Base_{s}_{f}1"], axis=1) < 0.009) * dorsal)
    gm = np.zeros(mask.shape, np.float32)
    gm[mask] = glove
    gm = ndimage.gaussian_filter(gm, 1.0)
    grain = 0.85 + 0.15 * rng_noise(mask.shape, 3, 5) + 0.08 * (rng_noise(mask.shape, 14, 6) - 0.5)
    leather = np.array([0.2, 0.105, 0.05], np.float32)[None, None] * grain[..., None]
    wear = np.zeros(mask.shape, np.float32)
    wear[mask] = np.maximum(palmside * 0.6, knuck * 0.8)
    wear = ndimage.gaussian_filter(wear, 2.0) * (0.6 + 0.4 * rng_noise(mask.shape, 5, 9))
    leather = leather * (1 + 0.55 * wear[..., None])
    out = blend(out, leather, np.clip(gm * 1.6, 0, 1))
    inner = np.clip(1 - np.abs(gm - 0.8) * 12, 0, 1)
    yy, xx = np.indices(mask.shape)
    dash = (np.sin((xx + yy) * 0.9) > 0).astype(np.float32)
    out = blend(out, [0.62, 0.5, 0.34], inner * dash * 0.8)
    nm = np.zeros(mask.shape, np.float32)
    nm[mask] = nail
    nm = ndimage.gaussian_filter(nm, 0.8)
    out = blend(out, [0.78, 0.55, 0.5], np.clip(nm * 1.5, 0, 1) * 0.7)
    return out, gm


# ---- the top ------------------------------------------------------------------------------------------


def paint_top(pos, nrm, mask, field, Lc):
    """Ivory cotton jersey: a fine knit, bound edges at the neck and armholes, side seams, soft
    folds at the waist where it is tucked and under the bust, a little dust and wear low on the
    front and at the sides."""
    sh = mask.shape
    yy, xx = np.indices(sh).astype(np.float32)
    knit = 0.5 + 0.25 * np.sin(xx * 2.1) * np.sin(yy * 1.5) + 0.25 * (rng_noise(sh, 2, 31) - 0.5)
    col = IVORY * (0.9 + 0.12 * knit[..., None])
    H = knit * 0.25
    z = pos[..., 2]
    az = np.degrees(np.arctan2(pos[..., 0], -(pos[..., 1] - D.Y_MID)))
    f = np.zeros(sh, np.float32)
    f[mask] = field(pos[mask])
    edge = mask & (f < 0.007) & (z > 1.0)
    col = np.where(edge[..., None], col * 0.93, col)
    H = np.where(edge, 0.85, H)
    stitch = mask & (np.abs(f - 0.0075) < 0.0007) & (z > 1.0)
    col = blend(col, IVORY * 0.78, stitch.astype(np.float32) * 0.8)
    seam = mask & (np.abs(np.abs(az) - 92) < 0.8)
    col = blend(col, IVORY * 0.8, seam.astype(np.float32) * 0.7)
    H = np.where(seam, H - 0.4, H)
    # Folds: horizontal soft ridges above the tuck (blousing), diagonal drag under the bust.
    tuck = smooth01((1.05 - z) / 0.08) * mask
    ph = rng_noise(sh, 40, 32) * 6
    folds = tuck * (0.5 + 0.5 * np.sin(z * 260 + ph + az * 0.05))
    H = H + folds * 0.9
    col = col * (1 - 0.06 * folds[..., None])
    bust = mask & (z > 1.13) & (z < 1.2) & (pos[..., 1] < 0)
    drag = bust * (0.5 + 0.5 * np.sin((z - np.abs(pos[..., 0]) * 0.6) * 420)) * smooth01((1.2 - z) / 0.05)
    H = H + drag * 0.5
    # Dust and wear: low on the front, the sides, a few smudges.
    dust = rng_noise(sh, 30, 33) * smooth01((1.1 - z) / 0.12) * 0.6 + 0.4 * rng_noise(sh, 8, 34) ** 3
    col = blend(col, [0.6, 0.5, 0.38], np.clip(dust * 0.35, 0, 0.4) * mask)
    col = dilate(col, mask)
    nm = height_to_normal(dilate(H.astype(np.float32), mask), 1.8)
    return col, nm, np.full(sh, 0.9, np.float32)


# ---- jeans ------------------------------------------------------------------------------------------


def paint_jeans(pos, nrm, mask, Lc, tree):
    """Dark indigo denim: a right-hand twill, the weft's white showing where it wears (the thighs'
    fronts, the knees, whiskers at the hips, honeycombs behind the knees, the seams' edges),
    gold topstitching on the outseams' felled seams, the inseams, the yoke, the fly, the
    waistband and its belt loops, front scoop pockets with copper rivets, back patch pockets
    with a stitched arc."""
    sh = mask.shape
    yy, xx = np.indices(sh).astype(np.float32)
    Q = pos[mask]
    side, az = X.leg_coords(Q, Lc)
    z = Q[:, 2]
    # Twill in 3D (no seams in the pattern): diagonal ridges round each leg.
    tw = np.zeros(sh, np.float32)
    tw[mask] = 0.5 + 0.5 * np.sin(z * 2200 + np.radians(az) * 160 * side)
    slub = rng_noise(sh, 6, 41) * 0.5 + rng_noise(sh, 40, 42) * 0.5
    base = DENIM * (0.82 + 0.22 * tw[..., None] + 0.25 * (slub[..., None] - 0.5))
    col = base.copy()
    H = tw * 0.35
    # Wear (fading toward a lighter blue with white flecks).
    fade = np.zeros(len(Q), np.float32)
    for s_, sg in (("Left", 1), ("Right", -1)):
        knee = Lc[s_ + "Leg"]
        m = side == sg
        fade[m] += 0.55 * np.exp(-((z[m] - knee[2] - 0.01) / 0.06) ** 2) * np.exp(-(az[m] / 55) ** 2)
        fade[m] += 0.4 * np.exp(-((z[m] - 0.7) / 0.13) ** 2) * np.exp(-(az[m] / 50) ** 2)
    whisk = ((z > 0.8) & (z < 0.9) & (Q[:, 1] < 0) & (np.abs(Q[:, 0]) > 0.04)).astype(np.float32)
    whisk *= (np.sin(z * 200 - np.abs(Q[:, 0]) * 120) > 0.75) * 0.5
    fade = np.clip(fade + whisk, 0, 1)
    fl = np.zeros(sh, np.float32)
    fl[mask] = fade
    flecks = (rng_noise(sh, 1.5, 43) > 0.6).astype(np.float32)
    worn = np.array([0.3, 0.42, 0.58], np.float32) * (0.85 + 0.3 * tw[..., None])
    col = blend(col, worn, fl * (0.45 + 0.4 * flecks))
    # Seams (darker valley), topstitching (gold dashes) either side.
    seam = np.zeros(len(Q), np.float32)
    stitch = np.zeros(len(Q), np.float32)
    leg = z < 0.84
    for target, w2 in ((90, 1.3), (-90, 1.1)):
        d = np.abs(az - target)
        seam = np.maximum(seam, (d < w2) * leg)
        stitch = np.maximum(stitch, ((np.abs(d - 2.6) < 0.55) | (np.abs(d - 4.4) < 0.55)) * leg * (target == 90))
        stitch = np.maximum(stitch, (np.abs(d - 2.4) < 0.5) * leg * (target == -90))
    seam = np.maximum(seam, ((np.abs(Q[:, 0]) < 0.0022) & (z > 0.8)).astype(np.float32))
    top = 0.982 + 0.012 * np.clip((Q[:, 1] + 0.02) / 0.1, 0, 1) - 0.008 * np.exp(-(Q[:, 0] / 0.07) ** 2) * (Q[:, 1] < 0)
    dt = top - z
    wb = dt < 0.038
    seam = np.maximum(seam, (np.abs(dt - 0.038) < 0.0018).astype(np.float32))
    stitch = np.maximum(stitch, ((np.abs(dt - 0.006) < 0.0009) | (np.abs(dt - 0.033) < 0.0009)).astype(np.float32))
    # Back yoke (a V down to the centre seam).
    back = Q[:, 1] > 0.01
    yoke_z = 0.915 - 0.03 * np.clip(1 - np.abs(Q[:, 0]) / 0.12, 0, 1)
    seam = np.maximum(seam, (back & (np.abs(z - yoke_z) < 0.0018) & (dt > 0.038)).astype(np.float32))
    stitch = np.maximum(stitch, (back & (np.abs(z - yoke_z - 0.004) < 0.0008)).astype(np.float32))
    # Fly: a J stitch on her left of the centre.
    front = Q[:, 1] < 0
    fx = Q[:, 0]
    fly = front & (((np.abs(fx - 0.026) < 0.0009) & (z > 0.86) & (dt > 0.038)) |
                   ((np.hypot(fx - 0.012, z - 0.86) - 0.014 < 0.0009) & (np.hypot(fx - 0.012, z - 0.86) - 0.014 > -0.0009) & (z < 0.86)))
    stitch = np.maximum(stitch, fly.astype(np.float32))
    # Front scoop pockets: a curve from the waistband down to the side seam.
    for sg in (1, -1):
        px = sg * fx
        curve = 0.978 - 0.095 * np.clip((px - 0.06) / 0.09, 0, 1) ** 0.6
        pk = front & (px > 0.06) & (px < 0.16) & (np.abs(z - curve) < 0.0018) & (dt > 0.038)
        seam = np.maximum(seam, pk.astype(np.float32))
        stitch = np.maximum(stitch, (front & (px > 0.06) & (px < 0.16) & (np.abs(z - curve + 0.005) < 0.0008)).astype(np.float32))
    # Back patch pockets: rounded pentagons with a stitched arc inside.
    pocket = np.zeros(len(Q), bool)
    pedge = np.zeros(len(Q), np.float32)
    for sg in (1, -1):
        cx = 0.068 * sg
        lx = (Q[:, 0] - cx) / 0.055
        lz = (z - 0.865) / 0.07
        shape_ = (np.abs(lx) < 1 - 0.25 * np.clip(-lz, 0, 1)) & (lz > -1) & (lz < 1)
        inside = back & shape_
        pocket |= inside
        rim = back & (np.abs(lx) < 1.06 - 0.25 * np.clip(-lz, 0, 1)) & (lz > -1.08) & (lz < 1.02) & ~shape_
        pedge = np.maximum(pedge, rim.astype(np.float32))
        arc = back & shape_ & (np.abs(lz - (0.2 - 0.45 * (np.cos(lx * 2.4)))) < 0.03)
        stitch = np.maximum(stitch, arc.astype(np.float32))
    seam = np.maximum(seam, pedge)
    # Belt loops (under the belt, their stitched ends just show above and below).
    loops = np.zeros(len(Q), bool)
    qaz = np.degrees(np.arctan2(Q[:, 0], -(Q[:, 1] - 0.012)))
    for a in (-150, -95, -45, 45, 95, 150, 180):
        loops |= (np.abs(((qaz - a + 180) % 360) - 180) < 3.2) & (dt < 0.042)
    sub = col[mask]
    sub = np.where(pocket[:, None], sub * 1.06, sub)
    sub = np.where(wb[:, None], sub * 1.08, sub)
    sub = np.where(loops[:, None], sub * 1.15, sub)
    sub = blend(sub, DENIM * 0.45, seam * 0.85)
    dash = (np.sin((z + Q[:, 0] + Q[:, 1]) * 1100) > -0.1).astype(np.float32)
    sub = blend(sub, GOLD_THREAD, stitch * dash * 0.9)
    col[mask] = sub
    Hs = H[mask]
    Hs = Hs - seam * 0.7 + pocket * 0.3 + wb * 0.2 + loops * 0.4 + stitch * dash * 0.2
    H[mask] = Hs
    # Copper rivets at the pockets' corners.
    riv = np.zeros(sh, np.float32)
    for sg in (1, -1):
        for c in ((0.06 * sg, -0.2, 0.972), (0.155 * sg, -0.2, 0.89)):
            loc, _ = D.G.cast(tree, (c[0], c[1], c[2]), (0, 1, 0), 0.6)
            if loc is not None:
                riv = np.maximum(riv, soft(pos, mask, loc, 0.0028) > 0.4)
    col = blend(col, [0.62, 0.36, 0.18], riv)
    H = H + riv * 0.6
    col = dilate(col, mask)
    nm = height_to_normal(dilate(H.astype(np.float32), mask), 2.4)
    rough = np.where(riv > 0, 0.4, 0.88).astype(np.float32)
    metal = (riv > 0).astype(np.float32) * 0.8
    return col, nm, rough, metal


# ---- leather, metal, stone -----------------------------------------------------------------------


def leather_base(shape, seed, tone=LEATHER, scale=1.0):
    h, w = shape
    g1 = rng_noise(shape, 2.5 * scale, seed)
    g2 = rng_noise(shape, 10 * scale, seed + 1)
    g3 = rng_noise(shape, 40 * scale, seed + 2)
    grain = 0.65 * g1 + 0.35 * g2
    col = tone * (0.75 + 0.45 * grain[..., None]) * (0.85 + 0.3 * g3[..., None])
    scuff = (rng_noise(shape, 4, seed + 3) > 0.78) * rng_noise(shape, 1.5, seed + 4)
    col = col * (1 + 0.5 * scuff[..., None])
    return col.astype(np.float32), (grain * 0.4 + scuff * 0.3).astype(np.float32)


def scroll(u, v, k=1.0):
    """Tooled floral scrolls (a Western carving pattern) over (u, v) in [0, 1]: lines (0..1)."""
    a = np.sin(u * 2 * np.pi * 6 * k + np.sin(v * np.pi * 2) * 2)
    b = np.sin(v * 2 * np.pi * 3 + np.cos(u * 2 * np.pi * 6 * k) * 2.2)
    return np.clip(1 - np.abs(a * b) * 6, 0, 1)


def paint_band(shape, seed, carve=True, loops=0):
    """A closed band's UVs (u along, v across: the outer face v 0..0.5, the inner 0.5..1; the
    belt and cuff): brown leather with a stitched border, tooled scrolls (belt); laced cuffs."""
    h, w = shape
    v, u = np.mgrid[0:h, 0:w].astype(np.float32)
    v = 1 - (v + 0.5) / h
    u = (u + 0.5) / w
    col, H = leather_base(shape, seed, scale=0.8)
    outer = v < 0.5
    a = v / 0.5
    edge = outer & ((a < 0.08) | (a > 0.92))
    col = np.where(edge[..., None], col * 0.7, col)
    stitch = outer & ((np.abs(a - 0.16) < 0.035) | (np.abs(a - 0.84) < 0.035)) & (np.sin(u * w * 0.9) > 0)
    col = np.where(stitch[..., None], np.array([0.58, 0.45, 0.3]), col)
    H = np.where(stitch, H + 0.4, H)
    if carve:
        sc = scroll(u, a, k=w / 512) * outer * (a > 0.22) * (a < 0.78)
        col = col * (1 - 0.45 * sc[..., None])
        H = H - sc * 0.8
    if loops:  # cartridge loops along the back half (u 0.3..0.7) with brass cases in them
        uu = (u - 0.3) / 0.4
        inl = outer & (uu > 0) & (uu < 1) & (a > 0.15) & (a < 0.85)
        k = (uu * loops) % 1.0
        case = inl & (np.abs(k - 0.5) < 0.3)
        tips = case & ((a < 0.32) | (a > 0.68))
        col = np.where(case[..., None], col * 1.25, col)
        col = np.where(tips[..., None], np.array([0.5, 0.38, 0.2]) * (0.75 + 0.3 * np.cos((k - 0.5) * 5)[..., None]), col)
        col = np.where((inl & ~case)[..., None], col * 0.55, col)
        H = np.where(case, 1.0 - np.abs(k - 0.5) * 2, H)
    col = np.where(outer[..., None], col, col * 0.55)
    return np.clip(col, 0, 1), height_to_normal(H, 2.2), np.full(shape, 0.55, np.float32), np.where(H > 0.95, 0.5, 0).astype(np.float32)


def paint_bandolier(shape, length):
    """Along the strap (u), across (v; loft UVs swapped: the outer face is v 0.25..0.5): dark
    leather, a stitched border, cartridge loops every 2.4 cm with brass cases (the faces
    toward the body plain)."""
    h, w = shape
    v, u = np.mgrid[0:h, 0:w].astype(np.float32)
    v = 1 - (v + 0.5) / h
    u = (u + 0.5) / w
    col, H = leather_base(shape, 61, LEATHER_DARK * 1.3, scale=0.6)
    outer = (v > 0.25) & (v < 0.5)
    a = (v - 0.25) / 0.25
    n = max(8, int(length / 0.024))
    k = (u * n) % 1.0
    # Each cartridge across the strap: its brass case showing above and below a leather loop
    # stitched over its middle; a dark gap between neighbours.
    loop = outer & (a > 0.08) & (a < 0.92) & (u > 0.05) & (u < 0.95)
    case = loop & (np.abs(k - 0.5) < 0.32)
    tips = case & ((a < 0.3) | (a > 0.7))
    brass = np.array([0.5, 0.38, 0.2]) * (0.7 + 0.35 * np.cos((k - 0.5) * 4.5)[..., None])
    col = np.where(case[..., None], col * 1.25, col)  # the loop's leather, lighter and raised
    col = np.where(tips[..., None], brass, col)
    gap = loop & ~case
    col = np.where(gap[..., None], col * 0.55, col)
    shell = tips
    H = np.where(case, 0.8 - np.abs(k - 0.5) * 1.5, H)
    stitch = outer & ((a < 0.07) | (a > 0.93)) & (np.sin(u * w * 0.8) > 0)
    col = np.where(stitch[..., None], np.array([0.5, 0.38, 0.25]), col)
    metal = shell.astype(np.float32) * 0.85
    rough = np.where(shell, 0.35, 0.6).astype(np.float32)
    return np.clip(col, 0, 1), height_to_normal(H.astype(np.float32), 2.0), rough, metal


def paint_cuff(shape):
    h, w = shape
    col, nm, rough, metal = paint_band(shape, 71, carve=False)
    v, u = np.mgrid[0:h, 0:w].astype(np.float32)
    v = 1 - (v + 0.5) / h
    u = (u + 0.5) / w
    a = v / 0.5
    lace_zone = (v < 0.5) & (np.abs(u - 0.75) < 0.05) & (a > 0.15) & (a < 0.85)
    t = (a * 6) % 1.0
    lace = lace_zone & ((np.abs((u - 0.75) / 0.05 - (2 * t - 1)) < 0.25) | (np.abs((u - 0.75) / 0.05 + (2 * t - 1)) < 0.25))
    col = np.where(lace[..., None], np.array([0.12, 0.07, 0.04]), col)
    return col, nm, rough, metal


def paint_silver(s=128):
    n = rng_noise((s, s), 6, 81)
    col = np.array([0.72, 0.72, 0.74]) * (0.75 + 0.35 * n[..., None])
    tarn = rng_noise((s, s), 20, 82) > 0.6
    col = np.where(tarn[..., None], col * 0.6, col)
    return col, flat_normal(s), np.full((s, s), 0.32, np.float32), np.full((s, s), 0.95, np.float32)


def paint_turquoise(s=128):
    """Turquoise with a dark brown spiderweb matrix."""
    n = rng_noise((s, s), 10, 91)
    col = np.array([0.18, 0.62, 0.6]) * (0.8 + 0.35 * n[..., None])
    web = np.zeros((s, s), np.float32)
    for k, sc in enumerate((14, 7)):
        w_ = rng_noise((s, s), sc, 92 + k)
        web = np.maximum(web, np.clip(1 - np.abs(w_ - 0.5) * 18, 0, 1))
    col = blend(col, [0.24, 0.16, 0.1], web * 0.8)
    return np.clip(col, 0, 1), height_to_normal(web * -0.6, 2.0), np.full((s, s), 0.3, np.float32), np.zeros((s, s), np.float32)


def resample_maps(paths, size):
    """A downloaded part's own colour / normal / metal-rough maps at the cell's size."""
    out = {}
    col = Image.open(paths["baseColor"]).convert("RGB").resize((size, size), Image.LANCZOS)
    out["color"] = np.asarray(col).astype(np.float32) / 255
    if paths.get("normal") and os.path.exists(paths["normal"]):
        nm = Image.open(paths["normal"]).convert("RGB").resize((size, size), Image.LANCZOS)
        out["normal"] = np.asarray(nm).astype(np.float32) / 255
    if paths.get("metallicRoughness") and os.path.exists(paths["metallicRoughness"]):
        mr = Image.open(paths["metallicRoughness"]).convert("RGB").resize((size, size), Image.LANCZOS)
        mr = np.asarray(mr).astype(np.float32) / 255
        out["rough"], out["metal"] = mr[..., 1], mr[..., 2]
    return out


# ---- boots -------------------------------------------------------------------------------------------


def paint_boot(boot, tex, size=512):
    """The cowboy boot in its own UVs, repainted from its own leather (its grain and wear kept as
    light and dark): dark brown everywhere (the source's black panels too), the toe and the heel
    counter a shade darker, Western stitching (scrolled rows up the shaft's sides, a stitched
    medallion on the vamp), a silver toe tip, the stacked leather heel and the sole."""
    col_src = np.asarray(Image.open(tex["baseColor.jpeg"]).convert("RGB").resize((size, size), Image.LANCZOS)).astype(np.float32) / 255
    nrm_src = np.asarray(Image.open(tex["normal.png"]).convert("RGB").resize((size, size), Image.LANCZOS)).astype(np.float32) / 255
    pos, nrm, mask = raster(boot, size)
    P = S.verts(boot)
    lo, hi = P.min(0), P.max(0)
    q = (pos - lo) / np.maximum(hi - lo, 1e-6)  # 0..1 in the boot's box: x across, y toe->heel, z up
    L = col_src.mean(-1)
    Lm = np.median(L[mask]) if mask.any() else 0.2
    detail = np.clip((L / max(Lm, 1e-3)) ** 0.5, 0.6, 1.5)
    brown = np.array([0.2, 0.105, 0.05], np.float32)
    col = brown * detail[..., None]
    z, y, x = q[..., 2], q[..., 1], q[..., 0]
    H = np.zeros((size, size), np.float32)
    rough = np.full((size, size), 0.48, np.float32)
    metal = np.zeros((size, size), np.float32)
    sole = mask & (z < 0.03)
    heel = mask & (z < 0.12) & (y > 0.72) & (nrm[..., 2] < 0.6)
    col = np.where(sole[..., None], np.array([0.06, 0.04, 0.03]) * detail[..., None], col)
    stack = heel & ~sole
    bands = 0.5 + 0.5 * np.sin(z * 260)
    col = np.where(stack[..., None], np.array([0.27, 0.16, 0.08]) * (0.8 + 0.3 * bands[..., None]), col)
    rough = np.where(sole | stack, 0.75, rough)
    toe = mask & (y < 0.25) & (z > 0.03) & (z < 0.2)
    counter = mask & (y > 0.75) & (z > 0.03) & (z < 0.33)
    col = np.where((toe | counter)[..., None], col * 0.72, col)
    rough = np.where(toe | counter, 0.36, rough)
    tip = mask & (y < 0.045) & (z > 0.02) & (z < 0.12)
    col = np.where(tip[..., None], np.array([0.7, 0.7, 0.72]), col)
    metal = np.where(tip, 0.9, metal)
    rough = np.where(tip, 0.3, rough)
    # Shaft stitching: three scrolled rows up each side (x near the sides), cream thread.
    shaft = mask & (z > 0.4) & (z < 0.95)
    side = np.abs(x - 0.5) * 2
    rows = np.zeros((size, size), bool)
    for k, (y0, amp) in enumerate(((0.5, 0.05), (0.58, 0.06), (0.66, 0.05))):
        curve = y0 + amp * np.sin(z * 22 + k)
        rows |= shaft & (np.abs(y - curve) < 0.006) & (side > 0.55)
    spur = mask & (z > 0.55) & (z < 0.9) & (side > 0.55) & (np.abs(np.hypot(y - 0.58, (z - 0.72) * 0.7) - 0.07) < 0.005)
    vamp = mask & (y < 0.35) & (y > 0.18) & (z > 0.1) & (z < 0.35) & (np.abs(np.hypot(x - 0.5, (y - 0.27) * 1.6) - 0.09) < 0.006)
    welt = mask & (np.abs(z - 0.04) < 0.006)
    dash = (np.sin((pos[..., 0] + pos[..., 1] + pos[..., 2]) * 1400) > 0).astype(bool)
    st = (rows | spur | vamp | welt) & dash
    col = np.where(st[..., None], np.array([0.66, 0.54, 0.36]), col)
    H = np.where(rows | spur | vamp | welt, -0.6, H)
    col = np.where(mask[..., None], col, col_src * 0.3)
    col = dilate(col, mask)
    nm = nrm_src * 0.6 + height_to_normal(dilate(H, mask), 2.0) * 0.4
    nm = nm / np.maximum(np.linalg.norm(nm * 2 - 1, axis=-1, keepdims=True), 1e-6) * 0.5 + 0.5
    return np.clip(col, 0, 1), np.clip(nrm_src * 0.65 + height_to_normal(dilate(H, mask), 2.0) * 0.35, 0, 1), rough, metal


# ---- the atlas ---------------------------------------------------------------------------------------

LEATHER_PARTS = ("holster", "pouch", "drop", "tiedown", "tie", "keeper")
SILVER_PARTS = ("concho", "chain", "bezel")


def swap_uv(o):
    uv = o.data.uv_layers.active.data
    a = np.empty(len(uv) * 2)
    uv.foreach_get("uv", a)
    a = a.reshape(-1, 2)[:, ::-1].copy()
    uv.foreach_set("uv", a.ravel())


def uv_into(o, cell, face_mask=None, inset=3 / 2048):
    X.CELLS.update(CELLS)
    X.uv_into(o, cell, face_mask, inset)


def build(objs, boot_src, Lc, J, extra, fast=False):
    """Paint every cell, move every part's UVs into its cell; the atlas material."""
    A = T.Atlas("whiskey_rose", {"cells": CELLS})
    X.CELLS.update(CELLS)
    skin = objs["skin"]
    tree = D.G.bvh(skin)
    part = D.part_of_faces(skin)
    imgs = {m.name.replace("part-", ""): (m.get("image", ""), m.get("normal_image", "")) for m in skin.data.materials}
    lids = X.head_lids(skin, part, J)
    prims = tattoo_prims(tree, Lc)
    k = 2 if fast else 1
    for name, size in (("head", 2048 // k), ("arm", 2048 // k), ("body", 1024 // k), ("eye", 256)):
        fm = part == name
        pos, nrm, mask = raster(skin, size, fm)
        img, nimg = imgs[name]
        if name == "eye":
            col = paint_eye(img, size)
            rough = np.full((size, size), 0.2, np.float32)
        else:
            col = sunkissed(load(img, size))
            rough = np.full((size, size), 0.6, np.float32)
            if name == "head":
                col, h = paint_hair(col, pos, nrm, mask, extra["tail_base"])
                col, lipc = paint_face(col, pos, nrm, mask, lids, tree)
                hm = np.zeros((size, size), np.float32)
                hm[mask] = h
                rough = rough * (1 - hm) + 0.62 * hm
                rough = rough * (1 - lipc) + 0.38 * lipc
                hair_h = dilate(col.mean(-1) * hm, mask)
            if name in ("arm", "body"):
                col = paint_tattoos(col, pos, nrm, mask, tree, prims)
            if name == "arm":
                col, gm = paint_gloves(col, pos, nrm, mask, J)
                rough = rough * (1 - gm) + 0.58 * gm
        col = dilate(col, mask)
        normal = load(nimg, size // 2) if nimg else flat_normal(size // 2)
        m2 = mask.reshape(size // 2, 2, size // 2, 2).all(axis=(1, 3))
        normal = dilate(normal, m2)
        if name == "head":
            hs = np.asarray(Image.fromarray((np.clip(hair_h, 0, 1) * 255).astype(np.uint8)).resize((size // 2, size // 2), Image.BILINEAR)).astype(np.float32) / 255
            hmk = np.asarray(Image.fromarray((hm * 255).astype(np.uint8)).resize((size // 2, size // 2), Image.BILINEAR)).astype(np.float32)[..., None] / 255
            normal = normal * (1 - hmk) + height_to_normal(hs * 9, 3.5) * hmk
        A.paste(name, color=col, normal=normal, rough=dilate(rough, mask))
        uv_into(skin, name, fm)
    # The top and the jeans.
    top = objs["top"]
    X.smart_uv(top)
    pos, nrm, mask = raster(top, 1024 // k)
    col, nm, rough = paint_top(pos, nrm, mask, extra["top_field"], Lc)
    A.paste("top", color=col, normal=nm, rough=rough)
    uv_into(top, "top")
    pants = objs["jeans"]
    X.smart_uv(pants, 0.006)
    pos, nrm, mask = raster(pants, 2048 // k)
    col, nm, rough, metal = paint_jeans(pos, nrm, mask, Lc, D.G.bvh(pants))
    A.paste("jeans", color=col, normal=nm, rough=rough, metal=metal)
    uv_into(pants, "jeans")
    # Hair.
    tail = objs["ponytail"]
    col, nm, rough = paint_tail((512, 256), float(tail.get("tie_s", 0.17)))
    A.paste("hair", color=col, normal=nm, rough=rough)
    uv_into(tail, "hair")
    # The hat (its own UVs and maps).
    hm = resample_maps(extra["hat_tex"], 512)
    A.paste("hat", color=hm["color"], normal=hm.get("normal"), rough=hm.get("rough"), metal=hm.get("metal"))
    uv_into(objs["hat"], "hat")
    # The boots (the shared source boot; each rig's copies inherit its UVs).
    boot, btex = boot_src
    col, nm, rough, metal = paint_boot(boot, btex, 512)
    A.paste("boots", color=col, normal=nm, rough=rough, metal=metal)
    uv_into(boot, "boots")
    # The buckle.
    bk = objs["buckle"]
    bpath = os.path.join(S.HERE, "sources", "buckle", "textures", "Material_baseColor.png")
    bcol = np.asarray(Image.open(bpath).convert("RGB").resize((256, 256), Image.LANCZOS)).astype(np.float32) / 255
    bL = bcol.mean(-1)
    A.paste("buckle", color=np.clip(bcol * 1.15, 0, 1), normal=height_to_normal(bL, 4.0),
            rough=np.clip(0.55 - bL * 0.35, 0.2, 0.6), metal=0.9)
    uv_into(bk, "buckle")
    # Bands, straps, small parts.
    col, nm, rough, metal = paint_band((128, 512), 51, carve=True, loops=10)
    A.paste("belt", color=col, normal=nm, rough=rough, metal=metal)
    uv_into(objs["belt"], "belt")
    col, nm, rough, metal = paint_bandolier((128, 512), float(objs["bandolier"].get("length", 1.2)))
    A.paste("bandolier", color=col, normal=nm, rough=rough, metal=metal)
    swap_uv(objs["bandolier"])
    uv_into(objs["bandolier"], "bandolier")
    col, nm, rough, metal = paint_cuff((128, 256))
    A.paste("cuff", color=col, normal=nm, rough=rough, metal=metal)
    lcol, lh = leather_base((128, 128), 101)
    A.paste("leather", color=lcol, normal=height_to_normal(lh, 2.0), rough=0.55)
    scol, snm, sr, sm = paint_silver()
    A.paste("silver", color=scol, normal=snm, rough=sr, metal=sm)
    tcol, tnm, tr, tm = paint_turquoise()
    A.paste("turquoise", color=tcol, normal=tnm, rough=tr, metal=tm)
    A.paste("dark", color=np.zeros((64, 64, 3), np.float32) + [0.03, 0.022, 0.02], normal=flat_normal(64), rough=0.6)
    for key, o in objs.items():
        if key.startswith("cuff"):
            uv_into(o, "cuff")
        elif key.startswith(LEATHER_PARTS):
            X.smart_uv(o)
            uv_into(o, "leather")
        elif key.startswith(SILVER_PARTS):
            X.smart_uv(o)
            uv_into(o, "silver")
        elif key == "stone":
            X.smart_uv(o)
            uv_into(o, "turquoise")
        elif key.startswith("lash"):
            X.smart_uv(o)
            uv_into(o, "dark")
    A.done = set(CELLS)
    mat = A.material()
    for o in list(objs.values()) + [boot]:
        o.data.materials.clear()
        o.data.materials.append(mat)
    return mat


def forearm_texture(skin_rgb, prims_img=None, w=1024, h=512, seed=12):
    """The first-person bare forearm (fitted-rifle-hands.ts UVs: u round the arm, 0.5 toward the
    camera; v from the wrist, 0, to the elbow, 1): her sun-touched skin, the laced leather cuff
    from the wrist as in third person (66-95 % of the forearm from the elbow), a concho toward the
    camera, and the small rose tattoo above the cuff on the outer forearm."""
    u = np.linspace(0, 1, w, dtype=np.float32)[None, :].repeat(h, 0)
    v = np.linspace(1, 0, h, dtype=np.float32)[:, None].repeat(w, 1)
    side = np.abs(u - 0.5) * 2
    n1 = rng_noise((h, w), 30, seed)
    n2 = rng_noise((h, w), 6, seed + 1)
    skin = np.asarray(skin_rgb, np.float32)[None, None] * (0.94 + 0.08 * n1[..., None] + 0.04 * n2[..., None])
    col = skin * (1 - 0.18 * side[..., None] ** 1.5)
    top = 0.36
    br = v < top
    a = np.clip(v / top, 0, 1)
    lc, lh = leather_base((h, w), seed + 5, scale=1.2)
    lc = np.where((br & ((a < 0.08) | (a > 0.92)))[..., None], lc * 0.7, lc)
    stitch = br & ((np.abs(a - 0.16) < 0.03) | (np.abs(a - 0.84) < 0.03)) & (np.sin(u * 520) > 0)
    lc = np.where(stitch[..., None], np.array([0.58, 0.45, 0.3]), lc)
    t = (a * 6) % 1.0
    lz = br & (np.abs(u - 0.32) < 0.035) & (a > 0.15) & (a < 0.85)
    lace = lz & ((np.abs((u - 0.32) / 0.035 - (2 * t - 1)) < 0.28) | (np.abs((u - 0.32) / 0.035 + (2 * t - 1)) < 0.28))
    lc = np.where(lace[..., None], np.array([0.12, 0.07, 0.04]), lc)
    # The concho: a scalloped, engraved silver rim round a turquoise stone (her jewellery), lit
    # from above so it reads as a raised boss, not a flat white disc.
    cr = np.hypot((u - 0.5) * 3.2, a - 0.5)
    cth = np.arctan2(a - 0.5, (u - 0.5) * 3.2)
    con = br & (cr < 0.13 * (1 + 0.06 * np.cos(cth * 12)))
    stone = con & (cr < 0.075)
    lit = 0.78 + 0.22 * np.clip(-(a - 0.5) / 0.13, -1, 1)
    engrave = 0.82 + 0.18 * (np.sin(cth * 24) > 0.2)
    silver = np.array([0.5, 0.5, 0.53]) * (lit * engrave)[..., None]
    turq = np.array([0.16, 0.5, 0.47]) * (0.85 + 0.15 * n2[..., None]) * lit[..., None]
    lc = np.where(con[..., None], np.where(stone[..., None], turq, silver), lc)
    lc = np.where((br & (np.abs(cr - 0.075) < 0.008))[..., None], np.array([0.22, 0.22, 0.24]), lc)
    col = np.where(br[..., None], lc, col)
    sh = np.clip((v - top) / 0.03, 0, 1)
    col = np.where(br[..., None], col, col * (0.75 + 0.25 * sh[..., None]))
    # The small rose (outer forearm: a little off the camera side) on a short stem to the cuff.
    cu, cv, R = 0.62, 0.62, 0.075
    x = (u - cu) * 2.6 / R
    y = (v - cv) / R
    r = np.hypot(x, y)
    th = np.arctan2(y, x)
    outline = 1 - 0.1 * np.abs(np.sin(2.5 * th))
    fill = smooth01((outline - r) / 0.05)
    line = np.exp(-((outline - r) / 0.05) ** 2)
    for rk, nk, ph in ((0.75, 5, 0.3), (0.5, 4, 1.4), (0.3, 3, 2.2)):
        edge = rk * (1 - 0.13 * np.cos(nk * (th - ph)))
        line = np.maximum(line, np.exp(-((r - edge) / 0.045) ** 2) * (np.sin(nk * (th - ph) / 2) ** 2 > 0.15))
    col = blend(col, ROSE, fill * 0.8)
    col = blend(col, ROSE_DEEP, fill * smooth01((0.45 - r) / 0.3) * 0.6)
    sx = (u - (cu + 0.005)) * 2.6
    stem = (v < cv - R * 0.9) & (v > top + 0.01) & (np.abs(sx - 0.01 * np.sin(v * 40)) < 0.0045)
    line = np.maximum(line * (r < outline + 0.08), stem.astype(np.float32))
    col = blend(col, INK, np.clip(line, 0, 1) * 0.85)
    return Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8))


def first_person(out, log):
    """The first-person forearm map beside the GLB, in her skin's own tone (the atlas's arm cell)."""
    atlas = np.asarray(Image.open(os.path.join(S.HERE, "build", "whiskey_rose", "color.png")).convert("RGB")).astype(np.float32) / 255
    n = atlas.shape[0]
    u0, v0, u1, v1 = CELLS["arm"]
    cell = atlas[int((1 - v1) * n):int((1 - v0) * n), int(u0 * n):int(u1 * n)]
    sk = cell[cell.shape[0] // 2:, :].reshape(-1, 3)
    sk = sk[(sk.sum(1) > 0.6) & (sk[:, 0] > sk[:, 2])]
    tone = np.median(sk, 0)
    # A shade deeper than the atlas: the bare forearm is the closest surface to the camera's
    # light (fitted-rifle-hands.ts), so at the atlas's tone it read paler than her fingers.
    fa = forearm_texture(tone * np.array([0.84, 0.82, 0.8], np.float32))
    fp = os.path.join(os.path.dirname(os.path.abspath(out)), "whiskey_rose-forearm.webp")
    fa.save(fp, quality=86)
    log("first-person forearm", fp, tone.round(3))
