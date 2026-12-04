"""
Mad Queen's outfit, designed in Anna's bind space (mad_queen.py fits it all to both rigs with her
own weights, the same way as Sakura Rogue): owner's brief (2026-12-03), palette A "crimson and
gold" (owner, 2026-12-03), an original punk queen, not any existing character.

Built on Sakura Rogue's building blocks (sakura_geo, sakura_design: the skin union, face shape,
lashes, the crop top's envelope, ring bands and patches), with her own parts:

  hair        the scalp lifted and painted platinum, a centre parting, two high ponytails (each
              four twisted clumps from a gold crown cuff), draped clear of the shoulders
  tank top    white, scoop neck, tank straps, a torn hem (cut along a jagged field), a closed shell
  jacket      srgallimore's cropped biker jacket (CC BY), warped onto her (torso, upper and lower
              sleeves), opened at the front, the sleeves rolled at the forearm, kept off the body
              and the top, a 2.5 mm closed shell
  shorts      closed tubes round the hips and thighs, united, cut high on the hips and at the
              upper thigh (a closed solid)
  gear        studded belt with a crown buckle, a hip pouch, thigh straps, a drop pouch, the knee
              pad (RivierKlee, CC BY) on her right knee, studded wristbands, a studded choker
              with a crown charm, gold hoops, a crown pendant on a fine chain
  boots       a heavy lace-up combat boot on a platform sole (one closed solid)

Every part is a closed solid. Fishnets, tattoos, makeup and gloves are painted (mad_queen_tex).
"""
import bpy, bmesh, math, os
import numpy as np
from mathutils import Vector

import skinlib as S
import sakura_geo as G
import sakura_design as SD

HEAD_C = SD.HEAD_C
Y_MID = SD.Y_MID
has = SD.has

# ---- her own face -------------------------------------------------------------------------------

JAVER_SRC = os.path.join(S.HERE, "sources", "javer", "scene.gltf")
YUP_TO_ZUP = np.array([[1.0, 0, 0], [0, 0, -1.0], [0, 1.0, 0]])


def load_javer():
    """massimojaver's CC4 character (CC BY) read like Anna (gltfnp; its file is Y-up): the head and
    eyes are what Mad Queen takes from it (her own face: owner, 2026-12-03, "each skin character
    have there own"). Its outfit, boots and hair are not used."""
    import gltfnp
    import sakura_body as SB
    old = gltfnp.ZUP
    gltfnp.ZUP = YUP_TO_ZUP
    try:
        B, parts = SB.load(JAVER_SRC)
    finally:
        gltfnp.ZUP = old
    tex = os.path.join(os.path.dirname(JAVER_SRC), "textures")
    for d in parts:
        base = os.path.join(tex, d["matname"])
        d["image"] = base + "_diffuse.jpeg" if os.path.exists(base + "_diffuse.jpeg") else None
        d["normal_image"] = base + "_normal.png" if os.path.exists(base + "_normal.png") else None
    return B, parts


def similarity(src, dst):
    """Least-squares s, R, t with dst ~ s R src + t (Umeyama)."""
    ms, md = src.mean(0), dst.mean(0)
    A, Bm = src - ms, dst - md
    U, Sg, Vt = np.linalg.svd(Bm.T @ A / len(src))
    Dg = np.eye(3)
    if np.linalg.det(U @ Vt) < 0:
        Dg[2, 2] = -1
    R = U @ Dg @ Vt
    s = np.trace(np.diag(Sg) @ Dg) / (A ** 2).sum(1).mean()
    return s, R, md - s * R @ ms


def transplant_head(parts, B):
    """Javer's head and eyes on Anna's neck: the same CC4 topology, so vertex i is vertex i. A
    similarity fitted on the neck seam's ring takes Javer's head onto Anna's neck; what is left at
    the seam (millimetres) is spread up the neck over 6 cm and the seam set exactly onto Anna's
    (the skin union welds it). Javer's head and eye textures come with it. Returns the eye joints
    in Anna's space (for the lashes and the makeup)."""
    Bj, pj = load_javer()
    by = lambda ps, part, mat=None: next(d for d in ps if d["part"] == part and (mat is None or d["matname"] == mat))
    ha, hj = by(parts, "head"), by(pj, "head")
    assert len(ha["P"]) == len(hj["P"]), "Javer's head is not CC4's topology"
    # The seam: head vertices on an edge used by one triangle, low on the neck.
    I = ha["I"]
    from collections import Counter
    cnt = Counter()
    for a, b, c in I:
        for e in ((a, b), (b, c), (c, a)):
            cnt[tuple(sorted(e))] += 1
    bnd = np.unique([v for e, k in cnt.items() if k == 1 for v in e])
    Pa, Pj = ha["P"], hj["P"]
    neck_z = B["CC_Base_Head"][2, 3] - 0.03
    seam = bnd[Pa[bnd, 2] < neck_z]
    s, R, t = similarity(Pj[seam], Pa[seam])
    T = lambda P: (s * (R @ np.asarray(P).T)).T + t
    Q = T(Pj)
    delta = Pa[seam] - Q[seam]
    from scipy.spatial import cKDTree
    kd = cKDTree(Pa[seam])
    dist, idx = kd.query(Q, k=6)
    w = np.exp(-(dist / 0.012) ** 2)
    corr = (delta[idx] * w[..., None]).sum(1) / np.maximum(w.sum(1, keepdims=True), 1e-9)
    fall = np.clip(1 - dist[:, 0] / 0.06, 0, 1) ** 2
    Q = Q + corr * fall[:, None]
    Q[seam] = Pa[seam]
    ha["P"] = Q
    ha["image"], ha["normal_image"] = hj["image"], hj["normal_image"]
    for mat in ("Std_Eye_L", "Std_Eye_R"):
        ea, ej = by(parts, "eye", mat), by(pj, "eye", mat)
        ea["P"] = T(ej["P"])
        ea["image"], ea["normal_image"] = ej["image"] or ea["image"], ej["normal_image"] or ea["normal_image"]
    eyes = {}
    for k in ("L", "R"):
        m = Bj[f"CC_Base_{k}_Eye"]
        eyes[f"CC_Base_{k}_Eye"] = T(m[:3, 3][None])[0]
    print(f"[mad_queen] head transplant: scale {s:.3f}, seam residual {np.linalg.norm(delta, axis=1).max() * 1000:.1f} mm",
          flush=True)
    return eyes


