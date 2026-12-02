"""
Layered cloth in the game's poses: where a lower layer (the shirt, the carrier, the balaclava)
comes out through a cover over it (Azrael's cowl and cloak), seen as anyone looking at the cover
sees it: along rays from just outside the cover in through it, at a few points on every one of
its outward faces. A triangle of a lower layer the ray meets before the cover is out through it
(a poke) if at rest the same rays met it behind the cover (so a strap worn over the cape, there
from the start, is not one).

Used by cloak_clear.py (to clear them) and layer_check.py (to count them). Positions in the file's
space (glTF, y up); the poses from gamepose.py.
"""
import bpy  # noqa: F401 (mathutils comes with it)
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

OUT = 0.05  # rays start this far outside the cover
BEHIND = 0.10  # and look this far behind it for what it covers
UNDER = 0.03  # what lies right under it
SPACING = 0.012  # about this far apart over each face (a speck of shirt between rays is missed)


def bary(n):
    """Points over a triangle, n to a side (corners left out: neighbours share them)."""
    pts = [((i + 1 / 3) / n, (j + 1 / 3) / n) for i in range(n) for j in range(n - i)]
    pts += [((i + 2 / 3) / n, (j + 2 / 3) / n) for i in range(n - 1) for j in range(n - 1 - i)]
    return np.array([(1 - u - v, u, v) for u, v in pts])


BARY = {n: bary(n) for n in range(1, 9)}


def outward(P, tris, body, step=0.005):
    """Faces of `tris` facing away from `body` (the points of what is under the cover): a thick
    cloth's outer side, the side a step along whose normal is clearly further from them (not the
    rim between its two sides, nor a face turned edge-on to the body)."""
    kd = KDTree(len(body))
    for i, p in enumerate(body):
        kd.insert(Vector(p), i)
    kd.balance()
    a, b, c = P[tris[:, 0]], P[tris[:, 1]], P[tris[:, 2]]
    cen = (a + b + c) / 3
    fn = np.cross(b - a, c - a)
    fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12)
    out = np.zeros(len(tris), bool)
    for k in range(len(tris)):
        out[k] = kd.find(Vector(cen[k] + fn[k] * step))[2] - kd.find(Vector(cen[k] - fn[k] * step))[2] > step
    return out


def scan(Q, I, cover, under, outer, P=None, A=None, first=None):
    """Rays in through the cover's outward faces (`outer`: triangle indices). Returns the lower
    layer's triangles met before the cover — {triangle: (how far it is out, ray direction)} —,
    those met behind it (a set; `first`, if given, collects those met within UNDER of it: what
    lies right under the cover, not the far side of an arm under it), and the cover's faces turned over (given the rest `P` and
    the pose's per-vertex `A`: a face folded inside out by the pose, a hole in the cover)."""
    ids = np.nonzero(cover | under)[0]
    tree = BVHTree.FromPolygons([tuple(x) for x in Q], [tuple(t) for t in I[ids]])
    is_cover = cover[ids]
    out, behind, flipped = {}, set(), []
    for f in outer:
        a, b, c = Q[I[f]]
        n = np.cross(b - a, c - a)
        ln = np.linalg.norm(n)
        if ln < 1e-12:
            continue
        n /= ln
        if A is not None:
            a0, b0, c0 = P[I[f]]
            if (A[I[f]].mean(0) @ np.cross(b0 - a0, c0 - a0)) @ n < 0:
                flipped.append(int(f))
                continue
        edge = max(np.linalg.norm(b - a), np.linalg.norm(c - b), np.linalg.norm(a - c))
        for w in BARY[int(np.clip(np.ceil(edge / SPACING), 1, 8))]:
            p = w[0] * a + w[1] * b + w[2] * c
            o = p + n * OUT
            t, top, hits = 0.0, None, []
            while t < OUT + BEHIND:
                h = tree.ray_cast(Vector(o - n * t), Vector(-n), OUT + BEHIND - t)
                if h[0] is None:
                    break
                t += h[3]
                hits.append((t, h[2]))
                t += 1e-5
            for t, k in hits:
                if is_cover[k]:
                    top = t
                    break
            if top is None:
                continue
            for t, k in hits:
                tri = int(ids[k])
                if is_cover[k]:
                    continue
                if t < top:
                    depth = top - t
                    if depth > out.get(tri, (0, None))[0]:
                        out[tri] = (depth, -n)
                elif t < top + BEHIND:
                    behind.add(tri)
                    if first is not None and t < top + UNDER:
                        first.add(tri)
    return out, behind, flipped
