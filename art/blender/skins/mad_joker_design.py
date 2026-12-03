"""
Mad Joker's outfit, designed in the fighter's bind space (mad_joker.py fits it all to both rigs
with his own weights, as Sakura Rogue's): owner's brief and reference image (2026-12-03).

Every garment and accessory is a closed solid (or a shell whose edges turn into the surface
under it), so nothing shows through at any angle; skin under a garment is removed except a
margin under its edges, drawn in so it cannot poke through.

The fighter's bind space (metres, z up, facing -y): hips 1.072, neck 1.646, head joint 1.724,
eyes 1.796 (y -0.066), nose tip 1.735 (y -0.119), mouth ~1.70, chin ~1.67, top of head 1.903;
shoulder (arm) joint x 0.207 z 1.566, elbow 0.408 / 1.45, wrist 0.623 / 1.325 (an A pose).
"""
import math
import bmesh
import bpy
import numpy as np
from mathutils import Vector

import skinlib as S
import sakura_geo as G
import sakura_design as D

ARM_BONES = D.ARM_BONES
HEAD_BONES = D.HEAD_BONES


# ---- landmarks --------------------------------------------------------------------------------


def head_marks(skin, J):
    """Face landmarks from the skin itself (the head part) and his joints."""
    part = D.part_of_faces(skin)
    P = S.verts(skin)
    hv = np.zeros(len(P), bool)
    for p, k in zip(skin.data.polygons, part):
        if k == "head":
            hv[list(p.vertices)] = True
    H = P[hv]
    eL, eR = J["CC_Base_L_Eye"], J["CC_Base_R_Eye"]
    mid = H[np.abs(H[:, 0]) < 0.006]
    band = lambda z0, z1: mid[(mid[:, 2] > z0) & (mid[:, 2] < z1)]
    nose = band(eL[2] - 0.09, eL[2] - 0.03)
    nose = nose[nose[:, 1].argmin()]
    chin = band(eL[2] - 0.15, eL[2] - 0.11)
    chin = chin[chin[:, 1].argmin()]
    marks = {"eyeL": eL, "eyeR": eR, "eyes": (eL + eR) / 2, "nose": nose, "chin": chin,
             "top": np.array([0.0, 0.0, H[:, 2].max()]), "centre": np.array([0.0, 0.004, eL[2] - 0.006])}
    for s, sx in (("L", 1), ("R", -1)):
        ear = H[(H[:, 0] * sx > 0.068) & (H[:, 2] > eL[2] - 0.09) & (H[:, 2] < eL[2] + 0.03) & (H[:, 1] > -0.03) & (H[:, 1] < 0.06)]
        lobe = ear[ear[:, 2].argmin()] if len(ear) else np.array([0.075 * sx, 0.01, eL[2] - 0.06])
        top = ear[ear[:, 2].argmax()] if len(ear) else np.array([0.075 * sx, 0.02, eL[2] + 0.01])
        out = ear[np.abs(ear[:, 0]).argmax()] if len(ear) else lobe
        marks["ear" + s] = {"lobe": lobe, "top": top, "out": out, "pts": ear}
    return marks


# ---- the body ---------------------------------------------------------------------------------


def bulk_arms(skin, Lc, upper=1.13, fore=1.10):
    """Heavier arms, as the reference (massive biceps and forearms): each arm vertex moved out
    from the arm's own axis, the upper arm 13 %, the forearm 10 %, faded in from the deltoid and
    out before the wrist (the hand, the shoulder seam and the armpit stay as they are)."""
    part = D.part_of_faces(skin)
    P = S.verts(skin)
    armv = np.zeros(len(P), bool)
    for p, k in zip(skin.data.polygons, part):
        if k in ("arm",):
            armv[list(p.vertices)] = True
    out = P.copy()
    for side, sx in (("Left", 1), ("Right", -1)):
        a, e, w = Lc[side + "Arm"], Lc[side + "ForeArm"], Lc[side + "Hand"]
        sel = armv & (P[:, 0] * sx > 0.12)
        for (p0, p1, k, f_in, f_out) in ((a, e, upper, (0.1, 0.32), (1.05, 1.2)), (e, w, fore, (-0.2, -0.1), (0.72, 0.9))):
            u = p1 - p0
            L = np.linalg.norm(u)
            t = ((P - p0) @ u) / (L * L)
            foot = p0 + t[:, None] * u
            r = P - foot
            inside = sel & (t > -0.25) & (t < 1.25)
            fin = np.clip((t - f_in[0]) / (f_in[1] - f_in[0]), 0, 1)
            fout = np.clip((f_out[1] - t) / (f_out[1] - f_out[0]), 0, 1)
            amt = (k - 1) * fin * fout
            # The elbow: where both segments reach, the larger push (no crease at the joint).
            push = r * amt[:, None]
            better = inside & (np.linalg.norm(push, axis=1) > np.linalg.norm(out - P, axis=1))
            out[better] = P[better] + push[better]
    S.set_verts(skin, out)
    G.smooth(skin, 2, 0.35, mask=armv, keep_boundary=True)


# ---- the mask -----------------------------------------------------------------------------------
# Built on a grid in the head's own angles round a point behind the nose (az: 0 ahead, + to his
# left; el: up), each grid point where a ray from there meets the skin, then smoothed (a rigid
# mask does not follow the lips or the nostrils) and lifted off the face.

MASK_AZ = (-96.0, 96.0, 2.4)
MASK_EL = (-64.0, 34.0, 2.2)


def mask_edges(az):
    a = np.abs(az)
    top = np.interp(a, [0, 8, 14, 24, 36, 48, 62, 76, 90, 96], [21, 18, 13, 11, 13, 15, 12, 5, -2, -6])
    bottom = np.interp(a, [0, 25, 45, 62, 78, 90, 96], [-60, -58, -50, -40, -28, -20, -16])
    return top, bottom


def mask_field(az, el):
    """> 0 inside the mask (degrees to the nearest edge, roughly)."""
    top, bottom = mask_edges(az)
    return np.minimum.reduce([top - el, el - bottom, 92.0 - np.abs(az)])


def grin(az, el):
    """The grin's opening: (upper lip el, lower lip el) at az; NaN outside its width."""
    a = np.abs(az)
    w = 58.0
    up = -9.5 + 10.0 * (a / w) ** 2.2
    lo = -33.0 + 26.0 * (a / w) ** 2.0
    return up, lo, a < w