def own_face(skin, J):
    """Mad Queen's features on Javer's face (millimetres, smooth falloffs, the head only): a
    stronger brow ridge and arched outer brows, high sharp cheekbones with hollows under them, a
    straight narrow nose bridge, full lips with a defined cupid's bow, a pointed chin and a firm
    jaw angle."""
    part = SD.part_of_faces(skin)
    headv = np.zeros(len(skin.data.vertices), bool)
    for p, k in zip(skin.data.polygons, part):
        if k == "head":
            headv[list(p.vertices)] = True
    P = S.verts(skin)
    N = G.vertex_normals(skin)
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    front = headv & (y < 0.0)
    eL, eR = J["CC_Base_L_Eye"], J["CC_Base_R_Eye"]
    ez = (eL[2] + eR[2]) / 2
    zm = ez - 0.075
    bump = lambda d, r: np.exp(-(d / r) ** 2)
    Dl = np.zeros_like(P)
    for sx, e in ((1, eL), (-1, eR)):
        # Cheekbone: up and out, a hollow under it.
        c = e + np.array([0.02 * sx, -0.006, -0.028])
        w = bump(np.linalg.norm(P - c, axis=1), 0.014) * front
        Dl += N * (0.0018 * w)[:, None]
        c = e + np.array([0.026 * sx, 0.0, -0.055])
        w = bump(np.linalg.norm(P - c, axis=1), 0.013) * front
        Dl -= N * (0.0015 * w)[:, None]
        # The outer brow lifted (an arch).
        c = e + np.array([0.018 * sx, -0.012, 0.02])
        w = bump(np.linalg.norm(P - c, axis=1), 0.01) * front
        Dl[:, 2] += 0.0012 * w
    # Lips: forward and fuller, the cupid's bow peaks lifted.
    lips = front & (np.abs(x) < 0.03) & (np.abs(z - zm) < 0.02)
    w = bump(x, 0.02) * bump(z - zm, 0.01) * lips
    Dl[:, 1] -= 0.0011 * w
    Dl[:, 2] += (z - zm) * 0.1 * w
    for sx in (1, -1):
        w = bump(np.hypot(x - 0.0055 * sx, z - (zm + 0.009)), 0.0035) * front
        Dl[:, 2] += 0.0006 * w
    # Nose: the bridge narrower.
    nose = front & (z > zm + 0.02) & (z < ez + 0.006)
    Dl[:, 0] -= x * 0.12 * bump(x, 0.018) * nose
    # Chin forward and a little pointed; the jaw angle firmer.
    chin = front & (np.abs(x) < 0.025) & (z < zm - 0.02) & (z > zm - 0.06)
    Dl[:, 1] -= 0.0014 * bump(x, 0.014) * chin
    Dl[:, 0] -= x * 0.08 * chin
    S.set_verts(skin, P + Dl)


# ---- hair ---------------------------------------------------------------------------------------

# The ponytails' bases: high on each side of the crown, a little behind the ears' line.
PONY_AZ, PONY_EL = 98.0, 40.0


def pony_dir(sx):
    az, el = math.radians(PONY_AZ * sx), math.radians(PONY_EL)
    return np.array([math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)])


EARS = []  # each ear's centre (set by scalp from her own head)


def find_ears(P, headv):
    """Each ear's centre: in from the outermost point of the head at ear height."""
    out = []
    for sx in (1, -1):
        m = headv & (P[:, 2] > 1.53) & (P[:, 2] < 1.63) & (P[:, 0] * sx > 0)
        rim = P[m][np.argmax(P[m, 0] * sx)]
        out.append(rim + np.array([-0.012 * sx, -0.008, -0.022]))
    return out


def ear_mask(P):
    """1 on each ear and a few millimetres round it (the hair is pulled up off the ears), soft."""
    e = np.zeros(len(P))
    for c in EARS:
        d = P - c
        r = np.sqrt((d[:, 1] / 0.027) ** 2 + (d[:, 2] / 0.044) ** 2)
        side = (P[:, 0] * np.sign(c[0]) > 0.045)
        t = np.clip((1.25 - r) / 0.3, 0, 1)
        e = np.maximum(e, t * t * (3 - 2 * t) * side)
    return e


def hair_amount(P):
    """Sakura's hairline with the ears left bare."""
    return SD.hair_amount(P) * (1 - ear_mask(P))


def scalp(skin):
    """The scalp lifted off the skull as hair: nothing at the hairline, up to 7 mm under the
    hair, gathered toward each ponytail's base (combed up from the parting and the nape)."""
    part = SD.part_of_faces(skin)
    headv = np.zeros(len(skin.data.vertices), bool)
    for p, k in zip(skin.data.polygons, part):
        if k == "head":
            headv[list(p.vertices)] = True
    P = S.verts(skin)
    N = G.vertex_normals(skin)
    EARS[:] = find_ears(P, headv)
    h = hair_amount(P) * headv
    D = P - HEAD_C
    Dn = D / np.maximum(np.linalg.norm(D, axis=1, keepdims=True), 1e-9)
    near = np.maximum(*(np.clip((Dn @ pony_dir(sx) - 0.72) / 0.28, 0, 1) for sx in (1, -1)))
    hl = np.clip((h - 0.6) / 0.4, 0, 1) ** 1.5
    front = np.clip((-Dn[:, 1] - 0.3) / 0.5, 0, 1)
    parting = np.exp(-(D[:, 0] / 0.01) ** 2) * (Dn[:, 2] > 0.3)  # flat along the parting
    lift = hl * (0.0045 - 0.0018 * front + 0.0065 * near - 0.002 * parting)
    S.set_verts(skin, P + N * np.maximum(lift, 0)[:, None])
    return h


