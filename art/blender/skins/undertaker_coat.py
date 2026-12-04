"""
The Undertaker's long leather duster (undertaker.py), in the fighter's bind space.

crow.bite's Long Leather Coat (CC BY, `sources/ut_long_coat`) is a closed, 6 mm thick solid: its
outer face, its inner face and the rim between them. It is warped from its own landmarks onto the
fighter's joints (skinlib.warp: the torso's transform inside the sleeve seam, each arm's beyond
it), widened round his chest and shoulders, pushed clear of everything worn under it, and its
skirt cut along a torn hem (longer at the back, ragged tongues at the front edges). The faces on
the inside of the shell become the burgundy lining (`lining` face attribute), the outside the
black leather; the rim stays leather.

The fighter's bind space: hips 1.072, neck 1.646, shoulder (arm) joint x 0.207 z 1.566, elbow
0.408 / 1.45, wrist 0.623 / 1.325 (an A pose), knee 0.599, ankle 0.143.
"""
import math
import os

import bmesh
import bpy
import numpy as np

import skinlib as S
import sakura_geo as G

SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "sources")

# The coat's own landmarks (its bind space after import: metres, z up, facing -y), measured on
# the sleeve's centre line and the torso's (ut_tools/coat_axes.py): an A pose with the arms 63
# degrees down, hanging close to the body.
COAT_MARKS = {
    "Hips": [0.0, 0.0, 0.95], "Neck": [0.0, 0.01, 1.50],
    "LeftArm": [0.185, 0.045, 1.43], "LeftForeArm": [0.322, 0.07, 1.165], "LeftHand": [0.445, 0.04, 0.955],
}
# Where the sleeve leaves the torso (x, z) on the left; mirrored for the right.
COAT_SEAM = [[0.16, 1.57], [0.185, 1.49], [0.205, 1.38], [0.215, 1.25], [0.225, 1.1], [0.235, 0.89],
             # below the cuffs (0.9) everything is the skirt: the seam swings out of reach
             [0.6, 0.87], [3.0, 0.0]]


def import_coat():
    o = S.bake_world(S.import_gltf(os.path.join(SRC, "ut_long_coat", "scene.gltf")))[0]
    o.name = "src-coat"
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()
    while len(o.data.uv_layers) > 1:
        o.data.uv_layers.remove(o.data.uv_layers[1])
    return o


def warp_coat(o, Lc, widen=1.0):
    src = S.mirrored(COAT_MARKS)
    dst = {k: np.asarray(Lc[k], float) for k in src}
    P = S.verts(o)
    # Widen the source round its own spine first (his chest and shoulders are broader than the
    # coat's maker), more at the chest than at the hem.
    if widen != 1.0:
        k = np.interp(P[:, 2], [0.2, 0.95, 1.2, 1.45, 1.6], [1.0, 1.0, widen, widen, widen * 0.98])
        P = P * np.stack([k, 1 + (k - 1) * 0.8, np.ones_like(k)], 1)
    Q = S.warp(P, src, dst, S.TOP_SEGMENTS, sharp=6.0, pad=0.03, seam=COAT_SEAM)
    S.set_verts(o, Q)
    return o


