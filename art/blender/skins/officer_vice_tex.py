"""
Officer Vice's atlas (officer_vice.py), painted the way Mad Queen's is: every part's texels
located in Anna's bind space (a raster of its UVs), so the paint lies on the body in 3D.
Palette: navy vinyl, black leather, silver hardware, golden blonde, glam makeup (owner's
reference, 2026-12-05). Cells (u0, v0, u1, v1) of one atlas, 2048 colour / 1024 normal / 512
metal-rough. The face's colour is Antipov's own texture (officer_vice_face.Sampler), toned to
Anna's body at the neck.
"""
import math, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont

import skinlib as S
import skintex as T
import sakura_design as SD
import sakura_tex as X
import mad_queen_design as MD
import mad_queen_tex as MT
import officer_vice_design as D

G = SD.G
CELLS = {
    "head": (0.0, 0.5, 0.5, 1.0), "jacket": (0.5, 0.5, 1.0, 1.0), "leg": (0.0, 0.0, 0.5, 0.5),
    "body": (0.5, 0.25, 0.75, 0.5), "arm": (0.75, 0.25, 1.0, 0.5),
    "briefs": (0.5, 0.125, 0.625, 0.25), "top": (0.8125, 0.0, 1.0, 0.125),
    "boots": (0.75, 0.125, 0.875, 0.25), "hair": (0.875, 0.125, 1.0, 0.25),
    "cap": (0.5, 0.0, 0.625, 0.125), "eye": (0.625, 0.0625, 0.6875, 0.125),
    "band": (0.6875, 0.0625, 0.75, 0.125), "gear-black": (0.625, 0.0, 0.6875, 0.0625),
    "gear-silver": (0.6875, 0.0, 0.75, 0.0625), "gear-navy": (0.75, 0.0625, 0.8125, 0.125),
    "gear-radio": (0.75, 0.0, 0.8125, 0.0625),
}
NAVY = np.array([0.055, 0.07, 0.19], np.float32)
NAVY_DEEP = np.array([0.03, 0.038, 0.1], np.float32)
LEATHER = np.array([0.03, 0.029, 0.033], np.float32)
SILVER = np.array([0.78, 0.79, 0.81], np.float32)
GOLD = np.array([0.85, 0.66, 0.25], np.float32)
BLONDE = np.array([0.95, 0.82, 0.55], np.float32)
ROOTS = np.array([0.55, 0.42, 0.26], np.float32)

blend, stroke, smooth01, rng_noise = X.blend, X.stroke, X.smooth01, X.rng_noise
height_to_normal, flat_normal, dilate, load = X.height_to_normal, X.flat_normal, X.dilate, X.load
decal = MT.decal


# ---- the face --------------------------------------------------------------------------------------


def face_colour(col, pos, mask, sampler, gain):
    """Antipov's colour over the head (toned by `gain`), Anna's own on the ears and where the
    surfaces part (more than 1.2 cm apart)."""
    out = col.copy()
    Q = pos[mask]
    c, d = sampler.sample(Q)
    c = np.clip(c * gain, 0, 1)
    w = np.clip((0.014 - d) / 0.008, 0, 1) * (1 - MD.ear_mask(Q))
    sub = out[mask]
    out[mask] = sub * (1 - w[:, None]) + c * w[:, None]
    return out


def tone_gain(skin, part, imgs, sampler, size=256):
    """Antipov's texture at the neck matched to Anna's body under the seam (per channel)."""
    hp, hn, hm = X.raster(skin, size, part == "head")
    bp, bn, bm = X.raster(skin, size, part == "body")
    bc = load(imgs["body"][0], size)
    hsel = hm & (hp[..., 2] < 1.455) & (hp[..., 2] > 1.43)
    bsel = bm & (bp[..., 2] > 1.415) & (bp[..., 2] < 1.45)
    if hsel.sum() < 20 or bsel.sum() < 20:
        return np.ones(3, np.float32)
    hc, d = sampler.sample(hp[hsel])
    ok = d < 0.012
    if ok.sum() < 20:
        return np.ones(3, np.float32)
    g = np.median(bc[bsel], 0) / np.maximum(np.median(hc[ok], 0), 1e-3)
    return np.clip(g, 0.6, 1.6).astype(np.float32)


def synth_lids(lids, tree):
    """The wrapped head's eye openings are not mesh boundaries (only the tear ducts are), so the
    lid margins are arcs round each eye centre, pulled onto the skin."""
    out = {}
    for key, side in (("L", 1), ("R", -1)):
        ec = lids[key][0]
        t = np.linspace(0, 1, 15)
        x = (-0.0125 + 0.0265 * t) * side
        base = -0.003 + 0.0035 * t
        arch = np.sin(np.pi * t ** 0.85)
        arcs = []
        for amp in (0.0058, -0.0042):
            P = ec + np.stack([x, np.full_like(x, -0.012), base + amp * arch], 1)
            P = np.array([X.surface_normal_at(tree, p)[0] for p in P])
            arcs.append(P)
        out[key] = (ec, arcs[0], arcs[1])
    return out