def ponytails(tree, avoid_tree):
    """Two high ponytails. Each: a gold crown cuff round its base and four clumps of hair, each a
    tapered tube twisting round the ponytail's axis, splaying a little toward uneven tips. The
    axis goes out from the head, then falls past the side of the neck in front of the shoulder onto
    the upper chest (moved out of the body and the jacket wherever it came within reach)."""
    out = []
    for sx, key in ((1, "L"), (-1, "R")):
        d = pony_dir(sx)
        base, _ = G.outer_point(tree, HEAD_C, d, 0.3)
        # Out from the head, then down in front of the shoulder onto the upper chest (clear of a
        # backpack, which lies against the back: owner, 2026-12-03).
        ctrl = [base - d * 0.01, base + d * 0.022,
                base + np.array([0.04 * sx, -0.004, 0.012]),
                base + np.array([0.066 * sx, -0.022, -0.035]),
                base + np.array([0.074 * sx, -0.045, -0.1]),
                base + np.array([0.068 * sx, -0.068, -0.17]),
                base + np.array([0.06 * sx, -0.082, -0.24]),
                base + np.array([0.052 * sx, -0.09, -0.3])]
        path = G.resample(G.catmull(np.array(ctrl), 90), 0.011)
        path = drape(path, avoid_tree, lambda s: 1.3 * np.interp(s, [0, 0.08, 0.2, 0.45, 0.75, 1.0],
                                                                  [0.0105, 0.013, 0.02, 0.022, 0.018, 0.009]))
        n = len(path)
        s = np.linspace(0, 1, n)
        T, Nn, Bn = G.frames_along(path, np.repeat(np.array([[0, 1.0, 0]]), n, 0))
        clumps = []
        rng = np.random.default_rng(21 if sx > 0 else 22)
        R = np.interp(s, [0, 0.06, 0.18, 0.45, 0.75, 1.0], [0.0105, 0.013, 0.02, 0.022, 0.018, 0.009])
        for c in range(4):
            ph = c * math.pi / 2 + rng.uniform(-0.3, 0.3)
            spin = (1.6 + rng.uniform(-0.2, 0.2)) * sx
            length = 1.0 - (0.0 if c == 0 else rng.uniform(0.04, 0.16))
            m = max(4, int(n * length))
            off = R[:m] * np.interp(s[:m], [0, 0.12, 1], [0.25, 0.55, 0.75])
            ang = ph + spin * s[:m] * 2 * math.pi * 0.5
            cp = path[:m] + (Bn[:m] * np.cos(ang)[:, None] + Nn[:m] * np.sin(ang)[:, None]) * off[:, None]
            # Each clump's own taper: full until 60 %, to a fine tip.
            sm = np.linspace(0, 1, m)
            rad = R[:m] * 0.62 * np.interp(sm, [0, 0.1, 0.6, 0.85, 1.0], [0.75, 1.0, 1.0, 0.65, 0.12])
            phs = rng.uniform(0, 6.28, 2)
            o = G.tube(cp, rad, f"src-pony-{key}{c}", sides=7, flat=0.82,
                       normals=np.repeat(np.array([[0, 1.0, 0]]), m, 0), twist=0.04 * sx,
                       lobes=lambda i, a, phs=phs: 0.12 * math.sin(3 * a + phs[0] + i * 0.3))
            o["path"] = cp.ravel().tolist()
            clumps.append(o)
        tail = G.join(clumps, f"src-ponytail-{key}")
        tail["path"] = path.ravel().tolist()
        cuff = crown_cuff(base + d * 0.012, d, f"src-haircuff-{key}")
        out.append((tail, cuff, base, path))
    return out


def drape(path, tree, margin_of, iters=4):
    """Points of a path (past its first 12 %, at the head) within `margin_of(s)` + 4 mm of a
    surface moved out along its normal; later points follow (it lies over what is under it)."""
    path = path.copy()
    n = len(path)
    for _ in range(iters):
        moved = False
        for i in range(max(2, int(0.12 * n)), n):
            s = i / (n - 1)
            need = 0.004 + margin_of(s)
            loc, nor, _, dist = tree.find_nearest(Vector(path[i]), 0.2)
            if loc is None:
                continue
            loc, nor = np.array(loc), np.array(nor)
            dd = (path[i] - loc) @ nor
            if dd < need:
                delta = nor * (need - dd)
                path[i:] += delta * np.linspace(1, 0.6, n - i)[:, None]
                moved = True
        if not moved:
            break
    return G.resample(path, 0.011)


def crown_cuff(centre, axis, name, R=0.0135, h=0.014, points=5):
    """A gold hair cuff: a short band round the ponytail's base whose outer rim rises into
    `points` crown points (one closed solid)."""
    axis = np.asarray(axis, float) / np.linalg.norm(axis)
    ref = np.array([0, 0, 1.0]) if abs(axis[2]) < 0.9 else np.array([1.0, 0, 0])
    e1 = np.cross(axis, ref)
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(axis, e1)
    seg = points * 6
    th = 0.0025
    rings = []
    rows = [(0.0, R), (0.004, R + th), (1.0, R + th), (1.0, R), (0.0, R - 0.0005)]
    for t, r in rows:
        ring = []
        for j in range(seg):
            a = 2 * math.pi * j / seg
            k = (j % 6) / 6.0
            tip = 1.0 + 0.9 * max(0.0, 1 - abs(k - 0.5) * 4)  # a point every 6 steps
            hh = h * (t if t < 1 else tip)
            d = e1 * math.cos(a) + e2 * math.sin(a)
            ring.append(np.asarray(centre) - axis * h * 0.3 + axis * hh + d * r)
        rings.append(ring)
    return SD.G.loft_closed_band(np.array(rings), name)


# ---- tank top ----------------------------------------------------------------------------------


def strap_spec(sx):
    return [(0.092 * sx, 1.29, "front", 0), (0.095 * sx, 1.35, "front", 0), (0.096 * sx, 0, "top", 0.022),
            (0.094 * sx, 1.36, "back", 0), (0.09 * sx, 1.31, "back", 0)]


def top_edge(P):
    th = np.degrees(np.abs(np.arctan2(P[:, 0], -(P[:, 1] - Y_MID))))
    return np.interp(th, [0, 14, 26, 36, 46, 58, 70, 82, 95, 115, 140, 165, 180],
                     [1.272, 1.282, 1.305, 1.335, 1.345, 1.325, 1.285, 1.255, 1.24, 1.245, 1.27, 1.29, 1.295])


