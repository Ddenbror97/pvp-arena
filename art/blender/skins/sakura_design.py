"""
Sakura Rogue's outfit, designed in Anna's bind space (sakura.py fits it all to both rigs with
her own weights): owner's brief (2026-12-02) and concept sheet.

Every garment is a closed solid built round the body (garment edges are cut along smooth
fields, not face by face), so nothing shows through at any angle; the skin under a garment
is removed except a margin under its edges, drawn in a little so it cannot poke through.
"""
import bpy, bmesh, math
import numpy as np
from mathutils import Vector

import skinlib as S
import sakura_geo as G

# Anna's bind space landmarks used below (metres): pelvis 0.929, waist 0.998, navel ~1.04,
# under-bust crease ~1.165, armpit ~1.29, neck base 1.439, head joint 1.508, eyes 1.581.
Y_MID = -0.005
HEAD_C = np.array([0.0, 0.012, 1.585])

ARM_BONES = ("Upperarm", "Forearm", "Hand", "Thumb", "Index", "Mid", "Ring", "Pinky", "Elbow")
HEAD_BONES = ("Head", "Facial", "Jaw", "Eye", "Teeth", "Tongue", "Neck")
LEG_BONES = ("Thigh", "Calf", "Knee", "Foot", "Toe")
HIP_BONES = ("Hip", "Pelvis", "Waist", "Spine01")


def dominant(o):
    names = {g.index: g.name for g in o.vertex_groups}
    out = []
    for v in o.data.vertices:
        g = max(v.groups, key=lambda g: g.weight, default=None)
        out.append(names[g.group] if g else "")
    return out


def face_dominant(o, vdom):
    out = []
    for p in o.data.polygons:
        names = [vdom[i] for i in p.vertices]
        out.append(max(set(names), key=names.count))
    return out


def has(name, keys):
    return any(k in name for k in keys)


# ---- the skin ---------------------------------------------------------------------------------


def skin_union(srcs):
    """Head, torso, arms, legs and eyes joined into one object (each part keeps its material
    slot), the seams between parts welded."""
    parts = [o for o in srcs if o["part"] in ("head", "body", "arm", "leg", "eye")]
    for o in parts:
        mat = bpy.data.materials.get(f"part-{o['part']}") or bpy.data.materials.new(f"part-{o['part']}")
        mat["image"] = o["image"]
        mat["normal_image"] = o["normal_image"]
        o.data.materials.clear()
        o.data.materials.append(mat)
    skin = G.join(parts, "src-skin")
    bm = bmesh.new()
    bm.from_mesh(skin.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0003)
    # The fingertips' openings under the nails (the nails are painted, not kept): closed.
    tips = [e for e in bm.edges if e.is_boundary and abs(e.verts[0].co.x) > 0.45]
    bmesh.ops.holes_fill(bm, edges=tips, sides=40)
    bm.to_mesh(skin.data)
    bm.free()
    skin.data.update()
    return skin


def part_of_faces(o):
    names = [m.name.replace("part-", "") for m in o.data.materials]
    idx = np.empty(len(o.data.polygons), int)
    o.data.polygons.foreach_get("material_index", idx)
    return np.array([names[i] for i in idx])


# ---- hair -------------------------------------------------------------------------------------


def head_angles(P):
    D = P - HEAD_C
    r = np.linalg.norm(D, axis=1)
    az = np.degrees(np.arctan2(D[:, 0], -D[:, 1]))  # 0 front, +90 her left (x+), 180 back
    el = np.degrees(np.arcsin(np.clip(D[:, 2] / np.maximum(r, 1e-9), -1, 1)))
    return az, el


def hairline(az):
    a = np.abs(az)
    return np.interp(a, [0, 15, 30, 42, 52, 62, 75, 88, 100, 120, 145, 180], [21.5, 20.5, 16, 9, 2, -4, -9, -10, -5, -12, -32, -42])


def hair_amount(P):
    """0 on the face, 1 under the hair (soft over a few degrees)."""
    az, el = head_angles(P)
    t = np.clip((el - hairline(az) + 1.5) / 11.0, 0, 1)
    return t * t * (3 - 2 * t)


PONY_DIR = np.array([0.0, math.cos(math.radians(52)), math.sin(math.radians(52))])


