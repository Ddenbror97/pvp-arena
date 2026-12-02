"""
Sakura Rogue's atlas (sakura.py): every part's texels located in Anna's bind space (a raster of
its UVs: position and normal per texel), so the paint is placed on the body in 3D (the hair's
strands flow to the ponytail, the tattoos wrap the arm across texture seams, the prints sit on
the leg) and both rigs share one atlas. Cells (u0, v0, u1, v1), 2048 colour / 1024 normal /
512 metal-rough, as every skin.
"""
import math, os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

import skinlib as S
import skintex as T
import sakura_design as D

CELLS = {
    "head": (0.0, 0.5, 0.5, 1.0), "arm": (0.5, 0.5, 1.0, 1.0), "trousers": (0.0, 0.0, 0.5, 0.5),
    "body": (0.5, 0.25, 0.75, 0.5), "top": (0.75, 0.25, 1.0, 0.5), "boots": (0.5, 0.0, 0.75, 0.25),
    "hair": (0.75, 0.0, 0.875, 0.25), "eye": (0.875, 0.1875, 0.9375, 0.25), "band": (0.875, 0.125, 1.0, 0.1875),
    "gear-black": (0.875, 0.0, 0.9375, 0.0625), "gear-pink": (0.9375, 0.0, 1.0, 0.0625),
    "gear-hard": (0.875, 0.0625, 0.9375, 0.125), "gear-pad": (0.9375, 0.0625, 1.0, 0.125),
}
PINK = np.array([0.93, 0.33, 0.62])
PINK_DEEP = np.array([0.72, 0.13, 0.42])
INK = np.array([0.075, 0.07, 0.08])
FONT = "/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc"


