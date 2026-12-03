"""
Whiskey Rose's outfit, designed in Anna's bind space (whiskey.py fits it all to both rigs with her
own weights, exactly as Sakura Rogue: sakura_body). Owner's brief, 2026-12-03: a modern Western
bounty hunter, brunette, hazel eyes and freckles, a worn brown leather cowboy hat, a fitted ivory
sleeveless top, dark denim jeans tucked into brown cowboy boots, a tooled belt with an engraved
silver buckle, a leather drop holster (empty: no decorative firearm), a thin harness, a turquoise
pendant, leather wrist cuffs, fingerless gloves and a rose tattoo on her left shoulder and arm.

The body, the face's tools, the lashes and the mesh helpers are Sakura's (sakura_design,
sakura_geo); everything here is Whiskey Rose's own. Every part is a closed solid, the skin under a
garment is removed but for a margin under its edges (whiskey.py), so nothing can be seen through.
"""
import bpy, bmesh, math, os
import numpy as np
from mathutils import Vector

import skinlib as S
import sakura_geo as G
import sakura_design as D

Y_MID = D.Y_MID
HEAD_C = D.HEAD_C
ARM_BONES, HEAD_BONES = D.ARM_BONES, D.HEAD_BONES

# ---- the face -------------------------------------------------------------------------------------