def mask_relief(az, el):
    """Radial relief (metres) on the smoothed mask surface: the grin's cavity, the rolled lips
    round it, round cheeks pushed up by the smile, the smile folds and a pointed chin."""
    up, lo, inw = grin(az, el)
    mid = (up + lo) / 2
    half = np.maximum((up - lo) / 2, 0.5)
    g = 1 - np.abs(el - mid) / half  # 1 at the bite line, 0 on the lips, < 0 outside
    inside = inw & (g > 0)
    rel = np.zeros_like(az)
    rel = np.where(inside, -0.0085 * np.clip(g * 4, 0, 1), rel)
    lip = inw & (g <= 0) & (g > -0.45)
    rel = np.where(lip, 0.0028 * np.sin(np.clip(-g / 0.45, 0, 1) * np.pi), rel)
    for sx in (1, -1):
        d2 = ((az - 33 * sx) / 15) ** 2 + ((el - 1) / 11) ** 2
        rel += 0.0065 * np.exp(-d2)
        # Smile folds: from beside the nose down and out to the grin's corners.
        fold = np.abs((el - 6) + (np.abs(az) - 14) * 0.55) < 2.0
        rel -= 0.0018 * (fold & (az * sx > 12) & (az * sx < 44) & (el > -6) & (el < 12))
    rel += 0.0025 * np.exp(-((az / 14) ** 2 + ((el + 50) / 7) ** 2))
    return rel


def mask(skin, marks):
    """The half-mask (nose to under the chin, cheek to cheek, in front of the ears) as a shell
    5 mm off the face, its rim turned in to meet the skin; returns (mask, teeth, info)."""
    part = D.part_of_faces(skin)
    head = G.duplicate_faces(skin, "tmp-head", part == "head")
    tree = G.bvh(head)
    C = np.array([0.0, marks["nose"][1] + 0.115, marks["nose"][2]])
    AZ = np.arange(*MASK_AZ)
    EL = np.arange(*MASK_EL)
    A, E = np.meshgrid(AZ, EL)
    dirs = np.stack([np.sin(np.radians(A)) * np.cos(np.radians(E)), -np.cos(np.radians(A)) * np.cos(np.radians(E)),
                     np.sin(np.radians(E))], -1)
    R = np.full(A.shape, np.nan)
    for i in range(A.shape[0]):
        for j in range(A.shape[1]):
            # From outside in: the outermost skin (the head part also has the inside of the
            # lips and the mouth's corners behind them).
            loc, _ = G.cast(tree, C + dirs[i, j] * 0.3, -dirs[i, j], 0.3)
            if loc is not None:
                R[i, j] = np.linalg.norm(loc - C)
    # Holes (rays through the nostrils or past the ear): filled from their neighbours.
    from scipy import ndimage
    bad = ~np.isfinite(R)
    if bad.any():
        _, (iy, ix) = ndimage.distance_transform_edt(bad, return_indices=True)
        R = R[iy, ix]
    # Rigid: the face's dips bridged (a running max over a few degrees, then smoothed) and at
    # least 4 mm off everywhere.
    Rm = ndimage.grey_dilation(R, size=(3, 3))
    Rm = ndimage.gaussian_filter(Rm, (1.6, 1.6), mode="nearest")
    Rm = np.maximum(Rm + 0.0045, R + 0.004)
    Rm = ndimage.gaussian_filter(Rm, (0.8, 0.8), mode="nearest")
    Rm = np.maximum(Rm, R + 0.0035)
    f = mask_field(A, E)
    # A muzzle: the mask stands off the mouth and chin (room for the grin's cavity in front of
    # his lips), blended out toward the cheeks and the nose.
    Rm = Rm + 0.0065 * np.exp(-((A / 40) ** 2 + ((E + 24) / 16) ** 2))
    Rm = ndimage.gaussian_filter(Rm, (0.7, 0.7), mode="nearest")
    rel = mask_relief(A, E)
    Rm = np.maximum(Rm + rel * np.clip(f / 6, 0, 1), R + 0.0022)
    # The rim: the last 4 degrees roll in to 1 mm under the skin.
    rim = np.clip(f / 4.0, 0, 1)
    Rm = R - 0.001 + (Rm - R + 0.001) * (rim * (2 - rim))
    P = C + dirs * Rm[..., None]
    rows, cols = A.shape
    verts = P.reshape(-1, 3)
    faces = []
    for i in range(rows - 1):
        for j in range(cols - 1):
            faces.append((i * cols + j, i * cols + j + 1, (i + 1) * cols + j + 1, (i + 1) * cols + j))
    m = G.obj_from("src-mask", verts, faces)
    # UVs: the mask's own angles (u across, v up), for the paint.
    uvs = []
    for poly in m.data.polygons:
        for vi in poly.vertices:
            i, j = divmod(vi, cols)
            uvs.append(((A[i, j] - MASK_AZ[0]) / (MASK_AZ[1] - MASK_AZ[0]), (E[i, j] - MASK_EL[0]) / (MASK_EL[1] - MASK_EL[0])))
    m.data.uv_layers.active.data.foreach_set("uv", np.array(uvs, float).ravel())
    # Cut to the outline along the field (angles from each vertex's own direction).
    def field(Q):
        D_ = Q - C
        az = np.degrees(np.arctan2(D_[:, 0], -D_[:, 1]))
        el = np.degrees(np.arcsin(np.clip(D_[:, 2] / np.linalg.norm(D_, axis=1), -1, 1)))
        return mask_field(az, el)
    G.iso_cut(m, field)
    G.smooth_boundary(m, 4, 0.5)
    G.recalc_outward(m)
    # Facing out (away from C): flip if the first face points in.
    m.data.update()
    p0 = m.data.polygons[len(m.data.polygons) // 2]
    if np.dot(np.array(p0.normal), np.array(p0.center) - C) < 0:
        bm = bmesh.new()
        bm.from_mesh(m.data)
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.to_mesh(m.data)
        bm.free()
    G.triangulate(m)
    bpy.data.objects.remove(head)
    teeth = mask_teeth(C, A, E, R, Rm)
    return m, teeth, {"C": C, "az": A, "el": E, "R": R, "Rm": Rm, "field": field}


def mask_teeth(C, A, E, R, Rm):
    """Long, uneven teeth in the grin's cavity: an upper row hanging from the upper lip and a
    lower row standing on the lower lip, meeting at the bite (each a tapered, rounded prism)."""
    from scipy.interpolate import RegularGridInterpolator
    rad = RegularGridInterpolator((E[:, 0], A[0]), R, bounds_error=False, fill_value=None)
    surf = RegularGridInterpolator((E[:, 0], A[0]), Rm, bounds_error=False, fill_value=None)
    dir_of = lambda az, el: np.array([math.sin(math.radians(az)) * math.cos(math.radians(el)),
                                      -math.cos(math.radians(az)) * math.cos(math.radians(el)), math.sin(math.radians(el))])
    rng = np.random.default_rng(7)
    teeth = []
    for row in ("upper", "lower"):
        n = 12 if row == "upper" else 11
        span = 52.0 if row == "upper" else 47.0
        centres = np.linspace(-span, span, n) + (0 if row == "upper" else span / (n - 1) / 2 * 0.0)
        for k, az in enumerate(centres):
            up, lo, inw = grin(np.array([az]), np.array([0.0]))
            up, lo = float(up[0]), float(lo[0])
            bite = (up + lo) / 2 + rng.uniform(-1.2, 1.2)
            width = (2 * span / (n - 1)) * 0.78 * (1 - 0.3 * (abs(az) / span) ** 2) * rng.uniform(0.9, 1.06)
            if row == "upper":
                e0, e1 = up + 1.0, bite + 0.4
            else:
                e0, e1 = lo - 1.0, bite - 0.4
            # Root, middle, tip: on the cavity's back (the lip surface minus a few mm), the tip
            # pointed a little.
            pts, rads = [], []
            for t, wk in ((0.0, 1.0), (0.6, 0.95), (1.0, 0.62)):
                el = e0 + (e1 - e0) * t
                rs = float(surf([[el, az]])[0]) - float(np.clip(mask_relief(np.array([az]), np.array([el]))[0], -1, 0)) - 0.0018
                pts.append(C + dir_of(az, el) * rs)
                rads.append(math.radians(width / 2) * rs * wk)
            path = G.resample(G.catmull(pts, 12), 0.004)
            r = np.interp(np.linspace(0, 1, len(path)), [0, 0.55, 1.0], rads)
            nrm = np.array([dir_of(az, (e0 + e1) / 2)] * len(path))
            t_ = G.tube(path, r, f"src-tooth-{row}{k}", sides=6, flat=0.55, normals=nrm)
            # Which row (for the far levels' stand-in: one hull per row, mad_joker.py stand_in).
            a = t_.data.attributes.new("tooth_row", "INT", "POINT")
            a.data.foreach_set("value", [0 if row == "upper" else 1] * len(t_.data.vertices))
            teeth.append(t_)
    return G.join(teeth, "src-teeth")


def nose_ball(marks, mask_obj):
    """The red foam nose on the mask's nose: a slightly flattened ball."""
    tree = G.bvh(mask_obj)
    n = marks["nose"]
    loc, nor = G.cast(tree, n + np.array([0, -0.2, 0.0]), (0, 1, 0), 0.3)
    base = loc if loc is not None else n + np.array([0, -0.006, 0])
    r = 0.0205
    c = base + np.array([0, -r * 0.55, -0.002])
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=r, location=tuple(c))
    o = bpy.context.active_object
    o.name = "src-nose"
    o.scale = (1.0, 0.92, 0.94)
    bpy.ops.object.transform_apply(scale=True)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def mask_strap(skin, marks, mask_info):
    """A dark elastic strap from the mask's upper corners back over the tops of the ears and
    round the back of the head."""
    part = D.part_of_faces(skin)
    head = G.duplicate_faces(skin, "tmp-head2", part == "head")
    tree = G.bvh(head)
    eye = marks["eyes"]
    ctrl = []
    for sx in (-1, 1):
        side = [(0.074, -0.03, eye[2] - 0.058), (0.08, -0.004, eye[2] - 0.012), (0.076, 0.03, eye[2] + 0.006),
                (0.058, 0.066, eye[2] + 0.006)]
        side = [np.array([x * sx, y, z]) for x, y, z in side]
        # Right side front to back, the back of the head, left side back to front.
        ctrl += side if sx < 0 else side[::-1]
        if sx < 0:
            ctrl.append(np.array([0.0, 0.088, eye[2] + 0.004]))
    path = G.resample(G.catmull(np.array(ctrl), 120), 0.009)
    L, N, Dd = G.nearest(tree, path, 0.1)
    bpy.data.objects.remove(head)
    return G.ribbon(L, N, 0.016, 0.0022, "src-strap", lift=0.0015)


