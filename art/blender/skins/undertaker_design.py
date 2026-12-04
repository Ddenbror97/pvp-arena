"""
The Undertaker — Reaper Marshal (mythic, Dark Frontier): designed in the fighter's bind space
(undertaker.py fits it all to both rigs with his own weights, as Mad Joker's). Owner's brief and
reference image, 2026-12-04.

Every garment and accessory is a closed solid (or a shell whose edges turn into the surface
under it), so nothing shows through at any angle; skin under a garment is removed except a
margin under its edges, drawn in so it cannot poke through.

The fighter's bind space (metres, z up, facing -y): hips 1.072, neck 1.646, head joint 1.724,
eyes 1.796 (y -0.066), nose tip 1.736 (y -0.119), chin 1.684, top of head 1.903; head 0.148
wide and 0.183 deep at the brow (1.84); shoulder (arm) joint x 0.207 z 1.566, elbow 0.408 /
1.45, wrist 0.623 / 1.325 (an A pose); hip joints x 0.099 z 1.052, knees 0.599, ankles 0.143.
"""
import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Vector

import skinlib as S
import sakura_geo as G
import sakura_design as D
import mad_joker_design as MD

SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "sources")
ARM_BONES = D.ARM_BONES
HEAD_BONES = D.HEAD_BONES


def headv_of(skin):
    part = D.part_of_faces(skin)
    hv = np.zeros(len(skin.data.vertices), bool)
    for p, k in zip(skin.data.polygons, part):
        if k == "head":
            hv[list(p.vertices)] = True
    return hv


def neighbours_bm(o):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    nb = [[e.other_vert(v).index for e in v.link_edges] for v in bm.verts]
    bm.free()
    return nb


# ---- his face ---------------------------------------------------------------------------------


def face_shape(skin, J):
    """His own face (owner: every skin its own face): the fighter's head reshaped by millimetres.
    A heavy, low brow ridge over deep-set eyes, the outer brow drawn down (a hard, level stare),
    high cheekbones with hollows under them, a longer, squarer jaw and chin under the mask, a
    straight, slightly broken nose bridge. The eyeballs, lids and the neck seam stay put; the
    displacement is smoothed over the surface."""
    hv = headv_of(skin)
    P = S.verts(skin)
    N = G.vertex_normals(skin)
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    eyeL, eyeR = J["CC_Base_L_Eye"], J["CC_Base_R_Eye"]
    ez = (eyeL[2] + eyeR[2]) / 2  # 1.796
    zm = ez - 0.088               # the lips' parting line (~1.708)
    front = np.clip((-y - 0.04) / 0.03, 0, 1) * hv
    g = lambda c, r: np.exp(-np.sum(((P - np.array(c)) / np.array(r)) ** 2, axis=1))
    D_ = np.zeros_like(P)
    for sx, e in ((1, eyeL), (-1, eyeR)):
        # The brow ridge: forward and down over the eye's outer two thirds, heavier than his.
        w = g((e[0] + 0.008 * sx, e[1] - 0.03, ez + 0.024), (0.024, 0.022, 0.008))
        D_[:, 1] -= 0.0034 * w * front
        D_[:, 2] -= 0.0016 * w * front
        # The inner brow drawn down toward the nose (a frown that does not let go).
        w = g((e[0] - 0.012 * sx, e[1] - 0.035, ez + 0.02), (0.01, 0.015, 0.006))
        D_[:, 2] -= 0.0018 * w * front
        D_[:, 1] -= 0.0012 * w * front
        # Deeper sockets: the skin between the brow and the upper lid set back.
        w = g((e[0], e[1] - 0.022, ez + 0.012), (0.014, 0.012, 0.005))
        D_[:, 1] += 0.0012 * w * front
        # Cheekbones high and wide, hollowed below.
        w = g((e[0] + 0.02 * sx, e[1] - 0.012, ez - 0.03), (0.018, 0.02, 0.011))
        D_ += N * (0.0028 * w * hv)[:, None]
        w = g((e[0] + 0.022 * sx, e[1] + 0.0, ez - 0.066), (0.015, 0.02, 0.015))
        D_ -= N * (0.0035 * w * hv)[:, None]
        # The jaw's angle out and down: square.
        w = g((0.06 * sx, -0.008, zm - 0.035), (0.016, 0.028, 0.018))
        D_[:, 0] += 0.0055 * sx * w * hv
        D_[:, 2] -= 0.003 * w * hv
    # Nose: a straight, high bridge with a small bump (an old break), the tip a touch lower.
    bridge = np.exp(-(x / 0.007) ** 2) * np.clip((ez + 0.012 - z) / 0.012, 0, 1) * np.clip((z - (ez - 0.045)) / 0.012, 0, 1)
    D_[:, 1] -= 0.003 * bridge * front
    bump = g((0.0015, -0.1, ez - 0.026), (0.006, 0.01, 0.006))
    D_[:, 1] -= 0.0018 * bump * front
    D_[:, 0] += 0.0008 * bump * front
    # A longer, firmer chin.
    low = np.clip((zm + 0.004 - z) / 0.035, 0, 1) * np.clip((z - (zm - 0.08)) / 0.025, 0, 1) * front
    D_[:, 2] -= 0.004 * low
    chin = g((0, -0.09, zm - 0.042), (0.024, 0.02, 0.014))
    D_[:, 1] -= 0.003 * chin * front
    D_[:, 0] += x * 0.18 * chin * front
    keep = np.minimum(np.linalg.norm(P - eyeL, axis=1), np.linalg.norm(P - eyeR, axis=1))
    D_ *= np.clip((keep - 0.015) / 0.008, 0, 1)[:, None]
    nb = neighbours_bm(skin)
    for _ in range(4):
        D_ = np.stack([D_[i] * 0.5 + 0.5 * D_[n].mean(0) if n else D_[i] for i, n in enumerate(nb)])
    D_ *= hv[:, None]
    S.set_verts(skin, P + D_)