def face_shape(skin, J):
    """Her own face, not Sakura's (owner, 2026-12-03: "dont use same face as sakura rouge"): the
    same base head reshaped by millimetres to centimetres. A high, straight nose bridge and a
    longer, narrower nose with a defined tip; a stronger brow ridge (deeper-set eyes); high, wide
    cheekbones with a hollow under them; a longer lower face with a squarer jaw and a firm, wider
    chin; a slightly wider mouth with a thinner upper lip. The eyes, lids and the neck seam stay
    where they are; the displacement is smoothed over the surface."""
    part = D.part_of_faces(skin)
    headv = np.zeros(len(skin.data.vertices), bool)
    for p, k in zip(skin.data.polygons, part):
        if k == "head":
            headv[list(p.vertices)] = True
    P = S.verts(skin)
    N = G.vertex_normals(skin)
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    eyeL, eyeR = J["CC_Base_L_Eye"], J["CC_Base_R_Eye"]
    ez = (eyeL[2] + eyeR[2]) / 2  # 1.581
    zm = ez - 0.065               # the lips' parting line (1.516)
    front = np.clip((-y - 0.035) / 0.03, 0, 1) * headv  # the face (not the sides, back or neck)
    g = lambda c, r: np.exp(-np.sum(((P - np.array(c)) / np.array(r)) ** 2, axis=1))
    D_ = np.zeros_like(P)
    # Nose: the bridge raised (most at the nasion, between the eyes), the tip a little longer
    # and lower, the whole nose narrower (bridge and wings).
    bridge = np.exp(-(x / 0.0065) ** 2) * np.clip((ez + 0.012 - z) / 0.012, 0, 1) * np.clip((z - (ez - 0.038)) / 0.012, 0, 1)
    D_[:, 1] -= (0.006 * np.exp(-((z - (ez - 0.004)) / 0.014) ** 2) + 0.002) * bridge * front
    tip = g((0, -0.095, ez - 0.035), (0.012, 0.012, 0.009))
    D_[:, 1] -= 0.0025 * tip * front
    D_[:, 2] -= 0.002 * tip * front
    nose = np.clip(1 - np.abs(z - (ez - 0.028)) / 0.03, 0, 1) * (np.abs(x) < 0.026)
    D_[:, 0] -= x * 0.2 * nose * np.exp(-(x / 0.02) ** 2) * front
    # Brow ridge forward over each eye (outer two thirds), the eyes read deeper set.
    for sx, e in ((1, eyeL), (-1, eyeR)):
        w = g((e[0] + 0.006 * sx, e[1] - 0.026, ez + 0.026), (0.02, 0.02, 0.007))
        D_[:, 1] -= 0.0022 * w * front
        # Cheekbones: high and wide (forward and out along the surface), hollowed below.
        w = g((e[0] + 0.016 * sx, e[1] - 0.012, ez - 0.026), (0.016, 0.02, 0.011))
        D_ += N * (0.0026 * w * headv)[:, None]
        w = g((e[0] + 0.02 * sx, e[1] - 0.002, ez - 0.06), (0.014, 0.02, 0.014))
        D_ -= N * (0.0032 * w * headv)[:, None]
        # Jaw angle out and down: a squarer jaw line.
        w = g((0.054 * sx, -0.005, zm - 0.03), (0.014, 0.025, 0.016))
        D_[:, 0] += 0.0048 * sx * w * headv
        D_[:, 2] -= 0.0025 * w * headv
    # A longer lower face: from the lips down the chin comes 3 mm lower, firmer and wider.
    low = np.clip((zm + 0.004 - z) / 0.035, 0, 1) * np.clip((z - (zm - 0.075)) / 0.025, 0, 1) * front
    D_[:, 2] -= 0.0055 * low
    chin = g((0, -0.078, zm - 0.038), (0.022, 0.02, 0.014))
    D_[:, 1] -= 0.0035 * chin * front
    D_[:, 0] += x * 0.22 * chin * front
    # Mouth: a little wider at the corners; the upper lip thinner (back and up a hair).
    mouth = g((0, -0.085, zm), (0.03, 0.02, 0.012))
    D_[:, 0] += x * 0.08 * mouth * front
    # Thinner lips: the lips' band squashed toward the parting line and set back.
    band = g((0, -0.087, zm), (0.026, 0.02, 0.011))
    D_[:, 2] -= (z - zm) * 0.2 * band * front
    D_[:, 1] += 0.0012 * band * front
    up = g((0, -0.089, zm + 0.006), (0.016, 0.01, 0.0045))
    D_[:, 1] += 0.0016 * up * front
    D_[:, 2] += 0.0008 * up * front
    lo = g((0, -0.088, zm - 0.008), (0.016, 0.01, 0.005))
    D_[:, 1] += 0.0011 * lo * front
    # Lids and eyes stay: nothing moves within 1.6 cm of either eye's centre (smooth ramp).
    keep = np.minimum(np.linalg.norm(P - eyeL, axis=1), np.linalg.norm(P - eyeR, axis=1))
    D_ *= np.clip((keep - 0.016) / 0.008, 0, 1)[:, None]
    # Smooth the displacement over the mesh (no kinks at the falloffs).
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(skin.data)
    nb = [[e.other_vert(v).index for e in v.link_edges] for v in bm.verts]
    bm.free()
    for _ in range(4):
        D_ = np.stack([D_[i] * 0.5 + 0.5 * D_[n].mean(0) if n else D_[i] for i, n in enumerate(nb)])
    D_ *= headv[:, None]
    # The nose's wings drawn in (a narrower base).
    for sx in (1, -1):
        w = g((0.017 * sx, -0.079, ez - 0.036), (0.008, 0.012, 0.009)) * headv
        D_[:, 0] -= 0.0022 * sx * w
    Q = P + D_
    # The eyes: each socket (lids, lashes' line and the eyeball as one) turned 4.5 degrees about
    # its centre, outer corners up (an almond, lifted eye), the lids opened 3 % taller; rigid
    # within 1.6 cm of the eye's centre, blended out by 2.6 cm.
    eyev = np.zeros(len(P), bool)
    for p, k in zip(skin.data.polygons, part):
        if k == "eye":
            eyev[list(p.vertices)] = True
    for sx, e in ((1, eyeL), (-1, eyeR)):
        d = Q - e
        r = np.linalg.norm(d, axis=1)
        w = np.clip((0.026 - r) / 0.01, 0, 1)
        w = w * w * (3 - 2 * w) * (headv | eyev) * ((d[:, 0] * sx) > -0.03)
        a = math.radians(4.5) * sx * w
        nx = d[:, 0] * np.cos(a) - d[:, 2] * np.sin(a)
        nz = d[:, 0] * np.sin(a) + d[:, 2] * np.cos(a)
        nz = nz * (1 + 0.03 * w * ~eyev)
        Q[:, 0] = e[0] + nx
        Q[:, 2] = e[2] + nz
    S.set_verts(skin, Q)


# ---- hair ------------------------------------------------------------------------------------------