def scalp(skin):
    """The hair is the scalp lifted off the skull: 0 at the hairline to 7 mm under the hair,
    gathered higher toward the ponytail (slicked back): no cap edge to see under."""
    part = part_of_faces(skin)
    headv = np.zeros(len(skin.data.vertices), bool)
    for p, k in zip(skin.data.polygons, part):
        if k == "head":
            headv[list(p.vertices)] = True
    P = S.verts(skin)
    N = G.vertex_normals(skin)
    h = hair_amount(P) * headv
    # Toward the ponytail's base the hair is gathered: thicker.
    D = P - HEAD_C
    Dn = D / np.maximum(np.linalg.norm(D, axis=1, keepdims=True), 1e-9)
    near = np.clip((Dn @ PONY_DIR - 0.75) / 0.25, 0, 1)
    crown = np.clip((Dn @ np.array([0.0, 0.3, 0.95]) - 0.6) / 0.4, 0, 1)  # volume where it gathers
    # The lift starts behind the painted hairline (no ridge at the forehead).
    hl = np.clip((h - 0.6) / 0.4, 0, 1) ** 1.5
    front = np.clip((-Dn[:, 1] - 0.3) / 0.5, 0, 1)  # thin where it is combed back off the forehead
    lift = hl * (0.0045 - 0.002 * front + 0.006 * near + 0.004 * crown)
    S.set_verts(skin, P + N * lift[:, None])
    return h


def ponytail(skin_tree):
    """High ponytail: the base on the crown's back, a pink scrunchie, the tail out and up then
    down behind the head, its tip clear of the upper back. Rigid on the head at the base,
    blended into the upper back toward the tip (no hair simulation)."""
    base, _ = G.outer_point(skin_tree, HEAD_C, PONY_DIR, 0.3)
    d = PONY_DIR
    ctrl = [base - d * 0.012, base + d * 0.03, base + np.array([0, 0.065, 0.02]),
            base + np.array([0, 0.092, -0.035]), base + np.array([0, 0.098, -0.12]),
            base + np.array([0, 0.088, -0.21]), base + np.array([0, 0.074, -0.29])]
    path = G.resample(G.catmull(ctrl, 80), 0.012)
    n = len(path)
    s = np.linspace(0, 1, n)
    radius = np.interp(s, [0, 0.07, 0.12, 0.3, 0.55, 0.85, 1.0], [0.016, 0.018, 0.028, 0.036, 0.032, 0.02, 0.006])
    rng = np.random.default_rng(5)
    ph = rng.uniform(0, 6.28, 4)

    def lobes(i, a):
        t = i / max(n - 1, 1)
        k = 0.08 + 0.22 * t
        return k * (math.sin(5 * a + ph[0] + 2.2 * t) * 0.5 + math.sin(3 * a + ph[1] - 1.3 * t) * 0.3 + math.sin(8 * a + ph[2] + 4 * t) * 0.2)

    tail = G.tube(path, radius, "src-ponytail", sides=12, flat=0.8,
                  normals=np.repeat(np.array([[1.0, 0, 0]]), n, 0), lobes=lobes)
    G.smooth(tail, 1, 0.3, keep_boundary=False)
    tail["path"] = path.ravel().tolist()
    sc = G.torus(base + d * 0.012, d, 0.019, 0.0085, "src-scrunchie", seg=20, sides=8, squash=1.3)
    P = S.verts(sc)
    rng2 = np.random.default_rng(2)
    ang = np.arctan2(*(P - (base + d * 0.012))[:, :2].T)
    S.set_verts(sc, P + (P - (base + d * 0.012)) * 0.06 * np.sin(ang * 7)[:, None])
    return tail, sc, base, path


def side_locks(skin_tree):
    """Two loose locks framing the face (the concept): flat strands from the temples' hairline,
    in front of the ears, ending at the jaw, a centimetre off the cheek; on the head."""
    out = []
    for sx in (1, -1):
        az = math.radians(52 * sx)
        el = math.radians(float(hairline(np.array([52.0]))[0]) + 3)
        d = np.array([math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)])
        start, _ = G.outer_point(skin_tree, HEAD_C, d, 0.3)
        ctrl = [start - d * 0.003, start + np.array([0.01 * sx, -0.006, -0.026]),
                start + np.array([0.021 * sx, -0.002, -0.058]), start + np.array([0.017 * sx, 0.002, -0.09]),
                start + np.array([0.008 * sx, -0.004, -0.118])]
        path = G.resample(G.catmull(ctrl, 40), 0.008)
        L, N, D_ = G.nearest(skin_tree, path, 0.1)
        for i in range(1, len(path)):
            if np.isfinite(D_[i]) and D_[i] < 0.01:
                path[i] = L[i] + N[i] * 0.01
        n = len(path)
        half = np.interp(np.linspace(0, 1, n), [0, 0.15, 0.6, 1], [0.008, 0.0105, 0.008, 0.0016])
        nrm = np.repeat(np.array([[sx * 1.0, -0.45, 0.0]]), n, 0)
        rng = np.random.default_rng(3 if sx > 0 else 4)
        ph = rng.uniform(0, 6, 2)
        o = G.tube(path, half, f"src-lock-{'L' if sx > 0 else 'R'}", sides=6, flat=0.25, normals=nrm,
                   lobes=lambda i, a: 0.12 * math.sin(3 * a + ph[0] + i * 0.4))
        G.rigid(o, {"Head": 1.0})
        out.append(o)
    return out


