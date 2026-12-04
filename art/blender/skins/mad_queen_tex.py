"""
Mad Queen's atlas (mad_queen.py), painted the way Sakura Rogue's is (sakura_tex): every part's
texels located in Anna's bind space (a raster of its UVs), so the paint lies on the body in 3D
(the fishnet's diamonds follow each leg, the tattoos wrap the forearm and thigh across texture
seams, the hair's strands flow to each ponytail). Palette A, crimson and gold (owner,
2026-12-03). Cells (u0, v0, u1, v1) of one atlas, 2048 colour / 1024 normal / 512 metal-rough.
"""
import math, os
import numpy as np
from PIL import Image, ImageDraw

import skinlib as S
import skintex as T
import sakura_design as SD
import sakura_tex as X
import mad_queen_design as D

G = SD.G
CELLS = {
    "head": (0.0, 0.5, 0.5, 1.0), "jacket": (0.5, 0.5, 1.0, 1.0), "leg": (0.0, 0.0, 0.5, 0.5),
    "body": (0.5, 0.25, 0.75, 0.5), "arm": (0.75, 0.25, 1.0, 0.5),
    "shorts": (0.5, 0.125, 0.625, 0.25), "top": (0.8125, 0.0, 1.0, 0.125),
    "boots": (0.75, 0.125, 0.875, 0.25), "hair": (0.875, 0.125, 1.0, 0.25),
    "kneepad": (0.5, 0.0, 0.625, 0.125), "eye": (0.625, 0.0625, 0.6875, 0.125),
    "band": (0.6875, 0.0625, 0.75, 0.125), "gear-black": (0.625, 0.0, 0.6875, 0.0625),
    "gear-gold": (0.6875, 0.0, 0.75, 0.0625), "gear-crimson": (0.75, 0.0625, 0.8125, 0.125),
    "gear-pouch": (0.75, 0.0, 0.8125, 0.0625),
}
CRIMSON = np.array([0.5, 0.035, 0.07], np.float32)
CRIMSON_DEEP = np.array([0.3, 0.02, 0.045], np.float32)
GOLD = np.array([0.83, 0.62, 0.22], np.float32)
INK = np.array([0.05, 0.045, 0.055], np.float32)
PLATINUM = np.array([0.9, 0.84, 0.69], np.float32)
LEATHER = np.array([0.034, 0.032, 0.036], np.float32)

blend, stroke, smooth01, rng_noise = X.blend, X.stroke, X.smooth01, X.rng_noise
height_to_normal, flat_normal, dilate, load = X.height_to_normal, X.flat_normal, X.dilate, X.load


# ---- shapes on a surface -------------------------------------------------------------------------


def frame_at(n, up=(0, 0, 1.0)):
    n = np.asarray(n, float) / np.linalg.norm(n)
    up = np.asarray(up, float) - (np.asarray(up, float) @ n) * n
    if np.linalg.norm(up) < 1e-6:
        up = np.array([0, 1.0, 0]) - n[1] * n
    up /= np.linalg.norm(up)
    return np.cross(up, n), up


def crown_mask(x, y):
    """Coverage of the crown emblem in unit coordinates (x across -0.5..0.5, y up -0.5..0.5): a
    band with five points, three gems' holes and a band line."""
    band = (np.abs(x) < 0.5) & (y > -0.5) & (y < -0.12)
    k = (x + 0.5) * 4  # 0..4: points at 0, 1, 2, 3, 4 (outer ones lower)
    peak = np.interp(k, [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4], [0.5, -0.08, 0.36, -0.06, 0.48, -0.06, 0.36, -0.08, 0.5])
    upper = (np.abs(x) < 0.5) & (y >= -0.12) & (y < peak)
    gems = np.zeros_like(x, bool)
    for gx in (-0.25, 0.0, 0.25):
        gems |= np.hypot(x - gx, y + 0.31) < 0.07
    balls = np.zeros_like(x, bool)
    for bx, by in ((-0.5, 0.5), (-0.25, 0.36), (0.0, 0.48), (0.25, 0.36), (0.5, 0.5)):
        balls |= np.hypot(x - bx * 0.94, y - by - 0.04) < 0.065
    return ((band | upper) & ~gems) | balls


def decal(pos, nrm, mask, centre, normal, size, fn, up=(0, 0, 1.0), facing=0.2):
    """A flat 2D mark (fn(x, y) -> coverage, unit square) projected onto the surface at `centre`."""
    out = np.zeros(mask.shape, np.float32)
    n = np.asarray(normal, float) / np.linalg.norm(normal)
    ac, upv = frame_at(n, up)
    Q = pos[mask] - centre
    near = (np.abs(Q) < size * 0.9).all(1) & ((nrm[mask] @ n) > facing)
    if not near.any():
        return out
    x, y = (Q[near] @ ac) / size, (Q[near] @ upv) / size
    v = np.zeros(int(mask.sum()), np.float32)
    v[near] = fn(x, y).astype(np.float32)
    out[mask] = v
    from scipy import ndimage
    return np.clip(ndimage.gaussian_filter(out, 0.6), 0, 1)


def rose(pos, nrm, mask, centre, normal, size, up=(0, 0, 1.0)):
    """A tattooed rose seen from above: (fill, outline) coverages. Spiral petals in layers."""
    def fill(x, y):
        r = np.hypot(x, y)
        return r < 0.42 + 0.05 * np.sin(5 * np.arctan2(y, x))

    def lines(x, y):
        r = np.hypot(x, y)
        th = np.arctan2(y, x)
        spiral = np.abs(((r * 14 - th / (2 * np.pi) * 3) % 1.0) - 0.5) < 0.09
        outer = np.abs(r - (0.42 + 0.05 * np.sin(5 * th))) < 0.035
        petals = (np.abs(np.sin(5 * th + r * 6)) < 0.12) & (r > 0.2) & (r < 0.42)
        return (spiral & (r < 0.34)) | outer | petals
    return (decal(pos, nrm, mask, centre, normal, size, fill, up),
            decal(pos, nrm, mask, centre, normal, size, lines, up))


def leaf(pos, nrm, mask, centre, normal, size, ang, up=(0, 0, 1.0)):
    def fn(x, y):
        c, s = math.cos(ang), math.sin(ang)
        xr, yr = x * c + y * s, -x * s + y * c
        return (np.abs(yr) < 0.18 * np.sqrt(np.clip(1 - (xr / 0.5) ** 2, 0, 1))) & (np.abs(xr) < 0.5)
    return decal(pos, nrm, mask, centre, normal, size, fn, up)


def star(pos, nrm, mask, centre, normal, size, up=(0, 0, 1.0)):
    def fn(x, y):
        th = np.arctan2(y, x) + np.pi / 2
        r = np.hypot(x, y)
        e = 0.22 + 0.28 * (0.5 + 0.5 * np.cos(5 * th)) ** 2.5
        return r < e
    return decal(pos, nrm, mask, centre, normal, size, fn, up)


# ---- skin: tone, face, hair ------------------------------------------------------------------------


