"""
The Champion's outfit (champion.py), designed round his body in the fighter's bind space
(metres, Z up, facing -Y), as Mad Joker's (mad_joker_design):

  trunks     wide black satin boxing trunks: closed tubes round each thigh and the hips (the
             skin's radius plus a looseness that widens toward the hems), united by a voxel
             remesh, cut at the waist and above the knees, 4 mm thick
  belt       the championship belt: a thick leather band round the trunks' waistband, a large
             curved front plate with the roaring lion (TahmidTauz's lion head sculpture), the
             crown over it (the royal crown prop of Wirtualne Muzea Malopolski, CC0), a laurel
             wreath round it (Sleepingcattoo's laurel wreath), red gems; two side plates
  robe       the hooded boxing robe: its shoulders, back, sides and the wide sleeves to the elbow
             are the skin's own faces lifted off it (so the robe meets the arm at the armpit as
             the skin does: no seam to see through), open down the front; from its lower edge
             the skirt hangs to mid-calf (each column straight down from the widest point under
             it, flaring toward the hem), a golden fringe under the hem; 4 mm thick, the inner
             side its lining and the rim its edge
  hood       a deep hood over the head (premium.py's hood for Azrael, here soft and smooth),
             its cowl lying over the robe's collar
  chain      a heavy gold chain round the neck with a round lion medallion on the chest
  wraps      white hand wraps from mid-forearm over the wrist, the palm and the knuckles (the
             fingers and the thumb's tip bare), the skin's own faces lifted 2.5 mm
  beard      a thick groomed beard and moustache: the jaw's, chin's and upper lip's skin faces
             lifted into a solid shell, thick at the chin, thin at its edges (no cards, no
             transparency)

Every part is a closed solid or lies on a surface it covers (no hole to see through).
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

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "sources")
ARM = D.ARM_BONES
HEADISH = D.HEAD_BONES[:5]


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


# ---- trunks -------------------------------------------------------------------------------------

TRUNK_TOP = ([0, 60, 120, 180], [1.118, 1.124, 1.138, 1.146])  # waistband top by azimuth (deg)
TRUNK_HEM = 0.705  # hems above the knees (knee joint 0.599)


def trunk_top(P):
    th = np.degrees(np.abs(np.arctan2(P[:, 0], -P[:, 1])))
    return np.interp(th, *TRUNK_TOP)


def trunk_field(P):
    """> 0 inside the trunks' height range (the waistband top down to the hem; the hem a little
    higher on the outside of each thigh, the cut of boxing trunks)."""
    side = np.clip((np.abs(P[:, 0]) - 0.1) / 0.08, 0, 1)
    return np.minimum(trunk_top(P) - P[:, 2], P[:, 2] - (TRUNK_HEM + 0.025 * side))


def trunks(skin, Lc):
    tree = G.bvh(skin)

    def loose_leg_of(sx):
        def loose(c, d, r):
            z = c[2]
            lo = np.interp(z, [0.6, 0.7, 0.8, 0.9, 1.0], [0.05, 0.045, 0.034, 0.024, 0.016])
            inward = float(np.clip(-sx * d[0], 0, 1))
            lo *= 1 - 0.65 * inward
            return max(lo, 0.006)
        return loose

    def loose_hip(c, d, r):
        back = max(0.0, d[1])
        return float(np.interp(c[2], [0.88, 0.95, 1.05, 1.16], [0.024, 0.02, 0.012, 0.009])) + 0.006 * back

    solids = []
    for side in ("Left", "Right"):
        hip, knee = Lc[side + "UpLeg"], Lc[side + "Leg"]
        axis = [hip + np.array([0, 0, 0.03]), (hip + knee) / 2, knee + (hip - knee) * 0.05]
        rings = D.radial_rings(tree, axis, loose_leg_of(1 if side == "Left" else -1), sides=40)
        solids.append(G.loft(rings, f"src-trunks-{side}"))
    pel = Lc["Hips"]
    axis = [np.array([0, pel[1] + 0.005, 0.86]), np.array([0, pel[1], 1.2])]
    solids.append(G.loft(D.radial_rings(tree, axis, loose_hip, sides=56), "src-trunks-hips"))
    o = G.join(solids, "src-trunks")
    G.remesh(o, 0.007)
    G.smooth(o, 4, 0.5, keep_boundary=False)
    G.iso_cut(o, trunk_field)
    G.smooth_boundary(o, 6, 0.5)
    G.smooth(o, 2, 0.4)
    P, _ = S.push_out(S.verts(o), tree, 0.006, reach=0.05)
    S.set_verts(o, P)
    G.decimate_to(o, 1500)
    G.solid_shell(o, 0.004, offset=-1.0)
    G.triangulate(o)
    return o


# ---- the robe -----------------------------------------------------------------------------------

ROBE_WAIST = 1.13  # where the skirt leaves the body (its top row)
ROBE_HEM = 0.40  # mid-calf
FRINGE = 0.045


def open_half(z):
    """Half-width of the robe's front opening at height z (open over the chest and the abs,
    round the neck at the collar)."""
    return np.interp(z, [0.9, 1.13, 1.3, 1.42, 1.5, 1.58, 1.66], [0.17, 0.165, 0.158, 0.152, 0.15, 0.15, 0.15])


def robe_field(P, Lc):
    """> 0 where the robe's upper part is: above its waist, below the collar, outside the front
    opening; the sleeves stop just past the elbows."""
    z = P[:, 2]
    zn = Lc["Neck"][2]
    collar = (zn - 0.035) + 0.03 * np.clip(P[:, 1] / 0.08, -1, 1)  # higher at the back of the neck
    f = np.minimum(z - ROBE_WAIST, collar - z)
    front = np.clip((-P[:, 1] + 0.02) / 0.04, 0, 1)
    op = np.abs(P[:, 0]) - open_half(z)
    f = np.where(front > 0.5, np.minimum(f, op), f)
    for side, sx in (("Left", 1), ("Right", -1)):
        a, e = Lc[side + "Arm"], Lc[side + "ForeArm"]
        u = e - a
        t = ((P - a) @ u) / (u @ u)
        on = P[:, 0] * sx > abs(a[0]) - 0.02
        f = np.where(on, np.minimum(f, (1.1 - t) * np.linalg.norm(u)), f)
    return f


def robe_upper(skin, Lc):
    """The robe's shoulders, back, sides and sleeves: the skin's faces there, lifted off it (more
    toward the sleeves' openings and the waist), smoothed over the muscles' hollows."""
    part = D.part_of_faces(skin)
    C = G.face_centres(skin)
    keep = np.isin(part, ["body", "arm", "head", "bridge"]) & (C[:, 2] > ROBE_WAIST - 0.03)
    keep &= C[:, 2] < Lc["Neck"][2] + 0.03
    # Not the forearms past the sleeve, nor the hands.
    for side, sx in (("Left", 1), ("Right", -1)):
        a, e = Lc[side + "Arm"], Lc[side + "ForeArm"]
        u = e - a
        t = ((C - a) @ u) / (u @ u)
        keep &= ~((C[:, 0] * sx > abs(a[0])) & (t > 1.25))
    o = G.duplicate_faces(skin, "src-robe", keep)
    G.triangulate(o)
    G.iso_cut(o, lambda Q: robe_field(Q, Lc))
    G.smooth_boundary(o, 8, 0.5)
    # The waist's edge (the skirt's top row), marked before anything moves.
    waist = G.boundary_mask(o) & (S.verts(o)[:, 2] < ROBE_WAIST + 0.012)
    tree = G.bvh(skin)
    P = S.verts(o)
    N = G.vertex_normals(o)
    # Looseness: 1.2 cm on the shoulders, more down the back and sides, the sleeves widening.
    loose = np.interp(P[:, 2], [ROBE_WAIST, 1.25, 1.45, 1.6], [0.03, 0.024, 0.014, 0.011])
    for side, sx in (("Left", 1), ("Right", -1)):
        a, e = Lc[side + "Arm"], Lc[side + "ForeArm"]
        u = e - a
        t = ((P - a) @ u) / (u @ u)
        on = P[:, 0] * sx > abs(a[0]) - 0.04
        sl = np.interp(t, [0.0, 0.3, 0.7, 1.1], [0.012, 0.016, 0.03, 0.05])
        loose = np.where(on & (t > 0), np.maximum(loose, sl), loose)
    P = P + N * loose[:, None]
    S.set_verts(o, P)
    # Over the hollows (the spine's groove, the armpit's): smoothed, kept outside the skin.
    for _ in range(4):
        G.smooth(o, 3, 0.5, keep_boundary=False)
        Q, _ = S.push_out(S.verts(o), tree, 0.009, reach=0.06)
        S.set_verts(o, Q)
    return o, waist


def boundary_chain(o, sel):
    """The open boundary vertices of `o` that `select(P)` picks, ordered along their chain (the
    skirt's top row: from the left front edge round the back to the right front edge)."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.verts.ensure_lookup_table()
    P = S.verts(o)
    adj = {}
    for e in bm.edges:
        if not e.is_boundary:
            continue
        a, b = (v.index for v in e.verts)
        if sel[a] and sel[b]:
            adj.setdefault(a, []).append(b)
            adj.setdefault(b, []).append(a)
    bm.free()
    ends = [v for v, n in adj.items() if len(n) == 1]
    if not ends:
        raise RuntimeError("robe: the waist edge is not an open chain")
    # Start at the end on his left (x > 0).
    start = max(ends, key=lambda v: P[v, 0])
    chain, prev = [start], None
    while True:
        nxt = [n for n in adj[chain[-1]] if n != prev]
        if not nxt:
            break
        prev = chain[-1]
        chain.append(nxt[0])
        if len(chain) > len(adj):
            break
    return chain


def hang_radius(tree, centre, az, zs, reach=0.7):
    """Per height, the body's outer radius along azimuth `az` round the vertical through
    `centre` (cast in from outside: the outermost surface, legs included)."""
    d = np.array([math.sin(az), -math.cos(az), 0.0])
    out = []
    for z in zs:
        o = np.array([centre[0], centre[1], z]) + d * reach
        hit = tree.ray_cast(Vector(o), Vector(-d), reach)
        out.append(reach - hit[3] if hit[0] is not None else 0.0)
    return np.array(out)


def robe_skirt(upper, waist, under, Lc, rows=14):
    """The skirt hung from the upper part's waist edge: each column from its top point straight
    down (its radius the widest of the body, the trunks and the belt under it, plus a looseness
    that grows toward the hem), to mid-calf. Built on the top row's own vertices (one mesh)."""
    chain = boundary_chain(upper, waist)
    P = S.verts(upper)
    T = P[chain]
    yc = Lc["Hips"][1] + 0.01
    c = np.array([0.0, yc])
    az = np.arctan2(T[:, 0] - c[0], -(T[:, 1] - c[1]))
    r0 = np.hypot(T[:, 0] - c[0], T[:, 1] - c[1])
    tree = G.bvh(under)
    t = np.linspace(0, 1, rows + 1)[1:] ** 1.15
    zs = ROBE_WAIST + (ROBE_HEM - ROBE_WAIST) * t
    zfine = np.linspace(ROBE_WAIST, ROBE_HEM, 40)
    R = np.zeros((len(chain), rows))
    for j, a in enumerate(az):
        body = hang_radius(tree, (0, yc), a, zfine)
        hang = np.maximum.accumulate(body)  # straight down from the widest point above
        side = abs(math.sin(a))
        back = max(0.0, -math.cos(a + math.pi))
        flare = 0.03 + (0.07 + 0.03 * back) * t ** 1.4
        R[j] = np.maximum(np.interp(zs, zfine[::-1], hang[::-1]) + flare, r0[j] + 0.6 * flare)
    # Smoothed round the columns (no column catching on a knee), and down each column.
    from scipy.ndimage import uniform_filter1d
    R = uniform_filter1d(R, 5, axis=0, mode="nearest")
    bm = bmesh.new()
    bm.from_mesh(upper.data)
    bm.verts.ensure_lookup_table()
    # Each vertex's height down the skirt (0 the waist row, 1 the hem, -1 above): the robe's
    # bones and weights are placed by it on each rig.
    lay = bm.verts.layers.float.get("skirt_h") or bm.verts.layers.float.new("skirt_h")
    for v in bm.verts:
        v[lay] = -1.0
    grid = [[bm.verts[i] for i in chain]]
    for v in grid[0]:
        v[lay] = 0.0
    for k in range(rows):
        row = []
        for j, a in enumerate(az):
            p = (c[0] + math.sin(a) * R[j, k], c[1] - math.cos(a) * R[j, k], zs[k])
            v = bm.verts.new(p)
            v[lay] = (k + 1) / rows
            row.append(v)
        grid.append(row)
    for k in range(rows):
        for j in range(len(chain) - 1):
            a, b, cc, d = grid[k][j], grid[k][j + 1], grid[k + 1][j + 1], grid[k + 1][j]
            try:
                bm.faces.new((a, d, cc, b))
            except ValueError:
                pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.verts.index_update()
    hem = [v.index for v in grid[-1]]
    bm.to_mesh(upper.data)
    bm.free()
    upper.data.update()
    return upper, hem


def outward_normals(o, centre_fn):
    """Faces turned to face away from the body's axis (centre_fn(P) -> axis point per point)."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.faces.ensure_lookup_table()
    score = 0.0
    for f in bm.faces:
        c = np.array(f.calc_center_median())
        score += float(np.dot(np.array(f.normal), c - centre_fn(c[None])[0]))
    if score < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


def body_axis(Lc):
    neck, hips = Lc["Neck"], Lc["Hips"]

    def f(P):
        z = np.clip(P[:, 2], 0, neck[2])
        t = np.clip((z - hips[2]) / (neck[2] - hips[2]), 0, 1)
        out = np.zeros_like(P)
        out[:, 1] = hips[1] + (neck[1] - hips[1]) * t
        out[:, 2] = z
        # Along the arms: their own axis.
        for side, sx in (("Left", 1), ("Right", -1)):
            a, e = Lc[side + "Arm"], Lc[side + "ForeArm"]
            on = P[:, 0] * sx > abs(a[0])
            if on.any():
                _, tt = S.point_segment_distance(P[on], a, e + (e - a) * 0.3)
                out[on] = a + tt[:, None] * ((e + (e - a) * 0.3) - a)
        return out
    return f


def fringe(o_robe, hem, Lc):
    """The golden fringe under the hem: a closed strip 4.5 cm deep whose lower edge is cut into
    teeth (every other point 1.4 cm shorter), each tooth a few strands in the texture."""
    P = S.verts(o_robe)
    yc = Lc["Hips"][1] + 0.01
    H = P[hem]
    # Resample along the hem for even teeth (about 1.6 cm apart).
    seg = np.linalg.norm(np.diff(H, axis=0), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])
    n = max(8, int(s[-1] / 0.016))
    ss = np.linspace(0, s[-1], n * 2 + 1)
    top = np.stack([np.interp(ss, s, H[:, k]) for k in range(3)], 1)
    top[:, 2] += 0.006  # tucked up under the hem's edge
    depth = np.where(np.arange(len(ss)) % 2 == 0, FRINGE, FRINGE - 0.014)
    bot = top.copy()
    bot[:, 2] -= depth
    # A little outward at the bottom (the fringe hangs off the hem's flare).
    radial = top[:, :2] - np.array([0.0, yc])
    radial /= np.maximum(np.linalg.norm(radial, axis=1, keepdims=True), 1e-9)
    bot[:, :2] += radial * 0.006
    rings = np.stack([top, bot], 0)
    o = G.obj_from("src-fringe", rings.reshape(-1, 3),
                   [(j, j + 1, len(ss) + j + 1, len(ss) + j) for j in range(len(ss) - 1)])
    G.solid_shell(o, 0.003, offset=0.0)
    G.triangulate(o)
    return o


def robe(skin, under, Lc):
    """The robe (upper part, skirt), its thickness and the fringe. Returns (robe, fringe)."""
    up, waist = robe_upper(skin, Lc)
    o, hem = robe_skirt(up, waist, under, Lc)
    outward_normals(o, body_axis(Lc))
    G.smooth(o, 2, 0.3, keep_boundary=True)
    fr = fringe(o, hem, Lc)
    G.triangulate(o)
    o.data.polygons.foreach_set("use_smooth", [True] * len(o.data.polygons))
    return o, fr


# ---- the face: his own features over the bust's ---------------------------------------------------

def head_centre(J):
    E = (J["CC_Base_L_Eye"] + J["CC_Base_R_Eye"]) / 2
    return E, np.array([0.0, E[1] + 0.07, E[2] - 0.005])


def face_features(skin, J):
    """A boxer's face over the bust's younger one: a heavier brow ridge (forward and down 3 mm,
    a set frown), a broader nose (12 % across) and a broader, heavier jaw and chin (6 % across
    under the mouth, the chin 3 mm forward). Only the face moves; smooth falloffs."""
    E, C = head_centre(J)
    P = S.verts(skin)
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    front = smoothstep(E[1] + 0.03, E[1] - 0.005, y)  # the face's front surface only
    out = P.copy()
    # Brow: over each eye, a band 1.2-2.6 cm above the eye's centre.
    for sx in (1, -1):
        d = np.hypot((x - sx * 0.032) / 0.03, (z - (E[2] + 0.019)) / 0.011)
        w = np.clip(1 - d, 0, 1) ** 1.5 * front
        out[:, 1] -= 0.003 * w
        out[:, 2] -= 0.0018 * w
    # Nose: across, about the centre line.
    dn = np.hypot(x / 0.03, (z - (E[2] - 0.042)) / 0.025)
    w = np.clip(1 - dn, 0, 1) * front
    out[:, 0] += x * 0.12 * w
    # Jaw and chin.
    wj = smoothstep(E[2] - 0.055, E[2] - 0.075, z) * smoothstep(E[2] - 0.14, E[2] - 0.12, z) * smoothstep(E[1] + 0.07, E[1] + 0.03, y)
    out[:, 0] += x * 0.06 * wj
    wc = np.clip(1 - np.hypot(x / 0.03, (z - (E[2] - 0.098)) / 0.018), 0, 1) * front
    out[:, 1] -= 0.003 * wc
    S.set_verts(skin, out)


# ---- the beard ------------------------------------------------------------------------------------

def beard_field(P, J):
    """> 0 over the beard (metres, roughly the distance in from its edge): the jaw, the chin and
    under it, the cheeks below the cheekbones, sideburns up to the temples, the moustache;
    not the lips."""
    E, C = head_centre(J)
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    ax = np.abs(x)
    mouth_z = E[2] - 0.059
    top = np.interp(ax, [0, 0.022, 0.034, 0.048, 0.06, 0.07, 0.08], [E[2] - 0.038, E[2] - 0.040, E[2] - 0.045, E[2] - 0.036, E[2] - 0.018, E[2] + 0.004, E[2] + 0.012])
    f_top = top - z
    bottom = np.interp(ax, [0, 0.04, 0.06, 0.08], [E[2] - 0.135, E[2] - 0.122, E[2] - 0.108, E[2] - 0.09])
    f_bot = z - bottom
    f_back = (E[1] + 0.085) - y - 0.02 * smoothstep(E[2] - 0.05, E[2] - 0.12, z)
    lips = np.hypot(x / 0.029, (z - mouth_z) / 0.0085) - 1.0
    f_lips = np.where(y < E[1] - 0.0, lips * 0.009, 1.0)
    return np.minimum.reduce([f_top, f_bot, f_back, f_lips])


def beard(skin, J):
    """The beard as a solid shell on the skin: the beard's skin faces copied and lifted along
    their normals, thickest on the chin (1.6 cm, groomed square), 1 cm along the jaw, thin on
    the cheeks and the moustache, nothing at its edge (it meets the skin: no gap)."""
    E, C = head_centre(J)
    part = D.part_of_faces(skin)
    Cf = G.face_centres(skin)
    keep = np.isin(part, ["face", "head", "bridge"]) & (Cf[:, 2] > E[2] - 0.16)
    o = G.duplicate_faces(skin, "src-beard", keep)
    G.triangulate(o)
    G.iso_cut(o, lambda Q: beard_field(Q, J))
    G.smooth_boundary(o, 4, 0.5)
    P = S.verts(o)
    N = G.vertex_normals(o)
    f = beard_field(P, J)
    x, z = P[:, 0], P[:, 2]
    chin = np.clip(1 - np.hypot(x / 0.05, (z - (E[2] - 0.115)) / 0.035), 0, 1)
    jaw = smoothstep(E[2] - 0.03, E[2] - 0.08, z)
    mous = (np.abs(z - (E[2] - 0.048)) < 0.012) & (np.abs(x) < 0.032)
    thick = 0.004 + 0.006 * jaw + 0.01 * chin
    thick = np.where(mous, 0.005, thick)
    edge = smoothstep(0.0, 0.012, f)
    lift = 0.0004 + thick * edge
    Q = P + N * lift[:, None]
    # The chin's beard squared off below (groomed): its lowest part pulled down and forward.
    Q[:, 2] -= 0.006 * chin * edge
    Q[:, 1] -= 0.004 * chin * edge
    S.set_verts(o, Q)
    G.smooth(o, 2, 0.4, keep_boundary=True)
    G.decimate_to(o, 1200)
    return o


# ---- the hood -------------------------------------------------------------------------------------

def smooth_grid(A, it=3, wrap_cols=True):
    for _ in range(it):
        B = A.copy()
        B[1:-1] = (A[:-2] + 2 * A[1:-1] + A[2:]) / 4
        if wrap_cols:
            B = (np.roll(B, 1, 1) + 2 * B + np.roll(B, -1, 1)) / 4
        A = B
    return A


def hood(head_objs, body_objs, J, Lc, cols=48, rows=22):
    """A deep, structured hood up over the head: a grid round the head (by azimuth) and up it (by
    elevation, from its hem lying 3 cm over the robe's collar to the crown): round the head the
    head's own shape (cast out from inside it: the head, the beard) plus a generous looseness, a
    soft peak at the back of the crown; below the jaw a cowl straight out to the collar. Open in
    front from the brow down to the chest (the face, the beard, the throat and the chain show),
    the opening drawn forward a little into a soft brim over the brow, never over the eyes.
    5 mm thick."""
    E, _ = head_centre(J)
    C = np.array([0.0, E[1] + 0.045, E[2] + 0.012])
    tree, _ = S.bvh_of(list(head_objs))
    rtree, _ = S.bvh_of(list(body_objs))
    A = np.linspace(-math.pi, math.pi, cols, endpoint=False)
    ca, sa = np.cos(A), np.sin(A)

    def ray(a, e):
        return np.array([math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)])
    # The hem: where a ray from the head's centre first meets the robe (its collar), 5 degrees on.
    e_hem = np.full(cols, np.nan)
    r_hem = np.full(cols, np.nan)
    for c, a in enumerate(A):
        for deg in np.arange(-25, -86, -1.0):
            hit = rtree.ray_cast(Vector(C + [2e-4, 0, 0]), Vector(ray(a, math.radians(deg))), 0.4)
            if hit[0] is not None:
                e2 = math.radians(deg - 5)
                h2 = rtree.ray_cast(Vector(C + [2e-4, 0, 0]), Vector(ray(a, e2)), 0.45)
                e_hem[c] = e2
                r_hem[c] = (h2[3] if h2[0] is not None else hit[3]) + 0.012
                break
    idx = np.arange(cols)
    ok = np.isfinite(e_hem)
    e_hem = np.interp(idx, idx[ok], e_hem[ok], period=cols)
    r_hem = np.interp(idx, idx[ok], r_hem[ok], period=cols)
    e_hem = smooth_grid(e_hem[None, :].repeat(3, 0), 2)[1]
    r_hem = smooth_grid(r_hem[None, :].repeat(3, 0), 2)[1]
    hem = e_hem
    top = math.radians(89)
    T = np.linspace(0, 1, rows)[:, None]
    Eg = hem[None, :] + (top - hem[None, :]) * T
    Dd = np.stack([np.sin(A)[None, :] * np.cos(Eg), -np.cos(A)[None, :] * np.cos(Eg), np.sin(Eg)], -1)
    R0 = np.full((rows, cols), np.nan)
    for r in range(rows):
        for c in range(cols):
            hit = tree.ray_cast(Vector(C + [2e-4, 0, 0]), Vector(Dd[r, c]), 0.26)
            if hit[0] is not None:
                R0[r, c] = hit[3]
    for r in range(rows):
        bad = np.isnan(R0[r])
        if bad.any() and (~bad).any():
            R0[r, bad] = np.interp(idx[bad], idx[~bad], R0[r, ~bad], period=cols)
        elif bad.all():
            R0[r] = 0.12
    Rs = np.maximum(smooth_grid(R0, 6), R0 + 0.006)
    se = np.sin(Eg)
    loose = 0.032 + 0.016 * np.clip(se, 0, 1) + 0.024 * np.clip(-ca, 0, 1)[None, :]
    # A soft fullness at the back of the crown (rounded, never a point).
    peak = np.clip(1 - np.abs(Eg - math.radians(50)) / math.radians(30), 0, 1) * np.clip(-ca, 0, 1)[None, :] ** 2
    R = Rs + loose + 0.012 * peak
    t = np.clip((Eg - math.radians(70)) / math.radians(19), 0, 1)
    R = R * (1 - t) + R.mean(1, keepdims=True) * t
    # Below the jaw: the cowl, straight out to the hem over the collar.
    ej = math.radians(-30)
    for c in range(cols):
        below = Eg[:, c] < ej
        if not below.any():
            continue
        rj = np.interp(ej, Eg[:, c], R[:, c])
        tt = np.clip((Eg[below, c] - hem[c]) / max(ej - hem[c], 1e-3), 0, 1)
        tt = tt * tt * (3 - 2 * tt)
        R[below, c] = r_hem[c] + (rj - r_hem[c]) * tt
    # Soft folds round the back and sides (the satin's weight).
    R += 0.004 * np.sin(A[None, :] * 9 + Eg * 2.5) * np.clip(-ca + 0.3, 0, 1)[None, :]
    Gp = C + Dd * R[..., None]
    tree, _ = S.bvh_of(list(head_objs) + list(body_objs))

    def half(e):
        return math.radians(np.interp(math.degrees(e), [-90, -40, -8, 20, 32, 41], [60, 62, 64, 52, 32, 0]))
    cell = np.ones((rows - 1, cols), bool)
    for r in range(rows - 1):
        for c in range(cols):
            c2 = (c + 1) % cols
            a = (A[c] + (A[c2] if c2 else math.pi)) / 2
            e = (Eg[r, c] + Eg[r, c2] + Eg[r + 1, c] + Eg[r + 1, c2]) / 4
            if abs(a) < half(e):
                cell[r, c] = False
    rr_, cc_ = np.nonzero(~cell)
    dist = np.full((rows, cols), 99.0)
    for r in range(rows):
        for c in range(cols):
            dc = np.minimum(np.abs(cc_ + 0.5 - c), cols - np.abs(cc_ + 0.5 - c))
            dist[r, c] = np.min(np.hypot(rr_ + 0.5 - r, dc))
    near = np.clip(1 - dist / 4.0, 0, 1) ** 1.6
    up = np.clip((Eg - math.radians(-10)) / math.radians(40), 0, 1.2)
    mid = np.clip(1 - np.abs(A)[None, :] / math.radians(64), 0, 1) ** 0.6
    fwd = smooth_grid(0.02 * near * up, 2)
    brim = smooth_grid(0.018 * near * up * mid, 2)
    Gp[..., 1] -= fwd + brim
    Gp[..., 2] -= 0.35 * brim
    UV = np.zeros((rows, cols, 2))
    UV[..., 0] = np.arange(cols)[None, :] / cols
    UV[..., 1] = np.linspace(0, 1, rows)[:, None]
    import premium as PR
    o = PR.grid_object("src-hood", Gp, UV, keep=cell, wrap=True)
    # The crown closed: the top row's small ring capped by a fan round a point (left open, the
    # thickness gave it a rim and the border painter a gold ring on top of the head).
    bm = bmesh.new()
    bm.from_mesh(o.data)
    loops, seen = [], set()
    for e0 in [e for e in bm.edges if e.is_boundary]:
        if e0 in seen:
            continue
        loop, st = [], [e0]
        seen.add(e0)
        while st:
            e = st.pop()
            loop.append(e)
            for v in e.verts:
                for e2 in v.link_edges:
                    if e2.is_boundary and e2 not in seen:
                        seen.add(e2)
                        st.append(e2)
        loops.append(loop)
    ring = max(loops, key=lambda L: np.mean([v.co.z for e in L for v in e.verts]))
    made = bmesh.ops.holes_fill(bm, edges=ring, sides=0)["faces"]
    if made:
        bmesh.ops.poke(bm, faces=made)
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()
    PR.smooth_boundary(o, 8, 0.5)
    PR.recalc_normals(o)
    P = S.verts(o)
    N = PR.vertex_normals(o)
    if ((P - C) * N).sum(1).mean() < 0:
        PR.recalc_normals(o, inside=True)
    for _ in range(3):
        Pm, moved = S.push_out(S.verts(o), tree, 0.014, reach=0.1)
        S.set_verts(o, S.relax(o, Pm, iters=1, factor=0.3, mask=moved))
    Pm, _ = S.push_out(S.verts(o), tree, 0.010, reach=0.1)
    S.set_verts(o, Pm)
    # (Its thickness, lining and rim: champion.solidify.)
    G.triangulate(o)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


# ---- sourced ornaments ----------------------------------------------------------------------------

def ornament(folder, name, height=None, width=None, depth=None, faces=None, rot_x=0.0):
    """A downloaded ornament (sources/<folder>) as one mesh: decimated to `faces`, turned
    `rot_x` degrees about x, scaled to `height` (z) or `width` (x), its depth (y) squashed to
    `depth` (a relief), centred on the origin with its back at y = 0 (its front toward -y)."""
    import mad_joker_design as MD
    o = MD.import_src(folder, name)
    if faces and G.tris(o) > faces:
        # Welded first (the import splits vertices at UV seams, which stalls the collapse); a
        # model of many touching parts (the crown) closed into one skin by a voxel remesh.
        ext = float(np.ptp(S.verts(o), 0).max())
        weld(o, ext * 1e-4)
        G.decimate_to(o, max(faces, 60000))
        G.decimate_to(o, faces)
        if G.tris(o) > faces * 1.5:
            o2 = MD.import_src(folder, name)
            weld(o2, ext * 1e-4)
            G.decimate_to(o2, 60000)
            G.apply_mod(o2, "REMESH", mode="VOXEL", voxel_size=ext / 110)
            for _ in range(2):
                G.decimate_to(o2, faces)
            drop_islands(o2, 8)
            o2.data.polygons.foreach_set("use_smooth", [True] * len(o2.data.polygons))
            o2.data.uv_layers.new(name="UVMap")
            bpy.data.objects.remove(o)
            o = o2
    P = S.verts(o)
    if rot_x:
        a = math.radians(rot_x)
        R = np.array([[1, 0, 0], [0, math.cos(a), -math.sin(a)], [0, math.sin(a), math.cos(a)]])
        P = P @ R.T
    lo, hi = P.min(0), P.max(0)
    P = P - (lo + hi) / 2
    k = height / (hi[2] - lo[2]) if height else width / (hi[0] - lo[0])
    P *= k
    if depth:
        P[:, 1] *= depth / max(P[:, 1].max() - P[:, 1].min(), 1e-9)
    P[:, 1] -= P[:, 1].max()
    S.set_verts(o, P)
    return o


def drop_islands(o, min_faces):
    """Loose pieces of fewer than `min_faces` faces removed."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    seen, gone = set(), []
    for f in bm.faces:
        if f in seen:
            continue
        part, st = [], [f]
        seen.add(f)
        while st:
            g = st.pop()
            part.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h not in seen:
                        seen.add(h)
                        st.append(h)
        if len(part) < min_faces:
            gone += part
    bmesh.ops.delete(bm, geom=gone, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


def place(o, at, normal, up=(0, 0, 1)):
    """Move an ornament made facing -y (its back at y = 0) onto `at`, facing `normal`."""
    n = np.asarray(normal, float)
    n /= np.linalg.norm(n)
    u = np.asarray(up, float) - (np.asarray(up, float) @ n) * n
    u /= np.linalg.norm(u)
    x = np.cross(u, -n)  # the ornament's +x
    P = S.verts(o)
    Q = np.asarray(at) + P[:, 0:1] * x + P[:, 1:2] * (-n) + P[:, 2:3] * u
    S.set_verts(o, Q)
    return o


def gem(at, normal, r, name):
    """A cut red stone: an eight-sided cabochon (a crown of facets over a short girdle)."""
    n = np.asarray(normal, float) / np.linalg.norm(normal)
    ref = np.array([0, 0, 1.0]) if abs(n[2]) < 0.9 else np.array([1.0, 0, 0])
    e1 = np.cross(n, ref)
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(n, e1)
    k = 8
    P = [np.asarray(at) - n * 0.002]
    for j in range(k):
        a = 2 * math.pi * j / k
        P.append(np.asarray(at) + (e1 * math.cos(a) + e2 * math.sin(a)) * r + n * 0.001)
    for j in range(k):
        a = 2 * math.pi * (j + 0.5) / k
        P.append(np.asarray(at) + (e1 * math.cos(a) + e2 * math.sin(a)) * r * 0.55 + n * r * 0.75)
    P.append(np.asarray(at) + n * r * 0.95)
    F = []
    for j in range(k):
        j2 = (j + 1) % k
        F.append((0, 1 + j2, 1 + j))
        F.append((1 + j, 1 + j2, 1 + k + j))
        F.append((1 + j2, 1 + k + j2, 1 + k + j))
        F.append((1 + k + j, 1 + k + j2, 2 * k + 1))
    o = G.obj_from(name, P, F)
    G.recalc_outward(o)
    return o


# ---- the championship belt --------------------------------------------------------------------

BELT = {"front": (1.05, 1.128), "back": (1.062, 1.14)}


def belt(trunks, Lc):
    """The championship belt. Returns {name: object}: the band, the front plate and its raised
    inner plate, the lion, the crown, the laurel wreath, the red gems and the two side plates."""
    tree = G.bvh(trunks)
    yc = Lc["Hips"][1]
    cols = 72
    rings = []
    for k in range(4):
        ring = []
        for j in range(cols):
            a = 2 * math.pi * j / cols
            d = np.array([math.sin(a), -math.cos(a), 0.0])
            back = (1 - math.cos(a)) / 2
            z0 = BELT["front"][0] + (BELT["back"][0] - BELT["front"][0]) * back
            z1 = BELT["front"][1] + (BELT["back"][1] - BELT["front"][1]) * back
            z = z0 + (z1 - z0) * k / 3
            o = np.array([0, yc, z]) + d * 0.5
            hit = tree.ray_cast(Vector(o), Vector(-d), 0.5)
            r = 0.5 - hit[3] if hit[0] is not None else 0.16
            ring.append(np.array([0, yc, z]) + d * (r + 0.002))
        rings.append(ring)
    rings = np.array(rings)
    # Round the columns: no lump where a fold of the trunks stood out.
    from scipy.ndimage import uniform_filter1d
    rr = rings - np.array([0, yc, 0])
    rad = np.linalg.norm(rr[..., :2], axis=-1)
    rad = uniform_filter1d(np.maximum.reduce([rad, uniform_filter1d(rad, 5, axis=1, mode="wrap")]), 3, axis=1, mode="wrap")
    ang = np.arctan2(rr[..., 0], -rr[..., 1])
    rings[..., 0] = np.sin(ang) * rad
    rings[..., 1] = yc - np.cos(ang) * rad
    band = G.loft(rings, "src-belt", cap_start=False, cap_end=False)
    G.recalc_outward(band)
    G.solid_shell(band, 0.007, offset=1.0)
    G.triangulate(band)
    out = {"belt": band}
    btree = G.bvh(band)
    zc = (BELT["front"][0] + BELT["front"][1]) / 2 + 0.006
    front, n = G.outer_point(btree, (0, yc, zc), (0, -1, 0), 0.5)
    plate = G.patch_solid(btree, front, (0, -1, 0), (0, 0, 1), 0.26, 0.185, 0.009, "src-plate", n=18, m=14,
                          inset=0.002, round_=2.8)
    out["plate"] = plate
    ptree = G.bvh(plate)
    pf, _ = G.outer_point(ptree, (0, yc, zc), (0, -1, 0), 0.5)
    inner = G.patch_solid(ptree, pf, (0, -1, 0), (0, 0, 1), 0.185, 0.14, 0.006, "src-plateinner", n=14, m=12,
                          inset=0.001, round_=2.2)
    out["plateinner"] = inner
    itree = G.bvh(inner)
    ifr, _ = G.outer_point(itree, (0, yc, zc), (0, -1, 0), 0.5)
    lion = ornament("lionhead", "src-lion", height=0.098, depth=0.04, faces=1300)
    place(lion, ifr + np.array([0, 0.004, -0.012]), (0, -1, 0))
    out["lion"] = lion
    crown = ornament("crown", "src-crown", width=0.062, depth=0.022, faces=420)
    ctop = S.verts(lion)[:, 2].max()
    cz = ctop + 0.012
    cf, _ = G.outer_point(itree, (0, yc, min(cz, ifr[2] + 0.06)), (0, -1, 0), 0.5)
    place(crown, np.array([0, cf[1] + 0.003, cz]), (0, -1, 0))
    out["crown"] = crown
    laurel = ornament("laurel", "src-laurel", width=0.17, depth=0.012, faces=900, rot_x=-90)
    # The wreath's open end up (the crown sits in it): its vertices' angles round its centre.
    P = S.verts(laurel)
    ang = np.degrees(np.arctan2(P[:, 0], P[:, 2]))
    hist, edges = np.histogram(ang, bins=36, range=(-180, 180))
    gap = (edges[np.argmin(hist)] + 5)
    a = math.radians(-gap)
    R = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])
    S.set_verts(laurel, P @ R.T)
    place(laurel, ifr + np.array([0, 0.003, -0.004]), (0, -1, 0))
    out["laurel"] = laurel
    # Gems: four on the outer plate's rim, one on each side plate.
    gems = []
    for k, (gx, gz) in enumerate(((0.108, 0.0), (-0.108, 0.0), (0.075, -0.066), (-0.075, -0.066), (0.075, 0.07), (-0.075, 0.07))):
        p, nn = G.outer_point(ptree, (gx, yc, zc + gz), (0, -1, 0), 0.5)
        if p is not None:
            gems.append(gem(p, nn, 0.0065, f"src-gem{k}"))
    for side, sx in (("L", 1), ("R", -1)):
        a = math.radians(72)
        d = np.array([sx * math.sin(a), -math.cos(a), 0])
        p, nn = G.outer_point(btree, (0, yc, zc), d, 0.5)
        sp = G.patch_solid(btree, p, d, (0, 0, 1), 0.085, 0.07, 0.006, f"src-sideplate-{side}", n=10, m=8,
                           inset=0.002, round_=3.0)
        out[f"sideplate-{side}"] = sp
        q, nq = G.outer_point(G.bvh(sp), (0, yc, zc), d, 0.5)
        gems.append(gem(q, nq, 0.0075, f"src-gem-{side}"))
    out["gems"] = G.join(gems, "src-gems")
    return out


# ---- the gold chain and the lion medallion --------------------------------------------------------

def nearest1(tree, p, reach=0.2):
    loc, nor, _, _ = tree.find_nearest(Vector(p), reach)
    if loc is None:
        return None, None
    return np.array(loc), np.array(nor)


def weld(o, dist=1e-5):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


def chain(skin, Lc):
    """A heavy gold chain (a flattened tube, the links in its texture) round the base of the neck
    and down the chest in a deep U to the medallion; the medallion: a gold disc with a raised
    rim and the roaring lion in relief, on a bail. Returns (chain, medallion)."""
    tree = G.bvh(skin)
    zn = Lc["Neck"][2]
    half = [(0.0, 0.085, zn - 0.035), (0.055, 0.07, zn - 0.04), (0.095, 0.02, zn - 0.055), (0.1, -0.035, zn - 0.085),
            (0.082, -0.075, zn - 0.13), (0.052, -0.1, zn - 0.18), (0.022, -0.113, zn - 0.215), (0.0, -0.116, zn - 0.225)]
    ctrl = [np.array(p) for p in half] + [np.array((-p[0], p[1], p[2])) for p in half[-2:0:-1]]
    path = G.catmull(np.array(ctrl + [ctrl[0]]), 84)[:-1]
    # On the body: each point to the surface (the chest, the traps), 7 mm out.
    Pn, Nn = [], []
    for p in path:
        q, n = nearest1(tree, p, 0.2)
        if q is None:
            q, n = p, np.array([0, -1.0, 0])
        Pn.append(np.asarray(q) + np.asarray(n) * 0.0075)
        Nn.append(np.asarray(n))
    Pn, Nn = np.array(Pn), np.array(Nn)
    for _ in range(4):
        Pn = 0.5 * Pn + 0.25 * (np.roll(Pn, 1, 0) + np.roll(Pn, -1, 0))
    path = np.concatenate([Pn, Pn[:1]])
    ch = G.tube(path, 0.0068, "src-chain", sides=6, flat=0.5, normals=np.concatenate([Nn, Nn[:1]]), cap=False)
    weld(ch, 1e-4)
    G.triangulate(ch)
    # The medallion under the chain's lowest point.
    low = Pn[np.argmin(Pn[:, 2])]
    q, n = nearest1(tree, low + np.array([0, 0, -0.045]), 0.2)
    centre = np.asarray(q) + n * 0.006
    disc = G.patch_solid(tree, centre, n, (0, 0, 1), 0.066, 0.066, 0.007, "src-medal", n=10, m=10, inset=-0.004,
                         round_=2.0)
    dtree = G.bvh(disc)
    front, nf = G.outer_point(dtree, centre - n * 0.05, n, 0.2)
    lion = ornament("lionhead", "src-medallion-lion", height=0.046, depth=0.012, faces=360)
    place(lion, np.asarray(front) - n * 0.002, n)
    bail = G.torus(centre + np.array([0, 0, 0.039]) + n * 0.002, np.cross(n, (0, 0, 1)), 0.009, 0.0032, "src-bail",
                   seg=10, sides=6)
    med = G.join([disc, lion, bail], "src-medallion")
    return ch, med


# ---- hand wraps ---------------------------------------------------------------------------------

def wraps(skin, Lc):
    """White boxing wraps: from a third up the forearm over the wrist, round the palm and the back
    of the hand, over the knuckles and up the thumb's first joint; the fingers bare. The skin's
    own faces there, lifted 2.5 mm (3.5 mm over the knuckles, layered), their edges on the skin.
    Returns [left, right]."""
    vdom = D.dominant(skin)
    fdom = D.face_dominant(skin, vdom)
    C = G.face_centres(skin)
    part = D.part_of_faces(skin)
    out = []
    for side, sx, tag in (("Left", 1, "L_"), ("Right", -1, "R_")):
        e, w = Lc[side + "ForeArm"], Lc[side + "Hand"]
        u = w - e
        t = ((C - e) @ u) / (u @ u)
        own = C[:, 0] * sx > abs(e[0]) - 0.02
        hand = np.array([d is not None and d.startswith(tag) and D.has(d, ("Hand", "Thumb1", "Forearm", "Elbow"))
                         for d in fdom])
        keep = own & (part == "arm") & hand & (t > 0.66)
        o = G.duplicate_faces(skin, f"src-wrap-{side[0]}", keep)
        G.triangulate(o)
        G.smooth_boundary(o, 4, 0.5)
        P = S.verts(o)
        N = G.vertex_normals(o)
        tv = ((P - e) @ u) / (u @ u)
        knuck = np.clip((tv - 1.28) / 0.08, 0, 1)
        edge = np.clip(np.minimum(tv - 0.66, 1.5 - tv) / 0.04, 0, 1)
        bnd = G.boundary_mask(o)
        lift = (0.0025 + 0.001 * knuck) * np.where(bnd, 0.25, 1.0)
        S.set_verts(o, P + N * lift[:, None])
        G.smooth(o, 1, 0.3, keep_boundary=True)
        out.append(o)
    return out


def boxing_boot(sides=28):
    """The high-top boxing boot as one closed solid (as sakura_design.combat_boot, normalised:
    toes to -y, sole on z 0, length 1): a thin sole, a slim toe, the shaft up to mid-calf; inside
    the collar the lining down to a closed floor. UVs: u round the boot (the laces at u 0.5),
    v up its rings (17, as combat_boot's: champion_tex paints it)."""
    H = 1.1

    def outline(yf, yb, wf, wb, z, n=sides):
        pts = []
        for k in range(n):
            phi = 2 * math.pi * k / n
            cy, a = (yf + yb) / 2, (yb - yf) / 2
            c, s = math.cos(phi), math.sin(phi)
            y = cy + a * np.sign(c) * abs(c) ** (2 / 2.6)
            t = (y - yf) / max(yb - yf, 1e-6)
            w = wf + (wb - wf) * t
            x = w * np.sign(s) * abs(s) ** (2 / 2.6)
            pts.append((x, y, z))
        return pts
    prof = [(0.0, -0.5, 0.5, 0.17, 0.145), (0.02, -0.51, 0.51, 0.176, 0.152), (0.04, -0.505, 0.505, 0.174, 0.15),
            (0.09, -0.485, 0.495, 0.168, 0.146), (0.15, -0.43, 0.485, 0.16, 0.142), (0.22, -0.32, 0.465, 0.15, 0.137),
            (0.3, -0.17, 0.445, 0.14, 0.13), (0.4, -0.05, 0.425, 0.128, 0.123), (0.52, 0.015, 0.41, 0.122, 0.118),
            (0.67, 0.03, 0.405, 0.126, 0.122), (0.82, 0.03, 0.41, 0.136, 0.13), (0.97, 0.025, 0.42, 0.148, 0.14),
            (H, 0.02, 0.43, 0.158, 0.15)]
    rings = [outline(*p[1:], p[0]) for p in prof]
    z, yf, yb, wf, wb = prof[-1]
    for dz, ins in ((0.012, 0.016), (0.0, 0.028), (-0.1, 0.03), (-0.2, 0.03)):
        rings.append(outline(yf + ins, yb - ins, wf - ins, wb - ins, z + dz))
    o = G.loft(np.array(rings), "src-boot")
    return o, H
