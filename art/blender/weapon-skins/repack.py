"""Weapon skins (2026-12-01): repack a gun's existing UV islands into a skin atlas.

The AK's TEXCOORD_1 is unique (non-overlapping) but its texel density is very uneven:
the front iron gets 0.16 mm per texel while the barrel/gas tube/dust cover get 2.6 mm,
which is far too coarse for crisp RGB strips in first person. This keeps every island
exactly as authored (same seams, same shape, same vertices) and only moves, rotates
and scales whole islands so the skin texture has an even, view-weighted density.

Output: one uint16 UV pair per vertex for every mesh, in dump order. The game attaches
it as the `uv2` attribute of the existing geometry (no new GLB, no new vertices).

usage: python3 -I repack.py <dump.json> <uv attr: uv0|uv1> <size> <weights.json|-> <out.npz> [split,meshes]

Meshes listed in [split,meshes] get per-corner UVs (drawn unindexed for the skin).
"""
import json
import sys

import cv2
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

import gunmesh

PAD = 6  # texels between islands at full size (still >=1.5 at quarter size)


def islands(part, uv):
    key = np.round(np.c_[part.pos * 1e5, uv * 1e6]).astype(np.int64)
    _, inv = np.unique(key, axis=0, return_inverse=True)
    inv = inv.reshape(-1)
    t = inv[part.index]
    n = inv.max() + 1
    r = np.r_[t[:, 0], t[:, 1], t[:, 2]]
    c = np.r_[t[:, 1], t[:, 2], t[:, 0]]
    _, lab = connected_components(coo_matrix((np.ones(len(r)), (r, c)), shape=(n, n)), directed=False)
    return lab[inv]  # island per original vertex


class Island:
    pass


def split_charts(pi, p, w):
    """Per-corner charts for a mesh whose authored UVs are unusable (the M4's plain-colour carry
    handle): faces grouped by their dominant normal axis, each connected group projected onto
    that axis plane. The game draws this mesh unindexed for the skin (a few hundred triangles)."""
    pt = p.pos[p.index]
    fn = np.cross(pt[:, 1] - pt[:, 0], pt[:, 2] - pt[:, 0])
    ax = np.argmax(np.abs(fn), 1)
    sgn = np.sign(fn[np.arange(len(fn)), ax])
    group = ax * 2 + (sgn > 0)
    key = np.round(p.pos * 1e5).astype(np.int64)
    _, weld = np.unique(key, axis=0, return_inverse=True)
    weld = weld.reshape(-1)[p.index]
    out = []
    for gid in np.unique(group):
        tris = np.nonzero(group == gid)[0]
        t = weld[tris]
        n = weld.max() + 1
        r = np.r_[t[:, 0], t[:, 1], t[:, 2]]
        c = np.r_[t[:, 1], t[:, 2], t[:, 0]]
        _, lab = connected_components(coo_matrix((np.ones(len(r)), (r, c)), shape=(n, n)), directed=False)
        tl = lab[t[:, 0]]
        a = gid // 2
        plane = [(2, 1), (2, 0), (0, 1)][a]
        for k in np.unique(tl):
            isl = Island()
            isl.part = pi
            isl.tris = tris[tl == k]
            q = pt[isl.tris][:, :, list(plane)].reshape(-1, 2)
            isl.local = q - q.min(0)
            isl.ext = isl.local.max(0)
            isl.scale = w
            isl.corner = True
            out.append(isl)
    return out