def hairline(az):
    """Her hairline (degrees above HEAD_C by azimuth): a natural, slightly higher forehead than
    Sakura's, the temples rounded, low at the nape where it is gathered."""
    a = np.abs(az)
    return np.interp(a, [0, 15, 30, 42, 52, 62, 75, 88, 100, 120, 145, 180],
                     [22.5, 21.5, 17.5, 11, 3, -3, -8, -9, -5, -13, -34, -46])


def hair_amount(P):
    az, el = D.head_angles(P)
    t = np.clip((el - hairline(az) + 1.5) / 11.0, 0, 1)
    return t * t * (3 - 2 * t)


TAIL_DIR = np.array([0.0, math.cos(math.radians(-22)), math.sin(math.radians(-22))])  # the nape


def scalp(skin):
    """The hair as the scalp lifted off the skull: long hair swept back under the hat and gathered
    low at the nape, so the sides and back have volume (to 12 mm) and the front is thin where it
    leaves the forehead. Returns the hair amount per vertex."""
    part = D.part_of_faces(skin)
    headv = np.zeros(len(skin.data.vertices), bool)
    for p, k in zip(skin.data.polygons, part):
        if k == "head":
            headv[list(p.vertices)] = True
    P = S.verts(skin)
    N = G.vertex_normals(skin)
    h = hair_amount(P) * headv
    Dv = P - HEAD_C
    Dn = Dv / np.maximum(np.linalg.norm(Dv, axis=1, keepdims=True), 1e-9)
    hl = np.clip((h - 0.6) / 0.4, 0, 1) ** 1.5
    front = np.clip((-Dn[:, 1] - 0.3) / 0.5, 0, 1)
    sides = np.clip((np.abs(Dn[:, 0]) - 0.4) / 0.5, 0, 1) * np.clip((0.35 - Dn[:, 2]) / 0.5, 0, 1)
    back = np.clip((Dn[:, 1] - 0.1) / 0.6, 0, 1)
    nape = np.clip((Dn @ TAIL_DIR - 0.7) / 0.3, 0, 1)
    lift = hl * (0.005 - 0.0025 * front + 0.005 * sides + 0.004 * back + 0.004 * nape)
    S.set_verts(skin, P + N * lift[:, None])
    return h


def ponytail(skin_tree):
    """A low ponytail from the nape, tied with a leather thong, hanging down the back of the neck
    to between the shoulder blades, close to the body (under any brim, clear of the collar).
    Rigid on the head at its base, blended into the neck and the upper back toward the tip."""
    base, _ = G.outer_point(skin_tree, HEAD_C, TAIL_DIR, 0.3)
    d = TAIL_DIR
    # From inside the gathered hair above the nape, down and out: it leaves the head already
    # falling (seen from behind it never reads as a pipe end).
    ctrl = [base + np.array([0, -0.012, 0.03]), base + np.array([0, 0.004, 0.004]),
            base + np.array([0, 0.02, -0.03]), base + np.array([0, 0.028, -0.075]),
            base + np.array([0, 0.033, -0.125]), base + np.array([0, 0.042, -0.18]),
            base + np.array([0, 0.05, -0.215])]
    path = G.resample(G.catmull(ctrl, 80), 0.011)
    n = len(path)
    s = np.linspace(0, 1, n)
    radius = np.interp(s, [0, 0.1, 0.17, 0.22, 0.4, 0.65, 0.87, 1.0], [0.03, 0.029, 0.02, 0.025, 0.03, 0.027, 0.017, 0.005])
    rng = np.random.default_rng(15)
    ph = rng.uniform(0, 6.28, 4)

    def lobes(i, a):
        t = i / max(n - 1, 1)
        k = 0.07 + 0.2 * t
        return k * (math.sin(5 * a + ph[0] + 2.6 * t) * 0.5 + math.sin(3 * a + ph[1] - 1.1 * t) * 0.3
                    + math.sin(9 * a + ph[2] + 3 * t) * 0.2)

    tail = G.tube(path, radius, "src-ponytail", sides=12, flat=0.6,
                  normals=np.repeat(np.array([[1.0, 0, 0]]), n, 0), lobes=lobes)
    G.smooth(tail, 1, 0.3, keep_boundary=False)
    tail["path"] = path.ravel().tolist()
    # The tie: a wrapped leather thong (a flattened torus) just below the base.
    tc = path[int(0.17 * (n - 1))]
    td = path[min(n - 1, int(0.21 * (n - 1)))] - path[int(0.13 * (n - 1))]
    tie = G.torus(tc, td, 0.0195, 0.0055, "src-tie", seg=18, sides=6, squash=1.6)
    tail["tie_s"] = 0.17
    return tail, tie, base, path