def paint_modesty(col, pos, mask):
    """Her nipples painted out to plain skin (owner's brief: full coverage), so no pose that slides
    a cup aside can show one. Each areola is found by its colour (darker and redder than the skin
    of the breast round it), painted with the tone of a ring round it, blended over the edge.
    Returns (colour, coverage) (the normal map goes flat there too)."""
    from scipy import ndimage
    out = col.copy()
    cov = np.zeros(mask.shape, np.float32)
    lum = col.mean(-1)
    red = col[..., 0] / np.maximum(col[..., 1], 0.02)
    found = []
    for sx in (1, -1):
        reg = mask & (pos[..., 0] * sx > 0.03) & (pos[..., 0] * sx < 0.19) & (pos[..., 2] > 1.14) & (pos[..., 2] < 1.34) & (pos[..., 1] < -0.06)
        if not reg.any():
            continue
        dark = reg & (lum < np.median(lum[reg]) * 0.88) & (red > np.median(red[reg]) + 0.04)
        dark = ndimage.binary_opening(dark, iterations=1)
        lab, n = ndimage.label(dark)
        if n == 0:
            continue
        sizes = ndimage.sum(dark, lab, range(1, n + 1))
        blob = lab == (1 + int(np.argmax(sizes)))
        c = pos[blob].mean(0)
        r = float(np.percentile(np.linalg.norm(pos[blob] - c, axis=-1), 95)) + 0.012
        found.append((c[1], np.array([abs(c[0]), c[1], c[2]]), r))
        print("[officer_vice] areola found", sx, np.round(c, 3), round(r, 3), flush=True)
    # The surer find (the one forward on the breast, not a shadow under it), mirrored to both.
    _, c0, r = min(found, key=lambda f: f[0]) if found else (0, np.array([0.112, -0.131, 1.25]), 0.03)
    r = max(r, 0.04)
    for sx in (1, -1):
        c = c0 * np.array([sx, 1, 1])
        d = np.linalg.norm(pos - c, axis=-1)
        ring = mask & (d > r + 0.004) & (d < r + 0.016)
        tone = np.median(col[ring], axis=0) if ring.any() else col[mask].mean(0)
        w = np.clip((r + 0.004 - d) / 0.012, 0, 1) * mask
        w = w * w * (3 - 2 * w)
        out = out * (1 - w[..., None]) + tone * w[..., None]
        cov = np.maximum(cov, w)
    return out, cov