def hem(P):
    """The torn hem's height round the torso: just under the bust in front, a little lower at the
    back, with irregular torn notches."""
    th = np.arctan2(P[:, 0], -(P[:, 1] - Y_MID))
    base = np.interp(np.abs(np.degrees(th)), [0, 40, 90, 180], [1.118, 1.122, 1.115, 1.11])
    rng = np.random.default_rng(31)
    z = np.zeros(len(P))
    for k, amp in ((11, 0.0055), (17, 0.004), (29, 0.0025)):
        z += amp * np.sin(k * th + rng.uniform(0, 6.3))
    # A few deeper tears (V notches) with jagged sides.
    for c, w, dep in ((-0.35, 0.09, 0.022), (0.22, 0.07, 0.016), (0.62, 0.1, 0.02), (1.6, 0.08, 0.018),
                      (-1.1, 0.07, 0.015), (2.6, 0.09, 0.02), (-2.3, 0.08, 0.016)):
        dd = np.abs((th - c + np.pi) % (2 * np.pi) - np.pi)
        z += dep * np.clip(1 - dd / w, 0, 1) ** 1.3
    return base + z


def top_field(P, paths):
    r = np.hypot(P[:, 0], (P[:, 1] - Y_MID) * 1.25)
    f = np.minimum.reduce([P[:, 2] - hem(P), top_edge(P) - P[:, 2], 0.205 - r])
    for path in paths:
        f = SD.smax(f, 0.016 - G.dist_to_path(P, path), 0.022)
    return f


def tank_top(skin, tree, budget):
    """White tank top: scoop neck, straps over the shoulders, a torn hem; taut across the bust;
    a 3 mm closed shell."""
    paths = [SD.surface_path(tree, strap_spec(sx))[0] for sx in (1, -1)]
    vdom = SD.dominant(skin)
    fdom = SD.face_dominant(skin, vdom)
    part = SD.part_of_faces(skin)
    C = G.face_centres(skin)
    keep = np.array([pt == "body" or (pt == "arm" and not has(d, SD.ARM_BONES)) for pt, d in zip(part, fdom)])
    keep &= (C[:, 2] > 1.06) & (C[:, 2] < 1.46)
    keep &= np.array([not has(d, SD.ARM_BONES + SD.HEAD_BONES[:5]) for d in fdom])
    top = G.duplicate_faces(skin, "src-top", keep)
    field = lambda Q: top_field(Q, paths)
    G.triangulate(top)
    G.decimate_to(top, int(budget * 2.2))  # (fine enough for the torn hem's notches)
    G.iso_cut(top, field)
    G.smooth_boundary(top, 3, 0.4)
    P = S.verts(top)
    N = G.vertex_normals(top)
    P0 = P + N * 0.004
    P = P0.copy()
    for _ in range(2):
        SD.front_envelope(P, bins=2, along=0, z0=1.11, z1=1.3)
        SD.front_envelope(P, bins=0, along=2, z0=1.11, z1=1.3)
    lift = P0[:, 1] - P[:, 1]
    nbr = G.neighbours(top)
    for _ in range(12):
        lift = np.array([0.5 * lift[i] + 0.5 * lift[nb].mean() if nb else lift[i] for i, nb in enumerate(nbr)])
    P[:, 1] = np.minimum(P0[:, 1] - lift, P0[:, 1])
    S.set_verts(top, P)
    G.decimate_to(top, budget // 2 - 40)
    G.solid_shell(top, 0.003, offset=-1.0)
    G.triangulate(top)
    return top, field, paths


# ---- shorts --------------------------------------------------------------------------------------


def shorts_field(P):
    """Inside the shorts: under the waistband (a little higher at the back, dipping in front) and
    above the leg hems (higher on the outside of each thigh)."""
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    top = 0.992 + 0.012 * np.clip((y + 0.02) / 0.1, 0, 1) - 0.01 * np.exp(-(x / 0.07) ** 2) * (y < 0)
    hemz = 0.775 + 0.035 * np.clip((np.abs(x) - 0.07) / 0.08, 0, 1) + 0.008 * (y > 0.02)
    return np.minimum(top - z, z - hemz)


def shorts(skin, Lc):
    """Black leather shorts: closed tubes round each thigh and the hips (the skin plus 6-9 mm),
    united by a voxel remesh, the front draped from the hips, cut high on the hips and at the upper
    thigh."""
    tree = G.bvh(skin)

    def loose_leg(c, d, r):
        return float(np.interp(c[2], [0.65, 0.75, 0.85, 0.95], [0.008, 0.008, 0.009, 0.01]))

    def loose_hip(c, d, r):
        return float(np.interp(c[2], [0.8, 0.9, 0.97, 1.05], [0.01, 0.009, 0.007, 0.006]))

    solids = []
    for side in ("Left", "Right"):
        hip, knee = Lc[side + "UpLeg"], Lc[side + "Leg"]
        axis = [hip + np.array([0, 0, 0.03]), hip + (knee - hip) * 0.3, hip + (knee - hip) * 0.55]
        rings = SD.radial_rings(tree, axis, loose_leg)
        solids.append(G.loft(rings, f"src-shorts-{side}"))
    pel = Lc["Hips"]
    axis = [np.array([0, pel[1] + 0.005, 0.82]), np.array([0, pel[1] - 0.005, 1.06])]
    solids.append(G.loft(SD.radial_rings(tree, axis, loose_hip, sides=48), "src-shorts-hips"))
    o = G.join(solids, "src-shorts")
    G.remesh(o, 0.005)
    G.smooth(o, 4, 0.5, keep_boundary=False)
    P = S.verts(o)
    m = (P[:, 1] < Lc["Hips"][1]) & (P[:, 2] > 0.78) & (P[:, 2] < 0.97)
    fade = lambda Q: np.clip(np.minimum(Q[:, 2] - 0.78, 0.97 - Q[:, 2]) / 0.05, 0, 1)
    SD.envelope(P, m, 0, 2, -1, fade, 0.005)
    S.set_verts(o, P)
    G.smooth(o, 2, 0.5, keep_boundary=False)
    G.iso_cut(o, shorts_field)
    G.smooth_boundary(o, 6, 0.5)
    G.smooth(o, 2, 0.4)
    # Closed: the hems and the waist given a rolled edge (a shell, 2.5 mm).
    G.solid_shell(o, 0.0025, offset=-1.0)
    G.triangulate(o)
    return o


# ---- the jacket -----------------------------------------------------------------------------------

JACKET_SRC = os.path.join(S.HERE, "sources", "cropjacket", "scene.gltf")
# Landmarks in the download's own glTF space (z up, facing -y; its left sleeve, x > 0), measured
# on its sleeve's centre line and neckline (mad_queen.py --measure-jacket overlays them).
JACKET_LAND = {
    "Neck": [0.0, 0.33, 6.62], "Hips": [0.0, 0.12, 4.05],
    "LeftArm": [0.74, 0.3, 6.16], "LeftForeArm": [1.56, 0.2, 5.62], "LeftHand": [2.42, -0.16, 5.17],
}
JACKET_SEAM = [[0.66, 6.6], [0.7, 6.3], [0.76, 5.9], [0.8, 5.4]]  # the sleeve seam (x, z), left
JACKET_SCALE = 0.205


def load_jacket():
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=JACKET_SRC)
    new = [o for o in bpy.data.objects if o not in before]
    mesh = next(o for o in new if o.type == "MESH")
    mw = mesh.matrix_world.copy()
    mesh.parent = None
    mesh.data.transform(mw)
    mesh.matrix_world.identity()
    for o in new:
        if o is not mesh:
            bpy.data.objects.remove(o)
    mesh.name = "src-jacket"
    # Its pattern pieces (fronts, back, sleeves, collar, lapels) come as separate sheets that only
    # touch along the seams: welded there (UVs stay per corner), so no pose can pull a seam
    # open; then the few small holes left in it (vents, a snap's eyelet) closed.
    bm = bmesh.new()
    bm.from_mesh(mesh.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=12)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(mesh.data)
    bm.free()
    mesh.data.update()
    return mesh