# ---- hair: two red tufts like horns ---------------------------------------------------------


def tufts(skin, marks, seed=3):
    """Two red tufts standing up off the shaved scalp above the temples like horns (the
    reference): thick gelled locks from a round root patch converging on one tip that leans out
    and back, the outer locks shorter (solid locks: no alpha cards to shimmer)."""
    part = D.part_of_faces(skin)
    head = G.duplicate_faces(skin, "tmp-head3", part == "head")
    tree = G.bvh(head)
    C = marks["centre"]
    rng = np.random.default_rng(seed)
    locks = []
    for sx in (1, -1):
        base_dir = np.array([0.52 * sx, -0.3, 0.8])
        base_dir /= np.linalg.norm(base_dir)
        b0, n0 = G.outer_point(tree, C, base_dir, 0.3)
        e1 = np.cross(n0, [0, 1.0, 0])
        e1 /= np.linalg.norm(e1)
        e2 = np.cross(n0, e1)
        horn = np.array([0.55 * sx, 0.12, 1.0])
        horn /= np.linalg.norm(horn)
        tip = b0 + horn * 0.06
        n = 13
        for k in range(n):
            ang = k * 2.39996 + rng.uniform(-0.2, 0.2)  # sunflower spread over the root patch
            rr = 0.016 * math.sqrt((k + 0.5) / n)
            off = (e1 * math.cos(ang) + e2 * math.sin(ang)) * rr
            root, nr = [a[0] for a in G.nearest(tree, np.array([b0 + off]), 0.05)[:2]]
            inner = 1 - rr / 0.016
            reach = 0.55 + 0.45 * inner  # outer locks stop short of the tip
            jit = rng.normal(0, 0.004, 3)
            end = root + (tip + jit - root) * reach
            ctrl = [root - nr * 0.004, root + nr * 0.008 + (end - root) * 0.3, root + (end - root) * 0.7 + off * 0.25, end]
            path = G.resample(G.catmull(ctrl, 14), 0.0085)
            r = np.interp(np.linspace(0, 1, len(path)), [0, 0.4, 1.0], [0.0068, 0.0055, 0.0007])
            locks.append(G.tube(path, r, f"src-lock{sx}{k}", sides=5, flat=0.8, normals=np.repeat(n0[None], len(path), 0),
                                twist=0.1))
    bpy.data.objects.remove(head)
    return G.join(locks, "src-tufts")