# ---- the skull mask -------------------------------------------------------------------------------
# A fitted lower-face mask of black cotton drill (the skull is printed on it, undertaker_tex),
# on MD.mask's grid of the head's own angles round a point behind the nose: from the bridge of
# the nose under the eyes down under the chin onto the throat (where the scarf takes over),
# cheek to cheek in front of the ears. Cloth, not plastic: it bridges the hollows a little (it
# is drawn taut over the nose and cheekbones), stands only 2.5 mm off, and gathers in soft folds
# along the jaw and under the chin.

MASK_AZ = (-98.0, 98.0, 2.2)
MASK_EL = (-70.0, 30.0, 2.0)


def mask_edges(az):
    a = np.abs(az)
    top = np.interp(a, [0, 6, 12, 20, 30, 42, 56, 70, 84, 92, 98], [19, 18, 14, 10.5, 9, 9.5, 9, 6, 0, -5, -9])
    bottom = np.interp(a, [0, 20, 40, 58, 72, 86, 98], [-66, -65, -60, -52, -42, -32, -26])
    return top, bottom


def mask_field(az, el):
    """> 0 inside the mask (degrees to the nearest edge, roughly)."""
    top, bottom = mask_edges(az)
    return np.minimum.reduce([top - el, el - bottom, 94.0 - np.abs(az)])


def mask_folds(az, el):
    """Radial relief (metres): soft folds where the cloth gathers (down and back along the jaw,
    across under the chin) and a slight sag below the nose."""
    rel = np.zeros_like(az)
    for sx in (1, -1):
        for k, off in enumerate((0, 9, 18)):
            # Folds running from the cheek down and back toward the jaw's angle.
            line = (el + 18 + off * 0.8) + (np.abs(az) - 40 - off) * 0.9
            band = np.exp(-(line / 2.6) ** 2) * (az * sx > 30) * (az * sx < 86) * (el < 4) * (el > -50)
            rel += 0.0011 * band * (1 - 0.25 * k)
    for off in (-44, -52, -59):
        rel += 0.0009 * np.exp(-((el - off) / 2.2) ** 2) * np.exp(-(az / 46) ** 2)
    rel -= 0.0012 * np.exp(-((az / 18) ** 2 + ((el + 6) / 5) ** 2))
    return rel