def jacket(skin, top, Lc):
    """The cropped biker jacket on her: warped from its landmarks onto hers (the torso, and each
    sleeve beyond its seam), opened at the front, its sleeves rolled up to mid forearm, kept off
    her skin and the top, then a closed 2.5 mm shell."""
    o = load_jacket()
    # The download is ~5x life size: scaled about its neckline onto hers first (the warp only
    # stretches along each segment), then warped.
    k, a_src = JACKET_SCALE, np.array(JACKET_LAND["Neck"], float)
    a_dst = np.asarray(Lc["Neck"], float) + np.array([0, 0, 0.01])
    sc = lambda Q: (np.asarray(Q, float) - a_src) * k + a_dst
    src = S.mirrored({n: sc(v).tolist() for n, v in JACKET_LAND.items()})
    seam = [[x * k, (z - a_src[2]) * k + a_dst[2]] for x, z in JACKET_SEAM]
    dst = {n: np.asarray(Lc[n], float) for n in src}
    P = sc(S.verts(o))
    S.set_verts(o, S.warp(P, src, dst, S.TOP_SEGMENTS, seam=seam))
    tree = G.bvh([skin, top])
    # Open front: a cut down the middle, widening toward the hem (the top shows).
    def jfield(Q):
        x, y, z = Q[:, 0], Q[:, 1], Q[:, 2]
        open_w = np.interp(z, [1.08, 1.2, 1.32, 1.4, 1.48], [0.085, 0.07, 0.05, 0.035, 0.0])
        front = np.clip((-(y - 0.0)) / 0.03, 0, 1)
        f_open = np.abs(x) - open_w * front - 0.0001
        # Sleeves end at 40 % down the forearm (rolled), measured along each arm.
        f_sl = np.full(len(Q), 1.0)
        for side, s in (("Left", 1), ("Right", -1)):
            a, b = np.asarray(Lc[side + "ForeArm"]), np.asarray(Lc[side + "Hand"])
            u = b - a
            t = ((Q - a) @ u) / (u @ u)
            on = (Q[:, 0] * s) > 0.2
            f_sl = np.where(on, np.minimum(f_sl, (0.4 - t) * np.linalg.norm(u)), f_sl)
        f_hem = Q[:, 2] - 1.105
        return np.minimum.reduce([f_open, f_sl, f_hem])
    G.triangulate(o)
    # Subdivide once for clean cuts and fitting (the download is 2.2k triangles), then cut.
    G.apply_mod(o, "SUBSURF", levels=1, render_levels=1, subdivision_type="SIMPLE")
    G.triangulate(o)
    G.iso_cut(o, jfield)
    G.smooth_boundary(o, 3, 0.4)
    bm = bmesh.new()  # a pinhole the cut or a non-manifold seam left
    bm.from_mesh(o.data)
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=8)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()
    # Off the top and the body: 7 mm clear of each (the shell grows inward 2.5 mm). The top first
    # (it stands off the skin over the bust), each surface on its own so a point between them is
    # never pushed off the nearer one only.
    clear_of(o, [(outer_bvh(top, skin), 0.0085), (G.bvh(skin), 0.0105)])
    return o


def outer_bvh(o, body):
    """A BVH of the outside of a closed garment `o` (the faces whose normal points away from the
    `body` object's surface; its inside and rim left out, normals turned outward), so a point
    behind the garment (between it and the body) reads as inside it, not outside its lining."""
    from mathutils.bvhtree import BVHTree
    P = S.verts(o)
    tris = []
    for poly in o.data.polygons:
        vs = list(poly.vertices)
        tris += [(vs[0], vs[k], vs[k + 1]) for k in range(1, len(vs) - 1)]
    tris = np.array(tris)
    a, b, c = P[tris[:, 0]], P[tris[:, 1]], P[tris[:, 2]]
    cen = (a + b + c) / 3
    fn = np.cross(b - a, c - a)
    fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12)
    tree = G.bvh(body)
    step = 0.002
    keep = []
    for k in range(len(tris)):
        dp = tree.find_nearest(Vector(cen[k] + fn[k] * step))
        dm = tree.find_nearest(Vector(cen[k] - fn[k] * step))
        if dp[0] is None or dm[0] is None:
            continue
        if dp[3] - dm[3] > step:
            keep.append(tris[k])
    keep = np.array(keep)
    return BVHTree.FromPolygons([tuple(x) for x in P], [tuple(t) for t in keep])