def earrings(marks):
    """His left ear: a small silver hoop through the lobe and a stud up in the helix."""
    out = []
    lobe = marks["earL"]["lobe"]
    out.append(G.torus(lobe + np.array([0.002, -0.001, -0.0045]), (0, 1, 0.2), 0.0058, 0.0011, "src-hoop", seg=14, sides=5))
    top = marks["earL"]["top"]
    st = top + np.array([0.001, -0.004, -0.012])
    bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=5, radius=0.0022, location=tuple(st))
    o = bpy.context.active_object
    o.name = "src-stud"
    out.append(o)
    return out


# ---- tank top -----------------------------------------------------------------------------------


def tank_edge(P):
    """The top's upper edge by azimuth round the torso (0 front, 90 side, 180 back): a scoop
    neck in front, deep armholes at the sides, a higher back neck (the straps are added along
    paths over the shoulders)."""
    th = np.degrees(np.abs(np.arctan2(P[:, 0], -(P[:, 1] - 0.0))))
    return np.interp(th, [0, 10, 20, 28, 34, 40, 50, 60, 75, 90, 115, 135, 150, 165, 180],
                     [1.462, 1.466, 1.478, 1.492, 1.5, 1.48, 1.43, 1.395, 1.375, 1.37, 1.38, 1.43, 1.49, 1.53, 1.54])


def tank_strap_paths(tree):
    out = []
    for sx in (1, -1):
        spec = [(0.112 * sx, 1.43, "front", 0), (0.106 * sx, 1.5, "front", 0), (0.104 * sx, 1.56, "front", 0),
                (0.11 * sx, 0, "top", 0.012), (0.106 * sx, 1.56, "back", 0), (0.11 * sx, 1.49, "back", 0),
                (0.12 * sx, 1.43, "back", 0)]
        out.append(D.surface_path(tree, spec)[0])
    return out


def tank_field(P, paths, hem=1.05):
    r = np.hypot(P[:, 0], P[:, 1] * 1.2)
    f = np.minimum.reduce([P[:, 2] - hem, tank_edge(P) - P[:, 2], 0.265 - r])
    for path in paths:
        f = D.smax(f, 0.029 - G.dist_to_path(P, path), 0.02)
    return f


def tank_top(skin, budget=1500):
    """The off-white ribbed tank top: scoop neck, wide straps, deep armholes, down into the
    trousers; hung off the chest (the fabric bridges the pecs and falls straight over the abs,
    not into them); 3 mm thick, closed."""
    tree = G.bvh(skin)
    paths = tank_strap_paths(tree)
    vdom = D.dominant(skin)
    fdom = D.face_dominant(skin, vdom)
    part = D.part_of_faces(skin)
    C = G.face_centres(skin)
    keep = np.array([pt == "body" or (pt == "arm" and not D.has(d, ARM_BONES)) or (pt == "leg" and not D.has(d, D.LEG_BONES))
                     for pt, d in zip(part, fdom)])
    keep &= (C[:, 2] > 1.0) & (C[:, 2] < 1.68)
    keep &= np.array([not D.has(d, ARM_BONES + HEAD_BONES[:5]) for d in fdom])
    top = G.duplicate_faces(skin, "src-top", keep)
    field = lambda Q: tank_field(Q, paths)
    G.triangulate(top)
    G.iso_cut(top, field)
    G.smooth_boundary(top, 8, 0.5)
    G.decimate_to(top, int(budget * 0.75))
    P = S.verts(top)
    N = G.vertex_normals(top)
    P0 = P + N * 0.005
    P = P0.copy()
    for _ in range(2):
        D.envelope(P, (P[:, 1] < 0) & (np.abs(P[:, 0]) < 0.17) & (P[:, 2] > 1.06) & (P[:, 2] < 1.44), 2, 0, -1,
                   lambda Q: np.clip((0.17 - np.abs(Q[:, 0])) / 0.05, 0, 1) * np.clip(np.minimum(Q[:, 2] - 1.06, 1.44 - Q[:, 2]) / 0.03, 0, 1), 0.005)
        D.envelope(P, (P[:, 1] < 0) & (np.abs(P[:, 0]) < 0.15) & (P[:, 2] > 1.1) & (P[:, 2] < 1.42), 0, 2, -1,
                   lambda Q: np.clip((0.15 - np.abs(Q[:, 0])) / 0.05, 0, 1) * np.clip(np.minimum(Q[:, 2] - 1.1, 1.42 - Q[:, 2]) / 0.04, 0, 1), 0.005)
    lift = P0[:, 1] - P[:, 1]
    nbr = G.neighbours(top)
    for _ in range(12):
        lift = np.array([0.5 * lift[i] + 0.5 * lift[nb].mean() if nb else lift[i] for i, nb in enumerate(nbr)])
    P[:, 1] = np.minimum(P0[:, 1] - lift, P0[:, 1])
    S.set_verts(top, P)
    G.smooth(top, 2, 0.3)
    # Never into the skin (the decimated sheet cut into the small of the back).
    P, _ = S.push_out(S.verts(top), tree, 0.0045, reach=0.03)
    S.set_verts(top, P)
    G.solid_shell(top, 0.003, offset=-1.0)
    G.triangulate(top)
    return top, field, paths


# ---- trousers -----------------------------------------------------------------------------------


def trouser_top(P):
    """The waistband's height round the hips (low in front under the belly, higher at the
    back)."""
    th = np.degrees(np.abs(np.arctan2(P[:, 0], -P[:, 1])))
    return np.interp(th, [0, 60, 120, 180], [1.112, 1.118, 1.132, 1.138])


def trouser_field(P, low=0.205):
    return np.minimum(trouser_top(P) - P[:, 2], P[:, 2] - low)


