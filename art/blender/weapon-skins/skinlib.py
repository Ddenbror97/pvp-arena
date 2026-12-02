"""Weapon skins (2026-12-01): shared helpers for the skin bakers (bake_ak47.py, bake_m4a1.py)."""
import numpy as np
from PIL import Image

import gunmesh

MM = 0.001


class Side:
    """Maps preview_profile.py side-view pixels to model (z, y)."""

    def __init__(self, parts):
        allp = np.concatenate([p.pos for p in parts])
        self.lo, self.hi = allp.min(0), allp.max(0)
        self.S = 1400 / (self.hi[2] - self.lo[2])
        self.Hh = int((self.hi[1] - self.lo[1]) * self.S) + 100

    def zy(self, pts):
        pts = np.asarray(pts, np.float64)
        z = self.lo[2] + (pts[:, 0] - 50) / self.S
        y = self.lo[1] + (self.Hh - 50 - pts[:, 1]) / self.S
        return np.c_[z, y]



# ---------------------------------------------------------------- helpers
def seg_dist(p, pts, closed):
    """Distance from points p (N,2) to a polyline; also the arc-length parameter (0..1)."""
    pts = np.asarray(pts, np.float64)
    if closed:
        pts = np.r_[pts, pts[:1]]
    best = np.full(len(p), np.inf)
    arc = np.zeros(len(p))
    seglen = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    cum = np.r_[0, np.cumsum(seglen)]
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        ab = b - a
        t = np.clip(((p - a) @ ab) / max(ab @ ab, 1e-18), 0, 1)
        d = np.linalg.norm(p - (a + t[:, None] * ab), axis=1)
        m = d < best
        best[m] = d[m]
        arc[m] = (cum[i] + t[m] * seglen[i]) / cum[-1]
    return best, arc


def offset_curve(pts, off):
    """Offset a polyline to its right-hand side (towards the back of the magazine) by off."""
    pts = np.asarray(pts, np.float64)
    tang = np.gradient(pts, axis=0)
    tang /= np.linalg.norm(tang, axis=1, keepdims=True)
    nrm = np.c_[tang[:, 1], -tang[:, 0]]
    if nrm[0, 0] < 0:
        nrm = -nrm
    return pts + nrm * off


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def sample(img, u, v):
    """Bilinear, wrapping sample of img (H,W[,C]) at texture coords u, v (in tiles)."""
    H, W = img.shape[:2]
    x = np.mod(u, 1.0) * W - 0.5
    y = np.mod(v, 1.0) * H - 0.5
    x0, y0 = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
    fx, fy = x - x0, y - y0
    x0, y0 = x0 % W, y0 % H
    x1, y1 = (x0 + 1) % W, (y0 + 1) % H
    if img.ndim == 3:
        fx, fy = fx[:, None], fy[:, None]
    return (img[y0, x0] * (1 - fx) * (1 - fy) + img[y0, x1] * fx * (1 - fy)
            + img[y1, x0] * (1 - fx) * fy + img[y1, x1] * fx * fy)


def triplanar(img, P, N, tile, angle=45.0):
    """Hard-switched triplanar projection with a thin blend; patterns rotated by angle."""
    th = np.deg2rad(angle)
    c, s = np.cos(th), np.sin(th)
    an = np.abs(N)
    out = 0
    wsum = 0
    for ax, (i, j) in enumerate([(2, 1), (2, 0), (0, 1)]):
        a, b = P[:, i] / tile, P[:, j] / tile
        u, v = c * a - s * b, s * a + c * b
        w = np.clip((an[:, ax] - an.max(1) + 0.08) / 0.08, 0, 1) ** 2
        val = sample(img, u + 0.37 * ax, v + 0.61 * ax)
        out = out + (val * (w[:, None] if val.ndim == 2 else w))
        wsum = wsum + w
    wsum = np.maximum(wsum, 1e-6)
    return out / (wsum[:, None] if np.ndim(out) == 2 else wsum)


def hash_noise(P, scale, seed=0):
    """Cheap smooth value noise in 3D (trilinear over a hashed lattice)."""
    q = P / scale + seed * 17.13
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)

    def h(dx, dy, dz):
        n = (i[:, 0] + dx) * 73856093 ^ (i[:, 1] + dy) * 19349663 ^ (i[:, 2] + dz) * 83492791
        n = (n ^ (n >> 13)) * 1274126177
        return ((n ^ (n >> 16)) & 0xFFFF) / 65535.0

    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * \
                    (f[:, 2] if dz else 1 - f[:, 2])
                out = out + w * h(dx, dy, dz)
    return out


def edge_curvature(g, size):
    """|grad normal| per metre, within an island (0 across island borders)."""
    nor, part, tex = g["nor"], g["part"], g["texel"]
    c = np.zeros(part.shape, np.float32)
    for ax in (0, 1):
        a = np.roll(nor, -1, axis=ax)
        pa = np.roll(part, -1, axis=ax)
        same = (pa == part) & (part >= 0)
        d = np.linalg.norm(a - nor, axis=-1) / np.maximum(tex, 1e-6)
        c = np.maximum(c, np.where(same, d, 0))
    return c