def drop_lining(o, body, parts=("body", "leg"), thick=0.01, openings=3):
    """Take away a closed garment's lining, leaving its outside one sheet (the material is
    two-sided; the lining's triangles go to the outside instead). Each face is paired with the
    sheet facing it across the shell (in along its normal): the one of the two nearer the body
    (the torso and legs) is the lining. (Along its normal alone, a fold of the outside facing
    the hip read as lining and opened a hole on the left hip.) A face with no pair (a rim)
    stays; small holes left are filled."""
    import bmesh
    from mathutils.bvhtree import BVHTree
    keep = np.isin(SD.part_of_faces(body), parts)
    BP = S.verts(body)
    tree = BVHTree.FromPolygons([tuple(x) for x in BP],
                                [tuple(p.vertices) for p, k in zip(body.data.polygons, keep) if k])
    selft = G.bvh(o)
    drop = np.zeros(len(o.data.polygons), bool)
    for k, poly in enumerate(o.data.polygons):
        c, n = np.array(poly.center), np.array(poly.normal)
        hit = selft.ray_cast(Vector(c - n * 1e-5), Vector(-n), thick)
        if hit[0] is None:
            continue
        a, b = tree.find_nearest(Vector(c)), tree.find_nearest(Vector(hit[0]))
        if a[0] is not None and b[0] is not None:
            drop[k] = a[3] < b[3]
    G.delete_faces(o, drop)
    close_holes(o, keep=openings)
    return int(drop.sum())


def boundary_loops(bm):
    """The open edges of a bmesh in connected loops, largest first."""
    seen, loops = set(), []
    for e in bm.edges:
        if not e.is_boundary or e.index in seen:
            continue
        stack, comp = [e], []
        while stack:
            x = stack.pop()
            if x.index in seen:
                continue
            seen.add(x.index)
            comp.append(x)
            stack += [e2 for v in x.verts for e2 in v.link_edges if e2.is_boundary and e2.index not in seen]
        loops.append(comp)
    return sorted(loops, key=len, reverse=True)


def close_holes(o, keep):
    """Fill every open loop but the `keep` largest (the garment's real openings), each with a fan
    round its centre (a hole is small and nearly flat)."""
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.edges.ensure_lookup_table()
    dl = bm.verts.layers.deform.verify()
    for loop in boundary_loops(bm)[keep:]:
        vs = list({v for e in loop for v in e.verts})
        c = bm.verts.new(sum((v.co for v in vs), Vector()) / len(vs))
        w = {}  # the centre's weights: the rim's, averaged
        for v in vs:
            for g, x in v[dl].items():
                w[g] = w.get(g, 0.0) + x / len(vs)
        top = sorted(w.items(), key=lambda kv: -kv[1])[:4]
        tot = sum(x for _, x in top) or 1.0
        for g, x in top:
            c[dl][g] = x / tot
        for e in loop:
            a, b = e.verts
            # Wound as the face on the other side of the edge, so the normals agree.
            f = e.link_faces[0]
            loops_ = list(f.verts)
            i = loops_.index(a)
            if loops_[(i + 1) % len(loops_)] is b:
                a, b = b, a
            try:
                bm.faces.new((a, b, c))
            except ValueError:
                pass
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


def clear_of(o, surfaces, iters=4):
    """Move `o`'s vertices out to at least each margin off each (BVH, margin) surface, one
    surface at a time so a point between two is never pushed off the nearer only; relax what
    moved, then push once more so relaxing cannot draw anything back in."""
    P = S.verts(o)
    for it in range(iters):
        moved_any = np.zeros(len(P), bool)
        for tr, margin in surfaces:
            P, moved = S.push_out(P, tr, margin, reach=0.06)
            moved_any |= moved
        if not moved_any.any():
            break
        P = S.relax(o, P, iters=1, factor=0.35, mask=moved_any)
    for tr, margin in surfaces:
        P, _ = S.push_out(P, tr, margin, reach=0.06)
    S.set_verts(o, P)


def rolled_cuffs(jk, Lc):
    """A rolled leather cuff round each sleeve's end: a closed band from the sleeve's edge onto
    the forearm."""
    tree = G.bvh(jk)
    out = []
    for side in ("Left", "Right"):
        a, b = np.asarray(Lc[side + "ForeArm"]), np.asarray(Lc[side + "Hand"])
        out.append(G.ring_band(tree, a, b, 0.33, 0.43, 0.0005, 0.006, f"src-cuff-{side}", sides=28, rows=4,
                               profile=lambda r, ang: 0.6 + 0.4 * math.sin(math.pi * r)))
    return out


# ---- belt, straps, pouches, knee pad ---------------------------------------------------------------


def belt(sh):
    """A 4 cm studded leather belt on the shorts' waistband with a crown buckle; a small pouch on
    her left hip."""
    tree = G.bvh(sh)
    band = G.ring_band(tree, (0, 0.01, 0.93), (0, 0.01, 1.02), 0.38, 0.72, 0.0012, 0.005, "src-belt", sides=40, rows=3)
    bt = G.bvh(band)
    loc, nor = G.cast(bt, (0, -0.5, 0.968), (0, 1, 0), 1.0)
    buckle = crown_plate(loc + nor * 0.002, nor, (0, 0, 1), 0.06, 0.045, 0.007, "src-buckle")
    parts = [band, buckle]
    a = math.radians(64)
    d = np.array([math.sin(a), -math.cos(a), 0])
    c, n = G.outer_point(tree, (0, 0.01, 0.935), d, 0.5)
    parts.append(G.patch_solid(tree, c, n, (0, 0, 1), 0.07, 0.075, 0.028, "src-pouch", n=6, m=7, round_=5))
    return parts


def crown_plate(centre, normal, up, w, h, depth, name):
    """A crown-shaped plate (five points over a band), `depth` thick, facing `normal`."""
    n = np.asarray(normal, float) / np.linalg.norm(normal)
    up = np.asarray(up, float)
    up = up - (up @ n) * n
    up /= np.linalg.norm(up)
    ac = np.cross(up, n)
    # Outline in (across, up), from the bottom left round.
    pts = [(-0.5, -0.5), (0.5, -0.5), (0.5, 0.1), (0.5, 0.5), (0.33, 0.12), (0.17, 0.42), (0.0, 0.1),
           (-0.17, 0.42), (-0.33, 0.12), (-0.5, 0.5), (-0.5, 0.1)]
    pts = [(-x, y) for x, y in pts]  # (reads left to right from the front)
    bm = bmesh.new()
    vs = [bm.verts.new(tuple(np.asarray(centre) + ac * x * w + up * y * h)) for x, y in pts]
    f = bm.faces.new(vs)
    bm.normal_update()
    if Vector(n) @ f.normal < 0:
        f.normal_flip()
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    ext = [e for e in r["geom"] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=ext, vec=Vector(n * depth))
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.uv_layers.new(name="UVMap")
    o = G.link(bpy.data.objects.new(name, me))
    G.apply_mod(o, "BEVEL", width=0.0012, segments=1, limit_method="ANGLE")
    G.triangulate(o)
    return o