def trousers(skin, Lc, top=None):
    """Loose camo cargo trousers: closed tubes round each leg and the hips (the skin's radius
    plus a looseness, straight from the knee down), united by a voxel remesh, the front draped
    from the belly over the groin, cut at the waist and above the boots (mad_joker.py tucks the
    hems into each rig's boots); round the waist they go over the tank top's tucked hem."""
    tree = G.bvh(skin)
    wtree = G.bvh([skin, top]) if top is not None else tree

    def loose_leg_of(sx):
        def loose_leg(c, d, r):
            z = c[2]
            lo = np.interp(z, [0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1.0], [0.028, 0.028, 0.022, 0.02, 0.02, 0.016, 0.012])
            rmin = np.interp(z, [0.15, 0.3, 0.42, 0.55, 0.62], [0.07, 0.072, 0.07, 0.066, 0.0])
            # Toward the other leg the cloth hangs close (no web between the knees).
            inward = float(np.clip(-sx * d[0], 0, 1))
            lo *= 1 - 0.8 * inward
            rmin *= 1 - 0.14 * inward
            return max(lo, rmin - r, 0.004)
        return loose_leg

    def loose_hip(c, d, r):
        return float(np.interp(c[2], [0.92, 0.98, 1.05, 1.14], [0.018, 0.015, 0.012, 0.011]))

    solids = []
    for side in ("Left", "Right"):
        hip, knee, ank = Lc[side + "UpLeg"], Lc[side + "Leg"], Lc[side + "Foot"]
        axis = [hip + np.array([0, 0, 0.03]), (hip + knee) / 2, knee, (knee + ank) / 2, ank + np.array([0, 0, 0.04])]
        solids.append(G.loft(D.radial_rings(tree, axis, loose_leg_of(1 if side == "Left" else -1)), f"src-pants-{side}"))
    pel = Lc["Hips"]
    axis = [np.array([0, pel[1] + 0.005, 0.9]), np.array([0, pel[1], 1.16])]
    solids.append(G.loft(D.radial_rings(wtree, axis, loose_hip, sides=48), "src-pants-hips"))
    o = G.join(solids, "src-trousers")
    G.remesh(o, 0.0065)
    G.smooth(o, 4, 0.5, keep_boundary=False)
    P = S.verts(o)
    m = (P[:, 1] < pel[1]) & (P[:, 2] > 0.82) & (P[:, 2] < 1.1)
    D.envelope(P, m, 0, 2, -1, lambda Q: np.clip(np.minimum(Q[:, 2] - 0.82, 1.1 - Q[:, 2]) / 0.06, 0, 1), 0.005)
    S.set_verts(o, P)
    G.smooth(o, 3, 0.5, keep_boundary=False)
    G.iso_cut(o, trouser_field)
    G.smooth_boundary(o, 6, 0.5)
    G.smooth(o, 2, 0.4)
    G.triangulate(o)
    return o


def cargo_pocket(pants, Lc, side="Left"):
    """A cargo pocket with its flap on the outside of the thigh."""
    tree = G.bvh(pants)
    hip, knee = Lc[side + "UpLeg"], Lc[side + "Leg"]
    sx = 1 if side == "Left" else -1
    d = np.array([0.97 * sx, -0.25, 0])
    d /= np.linalg.norm(d)
    c, n = G.outer_point(tree, hip + (knee - hip) * 0.52, d, 0.5)
    body = G.patch_solid(tree, c, n, (0, 0, 1), 0.15, 0.17, 0.022, f"src-pocket-{side}", n=7, m=8, round_=6, lift=0.001)
    flap = G.patch_solid(G.bvh([pants, body]), c + np.array([0, 0, 0.068]), n, (0, 0, 1), 0.158, 0.052, 0.006,
                         f"src-flap-{side}", n=6, m=3, round_=8, lift=0.0005)
    return [body, flap]


# ---- sourced meshes -----------------------------------------------------------------------------

SRC = __import__("os").path.join(__import__("os").path.dirname(__import__("os").path.abspath(__file__)), "sources")


def import_src(folder, name, scale=1.0):
    """A downloaded model (sources/<folder>, licence in its license.txt) as one mesh in metres."""
    import os
    objs = S.bake_world(S.import_gltf(os.path.join(SRC, folder, "scene.gltf")))
    ms = [o for o in objs if o.type == "MESH"]
    o = G.join(ms, name) if len(ms) > 1 else ms[0]
    o.name = name
    S.set_verts(o, S.verts(o) * scale)
    while len(o.data.uv_layers) > 1:
        o.data.uv_layers.remove(o.data.uv_layers[1])
    return o