def shell_sides(o, Lc):
    """Per face: +1 the outside (leather), -1 the inside (lining), 0 the rim. Each face's normal
    against the direction from the body's nearest axis (the spine line run down to the hem, or the
    arm's upper or lower segment) to the face: looking away from the body is the outside."""
    me = o.data
    me.update()
    n = len(me.polygons)
    C = np.empty(n * 3)
    N = np.empty(n * 3)
    me.polygons.foreach_get("center", C)
    me.polygons.foreach_get("normal", N)
    C, N = C.reshape(-1, 3), N.reshape(-1, 3)
    hips, neck = np.asarray(Lc["Hips"]), np.asarray(Lc["Neck"])
    segs = [(hips + (hips - neck) * 1.8, neck)]
    for side in ("Left", "Right"):
        segs.append((np.asarray(Lc[side + "Arm"]), np.asarray(Lc[side + "ForeArm"])))
        segs.append((np.asarray(Lc[side + "ForeArm"]), np.asarray(Lc[side + "Hand"]) + (np.asarray(Lc[side + "Hand"]) - np.asarray(Lc[side + "ForeArm"])) * 0.2))
    best = np.full(n, np.inf)
    foot = np.zeros_like(C)
    for a, b in segs:
        d, t = S.point_segment_distance(C, a, b)
        f = a + t[:, None] * (b - a)
        if np.allclose(a[:2], hips[:2]) and b is neck:
            # the torso's line: distances in the horizontal plane (the skirt hangs wide)
            pass
        better = d < best
        best = np.where(better, d, best)
        foot = np.where(better[:, None], f, foot)
    r = C - foot
    r /= np.maximum(np.linalg.norm(r, axis=1, keepdims=True), 1e-9)
    dot = (N * r).sum(1)
    return np.where(dot > 0.25, 1, np.where(dot < -0.25, -1, 0)).astype(np.int8)


# ---- the skirt swept back, the torn hem ------------------------------------------------------------
# A gunslinger's duster hangs open: below the belt its front edges swing back round the hips, so
# the belts, the buckle, both holsters and the knee plates show from the front and the skirt falls
# behind the legs (where a stride does not carry it into them). The source's skirt is gathered
# toward the back by angle round the body's axis, more the lower it hangs.

def skirt_spread(z):
    """How far (degrees) the skirt's front edges are swept back at height z."""
    return np.interp(z, [0.6, 0.86, 0.98, 1.06, 1.14], [66.0, 62.0, 44.0, 14.0, 0.0])


def sweep_skirt(o, Lc):
    P = S.verts(o)
    c = np.array([0.0, float(Lc["Hips"][1]) + 0.01])
    d = P[:, :2] - c
    r = np.hypot(d[:, 0], d[:, 1])
    az = np.degrees(np.arctan2(d[:, 0], -d[:, 1]))   # 0 ahead, +90 his left
    a0 = skirt_spread(P[:, 2])
    # The sleeves stay (above 1.15 nothing moves; below, a sleeve does not reach).
    k = (180.0 - a0) / 180.0
    az2 = np.sign(az) * (a0 + np.abs(az) * k)
    # Gathered cloth stands a little further out (it has the same width on a shorter arc).
    r2 = r * (1.0 + 0.06 * (a0 / 66.0))
    t = np.radians(az2)
    Q = P.copy()
    Q[:, 0] = c[0] + r2 * np.sin(t)
    Q[:, 1] = c[1] - r2 * np.cos(t)
    S.set_verts(o, Q)
    return o


def hem_line(az, seed=5):
    """The torn hem's height by angle round the body (0 ahead): the front edges (swept back to
    about 66 degrees) highest, the back longest; ragged tongues and notches along it."""
    a = np.abs(az)
    base = np.interp(a, [0, 66, 90, 130, 180], [0.46, 0.44, 0.40, 0.335, 0.31])
    rng = np.random.default_rng(seed)
    h = np.zeros_like(az, dtype=float)
    # Torn tongues: a few sawtooth layers of random period and phase (in degrees round).
    for period, amp in ((23.0, 0.034), (11.0, 0.016), (5.5, 0.007)):
        ph = rng.uniform(0, period)
        x = ((az + 360 + ph) % period) / period
        tooth = np.abs(2 * x - 1) ** 1.6        # 1 at the notch, 0 at the tongue's tip
        jitter = 0.6 + 0.8 * np.interp(az, np.linspace(-180, 180, 41), rng.uniform(0, 1, 41))
        h += amp * tooth * jitter
    return base + h


def torn_hem(o, Lc, top=0.75):
    """The skirt shortened to the torn hem: below `top` every point moved up into [hem, top] in
    proportion (the shell stays closed: its own hem rim becomes the torn edge)."""
    P = S.verts(o)
    c = np.array([0.0, float(Lc["Hips"][1]) + 0.01])
    az = np.degrees(np.arctan2(P[:, 0] - c[0], -(P[:, 1] - c[1])))
    zmin = P[:, 2].min()
    h = hem_line(az)
    low = P[:, 2] < top
    t = (P[:, 2] - zmin) / (top - zmin)
    Q = P.copy()
    Q[low, 2] = h[low] + t[low] * (top - h[low])
    S.set_verts(o, Q)
    return o