def leg_gear(sh, skin, Lc):
    """Right thigh: two straps and a small drop pouch hung from the belt; left thigh: one strap
    with a gold ring."""
    tree = G.bvh([sh, skin])
    out = []
    hip, knee = Lc["RightUpLeg"], Lc["RightLeg"]
    for t in (0.5, 0.7):
        out.append(G.ring_band(tree, hip, knee, t, t + 0.06, 0.0008, 0.0035, f"src-strapR{t}", sides=28, rows=3))
    d = np.array([-0.9, -0.42, 0])
    d /= np.linalg.norm(d)
    c, n = G.outer_point(tree, hip + (knee - hip) * 0.6, d, 0.5)
    out.append(G.patch_solid(tree, c, n, (0, 0, 1), 0.075, 0.11, 0.03, "src-droppouch", n=7, m=8, round_=4, lift=0.004))
    lh, lk = Lc["LeftUpLeg"], Lc["LeftLeg"]
    out.append(G.ring_band(tree, lh, lk, 0.55, 0.6, 0.0008, 0.0035, "src-strapL", sides=28, rows=3))
    return out


KNEE_SRC = os.path.join(S.HERE, "sources", "kneepad", "scene.gltf")


def knee_pad(skin, Lc, side="Right"):
    """RivierKlee's knee pad (its padded shell and cap; the open straps replaced by closed bands
    round the leg) on her right knee: scaled to the knee, laid on it, kept 4 mm off the skin."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=KNEE_SRC)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    for m in meshes:
        mw = m.matrix_world.copy()
        m.parent = None
        m.data.transform(mw)
        m.matrix_world.identity()
    for o in new:
        if o.type != "MESH":
            bpy.data.objects.remove(o)
    pad = next(m for m in meshes if "Kneepad" in m.name)
    for m in meshes:
        if m is not pad:
            bpy.data.objects.remove(m)
    pad.name = "src-kneepad"
    P = S.verts(pad)
    lo, hi = P.min(0), P.max(0)
    # Its front faces -y; height along z. Scale its height to 17 cm, centred on the knee.
    k = 0.17 / (hi[2] - lo[2])
    c_src = np.array([(lo[0] + hi[0]) / 2, hi[1], (lo[2] + hi[2]) / 2])
    knee = np.asarray(Lc[side + "Leg"])
    tree = G.bvh(skin)
    front, nor = G.outer_point(tree, knee + np.array([0, 0, 0.01]), np.array([0, -1.0, 0]), 0.5)
    Q = (P - c_src) * k
    # Wrap round the knee: each point moved to the knee's surface in front (radially from the
    # leg's axis), then out by its own depth in the pad.
    depth = (Q[:, 1] - Q[:, 1].min())  # 0 at the pad's face, larger toward its back
    axis_u = np.asarray(Lc[side + "Foot"]) - np.asarray(Lc[side + "UpLeg"])
    axis_u /= np.linalg.norm(axis_u)
    out = np.zeros_like(Q)
    for i, q in enumerate(Q):
        c = knee + np.array([0, 0, q[2]])
        ang = q[0] / 0.06  # across the pad: radians round the leg (6 cm radius)
        dvec = np.array([math.sin(ang), -math.cos(ang), 0.0])
        loc, _ = G.cast(tree, c, dvec, 0.3)
        r = np.linalg.norm((loc - c)[:2]) if loc is not None else 0.06
        thick = (Q[:, 1].max() - q[1])  # the pad's own thickness at this point
        out[i] = c + dvec * (r + 0.004 + thick)
    S.set_verts(pad, out)
    G.recalc_outward(pad)
    straps = []
    for t in (-0.06, 0.06):
        a = knee + np.array([0, 0, t - 0.012])
        b = knee + np.array([0, 0, t + 0.012])
        straps.append(G.ring_band(tree, a + np.array([0, 0, -0.2]), b + np.array([0, 0, 0.2]), 0.48, 0.52, 0.0008, 0.003,
                                  f"src-kneestrap{t}", sides=28, rows=3))
    return pad, straps


def arm_gear(skin, Lc):
    """Studded leather wristbands (gold studs round each)."""
    tree = G.bvh(skin)
    out = []
    for side in ("Left", "Right"):
        a, b = np.asarray(Lc[side + "ForeArm"]), np.asarray(Lc[side + "Hand"])
        band = G.ring_band(tree, a, b, 0.8, 0.93, 0.0015, 0.0045, f"src-wrist-{side}", sides=26, rows=3)
        out.append(band)
        out += studs(G.bvh(band), a, b, 0.865, 7, f"src-wstud-{side}", 0.0032)
    return out


def studs(tree, a, b, t, count, name, size):
    """Pyramid studs round the axis a->b at fraction t, on the surface `tree`."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    u = (b - a) / np.linalg.norm(b - a)
    ref = np.array([0, -1.0, 0]) if abs(u[1]) < 0.9 else np.array([1.0, 0, 0])
    e1 = ref - (ref @ u) * u
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(u, e1)
    c = a + (b - a) * t
    out = []
    for k in range(count):
        ang = 2 * math.pi * k / count
        d = e1 * math.cos(ang) + e2 * math.sin(ang)
        loc, nor = G.cast(tree, c + d * 0.2, -d, 0.4)
        if loc is None:
            continue
        out.append(stud(loc, d, u, size, f"{name}{k}"))
    return out