def collect(parts, attr, weights, split=()):
    out = []
    for pi, p in enumerate(parts):
        if p.name in split:
            out.extend(split_charts(pi, p, weights.get(p.name, weights.get(p.material, 1.0))))
            continue
        uv = getattr(p, attr)
        if uv is None:
            raise SystemExit(f"{p.name} has no {attr}")
        lab = islands(p, uv)
        tri_lab = lab[p.index[:, 0]]
        pt = p.pos[p.index]
        a3 = 0.5 * np.linalg.norm(np.cross(pt[:, 1] - pt[:, 0], pt[:, 2] - pt[:, 0]), axis=1)
        ut = uv[p.index]
        e1, e2 = ut[:, 1] - ut[:, 0], ut[:, 2] - ut[:, 0]
        auv = 0.5 * np.abs(e1[:, 0] * e2[:, 1] - e2[:, 0] * e1[:, 1])
        w = weights.get(p.name, weights.get(p.material, 1.0))
        for k in np.unique(lab):
            isl = Island()
            isl.part = pi
            isl.verts = np.nonzero(lab == k)[0]
            m = tri_lab == k
            area3, areauv = a3[m].sum(), auv[m].sum()
            # metres per uv unit for this island, then scaled so heavier parts get more texels
            isl.scale = np.sqrt(area3 / max(areauv, 1e-20)) * w if areauv > 1e-20 else 0.0
            pts = uv[isl.verts].astype(np.float32)
            (cx, cy), (rw, rh), ang = cv2.minAreaRect(pts)
            th = np.deg2rad(ang)
            R = np.array([[np.cos(th), np.sin(th)], [-np.sin(th), np.cos(th)]])
            q = (uv[isl.verts] - [cx, cy]) @ R.T
            if np.ptp(q[:, 0]) < np.ptp(q[:, 1]):  # lay islands flat (wider than tall)
                q = q[:, ::-1] * [1, -1]
            isl.local = q - q.min(0)          # uv units, origin at corner
            isl.ext = isl.local.max(0)
            # Degenerate authored UVs (a plain-colour material's island squashed to a line):
            # lay the island out by projecting its 3D points onto their best-fit plane instead.
            P3 = p.pos[isl.verts]
            diag = np.linalg.norm(np.ptp(P3, axis=0))
            if isl.scale == 0 or (np.max(isl.ext * isl.scale) > 3.0 * diag + 0.02):
                c = P3 - P3.mean(0)
                _, _, vt = np.linalg.svd(c, full_matrices=False)
                q = c @ vt[:2].T
                if np.ptp(q[:, 0]) < np.ptp(q[:, 1]):
                    q = q[:, ::-1] * [1, -1]
                isl.local = q - q.min(0)
                isl.ext = isl.local.max(0)
                isl.scale = w
                isl.projected = True
            out.append(isl)
    return out


def pack(isls, size, density):
    """Shelf pack at `density` texels per (weighted) metre. Returns placements or None."""
    order = sorted(range(len(isls)), key=lambda i: -isls[i].ext[1] * isls[i].scale)
    x = y = shelf_h = 0
    place = {}
    for i in order:
        isl = isls[i]
        w, h = isl.ext * isl.scale * density
        w, h = max(w, 1.0), max(h, 1.0)
        bw, bh = int(np.ceil(w)) + PAD, int(np.ceil(h)) + PAD
        if bw > size:
            return None
        if x + bw > size:
            x, y, shelf_h = 0, y + shelf_h, 0
        if y + bh > size:
            return None
        place[i] = (x + PAD / 2, y + PAD / 2)
        x += bw
        shelf_h = max(shelf_h, bh)
    return place


def main():
    dump, attr, size, wpath, out = sys.argv[1:6]
    split = tuple(sys.argv[6].split(",")) if len(sys.argv) > 6 else ()
    size = int(size)
    weights = {} if wpath == "-" else json.load(open(wpath))
    parts = gunmesh.load(dump)
    isls = collect(parts, attr, weights, split)
    lo, hi = 1.0, 1e6
    for _ in range(40):
        mid = np.sqrt(lo * hi)
        if pack(isls, size, mid) is None:
            hi = mid
        else:
            lo = mid
    place = pack(isls, size, lo)
    uvs = [np.zeros((len(p.index) * 3 if p.name in split else len(p.pos), 2)) for p in parts]
    for i, isl in enumerate(isls):
        px, py = place[i]
        uv = (isl.local * isl.scale * lo + [px, py]) / size
        if getattr(isl, "corner", False):
            corners = (isl.tris[:, None] * 3 + np.arange(3)).reshape(-1)
            uvs[isl.part][corners] = uv
        else:
            uvs[isl.part][isl.verts] = uv
    print("re-projected islands:", sum(getattr(i, "projected", False) for i in isls))
    print(f"islands {len(isls)}  density {lo:.0f} texels per weighted metre "
          f"({1000 / lo:.2f} mm/texel at weight 1)")
    np.savez_compressed(out, **{f"p{i}": u for i, u in enumerate(uvs)},
                        names=np.array([p.name for p in parts]), split=np.array(list(split) or [""]))


if __name__ == "__main__":
    main()