# ---- the crop top -----------------------------------------------------------------------------


def surface_path(tree, spec, step=0.006):
    """spec: [(x, z, 'front'|'back'|'top', y_hint)], snapped onto the surface."""
    pts = []
    for x, z, side, y0 in spec:
        if side == "front":
            loc, _ = G.cast(tree, (x, -0.6, z), (0, 1, 0), 1.2)
        elif side == "back":
            loc, _ = G.cast(tree, (x, 0.6, z), (0, -1, 0), 1.2)
        else:
            loc, _ = G.cast(tree, (x, y0, 2.0), (0, 0, -1), 1.0)
        pts.append(loc if loc is not None else np.array([x, y0, z]))
    path = G.resample(G.catmull(pts, 120), step)
    L, N, D = G.nearest(tree, path, 0.2)
    ok = np.isfinite(D)
    path[ok] = L[ok]
    return path, N


def strap_specs(sx):
    front = [(0.094 * sx, 1.30, "front", 0), (0.097 * sx, 1.36, "front", 0), (0.099 * sx, 0, "top", 0.025),
             (0.088 * sx, 1.36, "back", 0), (0.062 * sx, 1.30, "back", 0), (0.030 * sx, 1.252, "back", 0),
             (0.006 * sx, 1.226, "back", 0)]
    return front


def top_edge(P):
    """The top's upper edge by azimuth round the torso (0 front, 90 side, 180 back): a scoop
    neck, rising to the straps, the armholes curving down under the arms, a low racer back."""
    th = np.degrees(np.abs(np.arctan2(P[:, 0], -(P[:, 1] - Y_MID))))
    return np.interp(th, [0, 12, 24, 34, 44, 56, 68, 80, 92, 110, 135, 160, 180],
                     [1.284, 1.29, 1.31, 1.34, 1.35, 1.33, 1.29, 1.255, 1.238, 1.234, 1.23, 1.226, 1.225])


def top_field(P, paths):
    # Only on the torso: the arms (out at the same heights in the A pose) are never inside it.
    r = np.hypot(P[:, 0], (P[:, 1] - Y_MID) * 1.25)
    body = np.minimum.reduce([P[:, 2] - 1.125, top_edge(P) - P[:, 2], 0.205 - r])
    f = body
    for path in paths:
        f = smax(f, 0.0195 - G.dist_to_path(P, path), 0.025)
    return f


def crop_top(skin, tree, budget=520):
    """Black sports-style crop top: an under-bust band, scoop neck, wide straps over the
    shoulders crossing into a racer back; across the cleavage like compression fabric; 5 mm
    thick with a rolled edge (a closed shell)."""
    paths = [surface_path(tree, strap_specs(sx))[0] for sx in (1, -1)]
    vdom = dominant(skin)
    fdom = face_dominant(skin, vdom)
    part = part_of_faces(skin)
    C = G.face_centres(skin)
    keep = np.array([pt == "body" or (pt == "arm" and not has(d, ARM_BONES)) for pt, d in zip(part, fdom)])
    keep &= (C[:, 2] > 1.08) & (C[:, 2] < 1.46)
    keep &= np.array([not has(d, ARM_BONES + HEAD_BONES[:5]) for d in fdom])
    top = G.duplicate_faces(skin, "src-top", keep)
    field = lambda Q: top_field(Q, paths)
    # To the budget before the cut, so the cut's edge stays clean (a decimated edge zigzags).
    G.triangulate(top)
    G.decimate_to(top, int(budget * 1.5))
    G.iso_cut(top, field)
    G.smooth_boundary(top, 6, 0.5)
    # Out 4.5 mm, then the front pulled taut like compression fabric: over the cleavage, the
    # nipples and the crease under the bust (the front is the convex envelope across and down);
    # it only ever moves forward, so the skin stays inside.
    P = S.verts(top)
    N = G.vertex_normals(top)
    P0 = P + N * 0.0045
    P = P0.copy()
    for _ in range(2):
        front_envelope(P, bins=2, along=0, z0=1.12, z1=1.31)
        front_envelope(P, bins=0, along=2, z0=1.12, z1=1.31)
    # Smooth the lift only, never back behind the offset surface.
    lift = P0[:, 1] - P[:, 1]
    nbr = G.neighbours(top)
    for _ in range(14):
        lift = np.array([0.5 * lift[i] + 0.5 * lift[nb].mean() if nb else lift[i] for i, nb in enumerate(nbr)])
    P[:, 1] = np.minimum(P0[:, 1] - lift, P0[:, 1])
    S.set_verts(top, P)
    # Down to the budget as a single surface, then thickened: decimating the thin shell itself
    # collapses across its 3 mm and tears the rim.
    G.solid_shell(top, 0.003, offset=-1.0)
    G.triangulate(top)
    return top, field, paths