def stud(p, n, up, size, name):
    n = np.asarray(n, float) / np.linalg.norm(n)
    up = np.asarray(up, float) - (np.asarray(up, float) @ n) * n
    up /= np.linalg.norm(up)
    ac = np.cross(up, n)
    base = [p + (ac * x + up * y) * size for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    # 4 sides up to the tip, a base underneath (pushed into what it sits on).
    under = [b - n * 0.0015 for b in base]
    P = base + under + [p + n * size * 1.1]
    F = [(0, 1, 8), (1, 2, 8), (2, 3, 8), (3, 0, 8), (4, 5, 1, 0), (5, 6, 2, 1), (6, 7, 3, 2), (7, 4, 0, 3), (7, 6, 5, 4)]
    o = G.obj_from(name, P, F, smooth=False)
    G.recalc_outward(o)
    return o


def neck_gear(skin, J, Lc):
    """A studded black leather choker with a gold crown charm; a fine gold chain with a crown
    pendant on the chest; gold hoops in the ears."""
    tree = G.bvh(skin)
    out = []
    a, b = np.array([0, 0.03, 1.40]), np.array([0, 0.015, 1.52])
    band = G.ring_band(tree, a, b, 0.42, 0.56, 0.0012, 0.0045, "src-choker", sides=32, rows=3)
    out.append(band)
    bt = G.bvh(band)
    out += [s for s in studs(bt, a, b, 0.49, 14, "src-cstud", 0.0026)
            if S.verts(s)[:, 1].mean() < 0.02]  # (the front half)
    loc, nor = G.cast(bt, (0, -0.5, 1.457), (0, 1, 0), 1.0)
    out.append(crown_plate(loc + nor * 0.001 + np.array([0, 0, -0.012]), nor, (0, 0, 1), 0.022, 0.017, 0.003, "src-charm"))
    # Chain: from the sides of the neck down to a pendant over the sternum.
    spec = [(0.0, 1.43, "back", 0), (0.055, 1.425, "back", 0), (0.068, 1.40, "front", 0), (0.045, 1.33, "front", 0),
            (0.0, 1.285, "front", 0), (-0.045, 1.33, "front", 0), (-0.068, 1.40, "front", 0), (-0.055, 1.425, "back", 0),
            (0.0, 1.43, "back", 0)]
    path, N = SD.surface_path(tree, spec, step=0.02)
    L, N2, D = G.nearest(tree, path, 0.2)
    out.append(G.tube(L + N2 * 0.0035, 0.0011, "src-chain", sides=4, normals=N2, cap=True))
    c, n = G.cast(tree, (0.0, -0.5, 1.273), (0, 1, 0), 1.0)
    out.append(crown_plate(c + n * 0.004, n, (0, 0, 1), 0.016, 0.013, 0.0025, "src-pendant"))
    # Hoops: through each ear's lobe, hanging. The ear: the head's outermost points at ear height
    # behind the cheek; its lobe the lowest point of the ear's outer rim.
    H = S.verts(skin)
    part = SD.part_of_faces(skin)
    hv = np.zeros(len(H), bool)
    for p, k in zip(skin.data.polygons, part):
        if k == "head":
            hv[list(p.vertices)] = True
    for sx, key in ((1, "L"), (-1, "R")):
        m = hv & (H[:, 0] * sx > 0.03) & (H[:, 2] > 1.5) & (H[:, 2] < 1.62) & (H[:, 1] > -0.02) & (H[:, 1] < 0.06)
        Q = H[m]
        if not len(Q):
            continue
        ear_c = Q[np.argmax(Q[:, 0] * sx)]
        rim = Q[(np.linalg.norm(Q - ear_c, axis=1) < 0.035) & (Q[:, 0] * sx > ear_c[0] * sx - 0.014)]
        lobe = rim[np.argmin(rim[:, 2])]
        c = lobe + np.array([0.0015 * sx, 0.0, -0.0115])
        o = G.torus(c, (1, 0, 0), 0.0105, 0.0011, f"src-hoop-{key}", seg=20, sides=5)
        G.rigid(o, {"Head": 1.0})
        out.append(o)
    return out


# ---- boots -------------------------------------------------------------------------------------------


def combat_boot(sides=30):
    """A heavy lace-up combat boot on a platform sole as one closed solid (normalised: toes to -y,
    sole on z 0, length 1): a deep lugged platform with a welt, a rounded steel-toe box, the shaft
    to mid shin, a padded collar, a lining down to a closed floor. UVs: u round the boot (the laces'
    front at u 0.5), v up it."""
    H = 1.06

    def outline(yf, yb, wf, wb, z, n=sides):
        pts = []
        for k in range(n):
            u = k / n
            phi = 2 * math.pi * u
            cy, a = (yf + yb) / 2, (yb - yf) / 2
            c, s = math.cos(phi), math.sin(phi)
            y = cy + a * np.sign(c) * abs(c) ** (2 / 2.6)
            t = (y - yf) / max(yb - yf, 1e-6)
            w = wf + (wb - wf) * t
            x = w * np.sign(s) * abs(s) ** (2 / 2.6)
            pts.append((x, y, z))
        return pts

    prof = [(0.0, -0.52, 0.52, 0.2, 0.175), (0.05, -0.535, 0.535, 0.21, 0.185), (0.11, -0.535, 0.535, 0.21, 0.185),
            (0.125, -0.515, 0.52, 0.195, 0.165), (0.17, -0.49, 0.5, 0.185, 0.155), (0.22, -0.43, 0.49, 0.172, 0.148),
            (0.29, -0.31, 0.47, 0.157, 0.142), (0.37, -0.16, 0.45, 0.142, 0.132), (0.46, -0.05, 0.43, 0.13, 0.124),
            (0.57, 0.01, 0.42, 0.122, 0.12), (0.7, 0.03, 0.415, 0.122, 0.12), (0.84, 0.035, 0.415, 0.126, 0.123),
            (0.97, 0.03, 0.42, 0.132, 0.129), (H, 0.025, 0.425, 0.137, 0.133)]
    rings = [outline(*p[1:], p[0]) for p in prof]
    z, yf, yb, wf, wb = prof[-1]
    for dz, ins in ((0.015, 0.02), (0.0, 0.034), (-0.1, 0.036), (-0.2, 0.036)):
        rings.append(outline(yf + ins, yb - ins, wf - ins, wb - ins, z + dz))
    o = G.loft(np.array(rings), "src-boot")
    return o, H