def tone(col, gain):
    return np.clip(col * gain, 0, 1)


def paint_scalp(col, pos, nrm, mask, bases, seed=4):
    """Platinum blonde on the scalp: strands from the centre parting and the hairline converging on
    each ponytail's base (each half of the head to its own), slightly darker roots, a soft natural
    hairline."""
    Q = pos[mask]
    h = D.hair_amount(Q).astype(np.float32)
    out = col.copy()
    hair = np.zeros((len(Q), 3), np.float32)
    r = np.random.default_rng(seed)
    side = np.where(Q[:, 0] >= 0, 0, 1)
    for k, base in enumerate(bases):
        a = base - D.HEAD_C
        a /= np.linalg.norm(a)
        e1 = np.cross(a, [0, -1.0, 0])
        e1 /= np.linalg.norm(e1)
        e2 = np.cross(a, e1)
        v = Q - D.HEAD_C
        w = v - (v @ a)[:, None] * a
        psi = np.arctan2(w @ e2, w @ e1)
        s = (v @ a) / np.maximum(np.linalg.norm(v, axis=1), 1e-6)
        n = np.zeros(len(Q), np.float32)
        for f, amp in ((140, 0.35), (250, 0.3), (410, 0.25), (690, 0.2)):
            n += amp * np.sin(psi * f + r.uniform(0, 6.3) + 0.8 * np.sin(s * 9 + r.uniform(0, 6))).astype(np.float32)
        n = 0.5 + 0.5 * np.tanh(n * 1.5)
        clump = np.sin(psi * 36 + 1.3 * np.sin(s * 5)) * 0.5 + 0.5
        dark = PLATINUM * np.array([0.62, 0.58, 0.5])
        hk = dark + (PLATINUM - dark) * n[:, None]
        hk = hk * (0.85 + 0.25 * clump[:, None])
        sel = side == k
        hair[sel] = hk[sel]
    # Roots: a touch darker (dark blonde) along the parting and the hairline.
    D_ = Q - D.HEAD_C
    parting = np.exp(-(D_[:, 0] / 0.0035) ** 2) * (D_[:, 2] > 0.03) * (D_[:, 1] < 0.06)
    hl = smooth01(h * 1.6 - 0.45 * (0.5 + 0.5 * np.sin(Q[:, 0] * 900) * np.sin(Q[:, 2] * 700))) ** 0.8
    roots = np.clip(1 - np.abs(hl - 0.5) * 2, 0, 1) * 0.5
    hair = hair * (1 - roots[:, None] * 0.35)
    sub = out[mask]
    a = hl * (1 - 0.85 * parting)
    sub = sub * (1 - a[:, None]) + hair * a[:, None]
    out[mask] = sub
    return out, h