def paint_makeup(col, pos, nrm, mask, lids, tree):
    """Glam: smoothed skin, a warm blush and contour, a smoky charcoal-brown eye with a sharp wing
    and lower liner, dark blonde arched brows, glossy red lips with a darker liner, a highlight on
    the cheekbones. Returns (colour, lip coverage)."""
    from scipy import ndimage
    out = col.copy()
    front = mask & (nrm[..., 1] < 0.25)
    face = front & (np.abs(pos[..., 0]) < 0.075) & (pos[..., 2] > 1.44) & (pos[..., 2] < 1.62)
    blur = np.stack([ndimage.gaussian_filter(out[..., c], 3.0) for c in range(3)], -1)
    blur = np.clip(blur * np.array([1.06, 1.05, 1.04]), 0, 1)  # (a softer, brighter complexion)
    fw = ndimage.gaussian_filter(face.astype(np.float32), 6) * 0.75
    out = out * (1 - fw[..., None]) + blur * fw[..., None]
    eL, eR = lids["L"][0], lids["R"][0]
    soft = X.soft
    for side, ec in ((1, eL), (-1, eR)):
        out = blend(out, [0.9, 0.45, 0.45], soft(pos, front, ec + np.array([0.022 * side, -0.016, -0.03]), 0.018) * 0.26)
        out = blend(out, [0.36, 0.22, 0.17], soft(pos, front, ec + np.array([0.035 * side, 0.0, -0.05]), 0.014) * 0.16)
        out = blend(out, [1.0, 0.93, 0.86], soft(pos, front, ec + np.array([0.018 * side, -0.017, -0.018]), 0.008) * 0.25)
    for key, side in (("L", 1), ("R", -1)):
        ec, up, lo = lids[key]
        if len(up) >= 3:
            outer = up[-1]
            wing = outer + np.array([0.017 * side, -0.002, 0.009])
            lid = up + np.array([0, -0.0012, 0.0045])
            cov = stroke(pos, front, lid + np.array([0, 0, 0.0005]), 0.0055, 0.0085, soft=0.007)
            out = blend(out, [0.3, 0.18, 0.2], cov * 0.55)
            cov = stroke(pos, front, lid + np.array([0, -0.0004, -0.0015]), 0.0035, 0.0055, soft=0.003)
            out = blend(out, [0.1, 0.06, 0.07], cov * 0.6)
            cov = stroke(pos, front, up + np.array([0, -0.0006, 0.0018]), 0.0035, 0.004, soft=0.003)
            out = blend(out, [0.07, 0.05, 0.06], cov * 0.6)
            cov = stroke(pos, front, np.vstack([up, wing]), 0.0022, 0.0034, soft=0.0006)
            cov = np.maximum(cov, stroke(pos, front, np.array([outer, wing]), 0.0024, 0.0003, soft=0.0004))
            out = blend(out, [0.012, 0.01, 0.012], cov)
        if len(lo) >= 3:
            cov = stroke(pos, front, lo, 0.0011, 0.0018, soft=0.0012)
            out = blend(out, [0.05, 0.035, 0.04], cov * 0.85)
            cov = stroke(pos, front, lo + np.array([0, -0.0006, -0.0032]), 0.003, 0.0035, soft=0.0035)
            out = blend(out, [0.22, 0.15, 0.15], cov * 0.2)
        brow = np.array([ec + np.array([-0.016 * side, -0.02, 0.017]), ec + np.array([-0.002 * side, -0.022, 0.023]),
                         ec + np.array([0.012 * side, -0.019, 0.025]), ec + np.array([0.024 * side, -0.012, 0.018])])
        for i in range(len(brow)):
            brow[i], _ = X.surface_normal_at(tree, brow[i])
        brow = G.catmull(brow, 24)
        cov = stroke(pos, front, brow, 0.0034, 0.0011, soft=0.0012)
        hairs = 0.8 + 0.2 * np.sin(pos[..., 0] * 2600 + pos[..., 2] * 900)
        out = blend(out, [0.24, 0.16, 0.1], cov * 0.9 * hairs)
    mz = (eL[2] + eR[2]) / 2 - 0.075
    mouth = front & (np.abs(pos[..., 0]) < 0.03) & (np.abs(pos[..., 2] - mz) < 0.022)
    lipzone = np.clip(1.15 - (pos[..., 0] / 0.0235) ** 2 - ((pos[..., 2] - mz) / 0.0125) ** 2, 0, 1) ** 0.5 * front
    ratio = col[..., 0] / np.maximum(col[..., 1], 0.02)
    skin_ratio = np.median(ratio[mouth]) if mouth.any() else 1.4
    red = np.clip((ratio - skin_ratio - 0.04) / 0.1, 0, 1) * mouth
    red = ndimage.gaussian_filter(red.astype(np.float32), 1.1)
    edge = np.clip(red * (1 - red) * 4, 0, 1)
    zone = np.clip(lipzone, 0, 1)
    zl = (pos[..., 2] - mz) / np.where(pos[..., 2] > mz, 0.0075, 0.0095)
    core = np.clip((1 - (pos[..., 0] / 0.0205) ** 2 - zl ** 2) / 0.25, 0, 1) * front
    lips = np.clip(np.maximum(ndimage.gaussian_filter(np.clip(red * 1.5, 0, 1), 0.7) * 1.2 * zone, core * 0.9), 0, 1)
    # The source head's wider lip colour, outside her lips, back to skin.
    stray = ndimage.gaussian_filter(np.clip((ratio - skin_ratio + 0.02) / 0.08, 0, 1) * front * (np.abs(pos[..., 2] - mz) < 0.035) * (np.abs(pos[..., 0]) < 0.04), 1.5) * (1 - zone)
    keep = front & (ratio < skin_ratio + 0.02)
    wsum = ndimage.gaussian_filter(keep.astype(np.float32), 16)
    skinc = np.stack([ndimage.gaussian_filter(out[..., c] * keep, 16) for c in range(3)], -1) / np.maximum(wsum, 1e-4)[..., None]
    stray = np.clip(stray * 1.6, 0, 1) * np.clip(wsum / 0.02, 0, 1)
    out = out * (1 - stray[..., None]) + skinc * stray[..., None]
    out = blend(out, [0.62, 0.03, 0.09], lips * 0.95)
    shine = lips * np.clip((pos[..., 2] - (mz - 0.012)) / 0.004, 0, 1) * np.clip(((mz - 0.004) - pos[..., 2]) / 0.004, 0, 1)
    out = blend(out, [1.0, 0.75, 0.78], shine * 0.25)
    out = blend(out, [0.32, 0.02, 0.05], edge * 0.35 * core)
    return out, lips


def paint_scalp(col, pos, nrm, mask, base):
    """Golden blonde, combed back to the ponytail's base, darker at the roots (Mad Queen's strands
    with her colours)."""
    old = MT.PLATINUM
    MT.PLATINUM = BLONDE
    try:
        out, h = MT.paint_scalp(col, pos, nrm, mask, [base, base])
    finally:
        MT.PLATINUM = old
    Q = pos[mask]
    hl = smooth01(MD.hair_amount(Q) * 1.6 - 0.5)
    rootband = np.clip(1 - np.abs(hl - 0.55) * 3, 0, 1) * 0.45
    sub = out[mask]
    sub = sub * (1 - rootband[:, None]) + ROOTS * rootband[:, None]
    out[mask] = sub
    return out, h


def paint_eye(path, size):
    """Anna's iris to a clear blue, the limbal ring darker."""
    col = load(path, size)
    yy, xx = np.indices((size, size)).astype(np.float32)
    r = np.hypot(xx / size - 0.5, yy / size - 0.5)
    iris = smooth01((0.112 - r) / 0.012)
    L = col.mean(-1, keepdims=True)
    blue = np.array([0.16, 0.38, 0.66], np.float32) * (0.4 + 1.3 * L)
    ring = np.exp(-((r - 0.106) / 0.008) ** 2)
    out = col * (1 - iris[..., None]) + blue * iris[..., None]
    out = out * (1 - 0.55 * ring[..., None])
    return np.clip(out, 0, 1)