def front_envelope(P, bins, along, z0, z1, xmax=0.165, width=0.004):
    front = (P[:, 1] < Y_MID) & (np.abs(P[:, 0]) < xmax) & (P[:, 2] > z0) & (P[:, 2] < z1)
    fade = lambda Q: np.clip((xmax - np.abs(Q[:, 0])) / 0.05, 0, 1) * np.clip(np.minimum(Q[:, 2] - z0, z1 - Q[:, 2]) / 0.015, 0, 1)
    envelope(P, front, bins, along, -1, fade, width)


def envelope(P, mask, bins, along, sign, fade, width=0.004):
    """Per slice of the masked points (binned on axis `bins`), the hull chain on the `sign` side of
    y (-1 front, +1 back) in the (along, y) plane; points inside it move out to it, by fade."""
    from scipy.spatial import ConvexHull
    if not mask.any():
        return
    lo, hi = P[mask, bins].min(), P[mask, bins].max()
    for c in np.arange(lo, hi + width, width):
        sel = mask & (np.abs(P[:, bins] - c) < width * 0.75)
        if sel.sum() < 5:
            continue
        Q = np.stack([P[sel, along], sign * P[sel, 1]], 1)
        try:
            h = ConvexHull(Q)
        except Exception:
            continue
        xs = np.linspace(Q[:, 0].min(), Q[:, 0].max(), 160)
        env = np.full(len(xs), -np.inf)
        for a, b in h.simplices:
            pa, pb = Q[a], Q[b]
            if pa[0] == pb[0]:
                continue
            l, r = sorted((pa[0], pb[0]))
            m = (xs >= l) & (xs <= r)
            t = (xs[m] - pa[0]) / (pb[0] - pa[0])
            env[m] = np.maximum(env[m], pa[1] + t * (pb[1] - pa[1]))
        idx = np.nonzero(sel)[0]
        ye = sign * np.interp(P[idx, along], xs, env)
        w = fade(P[idx])
        target = P[idx, 1] * (1 - w) + ye * w
        P[idx, 1] = np.minimum(P[idx, 1], target) if sign < 0 else np.maximum(P[idx, 1], target)


