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