# ---- the cowboy hat ---------------------------------------------------------------------------------


def cowboy_hat(skin_tree, path):
    """MadeByYeshe's leather cowboy hat (CC BY, `sources/cowboyhat`) on her head: turned so its
    long axis runs front to back, the crown widened to her head and hair (the brim kept near its
    own width: no oversized cartoon brim), sat just above the brow and tilted a few degrees
    forward, then every crown point at least 4 mm off the hair. Returns (hat, its texture
    paths)."""
    objs = S.bake_world(S.import_gltf(path))
    hat = G.join(objs, "src-hat") if len(objs) > 1 else objs[0]
    hat.name = "src-hat"
    Q = S.verts(hat)
    # Its own axes: x front/back (the brim dips there), y across (the brim rolls up); z up.
    Q = Q[:, [1, 0, 2]] * np.array([1.0, -1.0, 1.0])  # x across, y front(-)/back(+)
    r = np.hypot(Q[:, 0] / 0.88, Q[:, 1])
    rc = 0.085  # the crown's outer radius (long axis)
    kc, kb = 1.24, 1.0
    rn = np.where(r < rc, r * kc, rc * kc + (r - rc) * kb)
    k = np.where(r > 1e-6, rn / np.maximum(r, 1e-6), kc)
    Q[:, 0] *= k * 1.03
    Q[:, 1] *= k
    Q[:, 2] *= 1.12
    # Tilted back a touch (the face stays readable under the brim), then onto the head.
    a = math.radians(-3)
    R = np.array([[1, 0, 0], [0, math.cos(a), -math.sin(a)], [0, math.sin(a), math.cos(a)]])
    Q = Q @ R.T
    Q += np.array([0.0, 0.004, 1.628])
    S.set_verts(hat, Q)
    # Crown clear of the hair: any crown point nearer than 4 mm (or inside) goes out along the
    # surface normal; relaxed with its neighbours so the leather stays smooth.
    P = S.verts(hat)
    move = np.zeros_like(P)
    crown = np.hypot(P[:, 0], P[:, 1] - 0.006) < 0.115
    for i in np.nonzero(crown)[0]:
        loc, nor, _, dist = skin_tree.find_nearest(Vector(P[i]), 0.03)
        if loc is None:
            continue
        v = P[i] - np.array(loc)
        inside = float(v @ np.array(nor)) < 0
        if inside or dist < 0.004:
            move[i] = np.array(nor) * ((dist if inside else -dist) + 0.004)
    S.set_verts(hat, P + move)
    G.smooth(hat, 2, 0.35, mask=np.linalg.norm(move, axis=1) > 0, keep_boundary=False)
    tex = os.path.join(os.path.dirname(path), "textures")
    return hat, {k: os.path.join(tex, f"Cowboy_Hat_{k}.png") for k in ("baseColor", "normal", "metallicRoughness")}


# ---- the sleeveless top -----------------------------------------------------------------------


def strap_spec(sx):
    """A tank top's strap: up the front over the collarbone, over the shoulder, down the back."""
    return [(0.084 * sx, 1.30, "front", 0), (0.088 * sx, 1.37, "front", 0), (0.092 * sx, 0, "top", 0.028),
            (0.088 * sx, 1.38, "back", 0), (0.08 * sx, 1.31, "back", 0)]


def top_edge(P):
    """The top's upper edge by azimuth round the torso (0 front, 90 side, 180 back): a soft
    scoop neck in front, deep armholes (athletic shoulders bare), a higher back."""
    th = np.degrees(np.abs(np.arctan2(P[:, 0], -(P[:, 1] - Y_MID))))
    return np.interp(th, [0, 14, 26, 36, 46, 58, 70, 82, 95, 112, 135, 160, 180],
                     [1.338, 1.343, 1.356, 1.37, 1.36, 1.31, 1.265, 1.245, 1.243, 1.26, 1.33, 1.35, 1.352])


HEM = 0.945  # tucked into the jeans (their waistband is above it all round)