def smax(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.maximum(a, b) + h * h * k * 0.25


# ---- trousers ---------------------------------------------------------------------------------


def trouser_field(P):
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    top = 0.972 + 0.014 * np.clip((y + 0.02) / 0.1, 0, 1) - 0.012 * np.exp(-(x / 0.07) ** 2) * (y < 0)
    return np.minimum(top - z, z - 0.168)


def radial_rings(tree, axis, loose, sides=36, step=0.01, outward=True):
    """Rings round a polyline axis: each point where a ray from the axis leaves the skin
    (`outward`) plus loose(point, angle)."""
    axis = G.resample(np.asarray(axis, float), step)
    T = np.gradient(axis, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    rings = []
    for c, u in zip(axis, T):
        ref = np.array([0, -1.0, 0]) if abs(u[1]) < 0.9 else np.array([1.0, 0, 0])
        e1 = ref - (ref @ u) * u
        e1 /= np.linalg.norm(e1)
        e2 = np.cross(u, e1)
        ring = []
        for j in range(sides):
            a = 2 * math.pi * j / sides
            d = e1 * math.cos(a) + e2 * math.sin(a)
            loc, _ = G.cast(tree, c, d, 0.4)
            r = np.linalg.norm(loc - c) if loc is not None else 0.04
            ring.append(c + d * (r + loose(c, d, r)))
        rings.append(ring)
    return np.array(rings)


def trousers(skin, Lc):
    """Loose black cargo trousers: closed tubes round each leg and the hips (the skin's radius
    plus a looseness, a straight leg below the knee), united by a voxel remesh, then cut low on
    the hips and above the boots (sakura.py tucks the hem into each rig's boots)."""
    tree = G.bvh(skin)

    def loose_leg(c, d, r):
        z = c[2]
        lo = np.interp(z, [0.1, 0.2, 0.25, 0.42, 0.55, 0.8, 0.9], [0.022, 0.027, 0.024, 0.022, 0.02, 0.016, 0.012])
        rmin = np.interp(z, [0.1, 0.2, 0.26, 0.32, 0.45, 0.55], [0.066, 0.069, 0.071, 0.066, 0.064, 0.0])
        return max(lo, rmin - r)

    def loose_hip(c, d, r):
        back = max(0.0, d[1])  # a little roomier over the seat
        return float(np.interp(c[2], [0.84, 0.9, 0.95, 1.04], [0.014, 0.011, 0.008, 0.007]))

    solids = []
    for side in ("Left", "Right"):
        hip, knee, ank = Lc[side + "UpLeg"], Lc[side + "Leg"], Lc[side + "Foot"]
        axis = [hip + np.array([0, 0, 0.02]), (hip + knee) / 2, knee, (knee + ank) / 2, ank + np.array([0, 0, 0.03])]
        rings = radial_rings(tree, axis, loose_leg)
        solids.append(G.loft(rings, f"src-pants-{side}"))
    pel = Lc["Hips"]
    axis = [np.array([0, pel[1] + 0.005, 0.84]), np.array([0, pel[1] - 0.005, 1.05])]
    solids.append(G.loft(radial_rings(tree, axis, loose_hip, sides=48), "src-pants-hips"))
    o = G.join(solids, "src-trousers")
    G.remesh(o, 0.006)
    G.smooth(o, 4, 0.5, keep_boundary=False)
    # Drape: the seat hangs straight down from the buttocks to the back of the thigh, and the
    # front from the hips over the groin (the hull, side by side, down each leg).
    P = S.verts(o)
    for sign, z0, z1 in ((-1, 0.76, 0.97),):  # (front only: the seat stays close, owner)
        m = (np.sign(P[:, 1] - Lc["Hips"][1]) == sign) & (P[:, 2] > z0) & (P[:, 2] < z1)
        fade = lambda Q, z0=z0, z1=z1: np.clip(np.minimum(Q[:, 2] - z0, z1 - Q[:, 2]) / 0.06, 0, 1)
        envelope(P, m, 0, 2, sign, fade, 0.005)
    # The seat slimmer than her curve (owner, 2026-12-02: "should it be this big there"): the
    # back from the hips to the thigh drawn toward the pelvis (the skin under it is removed,
    # all but the margin under the waistband, which stays inside).
    yc = Lc["Hips"][1]
    back = P[:, 1] > yc
    zf = np.interp(P[:, 2], [0.72, 0.8, 0.87, 0.93, 0.98], [1.0, 0.9, 0.84, 0.92, 1.0])
    P[back, 1] = yc + (P[back, 1] - yc) * zf[back]
    S.set_verts(o, P)
    G.smooth(o, 3, 0.5, keep_boundary=False)
    G.iso_cut(o, trouser_field)
    G.smooth_boundary(o, 6, 0.5)
    G.smooth(o, 2, 0.4)
    G.triangulate(o)
    return o


# ---- belt, pouches, straps, holster, knee pads -----------------------------------------------


def outer_tree(objs):
    return G.bvh(objs)


def belt(pants):
    """A 4 cm webbing belt on the trousers' waistband (closed band, 6 mm), its buckle in front
    and two pouches on the left hip, one on the right."""
    tree = G.bvh(pants)
    band = G.ring_band(tree, (0, 0.01, 0.90), (0, 0.01, 1.0), 0.33, 0.70, 0.0015, 0.0055, "src-belt", sides=56, rows=4)
    parts = [band]
    loc, nor = G.cast(tree, (0, -0.5, 0.952), (0, 1, 0), 1.0)
    bt = G.bvh(band)
    loc, nor = G.cast(bt, (0, -0.5, 0.952), (0, 1, 0), 1.0)
    buckle = G.box(loc + nor * 0.004, (1, 0, 0), (0, 0, 1), nor, (0.058, 0.046, 0.012), "src-buckle", bevel=0.003)
    parts.append(buckle)
    for az, w, h, dep in ((62, 0.085, 0.10, 0.034), (100, 0.075, 0.09, 0.03), (-70, 0.085, 0.10, 0.034)):
        a = math.radians(az)
        d = np.array([math.sin(a), -math.cos(a), 0])
        c, n = G.outer_point(tree, (0, 0.01, 0.915), d, 0.5)
        parts.append(G.patch_solid(tree, c, n, (0, 0, 1), w, h, dep, f"src-pouch{az}", n=6, m=7, round_=5))
    return parts


def leg_gear(pants, Lc):
    """Right thigh: a drop-leg holster (pistol in it) on two straps; left thigh: the pink strap
    from the belt and its band; knee pads."""
    tree = G.bvh(pants)
    out = []
    hip, knee = Lc["RightUpLeg"], Lc["RightLeg"]
    for t in (0.42, 0.68):
        out.append(G.ring_band(tree, hip, knee, t, t + 0.085, 0.001, 0.004, f"src-legstrap{t}", sides=28, rows=3))
    d = np.array([-0.92, -0.38, 0])
    d /= np.linalg.norm(d)
    c, n = G.outer_point(tree, hip + (knee - hip) * 0.55, d, 0.5)
    out.append(G.patch_solid(tree, c + np.array([0, 0, 0.0]), n, (0, 0, 1), 0.095, 0.20, 0.042, "src-holster", n=9, m=12, round_=4, lift=0.003))
    # The pistol's grip out of the holster's top, angled back.
    top = c + n * 0.03 + np.array([0, 0.012, 0.105])
    out.append(G.box(top, np.cross(n, (0, 0, 1)), (0, 0.35, 1), n, (0.03, 0.075, 0.028), "src-grip", bevel=0.004))
    # Left: pink drop strap from the belt to a band round the thigh.
    lh, lk = Lc["LeftUpLeg"], Lc["LeftLeg"]
    out.append(G.ring_band(tree, lh, lk, 0.48, 0.56, 0.001, 0.004, "src-thighband", sides=28, rows=3))
    a, _ = G.outer_point(tree, (0.075, 0.0, 0.93), np.array([0.25, -1, 0]) / np.linalg.norm([0.25, -1, 0]), 0.5)
    b, _ = G.outer_point(tree, lh + (lk - lh) * 0.5, np.array([0.55, -0.85, 0]) / np.linalg.norm([0.55, -0.85, 0]), 0.5)
    path = G.resample(np.array([a, (a + b) / 2, b]), 0.012)
    L, N, D = G.nearest(tree, path, 0.2)
    out.append(G.ribbon(L, N, 0.032, 0.004, "src-dropstrap", lift=0.0015))
    for side in ("Left", "Right"):
        k = Lc[side + "Leg"]
        c, n = G.outer_point(tree, k + np.array([0, 0, 0.01]), np.array([0, -1.0, 0]), 0.5)
        out.append(G.patch_solid(tree, c, n, (0, 0, 1), 0.105, 0.135, 0.024, f"src-kneepad-{side}", n=7, m=8,
                                 round_=3, lift=0.002))
    return out


def harness(skin, top, pants, belt_band):
    """H harness: from the belt up the front over the top, over the shoulders, down the back."""
    tree = G.bvh([skin, top, pants, belt_band])
    out = []
    for sx in (1, -1):
        spec = [(0.082 * sx, 0.955, "front", 0), (0.085 * sx, 1.07, "front", 0), (0.098 * sx, 1.2, "front", 0),
                (0.098 * sx, 1.32, "front", 0), (0.1 * sx, 0, "top", 0.025), (0.09 * sx, 1.33, "back", 0),
                (0.075 * sx, 1.15, "back", 0), (0.072 * sx, 0.965, "back", 0)]
        path, N = surface_path(tree, spec, step=0.03)
        out.append(G.ribbon(path, N, 0.03, 0.0035, f"src-harness-{'L' if sx > 0 else 'R'}", lift=0.0025))
    return out


def dog_tags(skin, top):
    tree = G.bvh([skin, top])
    spec = [(0.0, 1.425, "back", 0), (0.05, 1.43, "back", 0), (0.062, 1.41, "front", 0), (0.04, 1.35, "front", 0),
            (0.0, 1.302, "front", 0), (-0.04, 1.35, "front", 0), (-0.062, 1.41, "front", 0), (-0.05, 1.43, "back", 0),
            (0.0, 1.425, "back", 0)]
    path, N = surface_path(tree, spec, step=0.028)
    L, N2, D = G.nearest(tree, path, 0.2)
    path = L + N2 * 0.003
    chain = G.tube(path, 0.0016, "src-chain", sides=4, normals=N2, cap=True)
    tags = []
    c, n = G.cast(tree, (0.0, -0.5, 1.283), (0, 1, 0), 1.0)
    for k, (dx, rot) in enumerate(((-0.006, -8), (0.008, 10))):
        a = math.radians(rot)
        up = np.array([math.sin(a), 0, math.cos(a)])
        across = np.cross(up, n)
        tags.append(G.box(c + n * (0.004 + 0.003 * k) + np.array([dx, 0, -0.006 * k]), across, up, n,
                          (0.022, 0.038, 0.002), f"src-tag{k}", bevel=0.003))
    return [chain] + tags


def arm_gear(skin, Lc):
    """Arm bands on both upper arms; bracers from mid forearm to the wrist."""
    tree = G.bvh(skin)
    out = []
    for side in ("Left", "Right"):
        sh, el, wr = Lc[side + "Arm"], Lc[side + "ForeArm"], Lc[side + "Hand"]
        out.append(G.ring_band(tree, sh, el, 0.42, 0.56, 0.0015, 0.005, f"src-armband-{side}", sides=24, rows=3))
        out.append(G.ring_band(tree, el, wr, 0.42, 0.93, 0.0015, 0.0045, f"src-bracer-{side}", sides=24, rows=3))
    return out


# ---- the face -------------------------------------------------------------------------------------


def face_shape(skin, J):
    """Owner, 2026-12-02: a more attractive face, as the concept: fuller lips with lifted corners,
    a slimmer nose, higher cheekbones, a narrower V jaw and a defined chin, the eyes' outer
    corners tilted up. Small moves (millimetres) on the head's skin only, smooth falloffs."""
    part = part_of_faces(skin)
    headv = np.zeros(len(skin.data.vertices), bool)
    for p, k in zip(skin.data.polygons, part):
        if k == "head":
            headv[list(p.vertices)] = True
    P = S.verts(skin)
    N = G.vertex_normals(skin)
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    front = headv & (y < 0.0)
    eyeL, eyeR = J["CC_Base_L_Eye"], J["CC_Base_R_Eye"]
    ez = (eyeL[2] + eyeR[2]) / 2
    bump = lambda d, r: np.exp(-(d / r) ** 2)
    D_ = np.zeros_like(P)
    # Lips: forward and taller about the mouth line; corners lifted.
    zm = ez - 0.077
    lips = front & (np.abs(x) < 0.032) & (np.abs(z - zm) < 0.022)
    w = bump(x, 0.022) * bump(z - zm, 0.011) * lips
    D_[:, 1] -= 0.0009 * w
    D_[:, 2] += (z - zm) * 0.08 * w
    corner = bump(np.abs(x) - 0.024, 0.006) * bump(z - zm, 0.008) * front
    D_[:, 2] += 0.0009 * corner
    # Nose: slimmer (bridge and wings).
    nose = front & (z > zm + 0.018) & (z < ez + 0.004)
    D_[:, 0] -= x * 0.1 * bump(x, 0.02) * nose * np.clip((ez + 0.004 - z) / 0.02, 0, 1)
    # Cheekbones: up and out under the outer eye.
    for sx, e in ((1, eyeL), (-1, eyeR)):
        c = e + np.array([0.012 * sx, -0.01, -0.022])
        w = bump(np.linalg.norm(P - c, axis=1), 0.016) * front
        D_ += N * (0.0016 * w)[:, None]
        D_[:, 2] += 0.0008 * w
        # The outer eye corner up (a gentle cat eye).
        oc = e + np.array([0.016 * sx, -0.008, 0.0])
        w = bump(np.linalg.norm(P - oc, axis=1), 0.007) * headv
        D_[:, 2] += 0.0008 * w
    # Jaw: in toward a V below the cheeks, the chin a touch forward and narrower.
    jaw = headv
    # Full under the cheeks down to the jaw line, back to nothing on the neck (no step).
    t = np.clip((zm + 0.01 - z) / 0.05, 0, 1) * np.clip((z - (zm - 0.085)) / 0.03, 0, 1)
    D_[:, 0] -= x * 0.09 * t * jaw * np.clip((np.abs(x) - 0.01) / 0.02, 0, 1)
    # Hollows under the cheekbones.
    for sx, e in ((1, eyeL), (-1, eyeR)):
        c = e + np.array([0.022 * sx, -0.004, -0.05])
        w = bump(np.linalg.norm(P - c, axis=1), 0.014) * front
        D_ -= N * (0.0013 * w)[:, None]
    chin = front & (np.abs(x) < 0.025) & (z < zm - 0.02) & (z > zm - 0.06)
    D_[:, 1] -= 0.0012 * bump(x, 0.015) * chin
    D_[:, 0] -= x * 0.06 * chin
    S.set_verts(skin, P + D_)


def lashes(skin, J):
    """Solid upper lashes along each upper lid (no alpha cards in the game's material): a thin
    closed wedge curling up and out, longest at the outer corner, on the head."""
    import bmesh
    part = part_of_faces(skin)
    bm = bmesh.new()
    bm.from_mesh(skin.data)
    bm.faces.ensure_lookup_table()
    P = S.verts(skin)
    out = []
    for key, sx in (("L", 1), ("R", -1)):
        ec = J[f"CC_Base_{key}_Eye"]
        pts = []
        for e in bm.edges:
            lf = e.link_faces
            if len(lf) == 1 and part[lf[0].index] == "head":
                for v in e.verts:
                    if np.linalg.norm(P[v.index] - ec) < 0.022 and P[v.index][2] > ec[2] - 0.001:
                        pts.append(P[v.index])
        if len(pts) < 4:
            continue
        up = np.unique(np.round(np.array(pts), 6), axis=0)
        up = up[np.argsort(up[:, 0] * sx)]
        path = G.resample(G.catmull(up, 40), 0.0018)
        n = len(path)
        s = np.linspace(0, 1, n)
        length = np.interp(s, [0, 0.3, 0.75, 1.0], [0.0016, 0.003, 0.0045, 0.0055])
        out_dir = np.array([0.35 * sx, -0.75, 0.55])
        rings = []
        for i, p in enumerate(path):
            d = out_dir * (0.4 + 0.6 * s[i]) + np.array([0, -0.6, 0.9]) * (1 - s[i])
            d /= np.linalg.norm(d)
            base = p + np.array([0, -0.0006, 0.0004])
            tip = base + d * length[i]
            th = np.array([0, 0.25, 0.97]) * 0.0007
            rings.append([base - th, tip, base + th])
        o = G.loft(np.array(rings), f"src-lash-{key}")
        G.rigid(o, {"Head": 1.0})
        out.append(o)
    bm.free()
    return out


# ---- boots ------------------------------------------------------------------------------------------


def combat_boot(sides=28):
    """A chunky lace-up combat boot as one closed solid (normalised: toes to -y, the sole on z 0,
    length 1): lug sole with a welt, a rounded toe box, the instep rising into a shaft, a rolled
    collar; inside the collar a short lining down to a closed floor (the tucked trouser hem
    sits in it). UVs: u round the boot (the laces' front at u 0.5), v up it. sakura.py fits it
    to each rig's own foot."""
    H = 0.82

    def outline(yf, yb, wf, wb, z, n=sides, flare=1.0):
        pts = []
        for k in range(n):
            # u = 0 at the heel, 0.5 at the toe (the front), back to the heel.
            u = k / n
            phi = 2 * math.pi * u
            cy, a = (yf + yb) / 2, (yb - yf) / 2
            c, s = math.cos(phi), math.sin(phi)
            y = cy + a * np.sign(c) * abs(c) ** (2 / 2.6)
            t = (y - yf) / max(yb - yf, 1e-6)  # 0 front .. 1 back
            w = wf + (wb - wf) * t
            x = w * np.sign(s) * abs(s) ** (2 / 2.6) * flare
            pts.append((x, y, z))
        return pts

    rings = []
    # (z, toe y, heel y, front half-width, back half-width)
    prof = [(0.0, -0.5, 0.5, 0.19, 0.16), (0.035, -0.515, 0.515, 0.2, 0.17), (0.075, -0.515, 0.515, 0.2, 0.17),
            (0.085, -0.5, 0.5, 0.185, 0.155), (0.13, -0.47, 0.49, 0.18, 0.15), (0.18, -0.41, 0.48, 0.17, 0.145),
            (0.25, -0.29, 0.46, 0.155, 0.14), (0.33, -0.15, 0.44, 0.14, 0.13), (0.42, -0.04, 0.42, 0.128, 0.122),
            (0.52, 0.02, 0.41, 0.12, 0.118), (0.63, 0.04, 0.405, 0.12, 0.118), (0.74, 0.045, 0.405, 0.123, 0.12),
            (H, 0.04, 0.41, 0.13, 0.127)]
    for z, yf, yb, wf, wb in prof:
        rings.append(outline(yf, yb, wf, wb, z))
    # Collar rolled in, then the lining down to the floor.
    z, yf, yb, wf, wb = prof[-1]
    for dz, ins in ((0.012, 0.018), (0.0, 0.03), (-0.08, 0.032), (-0.16, 0.032)):
        rings.append(outline(yf + ins, yb - ins, wf - ins, wb - ins, z + dz))
    rings = np.array(rings)
    o = G.loft(rings, "src-boot")
    return o, H