def paint_gloves(col, pos, nrm, mask, J):
    """Sakura's fingerless gloves in black leather, the pink stitching to grey, the nails nude pink."""
    out, gm = X.paint_gloves(col, pos, nrm, mask, J)
    pinkish = (out[..., 0] > out[..., 1] * 1.6) & (out[..., 2] > out[..., 1] * 1.2) & mask
    out[pinkish] = np.where(gm[pinkish][:, None] > 0.5, np.array([0.3, 0.3, 0.32]), np.array([0.86, 0.58, 0.58]))
    return out, gm


# ---- legs: fishnet thigh-highs --------------------------------------------------------------------------


def paint_fishnet(col, pos, nrm, mask, Lc, z0=0.2, z1=None):
    """Black fishnet stockings from inside the boots up to the stocking band: 9 mm diamonds
    following each leg, knots where the threads cross, a soft shadow under each thread. Intact
    (no tears). Returns (colour, coverage)."""
    Q = pos[mask]
    side = np.where(Q[:, 0] >= 0, 1, -1)
    along = np.zeros(len(Q))
    arc = np.zeros(len(Q))
    zt = np.zeros(len(Q))
    for s, sg in (("Left", 1), ("Right", -1)):
        hip, knee, ank = (np.asarray(Lc[s + k]) for k in ("UpLeg", "Leg", "Foot"))
        m = side == sg
        q = Q[m]
        upper = q[:, 2] > knee[2]
        a = np.where(upper[:, None], hip, knee)
        b = np.where(upper[:, None], knee, ank)
        u = (b - a) / np.linalg.norm(b - a, axis=1, keepdims=True)
        v = q - a
        t = (v * u).sum(1)
        r = v - t[:, None] * u
        rad = np.linalg.norm(r, axis=1)
        ang = np.arctan2(r[:, 0] * sg, -r[:, 1])
        along[m] = np.where(upper, t, np.linalg.norm(knee - hip) + t)
        arc[m] = ang * np.clip(rad, 0.03, 0.09)
        zt[m] = (hip + (knee - hip) * 0.605)[2]
    sp = 0.009
    a = (arc + along) / (sp * math.sqrt(2))
    b = (arc - along) / (sp * math.sqrt(2))
    da = np.abs(a - np.round(a)) * sp * math.sqrt(2)
    db = np.abs(b - np.round(b)) * sp * math.sqrt(2)
    w = 0.0006
    thread = np.maximum(smooth01((w - da) / 0.0004 + 0.5), smooth01((w - db) / 0.0004 + 0.5))
    knot = smooth01((0.0012 - np.hypot(da, db)) / 0.0004 + 0.5)
    shadow = np.maximum(smooth01((0.0015 - da) / 0.0007), smooth01((0.0015 - db) / 0.0007)) * 0.22
    z = Q[:, 2]
    present = (z > z0) & (z < zt + 0.008)
    cov = np.clip((thread * 0.95 + knot * 0.3) * present, 0, 1)
    out = col.copy()
    sub = out[mask]
    sub = sub * (1 - shadow[:, None] * present[:, None])
    sub = sub * (1 - cov[:, None]) + np.array([0.018, 0.016, 0.02]) * cov[:, None]
    out[mask] = sub
    full = np.zeros(mask.shape, np.float32)
    full[mask] = cov
    return out, full


# ---- patches and vinyl ------------------------------------------------------------------------------------

FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"


def patch_image(size=256):
    """The shoulder patch: a navy shield with a gold border, a gold star, VICE above and PATROL
    below in white (original fictional insignia). RGBA."""
    im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    s = size
    shield = [(0.08 * s, 0.1 * s), (0.92 * s, 0.1 * s), (0.92 * s, 0.6 * s), (0.5 * s, 0.95 * s), (0.08 * s, 0.6 * s)]
    d.polygon(shield, fill=(212, 168, 64, 255))
    inner = [(0.13 * s, 0.15 * s), (0.87 * s, 0.15 * s), (0.87 * s, 0.58 * s), (0.5 * s, 0.88 * s), (0.13 * s, 0.58 * s)]
    d.polygon(inner, fill=(18, 24, 60, 255))
    cx, cy, R, r = 0.5 * s, 0.5 * s, 0.14 * s, 0.06 * s
    pts = []
    for k in range(10):
        a = -math.pi / 2 + k * math.pi / 5
        rr = R if k % 2 == 0 else r
        pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    d.polygon(pts, fill=(222, 178, 70, 255))
    try:
        f1 = ImageFont.truetype(FONT, int(0.15 * s))
        f2 = ImageFont.truetype(FONT, int(0.1 * s))
    except OSError:
        f1 = f2 = ImageFont.load_default()
    for text, f, y in (("VICE", f1, 0.27), ("PATROL", f2, 0.7)):
        w = d.textlength(text, font=f)
        d.text((cx - w / 2, y * s - f.size / 2), text, font=f, fill=(240, 240, 236, 255))
    return np.asarray(im).astype(np.float32) / 255


