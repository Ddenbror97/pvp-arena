"""Weapon skins (2026-12-01): load a gun dumped by dump_gun.ts, rasterize helpers.

Shared by the texture baker (bake_skin.py) and the quick preview renderer (preview.py).
"""
import json
import numpy as np


class Part:
    def __init__(self, d):
        self.name = d["name"]
        self.node = d["node"]
        self.material = d["material"]
        self.matrix = np.array(d["matrix"], dtype=np.float64).reshape(4, 4).T
        self.local = np.array(d["pos"], dtype=np.float64).reshape(-1, 3)
        self.local_n = np.array(d["nor"], dtype=np.float64).reshape(-1, 3)
        self.uv0 = None if d["uv0"] is None else np.array(d["uv0"], dtype=np.float64).reshape(-1, 2)
        self.uv1 = None if d["uv1"] is None else np.array(d["uv1"], dtype=np.float64).reshape(-1, 2)
        idx = d["index"] if d["index"] is not None else list(range(len(self.local)))
        self.index = np.array(idx, dtype=np.int64).reshape(-1, 3)
        h = np.c_[self.local, np.ones(len(self.local))]
        self.pos = (h @ self.matrix.T)[:, :3]
        nm = np.linalg.inv(self.matrix[:3, :3]).T
        n = self.local_n @ nm.T
        self.nor = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)


def load(path):
    return [Part(d) for d in json.load(open(path))]


def raster_triangles(tri_xy, size):
    """Yield (tri index, ys, xs, barycentrics (n,3)) for texel centres inside each triangle.

    tri_xy: (T,3,2) in pixel units. Coverage by centre sampling."""
    W, H = size
    for t, p in enumerate(tri_xy):
        x0, y0 = np.floor(p.min(0)).astype(int)
        x1, y1 = np.ceil(p.max(0)).astype(int)
        x0, y0 = max(x0, 0), max(y0, 0)
        x1, y1 = min(x1, W), min(y1, H)
        if x1 <= x0 or y1 <= y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
        a, b, c = p
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(d) < 1e-14:
            continue
        l1 = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / d
        l2 = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / d
        l3 = 1 - l1 - l2
        m = (l1 >= -1e-6) & (l2 >= -1e-6) & (l3 >= -1e-6)
        if not m.any():
            continue
        yield t, ys[m].astype(int), xs[m].astype(int), np.stack([l1[m], l2[m], l3[m]], 1)


def gbuffer(parts, uv_attr, size, materials=None):
    """Rasterize parts into a UV-space G-buffer.

    Returns dict of arrays (H,W,...): pos (model space), nor, tan (dP/du), bit (dP/dv),
    part (int, -1 = empty), texel (world metres per texel). Only parts whose material is
    in `materials` (if given) are drawn."""
    W = H = size
    pos = np.zeros((H, W, 3), np.float32)
    nor = np.zeros((H, W, 3), np.float32)
    tan = np.zeros((H, W, 3), np.float32)
    bit = np.zeros((H, W, 3), np.float32)
    part = np.full((H, W), -1, np.int16)
    texel = np.zeros((H, W), np.float32)
    for pi, p in enumerate(parts):
        if materials is not None and p.material not in materials:
            continue
        uv = getattr(p, uv_attr)
        if uv is None:
            continue
        tri = p.index
        uvt = uv.reshape(-1, 3, 2) if len(uv) == 3 * len(tri) and len(uv) != len(p.pos) else uv[tri]
        pt = p.pos[tri]                    # (T,3,3)
        nt = p.nor[tri]
        # per-triangle tangent frame (dP/du, dP/dv) in UV units
        e1, e2 = pt[:, 1] - pt[:, 0], pt[:, 2] - pt[:, 0]
        d1, d2 = uvt[:, 1] - uvt[:, 0], uvt[:, 2] - uvt[:, 0]
        det = d1[:, 0] * d2[:, 1] - d2[:, 0] * d1[:, 1]
        ok = np.abs(det) > 1e-14
        r = np.where(ok, 1.0 / np.where(ok, det, 1), 0)[:, None]
        T = (e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) * r
        B = (e2 * d1[:, 0:1] - e1 * d2[:, 0:1]) * r
        area3 = 0.5 * np.linalg.norm(np.cross(e1, e2), axis=1)
        areauv = 0.5 * np.abs(det) * W * H
        dens = np.sqrt(area3 / np.maximum(areauv, 1e-20))
        for t, ys, xs, bc in raster_triangles(uvt * [W, H], (W, H)):
            pos[ys, xs] = bc @ pt[t]
            n = bc @ nt[t]
            nor[ys, xs] = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
            tan[ys, xs] = T[t]
            bit[ys, xs] = B[t]
            part[ys, xs] = pi
            texel[ys, xs] = dens[t]
    return dict(pos=pos, nor=nor, tan=tan, bit=bit, part=part, texel=texel)


def dilate(img, mask, px):
    """Push covered texels outward by `px` texels (nearest covered value) so mips and
    bilinear filtering never pull the empty atlas background into a seam."""
    from scipy import ndimage
    dist, (iy, ix) = ndimage.distance_transform_edt(~mask, return_indices=True)
    out = img[iy, ix]
    keep = dist <= px
    res = img.copy()
    res[keep & ~mask] = out[keep & ~mask]
    return res