def top_field(P, paths):
    # The torso only (never the arms): radially from the spine, deeper in front so the bust's
    # most forward point is well inside (the top is cut, and the skin under it removed, by this).
    dy = P[:, 1] - Y_MID
    r = np.hypot(P[:, 0], dy * np.where(dy > 0, 1.25, 0.9))
    f = np.minimum.reduce([P[:, 2] - HEM, top_edge(P) - P[:, 2], 0.205 - r])
    for path in paths:
        f = D.smax(f, 0.024 - G.dist_to_path(P, path), 0.025)
    return f


def tank_top(skin, tree, budget=1150):
    """Fitted ivory cotton tank: scoop neck, wide straps, tucked into the jeans. Out 4.5 mm over
    the skin (2.5 mm where it is tucked, under the jeans), pulled taut across the bust like a
    fitted knit, 3 mm thick (a closed shell)."""
    paths = [D.surface_path(tree, strap_spec(sx))[0] for sx in (1, -1)]
    vdom = D.dominant(skin)
    fdom = D.face_dominant(skin, vdom)
    part = D.part_of_faces(skin)
    C = G.face_centres(skin)
    keep = np.array([(pt in ("body", "leg") or (pt == "arm" and not D.has(d, ARM_BONES))) for pt, d in zip(part, fdom)])
    keep &= (C[:, 2] > HEM - 0.02) & (C[:, 2] < 1.46)
    keep &= np.array([not D.has(d, ARM_BONES + HEAD_BONES[:5] + D.LEG_BONES) for d in fdom])
    top = G.duplicate_faces(skin, "src-top", keep)
    field = lambda Q: top_field(Q, paths)
    G.triangulate(top)
    G.decimate_to(top, int(budget * 1.5))
    G.iso_cut(top, field)
    G.smooth_boundary(top, 6, 0.5)
    P = S.verts(top)
    N = G.vertex_normals(top)
    off = np.interp(P[:, 2], [HEM, 0.985, 1.01], [0.0025, 0.0025, 0.0045])
    P0 = P + N * off[:, None]
    P = P0.copy()
    for _ in range(2):
        D.front_envelope(P, bins=2, along=0, z0=1.12, z1=1.31)
        D.front_envelope(P, bins=0, along=2, z0=1.12, z1=1.31)
    lift = P0[:, 1] - P[:, 1]
    nbr = G.neighbours(top)
    for _ in range(14):
        lift = np.array([0.5 * lift[i] + 0.5 * lift[nb].mean() if nb else lift[i] for i, nb in enumerate(nbr)])
    P[:, 1] = np.minimum(P0[:, 1] - lift, P0[:, 1])
    S.set_verts(top, P)
    # Knit over the bust reads smooth (no anatomy through it): the front relaxed. The skin under
    # it is removed (whiskey.cut_skin), so nothing can come through where it settles.
    bust = (P[:, 1] < Y_MID) & (P[:, 2] > 1.13) & (P[:, 2] < 1.33) & (np.abs(P[:, 0]) < 0.15)
    G.smooth(top, 6, 0.5, mask=bust, keep_boundary=True)
    G.solid_shell(top, 0.003, offset=-1.0)
    G.triangulate(top)
    return top, field, paths


# ---- jeans ----------------------------------------------------------------------------------------


def jeans_field(P):
    """Mid-rise jeans: the waistband's top (a little higher at the back), down to the boots."""
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    top = 0.982 + 0.012 * np.clip((y + 0.02) / 0.1, 0, 1) - 0.008 * np.exp(-(x / 0.07) ** 2) * (y < 0)
    return np.minimum(top - z, z - 0.2)