def paint_makeup(col, pos, nrm, mask, lids, tree):
    """Her makeup: smooth skin, contour and a little blush; a smoky black eye with a sharp wing on
    both eyes, a crimson smear under her left eye (worn, as if wiped), strong dark brows; deep
    crimson lips with a darker liner; a small gold crown on her left cheekbone (no heart: owner's
    palette A). Returns (colour, lip coverage, crown coverage)."""
    from scipy import ndimage
    out = col.copy()
    front = mask & (nrm[..., 1] < 0.25)
    face = front & (np.abs(pos[..., 0]) < 0.075) & (pos[..., 2] > 1.44) & (pos[..., 2] < 1.62)
    blur = np.stack([ndimage.gaussian_filter(out[..., c], 2.2) for c in range(3)], -1)
    fw = ndimage.gaussian_filter(face.astype(np.float32), 6) * 0.5
    out = out * (1 - fw[..., None]) + blur * fw[..., None]
    eL, eR = lids["L"][0], lids["R"][0]
    soft = X.soft
    for side, ec in ((1, eL), (-1, eR)):
        out = blend(out, [0.78, 0.4, 0.38], soft(pos, front, ec + np.array([0.018 * side, -0.016, -0.03]), 0.016) * 0.14)
        out = blend(out, [0.3, 0.18, 0.15], soft(pos, front, ec + np.array([0.034 * side, 0.0, -0.05]), 0.014) * 0.18)
        out = blend(out, [1.0, 0.9, 0.82], soft(pos, front, ec + np.array([0.014 * side, -0.016, -0.014]), 0.007) * 0.12)
    for key, side in (("L", 1), ("R", -1)):
        ec, up, lo = lids[key]
        if len(up) >= 3:
            outer = up[-1]
            wing = outer + np.array([0.014 * side, -0.002, 0.0075])
            lid = up + np.array([0, -0.0012, 0.004])
            cov = stroke(pos, front, lid, 0.0055, 0.0075, soft=0.006)
            out = blend(out, [0.05, 0.035, 0.045], cov * 0.7)
            cov = stroke(pos, front, np.vstack([up, wing]), 0.0015, 0.0026, soft=0.0005)
            cov = np.maximum(cov, stroke(pos, front, np.array([outer, wing]), 0.0024, 0.0003, soft=0.0004))
            out = blend(out, [0.012, 0.01, 0.012], cov)
        if len(lo) >= 3:
            cov = stroke(pos, front, lo, 0.0011, 0.0018, soft=0.0012)
            out = blend(out, [0.04, 0.03, 0.035], cov * 0.75)
            # Smudged under the eye (both), the left one crimson and run down the cheek.
            under = lo + np.array([0, -0.0006, -0.0035])
            cov = stroke(pos, front, under, 0.0035, 0.004, soft=0.004)
            out = blend(out, [0.07, 0.05, 0.06], cov * 0.35)
            if key == "L":
                mid = lo[len(lo) // 2]
                run = np.array([mid + np.array([0.002, -0.002, -0.004]), mid + np.array([0.004, -0.004, -0.014]),
                                mid + np.array([0.003, -0.006, -0.024])])
                for i in range(len(run)):
                    run[i], _ = X.surface_normal_at(tree, run[i])
                cov = stroke(pos, front, G.catmull(run, 20), 0.0032, 0.0012, soft=0.0016)
                streak = 0.75 + 0.25 * np.sin(pos[..., 2] * 2400)
                out = blend(out, CRIMSON * 1.1, cov * 0.75 * streak)
        brow = np.array([ec + np.array([-0.016 * side, -0.02, 0.016]), ec + np.array([-0.002 * side, -0.022, 0.0215]),
                         ec + np.array([0.012 * side, -0.019, 0.0235]), ec + np.array([0.024 * side, -0.012, 0.017])])
        for i in range(len(brow)):
            brow[i], _ = X.surface_normal_at(tree, brow[i])
        brow = G.catmull(brow, 24)
        cov = stroke(pos, front, brow, 0.0029, 0.0009, soft=0.001)
        hairs = 0.8 + 0.2 * np.sin(pos[..., 0] * 2600 + pos[..., 2] * 900)
        out = blend(out, [0.16, 0.11, 0.07], cov * 0.85 * hairs)
    # Lips: where the face's own texture is redder than its skin round the mouth.
    mz = (eL[2] + eR[2]) / 2 - 0.075
    mouth = front & (np.abs(pos[..., 0]) < 0.03) & (np.abs(pos[..., 2] - mz) < 0.022)
    ratio = col[..., 0] / np.maximum(col[..., 1], 0.02)
    skin_ratio = np.median(ratio[mouth]) if mouth.any() else 1.4
    red = np.clip((ratio - skin_ratio - 0.05) / 0.1, 0, 1) * mouth
    red = ndimage.gaussian_filter(red.astype(np.float32), 1.1)
    edge = np.clip(red * (1 - red) * 4, 0, 1)
    out = blend(out, [0.42, 0.02, 0.06], np.clip(red * 1.35, 0, 1) * 0.92)
    out = blend(out, [0.2, 0.01, 0.03], edge * 0.5)
    # The gold crown on her left cheekbone.
    c, n = X.surface_normal_at(tree, eL + np.array([0.012, -0.022, -0.028]))
    crown = decal(pos, nrm, front, c, n, 0.013, crown_mask)
    out = blend(out, GOLD * 0.95, crown * 0.95)
    return out, np.clip(red * 1.35, 0, 1), crown


def tattoo_marks(tree, Lc):
    """Where her ink goes: a rose with leaves and a thorned stem on her right forearm (the side a
    rifle's grip shows in first person), a crown in thorns on her left thigh, three small stars on
    her right collarbone."""
    out = {}
    el, wr = np.asarray(Lc["RightForeArm"]), np.asarray(Lc["RightHand"])
    u = (wr - el) / np.linalg.norm(wr - el)
    e1 = np.array([0, -1.0, 0]) - (np.array([0, -1.0, 0]) @ u) * u
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(u, e1)

    def on_arm(t, ang):
        c = el + (wr - el) * t
        d = e1 * math.cos(ang) + e2 * math.sin(ang)
        loc, nor = G.cast(tree, c, d, 0.2)
        return loc, nor

    # The forearm's outer (back) side faces up in the A pose: angle ~ +90 (e2). The rose sits
    # mid forearm, the stem down toward the wrist.
    rc, rn = on_arm(0.6, 1.7)
    out["rose"] = (rc, rn, u)
    stem = [on_arm(t, a)[0] for t, a in ((0.66, 1.75), (0.72, 1.6), (0.78, 1.8), (0.84, 1.65))]
    out["stem"] = G.catmull(np.array([p for p in stem if p is not None]), 30)
    out["leaves"] = [(on_arm(t, a), ang) for t, a, ang in ((0.7, 1.35, 0.6), (0.77, 2.05, -0.7), (0.53, 2.05, 2.4))]
    lh, lk = np.asarray(Lc["LeftUpLeg"]), np.asarray(Lc["LeftLeg"])
    c = lh + (lk - lh) * 0.52
    d = np.array([0.45, -0.89, 0])
    d /= np.linalg.norm(d)
    tc, tn = G.outer_point(tree, c, d, 0.4)
    out["thigh"] = (tc, tn)
    stars = []
    for k, (x, z) in enumerate(((-0.07, 1.385), (-0.085, 1.375), (-0.1, 1.368))):
        loc, nor = G.cast(tree, (x, -0.5, z), (0, 1, 0), 1.0)
        stars.append((loc, nor, 0.006 - 0.001 * k))
    out["stars"] = stars
    return out


def paint_tattoos(col, pos, nrm, mask, tree, marks, which):
    out = col.copy()
    ink = INK
    if which == "arm":
        rc, rn, up = marks["rose"]
        fill, lines = rose(pos, nrm, mask, rc, rn, 0.042, up=up)
        out = blend(out, [0.62, 0.05, 0.09], fill * 0.82)
        out = blend(out, ink, lines * fill * 0.85)
        st = stroke(pos, mask, marks["stem"], 0.0014, 0.0009, soft=0.0005)
        out = blend(out, ink, st * 0.85)
        for (lc, ln), ang in marks["leaves"]:
            if lc is None:
                continue
            lf = leaf(pos, nrm, mask, lc, ln, 0.028, ang, up=up)
            out = blend(out, [0.12, 0.3, 0.15], lf * 0.75)
            out = blend(out, ink, np.clip(lf * (1 - lf) * 4, 0, 1) * 0.6)
        # Thorns along the stem.
        for i in range(3, len(marks["stem"]) - 2, 6):
            p = marks["stem"][i]
            thorn = np.array([p, p + np.array([0.0, -0.003, 0.0035])])
            out = blend(out, ink, stroke(pos, mask, thorn, 0.0011, 0.0002, soft=0.0004) * 0.8)
    if which == "leg":
        tc, tn = marks["thigh"]
        cr = decal(pos, nrm, mask, tc, tn, 0.07, crown_mask)
        edge = np.clip(cr * (1 - cr) * 4, 0, 1)
        out = blend(out, [0.55, 0.04, 0.08], cr * 0.6)
        out = blend(out, ink, edge * 0.9)

        def thorn_ring(x, y):
            r = np.hypot(x / 0.55, (y + 0.42) / 0.12)
            wave = np.abs(r - 1.0) < 0.12 + 0.05 * np.sin(np.arctan2(y + 0.42, x) * 18)
            return wave & (y < -0.3)
        tr = decal(pos, nrm, mask, tc, tn, 0.07, thorn_ring)
        out = blend(out, ink, tr * 0.9)
    if which == "body":
        for c, n, sz in marks["stars"]:
            if c is None:
                continue
            s = star(pos, nrm, mask, c, n, sz)
            out = blend(out, ink, s * 0.85)
    return out


def paint_fishnet(col, pos, nrm, mask, Lc, seed=9):
    """Torn black fishnets from the shorts' hem down into the boots: large diamonds (11 mm,
    1.3 mm threads, sized for the atlas so they do not shimmer) following each leg (arc round the
    leg x length along it), knots where the threads cross, a soft shadow under each thread; a few
    torn holes with broken thread ends and two ladders running down. Returns (colour, coverage)."""
    Q = pos[mask]
    side = np.where(Q[:, 0] >= 0, 1, -1)
    along = np.zeros(len(Q))
    arc = np.zeros(len(Q))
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
        L = np.where(upper, t, np.linalg.norm(knee - hip) + t)
        along[m] = L
        arc[m] = ang * np.clip(rad, 0.03, 0.09)
    sp = 0.011
    a = (arc + along) / (sp * math.sqrt(2))
    b = (arc - along) / (sp * math.sqrt(2))
    da = np.abs(a - np.round(a)) * sp * math.sqrt(2)
    db = np.abs(b - np.round(b)) * sp * math.sqrt(2)
    w = 0.00065
    thread = np.maximum(smooth01((w - da) / 0.00045 + 0.5), smooth01((w - db) / 0.00045 + 0.5))
    knot = smooth01((0.0013 - np.hypot(da, db)) / 0.0004 + 0.5)
    shadow = np.maximum(smooth01((0.0016 - da) / 0.0008), smooth01((0.0016 - db) / 0.0008)) * 0.25
    # Where the net is: under the shorts' hem (a little above it, hidden) down to the boots.
    z = Q[:, 2]
    present = (z > 0.16) & (z < 0.83)
    # Torn holes: irregular blobs with frayed edges; thread ends survive near their rims.
    rng = np.random.default_rng(seed)
    holes = np.zeros(len(Q), np.float32)
    for sg, zc, azc, rx, rz in ((1, 0.66, 40, 0.035, 0.045), (1, 0.42, -60, 0.022, 0.03), (-1, 0.58, -20, 0.03, 0.05),
                                (-1, 0.33, 70, 0.02, 0.028), (1, 0.27, 10, 0.018, 0.024)):
        m = side == sg
        angd = np.degrees(arc / 0.065)
        e = np.hypot((angd - azc) / np.degrees(rx / 0.065), (z - zc) / rz)
        jag = 0.12 * np.sin(np.arctan2(z - zc, angd - azc) * 7 + rng.uniform(0, 6))
        holes = np.maximum(holes, (m & (e < 1.0 + jag)).astype(np.float32))
    # Ladders: a run of broken diamonds down from two holes (one column of the lattice).
    for sg, ac, z0, z1 in ((1, 0.01, 0.48, 0.62), (-1, -0.02, 0.22, 0.32)):
        m = (side == sg) & (np.abs(arc - ac) < sp * 0.7) & (z > z0) & (z < z1)
        holes = np.maximum(holes, m.astype(np.float32) * 0.9)
    frayed = holes * (0.5 + 0.5 * np.sin(a * 13 + b * 7) > 0.85)
    cov = (thread * 0.95 + knot * 0.3) * present * (1 - holes) + thread * frayed * present * 0.6
    cov = np.clip(cov, 0, 1)
    out = col.copy()
    sub = out[mask]
    sub = sub * (1 - shadow[:, None] * present[:, None] * (1 - holes[:, None]))
    sub = sub * (1 - cov[:, None]) + np.array([0.018, 0.016, 0.02]) * cov[:, None]
    out[mask] = sub
    full = np.zeros(mask.shape, np.float32)
    full[mask] = cov
    return out, full


def paint_gloves(col, pos, nrm, mask, J):
    """Fingerless black leather gloves (Sakura's cut: open past the first phalanx), crimson stitching
    round every opening and the cuff, darker knuckle pads, a gold crown on the back of each hand;
    the bare nails a deep crimson polish."""
    out, gm = X.paint_gloves(col, pos, nrm, mask, J)
    # Sakura's pink stitching and mauve nails to crimson: repaint where the result is pink.
    pinkish = (out[..., 0] > out[..., 1] * 1.6) & (out[..., 2] > out[..., 1] * 1.2) & mask
    out[pinkish] = out[pinkish] * 0 + CRIMSON * 1.25
    for s, sg in (("L", 1), ("R", -1)):
        wr = J[f"CC_Base_{s}_Hand"]
        knuck = (J[f"CC_Base_{s}_Index1"] + J[f"CC_Base_{s}_Pinky1"]) / 2
        back_c = wr + (knuck - wr) * 0.5
        # The back of the hand: up in the A pose (her palms face in, the backs out and up).
        n = np.cross(J[f"CC_Base_{s}_Index1"] - J[f"CC_Base_{s}_Pinky1"], knuck - wr) * sg
        n /= np.linalg.norm(n)
        up = knuck - wr
        cr = decal(pos, nrm, mask, back_c + n * 0.03, n, 0.022, crown_mask, up=up, facing=0.3)
        cr = cr * gm
        out = blend(out, GOLD, cr * 0.9)
        for f in ("Index", "Mid", "Ring", "Pinky"):
            k = J[f"CC_Base_{s}_{f}1"]
            pad = X.soft(pos, mask, k + n * 0.008, 0.007) * gm
            out = blend(out, LEATHER * 0.6, pad * 0.6)
    return out, gm


# ---- garments ----------------------------------------------------------------------------------------


def paint_jacket(src_dir, pos, nrm, mask, Lc, size):
    """srgallimore's leather (its own colour, normal and roughness maps, in its own UVs) recoloured:
    black leather on the body, crimson on the sleeves, the collar and lapels and the rolled cuffs'
    rim; its zips and snaps gold. A distressed gold crown painted on the back and a small one on the
    left chest. The lining (the shell's inside) darker."""
    base = load(os.path.join(src_dir, "material_0_baseColor.png"), size)
    nm = load(os.path.join(src_dir, "material_0_normal.png"), size)
    mr = load(os.path.join(src_dir, "material_0_metallicRoughness.png"), size)
    L = base.mean(-1)
    metal = (base[..., 1] > 0.28) & (base[..., 1] > base[..., 2] * 0.9) | (L > 0.55)
    shade = np.clip(L / max(np.median(L[mask & ~metal]) if (mask & ~metal).any() else 0.2, 1e-3), 0.4, 1.8)
    # Colour blocking by the source's own pattern pieces (its UV islands), so every colour change
    # falls on a seam: the sleeves (set in at the shoulder), the collar band and the four lapel
    # pieces crimson; the fronts, the back and the snap tabs black.
    from scipy import ndimage
    lab, n = ndimage.label(mask)
    total = max(int(mask.sum()), 1)
    crimson = np.zeros(mask.shape, bool)
    for i in range(1, n + 1):
        m = lab == i
        share = m.sum() / total
        med = np.median(pos[m], 0)
        sleeve = abs(med[0]) > 0.2
        collar = med[2] > 1.42 and abs(med[0]) < 0.05
        lapel = share < 0.03 and 1.3 < med[2] < 1.4 and abs(med[0]) < 0.13  # (and its tips)
        if sleeve or collar or lapel:
            crimson |= m
    col = LEATHER * 1.15 * shade[..., None]
    col = np.where(crimson[..., None], CRIMSON * shade[..., None] * 1.05, col)
    col = np.where(metal[..., None], GOLD * np.clip(L, 0.5, 1.2)[..., None], col)
    # Wear: lighter scuffs on the edges and raised parts.
    wear = rng_noise(mask.shape, 6, 51) * rng_noise(mask.shape, 40, 52)
    col = col + (wear > 0.55)[..., None] * 0.035
    # The back crown: distressed gold paint (spray edges, chips).
    yc = 0.125
    back = mask & (pos[..., 1] > 0.08)
    c = np.array([0.0, yc, 1.29])
    chips = rng_noise(mask.shape, 2, 53)
    cr = decal(pos, nrm, back, c, np.array([0, 1.0, 0]), 0.16, crown_mask, facing=0.3)
    cr = cr * (chips > 0.25)
    col = blend(col, GOLD * 1.05, cr * 0.88)
    c2 = np.array([0.075, -0.1, 1.31])
    small = decal(pos, nrm, mask & (pos[..., 1] < -0.03), c2, np.array([0.3, -1.0, 0.0]), 0.04, crown_mask, facing=0.2)
    col = blend(col, GOLD, small * 0.9)
    rough = np.where(metal, 0.3, np.clip(mr[..., 1] * 0.8, 0.28, 0.7))
    rough = np.where(cr > 0.3, 0.55, rough)
    met = np.where(metal, 0.9, 0.0).astype(np.float32)
    return np.clip(col, 0, 1).astype(np.float32), nm, rough.astype(np.float32), met


def top_uv(o):
    """The top unwrapped round the torso (a cylinder about her middle, the seam at the back under
    the jacket): the front, which shows between the jacket's fronts, gets three quarters of the
    width and the body below the straps most of the height (its cell is 384 x 256)."""
    me = o.data
    P = S.verts(o)
    lv = np.empty(len(me.loops), int)
    me.loops.foreach_get("vertex_index", lv)
    q = P[lv]
    az = np.degrees(np.arctan2(q[:, 0], -(q[:, 1] - D.Y_MID)))
    u = np.interp(az, [-180, -70, 70, 180], [0, 0.12, 0.88, 1])
    z0, z1 = P[:, 2].min(), P[:, 2].max()
    v = np.interp(q[:, 2], [z0, 1.36, z1], [0, 0.85, 1])
    for poly in me.polygons:
        li = list(poly.loop_indices)
        if np.ptp(u[li]) > 0.5:  # across the back seam: onto the side most of it is on
            lo = u[li] < 0.5
            u[li] = np.where(lo, 1.0, u[li]) if lo.sum() * 2 < len(li) else np.where(lo, u[li], 0.0)
    uv = np.stack([u, v], 1).astype(np.float32)
    me.uv_layers.active.data.foreach_set("uv", uv.ravel())


def paint_top(pos, nrm, mask, Lc):
    """White cotton tank: a fine rib knit, dirt toward the hem, a hand-painted black crown across the
    front with drips, small worn holes (skin and shadow showing) and a frayed hem."""
    from scipy import ndimage
    h, w = mask.shape
    # The shell's inside shares the outside's texels (top_uv) and may be the one rastered last:
    # turn every normal outward from her middle so the print's facing test sees the outside.
    rad = np.stack([pos[..., 0], pos[..., 1] - D.Y_MID, np.zeros(mask.shape, np.float32)], -1)
    nrm = nrm * np.where((nrm * rad).sum(-1) < 0, -1.0, 1.0)[..., None]
    k = X.knit(mask.shape, 61, 1.6)
    col = np.array([0.88, 0.86, 0.82], np.float32) * (0.9 + 0.12 * k[..., None])
    dirt = rng_noise(mask.shape, 18, 62) * np.clip((1.2 - pos[..., 2]) / 0.09, 0, 1)
    col = col * (1 - 0.18 * dirt[..., None])
    front = mask & (pos[..., 1] < -0.02)
    c = np.array([0.0, -0.14, 1.205])
    cr = decal(pos, nrm, front, c, np.array([0, -1.0, 0]), 0.1, crown_mask, facing=0.1)
    rough_edge = rng_noise(mask.shape, 2, 63)
    cr = cr * (rough_edge > 0.18)
    col = blend(col, [0.03, 0.03, 0.035], cr * 0.92)
    for x0 in (-0.03, 0.012, 0.04):
        drip = mask & (np.abs(pos[..., 0] - x0) < 0.0018) & (pos[..., 2] < 1.17) & (pos[..., 2] > 1.17 - 0.02 - 0.03 * abs(x0))
        col = blend(col, [0.03, 0.03, 0.035], drip.astype(np.float32) * 0.85)
    holes = np.zeros(mask.shape, np.float32)
    for hc, r in ((np.array([0.055, -0.12, 1.16]), 0.007), (np.array([-0.07, -0.11, 1.145]), 0.005),
                  (np.array([0.09, 0.1, 1.2]), 0.006)):
        d = np.linalg.norm(pos - hc, axis=-1)
        holes = np.maximum(holes, smooth01((r - d) / 0.0015 + 0.5) * mask)
    ring = np.clip(holes * (1 - holes) * 4, 0, 1)
    col = blend(col, [0.66, 0.48, 0.4], holes)
    col = blend(col, [0.25, 0.22, 0.2], ring * 0.7)
    fray = mask & (pos[..., 2] < D.hem(pos.reshape(-1, 3)).reshape(h, w) + 0.006)
    threads = (np.sin(pos[..., 0] * 3000 + pos[..., 1] * 1700) > 0.4) & fray
    col = np.where(threads[..., None], col * 0.82, col)
    H = k * 0.4
    return np.clip(col, 0, 1).astype(np.float32), height_to_normal(H.astype(np.float32), 2.0), \
        np.full(mask.shape, 0.85, np.float32)


def paint_shorts(pos, nrm, mask, Lc):
    """Black leather shorts: crimson side panels down each hip with crimson lacing crossing them,
    seams with stitching, front pockets, belt loops, gold rivets, worn edges."""
    h, w = mask.shape
    Q = pos.reshape(-1, 3)
    side, az = X.leg_coords(Q, Lc)
    az = az.reshape(h, w)
    grain = rng_noise(mask.shape, 3, 71) * 0.6 + rng_noise(mask.shape, 14, 72) * 0.4
    col = LEATHER * 1.1 * (0.8 + 0.4 * grain[..., None])
    H = grain * 0.2
    rough = np.full(mask.shape, 0.42, np.float32)
    metal = np.zeros(mask.shape, np.float32)
    # The crimson side panels, laced across in black through gold eyelets (coarse enough to read
    # at a distance: a cross every 3 cm).
    da = np.abs(az - 92)
    panel = mask & (da < 15)
    col = np.where(panel[..., None], CRIMSON * (0.8 + 0.4 * grain[..., None]), col)
    edge = mask & (np.abs(da - 15) < 1.4)
    col = np.where(edge[..., None], col * 0.45, col)
    H = np.where(edge, H - 0.5, H)
    z = pos[..., 2]
    f = (z * 33) % 1.0
    t = np.clip(da / 22, 0, 0.5)
    lacing = panel & (da < 11.5) & ((np.abs(f - 0.5 + t) < 0.075) | (np.abs(f - 0.5 - t) < 0.075))
    col = np.where(lacing[..., None], np.array([0.025, 0.02, 0.022]), col)
    H = np.where(lacing, H + 0.6, H)
    eyelet = panel & (np.abs(da - 11.5) < 1.6) & (np.minimum(f, 1 - f) < 0.09)
    col = np.where(eyelet[..., None], GOLD, col)
    metal = np.where(eyelet, 0.9, metal)
    rough = np.where(eyelet, 0.3, rough)
    H = np.where(eyelet, H + 0.8, H)
    # Front pockets: a curved opening from the waistband to the side.
    pocket = mask & (az > 25) & (az < 75) & (np.abs(z - (0.975 - (az - 25) / 50 * 0.07)) < 0.0015)
    col = np.where(pocket[..., None], col * 0.4, col)
    H = np.where(pocket, H - 0.8, H)
    # Belt loops at the front and back (under the belt mostly) and hem stitches.
    hem_st = mask & (np.abs(z - (D.shorts_field(Q).reshape(h, w) * 0 + z)) < 0)
    st = mask & (np.sin((pos[..., 0] + pos[..., 1]) * 1400) > 0.3)
    sf = D.shorts_field(Q).reshape(h, w)
    stitch = st & (np.abs(sf - 0.006) < 0.0012)
    col = np.where(stitch[..., None], CRIMSON * 1.2, col)
    for azc, zc in ((28, 0.955), (-28, 0.955)):
        d = np.hypot((az - azc) / 4, (z - zc) / 0.004)
        rv = mask & (d < 1)
        col = np.where(rv[..., None], GOLD, col)
        metal = np.where(rv, 0.9, metal)
        rough = np.where(rv, 0.3, rough)
    wear = (rng_noise(mask.shape, 5, 73) > 0.7) & (np.abs(sf) < 0.01)
    col = np.where(wear[..., None], col * 1.6, col)
    return np.clip(col, 0, 1).astype(np.float32), height_to_normal(H.astype(np.float32), 2.0), rough, metal


def paint_hair_tail(shape):
    """The ponytails' clumps (u round a clump, v along it from the cuff): platinum strands, a soft dip
    to crimson from 55 % down and deep crimson tips."""
    h, w = shape
    v, u = np.mgrid[0:h, 0:w].astype(np.float32)
    u /= w
    v = 1 - v / h  # image rows run top-down; the clumps' v runs from the cuff (UV v 0, the bottom)
    r = np.random.default_rng(81)
    n = np.zeros(shape, np.float32)
    for f, amp in ((19, 0.4), (37, 0.3), (71, 0.25), (127, 0.2)):
        n += amp * np.sin(2 * np.pi * (u * f + 0.3 * np.sin(v * 7 + r.uniform(0, 6)) * f / 60) + r.uniform(0, 6))
    n = 0.5 + 0.5 * np.tanh(n * 1.5)
    dark = PLATINUM * np.array([0.6, 0.55, 0.46])
    base = dark + (PLATINUM - dark) * n[..., None]
    red = CRIMSON * (0.85 + 0.45 * n[..., None])
    deep = CRIMSON_DEEP * (0.8 + 0.4 * n[..., None])
    dip = smooth01((v - 0.5) / 0.25 + 0.15 * (n - 0.5))
    tip = smooth01((v - 0.85) / 0.12)
    col = base * (1 - dip[..., None]) + red * dip[..., None]
    col = col * (1 - tip[..., None]) + deep * tip[..., None]
    H = n * 0.8
    return col.astype(np.float32), height_to_normal(H, 3.0), np.full(shape, 0.5, np.float32)


def paint_boot(size, rings=18):
    """The platform boot in its own UVs (u round from the heel, 0.5 at the front; v up the rings):
    black grained leather, a lugged platform sole, a glossy toe cap and heel counter, crimson laces
    crossing up the front through gold eyelets to the collar, a gold-edged pull tab, a padded collar
    and the dark lining inside."""
    h = w = size
    v, u = np.mgrid[0:h, 0:w].astype(np.float32)
    v = 1 - (v + 0.5) / h
    u = (u + 0.5) / w
    ring = v * (rings - 1)
    grain = rng_noise((h, w), 3, 91) * 0.6 + rng_noise((h, w), 12, 92) * 0.4
    col = np.array([0.034, 0.033, 0.038], np.float32) * (0.8 + 0.4 * grain[..., None])
    H = grain * 0.15
    rough = np.full((h, w), 0.48, np.float32)
    metal = np.zeros((h, w), np.float32)
    fu = np.abs(u - 0.5)
    sole = ring < 3.0
    lug = (np.sin(ring * np.pi * 4) > 0.2) & sole
    col = np.where(sole[..., None], np.array([0.022, 0.022, 0.024]) * (0.85 + 0.35 * lug[..., None]), col)
    H = np.where(sole, lug * 0.8, H)
    rough = np.where(sole, 0.88, rough)
    welt = (ring >= 3.0) & (ring < 4.0)
    stitch = welt & (np.abs(ring - 3.5) < 0.08) & (np.sin(u * 900) > 0)
    cap = (ring >= 4) & (ring < 6.6) & (fu < 0.2)
    heel = (ring >= 4) & (ring < 7.2) & (fu > 0.36)
    col = np.where((cap | heel)[..., None], col * 1.2, col)
    rough = np.where(cap | heel, 0.3, rough)
    lw = 0.06
    s = (u - 0.5) / lw
    lacing = (np.abs(s) < 1.25) & (ring > 5.6) & (ring < 13.0)
    col = np.where(lacing[..., None], np.array([0.02, 0.02, 0.024]), col)
    pitch = 0.62
    t = ((ring - 5.6) / pitch) % 1.0
    l1 = np.abs(s - (2 * t - 1))
    l2 = np.abs(s + (2 * t - 1))
    lace = lacing & (np.abs(s) < 1.0) & ((l1 < 0.17) | (l2 < 0.17))
    col = np.where(lace[..., None], CRIMSON * (0.9 + 0.2 * np.sin(ring * 40)[..., None]), col)
    H = np.where(lace, 1.0, H)
    eyelet = lacing & (np.abs(np.abs(s) - 1.12) < 0.1) & (np.abs(t - 0.0) < 0.12)
    col = np.where(eyelet[..., None], GOLD, col)
    metal = np.where(eyelet, 0.9, metal)
    rough = np.where(eyelet, 0.3, rough)
    tab = (fu > 0.47) & (ring > 11.6) & (ring < 13.6)
    col = np.where(tab[..., None], CRIMSON * 0.9, col)
    collar = (ring >= 13) & (ring < 14)
    col = np.where(collar[..., None], col * 0.8, col)
    col = np.where(stitch[..., None], np.array([0.15, 0.15, 0.16]), col)
    lining = ring >= 14
    col = np.where(lining[..., None], np.array([0.02, 0.018, 0.02]), col)
    return np.clip(col, 0, 1).astype(np.float32), height_to_normal(H.astype(np.float32), 2.5), rough, metal


def paint_band(shape, studs=True):
    """A belt's band (ring_band UVs: u round, v across; the outer face v 0..0.5): black leather,
    crimson stitching along both edges, a row of gold pyramid studs."""
    h, w = shape
    v, u = np.mgrid[0:h, 0:w].astype(np.float32)
    v = 1 - (v + 0.5) / h
    u = (u + 0.5) / w
    grain = rng_noise((h, w), 3, 101)
    col = LEATHER * (0.8 + 0.4 * grain[..., None])
    H = grain * 0.2
    rough = np.full((h, w), 0.5, np.float32)
    metal = np.zeros((h, w), np.float32)
    outer = v < 0.5
    a = v / 0.5
    stitch = outer & ((np.abs(a - 0.12) < 0.03) | (np.abs(a - 0.88) < 0.03)) & (np.sin(u * 420) > 0)
    col = np.where(stitch[..., None], CRIMSON * 1.2, col)
    if studs:
        k = (u * 36) % 1.0
        sd = np.maximum(np.abs(k - 0.5) * 2, np.abs(a - 0.5) / 0.2)
        stud = outer & (sd < 0.55)
        col = np.where(stud[..., None], GOLD * (1.15 - 0.6 * sd[..., None]), col)
        metal = np.where(stud, 0.9, metal)
        rough = np.where(stud, 0.3, rough)
        H = np.where(stud, 1 - sd, H)
    col = np.where(outer[..., None], col, col * 0.6)
    return np.clip(col, 0, 1).astype(np.float32), height_to_normal(H.astype(np.float32), 3.0), rough, metal


def paint_kneepad(src_dir, size):
    """RivierKlee's knee pad recoloured by its own colours: the blue padded shell black leather, the
    yellow cap crimson, the brown badge and rim dark crimson, with a gold crown on the badge."""
    base = load(os.path.join(src_dir, "Kneepads_baseColor.png"), size)
    nm = load(os.path.join(src_dir, "Kneepads_normal.png"), size)
    Rr, Gg, Bb = base[..., 0], base[..., 1], base[..., 2]
    L = base.mean(-1)
    blue = (Bb > Rr * 1.05)
    yellow = (Rr > Bb * 1.25) & (Gg > Bb * 1.1) & (Gg > Rr * 0.7)
    brown = ~blue & ~yellow
    shade = np.clip(L / max(np.median(L), 1e-3), 0.4, 1.7)[..., None]
    col = np.where(blue[..., None], LEATHER * 1.3 * shade, 0)
    col = np.where(yellow[..., None], CRIMSON * 1.15 * shade, col)
    col = np.where(brown[..., None], CRIMSON_DEEP * shade, col)
    rough = np.where(yellow, 0.3, np.where(blue, 0.55, 0.45)).astype(np.float32)
    return np.clip(col, 0, 1).astype(np.float32), nm, rough, np.zeros_like(rough)


def gear_cells(A):
    s = 128
    yy, xx = np.indices((s, s)).astype(np.float32)
    grain = rng_noise((s, s), 3, 111)
    A.paste("gear-black", color=LEATHER * (0.8 + 0.4 * grain[..., None]), normal=height_to_normal(grain * 0.4, 2.0), rough=0.55)
    g = GOLD * (0.9 + 0.2 * rng_noise((s, s), 6, 112)[..., None])
    A.paste("gear-gold", color=g, normal=flat_normal(s), rough=0.28, metal=0.95)
    A.paste("gear-crimson", color=CRIMSON * (0.85 + 0.3 * grain[..., None]), normal=height_to_normal(grain * 0.4, 2.0), rough=0.4)
    weave = 0.5 + 0.5 * np.sin(xx * 1.6) * np.sin(yy * 0.55)
    A.paste("gear-pouch", color=np.array([0.045, 0.043, 0.048]) * (0.75 + 0.5 * weave[..., None]),
            normal=height_to_normal(weave * 0.6, 2.0), rough=0.8)


GEAR = {
    "gear-black": ("pouch", "strap", "droppouch", "kneestrap", "wrist-", "choker", "lash"),
    "gear-gold": ("buckle", "wstud", "cstud", "charm", "chain", "pendant", "hoop", "haircuff"),
    "gear-crimson": ("cuff-",),
}


def forearm_texture(skin_rgb, w=1024, h=512, seed=12):
    """First person (fitted-rifle-hands.ts UVs: u round the arm, 0.5 toward the camera; v from the
    wrist, 0, to the elbow, 1): her skin with the rose on the forearm toward the camera, the
    studded black wristband at the wrist (gold studs), the rolled crimson cuff and the black
    sleeve above it toward the elbow."""
    u = np.linspace(0, 1, w, dtype=np.float32)[None, :].repeat(h, 0)
    v = np.linspace(1, 0, h, dtype=np.float32)[:, None].repeat(w, 1)
    side = np.abs(u - 0.5) * 2
    n1 = rng_noise((h, w), 30, seed)
    n2 = rng_noise((h, w), 6, seed + 1)
    col = np.asarray(skin_rgb, np.float32)[None, None] * (0.94 + 0.08 * n1[..., None] + 0.04 * n2[..., None])
    col = col * (1 - 0.18 * side[..., None] ** 1.5)
    # The rose (as in third person: mid forearm, the stem toward the wrist), in u/v space.
    x = (u - 0.5) * 2.2  # across (the arm's girth ~ 2.2x its length in this map's aspect)
    y = (v - 0.42) * 1.0
    def unit(cx, cy, s):
        return (x - cx) / s, (y - cy) / s
    rx, ry = unit(0.0, 0.0, 0.16)
    r = np.hypot(rx, ry)
    th = np.arctan2(ry, rx)
    fill = r < 0.42 + 0.05 * np.sin(5 * th)
    spiral = (np.abs(((r * 14 - th / (2 * np.pi) * 3) % 1.0) - 0.5) < 0.09) & (r < 0.34)
    outer = np.abs(r - (0.42 + 0.05 * np.sin(5 * th))) < 0.035
    petals = (np.abs(np.sin(5 * th + r * 6)) < 0.12) & (r > 0.2) & (r < 0.42)
    col = blend(col, [0.62, 0.05, 0.09], fill.astype(np.float32) * 0.82)
    col = blend(col, INK, ((spiral | outer | petals) & fill).astype(np.float32) * 0.85)
    stem = (np.abs(x - 0.02 * np.sin(y * 30)) < 0.008) & (y < -0.07) & (y > -0.3)
    col = blend(col, INK, stem.astype(np.float32) * 0.85)
    for cx, cy, ang in ((0.07, -0.16, 0.6), (-0.07, -0.22, -0.7)):
        lx, ly = (x - cx) / 0.06, (y - cy) / 0.06
        c, s = math.cos(ang), math.sin(ang)
        xr, yr = lx * c + ly * s, -lx * s + ly * c
        lf = (np.abs(yr) < 0.36 * np.sqrt(np.clip(1 - xr ** 2, 0, 1))) & (np.abs(xr) < 1)
        col = blend(col, [0.12, 0.3, 0.15], lf.astype(np.float32) * 0.75)
    # The wristband: 7-20 % from the wrist (third person: 80-93 % of the forearm from the elbow).
    band = (v > 0.07) & (v < 0.2)
    grain = rng_noise((h, w), 3, seed + 2)
    col = np.where(band[..., None], LEATHER * (0.8 + 0.4 * grain[..., None]), col)
    a = (v - 0.07) / 0.13
    k = (u * 14) % 1.0
    sd = np.maximum(np.abs(k - 0.5) * 2, np.abs(a - 0.5) * 2.4)
    stud = band & (sd < 0.55)
    col = np.where(stud[..., None], GOLD * (1.15 - 0.6 * sd[..., None]), col)
    sh = np.clip((v - 0.2) / 0.02, 0, 1)
    col = np.where(band[..., None], col, col * (0.8 + 0.2 * np.minimum(sh, np.clip((0.07 - v) / -0.02 + 1, 0, 1))[..., None]))
    # The rolled crimson cuff (57-67 %) and the black sleeve above it.
    cuff = (v > 0.57) & (v < 0.67)
    roll = 0.75 + 0.35 * np.sin((v - 0.57) / 0.1 * np.pi)
    col = np.where(cuff[..., None], CRIMSON * roll[..., None] * (0.9 + 0.2 * grain[..., None]), col)
    sleeve = v >= 0.67
    col = np.where(sleeve[..., None], LEATHER * 1.2 * (0.8 + 0.4 * grain[..., None]), col)
    shc = np.clip((0.57 - v) / 0.03, 0, 1)
    col = np.where((v < 0.57)[..., None], col * (0.72 + 0.28 * shc[..., None]), col)
    return Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8))