def mask(skin, marks):
    """The cloth mask as a surface ~2.5 mm off the face, its rim tucked 1 mm under the skin
    (MD.mask's construction, new outline and relief); returns (mask, info)."""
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
            loc, _ = G.cast(tree, C + dirs[i, j] * 0.3, -dirs[i, j], 0.3)
            if loc is not None:
                R[i, j] = np.linalg.norm(loc - C)
    from scipy import ndimage
    bad = ~np.isfinite(R)
    if bad.any():
        _, (iy, ix) = ndimage.distance_transform_edt(bad, return_indices=True)
        R = R[iy, ix]
    # Taut cloth: the hollows bridged (beside the nose, under the lower lip, the cheek hollows),
    # but not a hard shell: a smaller running max than MD's, then smoothed.
    Rm = ndimage.grey_dilation(R, size=(3, 3))
    Rm = ndimage.gaussian_filter(Rm, (1.2, 1.2), mode="nearest")
    Rm = np.maximum(Rm + 0.002, R + 0.0025)
    # Drawn taut from the nose tip down to the chin (no dip at the mouth).
    nose_tip = (np.abs(A) < 14) & (E > -30) & (E < 2)
    if nose_tip.any():
        Rm = np.maximum(Rm, ndimage.grey_dilation(R, size=(9, 3)) * nose_tip + 0.0015 * nose_tip)
    Rm = ndimage.gaussian_filter(Rm, (0.8, 0.8), mode="nearest")
    f = mask_field(A, E)
    Rm = np.maximum(Rm + mask_folds(A, E) * np.clip(f / 5, 0, 1), R + 0.002)
    rim = np.clip(f / 4.0, 0, 1)
    Rm = R - 0.001 + (Rm - R + 0.001) * (rim * (2 - rim))
    P = C + dirs * Rm[..., None]
    rows, cols = A.shape
    verts = P.reshape(-1, 3)
    faces = [(i * cols + j, i * cols + j + 1, (i + 1) * cols + j + 1, (i + 1) * cols + j)
             for i in range(rows - 1) for j in range(cols - 1)]
    m = G.obj_from("src-mask", verts, faces)
    uvs = []
    for poly in m.data.polygons:
        for vi in poly.vertices:
            i, j = divmod(vi, cols)
            uvs.append(((A[i, j] - MASK_AZ[0]) / (MASK_AZ[1] - MASK_AZ[0]), (E[i, j] - MASK_EL[0]) / (MASK_EL[1] - MASK_EL[0])))
    m.data.uv_layers.active.data.foreach_set("uv", np.array(uvs, float).ravel())

    def field(Q):
        D_ = Q - C
        az = np.degrees(np.arctan2(D_[:, 0], -D_[:, 1]))
        el = np.degrees(np.arcsin(np.clip(D_[:, 2] / np.linalg.norm(D_, axis=1), -1, 1)))
        return mask_field(az, el)
    G.iso_cut(m, field)
    G.smooth_boundary(m, 4, 0.5)
    G.recalc_outward(m)
    m.data.update()
    p0 = m.data.polygons[len(m.data.polygons) // 2]
    if np.dot(np.array(p0.normal), np.array(p0.center) - C) < 0:
        bm = bmesh.new()
        bm.from_mesh(m.data)
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.to_mesh(m.data)
        bm.free()
    # Cloth has a thickness: a 1.5 mm shell (its rim under the skin with the surface's).
    G.apply_mod(m, "SOLIDIFY", thickness=0.0015, offset=-1.0, use_rim=True, use_even_offset=False)
    G.triangulate(m)
    # (a corner of the cut outline can still throw a vertex out: back onto the surface)
    Pm = S.verts(m)
    far = np.linalg.norm(Pm - C, axis=1) > np.nanmax(Rm) + 0.01
    if far.any():
        nb = G.neighbours(m)
        for i in np.nonzero(far)[0]:
            ok = [k for k in nb[i] if not far[k]]
            if ok:
                Pm[i] = Pm[ok].mean(0)
        S.set_verts(m, Pm)
    bpy.data.objects.remove(head)
    return m, {"C": C, "az": A, "el": E, "R": R, "Rm": Rm, "field": field}


def mask_far(info, step=6, depth=0.006, edge=3.0):
    """The far levels' backing for the mask: a coarse sheet on the mask's grid (every `step`th
    row and column) `depth` under the face, over the mask's region and `edge` degrees beyond the
    skin's cut under it, so the skin's edge overlaps it. The mask is a 1.5 mm shell: at LOD3's
    6-7 cm the collapses fold it open, and the face under it is cut away (gap_check.py --lod 3,
    2026-12-04); this keeps the hole black. Only LOD2 and LOD3 draw it (undertaker.LOD_RANGE)."""
    C, A, E, R = info["C"], info["az"], info["el"], info["R"]
    rows = list(range(0, A.shape[0], step))
    cols = list(range(0, A.shape[1], step))
    if rows[-1] != A.shape[0] - 1:
        rows.append(A.shape[0] - 1)
    if cols[-1] != A.shape[1] - 1:
        cols.append(A.shape[1] - 1)
    a, e = np.radians(A[np.ix_(rows, cols)]), np.radians(E[np.ix_(rows, cols)])
    dirs = np.stack([np.sin(a) * np.cos(e), -np.cos(a) * np.cos(e), np.sin(e)], -1)
    P = C + dirs * (R[np.ix_(rows, cols)] - depth)[..., None]
    nr, nc = len(rows), len(cols)
    faces = [(i * nc + j, (i + 1) * nc + j, (i + 1) * nc + j + 1, i * nc + j + 1)
             for i in range(nr - 1) for j in range(nc - 1)]
    m = G.obj_from("src-maskfar", P.reshape(-1, 3), faces)

    def field(Q):
        D_ = Q - C
        az = np.degrees(np.arctan2(D_[:, 0], -D_[:, 1]))
        el = np.degrees(np.arcsin(np.clip(D_[:, 2] / np.linalg.norm(D_, axis=1), -1, 1)))
        return mask_field(az, el) - (7.0 - edge)
    G.iso_cut(m, field)
    G.recalc_outward(m)
    p0 = m.data.polygons[len(m.data.polygons) // 2]
    if np.dot(np.array(p0.normal), np.array(p0.center) - C) < 0:
        bm = bmesh.new()
        bm.from_mesh(m.data)
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.to_mesh(m.data)
        bm.free()
    G.triangulate(m)
    return m


# ---- hair -----------------------------------------------------------------------------------------
# Long, dark brown, slightly messy hair to the shoulders, out from under the hat: a closed curtain
# of hair round the back and sides (so nothing shows through between the locks) with separate
# locks laid over it, and two loose locks each side framing the face over the mask's edge.
# Solid geometry only (the game's material has no alpha); the scalp under the hat is painted.


def drape_radius(trees, centre, az, z, reach=0.45):
    """The outermost surface (of the given BVH trees) at azimuth az and height z, measured
    horizontally from the vertical line through `centre`."""
    d = np.array([math.sin(az), -math.cos(az), 0.0])
    best = 0.0
    for t in trees:
        o = np.array([centre[0], centre[1], z]) + d * reach
        loc, _ = G.cast(t, o, -d, reach)
        if loc is not None:
            best = max(best, float(np.hypot(loc[0] - centre[0], loc[1] - centre[1])))
    return best


def hair_profile(under, hc, a, top, z_end, step=0.008):
    """Where hair at azimuth a hangs, from under the band down: (z, r) samples. It falls (nearly)
    straight from the widest point above, lies on whatever is under it (head, collar, scarf,
    coat), and ends where it would have to spread out over a ledge (the shoulder) or at z_end."""
    zs, rs = [], []
    r = drape_radius(under, hc, a, top) + 0.005
    z = top
    while z > z_end:
        dr = drape_radius(under, hc, a, z)
        want = dr + 0.005 if dr > 0 else r
        if zs and want > r + 0.028:
            break  # a ledge: the hair rests on it and stops
        r = max(want, r - 0.25 * step)
        zs.append(z)
        rs.append(r)
        z -= step
    return np.array(zs), np.array(rs)


def hair(skin, marks, under, seed=7):
    """(curtain, locks): `under` are the BVH trees the hair lies over (head, coat collar, scarf)."""
    rng = np.random.default_rng(seed)
    hc = np.array([marks["centre"][0], marks["centre"][1] + 0.006, 0.0])
    top = marks["eyes"][2] + 0.034  # under the hat's band all round
    end = lambda a: np.interp(abs((math.degrees(a) + 180) % 360 - 180), [36, 60, 90, 130, 180],
                              [1.6, 1.585, 1.57, 1.535, 1.515])
    # The curtain: round the back and sides (azimuth 36..324: the face open), rows from under the
    # band down to each column's end, a ragged hem.
    cols, rows = 44, 14
    az0, az1 = math.radians(36), math.radians(324)
    prof = []
    for j in range(cols):
        a = az0 + (az1 - az0) * j / (cols - 1)
        zs, rs = hair_profile(under, hc, a, top, end(a) + 0.01 * math.sin(j * 1.9))
        prof.append((a, zs, rs))
    # Smooth the ends round the head (no single column hanging lower than its neighbours).
    zend = np.array([p[1][-1] for p in prof])
    for _ in range(3):
        zend = np.r_[zend[0], (zend[:-2] + 2 * zend[1:-1] + zend[2:]) / 4, zend[-1]]
    zend += 0.008 * np.sin(np.arange(cols) * 2.3)
    outer, inner = [], []
    for t in np.linspace(0, 1, rows):
        ro, ri = [], []
        for (a, zs, rs), ze in zip(prof, zend):
            z = top + (ze - top) * t
            r = np.interp(-z, -zs, rs)
            d = np.array([math.sin(a), -math.cos(a), 0.0])
            p = np.array([hc[0], hc[1], z]) + d * r
            ro.append(p + d * 0.0045)
            ri.append(p - d * 0.0015)
        outer.append(ro)
        inner.append(ri)
    curtain = loft_sheet(np.array(outer), np.array(inner), "src-hair-curtain")
    # Locks over it: flat, tapered strands, a slow wave, a few millimetres of jitter.
    specs = []
    n = 24
    for k in range(n):
        a = math.radians(40 + (320 - 40) * (k + rng.uniform(-0.35, 0.35)) / (n - 1))
        specs.append((a, 0.0055 + rng.uniform(0, 0.002), rng.uniform(-0.01, 0.025), 0.016 + rng.uniform(0, 0.006)))
    for sx in (1, -1):  # framing the face, in front of the ears, over the mask's edge
        for a_deg, lng in ((31, 0.05), (40, 0.035)):
            specs.append((math.radians(a_deg if sx > 0 else 360 - a_deg), 0.004, lng, 0.014))
    locks = []
    for i, (a, lift, longer, width) in enumerate(specs):
        d = np.array([math.sin(a), -math.cos(a), 0.0])
        zs, rs = hair_profile(under, hc, a, top, end(a) - longer)
        if len(zs) < 4:
            continue
        side = np.array([math.cos(a), math.sin(a), 0.0])
        path = []
        for t in np.linspace(0, 1, 8):
            z = zs[0] + (zs[-1] - 0.012 - zs[0]) * t
            r = np.interp(-z, -zs, rs) + lift * (0.6 + 0.6 * t)
            wav = 0.007 * math.sin(t * 4.5 + i * 1.3) * t
            path.append(np.array([hc[0], hc[1], z]) + d * r + side * wav)
        path = G.catmull(np.array(path), 10)
        w = np.interp(np.linspace(0, 1, len(path)), [0, 0.2, 0.75, 1.0], [width * 0.8, width, width * 0.8, 0.002])
        locks.append(G.tube(path, w, f"src-lock{i}", sides=4, flat=0.3, normals=np.repeat(d[None], len(path), 0)))
    return curtain, G.join(locks, "src-hair-locks")


def loft_sheet(outer, inner, name):
    """A closed slab from an outer and an inner grid (rows down, columns round): both faces, the
    two sides and the top and bottom edges."""
    k, m, _ = outer.shape
    P = np.concatenate([outer.reshape(-1, 3), inner.reshape(-1, 3)])
    off = k * m
    F = []
    for i in range(k - 1):
        for j in range(m - 1):
            a, b, c, d = i * m + j, i * m + j + 1, (i + 1) * m + j + 1, (i + 1) * m + j
            F.append((a, b, c, d))
            F.append((off + d, off + c, off + b, off + a))
    for i in range(k - 1):  # the two sides
        for j in (0, m - 1):
            a, b = i * m + j, (i + 1) * m + j
            F.append((a, b, off + b, off + a) if j == 0 else (b, a, off + a, off + b))
    for i in (0, k - 1):  # top and bottom
        for j in range(m - 1):
            a, b = i * m + j, i * m + j + 1
            F.append((b, a, off + a, off + b) if i == 0 else (a, b, off + b, off + a))
    o = G.obj_from(name, P, F)
    uvs = []
    for poly in o.data.polygons:
        for vi in poly.vertices:
            q = vi % off
            i, j = divmod(q, m)
            uvs.append((j / (m - 1), 1 - i / (k - 1)))
    o.data.uv_layers.active.data.foreach_set("uv", np.array(uvs, float).ravel())
    G.recalc_outward(o)
    return o


# ---- the hat ---------------------------------------------------------------------------------------


def cowboy_hat(head_tree, marks):
    """MadeByYeshe's leather cowboy hat (CC BY, `sources/cowboyhat`, as Whiskey Rose's) on his
    head, low over the eyes: turned front to back, the crown widened to his head and hair, sat
    just above the brow, tipped 5 degrees forward (the brim shades the eyes), every crown point
    at least 4 mm off the head and hair."""
    objs = S.bake_world(S.import_gltf(os.path.join(SRC, "cowboyhat", "scene.gltf")))
    hat = G.join(objs, "src-hat") if len(objs) > 1 else objs[0]
    hat.name = "src-hat"
    Q = S.verts(hat)
    Q = Q[:, [1, 0, 2]] * np.array([1.0, -1.0, 1.0])
    r = np.hypot(Q[:, 0] / 0.88, Q[:, 1])
    rc = 0.085
    kc, kb = 1.36, 1.08  # his head is a man's: a wider crown, the brim a little wider with it
    rn = np.where(r < rc, r * kc, rc * kc + (r - rc) * kb)
    k = np.where(r > 1e-6, rn / np.maximum(r, 1e-6), kc)
    Q[:, 0] *= k * 1.0
    Q[:, 1] *= k
    Q[:, 2] *= 1.2
    zmin = Q[:, 2].min()
    a = math.radians(5)  # the front down
    R = np.array([[1, 0, 0], [0, math.cos(a), -math.sin(a)], [0, math.sin(a), math.cos(a)]])
    Q = (Q - np.array([0, 0, zmin])) @ R.T
    Q += np.array([0.0, marks["centre"][1] - 0.006, marks["eyes"][2] + 0.026])
    S.set_verts(hat, Q)
    P = S.verts(hat)
    move = np.zeros_like(P)
    crown = np.hypot(P[:, 0], P[:, 1] - marks["centre"][1]) < 0.125
    for i in np.nonzero(crown)[0]:
        loc, nor, _, dist = head_tree.find_nearest(Vector(P[i]), 0.04)
        if loc is None:
            continue
        v = P[i] - np.array(loc)
        inside = float(v @ np.array(nor)) < 0
        if inside or dist < 0.004:
            move[i] = np.array(nor) * ((dist if inside else -dist) + 0.004)
    S.set_verts(hat, P + move)
    G.smooth(hat, 2, 0.35, mask=np.linalg.norm(move, axis=1) > 0, keep_boundary=False)
    tex = os.path.join(SRC, "cowboyhat", "textures")
    return hat, {k: os.path.join(tex, f"Cowboy_Hat_{k}.png") for k in ("baseColor", "normal", "metallicRoughness")}


# ---- the shirt and waistcoat ------------------------------------------------------------------------
# Under the duster, all that shows is the front between its lapels: a black shirt with a charcoal
# waistcoat painted over it (undertaker_tex), the scarf on top. One close shell from the hips (tucked
# into the trousers) to the collar, over the shoulders and the top of each arm (the coat's sleeve
# covers the rest), 3 mm thick.


def shirt_edge(P):
    """The collar's height round the neck (0 front, 180 back)."""
    th = np.degrees(np.abs(np.arctan2(P[:, 0], -(P[:, 1] - 0.01))))
    return np.interp(th, [0, 25, 60, 100, 140, 180], [1.585, 1.592, 1.612, 1.632, 1.645, 1.65])


def arm_t(P, Lc):
    """Each point's place along its own side's upper arm (0 shoulder joint, 1 elbow), for points
    within 9 cm of the arm's axis beyond the shoulder; -inf elsewhere (the flank under the arm
    projects onto the arm's line too)."""
    t = np.full(len(P), -np.inf)
    for side, sx in (("Left", 1), ("Right", -1)):
        a, b = np.asarray(Lc[side + "Arm"]), np.asarray(Lc[side + "ForeArm"])
        u = b - a
        tt = ((P - a) @ u) / (u @ u)
        foot = a + np.clip(tt, 0, 1)[:, None] * u
        near = np.linalg.norm(P - foot, axis=1) < 0.09
        mine = (P[:, 0] * sx > 0.12) & near & (tt > 0)
        t = np.where(mine, tt, t)
    return t


def shirt_field(P, Lc):
    r = np.hypot(P[:, 0], P[:, 1] * 1.2)
    return np.minimum.reduce([P[:, 2] - 1.035, shirt_edge(P) - P[:, 2], 0.42 - arm_t(P, Lc) * 1.0,
                              0.33 - np.where(np.abs(P[:, 0]) < 0.2, r, 0.0)])


def shirt(skin, Lc, budget=1400):
    tree = G.bvh(skin)
    vdom = D.dominant(skin)
    fdom = D.face_dominant(skin, vdom)
    part = D.part_of_faces(skin)
    C = G.face_centres(skin)
    keep = np.array([pt in ("body", "arm") or (pt == "leg" and not D.has(d, D.LEG_BONES))
                     for pt, d in zip(part, fdom)])
    keep &= (C[:, 2] > 1.0) & (C[:, 2] < 1.7)
    keep &= np.array([not D.has(d, HEAD_BONES[:5]) and not D.has(d, ("Forearm", "Hand", "Elbow")) for d in fdom])
    top = G.duplicate_faces(skin, "src-shirt", keep)
    field = lambda Q: shirt_field(Q, Lc)
    G.triangulate(top)
    G.iso_cut(top, field)
    G.smooth_boundary(top, 8, 0.5)
    G.decimate_to(top, int(budget * 0.5))
    P = S.verts(top)
    N = G.vertex_normals(top)
    P0 = P + N * 0.004
    P = P0.copy()
    # Bridged over the chest (cloth does not follow the pecs and the abs' hollows).
    for _ in range(2):
        D.envelope(P, (P[:, 1] < 0) & (np.abs(P[:, 0]) < 0.17) & (P[:, 2] > 1.06) & (P[:, 2] < 1.5), 2, 0, -1,
                   lambda Q: np.clip((0.17 - np.abs(Q[:, 0])) / 0.05, 0, 1) * np.clip(np.minimum(Q[:, 2] - 1.06, 1.5 - Q[:, 2]) / 0.03, 0, 1), 0.005)
    lift = P0[:, 1] - P[:, 1]
    nbr = G.neighbours(top)
    for _ in range(10):
        lift = np.array([0.5 * lift[i] + 0.5 * lift[nb].mean() if nb else lift[i] for i, nb in enumerate(nbr)])
    P[:, 1] = np.minimum(P0[:, 1] - lift, P0[:, 1])
    S.set_verts(top, P)
    G.smooth(top, 2, 0.3)
    P, _ = S.push_out(S.verts(top), tree, 0.0035, reach=0.03)
    S.set_verts(top, P)
    G.solid_shell(top, 0.003, offset=-1.0)
    G.triangulate(top)
    return top, field


# ---- the scarf ----------------------------------------------------------------------------------------
# A burgundy wool scarf: wound round the neck under the mask's lower edge (a thick roll with folds),
# its two ends knotted under the left jaw and hanging over the chest in front of the shirt.


def neck_axis(Lc):
    neck = np.asarray(Lc["Neck"], float)
    return [neck + np.array([0, -0.004, -0.085]), neck + np.array([0, 0.004, 0.035])]


def scarf(skin, shirt_obj, marks, Lc, seed=11):
    """The roll round the neck (rays out from the neck's own axis: the first skin they meet is
    the neck's), fullest at its foot where it drapes onto the shoulders, folds round it; in front
    a bandana's point hangs over the chest from under it."""
    rng = np.random.default_rng(seed)
    tree = G.bvh([skin, shirt_obj])
    neck = np.asarray(Lc["Neck"], float)
    z0, z1 = 1.578, 1.672
    zs = np.linspace(z0, z1, 9)
    sides = 40
    az = np.linspace(0, 2 * np.pi, sides, endpoint=False)
    ph = rng.uniform(0, 2 * np.pi, 3)
    outer, inner = [], []
    for k, z in enumerate(zs):
        t = k / (len(zs) - 1)
        c = np.array([0.0, neck[1] + 0.004 - 0.012 * (1 - t), z])
        ro, ri = [], []
        for th in az:
            d = np.array([math.sin(th), -math.cos(th), 0.0])
            loc, _ = G.cast(tree, c, d, 0.2)
            r0 = np.linalg.norm((loc - c)[:2]) if loc is not None else 0.06
            r0 = min(r0, 0.085)
            front = 0.5 + 0.5 * math.cos(th)
            env = math.sin(math.pi * min(1.0, 0.15 + t * 0.95)) ** 0.6
            bulk = (0.010 + 0.016 * (1 - t) ** 1.5 + 0.004 * front) * env + 0.003
            folds = (0.004 * math.sin(3 * th + ph[0] + 5 * t) + 0.003 * math.sin(5 * th + ph[1] - 4 * t)
                     + 0.0015 * math.sin(9 * th + ph[2])) * env
            ro.append(c + d * (r0 + max(0.004, bulk + folds)))
            ri.append(c + d * (r0 + 0.0012))
        outer.append(ro)
        inner.append(ri)
    rings = np.array(outer + inner[::-1])
    roll = G.loft_closed_band(rings, "src-scarf")
    G.recalc_outward(roll)
    # The bandana's point over the chest, out from under the roll.
    under = G.bvh([shirt_obj, skin])
    rows, cols = 9, 9
    out_g = np.zeros((rows, cols, 3))
    in_g = np.zeros((rows, cols, 3))
    ztop, zbot = z0 + 0.03, 1.455
    for i in range(rows):
        t = i / (rows - 1)
        z = ztop + (zbot - ztop) * t
        w = 0.105 * (1 - t) ** 0.9 + 0.006
        for q in range(cols):
            s_ = q / (cols - 1) - 0.5
            x = 0.008 + s_ * 2 * w + 0.004 * math.sin(t * 4)
            loc, nor = G.cast(under, (x, -0.5, z), (0, 1, 0), 0.6)
            if loc is None:
                loc, nor = np.array([x, -0.12, z]), np.array([0, -1.0, 0])
            sag = 0.004 * math.cos(s_ * math.pi) * t
            lift = 0.006 + 0.016 * (1 - t) ** 2 + 0.003 * abs(math.sin(s_ * 5 + t * 3)) - sag
            in_g[i, q] = loc + nor * max(lift - 0.004, 0.003)
            out_g[i, q] = loc + nor * lift
    bib = loft_sheet(out_g, in_g, "src-scarfbib")
    return [roll, bib]


# ---- belts, bandoliers and holsters --------------------------------------------------------------------


def import_skull(lod_tris=800):
    """PolyOne's skull (CC BY, `sources/skull`): the level nearest `lod_tris`, joined; facing -y,
    centred, 1 m tall (scaled where it is used)."""
    objs = S.bake_world(S.import_gltf(os.path.join(SRC, "skull", "scene.gltf")))
    best = min(objs, key=lambda o: abs(G.tris(o) - lod_tris))
    for o in objs:
        if o is not best:
            bpy.data.objects.remove(o)
    o = best
    o.name = "src-skull"
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(o.data)
    bm.free()
    Q = S.verts(o)
    c = (Q.min(0) + Q.max(0)) / 2
    Q = (Q - c) / (Q[:, 2].max() - Q[:, 2].min())
    S.set_verts(o, Q)
    return o


def skull_at(centre, normal, height, name, lod_tris=800, budget=None, tilt=0.0):
    """A skull `height` tall, its face along `normal`, its back at `centre`."""
    o = import_skull(lod_tris)
    o.name = name
    Q = S.verts(o)
    # Its own facing: the side its face (the teeth and sockets: the larger extent forward) is on.
    n = np.asarray(normal, float)
    n = n / np.linalg.norm(n)
    up = np.array([0.0, 0.0, 1.0]) - n * n[2]
    if np.linalg.norm(up) < 1e-3:
        up = np.array([0.0, 1.0, 0.0])
    up /= np.linalg.norm(up)
    if tilt:
        up = up * math.cos(tilt) + n * math.sin(tilt)
        up /= np.linalg.norm(up)
    right = np.cross(up, n)
    # model: face to -y, up z, right +x  ->  world: face n, up, right
    Q = Q * height
    back = Q[:, 1].max()
    W = centre[None, :] + np.outer(Q[:, 0], right) + np.outer(-(Q[:, 1] - back), n) + np.outer(Q[:, 2], up)
    S.set_verts(o, W)
    G.recalc_outward(o)
    if budget:
        G.triangulate(o)
        G.decimate_to(o, budget)
    return o


def waist_belt(pants, Lc):
    """The trousers' belt (4.2 cm brown leather, in the loops) with the big silver skull buckle:
    an oval plate, a skull in relief on it."""
    tree = G.bvh(pants)
    band = G.ring_band(tree, (0, 0.006, 1.0), (0, 0.006, 1.15), 0.47, 0.75, 0.0015, 0.0055, "src-belt",
                       sides=56, rows=4)
    bt = G.bvh(band)
    zc = 1.0 + 0.15 * 0.61
    loc, nor = G.cast(bt, (0.0, -0.5, zc), (0, 1, 0), 1.0)
    plate = G.patch_solid(bt, loc, nor, (0, 0, 1), 0.08, 0.062, 0.007, "src-buckle", n=10, m=8, round_=2.0, lift=0.0)
    pt = G.bvh(plate)
    loc2, nor2 = G.cast(pt, (0.0, -0.5, zc), (0, 1, 0), 1.0)
    skull = skull_at(np.asarray(loc2) - np.asarray(nor2) * 0.004, nor2, 0.05, "src-buckleskull", 800, 300)
    return [band, plate, skull]


def gun_belt(pants, belt_band, Lc):
    """The gunbelt, slung low and tilted (high on the left hip, low on the right), 5 cm, its
    cartridge loops painted, a plain square buckle at the front left."""
    tree = G.bvh([pants, belt_band])
    u = np.array([0.16, 0.0, 1.0])
    u /= np.linalg.norm(u)
    c = np.array([0.0, 0.004, 1.015])
    band = G.ring_band(tree, c - u * 0.12, c + u * 0.12, 0.38, 0.6, 0.004, 0.0065, "src-gunbelt", sides=56, rows=4)
    bt = G.bvh(band)
    d = np.array([0.35, -0.94, 0.0])
    d /= np.linalg.norm(d)
    loc, nor = G.outer_point(bt, c + np.array([0, 0, 0.004 + 0.35 * 0.16 * 0.1]), d, 0.5)
    frame = G.box(np.asarray(loc) + np.asarray(nor) * 0.003, np.cross((0, 0, 1), nor), (0, 0, 1), nor,
                  (0.038, 0.046, 0.005), "src-gunbuckle", bevel=0.0015)
    return [band, frame]


def bandoliers(skin, shirt_obj, pants, belts, Lc):
    """Two cartridge bandoliers crossed over the chest (left shoulder to right hip, right shoulder
    to left hip), over the shirt and under the coat, 4.5 cm leather; brass cartridges in their
    loops over the front (the back is under the coat)."""
    tree = G.bvh([skin, shirt_obj, pants] + belts)
    out = []
    shells = []
    for k, sx in enumerate((1, -1)):
        spec = [(-0.15 * sx, 1.03, "front", 0), (-0.09 * sx, 1.12, "front", 0), (-0.02 * sx, 1.24, "front", 0),
                (0.05 * sx, 1.36, "front", 0), (0.1 * sx, 1.47, "front", 0), (0.13 * sx, 0, "top", 0.02),
                (0.11 * sx, 1.47, "back", 0), (0.05 * sx, 1.33, "back", 0), (-0.03 * sx, 1.2, "back", 0),
                (-0.1 * sx, 1.09, "back", 0), (-0.155 * sx, 1.03, "back", 0)]
        path, _ = D.surface_path(tree, spec, step=0.012)
        lift = 0.0045 + 0.005 * k  # the second over the first where they cross
        path, N = TAUT(tree, path, lift)
        for _ in range(12):
            N[1:-1] = 0.5 * N[1:-1] + 0.25 * (N[:-2] + N[2:])
            N /= np.linalg.norm(N, axis=1, keepdims=True)
        o = G.ribbon(path, N, 0.045, 0.0045, f"src-bandolier{k}", lift=0.0)
        out.append(o)
        # Cartridges standing in the loops along the front stretch (z 1.08..1.46).
        T_, Nf, Bf = G.frames_along(path, N)
        L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
        front = (path[:, 1] < 0) & (path[:, 2] > 1.1) & (path[:, 2] < 1.45) & (np.abs(path[:, 0]) < 0.13)
        idx = np.nonzero(front)[0]
        if len(idx):
            s0, s1 = L[idx[0]], L[idx[-1]]
            for s in np.arange(s0 + 0.012, s1 - 0.01, 0.0175):
                i = int(np.searchsorted(L, s))
                i = min(max(i, 1), len(path) - 1)
                p, n, b_ = path[i], N[i], Bf[i]
                if k == 0 and abs(p[0]) < 0.05:  # under the other strap where they cross
                    continue
                # standing across the strap: along its binormal, the case on the strap's face
                base = p + n * (0.0045 + 0.004) - b_ * 0.021
                shells.append(cartridge(base, b_, n, f"src-shell{k}-{len(shells)}"))
    sh = G.join(shells, "src-cartridges") if shells else None
    return out + ([sh] if sh else [])


def cartridge(base, axis, normal, name, r=0.0052, case=0.034, tip=0.009):
    """A brass rifle cartridge: a 6-sided case and a lead nose (one closed solid)."""
    axis = np.asarray(axis, float) / np.linalg.norm(axis)
    path = np.array([base, base + axis * case, base + axis * (case + tip * 0.55), base + axis * (case + tip)])
    rad = np.array([r, r * 0.97, r * 0.72, r * 0.12])
    o = G.tube(path, rad, name, sides=5, normals=np.repeat(np.asarray(normal, float)[None], len(path), 0), cap=True)
    return o


def TAUT(tree, path, lift, iters=60):
    import whiskey_design as W
    return W.taut_path(tree, path, lift, iters)


def holsters(pants, gunbelt, Lc):
    """Two empty Western holsters, one on each thigh (`sources/ut_holster`'s holster, CC BY: the
    gunbelt's own pieces are not used), hung from the gunbelt by a drop strap, tied round the thigh
    above the knee. Empty: the equipped weapon is the game's, never a decorative one."""
    objs = S.bake_world(S.import_gltf(os.path.join(SRC, "ut_holster", "scene.gltf")))
    src = next(o for o in objs if o.name.startswith("Holster_Holster"))
    for o in objs:
        if o is not src:
            bpy.data.objects.remove(o)
    bm = bmesh.new()
    bm.from_mesh(src.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(src.data)
    bm.free()
    G.triangulate(src)
    G.decimate_to(src, 1000)
    tree = G.bvh([pants, gunbelt])
    gb = G.bvh(gunbelt)
    out = []
    Q0 = S.verts(src)
    for side, sx in (("Left", 1), ("Right", -1)):
        h = src.copy()
        h.data = src.data.copy()
        h.name = f"src-holster-{side}"
        G.link(h)
        Q = Q0.copy()
        # the source hangs on its right thigh (x < 0): for the left thigh, mirrored
        if sx > 0:
            Q[:, 0] *= -1
        hip, knee = np.asarray(Lc[side + "UpLeg"]), np.asarray(Lc[side + "Leg"])
        d = np.array([0.82 * sx, -0.57, 0.0])
        d /= np.linalg.norm(d)
        # under the gunbelt on this side
        gl, _ = G.outer_point(gb, np.array([0.0, 0.0, 1.0]), d, 0.5)
        top = gl[2] - 0.035 if gl is not None else 0.95
        mid = np.array([hip[0], hip[1], top - 0.12])
        c, n = G.outer_point(tree, mid, d, 0.5)
        inner = Q[:, 0].max() if sx < 0 else Q[:, 0].min()   # the face against the thigh
        qc = np.array([(Q[:, 0].min() + Q[:, 0].max()) / 2, (Q[:, 1].min() + Q[:, 1].max()) / 2, Q[:, 2].max()])
        Q = Q - np.array([inner, qc[1], qc[2]])
        # turned to the thigh's outward direction (its own faces x: out along -x for the right)
        ang = math.atan2(d[1], d[0]) - (math.pi if sx < 0 else 0.0)
        ca, sa = math.cos(ang), math.sin(ang)
        R = np.array([[ca, -sa, 0], [sa, ca, 0], [0, 0, 1]])
        Q = Q @ R.T
        Q += np.array([c[0], c[1], top]) + np.asarray(n) * 0.004
        S.set_verts(h, Q)
        if sx > 0:
            G.recalc_outward(h)
            bm = bmesh.new()
            bm.from_mesh(h.data)
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
            bm.to_mesh(h.data)
            bm.free()
            h.data.update()
        # Never into the thigh.
        P, _ = S.push_out(S.verts(h), G.bvh(pants), 0.003, reach=0.05)
        S.set_verts(h, P)
        out.append(h)
        # The drop strap from the gunbelt to the holster's loop, and the tie-down band.
        a_ = gl - np.array([0, 0, 0.01]) if gl is not None else c + np.array([0, 0, 0.12])
        b_ = np.array([c[0], c[1], top]) + np.asarray(n) * 0.006
        path = G.resample(np.array([a_, (a_ + b_) / 2, b_]), 0.01)
        L, Nn, _ = G.nearest(tree, path, 0.2)
        ok = np.isfinite(L).all(1)
        out.append(G.ribbon(np.where(ok[:, None], L, path), np.where(ok[:, None], Nn, np.asarray(n)), 0.038, 0.004,
                            f"src-drop-{side}", lift=0.002))
        lt = G.bvh([pants, h])
        out.append(G.ring_band(G.bvh(pants), hip, knee, 0.5, 0.535, 0.0015, 0.004, f"src-tiedown-{side}", sides=20, rows=2))
    bpy.data.objects.remove(src)
    tex = os.path.join(SRC, "ut_holster", "textures")
    return out, {k: os.path.join(tex, f"Holster_{k}.png") for k in ("baseColor", "normal", "metallicRoughness")}


def knee_armor(pants, Lc):
    """Engraved steel knee plates over the trousers (the crosses are in the textures), each on two
    straps round the leg above and below the knee."""
    tree = G.bvh(pants)
    out = []
    for side, sx in (("Left", 1), ("Right", -1)):
        hip, knee, ank = (np.asarray(Lc[side + k]) for k in ("UpLeg", "Leg", "Foot"))
        d = np.array([0.18 * sx, -1.0, 0.0])
        d /= np.linalg.norm(d)
        c, n = G.outer_point(tree, knee + np.array([0, 0, 0.01]), d, 0.5)
        plate = G.patch_solid(tree, c, n, (0, 0, 1), 0.1, 0.13, 0.016, f"src-knee-{side}", n=9, m=10, round_=2.6,
                              lift=0.004)
        out.append(plate)
        pt = G.bvh([pants, plate])
        out.append(G.ring_band(tree, hip, knee, 0.9, 0.94, 0.002, 0.004, f"src-kneestrap-{side}-a", sides=20, rows=2))
        out.append(G.ring_band(tree, knee, ank, 0.1, 0.14, 0.002, 0.004, f"src-kneestrap-{side}-b", sides=20, rows=2))
    return out


# ---- rings, the hat's skull and feathers ------------------------------------------------------------


def skull_rings(skin, J):
    """Silver skull rings: the left middle finger and the right ring finger, on the first joint
    (over the glove), a small skull on the back of each."""
    tree = G.bvh(skin)
    out = []
    for side, finger in (("L", "Mid"), ("R", "Ring")):
        a = np.asarray(J[f"CC_Base_{side}_{finger}1"], float)
        b = np.asarray(J[f"CC_Base_{side}_{finger}2"], float)
        u = (b - a) / np.linalg.norm(b - a)
        c = a + (b - a) * 0.5
        # the finger's radius there: the skin's nearest point to its axis
        loc, _, _, dist = tree.find_nearest(Vector(c), 0.05)
        r = dist if loc is not None else 0.009
        across = np.asarray(J[f"CC_Base_{side}_Index1"], float) - np.asarray(J[f"CC_Base_{side}_Pinky1"], float)
        back = np.cross(u, across)
        back /= np.linalg.norm(back)
        if back[2] < 0:
            back = -back
        ring = G.torus(c, u, r + 0.0016, 0.0014, f"src-ring-{side}", seg=14, sides=5, squash=1.6)
        sk = skull_at(c + back * (r + 0.0026), back, 0.011, f"src-ringskull-{side}", 756, 110,
                      tilt=0.0)
        # its top toward the fingertip
        out += [ring, sk]
    return out


def hat_band_parts(hat, marks, seed=21):
    """On the hat's band: a silver skull at the front, three dark red feathers tucked in on his
    left, sweeping back."""
    rng = np.random.default_rng(seed)
    P = S.verts(hat)
    hc = np.array([marks["centre"][0], marks["centre"][1]])
    rh = np.hypot(P[:, 0] - hc[0], P[:, 1] - hc[1])
    zbrim = float(np.median(P[(rh > 0.14) & (rh < 0.17), 2]))
    tree = G.bvh(hat)
    zb = zbrim + 0.02
    out = []
    loc, nor = G.cast(tree, (hc[0], hc[1] - 0.4, zb), (0, 1, 0), 0.5)
    if loc is not None:
        out.append(skull_at(np.asarray(loc) + np.asarray(nor) * 0.001, nor, 0.032, "src-hatskull", 800, 280))
    feathers = []
    for k, (az, up, length, width) in enumerate(((70, 50, 0.18, 0.026), (84, 38, 0.16, 0.022), (97, 60, 0.14, 0.019))):
        a = math.radians(az)
        d = np.array([math.sin(a), -math.cos(a), 0.0])
        root, n = G.cast(tree, np.array([hc[0], hc[1], zb]) + d * 0.4, -d, 0.5)
        if root is None:
            continue
        root = np.asarray(root) - d * 0.004
        # sweeping up and back, curving
        back = np.array([0.0, 1.0, 0.0])
        e = math.radians(up)
        dirv = d * 0.35 + back * math.cos(e) * 0.8 + np.array([0, 0, 1.0]) * math.sin(e)
        dirv /= np.linalg.norm(dirv)
        side = np.cross(dirv, d)
        side /= np.linalg.norm(side)
        t = np.linspace(0, 1, 12)
        bend = 0.025 + rng.uniform(0, 0.012)
        path = root[None] + np.outer(t * length, dirv) + np.outer(-(t ** 2) * bend, np.array([0, 0, 1.0])) \
            + np.outer(t * 0.01 * (k - 1), side)
        rad = width * np.sin(np.pi * np.clip(t * 0.95 + 0.05, 0, 1)) ** 0.7 * (1 - 0.3 * t)
        rad[0] = 0.0015
        nrm = np.repeat(d[None], len(path), 0)
        feathers.append(G.tube(path, rad, f"src-feather{k}", sides=6, flat=0.09, normals=nrm, cap=True))
    if feathers:
        out.append(G.join(feathers, "src-feathers"))
    return out