def jeans(skin, Lc):
    """Fitted dark denim: closed tubes round each leg and the hips (the skin's radius plus a slim
    ease, straight from the knee so the leg goes into the boot), united by a voxel remesh, the
    front drawn smooth over the groin, cut at the waist; whiskey.py tucks the hems into the
    boots."""
    tree = G.bvh(skin)

    def ease_leg(c, d, r):
        z = c[2]
        lo = np.interp(z, [0.15, 0.25, 0.4, 0.5, 0.6, 0.8, 0.9], [0.012, 0.012, 0.011, 0.012, 0.011, 0.009, 0.009])
        rmin = np.interp(z, [0.15, 0.25, 0.32, 0.45, 0.5], [0.058, 0.06, 0.06, 0.057, 0.0])
        return max(lo, rmin - r)

    def ease_hip(c, d, r):
        return float(np.interp(c[2], [0.84, 0.9, 0.95, 1.04], [0.011, 0.0105, 0.0105, 0.0105]))

    solids = []
    for side in ("Left", "Right"):
        hip, knee, ank = Lc[side + "UpLeg"], Lc[side + "Leg"], Lc[side + "Foot"]
        axis = [hip + np.array([0, 0, 0.02]), (hip + knee) / 2, knee, (knee + ank) / 2, ank + np.array([0, 0, 0.05])]
        solids.append(G.loft(D.radial_rings(tree, axis, ease_leg), f"src-jeans-{side}"))
    pel = Lc["Hips"]
    axis = [np.array([0, pel[1] + 0.005, 0.84]), np.array([0, pel[1] - 0.005, 1.06])]
    solids.append(G.loft(D.radial_rings(tree, axis, ease_hip, sides=48), "src-jeans-hips"))
    o = G.join(solids, "src-jeans")
    G.remesh(o, 0.006)
    G.smooth(o, 4, 0.5, keep_boundary=False)
    P = S.verts(o)
    m = (P[:, 1] < Lc["Hips"][1]) & (P[:, 2] > 0.76) & (P[:, 2] < 0.97)
    fade = lambda Q: np.clip(np.minimum(Q[:, 2] - 0.76, 0.97 - Q[:, 2]) / 0.06, 0, 1)
    D.envelope(P, m, 0, 2, -1, fade, 0.005)
    yc = Lc["Hips"][1]
    back = P[:, 1] > yc
    zf = np.interp(P[:, 2], [0.72, 0.8, 0.87, 0.93, 0.98], [1.0, 0.94, 0.9, 0.95, 1.0])
    P[back, 1] = yc + (P[back, 1] - yc) * zf[back]
    S.set_verts(o, P)
    G.smooth(o, 3, 0.5, keep_boundary=False)
    # Never inside the skin (the seat drawn in, the remesh): 3 mm out at least.
    P = S.verts(o)
    for i, p in enumerate(P):
        loc, nor, _, dist = tree.find_nearest(Vector(p), 0.02)
        if loc is None:
            continue
        v = p - np.array(loc)
        if float(v @ np.array(nor)) < 0.003:
            P[i] = np.array(loc) + np.array(nor) * 0.003
    S.set_verts(o, P)
    G.iso_cut(o, jeans_field)
    G.smooth_boundary(o, 6, 0.5)
    G.smooth(o, 2, 0.4)
    G.triangulate(o)
    return o


# ---- belt, buckle, holster, pouches ------------------------------------------------------------


