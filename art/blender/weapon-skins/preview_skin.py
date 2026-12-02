"""Weapon skins (2026-12-01): quick software render of a baked skin for design iteration.

Not the game renderer (that check is done in three.js); this is a fast way to see the
pattern placement from several angles while designing.

usage: python3 -I preview_skin.py <dump.json> <uv2.npz> <bake prefix> <out.png> <yaw deg> <pitch deg>
       [t seconds] [width]
"""
import sys

import numpy as np
from PIL import Image

import gunmesh


def hue_rgb(h):
    h = np.mod(h, 1.0)[..., None]
    k = np.mod(np.array([0, 2 / 3, 1 / 3]) + h, 1.0)
    return np.clip(np.abs(k * 6 - 3) - 1, 0, 1)


PALETTES = {
    "awp": [(1.0, 0.35, 0.75), (0.55, 0.3, 1.0), (0.2, 0.85, 0.8), (0.55, 0.95, 0.4)],
    "deagle": [(1.0, 0.4, 0.8), (0.35, 0.8, 1.0), (0.75, 0.6, 1.0), (1.0, 0.6, 0.45)],
    "crystal": [(0.1, 0.2, 1.0), (0.45, 0.25, 1.0), (0.15, 0.75, 1.0), (0.7, 0.3, 1.0)],
}


def cyc(stops, f):
    """Cyclic blend through the colour stops (f in turns)."""
    n = len(stops)
    x = np.mod(f, 1.0) * n
    i = np.floor(x).astype(int) % n
    w = (x - np.floor(x))[:, None]
    w = w * w * (3 - 2 * w)
    return stops[i] * (1 - w) + stops[(i + 1) % n] * w


def tex(img, uv):
    H, W = img.shape[:2]
    x = np.clip((uv[:, 0] * W - 0.5).astype(int), 0, W - 1)
    y = np.clip((uv[:, 1] * H - 0.5).astype(int), 0, H - 1)
    return img[y, x].astype(np.float64)