def image_decal(col, pos, nrm, mask, centre, normal, size, img, up=(0, 0, 1.0), facing=0.2):
    """An RGBA image (unit square, `size` across) projected onto the surface at `centre`."""
    n = np.asarray(normal, float) / np.linalg.norm(normal)
    ac, upv = MT.frame_at(n, up)
    Q = pos[mask] - centre
    near = (np.abs(Q) < size * 0.75).all(1) & ((nrm[mask] @ n) > facing)
    out = col.copy()
    if not near.any():
        return out, np.zeros(mask.shape, np.float32)
    x, y = (Q[near] @ ac) / size + 0.5, 0.5 - (Q[near] @ upv) / size
    inside = (x >= 0) & (x < 1) & (y >= 0) & (y < 1)
    h, w = img.shape[:2]
    px = np.clip((x * w).astype(int), 0, w - 1)
    py = np.clip((y * h).astype(int), 0, h - 1)
    rgba = img[py, px] * inside[:, None]
    sub = out[mask]
    idx = np.nonzero(near)[0]
    a = rgba[:, 3:4]
    sub[idx] = sub[idx] * (1 - a) + rgba[:, :3] * a
    out[mask] = sub
    cov = np.zeros(mask.shape, np.float32)
    cv = np.zeros(int(mask.sum()), np.float32)
    cv[idx] = rgba[:, 3]
    cov[mask] = cv
    return out, cov


def vinyl(mask, seed, base=NAVY, gloss=0.18):
    """Navy vinyl: faint crinkle, glossy."""
    g = rng_noise(mask.shape, 5, seed) * 0.5 + rng_noise(mask.shape, 24, seed + 1) * 0.5
    col = base * (0.85 + 0.3 * g[..., None])
    H = g * 0.15
    return col.astype(np.float32), H.astype(np.float32), np.full(mask.shape, gloss, np.float32)


def paint_jacket(src_dir, pos, nrm, mask, Lc, size):
    """srgallimore's jacket maps (normal; colour for its shading and hardware) recoloured to navy
    vinyl, snaps and zips silver, the VICE PATROL patch on each sleeve's outside."""
    base = load(os.path.join(src_dir, "material_0_baseColor.png"), size)
    nm = load(os.path.join(src_dir, "material_0_normal.png"), size)
    L = base.mean(-1)
    metal = (base[..., 1] > 0.28) & (base[..., 1] > base[..., 2] * 0.9) | (L > 0.55)
    shade = np.clip(L / max(np.median(L[mask & ~metal]) if (mask & ~metal).any() else 0.2, 1e-3), 0.5, 1.6)
    col = NAVY * 1.1 * shade[..., None]
    col = np.where(metal[..., None], SILVER * np.clip(L, 0.5, 1.2)[..., None], col)
    patch = patch_image()
    pc = np.zeros(mask.shape, np.float32)
    for side, sx in (("Left", 1), ("Right", -1)):
        a, b = np.asarray(Lc[side + "Arm"]), np.asarray(Lc[side + "ForeArm"])
        c = a + (b - a) * 0.2 + np.array([0, 0, 0.035])
        n = np.array([0.15 * sx, -0.25, 1.0])
        n /= np.linalg.norm(n)
        # The patch on the sleeve's outer face (the A pose's arm: out and up).
        out_n = np.cross(b - a, np.array([0, 1.0, 0])) * sx
        out_n /= np.linalg.norm(out_n)
        col, cv = image_decal(col, pos, nrm, mask, c + out_n * 0.06, out_n, 0.065, patch, up=-(b - a) * sx, facing=0.1)
        pc = np.maximum(pc, cv)
    rough = np.where(metal, 0.3, 0.22).astype(np.float32)
    rough = np.where(pc > 0.5, 0.7, rough)
    met = np.where(metal, 0.9, 0.0).astype(np.float32)
    return np.clip(col, 0, 1).astype(np.float32), nm, rough, met


def paint_navy(pos, nrm, mask, seed, edge_field=None):
    """The top and briefs: navy vinyl, a black piping along the edges (where `edge_field` is
    within 3 mm of 0)."""
    col, H, rough = vinyl(mask, seed)
    if edge_field is not None:
        f = edge_field(pos.reshape(-1, 3)).reshape(mask.shape)
        pipe = mask & (np.abs(f) < 0.003)
        col = np.where(pipe[..., None], LEATHER * 1.4, col)
        H = np.where(pipe, H + 0.5, H)
    return np.clip(col, 0, 1), height_to_normal(H, 2.0), rough


def paint_hair_tail(shape):
    """The ponytail's clumps (u round, v along from the base): golden blonde strands, darker at the
    base, lighter at the tips."""
    h, w = shape
    v, u = np.mgrid[0:h, 0:w].astype(np.float32)
    u /= w
    v = 1 - v / h
    r = np.random.default_rng(83)
    n = np.zeros(shape, np.float32)
    for f, amp in ((19, 0.4), (37, 0.3), (71, 0.25), (127, 0.2)):
        n += amp * np.sin(2 * np.pi * (u * f + 0.3 * np.sin(v * 7 + r.uniform(0, 6)) * f / 60) + r.uniform(0, 6))
    n = 0.5 + 0.5 * np.tanh(n * 1.5)
    dark = BLONDE * np.array([0.62, 0.56, 0.46])
    col = dark + (BLONDE - dark) * n[..., None]
    col = col * (1 - 0.35 * smooth01((0.12 - v) / 0.1))[..., None]
    col = col * (1 + 0.1 * smooth01((v - 0.7) / 0.3))[..., None]
    return np.clip(col, 0, 1).astype(np.float32), height_to_normal(n * 0.8, 3.0), np.full(shape, 0.45, np.float32)