def face_components(o):
    """A connected-piece label per face."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    rows, cols = [], []
    for p in o.data.polygons:
        vs = list(p.vertices)
        for a, b in zip(vs, vs[1:] + vs[:1]):
            rows.append(a)
            cols.append(b)
    n = len(o.data.vertices)
    A = coo_matrix((np.ones(len(rows)), (rows, cols)), shape=(n, n))
    _, lab = connected_components(A, directed=False)
    return np.array([lab[p.vertices[0]] for p in o.data.polygons])


def keep_faces(o, keep):
    G.delete_faces(o, ~np.asarray(keep, bool))
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


# ---- battle belt (Falcon B1, bronelovec... see docs/FPS-MAD-JOKER.md) -----------------------------


def battle_belt(pants, Lc):
    """The Falcon B1 belt (its padded ring and front buckle; the MOLLE loops are in its texture)
    wrapped onto the trousers' waist: each point keeps its height on the belt (scaled to 5.5 cm)
    and its distance off the belt's inner face, round the trousers' own waist at its azimuth."""
    o = import_src("falcon", "src-belt", 0.01)
    lab = face_components(o)
    C = G.face_centres(o)
    sizes = np.bincount(lab)
    inside = np.array([np.all(np.abs(C[lab == c][:, :2]).max(0) < [0.23, 0.19]) for c in range(len(sizes))])
    ring = np.argsort(-(sizes * inside))[:2]  # the padded belt and its inner liner
    keep = np.isin(lab, ring)
    for c in range(len(sizes)):
        m = lab == c
        Q = C[m]
        if Q[:, 1].max() < -0.148 and np.abs(Q[:, 0]).max() < 0.056:  # the buckle's pieces
            keep |= m
    keep_faces(o, keep)
    lab = face_components(o)
    P = S.verts(o)
    vring = np.zeros(len(P), bool)
    sizes = np.bincount(lab)
    big = np.argsort(-sizes)[:2]
    for p, l in zip(o.data.polygons, lab):
        if l in big:
            vring[list(p.vertices)] = True
    zc = (P[vring, 2].min() + P[vring, 2].max()) / 2
    th = np.arctan2(P[:, 0], -P[:, 1])
    r = np.hypot(P[:, 0], P[:, 1])
    bins = 120
    bi = ((th + math.pi) / (2 * math.pi) * bins).astype(int) % bins
    rin = np.full(bins, np.nan)
    for b in range(bins):
        m = vring & (bi == b)
        if m.any():
            rin[b] = r[m].min()
    ok = np.isfinite(rin)
    idx = np.arange(bins)
    rin = np.interp(idx, idx[ok], rin[ok], period=bins)
    from scipy.ndimage import uniform_filter1d
    rin = uniform_filter1d(rin, 5, mode="wrap")
    tree = G.bvh(pants)
    yc = Lc["Hips"][1]
    thd = np.degrees(np.abs(th))
    zt = np.interp(thd, [0, 60, 120, 180], [1.112, 1.118, 1.132, 1.138]) - 0.03
    newz = zt + (P[:, 2] - zc) * 0.7
    out = np.zeros_like(P)
    for i in range(len(P)):
        d = np.array([math.sin(th[i]), -math.cos(th[i]), 0.0])
        loc, _ = G.outer_point(tree, (0, yc, newz[i]), d, 0.5)
        R = np.hypot(loc[0], loc[1] - yc) if loc is not None else rin[bi[i]]
        rr = R + 0.0015 + (r[i] - rin[bi[i]]) * 0.8
        out[i] = (d[0] * rr, yc + d[1] * rr, newz[i])
    S.set_verts(o, out)
    o["image"] = __import__("os").path.join(SRC, "falcon", "textures", "material_baseColor.jpeg")
    return o


def shell_holder(belt, Lc, az=64):
    """Four red 12-gauge shells (kamsz's shell) in an elastic holder on his left hip, the
    reference's red row on the belt."""
    tree = G.bvh(belt)
    a = math.radians(az)
    d = np.array([math.sin(a), -math.cos(a), 0])
    zb = np.interp(az, [0, 60, 120, 180], [1.112, 1.118, 1.132, 1.138]) - 0.03
    c, n = G.outer_point(tree, (0, Lc["Hips"][1], zb), d, 0.5)
    holder = G.patch_solid(tree, c, n, (0, 0, 1), 0.112, 0.042, 0.009, "src-shellholder", n=9, m=4, round_=8, lift=0.001)
    side = np.cross((0, 0, 1.0), n)
    side /= np.linalg.norm(side)
    src = import_src("shell", "tmp-shells")
    lab = face_components(src)
    C = G.face_centres(src)
    first = lab[np.argmin(np.linalg.norm(C - [0, 0, 0.033], axis=1))]
    keep_faces(src, lab == first)
    G.decimate_to(src, 110)
    Q = S.verts(src)
    Q -= [(Q[:, 0].min() + Q[:, 0].max()) / 2, (Q[:, 1].min() + Q[:, 1].max()) / 2, Q[:, 2].min()]
    shells = []
    for k in range(4):
        s = src.copy()
        s.data = src.data.copy()
        G.link(s)
        s.name = f"src-shell{k}"
        base = c + n * 0.0185 + side * (k - 1.5) * 0.0255 + np.array([0, 0, -0.032])
        S.set_verts(s, Q * [1.0, 1.0, 0.95] + base)
        shells.append(s)
    bpy.data.objects.remove(src)
    sh = G.join(shells, "src-shells")
    sh["image"] = __import__("os").path.join(SRC, "shell", "textures", "M_ShotgunShell12Gauge_Red_baseColor.png")
    return [holder, sh]


def pouch_box(tree, origin, direction, size, name, flap=0.045):
    """A boxy pouch (flat front, bevelled) standing on the surface hit from `origin` along
    `direction`, its back sunk 6 mm into it (no gap under its edges), and its lid flap."""
    c, n = G.cast(tree, origin, direction, 1.2)
    n = np.array([n[0], n[1], n[2] * 0.3])
    n /= np.linalg.norm(n)
    up = np.array([0, 0, 1.0]) - n[2] * n
    up /= np.linalg.norm(up)
    x = np.cross(up, n)
    w, h, d = size
    box = G.box(c + n * (d / 2 - 0.006), x, up, n, (w, h, d), f"src-{name}", bevel=0.005)
    lid = G.box(c + n * (d - 0.006 + 0.0025) + up * (h / 2 - flap / 2 + 0.002), x, up, n, (w + 0.004, flap, 0.005),
                f"src-{name}-flap", bevel=0.002)
    return [box, lid]


# ---- chest rig ----------------------------------------------------------------------------------


def chest_rig(skin, top):
    """The tan chest rig across the belly: a placard hugging the torso with four tall magazine
    pouches (flaps over them), a horizontal pouch (bronelovec's tactical pouch) on each side, a
    band round the back, olive H straps over the shoulders with an adjuster on each."""
    tree = G.bvh([skin, top])
    c, n = G.cast(tree, (0, -0.6, 1.232), (0, 1, 0), 1.2)
    panel = G.patch_solid(tree, c, (0, -1, 0), (0, 0, 1), 0.31, 0.16, 0.012, "src-rig", n=15, m=6, round_=10, lift=0.004)
    ptree = G.bvh(panel)
    out = [panel]
    for k, x in enumerate((-0.111, -0.037, 0.037, 0.111)):
        out += pouch_box(ptree, (x, -0.6, 1.228), (0, 1, 0), (0.07, 0.135, 0.044), f"magpouch{k}")
    # The side pouches: the sourced pouch, its long side round the ribs.
    mp = import_src("magpouch", "tmp-mp")
    G.decimate_to(mp, 520)
    Q0 = S.verts(mp)
    Q0 -= (Q0.min(0) + Q0.max(0)) / 2
    for sx in (1, -1):
        a = math.radians(84 * sx)
        d = np.array([math.sin(a), -math.cos(a), 0])
        cc, nn = G.outer_point(tree, (0, 0.0, 1.22), d, 0.5)
        o = mp.copy()
        o.data = mp.data.copy()
        G.link(o)
        o.name = f"src-sidepouch{'L' if sx > 0 else 'R'}"
        t = np.cross((0, 0, 1.0), nn)
        t /= np.linalg.norm(t)
        Q = Q0 * [0.72, 1.0, 1.0]
        # pouch x (long) -> round the body, -y (its front) -> out, z -> up
        W = cc + nn * (0.031 + 0.004) + Q[:, 0:1] * t + (-Q[:, 1:2]) * nn + Q[:, 2:3] * np.array([0, 0, 1.0])
        S.set_verts(o, W)
        if np.dot(np.cross(t, -nn), [0, 0, 1]) < 0:  # a mirror: faces back out
            bm = bmesh.new()
            bm.from_mesh(o.data)
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
            bm.to_mesh(o.data)
            bm.free()
        o["image"] = __import__("os").path.join(SRC, "magpouch", "textures", "Scene_-_Root_baseColor.png")
        out.append(o)
    bpy.data.objects.remove(mp)
    # The back band (round the whole torso; in front it is under the placard).
    band = G.ring_band(G.bvh(top), (0, 0.01, 1.0), (0, 0.01, 1.4), 0.46, 0.555, 0.0045, 0.004, "src-rigband", sides=48, rows=3)
    out.append(band)
    # H straps from the placard's top corners over the shoulders down to the band at the back.
    stree = G.bvh([skin, top, panel, band])
    for sx in (1, -1):
        spec = [(0.098 * sx, 1.296, "front", 0), (0.1 * sx, 1.38, "front", 0), (0.104 * sx, 1.47, "front", 0),
                (0.11 * sx, 0, "top", 0.02), (0.1 * sx, 1.49, "back", 0), (0.08 * sx, 1.38, "back", 0),
                (0.075 * sx, 1.27, "back", 0), (0.08 * sx, 1.212, "back", 0)]
        path, N = D.surface_path(stree, spec, step=0.02)
        out.append(G.ribbon(path, N, 0.044, 0.004, f"src-hstrap-{'L' if sx > 0 else 'R'}", lift=0.003))
        cc, nn = G.cast(stree, (0.1 * sx, -0.6, 1.4), (0, 1, 0), 1.2)
        out.append(G.box(cc + nn * 0.009, (1, 0, 0), (0, 0, 1), nn, (0.05, 0.03, 0.007), f"src-adjuster-{'L' if sx > 0 else 'R'}",
                         bevel=0.002))
    return out


# ---- the chain and the grenades -----------------------------------------------------------------


def link_ring(c, T, U, a, b, r, sides=3, seg=6):
    """One chain link: an elongated ring in the plane of T (long) and U, its wire r thick."""
    W = np.cross(T, U)
    P, F = [], []
    for i in range(seg):
        t = 2 * math.pi * i / seg
        p = c + T * a * math.cos(t) + U * b * math.sin(t)
        rad = (T * math.cos(t) / a * b + U * math.sin(t))
        rad /= np.linalg.norm(rad)
        for j in range(sides):
            s = 2 * math.pi * j / sides
            P.append(p + rad * r * math.cos(s) + W * r * math.sin(s))
    for i in range(seg):
        for j in range(sides):
            a0, b0 = i * sides + j, i * sides + (j + 1) % sides
            c0, d0 = ((i + 1) % seg) * sides + (j + 1) % sides, ((i + 1) % seg) * sides + j
            F.append((a0, b0, c0, d0))
    return P, F


def grenade(top, out_n, name):
    """An original egg-shaped frag (olive body with a fuze, spoon and pull ring), hung by its ring
    at `top` with its body out along `out_n` and down."""
    down = np.array([0, 0, -1.0])
    n = np.asarray(out_n, float)
    n = n - n @ down * down
    n /= np.linalg.norm(n)
    side = np.cross(down, n)
    body_c = top + down * 0.05 + n * 0.004
    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=7, radius=0.026, location=tuple(body_c))
    body = bpy.context.active_object
    body.scale = (1.0, 1.0, 1.12)
    bpy.ops.object.transform_apply(scale=True)
    fz = body_c + np.array([0, 0, 0.026 * 1.12 + 0.006])
    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.0085, depth=0.016, location=tuple(fz))
    fuze = bpy.context.active_object
    spoon = G.box(body_c + n * 0.024 + np.array([0, 0, 0.012]), side, (0, 0.0, 1.0), n, (0.011, 0.05, 0.003), "tmp-spoon")
    rp, rf = link_ring(fz + np.array([0, 0, 0.012]), np.array([0, 0, 1.0]), side, 0.009, 0.009, 0.0012, sides=3, seg=8)
    ring = G.obj_from("tmp-ring", rp, rf)
    G.recalc_outward(ring)
    g = G.join([body, fuze, spoon, ring], name)
    for p in g.data.polygons:
        p.use_smooth = True
    return g