def axis_feet(P, Lc):
    """Each point's foot on the body's nearest axis: the spine run down past the hem (distances
    in the horizontal plane), or an arm's upper or lower segment."""
    hips, neck = np.asarray(Lc["Hips"], float), np.asarray(Lc["Neck"], float)
    best = np.full(len(P), np.inf)
    foot = np.zeros_like(P)
    # the trunk: a vertical line through the hips and neck's mean x, y
    cx, cy = (hips[0] + neck[0]) / 2, (hips[1] + neck[1]) / 2 + 0.01
    d = np.hypot(P[:, 0] - cx, P[:, 1] - cy)
    zc = np.clip(P[:, 2], -1.0, neck[2])
    best = d
    foot = np.stack([np.full(len(P), cx), np.full(len(P), cy), zc], 1)
    for side in ("Left", "Right"):
        a, e, w = (np.asarray(Lc[side + k], float) for k in ("Arm", "ForeArm", "Hand"))
        for p0, p1 in ((a, e), (e, w + (w - e) * 0.2)):
            dd, t = S.point_segment_distance(P, p0, p1)
            f = p0 + t[:, None] * (p1 - p0)
            # an arm claims a point only beyond its shoulder joint (not the chest beside it)
            ok = (dd < best) & (np.abs(P[:, 0]) > abs(a[0]) - 0.02)
            best = np.where(ok, dd, best)
            foot = np.where(ok[:, None], f, foot)
    return foot


def vertex_sides(o, Lc):
    """+1 a point of the outer face, -1 of the lining, 0 the rim (the majority of its faces)."""
    side = shell_sides(o, Lc)
    acc = np.zeros(len(o.data.vertices))
    for p, sd in zip(o.data.polygons, side):
        for v in p.vertices:
            acc[v] += sd
    return np.sign(acc).astype(np.int8)


def clear_coat(o, under, Lc, margin=0.006, thick=0.006, rounds=4, sigma=0.04, cap=0.03):
    """Inflate the coat off everything worn under it, keeping its thickness. Along each point's
    direction out from the body's axis, the outermost surface under it (a ray from 3 cm outside
    the point inward); a lining point must stand `margin` outside it, an outer point `margin` +
    the shell's thickness. Each point's shortfall (capped) spread as a smooth bump (`sigma`) over
    its neighbourhood; every point moved out along its direction by the largest bump on it, so
    both faces move together. Returns how many points still fall short by more than 2 mm."""
    from mathutils.kdtree import KDTree
    tree = G.bvh(under)
    vs = vertex_sides(o, Lc)
    want = np.where(vs > 0, margin + thick, margin)
    short = None
    for it in range(rounds + 1):
        P = S.verts(o)
        foot = axis_feet(P, Lc)
        rad = P - foot
        r = np.linalg.norm(rad, axis=1)
        rad /= np.maximum(r[:, None], 1e-9)
        short = np.zeros(len(P))
        for i in range(len(P)):
            origin = P[i] + rad[i] * 0.03
            loc, _ = G.cast(tree, origin, -rad[i], 0.03 + r[i] * 0.9)
            if loc is None:
                continue
            R = float((loc - foot[i]) @ rad[i])
            short[i] = R + want[i] - r[i]
        short = np.clip(short, 0.0, cap)
        if it == rounds:
            break
        ids = np.nonzero(short > 1e-4)[0]
        if not len(ids):
            break
        kd = KDTree(len(ids))
        for k, i in enumerate(ids):
            kd.insert(P[i], k)
        kd.balance()
        bump = np.zeros(len(P))
        for i, p in enumerate(P):
            for _co, k, dist in kd.find_range(p, 2.5 * sigma):
                v = short[ids[k]] * math.exp(-(dist / sigma) ** 2)
                if v > bump[i]:
                    bump[i] = v
        S.set_verts(o, P + rad * (bump * 1.08)[:, None])
    return int((short > 0.002).sum())