def paint_boot(size, n_rings):
    """The tall boot in its own UVs (u round from the back, v up the rings): glossy black leather,
    a thin sole and heel block, a back seam, a stitched top band, the lining inside (the last four
    rings)."""
    h = w = size
    v, u = np.mgrid[0:h, 0:w].astype(np.float32)
    v = 1 - (v + 0.5) / h
    u = (u + 0.5) / w
    ring = v * (n_rings - 1)
    grain = rng_noise((h, w), 3, 91) * 0.6 + rng_noise((h, w), 12, 92) * 0.4
    col = np.array([0.03, 0.03, 0.035], np.float32) * (0.85 + 0.3 * grain[..., None])
    H = grain * 0.1
    rough = np.full((h, w), 0.2, np.float32)
    sole = ring < 2.0
    col = np.where(sole[..., None], np.array([0.02, 0.02, 0.022]), col)
    rough = np.where(sole, 0.85, rough)
    seam = (np.minimum(u, 1 - u) < 0.008) & (ring > 3)
    col = np.where(seam[..., None], col * 0.5, col)
    H = np.where(seam, H - 0.6, H)
    top = n_rings - 5
    band = (ring > top - 1.6) & (ring < top)
    col = np.where(band[..., None], col * 0.75, col)
    st = (np.abs(ring - (top - 1.5)) < 0.06) & (np.sin(u * 700) > 0)
    col = np.where(st[..., None], np.array([0.22, 0.22, 0.24]), col)
    lining = ring >= top
    col = np.where(lining[..., None], np.array([0.02, 0.018, 0.02]), col)
    rough = np.where(lining, 0.8, rough)
    return np.clip(col, 0, 1).astype(np.float32), height_to_normal(H.astype(np.float32), 2.5), rough, np.zeros((h, w), np.float32)


def paint_band(shape):
    """A belt's band (ring_band UVs: u round, v across; the outer face v 0..0.5): black leather
    with grey stitching along both edges."""
    h, w = shape
    v, u = np.mgrid[0:h, 0:w].astype(np.float32)
    v = 1 - (v + 0.5) / h
    u = (u + 0.5) / w
    grain = rng_noise((h, w), 3, 101)
    col = LEATHER * (0.85 + 0.35 * grain[..., None])
    H = grain * 0.2
    outer = v < 0.5
    a = v / 0.5
    stitch = outer & ((np.abs(a - 0.12) < 0.03) | (np.abs(a - 0.88) < 0.03)) & (np.sin(u * 420) > 0)
    col = np.where(stitch[..., None], np.array([0.3, 0.3, 0.32]), col)
    H = np.where(stitch, H + 0.4, H)
    col = np.where(outer[..., None], col, col * 0.6)
    return np.clip(col, 0, 1).astype(np.float32), height_to_normal(H.astype(np.float32), 3.0), np.full((h, w), 0.35, np.float32), \
        np.zeros((h, w), np.float32)