def chain(skin, top, straps):
    """A heavy silver curb chain round his neck hanging onto the chest, three frags hanging off
    it at the front (the reference): links where it is seen (the front), a twisted rope of the
    same weight round the back of the neck under the collar of the straps."""
    tree = G.bvh([skin, top] + list(straps))
    half = [(0.0, 1.572, "back", 0), (0.05, 1.566, "back", 0), (0.078, 1.548, "back", 0), (0.084, 1.52, "front", 0),
            (0.058, 1.45, "front", 0), (0.032, 1.41, "front", 0), (0.0, 1.396, "front", 0)]
    spec = half + [(-x, z, s, y) for x, z, s, y in half[-2::-1]]
    path, N = D.surface_path(tree, spec, step=0.004)
    L, N2, Dd = G.nearest(tree, path, 0.2)
    path = G.resample(L, 0.0128)
    L, N2, Dd = G.nearest(tree, path, 0.2)
    path = L + N2 * 0.0078
    T, Nf, Bn = G.frames_along(path, N2)
    P, F = [], []
    front = (path[:, 1] < -0.0) & (path[:, 2] < 1.53)
    back_idx = np.nonzero(~front)[0]
    for i in np.nonzero(front)[0]:
        U = Nf[i] if i % 2 == 0 else Bn[i]
        lp, lf = link_ring(path[i], T[i], U, 0.0085, 0.0052, 0.0018)
        off = len(P)
        P += lp
        F += [tuple(off + k for k in f) for f in lf]
    lk = G.obj_from("src-chainlinks", P, F)
    G.recalc_outward(lk)
    parts = [lk]
    # The back: rope through the non-front samples (contiguous run through the back centre).
    if len(back_idx) > 2:
        seq = np.r_[back_idx[back_idx > len(path) // 2], back_idx[back_idx <= len(path) // 2]]
        # (The loop starts and ends at the back's centre: drop the repeated point.)
        keep = np.r_[True, np.linalg.norm(np.diff(path[seq], axis=0), axis=1) > 1e-4]
        seq = seq[keep]
        parts.append(G.tube(path[seq] - Nf[seq] * 0.004, 0.0032, "src-chainback", sides=5, normals=Nf[seq], twist=0.9))
    nades = []
    lo = int(np.argmin(path[:, 2]))
    for k, dx in enumerate((-0.05, 0.0, 0.05)):
        i = int(np.argmin(np.linalg.norm(path - (path[lo] + [dx, 0, 0]), axis=1)))
        nades.append(grenade(path[i] + Nf[i] * 0.004 + np.array([0, 0, -0.004 if dx else -0.012]), Nf[i], f"src-grenade{k}"))
    return parts + nades


# ---- right thigh rig -----------------------------------------------------------------------------


def thigh_rig(pants, Lc, belt):
    """Right thigh: a drop-leg panel on two straps with two stacked pouches, hung off the belt."""
    tree = G.bvh(pants)
    hip, knee = Lc["RightUpLeg"], Lc["RightLeg"]
    d = np.array([-0.8, -0.6, 0])
    d /= np.linalg.norm(d)
    c, n = G.outer_point(tree, hip + (knee - hip) * 0.42, d, 0.5)
    out = [G.patch_solid(tree, c, n, (0, 0, 1), 0.13, 0.23, 0.009, "src-legpanel", n=8, m=10, round_=6, lift=0.004)]
    ptree = G.bvh(out[0])
    for k, dz in enumerate((0.055, -0.05)):
        o = c + [0, 0, dz]
        out += pouch_box(ptree, o + n * 0.3, -n, (0.11, 0.088, 0.038), f"legpouch{k}", flap=0.036)
    for t in (0.3, 0.62):
        out.append(G.ring_band(tree, hip, knee, t, t + 0.06, 0.0012, 0.004, f"src-legstrap{t}", sides=28, rows=3))
    # The drop strap from the belt's bottom edge to the panel's top.
    btree = G.bvh([pants, belt])
    a, _ = G.outer_point(btree, (-0.1, Lc["Hips"][1], 1.06), np.array([-0.55, -0.83, 0]) / np.linalg.norm([-0.55, -0.83, 0]), 0.5)
    b = c + np.array([0, 0, 0.1])
    path = G.resample(np.array([a, (a + b) / 2, b]), 0.012)
    L, N, Dd = G.nearest(G.bvh([pants, belt, out[0]]), path, 0.2)
    out.append(G.ribbon(L, N, 0.034, 0.004, "src-dropstrap", lift=0.003))
    return out


# ---- wrist gear ----------------------------------------------------------------------------------


def spikes(tree_obj, a, b, t, count, r, h, name, phase=0.0):
    """A ring of pyramid studs round the axis a->b at fraction t, on tree_obj's outer surface."""
    tree = G.bvh(tree_obj)
    a, b = np.asarray(a, float), np.asarray(b, float)
    u = (b - a) / np.linalg.norm(b - a)
    ref = np.array([0, -1.0, 0]) if abs(u[1]) < 0.9 else np.array([1.0, 0, 0])
    e1 = ref - (ref @ u) * u
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(u, e1)
    c = a + (b - a) * t
    P, F = [], []
    for k in range(count):
        ang = 2 * math.pi * (k + phase) / count
        d = e1 * math.cos(ang) + e2 * math.sin(ang)
        loc, nor = G.outer_point(tree, c, d, 0.2)
        if loc is None:
            continue
        nrm = d
        s1 = u
        s2 = np.cross(nrm, s1)
        base = loc - nrm * 0.001
        o = len(P)
        for q in range(4):
            qa = math.pi / 4 + q * math.pi / 2
            P.append(base + (s1 * math.cos(qa) + s2 * math.sin(qa)) * r)
        P.append(loc + nrm * h)
        F += [(o, o + 1, o + 4), (o + 1, o + 2, o + 4), (o + 2, o + 3, o + 4), (o + 3, o, o + 4), (o + 3, o + 2, o + 1, o)]
    s = G.obj_from(name, P, F, smooth=False)
    G.recalc_outward(s)
    return s


def wrist_gear(skin, Lc):
    """Left wrist: a wide black leather cuff with two rows of steel spikes. Right wrist: a
    narrower studded band and a silver chain bracelet above it."""
    tree = G.bvh(skin)
    out = []
    el, wr = Lc["LeftForeArm"], Lc["LeftHand"]
    cuff = G.ring_band(tree, el, wr, 0.74, 0.93, 0.0015, 0.0065, "src-cuff-L", sides=20, rows=4)
    out.append(cuff)
    out.append(spikes(cuff, el, wr, 0.79, 9, 0.0034, 0.0075, "src-spikes-L1"))
    out.append(spikes(cuff, el, wr, 0.88, 9, 0.0034, 0.0075, "src-spikes-L2", phase=0.5))
    el, wr = Lc["RightForeArm"], Lc["RightHand"]
    band = G.ring_band(tree, el, wr, 0.85, 0.93, 0.0015, 0.005, "src-band-R", sides=20, rows=3)
    out.append(band)
    out.append(spikes(band, el, wr, 0.89, 8, 0.0028, 0.0055, "src-spikes-R"))
    # The chain bracelet: links round the wrist above the band.
    a, b = np.asarray(el), np.asarray(wr)
    u = (b - a) / np.linalg.norm(b - a)
    c = a + (b - a) * 0.8
    e1 = np.array([0, -1.0, 0]) - (np.array([0, -1.0, 0]) @ u) * u
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(u, e1)
    P, F = [], []
    nl = 22
    for k in range(nl):
        ang = 2 * math.pi * k / nl
        d = e1 * math.cos(ang) + e2 * math.sin(ang)
        loc, _ = G.outer_point(tree, c, d, 0.2)
        if loc is None:
            continue
        p = loc + d * 0.0035
        T = np.cross(u, d)
        U = d if k % 2 == 0 else u
        lp, lf = link_ring(p, T, U, 0.0052, 0.0034, 0.0012, sides=3, seg=6)
        o = len(P)
        P += lp
        F += [tuple(o + q for q in f) for f in lf]
    br = G.obj_from("src-bracelet-R", P, F)
    G.recalc_outward(br)
    out.append(br)
    return out