def write(out, size, g, idx, base, rough, metal, height, strip, phase, accent, texel):
    cov = g["part"] >= 0

    def canvas(vals, ch):
        img = np.zeros((size, size, ch), np.float32)
        img[idx] = vals.reshape(len(vals), ch)
        return gunmesh.dilate(img, cov, 12)

    H = canvas(height, 1)[..., 0]
    # tangent-space normal from the height field: T = dP/du (image x), B = dP/dv (image y, down)
    tl = np.maximum(np.linalg.norm(g["tan"], axis=-1), 1e-9) / size   # metres per texel along u
    bl = np.maximum(np.linalg.norm(g["bit"], axis=-1), 1e-9) / size
    tl = gunmesh.dilate(tl[..., None], cov, 12)[..., 0]
    bl = gunmesh.dilate(bl[..., None], cov, 12)[..., 0]
    dhdx = (np.roll(H, -1, 1) - np.roll(H, 1, 1)) / (2 * np.maximum(tl, 1e-6))
    dhdy = (np.roll(H, -1, 0) - np.roll(H, 1, 0)) / (2 * np.maximum(bl, 1e-6))
    nz = np.ones_like(H)
    nv = np.stack([-dhdx, -dhdy, nz], -1)
    nv /= np.linalg.norm(nv, axis=-1, keepdims=True)
    # correct handedness when the island is mirrored (B on the other side of T x N)
    T, B, Nn = g["tan"], g["bit"], g["nor"]
    flip = np.sign(np.sum(np.cross(T, B) * Nn, -1))
    flip = gunmesh.dilate(np.where(flip == 0, 1, flip)[..., None].astype(np.float32), cov, 12)[..., 0]
    nv[..., 1] *= np.where(flip < 0, -1, 1)

    col = canvas(base, 3)
    srgb = np.where(col <= 0.0031308, col * 12.92, 1.055 * np.power(np.maximum(col, 0), 1 / 2.4) - 0.055)
    R = canvas(rough, 1)[..., 0]
    M = canvas(metal, 1)[..., 0]
    nrm = np.stack([nv[..., 0] * 0.5 + 0.5, nv[..., 1] * 0.5 + 0.5, R, M], -1)
    mask = np.stack([canvas(strip, 1)[..., 0], canvas(phase, 1)[..., 0], canvas(accent, 1)[..., 0]], -1)

    def u8(a):
        return (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)

    Image.fromarray(u8(srgb)).save(f"{out}-color.webp", quality=90, method=6)
    Image.fromarray(u8(nrm), "RGBA").save(f"{out}-nrm.webp", quality=92, method=6, alpha_quality=95)
    Image.fromarray(u8(mask)).save(f"{out}-mask.webp", lossless=True, method=6)
    np.savez_compressed(f"{out}-linear.npz", color=col.astype(np.float16), nrm=nrm.astype(np.float16),
                        mask=mask.astype(np.float16))


def fbm(P, scale, octaves, seed):
    out = 0.0
    amp = 0.5
    tot = 0.0
    for o in range(octaves):
        out = out + amp * hash_noise(P, scale / (2.03 ** o), seed + o * 7)
        tot += amp
        amp *= 0.5
    return out / tot


def ramp(t, stops):
    t = np.clip(t, 0, 1)
    xs = np.array([s[0] for s in stops])
    cs = np.array([s[1] for s in stops])
    return np.stack([np.interp(t, xs, cs[:, c]) for c in range(3)], -1)


def nebula_field(P):
    """Domain-warped nebula in model space: (t in 0..1 for a colour ramp, glow 0..1, warp vector)."""
    warp = np.stack([fbm(P, 0.05, 3, s) for s in (11, 23, 37)], -1) - 0.5
    Q = P + warp * 0.05
    dens = smoothstep(0.36, 0.74, fbm(Q, 0.07, 5, 3))
    lanes = smoothstep(0.42, 0.62, fbm(Q * [1, 1, 0.6], 0.025, 4, 51))
    hot = smoothstep(0.62, 0.85, fbm(Q, 0.03, 4, 77)) * dens
    t = dens * (0.55 + 0.45 * lanes) * 0.86 + hot * 0.25
    glow = np.clip(t * 1.2 - 0.25, 0, 1)
    return t, glow, warp


def spiral(zz, yy, centre, tilt_deg=32.0, squash=1.55, arm_r=0.04, core_r=0.009, P=None):
    """Two-armed log spiral galaxy in a side plane (z, y); brightness 0..~1.4."""
    dz, dy = zz - centre[0], yy - centre[1]
    th = np.deg2rad(tilt_deg)
    a, b = np.cos(th) * dz - np.sin(th) * dy, (np.sin(th) * dz + np.cos(th) * dy) * squash
    r = np.hypot(a, b)
    ang = np.arctan2(b, a)
    arms = (0.5 + 0.5 * np.cos(2 * (ang - np.log(np.maximum(r, 1e-4) / 0.004) * 2.4))) ** 3
    tex = 1.0 if P is None else (0.6 + 0.6 * fbm(P, 0.01, 3, 91))
    return arms * np.exp(-r / arm_r) * tex + np.exp(-(r / core_r) ** 2) * 1.4, r


def stars(P, texel, cell=0.0026, density=0.07, size=1.0):
    """One jittered star per cell (never crossing the cell, so no neighbour search); 0..1."""
    ci = np.floor(P / cell)
    hsh = (ci[:, 0].astype(np.int64) * 73856093) ^ (ci[:, 1].astype(np.int64) * 19349663) ^ \
          (ci[:, 2].astype(np.int64) * 83492791)

    def rnd(k):
        return (((hsh * (k * 2654435761 + 1)) >> 7) & 0xFFFF) / 65535.0

    centre = (ci + 0.3 + 0.4 * np.stack([rnd(1), rnd(2), rnd(3)], -1)) * cell
    lit = rnd(4) < density
    mag_s = rnd(5) ** 6
    rad = (0.35 + 0.75 * mag_s) * MM * size
    d = np.linalg.norm(P - centre, axis=1)
    return np.where(lit, np.clip(1 - smoothstep(rad * 0.3, rad + texel * 0.5, d), 0, 1) * (0.4 + 0.6 * mag_s), 0)