def smooth01(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def rng_noise(shape, scale, seed):
    """Smooth value noise in [0, 1] (a random grid upsampled)."""
    h, w = shape
    r = np.random.default_rng(seed)
    g = r.random((max(2, int(h / scale)), max(2, int(w / scale)))).astype(np.float32)
    im = Image.fromarray((g * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
    return np.asarray(im).astype(np.float32) / 255


def noise3(P, freq, seed=0):
    """Cheap smooth 3D noise in [-1, 1] (sums of sines on rotated axes)."""
    r = np.random.default_rng(seed)
    out = np.zeros(P.shape[:-1], np.float32)
    for k in range(4):
        d = r.normal(size=3)
        d /= np.linalg.norm(d)
        f = freq * (1.7 ** k)
        out += np.sin(P @ d * f + r.uniform(0, 6.28)).astype(np.float32) / (1.6 ** k)
    return out / 1.9


# ---- raster of a part's UVs in its bind-space positions ---------------------------------------


def raster(o, size, face_mask=None):
    """(pos (h,w,3), nrm (h,w,3), mask (h,w)) for the object's UV square at `size`."""
    me = o.data
    P = S.verts(o).astype(np.float32)
    me.update()
    N = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("normal", N)
    N = N.reshape(-1, 3)
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    lv = np.empty(len(me.loops), int)
    me.loops.foreach_get("vertex_index", lv)
    pos = np.zeros((size, size, 3), np.float32)
    nrm = np.zeros((size, size, 3), np.float32)
    mask = np.zeros((size, size), bool)
    for fi, poly in enumerate(me.polygons):
        if face_mask is not None and not face_mask[fi]:
            continue
        li = list(poly.loop_indices)
        for k in range(1, len(li) - 1):
            tri = [li[0], li[k], li[k + 1]]
            X = uv[tri, 0] * size - 0.5
            Y = (1 - uv[tri, 1]) * size - 0.5
            x0, x1 = int(max(0, math.floor(X.min()))), int(min(size - 1, math.ceil(X.max())))
            y0, y1 = int(max(0, math.floor(Y.min()))), int(min(size - 1, math.ceil(Y.max())))
            if x1 < x0 or y1 < y0:
                continue
            gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
            den = (Y[1] - Y[2]) * (X[0] - X[2]) + (X[2] - X[1]) * (Y[0] - Y[2])
            if abs(den) < 1e-12:
                continue
            a = ((Y[1] - Y[2]) * (gx - X[2]) + (X[2] - X[1]) * (gy - Y[2])) / den
            b = ((Y[2] - Y[0]) * (gx - X[2]) + (X[0] - X[2]) * (gy - Y[2])) / den
            c = 1 - a - b
            inside = (a >= -0.02) & (b >= -0.02) & (c >= -0.02)
            if not inside.any():
                continue
            vs = lv[tri]
            bc = np.stack([a[inside], b[inside], c[inside]], 1).astype(np.float32)
            yy, xx = gy[inside], gx[inside]
            pos[yy, xx] = bc @ P[vs]
            nrm[yy, xx] = bc @ N[vs]
            mask[yy, xx] = True
    n = np.linalg.norm(nrm, axis=-1, keepdims=True)
    nrm = np.where(n > 0, nrm / np.maximum(n, 1e-9), 0)
    return pos, nrm, mask


def dilate(img, mask):
    """Fill texels outside the UV islands from the nearest inside (no seams in the mips)."""
    from scipy import ndimage
    if mask.all() or not mask.any():
        return img
    _, (iy, ix) = ndimage.distance_transform_edt(~mask, return_indices=True)
    return img[iy, ix]


def load(path, size):
    im = Image.open(path).convert("RGB").resize((size, size), Image.LANCZOS)
    return np.asarray(im).astype(np.float32) / 255


def flat_normal(size):
    return np.zeros((size, size, 3), np.float32) + [0.5, 0.5, 1.0]


def height_to_normal(H, strength):
    dx = np.gradient(H, axis=1) * strength
    dy = np.gradient(H, axis=0) * strength
    v = np.dstack([-dx, dy, np.ones_like(H)])
    v /= np.linalg.norm(v, axis=-1, keepdims=True)
    return (v * 0.5 + 0.5).astype(np.float32)


def blend(col, paint, alpha):
    a = np.clip(alpha, 0, 1)[..., None]
    return col * (1 - a) + np.asarray(paint, np.float32) * a


# ---- 3D decals (tattoos, embroidery, prints) ---------------------------------------------------


def seg_dist(Q, a, b):
    ab = b - a
    t = np.clip(((Q - a) @ ab) / max(ab @ ab, 1e-12), 0, 1)
    return np.linalg.norm(Q - (a + t[:, None] * ab), axis=1), t


def stroke(pos, mask, path, r0, r1, soft=0.0006):
    """Coverage of a tapered stroke along a 3D polyline (radius r0 -> r1)."""
    cov = np.zeros(mask.shape, np.float32)
    Q = pos[mask]
    best = np.full(len(Q), np.inf)
    L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
    L = L / max(L[-1], 1e-9)
    rad = np.zeros(len(Q))
    lo, hi = path.min(0) - r0 - 0.01, path.max(0) + r0 + 0.01
    near = np.all((Q > lo) & (Q < hi), axis=1)
    if not near.any():
        return cov
    Qn = Q[near]
    bn = np.full(len(Qn), np.inf)
    rn = np.zeros(len(Qn))
    for k in range(len(path) - 1):
        d, t = seg_dist(Qn, path[k], path[k + 1])
        s = L[k] + (L[k + 1] - L[k]) * t
        r = r0 + (r1 - r0) * s
        better = d - r < bn - rn
        bn = np.where(better, d, bn)
        rn = np.where(better, r, rn)
    c = smooth01((rn - bn) / soft + 0.5)
    out = np.zeros(len(Q), np.float32)
    out[near] = c
    cov[mask] = out
    return cov


def flower(pos, nrm, mask, centre, normal, size, rot=0.0, petals=5):
    """Sakura blossom on the surface plane at `centre`: (petal coverage, centre coverage,
    outline)."""
    n = np.asarray(normal, float)
    n /= np.linalg.norm(n)
    ref = np.array([0, 0, 1.0]) if abs(n[2]) < 0.9 else np.array([1.0, 0, 0])
    e1 = np.cross(n, ref)
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(n, e1)
    Q = pos[mask] - centre
    near = (np.abs(Q) < size * 1.3).all(1) & ((nrm[mask] @ n) > 0.2)
    pet = np.zeros(mask.shape, np.float32)
    mid = np.zeros(mask.shape, np.float32)
    line = np.zeros(mask.shape, np.float32)
    if not near.any():
        return pet, mid, line
    x, y = Q[near] @ e1, Q[near] @ e2
    r = np.hypot(x, y) / size
    th = np.arctan2(y, x) + rot
    # Each petal a rounded lobe with the sakura's notch at its tip.
    k = (th * petals / (2 * np.pi)) % 1.0
    lobe = np.sin(np.pi * k) ** 0.55
    notch = 1 - 0.18 * np.exp(-((k - 0.5) / 0.06) ** 2)
    edge = lobe * notch
    a = smooth01((edge - r) / 0.06)
    ctr = smooth01((0.22 - r) / 0.05)
    ln = np.exp(-((edge - r) / 0.045) ** 2) + 0.6 * np.exp(-((np.abs(np.sin(np.pi * k)) * r) / 0.03) ** 2) * (r < edge)
    for arr, v in ((pet, a), (mid, ctr), (line, np.clip(ln, 0, 1))):
        tmp = np.zeros(int(mask.sum()), np.float32)
        tmp[near] = v
        arr[mask] = tmp
    return pet, mid, line


def surface_normal_at(tree, p):
    from mathutils import Vector
    loc, nor, _, _ = tree.find_nearest(Vector(p), 0.2)
    return np.array(loc), np.array(nor)


# ---- skin: tan, face, hair, tattoos, gloves -----------------------------------------------------

TAN = np.array([1.15, 1.07, 0.99], np.float32)


def tan(col):
    """Anna's pale skin to a warm light tan (the concept)."""
    L = col.mean(-1, keepdims=True)
    return np.clip(col * TAN * 0.98 + (L - 0.5) * 0.04, 0, 1)


def paint_hair(col, pos, nrm, mask, base_pt, seed=3):
    """Slicked-back hair on the scalp: strands converging on the ponytail's base, near black
    with dark brown lights, two pink streaks from the front, a soft natural hairline."""
    Q = pos[mask]
    h = D.hair_amount(Q).astype(np.float32)
    a = base_pt - D.HEAD_C
    a /= np.linalg.norm(a)
    e1 = np.cross(a, [0, -1.0, 0])
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(a, e1)
    v = Q - D.HEAD_C
    w = v - (v @ a)[:, None] * a
    psi = np.arctan2(w @ e2, w @ e1)
    s = (v @ a) / np.maximum(np.linalg.norm(v, axis=1), 1e-6)
    r = np.random.default_rng(seed)
    n = np.zeros(len(Q), np.float32)
    for f, amp in ((150, 0.35), (260, 0.3), (430, 0.25), (700, 0.2)):
        n += amp * np.sin(psi * f + r.uniform(0, 6.3) + 0.8 * np.sin(s * 9 + r.uniform(0, 6))).astype(np.float32)
    n = 0.5 + 0.5 * np.tanh(n * 1.6)
    dark = np.array([0.028, 0.02, 0.019], np.float32)
    light = np.array([0.105, 0.072, 0.06], np.float32)
    hair = dark + (light - dark) * n[:, None]
    # Pink streaks: from her left temple and the right of the parting, along the strands.
    for ref, wdt in ():  # (the scalp stays dark: pink only in the ponytail)
        vr = ref - (ref @ a) * a
        p0 = math.atan2(vr @ e2, vr @ e1)
        d = np.abs((psi - p0 + np.pi) % (2 * np.pi) - np.pi)
        k = smooth01((wdt - d) / (wdt * 0.8)) * n ** 1.5 * 0.85
        hair = hair * (1 - k[:, None]) + (PINK * 0.85 * (0.75 + 0.35 * n[:, None])) * k[:, None]
    # Hairline: irregular, finer strands fading into the skin.
    # The hairline: no edge to read; strands of different lengths fade into the skin over
    # ~1.5 cm, the shortest finest and browner (baby hair).
    jag = 0.5 + 0.5 * np.sin(psi * 520 + r.uniform(0, 6)) * np.sin(psi * 173 + r.uniform(0, 6))
    hh = smooth01(h * 1.6 - 0.45 * jag) ** 0.8
    fringe = np.clip(1 - np.abs(hh - 0.45) * 2.2, 0, 1)
    hair = hair * (1 - 0.35 * fringe[:, None]) + np.array([0.12, 0.08, 0.06]) * (0.35 * fringe[:, None])
    hh = hh * (0.55 + 0.45 * smooth01(h * 2.5))
    # Combed clumps: broad lighter and darker bands along the strands.
    clump = np.sin(psi * 38 + 1.3 * np.sin(s * 5)) * 0.5 + 0.5
    hair = hair * (0.8 + 0.4 * clump[:, None])
    out = col.copy()
    sub = out[mask]
    sub = sub * (1 - hh[:, None]) + hair * hh[:, None]
    out[mask] = sub
    return out, h


def tattoo_prims(tree, Lc):
    """Ink on her right shoulder and upper arm: a cherry branch winding down from the shoulder
    to above the elbow, twigs off it, blossoms (sakura on the skin)."""
    sh, el = Lc["RightArm"], Lc["RightForeArm"]
    cl = Lc["RightShoulder"]
    u = (el - sh) / np.linalg.norm(el - sh)
    ref = np.array([0, -1.0, 0])
    e1 = ref - (ref @ u) * u
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(u, e1)
    def on_arm(t, ang, out=0.2):
        c = sh + (el - sh) * t
        d = e1 * math.cos(ang) + e2 * math.sin(ang)
        loc, _ = D.G.cast(tree, c, d, out)  # from the arm's axis out: the arm's own skin
        return loc
    main = [on_arm(t, a) for t, a in ((-0.02, -0.3), (0.1, 0.4), (0.25, 1.1), (0.42, 1.9), (0.62, 2.6), (0.82, 3.3))]
    main = [p for p in main if p is not None]
    # From the collarbone's end over the shoulder top.
    top, _ = D.G.outer_point(tree, (cl + sh) / 2, np.array([-0.2, 0.1, 1.0]) / np.linalg.norm([-0.2, 0.1, 1.0]), 0.2)
    main = ([top] if top is not None else []) + main
    branches = [D.G.catmull(np.array(main), 60)]
    twigs = []
    rng = np.random.default_rng(11)
    for t0, da, ln in ((0.18, 0.9, 0.06), (0.35, -0.8, 0.07), (0.55, 0.9, 0.055), (0.7, -0.9, 0.05), (0.85, 0.7, 0.04)):
        i = int(t0 * (len(branches[0]) - 1))
        p = branches[0][i]
        t = ((p - sh) @ u) / np.linalg.norm(el - sh)
        base_ang = math.atan2((p - sh) @ e2, (p - sh) @ e1)
        pts = [p] + [on_arm(t + 0.12 * k * ln / 0.06, base_ang + da * k * 0.35) for k in (1, 2)]
        pts = [q for q in pts if q is not None]
        if len(pts) < 3:
            continue
        twigs.append(D.G.catmull(np.array(pts), 16))
    blossoms = []
    for path in branches + twigs:
        for k in np.linspace(0.15, 1.0, 4 if path is branches[0] else 2):
            p = path[int(k * (len(path) - 1))]
            blossoms.append((p, 0.009 + 0.006 * rng.random(), rng.uniform(0, 6.28)))
    return branches, twigs, blossoms


def paint_tattoos(col, pos, nrm, mask, tree, prims):
    branches, twigs, blossoms = prims
    out = col.copy()
    ink = np.zeros(mask.shape, np.float32)
    for p in branches:
        ink = np.maximum(ink, stroke(pos, mask, p, 0.0042, 0.0016, soft=0.0007))
    for p in twigs:
        ink = np.maximum(ink, stroke(pos, mask, p, 0.0017, 0.0006, soft=0.0005))
    # Ink ages into the skin: a little blue-black, softer at the edges.
    out = blend(out, [0.08, 0.075, 0.09], ink * 0.85)
    for c, sz, rot in blossoms:
        cc, nn = surface_normal_at(tree, c)
        pet, mid, line = flower(pos, nrm, mask, cc, nn, sz, rot)
        out = blend(out, PINK * 0.9, pet * 0.85)
        out = blend(out, [0.14, 0.06, 0.1], line * pet * 0.75)
        out = blend(out, [0.98, 0.78, 0.86], mid * 0.6)
    return out


def paint_gloves(col, pos, nrm, mask, J):
    """Fingerless gloves on the hands: black leather over the palm, the back and the first
    finger joint, open past it (the fingers bare), a pink stitch round each opening and the cuff,
    a pink tab on the back; the bare nails a mauve polish."""
    out = col.copy()
    Q = pos[mask]
    glove = np.zeros(len(Q), np.float32)
    stitch = np.zeros(len(Q), np.float32)
    nail = np.zeros(len(Q), np.float32)
    for s in ("L", "R"):
        wr = J[f"CC_Base_{s}_Hand"]
        fa = J[f"CC_Base_{s}_ForearmTwist02"]
        u = (wr - fa) / np.linalg.norm(wr - fa)
        # The hand's side of the wrist (+1.5 cm toward the forearm: the cuff).
        t = (Q - wr) @ u
        dist_hand = np.linalg.norm(Q - wr, axis=1)
        hand = (t > -0.03) & (dist_hand < 0.16)
        # Nearest finger segment per texel: open on the 2nd/3rd phalanx.
        best = np.full(len(Q), np.inf)
        seg = np.zeros(len(Q), int)
        tip_t = np.zeros(len(Q))
        for f in ("Thumb", "Index", "Mid", "Ring", "Pinky"):
            j1, j2, j3 = (J[f"CC_Base_{s}_{f}{k}"] for k in (1, 2, 3))
            tip = j3 + (j3 - j2) * 0.85
            for k, (a, b) in enumerate(((j1, j2), (j2, j3), (j3, tip))):
                d, tt = seg_dist(Q, a, b)
                better = d < best
                best = np.where(better, d, best)
                seg = np.where(better, k + (1 if f == "Thumb" else 0), seg)
                tip_t = np.where(better, tt if k == 2 else 0, tip_t)
        palm_d, _ = seg_dist(Q, wr, (J[f"CC_Base_{s}_Mid1"] + J[f"CC_Base_{s}_Ring1"]) / 2)
        open_ = (seg >= 1) & (best < palm_d + 0.004)
        # The first phalanx: covered to 70% of it.
        g = hand & ~open_ & (t > -0.025)
        glove = np.maximum(glove, g.astype(np.float32))
        # Nails: the dorsal side of each finger's last 40%.
        dorsal = (nrm[mask] @ (np.cross(J[f"CC_Base_{s}_Index1"] - J[f"CC_Base_{s}_Pinky1"], u) * (1 if s == "L" else -1))) > 0.3
        nail = np.maximum(nail, ((seg == 2) & (tip_t > 0.45) & dorsal & hand).astype(np.float32))
    from scipy import ndimage
    gm = np.zeros(mask.shape, np.float32)
    gm[mask] = glove
    gm = ndimage.gaussian_filter(gm, 1.0)
    edge = np.clip(1 - np.abs(gm - 0.5) * 6, 0, 1) * (gm > 0.05)
    grain = 0.9 + 0.1 * rng_noise(mask.shape, 3, 5)
    leather = np.array([0.03, 0.028, 0.032], np.float32)
    out = blend(out, leather[None, None] * grain[..., None] * np.ones(3), np.clip(gm * 1.6, 0, 1))
    # Stitch: a dashed pink line 2 px inside the edge.
    inner = np.clip(1 - np.abs(gm - 0.82) * 12, 0, 1)
    yy, xx = np.indices(mask.shape)
    dash = (np.sin((xx + yy) * 0.9) > 0).astype(np.float32)
    out = blend(out, PINK * 0.85, inner * dash * 0.9)
    nm = np.zeros(mask.shape, np.float32)
    nm[mask] = nail
    nm = ndimage.gaussian_filter(nm, 0.8)
    out = blend(out, [0.45, 0.16, 0.3], np.clip(nm * 1.5, 0, 1) * 0.85)
    return out, gm


# ---- garments ----------------------------------------------------------------------------------


def knit(shape, seed, scale=1.0):
    h, w = shape
    yy, xx = np.indices(shape).astype(np.float32)
    n = 0.5 + 0.25 * np.sin(xx * 1.9 * scale) * np.sin(yy * 1.3 * scale) + 0.25 * (rng_noise(shape, 2, seed) - 0.5)
    return n


def paint_top(pos, nrm, mask, field, tree):
    """Black compression knit; the under-bust band ribbed with a slim pink line on its top; the
    edges a charcoal binding; pink sakura embroidery over the left side (blossoms on a branch)."""
    sh = mask.shape
    H = knit(sh, 21, 1.6) * 0.3
    base = np.array([0.03, 0.03, 0.036], np.float32)
    col = base * (0.85 + 0.3 * H[..., None])
    z = pos[..., 2]
    band = mask & (z < 1.162)
    rib = 0.5 + 0.5 * np.sin(np.arctan2(pos[..., 0], -pos[..., 1]) * 90)
    col = np.where(band[..., None], np.array([0.038, 0.037, 0.044]) * (0.8 + 0.35 * rib[..., None]), col)
    H = np.where(band, rib * 0.6, H)
    stripe = mask & (np.abs(z - 1.159) < 0.0018)
    col = blend(col, PINK * 0.9, stripe.astype(np.float32))
    f = np.zeros(sh, np.float32)
    f[mask] = field(pos[mask])
    edge = mask & (np.abs(f) < 0.006)
    col = blend(col, [0.075, 0.072, 0.08], edge.astype(np.float32) * 0.9)
    H = np.where(edge, 0.9, H)
    # Embroidery: a branch over her left side, from the band's side up toward the neckline.
    def sp(x, z):
        loc, nor = D.G.cast(tree, (x, -0.6, z), (0, 1, 0), 1.2)
        return loc
    pts = [sp(0.125, 1.14), sp(0.1, 1.175), sp(0.072, 1.205), sp(0.045, 1.24), sp(0.03, 1.262)]
    pts = np.array([p for p in pts if p is not None])
    if len(pts) >= 3:
        path = D.G.catmull(pts, 40)
        L, N, _ = D.G.nearest(tree, path, 0.1)
        path = L
        ink = stroke(pos, mask, path, 0.0022, 0.0009, soft=0.0006)
        col = blend(col, [0.2, 0.06, 0.12], ink * 0.95)
        H = np.maximum(H, ink)
        rng = np.random.default_rng(4)
        for k in (0.05, 0.3, 0.52, 0.75, 0.95):
            p = path[int(k * (len(path) - 1))] + rng.normal(0, 0.006, 3) * [1, 0, 1]
            cc, nn = surface_normal_at(tree, p)
            pet, mid, line = flower(pos, nrm, mask, cc, nn, 0.011 + 0.004 * rng.random(), rng.uniform(0, 6))
            col = blend(col, PINK, pet * 0.95)
            col = blend(col, PINK_DEEP, line * pet * 0.7)
            col = blend(col, [0.98, 0.85, 0.9], mid * 0.7)
            H = np.maximum(H, pet * 0.8)
    col = dilate(col, mask)
    nm = height_to_normal(dilate(H.astype(np.float32), mask), 1.6)
    rough = np.where(mask, 0.86, 0.86).astype(np.float32)
    return col, nm, rough


def leg_axes(Lc):
    return {s: (Lc[s + "UpLeg"], Lc[s + "Leg"], Lc[s + "Foot"]) for s in ("Left", "Right")}


def leg_coords(Q, Lc):
    """Per point: side (+1 left, -1 right), azimuth round its leg's axis (0 front, +90 outer)."""
    side = np.where(Q[:, 0] >= 0, 1, -1)
    az = np.zeros(len(Q))
    for s, sg in (("Left", 1), ("Right", -1)):
        hip, knee, ank = Lc[s + "UpLeg"], Lc[s + "Leg"], Lc[s + "Foot"]
        m = side == sg
        q = Q[m]
        a = np.where((q[:, 2] > knee[2])[:, None], hip, knee)
        b = np.where((q[:, 2] > knee[2])[:, None], knee, ank)
        u = (b - a) / np.linalg.norm(b - a, axis=1, keepdims=True)
        v = q - a
        r = v - (v * u).sum(1, keepdims=True) * u
        az[m] = np.degrees(np.arctan2(r[:, 0] * sg, -r[:, 1]))
    return side, az


def paint_trousers(pos, nrm, mask, Lc, tree):
    """Black cargo twill: side seams and inseams, knee panels, waistband, a cargo pocket on the
    left thigh and two on the seat, the fly; pink sakura prints (petals falling down the left
    thigh, a branch round the right shin) and 桜 brushed on the left shin."""
    sh = mask.shape
    yy, xx = np.indices(sh).astype(np.float32)
    twill = 0.5 + 0.5 * np.sin((xx + yy) * 1.4)
    wear = rng_noise(sh, 40, 9)
    base = np.array([0.036, 0.036, 0.042], np.float32)
    col = base * (0.85 + 0.2 * twill[..., None] + 0.25 * (wear[..., None] - 0.5))
    H = twill * 0.15
    Q = pos[mask]
    side, az = leg_coords(Q, Lc)
    z = Q[:, 2]
    seam = np.zeros(len(Q), np.float32)
    crotch = 0.84
    legpart = z < crotch
    for target, w in ((90, 1.4), (-90, 1.2)):
        d = np.abs(az - target)
        seam = np.maximum(seam, (d < w) * legpart)
    # Fly and centre seams above the crotch.
    seam = np.maximum(seam, ((np.abs(Q[:, 0]) < 0.0025) & (z > 0.82)).astype(np.float32))
    fly = (Q[:, 1] < 0) & (z > 0.875) & (np.abs(Q[:, 0] - 0.022) < 0.002) | (Q[:, 1] < 0) & (np.abs(z - 0.875) < 0.002) & (Q[:, 0] > 0) & (Q[:, 0] < 0.022)
    seam = np.maximum(seam, fly.astype(np.float32))
    # Knee panels: two seams across the front.
    for zk in (Lc["LeftLeg"][2] + 0.06, Lc["LeftLeg"][2] - 0.07):
        seam = np.maximum(seam, ((np.abs(z - zk) < 0.0022) & (np.abs(az) < 70)).astype(np.float32))
    # Waistband: the top 3.5 cm.
    top = 0.972 + 0.014 * np.clip((Q[:, 1] + 0.02) / 0.1, 0, 1) - 0.012 * np.exp(-(Q[:, 0] / 0.07) ** 2) * (Q[:, 1] < 0)
    wb = (top - z) < 0.035
    seam = np.maximum(seam, (np.abs(top - z - 0.035) < 0.002).astype(np.float32))
    # Cargo pocket, left outer thigh; seat pockets.
    pocket = (side > 0) & (np.abs(az - 92) < 26) & (z > 0.56) & (z < 0.71)
    flap = pocket & (z > 0.665)
    pedge = (side > 0) & (((np.abs(np.abs(az - 92) - 26) < 1.6) & (z > 0.56) & (z < 0.71)) |
                          ((np.abs(az - 92) < 26) & ((np.abs(z - 0.56) < 0.002) | (np.abs(z - 0.665) < 0.002) | (np.abs(z - 0.71) < 0.002))))
    seat = (Q[:, 1] > 0.02) & (np.abs(np.abs(Q[:, 0]) - 0.07) < 0.04) & (z > 0.86) & (z < 0.935)
    sedge = (Q[:, 1] > 0.02) & ((np.abs(np.abs(np.abs(Q[:, 0]) - 0.07) - 0.04) < 0.002) & (z > 0.86) & (z < 0.935) |
                                (np.abs(np.abs(Q[:, 0]) - 0.07) < 0.04) & (np.abs(z - 0.86) < 0.002))
    sub = col[mask]
    sub = np.where((pocket | seat)[:, None], sub * 1.18, sub)
    sub = np.where(flap[:, None], sub * 1.12, sub)
    sub = np.where(wb[:, None], sub * 1.1, sub)
    lines = np.maximum(seam, np.maximum(pedge, sedge).astype(np.float32))
    sub = blend(sub, [0.012, 0.012, 0.014], lines * 0.9)
    # Stitches beside each seam: lighter dashes.
    st = np.zeros(len(Q), np.float32)
    for target in (90, -90):
        st = np.maximum(st, ((np.abs(np.abs(az - target) - 2.6) < 0.5) & legpart).astype(np.float32))
    dash = (np.sin(z * 900) > 0.2).astype(np.float32)
    sub = blend(sub, [0.12, 0.115, 0.13], st * dash * 0.6)
    col[mask] = sub
    Hs = H[mask]
    Hs = Hs - lines * 0.6 + (pocket | seat) * 0.25 + flap * 0.1
    H[mask] = Hs
    # ---- pink prints --------------------------------------------------------------------------
    rng = np.random.default_rng(17)
    full = np.zeros(sh, np.float32)
    # Petals falling down the left thigh's front.
    for k in range(16):
        zc = rng.uniform(0.6, 0.86)
        azc = rng.uniform(-35, 25)
        p = point_on_leg(tree, Lc, "Left", zc, azc)
        if p is None:
            continue
        cc, nn = surface_normal_at(tree, p)
        sz = rng.uniform(0.006, 0.012) * (1.3 if k < 3 else 1.0)
        pet, mid, line = flower(pos, nrm, mask, cc, nn, sz, rng.uniform(0, 6), petals=5 if k < 6 else 1)
        col = blend(col, PINK * rng.uniform(0.75, 1.0), pet * 0.9)
        col = blend(col, PINK_DEEP, line * pet * 0.5)
    # A branch round the right shin with blossoms.
    pts = [point_on_leg(tree, Lc, "Right", z_, a_) for z_, a_ in ((0.42, -60), (0.36, -20), (0.3, 20), (0.25, 60), (0.21, 100))]
    pts = np.array([p for p in pts if p is not None])
    if len(pts) >= 3:
        path = D.G.catmull(pts, 50)
        L, _, _ = D.G.nearest(tree, path, 0.1)
        ink = stroke(pos, mask, L, 0.0035, 0.0012, soft=0.0008)
        col = blend(col, [0.16, 0.05, 0.1], ink * 0.9)
        for k in (0.1, 0.35, 0.6, 0.85):
            cc, nn = surface_normal_at(tree, L[int(k * (len(L) - 1))])
            pet, mid, line = flower(pos, nrm, mask, cc, nn, 0.014, rng.uniform(0, 6))
            col = blend(col, PINK, pet * 0.9)
            col = blend(col, [0.98, 0.82, 0.9], mid * 0.6)
    # 桜 on the left shin's front, brushed (distressed edges).
    glyph = glyph_mask("桜", 512)
    cz, h = 0.335, 0.115
    ctr = point_on_leg(tree, Lc, "Left", cz, -8)
    if ctr is not None:
        front = mask & (pos[..., 1] < ctr[1] + 0.03) & (pos[..., 0] > 0.0) & (nrm[..., 1] < -0.2)
        gx = ((pos[..., 0] - ctr[0]) / h + 0.5) * 511
        gy = ((ctr[2] - pos[..., 2]) / h + 0.5) * 511
        inside = front & (gx >= 0) & (gx < 511) & (gy >= 0) & (gy < 511)
        g = np.zeros(sh, np.float32)
        g[inside] = glyph[gy[inside].astype(int), gx[inside].astype(int)]
        dist = rng_noise(sh, 6, 23)
        g = g * smooth01((dist - 0.12) * 3)
        col = blend(col, PINK * 0.95, g * 0.95)
        H = H + g * 0.25
    col = dilate(col, mask)
    nm = height_to_normal(dilate(H.astype(np.float32), mask), 2.2)
    rough = np.full(sh, 0.9, np.float32)
    return col, nm, rough


def point_on_leg(tree, Lc, side, z, az_deg):
    """The trousers' surface on a leg at height z, azimuth (0 front, +90 outer)."""
    hip, knee, ank = Lc[side + "UpLeg"], Lc[side + "Leg"], Lc[side + "Foot"]
    a, b = (hip, knee) if z > knee[2] else (knee, ank)
    t = (z - a[2]) / (b[2] - a[2])
    c = a + (b - a) * t
    sg = 1 if side == "Left" else -1
    ang = math.radians(az_deg)
    d = np.array([math.sin(ang) * sg, -math.cos(ang), 0.0])
    loc, _ = D.G.cast(tree, c, d, 0.4)
    return loc


def glyph_mask(ch, size):
    im = Image.new("L", (size, size), 0)
    dr = ImageDraw.Draw(im)
    f = ImageFont.truetype(FONT, int(size * 0.9), index=0)
    bb = dr.textbbox((0, 0), ch, font=f)
    w, h = bb[2] - bb[0], bb[3] - bb[1]
    dr.text(((size - w) / 2 - bb[0], (size - h) / 2 - bb[1]), ch, font=f, fill=255)
    im = im.filter(ImageFilter.GaussianBlur(1.5))
    return np.asarray(im).astype(np.float32) / 255


def paint_ponytail(shape):
    """Strands along the tail (v), near black with brown lights and pink streaks that brighten
    toward the tip."""
    h, w = shape
    v, u = np.mgrid[0:h, 0:w].astype(np.float32)
    u /= w
    v /= h
    r = np.random.default_rng(8)
    n = np.zeros(shape, np.float32)
    for f, amp in ((23, 0.4), (41, 0.3), (77, 0.25), (130, 0.2)):
        n += amp * np.sin(2 * np.pi * (u * f + 0.4 * np.sin(v * 9 + r.uniform(0, 6)) * f / 60) + r.uniform(0, 6))
    n = 0.5 + 0.5 * np.tanh(n * 1.5)
    dark = np.array([0.026, 0.019, 0.018], np.float32)
    light = np.array([0.11, 0.075, 0.062], np.float32)
    col = dark + (light - dark) * n[..., None]
    for c0, wd in ((0.13, 0.045), (0.57, 0.035), (0.8, 0.02)):
        d = np.abs(((u - c0 + 0.5) % 1.0) - 0.5)
        k = smooth01((wd - d) / (wd * 0.5)) * (0.45 + 0.55 * v) * (0.6 + 0.4 * n)
        col = col * (1 - k[..., None]) + (PINK * (0.7 + 0.4 * n[..., None])) * k[..., None]
    H = n * 0.8
    return col, height_to_normal(H, 3.0), np.full(shape, 0.45, np.float32)


def paint_eye(path, size):
    """Anna's grey iris to a warm brown (the concept), the limbal ring darker."""
    col = load(path, size)
    yy, xx = np.indices((size, size)).astype(np.float32)
    r = np.hypot(xx / size - 0.5, yy / size - 0.5)
    iris = smooth01((0.112 - r) / 0.012)
    L = col.mean(-1, keepdims=True)
    brown = np.array([0.42, 0.24, 0.12], np.float32) * (0.35 + 1.3 * L)
    ring = np.exp(-((r - 0.106) / 0.008) ** 2)
    out = col * (1 - iris[..., None]) + brown * iris[..., None]
    out = out * (1 - 0.5 * ring[..., None])
    return np.clip(out, 0, 1)




# ---- the atlas -----------------------------------------------------------------------------------

GEAR = {
    "gear-black": ("belt", "harness", "legstrap", "pouch", "thighband"),
    "gear-pink": ("dropstrap", "scrunchie"),
    "gear-hard": ("buckle", "chain", "tag"),
    "gear-pad": ("holster", "grip", "kneepad", "lash"),
}


def smart_uv(o, margin=0.012):
    import bpy
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")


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


def head_lids(skin, part, J):
    """Upper and lower lid margins per eye: boundary edges of the head's faces round the eye."""
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(skin.data)
    bm.faces.ensure_lookup_table()
    P = S.verts(skin)
    out = {}
    for key, side in (("L", 1), ("R", -1)):
        ec = J[f"CC_Base_{key}_Eye"]
        pts = []
        for e in bm.edges:
            lf = e.link_faces
            if len(lf) == 1 and part[lf[0].index] == "head":
                for v in e.verts:
                    if np.linalg.norm(P[v.index] - ec) < 0.022:
                        pts.append(P[v.index])
        pts = np.unique(np.round(np.array(pts), 6), axis=0) if pts else np.zeros((0, 3))
        up = pts[pts[:, 2] >= ec[2] - 0.0015]
        lo = pts[pts[:, 2] < ec[2] - 0.0015]
        out[key] = (ec, up[np.argsort(up[:, 0] * side)], lo[np.argsort(lo[:, 0] * side)])
    bm.free()
    return out


def soft(pos, mask, centre, r):
    d = np.linalg.norm(pos - centre, axis=-1)
    return (np.exp(-(d / r) ** 2) * mask).astype(np.float32)


def paint_face2(col, pos, nrm, mask, lids, tree):
    """Glam makeup (owner: more attractive, as the concept): smoothed skin, blush, contour and
    highlight, a smoky plum-brown eye with a sharp winged liner, defined arched brows, full
    mauve-rose lips with liner (glossy: see `lips` in build), the pink sakura on her right
    cheekbone. Returns (colour, lip coverage)."""
    from scipy import ndimage
    out = col.copy()
    front = mask & (nrm[..., 1] < 0.25)
    face = front & (np.abs(pos[..., 0]) < 0.075) & (pos[..., 2] > 1.44) & (pos[..., 2] < 1.62)
    # Smooth skin: a soft blur over the face (freckles and blemishes gone, the shape kept).
    blur = np.stack([ndimage.gaussian_filter(out[..., c], 2.4) for c in range(3)], -1)
    fw = ndimage.gaussian_filter(face.astype(np.float32), 6) * 0.6
    out = out * (1 - fw[..., None]) + blur * fw[..., None]
    eL, eR = lids["L"][0], lids["R"][0]
    for side, ec in ((1, eL), (-1, eR)):
        out = blend(out, [0.82, 0.42, 0.42], soft(pos, front, ec + np.array([0.016 * side, -0.016, -0.03]), 0.017) * 0.2)
        out = blend(out, [0.36, 0.22, 0.18], soft(pos, front, ec + np.array([0.034 * side, 0.002, -0.048]), 0.014) * 0.16)
        out = blend(out, [1.0, 0.88, 0.8], soft(pos, front, ec + np.array([0.013 * side, -0.016, -0.013]), 0.008) * 0.14)
    out = blend(out, [1.0, 0.88, 0.8], soft(pos, front, (eL + eR) / 2 + np.array([0, -0.03, -0.02]), 0.006) * 0.12)
    for key, side in (("L", 1), ("R", -1)):
        ec, up, lo = lids[key]
        if len(up) >= 3:
            outer = up[-1]
            wing = outer + np.array([0.012 * side, -0.0015, 0.0062])
            # Smoky lid: deep plum-brown at the lash line fading up to the crease and out.
            lid = up + np.array([0, -0.0012, 0.0035])
            cov = stroke(pos, front, lid, 0.0045, 0.0065, soft=0.005)
            out = blend(out, [0.17, 0.08, 0.1], cov * 0.55)
            cov = stroke(pos, front, np.vstack([up, wing]), 0.0013, 0.0024, soft=0.0005)
            cov = np.maximum(cov, stroke(pos, front, np.array([outer, wing]), 0.0021, 0.0003, soft=0.0004))
            out = blend(out, [0.02, 0.015, 0.018], cov)
        if len(lo) >= 3:
            cov = stroke(pos, front, lo, 0.0008, 0.0014, soft=0.0008)
            out = blend(out, [0.09, 0.05, 0.06], cov * 0.6)
        brow = np.array([ec + np.array([-0.016 * side, -0.02, 0.0155]), ec + np.array([-0.003 * side, -0.022, 0.0205]),
                         ec + np.array([0.011 * side, -0.02, 0.0225]), ec + np.array([0.023 * side, -0.013, 0.0175])])
        for i in range(len(brow)):
            brow[i], _ = surface_normal_at(tree, brow[i])
        brow = D.G.catmull(brow, 24)
        cov = stroke(pos, front, brow, 0.0028, 0.0008, soft=0.0011)
        hairs = 0.8 + 0.2 * np.sin(pos[..., 0] * 2600 + pos[..., 2] * 900)
        out = blend(out, [0.07, 0.045, 0.035], cov * 0.8 * hairs)
    # Lips: by colour in the mouth region (Anna's lips), full mauve-rose, liner at the edge.
    # Lips: where Anna's own texture is redder than her skin round the mouth.
    mouth = front & (np.abs(pos[..., 0]) < 0.03) & (pos[..., 2] > 1.484) & (pos[..., 2] < 1.524)
    ratio = col[..., 0] / np.maximum(col[..., 1], 0.02)
    skin_ratio = np.median(ratio[mouth]) if mouth.any() else 1.4
    red = np.clip((ratio - skin_ratio - 0.06) / 0.12, 0, 1) * mouth
    red = ndimage.gaussian_filter(red.astype(np.float32), 1.2)
    edge = np.clip(red * (1 - red) * 4, 0, 1)
    out = blend(out, [0.64, 0.27, 0.33], np.clip(red * 1.3, 0, 1) * 0.85)
    out = blend(out, [0.42, 0.15, 0.2], edge * 0.4)
    ec = lids["R"][0]
    ctr, n = surface_normal_at(tree, ec + np.array([-0.016, -0.03, -0.027]))
    for c, sz, rot in ((ctr, 0.0115, 0.3), (ctr + np.array([-0.014, 0.005, 0.012]), 0.0045, 1.2),
                       (ctr + np.array([-0.005, 0.0, -0.017]), 0.0036, 2.1)):
        cc, nn = surface_normal_at(tree, c)
        pet, mid, line = flower(pos, nrm, front, cc, nn, sz, rot)
        out = blend(out, PINK * 0.95, pet * 0.88)
        out = blend(out, PINK_DEEP * 0.8, np.clip(line * pet * 0.7 + mid * 0.8, 0, 1))
    return out, np.clip(red * 1.3, 0, 1)


def build(objs, boot, Lc, J, base_pt, top_field, fast=False):
    """Paint every cell, move every part's UVs into its cell; the atlas material."""
    import bpy
    A = T.Atlas("sakura_rogue", {"cells": CELLS})
    skin = objs["skin"]
    tree = D.G.bvh(skin)
    part = D.part_of_faces(skin)
    imgs = {m.name.replace("part-", ""): (m.get("image", ""), m.get("normal_image", "")) for m in skin.data.materials}
    lids = head_lids(skin, part, J)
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
            col = tan(load(img, size))
            rough = np.full((size, size), 0.52, np.float32)
            if name == "head":
                col, h = paint_hair(col, pos, nrm, mask, base_pt)
                col, lipc = paint_face2(col, pos, nrm, mask, lids, tree)
                hm = np.zeros((size, size), np.float32)
                hm[mask] = h
                rough = rough * (1 - hm) + 0.68 * hm
                rough = rough * (1 - lipc) + 0.26 * lipc  # glossy lips
                hair_h = dilate(col.mean(-1) * hm, mask)
            if name in ("arm", "body"):
                col = paint_tattoos(col, pos, nrm, mask, tree, prims)
            if name == "arm":
                col, gm = paint_gloves(col, pos, nrm, mask, J)
                rough = rough * (1 - gm) + 0.6 * gm
        col = dilate(col, mask)
        normal = load(nimg, size // 2) if nimg else flat_normal(size // 2)
        # Outside the islands Anna's normal maps are magenta: fill from inside (mips and
        # filtering read across island edges: a dark seam at the throat otherwise).
        m2 = mask.reshape(size // 2, 2, size // 2, 2).all(axis=(1, 3))
        normal = dilate(normal, m2)
        if name == "head":  # the strands' grooves where the hair is
            hs = np.asarray(Image.fromarray((np.clip(hair_h, 0, 1) * 255).astype(np.uint8)).resize((size // 2, size // 2), Image.BILINEAR)).astype(np.float32) / 255
            hmk = np.asarray(Image.fromarray((hm * 255).astype(np.uint8)).resize((size // 2, size // 2), Image.BILINEAR)).astype(np.float32)[..., None] / 255
            normal = normal * (1 - hmk) + height_to_normal(hs * 9, 3.5) * hmk
        A.paste(name, color=col, normal=normal, rough=dilate(rough, mask))
        uv_into(skin, name, fm)
    # Garments.
    top = objs["top"]
    smart_uv(top)
    pos, nrm, mask = raster(top, 1024 // k)
    col, nm, rough = paint_top(pos, nrm, mask, top_field, D.G.bvh(top))
    A.paste("top", color=col, normal=nm, rough=rough)
    uv_into(top, "top")
    pants = objs["trousers"]
    smart_uv(pants, 0.006)
    pos, nrm, mask = raster(pants, 2048 // k)
    col, nm, rough = paint_trousers(pos, nrm, mask, Lc, D.G.bvh(pants))
    A.paste("trousers", color=col, normal=nm, rough=rough)
    uv_into(pants, "trousers")
    col, nm, rough = paint_ponytail((1024, 512))
    A.paste("hair", color=col, normal=nm, rough=rough)
    uv_into(objs["ponytail"], "hair")
    for key in ("lock-L", "lock-R"):  # the locks take the cell's darker strip (no pink)
        if key in objs:
            o = objs[key]
            uv = o.data.uv_layers.active.data
            a = np.empty(len(uv) * 2)
            uv.foreach_get("uv", a)
            a = a.reshape(-1, 2)
            a[:, 0] = 0.28 + a[:, 0] * 0.2
            uv.foreach_set("uv", a.ravel())
            uv_into(o, "hair")
    # Boots (the shared source boot; each rig's copies inherit its UVs).
    col, nm, rough, metal = paint_boot(512)
    A.paste("boots", color=col, normal=nm, rough=rough, metal=metal)
    uv_into(boot, "boots")
    # Bracers and arm bands: leather with strap, buckle, pink stitching (their own cell).
    col, nm, rough, metal = paint_band((128, 256))
    A.paste("band", color=col, normal=nm, rough=rough, metal=metal)
    for key, o in objs.items():
        if key.startswith(("bracer", "armband")):
            uv_into(o, "band")
    # Gear: small tileable cells.
    gear_cells(A)
    for key, o in objs.items():
        cell = next((c for c, names in GEAR.items() if any(key.startswith(n) for n in names)), None)
        if cell:
            smart_uv(o)
            uv_into(o, cell)
    A.done = set(CELLS)
    mat = A.material()
    for o in list(objs.values()) + [boot]:
        o.data.materials.clear()
        o.data.materials.append(mat)
    return mat


def gear_cells(A):
    s = 256
    yy, xx = np.indices((s, s)).astype(np.float32)
    weave = 0.5 + 0.5 * np.sin(xx * 1.6) * np.sin(yy * 0.55)
    rib = 0.5 + 0.5 * np.sin(yy * 0.8)
    black = np.array([0.04, 0.04, 0.046]) * (0.75 + 0.5 * weave[..., None])
    A.paste("gear-black", color=black, normal=height_to_normal(weave * 0.6, 2.0), rough=0.85)
    pink = PINK * (0.8 + 0.3 * weave[..., None])
    A.paste("gear-pink", color=pink, normal=height_to_normal(weave * 0.6, 2.0), rough=0.8)
    metal = np.array([0.32, 0.32, 0.34]) * (0.85 + 0.25 * rng_noise((s, s), 8, 3)[..., None])
    A.paste("gear-hard", color=metal, normal=flat_normal(s), rough=0.38, metal=0.75)
    pad = np.array([0.045, 0.045, 0.05]) * (0.85 + 0.25 * rng_noise((s, s), 4, 6)[..., None])
    A.paste("gear-pad", color=pad, normal=height_to_normal(rng_noise((s, s), 3, 7) * 0.5, 2.0), rough=0.6)


def paint_boot(size, rings=17):
    """The combat boot's leather in its own UVs (u round from the heel, 0.5 at the front; v up
    the rings): black grained leather, a glossier toe cap and heel counter with stitching, pink
    laces crossing up the front over a dark tongue with silver eyelets, a pink pull tab at the
    back, the lug sole's rubber."""
    h = w = size
    v, u = np.mgrid[0:h, 0:w].astype(np.float32)
    v = 1 - (v + 0.5) / h
    u = (u + 0.5) / w
    ring = v * (rings - 1)
    grain = rng_noise((h, w), 3, 31) * 0.6 + rng_noise((h, w), 12, 32) * 0.4
    col = np.array([0.036, 0.035, 0.04], np.float32) * (0.8 + 0.4 * grain[..., None])
    H = grain * 0.15
    rough = np.full((h, w), 0.5, np.float32)
    fu = np.abs(u - 0.5)  # 0 at the front, 0.5 at the heel
    # Sole (rings 0-2): rubber with lugs; the welt (ring 3) a stitched band.
    sole = ring < 2.0
    lug = (np.sin(ring * np.pi * 6) > 0.1) & sole
    col = np.where(sole[..., None], np.array([0.03, 0.03, 0.032]) * (0.9 + 0.3 * lug[..., None]), col)
    H = np.where(sole, lug * 0.8, H)
    rough = np.where(sole, 0.85, rough)
    welt = (ring >= 2.0) & (ring < 3.0)
    stitch = welt & (np.abs(ring - 2.5) < 0.08) & (np.sin(u * 900) > 0)
    col = np.where(welt[..., None], col * 0.8, col)
    # Toe cap (rings 3-5.6 at the front) and heel counter (rings 3-6 at the back): glossier.
    cap = (ring >= 3) & (ring < 5.6) & (fu < 0.2)
    heel = (ring >= 3) & (ring < 6.2) & (fu > 0.36)
    col = np.where((cap | heel)[..., None], col * 1.15, col)
    rough = np.where(cap | heel, 0.36, rough)
    edge = ((np.abs(ring - 5.6) < 0.06) & (fu < 0.2)) | ((np.abs(fu - 0.2) < 0.003) & (ring >= 3) & (ring < 5.6)) | \
           ((np.abs(ring - 6.2) < 0.06) & (fu > 0.36)) | ((np.abs(fu - 0.36) < 0.003) & (ring >= 3) & (ring < 6.2))
    stitch |= edge & (np.sin((u + v) * 700) > 0)
    H = np.where(edge, H - 0.4, H)
    # Laces: the front from the instep (ring 4.6) to the collar (ring 12).
    lw = 0.06
    s = (u - 0.5) / lw
    lacing = (np.abs(s) < 1.25) & (ring > 4.6) & (ring < 12.0)
    col = np.where(lacing[..., None], np.array([0.022, 0.022, 0.026]), col)  # the tongue
    pitch = 0.75
    t = ((ring - 4.6) / pitch) % 1.0
    l1 = np.abs(s - (2 * t - 1))
    l2 = np.abs(s + (2 * t - 1))
    lace = lacing & (np.abs(s) < 1.0) & ((l1 < 0.16) | (l2 < 0.16))
    col = np.where(lace[..., None], PINK * (0.85 + 0.15 * np.sin(ring * 40)[..., None]), col)
    H = np.where(lace, 1.0, H)
    eyelet = lacing & (np.abs(np.abs(s) - 1.12) < 0.1) & (np.abs(t - 0.0) < 0.12)
    col = np.where(eyelet[..., None], np.array([0.55, 0.55, 0.58]), col)
    # Pull tab at the back of the collar; the collar padded (ring 12-13).
    tab = (fu > 0.47) & (ring > 10.6) & (ring < 12.6)
    col = np.where(tab[..., None], PINK * 0.9, col)
    collar = (ring >= 12) & (ring < 13)
    col = np.where(collar[..., None], col * 0.85, col)
    col = np.where(stitch[..., None], np.array([0.16, 0.16, 0.17]), col)
    metal = eyelet.astype(np.float32) * 0.8
    return np.clip(col, 0, 1).astype(np.float32), height_to_normal(H.astype(np.float32), 2.5), rough, metal


def paint_band(shape):
    """A closed band's UVs (u round, v across: the outer face is v 0..0.5, the inner 0.5..1):
    black leather, a darker strap across it with a silver buckle on the outer side, pink
    stitching along both edges and a pink panel by the buckle; dark inside."""
    h, w = shape
    v, u = np.mgrid[0:h, 0:w].astype(np.float32)
    v = 1 - (v + 0.5) / h
    u = (u + 0.5) / w
    grain = rng_noise((h, w), 3, 41)
    col = np.array([0.038, 0.036, 0.042], np.float32) * (0.8 + 0.4 * grain[..., None])
    H = grain * 0.2
    rough = np.full((h, w), 0.55, np.float32)
    metal = np.zeros((h, w), np.float32)
    outer = v < 0.5
    a = v / 0.5  # 0..1 across the outer face
    strap = outer & (np.abs(a - 0.5) < 0.16)
    col = np.where(strap[..., None], col * 0.7, col)
    H = np.where(strap, H + 0.5, H)
    buckle = strap & (np.abs(u - 0.25) < 0.035) & (np.abs(a - 0.5) < 0.2)
    ring = buckle & ~((np.abs(u - 0.25) < 0.02) & (np.abs(a - 0.5) < 0.1))
    col = np.where(ring[..., None], np.array([0.6, 0.6, 0.62]), col)
    metal = np.where(ring, 0.85, metal)
    rough = np.where(ring, 0.3, rough)
    panel = outer & (np.abs(u - 0.32) < 0.04) & (np.abs(a - 0.5) > 0.2)
    col = np.where(panel[..., None], PINK * 0.85, col)
    stitch = outer & ((np.abs(a - 0.1) < 0.03) | (np.abs(a - 0.9) < 0.03)) & (np.sin(u * 300) > 0)
    col = np.where(stitch[..., None], PINK * 0.9, col)
    col = np.where(outer[..., None], col, col * 0.6)
    return np.clip(col, 0, 1).astype(np.float32), height_to_normal(H.astype(np.float32), 2.0), rough, metal


def forearm_texture(skin_rgb, w=1024, h=512, seed=12):
    """The first-person bare forearm (fitted-rifle-hands.ts UVs: u round the arm, 0.5 toward the
    camera; v from the wrist, 0, to the elbow, 1): her skin (the atlas's own tone) and the bracer
    as in third person, from the wrist to past mid-forearm: black leather, a darker strap with a
    silver buckle toward the camera, pink stitching along both edges and a pink panel."""
    u = np.linspace(0, 1, w, dtype=np.float32)[None, :].repeat(h, 0)
    v = np.linspace(1, 0, h, dtype=np.float32)[:, None].repeat(w, 1)
    side = np.abs(u - 0.5) * 2
    n1 = rng_noise((h, w), 30, seed)
    n2 = rng_noise((h, w), 6, seed + 1)
    skin = np.asarray(skin_rgb, np.float32)[None, None] * (0.94 + 0.08 * n1[..., None] + 0.04 * n2[..., None])
    skin = skin * (1 - 0.18 * side[..., None] ** 1.5)
    col = skin
    top = 0.58  # the bracer's upper edge (third person: 42-93 % of the forearm from the elbow)
    br = v < top
    a = np.clip(v / top, 0, 1)
    grain = rng_noise((h, w), 3, seed + 2)
    leather = np.array([0.04, 0.038, 0.044], np.float32) * (0.8 + 0.4 * grain[..., None])
    strap = br & (np.abs(a - 0.5) < 0.16)
    leather = np.where(strap[..., None], leather * 0.7, leather)
    buckle = strap & (np.abs(u - 0.5) < 0.05) & ~((np.abs(u - 0.5) < 0.03) & (np.abs(a - 0.5) < 0.08))
    leather = np.where(buckle[..., None], np.array([0.6, 0.6, 0.62]), leather)
    panel = br & (np.abs(u - 0.62) < 0.035) & (np.abs(a - 0.5) > 0.2)
    leather = np.where(panel[..., None], PINK * 0.85, leather)
    stitch = br & ((np.abs(a - 0.1) < 0.025) | (np.abs(a - 0.9) < 0.025)) & (np.sin(u * 420) > 0)
    leather = np.where(stitch[..., None], PINK * 0.9, leather)
    col = np.where(br[..., None], leather, col)
    # A soft shadow on the skin under the bracer's edge.
    sh = np.clip((v - top) / 0.03, 0, 1)
    col = np.where(br[..., None], col, col * (0.75 + 0.25 * sh[..., None]))
    return Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8))