# ---- the atlas -----------------------------------------------------------------------------------


def neck_gain(skin, part, imgs, size=256):
    """Javer's head texture's tone matched to Anna's body at the neck seam (per channel)."""
    hp, hn, hm = X.raster(skin, size, part == "head")
    bp, bn, bm = X.raster(skin, size, part == "body")
    hc = load(imgs["head"][0], size)
    bc = load(imgs["body"][0], size)
    hsel = hm & (hp[..., 2] < 1.455) & (hp[..., 2] > 1.43)
    bsel = bm & (bp[..., 2] > 1.415) & (bp[..., 2] < 1.45)
    if hsel.sum() < 20 or bsel.sum() < 20:
        return np.ones(3, np.float32)
    g = np.median(bc[bsel], 0) / np.maximum(np.median(hc[hsel], 0), 1e-3)
    return np.clip(g, 0.6, 1.6).astype(np.float32)


def build(objs, boot, Lc, J, bases, fast=False):
    """Paint every cell, move every part's UVs into its cell; the atlas material."""
    A = T.Atlas("mad_queen", {"cells": CELLS})
    skin = objs["skin"]
    tree = G.bvh(skin)
    part = SD.part_of_faces(skin)
    imgs = {m.name.replace("part-", ""): (m.get("image", ""), m.get("normal_image", "")) for m in skin.data.materials}
    lids = X.head_lids(skin, part, J)
    marks = tattoo_marks(tree, Lc)
    gain = neck_gain(skin, part, imgs)
    print("[mad_queen] head tone gain", gain.round(3), flush=True)
    k = 2 if fast else 1
    TAN = np.array([1.06, 1.02, 0.98], np.float32)
    for name, size in (("head", 2048 // k), ("arm", 1024 // k), ("body", 1024 // k), ("leg", 2048 // k), ("eye", 256)):
        fm = part == name
        pos, nrm, mask = X.raster(skin, size, fm)
        img, nimg = imgs[name]
        if name == "eye":
            col = X.paint_eye(img, size)
            rough = np.full((size, size), 0.2, np.float32)
        else:
            col = load(img, size)
            if name == "head":
                col = tone(col, gain)
            col = np.clip(col * TAN, 0, 1)
            rough = np.full((size, size), 0.52, np.float32)
            if name == "head":
                col, h = paint_scalp(col, pos, nrm, mask, bases)
                col, lipc, crown = paint_makeup(col, pos, nrm, mask, lids, tree)
                hm = np.zeros((size, size), np.float32)
                hm[mask] = h
                rough = rough * (1 - hm) + 0.6 * hm
                rough = rough * (1 - lipc) + 0.3 * lipc
                rough = rough * (1 - crown) + 0.3 * crown
                hair_h = dilate(col.mean(-1) * hm, mask)
            if name in ("arm", "leg", "body"):
                col = paint_tattoos(col, pos, nrm, mask, tree, marks, name)
            if name == "arm":
                col, gm = paint_gloves(col, pos, nrm, mask, J)
                rough = rough * (1 - gm) + 0.5 * gm
            if name == "leg":
                col, net = paint_fishnet(col, pos, nrm, mask, Lc)
                rough = rough * (1 - net) + 0.8 * net
        col = dilate(col, mask)
        half = size // 2
        normal = load(nimg, half) if nimg else flat_normal(half)
        m2 = mask.reshape(half, 2, half, 2).all(axis=(1, 3))
        normal = dilate(normal, m2)
        if name == "head":
            hs = np.asarray(Image.fromarray((np.clip(hair_h, 0, 1) * 255).astype(np.uint8)).resize((half, half), Image.BILINEAR)).astype(np.float32) / 255
            hmk = np.asarray(Image.fromarray((hm * 255).astype(np.uint8)).resize((half, half), Image.BILINEAR)).astype(np.float32)[..., None] / 255
            normal = normal * (1 - hmk) + height_to_normal(hs * 9, 3.5) * hmk
        A.paste(name, color=col, normal=normal, rough=dilate(rough, mask))
        uv_into(skin, name, fm)
    # The jacket (its own UVs) and its rolled cuffs.
    jk = objs["jacket"]
    pos, nrm, mask = X.raster(jk, 1024 // k)
    col, nm, rough, met = paint_jacket(os.path.join(os.path.dirname(D.JACKET_SRC), "textures"), pos, nrm, mask, Lc, 1024 // k)
    A.paste("jacket", color=dilate(col, mask), normal=nm, rough=rough, metal=met)
    uv_into(jk, "jacket")
    top = objs["top"]
    top_uv(top)
    pos, nrm, mask = X.raster(top, 768 // k)
    col, nm, rough = paint_top(pos, nrm, mask, Lc)
    A.paste("top", color=dilate(col, mask), normal=nm, rough=rough)
    uv_into(top, "top")
    sh = objs["shorts"]
    X.smart_uv(sh, 0.006)
    pos, nrm, mask = X.raster(sh, 512 // k)
    col, nm, rough, met = paint_shorts(pos, nrm, mask, Lc)
    A.paste("shorts", color=dilate(col, mask), normal=nm, rough=rough, metal=met)
    uv_into(sh, "shorts")
    col, nm, rough = paint_hair_tail((256, 256))
    A.paste("hair", color=col, normal=nm, rough=rough)
    for key, o in objs.items():
        if key.startswith("ponytail"):
            uv_into(o, "hair")
    col, nm, rough, metal = paint_boot(256)
    A.paste("boots", color=col, normal=nm, rough=rough, metal=metal)
    uv_into(boot, "boots")
    col, nm, rough, metal = paint_band((128, 256))
    A.paste("band", color=col, normal=nm, rough=rough, metal=metal)
    uv_into(objs["belt"], "band")
    pad = objs["kneepad"]
    col, nm, rough, metal = paint_kneepad(os.path.join(os.path.dirname(D.KNEE_SRC), "textures"), 256)
    A.paste("kneepad", color=col, normal=nm, rough=rough, metal=metal)
    uv_into(pad, "kneepad")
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