def belt(pants, buckle_path):
    """A 3.8 cm tooled leather belt on the jeans' waistband (a closed band, 5 mm), the engraved
    silver buckle in front (dmnscrm's Low-Poly Western Buckle, CC BY: `sources/buckle`), its keeper
    loop beside it, two Western pouches (left hip, right of the back)."""
    tree = G.bvh(pants)
    band = G.ring_band(tree, (0, 0.012, 0.915), (0, 0.012, 1.005), 0.36, 0.78, 0.0012, 0.005, "src-belt",
                       sides=60, rows=4)
    parts = [band]
    bt = G.bvh(band)
    zc = 0.915 + 0.09 * 0.57
    loc, nor = G.cast(bt, (0, -0.5, zc), (0, 1, 0), 1.0)
    objs = S.bake_world(S.import_gltf(buckle_path))
    bk = objs[0]
    bk.name = "src-buckle"
    Q = S.verts(bk)
    # The model faces -y, 0.98 m across: to 6.6 cm wide, its back on the belt, thickened.
    c = (Q.min(0) + Q.max(0)) / 2
    Q = (Q - c) * (0.066 / (Q[:, 0].max() - Q[:, 0].min()))
    Q[:, 1] = (Q[:, 1] - Q[:, 1].max()) * 2.2  # its back at 0, the front out (-y)
    n = np.asarray(nor)
    Q = Q + (np.asarray(loc) + n * 0.0015)
    S.set_verts(bk, Q)
    # The flat model is an open plate: closed (its rim filled), so it is a solid from any side.
    bm = bmesh.new()
    bm.from_mesh(bk.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(bk.data)
    bm.free()
    parts.append(bk)
    # The keeper (a narrow loop round the belt beside the buckle).
    loc2, nor2 = G.cast(bt, (0.052, -0.5, zc), (0, 1, 0), 1.0)
    if loc2 is not None:
        parts.append(G.box(np.asarray(loc2) + np.asarray(nor2) * 0.002, (1, 0, 0), (0, 0, 1), nor2,
                           (0.012, 0.046, 0.006), "src-keeper", bevel=0.0015))
    for az, w, h, dep in ((-112, 0.075, 0.085, 0.03), (152, 0.07, 0.08, 0.028)):
        a = math.radians(az)
        d = np.array([math.sin(a), -math.cos(a), 0])
        cc, nn = G.outer_point(tree, (0, 0.012, 0.935), d, 0.5)
        parts.append(G.patch_solid(tree, cc, nn, (0, 0, 1), w, h, dep, f"src-pouch{az}", n=6, m=7, round_=4))
    return parts


def holster(pants, Lc):
    """A Western drop holster on her right thigh: a leather drop from the belt, the holster body on
    the outer thigh (empty: the equipped pistol is the game's, never a decorative one), a tie-down
    band round the thigh; a slim band round the left thigh to balance it."""
    tree = G.bvh(pants)
    out = []
    hip, knee = Lc["RightUpLeg"], Lc["RightLeg"]
    d = np.array([-0.95, -0.3, 0])
    d /= np.linalg.norm(d)
    c, n = G.outer_point(tree, hip + (knee - hip) * 0.4, d, 0.5)
    out.append(G.patch_solid(tree, c, n, (0, 0, 1), 0.08, 0.2, 0.034, "src-holster", n=9, m=12, round_=3.2,
                             lift=0.003))
    a, _ = G.outer_point(tree, (-0.09, 0.0, 0.94), np.array([-0.95, -0.3, 0]) / np.linalg.norm([-0.95, -0.3, 0]), 0.5)
    b = c + np.array([0, 0, 0.09])
    path = G.resample(np.array([a, (a + b) / 2, b]), 0.012)
    L, N, _ = G.nearest(tree, path, 0.2)
    out.append(G.ribbon(L, N, 0.05, 0.004, "src-drop", lift=0.0015))
    out.append(G.ring_band(tree, hip, knee, 0.56, 0.6, 0.0012, 0.0035, "src-tiedown", sides=28, rows=3))
    return out


def taut_path(tree, path, lift, iters=60):
    """A strap pulled taut over a surface: the path relaxed toward straight lines between its
    ends (a rubber band), every point kept `lift` outside the outermost surface under it, so it
    bridges hollows (between the breasts, the small of the back) instead of dipping into them."""
    P = np.asarray(path, float).copy()
    N = np.zeros_like(P)
    for _ in range(iters):
        Q = P.copy()
        Q[1:-1] = 0.5 * P[1:-1] + 0.25 * (P[:-2] + P[2:])
        for i in range(len(Q)):
            loc, nor, _, dist = tree.find_nearest(Vector(Q[i]), 0.08)
            if loc is None:
                continue
            loc, nor = np.array(loc), np.array(nor)
            h = float((Q[i] - loc) @ nor)
            N[i] = nor
            if h < lift:
                Q[i] = Q[i] + nor * (lift - h)
        P = Q
    return P, N


def bandolier(skin, top, pants, belt_band):
    """A dark leather cartridge bandolier (4 cm) from her left shoulder across the chest and the
    back to the right hip, over the top, taut over the bust; the cartridge loops are painted
    (whiskey_tex)."""
    tree = G.bvh([skin, top, pants, belt_band])
    spec = [(-0.122, 0.985, "front", 0), (-0.06, 1.075, "front", 0), (0.0, 1.17, "front", 0),
            (0.05, 1.27, "front", 0), (0.088, 1.36, "front", 0), (0.1, 0, "top", 0.02), (0.085, 1.37, "back", 0),
            (0.04, 1.27, "back", 0), (-0.02, 1.16, "back", 0), (-0.08, 1.06, "back", 0), (-0.128, 0.99, "back", 0)]
    path, _ = D.surface_path(tree, spec, step=0.015)
    path, N = taut_path(tree, path, 0.0045)
    for _ in range(12):  # the strap does not twist: its surface normal smoothed along it
        N[1:-1] = 0.5 * N[1:-1] + 0.25 * (N[:-2] + N[2:])
        N /= np.linalg.norm(N, axis=1, keepdims=True)
    o = G.ribbon(path, N, 0.04, 0.004, "src-bandolier", lift=0.0)
    o["length"] = float(np.linalg.norm(np.diff(path, axis=0), axis=1).sum())
    return [o]


def necklace(skin, top):
    """A fine silver chain round the neck to a turquoise stone in a silver bezel, resting on her
    upper chest above the top's neckline."""
    tree = G.bvh([skin, top])
    spec = [(0.0, 1.43, "back", 0), (0.048, 1.432, "back", 0), (0.06, 1.415, "front", 0), (0.04, 1.385, "front", 0),
            (0.0, 1.368, "front", 0), (-0.04, 1.385, "front", 0), (-0.06, 1.415, "front", 0), (-0.048, 1.432, "back", 0),
            (0.0, 1.43, "back", 0)]
    path, N = D.surface_path(tree, spec, step=0.02)
    L, N2, _ = G.nearest(tree, path, 0.2)
    chain = G.tube(L + N2 * 0.0025, 0.0012, "src-chain", sides=4, normals=N2, cap=True)
    c, n = G.cast(tree, (0.0, -0.5, 1.357), (0, 1, 0), 1.0)
    n = np.asarray(n)
    bezel = G.torus(np.asarray(c) + n * 0.003, n, 0.0085, 0.0018, "src-bezel", seg=16, sides=6, squash=1.2)
    stone = G.patch_solid(tree, np.asarray(c), n, (0, 0, 1), 0.016, 0.019, 0.0045, "src-stone", n=6, m=7,
                          round_=2.2, lift=0.0012)
    return [chain, bezel, stone]


def cuffs(skin, Lc):
    """Leather wrist cuffs (laced, a silver concho on the outer side) from the glove's edge up the
    forearm; a thin braided band above the left elbow's tattoo stays painted, not modelled."""
    tree = G.bvh(skin)
    out = []
    for side in ("Left", "Right"):
        el, wr = Lc[side + "ForeArm"], Lc[side + "Hand"]
        out.append(G.ring_band(tree, el, wr, 0.66, 0.95, 0.0015, 0.0045, f"src-cuff-{side}", sides=24, rows=4))
        # Concho on the back of the wrist (the hand's back faces -y in her bind pose... out and up).
        u = (wr - el) / np.linalg.norm(wr - el)
        c0 = el + (wr - el) * 0.8
        up = np.array([0, 0, 1.0]) - (np.array([0, 0, 1.0]) @ u) * u
        up /= np.linalg.norm(up)
        loc, nor = G.cast(tree, c0 + up * 0.2, -up, 0.4)
        if loc is not None:
            out.append(G.torus(np.asarray(loc) + up * 0.0065, up, 0.0055, 0.0026, f"src-concho-{side}", seg=12,
                               sides=5, squash=0.8))
    return out


# ---- boots ---------------------------------------------------------------------------------------


def cowboy_boot(path, budget):
    """alixor22's cowboy boot (CC BY, `sources/boot_alixor`): one boot, decimated to the budget,
    normalised like Sakura's combat boot (toe to -y, sole on z 0, x centred). Returns (boot,
    texture paths)."""
    objs = S.bake_world(S.import_gltf(path))
    o = G.join(objs, "src-boot") if len(objs) > 1 else objs[0]
    o.name = "src-boot"
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(o.data)
    bm.free()
    G.triangulate(o)
    G.decimate_to(o, budget)
    Q = S.verts(o)
    lo, hi = Q.min(0), Q.max(0)
    Q[:, 0] -= (lo[0] + hi[0]) / 2
    Q[:, 2] -= lo[2]
    S.set_verts(o, Q)
    tex = os.path.join(os.path.dirname(path), "textures")
    return o, {k: os.path.join(tex, f"bota_cowboy1_{k}") for k in ("baseColor.jpeg", "normal.png", "metallicRoughness.png")}