def paint_cap(cap, size):
    """The cap by its source pieces (the "piece" face attribute): the crown navy, the band black
    leather, the visor glossy black, the chin cord and buttons silver."""
    pos, nrm, mask = X.raster(cap, size)
    piece = np.zeros(len(cap.data.polygons), int)
    a = cap.data.attributes.get("piece")
    if a is not None:
        a.data.foreach_get("value", piece)
    names = cap.get("pieces", [])
    col = np.zeros((size, size, 3), np.float32) + NAVY
    rough = np.full((size, size), 0.45, np.float32)
    metal = np.zeros((size, size), np.float32)
    grain = rng_noise((size, size), 8, 121)
    for i, nm in enumerate(names):
        pp, pn, pm = X.raster(cap, size, piece == i)
        if nm.startswith(("CURV", "H_")):  # the crown (its top and its piping)
            c, r, m = NAVY * (0.8 if nm.startswith("H_") else 1.0) * (0.85 + 0.3 * grain[..., None]), 0.45, 0.0
        elif nm.startswith("K_"):  # the visor
            c, r, m = np.broadcast_to(np.array([0.025, 0.025, 0.03], np.float32), col.shape), 0.1, 0.0
        elif nm.startswith("Circle.002"):  # the band
            c, r, m = LEATHER * (0.9 + 0.2 * grain[..., None]), 0.35, 0.0
        else:  # the chin cord and its buttons
            c, r, m = np.broadcast_to(SILVER, col.shape), 0.3, 0.9
        col = np.where(pm[..., None], c, col)
        rough = np.where(pm, r, rough)
        metal = np.where(pm, m, metal)
    return dilate(col, mask), flat_normal(size // 2), dilate(rough, mask), dilate(metal, mask)


def paint_cap_swatches(cap, size):
    """The cap by its source pieces (the "piece" face attribute), each one flat material: the crown
    navy, its piping a darker navy, the band black leather, the visor glossy black, the chin cord
    and buttons silver. Every corner of a piece sits on its piece's swatch (one UV point), so the
    levels of detail can collapse the cap freely (an unwrapped cap's seams kept it at 1.6k
    triangles at the far level)."""
    piece = np.zeros(len(cap.data.polygons), int)
    a = cap.data.attributes.get("piece")
    if a is not None:
        a.data.foreach_get("value", piece)
    names = list(cap.get("pieces", [])) or ["CURV"]
    kinds = {"crown": (NAVY, 0.45, 0.0), "piping": (NAVY * 0.8, 0.45, 0.0),
             "visor": (np.array([0.025, 0.025, 0.03], np.float32), 0.1, 0.0),
             "band": (LEATHER, 0.35, 0.0), "metal": (SILVER, 0.3, 0.9)}
    order = list(kinds)

    def kind(nm):
        return ("crown" if nm.startswith("CURV") else "piping" if nm.startswith("H_") else
                "visor" if nm.startswith("K_") else "band" if nm.startswith("Circle.002") else "metal")

    col = np.zeros((size, size, 3), np.float32)
    rough = np.zeros((size, size), np.float32)
    metal = np.zeros((size, size), np.float32)
    w = size // len(order)
    for k, name in enumerate(order):
        c, r, m = kinds[name]
        col[:, k * w:(k + 1) * w] = c
        rough[:, k * w:(k + 1) * w] = r
        metal[:, k * w:(k + 1) * w] = m
    if not cap.data.uv_layers:
        cap.data.uv_layers.new()
    uv = cap.data.uv_layers.active.data
    A = np.zeros((len(uv), 2))
    for fi, p in enumerate(cap.data.polygons):
        k = order.index(kind(names[piece[fi]] if piece[fi] < len(names) else "CURV"))
        A[list(p.loop_indices)] = ((k + 0.5) * w / size, 0.5)
    uv.foreach_set("uv", A.ravel())
    return col, flat_normal(size // 2), rough, metal


def gear_cells(A):
    s = 128
    yy, xx = np.indices((s, s)).astype(np.float32)
    grain = rng_noise((s, s), 3, 111)
    A.paste("gear-black", color=LEATHER * (0.85 + 0.35 * grain[..., None]), normal=height_to_normal(grain * 0.4, 2.0), rough=0.4)
    g = SILVER * (0.9 + 0.15 * rng_noise((s, s), 6, 112)[..., None])
    A.paste("gear-silver", color=g, normal=flat_normal(s), rough=0.25, metal=0.95)
    A.paste("gear-navy", color=NAVY * (0.85 + 0.3 * grain[..., None]), normal=height_to_normal(grain * 0.3, 2.0), rough=0.22)
    A.paste("gear-radio", color=np.array([0.06, 0.06, 0.065]) * (0.85 + 0.3 * grain[..., None]),
            normal=height_to_normal(grain * 0.3, 2.0), rough=0.5)


GEAR = {
    "gear-black": ("pouch", "hairtie", "choker", "underbust", "hstrap", "stockband", "garter", "holster", "legstrap",
                   "dropstrap", "wrist-", "lash"),
    "gear-silver": ("buckle", "oring", "hbuckle", "handcuffs", "hoop", "badge"),
    "gear-navy": ("cuff-",),
    "gear-radio": ("radio",),
}


def forearm_texture(skin_rgb, w=1024, h=512, seed=12):
    """First person (fitted-rifle-hands.ts UVs: u round the arm, 0.5 toward the camera; v from the
    wrist, 0, to the elbow, 1): her bare forearm and the black leather wrist cuff."""
    u = np.linspace(0, 1, w, dtype=np.float32)[None, :].repeat(h, 0)
    v = np.linspace(1, 0, h, dtype=np.float32)[:, None].repeat(w, 1)
    side = np.abs(u - 0.5) * 2
    n1 = rng_noise((h, w), 30, seed)
    n2 = rng_noise((h, w), 6, seed + 1)
    col = np.asarray(skin_rgb, np.float32)[None, None] * (0.94 + 0.08 * n1[..., None] + 0.04 * n2[..., None])
    col = col * (1 - 0.18 * side[..., None] ** 1.5)
    band = (v > 0.06) & (v < 0.2)
    grain = rng_noise((h, w), 3, seed + 2)
    col = np.where(band[..., None], LEATHER * (0.85 + 0.35 * grain[..., None]), col)
    st = band & ((np.abs(v - 0.075) < 0.004) | (np.abs(v - 0.185) < 0.004)) & (np.sin(u * 600) > 0)
    col = np.where(st[..., None], np.array([0.3, 0.3, 0.32]), col)
    return Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8))


# ---- the atlas ---------------------------------------------------------------------------------------------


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