def main():
    dump, uvpath, prefix, out, yaw, pitch = sys.argv[1:7]
    t = float(sys.argv[7]) if len(sys.argv) > 7 else 0.0
    Wpx = int(sys.argv[8]) if len(sys.argv) > 8 else 1400
    mode = sys.argv[9] if len(sys.argv) > 9 else "rainbow"
    hidden = set(sys.argv[10].split(",")) if len(sys.argv) > 10 else set()
    parts = gunmesh.load(dump)
    z = np.load(uvpath)
    bake = np.load(f"{prefix}-linear.npz")
    col, nrm, mask = bake["color"], bake["nrm"], bake["mask"]
    yaw, pitch = np.deg2rad(float(yaw)), np.deg2rad(float(pitch))
    Ry = np.array([[np.cos(yaw), 0, np.sin(yaw)], [0, 1, 0], [-np.sin(yaw), 0, np.cos(yaw)]])
    Rx = np.array([[1, 0, 0], [0, np.cos(pitch), -np.sin(pitch)], [0, np.sin(pitch), np.cos(pitch)]])
    R = Rx @ Ry
    allp = np.concatenate([p.pos for p in parts if p.name not in hidden]) @ R.T
    lo, hi = allp.min(0), allp.max(0)
    ss = 2
    S = (Wpx * ss - 80 * ss) / (hi[0] - lo[0])
    Hpx = int((hi[1] - lo[1]) * S) + 80 * ss
    W2 = Wpx * ss
    zb = np.full((Hpx, W2), -1e9)
    img = np.zeros((Hpx, W2, 3))
    view = np.array([0, 0, 1.0])  # camera looks down -z in view space
    L = np.array([-0.4, 0.8, 0.6]); L /= np.linalg.norm(L)
    L2 = np.array([0.7, 0.2, 0.4]); L2 /= np.linalg.norm(L2)
    period = 6.0
    names = [str(x) for x in z["names"]]
    for p in parts:
        if p.name in hidden or p.name not in names:
            continue
        uv = z[f"p{names.index(p.name)}"]
        P = p.pos @ R.T
        Nv = p.nor @ R.T
        tri = p.index
        pt = P[tri]
        ut = uv.reshape(-1, 3, 2) if len(uv) == 3 * len(tri) and len(uv) != len(P) else uv[tri]
        e1, e2 = pt[:, 1] - pt[:, 0], pt[:, 2] - pt[:, 0]
        d1, d2 = ut[:, 1] - ut[:, 0], ut[:, 2] - ut[:, 0]
        det = d1[:, 0] * d2[:, 1] - d2[:, 0] * d1[:, 1]
        r = np.where(np.abs(det) > 1e-14, 1 / np.where(np.abs(det) > 1e-14, det, 1), 0)[:, None]
        T = (e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) * r
        B = (e2 * d1[:, 0:1] - e1 * d2[:, 0:1]) * r
        xy = np.stack([(pt[..., 0] - lo[0]) * S + 40 * ss, Hpx - 40 * ss - (pt[..., 1] - lo[1]) * S], -1)
        for k, ys, xs, bc in gunmesh.raster_triangles(xy, (W2, Hpx)):
            depth = bc @ pt[k, :, 2]
            m = depth > zb[ys, xs]
            if not m.any():
                continue
            ys, xs, bc, depth = ys[m], xs[m], bc[m], depth[m]
            zb[ys, xs] = depth
            u = bc @ ut[k]
            n = bc @ Nv[tri[k]]
            n /= np.linalg.norm(n, axis=1, keepdims=True)
            tt = T[k] - n * (n @ T[k])[:, None]
            tt /= np.maximum(np.linalg.norm(tt, axis=1, keepdims=True), 1e-12)
            bb = np.cross(n, tt) * np.sign(np.cross(T[k], B[k]) @ (bc @ Nv[tri[k]]).mean(0) + 1e-12)
            c = tex(col, u)
            q = tex(nrm, u)
            mk = tex(mask, u)
            nx, ny = q[:, 0] * 2 - 1, q[:, 1] * 2 - 1
            nz = np.sqrt(np.clip(1 - nx * nx - ny * ny, 0, 1))
            nn = tt * nx[:, None] + bb * ny[:, None] + n * nz[:, None]
            nn /= np.linalg.norm(nn, axis=1, keepdims=True)
            if (nn @ view).mean() < 0:
                pass
            rough, metal = q[:, 2], q[:, 3]
            diff_c = c * (1 - metal[:, None])
            spec_c = 0.04 * (1 - metal[:, None]) + c * metal[:, None]
            shade = np.zeros_like(c)
            for Ld, Li in ((L, 2.6), (L2, 0.9)):
                ndl = np.clip(nn @ Ld, 0, 1)
                h = (Ld + view); h /= np.linalg.norm(h)
                ndh = np.clip(nn @ h, 0, 1)
                a2 = np.maximum(rough, 0.05) ** 4
                D = a2 / (np.pi * (ndh * ndh * (a2 - 1) + 1) ** 2)
                shade += Li * ndl[:, None] * (diff_c / np.pi + spec_c * D[:, None] * 0.25)
            # cheap environment: sky above, floor below, fresnel
            env = 0.12 + 0.18 * np.clip(nn[:, 1], 0, 1)
            fres = (1 - np.clip(nn @ view, 0, 1)) ** 5
            shade += env[:, None] * (diff_c + spec_c * (1 - rough[:, None]) * 1.5 + fres[:, None] * 0.25)
            if mode in PALETTES:
                stops = np.array(PALETTES[mode])
                if mode in ("awp", "deagle"):
                    ndv = np.clip(np.abs(nn @ view), 0, 1)
                    f = mk[:, 1] * 1.2 + (1 - ndv) * 0.9 + t / 40
                    film = cyc(stops, f)
                    k = mk[:, 0:1]
                    # recolour the chrome before shading (approximation: re-shade the reflection)
                    shade = shade * (1 - k) + shade * film * 1.6 * k
                    em = cyc(stops, f) * mk[:, 2:3] * 1.4
                else:  # crystal
                    em = cyc(stops, mk[:, 1] + t / 20) * (mk[:, 0:1] ** 1.5) * 1.8
            elif mode == "nebula-rgb":
                em = hue_rgb(mk[:, 1] * 1.5 - t / period) * (mk[:, 0:1] ** 1.8) * 1.1 + mk[:, 2:3] * 1.2
            elif mode == "galaxy":
                pos = bc @ p.pos[tri[k]]
                acc = np.array([0.55, 0.15, 1.0]) * (1 - np.clip((pos[:, 2] + 1.6) / 1.9, 0, 1))[:, None] + \
                    np.array([0.2, 0.85, 1.0]) * np.clip((pos[:, 2] + 1.6) / 1.9, 0, 1)[:, None]
                em = c * mk[:, 1:2] * 1.6 + acc * mk[:, 2:3] * 2.0
            else:
                s = mk[:, 0]
                core = np.clip((s - 0.5) * 2, 0, 1)
                hue = hue_rgb(mk[:, 1] * 1.0 - t / period)
                em = hue * (s[:, None] * 2.2) + (core ** 3)[:, None] * 0.9
            img[ys, xs] = shade + em
    img = np.where(zb[..., None] > -1e9, img, np.array([0.02, 0.018, 0.03]))
    img = img / (1 + img * 0.35)  # gentle tonemap
    srgb = np.where(img <= 0.0031308, img * 12.92, 1.055 * np.power(np.clip(img, 0, None), 1 / 2.4) - 0.055)
    im = Image.fromarray((np.clip(srgb, 0, 1) * 255).astype(np.uint8))
    im.resize((Wpx, Hpx // ss), Image.LANCZOS).save(out)


if __name__ == "__main__":
    main()