def unpoke(o, Lc, inside=0.003):
    """No lining through the leather: every lining point kept `inside` under the outer face (the
    warp's sharp bends at the armpits and the collar folded a few of them out through it)."""
    side = shell_sides(o, Lc)
    vs = vertex_sides(o, Lc)
    P = S.verts(o)
    polys = [tuple(p.vertices) for p, sd in zip(o.data.polygons, side) if sd > 0]
    from mathutils.bvhtree import BVHTree
    from mathutils import Vector
    tree = BVHTree.FromPolygons([tuple(p) for p in P], polys)
    fixed = 0
    for i in np.nonzero(vs < 0)[0]:
        loc, nor, _, d = tree.find_nearest(Vector(P[i]), 0.03)
        if loc is None:
            continue
        loc, nor = np.array(loc), np.array(nor)
        h = float((P[i] - loc) @ nor)
        if h > -inside:
            P[i] = P[i] - nor * (h + inside)
            fixed += 1
    S.set_verts(o, P)
    return fixed


def shoulder_plates(coat, Lc):
    """Engraved silver shoulder pieces on the coat: a large curved plate over each shoulder's
    cap and a narrower one lapped under its lower edge (the engraving is in the textures)."""
    tree = G.bvh(coat)
    out = []
    for side, sx in (("Left", 1), ("Right", -1)):
        a = np.asarray(Lc[side + "Arm"], float)
        e = np.asarray(Lc[side + "ForeArm"], float)
        u = (e - a) / np.linalg.norm(e - a)
        d = np.array([0.55 * sx, -0.05, 0.83])
        d /= np.linalg.norm(d)
        c, n = G.outer_point(tree, a + np.array([0.0, 0.0, 0.0]), d, 0.4)
        up = -u  # the plate's long axis along the arm
        out.append(G.patch_solid(tree, c, n, up, 0.135, 0.12, 0.012, f"src-pauldron-{side}", n=10, m=9,
                                 round_=2.4, lift=0.003))
        pt = G.bvh([coat, out[-1]])
        c2, n2 = G.outer_point(tree, a + u * 0.07, np.array([0.75 * sx, -0.05, 0.66]) / np.linalg.norm([0.75, 0.05, 0.66]), 0.4)
        out.append(G.patch_solid(tree, c2, n2, up, 0.115, 0.06, 0.009, f"src-pauldron2-{side}", n=9, m=5,
                                 round_=2.8, lift=0.002))
    return out


def bracers(coat, Lc):
    """Leather forearm guards over the coat's sleeves, wrist to two thirds up the forearm (the
    engraving in the textures), each with two strap bands and a small silver buckle on each."""
    tree = G.bvh(coat)
    out = []
    for side, sx in (("Left", 1), ("Right", -1)):
        el, wr = np.asarray(Lc[side + "ForeArm"], float), np.asarray(Lc[side + "Hand"], float)
        out.append(G.ring_band(tree, el, wr, 0.4, 0.9, 0.002, 0.006, f"src-bracer-{side}", sides=28, rows=6))
        bt = G.bvh(out[-1])
        u = (wr - el) / np.linalg.norm(wr - el)
        up = np.array([0, 0, 1.0]) - (np.array([0, 0, 1.0]) @ u) * u
        up /= np.linalg.norm(up)
        for k, t in enumerate((0.52, 0.8)):
            out.append(G.ring_band(bt, el, wr, t - 0.03, t + 0.03, 0.0015, 0.003, f"src-bracerstrap-{side}{k}",
                                   sides=24, rows=2))
            c0 = el + (wr - el) * t
            loc, nor = G.cast(bt, c0 + up * 0.2, -up, 0.4)
            if loc is not None:
                out.append(G.box(np.asarray(loc) + up * 0.004, u, np.cross(up, u), up, (0.016, 0.02, 0.005),
                                 f"src-bracerbuckle-{side}{k}", bevel=0.001))
    return out