def build(objs, boot, boot_rings, Lc, J, pony_base, head, top_field, fast=False):
    import officer_vice_face as F
    A = T.Atlas("officer_vice", {"cells": CELLS})
    skin = objs["skin"]
    tree = G.bvh(skin)
    part = SD.part_of_faces(skin)
    imgs = {m.name.replace("part-", ""): (m.get("image", ""), m.get("normal_image", "")) for m in skin.data.materials}
    lids = X.head_lids(skin, part, J)
    lids = synth_lids(lids, tree)
    sampler = F.Sampler(head, 2048 if fast else 4096)
    gain = tone_gain(skin, part, imgs, sampler)
    print("[officer_vice] face tone gain", gain.round(3), flush=True)
    k = 2 if fast else 1
    TAN = np.array([1.05, 1.0, 0.95], np.float32)
    for name, size in (("head", 2048 // k), ("arm", 1024 // k), ("body", 1024 // k), ("leg", 2048 // k), ("eye", 256)):
        fm = part == name
        pos, nrm, mask = X.raster(skin, size, fm)
        img, nimg = imgs[name]
        if name == "eye":
            col = paint_eye(img, size)
            rough = np.full((size, size), 0.2, np.float32)
        else:
            col = load(img, size)
            col = np.clip(col * TAN, 0, 1)
            rough = np.full((size, size), 0.5, np.float32)
            if name == "head":
                col = face_colour(col, pos, mask, sampler, gain * TAN * np.array([1.12, 1.08, 1.06], np.float32))
                col, h = paint_scalp(col, pos, nrm, mask, pony_base)
                col, lips = paint_makeup(col, pos, nrm, mask, lids, tree)
                hm = np.zeros((size, size), np.float32)
                hm[mask] = h
                rough = rough * (1 - hm) + 0.6 * hm
                rough = rough * (1 - lips) + 0.15 * lips
                hair_h = dilate(col.mean(-1) * hm, mask)
            if name == "body":
                col, modest = paint_modesty(col, pos, mask)
            if name == "arm":
                col, gm = paint_gloves(col, pos, nrm, mask, J)
                rough = rough * (1 - gm) + 0.35 * gm
            if name == "leg":
                col, net = paint_fishnet(col, pos, nrm, mask, Lc)
                rough = rough * (1 - net) + 0.8 * net
        col = dilate(col, mask)
        half = size // 2
        normal = load(nimg, half) if nimg else flat_normal(half)
        m2 = mask.reshape(half, 2, half, 2).all(axis=(1, 3))
        normal = dilate(normal, m2)
        if name == "body":
            mk = np.asarray(Image.fromarray((modest * 255).astype(np.uint8)).resize((half, half), Image.BILINEAR)).astype(np.float32)[..., None] / 255
            normal = normal * (1 - mk) + flat_normal(half) * mk
        if name == "head":
            # The wrapped face keeps Anna's normal map off it: flat over the face.
            hs = np.asarray(Image.fromarray((np.clip(hair_h, 0, 1) * 255).astype(np.uint8)).resize((half, half), Image.BILINEAR)).astype(np.float32) / 255
            hmk = np.asarray(Image.fromarray((hm * 255).astype(np.uint8)).resize((half, half), Image.BILINEAR)).astype(np.float32)[..., None] / 255
            normal = normal * (1 - hmk) + height_to_normal(hs * 9, 3.5) * hmk
        A.paste(name, color=col, normal=normal, rough=dilate(rough, mask))
        uv_into(skin, name, fm)
    jk = objs["jacket"]
    pos, nrm, mask = X.raster(jk, 1024 // k)
    col, nm, rough, met = paint_jacket(os.path.join(os.path.dirname(MD.JACKET_SRC), "textures"), pos, nrm, mask, Lc, 1024 // k)
    A.paste("jacket", color=dilate(col, mask), normal=nm, rough=rough, metal=met)
    uv_into(jk, "jacket")
    for key, cell, field, seed in (("top", "top", top_field, 131), ("briefs", "briefs", D.briefs_field, 132)):
        o = objs[key]
        X.smart_uv(o, 0.008)
        sz = (768 if key == "top" else 512) // k
        pos, nrm, mask = X.raster(o, sz)
        col, nm, rough = paint_navy(pos, nrm, mask, seed, field)
        A.paste(cell, color=dilate(col, mask), normal=nm, rough=rough)
        uv_into(o, cell)
    col, nm, rough = paint_hair_tail((256, 256))
    A.paste("hair", color=col, normal=nm, rough=rough)
    uv_into(objs["ponytail"], "hair")
    col, nm, rough, metal = paint_boot(256, boot_rings)
    A.paste("boots", color=col, normal=nm, rough=rough, metal=metal)
    uv_into(boot, "boots")
    col, nm, rough, metal = paint_band((128, 256))
    A.paste("band", color=col, normal=nm, rough=rough, metal=metal)
    uv_into(objs["belt"], "band")
    cap = objs["cap"]
    col, nm, rough, metal = paint_cap_swatches(cap, 256)
    A.paste("cap", color=col, normal=nm, rough=rough, metal=metal)
    uv_into(cap, "cap")
    gear_cells(A)
    for key, o in objs.items():
        cell = next((c for c, names in GEAR.items() if any(key.startswith(n) for n in names)), None)
        if cell:
            X.smart_uv(o)
            uv_into(o, cell)
    A.done = set(CELLS)
    mat = A.material()
    for o in list(objs.values()) + [boot]:
        o.data.materials.clear()
        o.data.materials.append(mat)
    return mat
