"""
Battle Bunny's look (bunny.py), designed round Jungle Jim's CC4 fighter in his bind space (metres,
Z up, the face toward -Y), as Mad Joker and The Champion.

  suit     the fighter's own skin (head and eyes off) padded out along its normals: thick at the
           shoulders, chest and belly, less down the limbs, a few millimetres on the hands (the
           gloves keep five fingers that close round a grip); so every joint bends with the body's
           own weights and there is no seam to open
  collar   a padded ring round the neck, bridging the suit and the mascot head when it turns
  head     Minimoku's Cute Bunny head (`sources/bb_minimoku`, CC BY) closed at the neck and
           reshaped: taller and deeper to hold a man's head, a longer muzzle, fuller cheeks
  face     its own bead eyes under heavy plush lids (a level, unimpressed look), its brows turned
           down at the nose, a rounded nose, a stitched mouth line and two felt buck teeth
  ears     Minimoku's ears, lengthened, with their pink inner panels; the right stands, the left
           folds forward halfway up and hangs; each on three cosmetic bones (ear_<L|R><1-3>)
  belly    a padded off-white oval panel on the front
  tail     a small white pom-pom on the seat
  patches  sewn-on repair patches (left knee, right elbow, left shoulder blade)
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

SRC = os.path.join(S.HERE, "sources")
HEAD_C = np.array([0.0, -0.012, 1.795])  # the mascot head's centre (the fighter's head: 1.66..1.90)
HEAD_SIZE = np.array([0.252, 0.236, 0.262])  # its width, depth and height (m)


def smoothstep(e0, e1, x):
    t = np.clip((np.asarray(x, float) - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


# ---- the suit -------------------------------------------------------------------------------------

# How far the suit stands off the skin (m), by the vertex's strongest bone.
PAD = (
    (("Finger", "Thumb", "Index", "Mid", "Ring", "Pinky"), 0.0026),
    (("Hand",), 0.0045),
    (("ForearmTwist", "Forearm", "Elbow"), 0.015),
    (("Upperarm",), 0.019),
    (("Clavicle", "Breast", "Ribs", "Spine02"), 0.036),
    (("Spine01", "Waist"), 0.034),
    (("Pelvis", "Hip"), 0.028),
    (("Thigh",), 0.024),
    (("Knee",), 0.02),
    (("Calf",), 0.019),
    (("Foot", "Toe"), 0.006),
    (("Neck",), 0.010),
)


def pad_of(name):
    for keys, d in PAD:
        if name and D.has(name, keys):
            return d
    return 0.014


def suit(skin, Lc):
    """The padded suit from the skin (head and eyes cut off below the mascot head's rim)."""
    o = skin.copy()
    o.data = skin.data.copy()
    o.name = "src-suit"
    G.link(o)
    # The fighter's own split normals go (they would shade his pecs and navel on the smooth suit).
    if "custom_normal" in o.data.attributes:
        o.data.attributes.remove(o.data.attributes["custom_normal"])
    part = D.part_of_faces(o)
    C = G.face_centres(o)
    # The head goes (the mascot head covers it to 1.66): the neck stays up to 1.70 in front, 1.71
    # behind, under the head's rim.
    top = 1.678 + 0.024 * smoothstep(-0.05, 0.08, C[:, 1])
    G.delete_faces(o, (part == "eye") | ((part == "head") & (C[:, 2] > top)))
    P = S.verts(o)
    N = G.vertex_normals(o)
    dom = D.dominant(o)
    d = np.array([pad_of(n) for n in dom])
    # The armpits and the inner thighs pad less (the two sides meet there).
    arm_in = (np.abs(P[:, 0]) > 0.12) & (np.abs(P[:, 0]) < 0.25) & (P[:, 2] > 1.35) & (P[:, 2] < 1.52)
    d[arm_in] *= 0.55
    inner = (np.abs(P[:, 0]) < 0.085) & (P[:, 2] > 0.72) & (P[:, 2] < 1.02)
    d[inner] *= 0.6 + 0.4 * smoothstep(0.03, 0.085, np.abs(P[inner, 0]))
    # The belly rounds forward (under its panel), the seat a little back.
    front = smoothstep(0.0, -0.08, P[:, 1]) * smoothstep(1.02, 1.12, P[:, 2]) * smoothstep(1.46, 1.32, P[:, 2]) \
        * smoothstep(0.17, 0.05, np.abs(P[:, 0]))
    d += 0.016 * front
    # Smoothed over the surface (no steps between bones).
    nbr = G.neighbours(o)
    for _ in range(10):
        d = np.array([0.5 * d[i] + 0.5 * d[nb].mean() if nb else d[i] for i, nb in enumerate(nbr)])
    # The fingers keep their own pad (the smoothing pulled the palm's in).
    fing = np.array([n is not None and D.has(n, ("Index", "Mid", "Ring", "Pinky", "Thumb")) for n in dom])
    d[fing] = np.minimum(d[fing], 0.0028)
    S.set_verts(o, P + N * d[:, None])
    # Relax the padded body (not the hands).
    hand = np.array([n is not None and D.has(n, ("Hand", "Index", "Mid", "Ring", "Pinky", "Thumb")) for n in dom])
    torso = np.array([n is not None and D.has(n, ("Spine", "Waist", "Pelvis", "Hip", "Clavicle", "Breast", "Ribs", "Neck"))
                      for n in dom])
    # A suit hides the anatomy: the torso relaxed hard (the chest, the navel and the crotch go
    # soft and round), the limbs less, the hands not at all; re-inflated after each pass.
    G.smooth(o, 4, 0.4, mask=~hand)
    for _ in range(12):
        before = S.verts(o)
        G.smooth(o, 5, 0.5, mask=torso)
        after = S.verts(o)
        Nn = G.vertex_normals(o)
        shrink = np.einsum("ij,ij->i", before - after, Nn)
        # (Back out by the region's typical shrink, not each vertex's own: that would put every
        # bump back.)
        S.set_verts(o, after + Nn * (torso * float(np.median(shrink[torso])))[:, None])
    # The chest and belly front: a padded suit stands off the pecs and the navel as one smooth
    # surface. Each front vertex takes the mean depth of the front within 6 cm of it (across and
    # up), so the bumps under it are bridged, not traced.
    from scipy.spatial import cKDTree
    P = S.verts(o)
    N = G.vertex_normals(o)
    fr = (P[:, 1] < -0.0) & (P[:, 2] > 1.02) & (P[:, 2] < 1.6) & (np.abs(P[:, 0]) < 0.24) & (N[:, 1] < -0.1) & ~hand
    idx = np.nonzero(fr)[0]
    kd = cKDTree(P[idx][:, [0, 2]])
    Y = P[idx, 1].copy()
    for _ in range(3):
        nb = kd.query_ball_point(P[idx][:, [0, 2]], 0.06)
        Y = np.array([Y[n].mean() for n in nb])
    w = smoothstep(0.24, 0.17, np.abs(P[idx, 0])) * smoothstep(1.02, 1.1, P[idx, 2]) * smoothstep(1.6, 1.52, P[idx, 2])
    # (The padding is 3.6 cm here, the pecs stand at most ~2 cm proud of the mean: the bridge
    # stays well outside the body.)
    P[idx, 1] = P[idx, 1] * (1 - w) + (Y - 0.008) * w
    S.set_verts(o, P)
    G.smooth(o, 3, 0.4, mask=torso)
    o["pad"] = 1
    return o


# ---- the mascot head ------------------------------------------------------------------------------

_MM = {}


def minimoku():
    """The bunny2 parts of Minimoku's Cute Bunny (white, pink inner ears), {part: object}, in its
    own units."""
    if _MM:
        return _MM
    objs = S.bake_world(S.import_gltf(os.path.join(SRC, "bb_minimoku", "scene.gltf")))
    for o in objs:
        if o.type != "MESH":
            continue
        if not o.name.startswith("bunny2_"):
            bpy.data.objects.remove(o)
            continue
        key = o.name.split("_")[1]
        if key == "ears":
            key = "inner" if "pink" in o.name else "ears"
        while len(o.data.uv_layers) > 1:
            o.data.uv_layers.remove(o.data.uv_layers[1])
        _MM[key] = o
    for o in list(bpy.data.objects):
        if o.type != "MESH" and o.type != "CAMERA" and o.type != "LIGHT" and o.type != "ARMATURE":
            bpy.data.objects.remove(o)
    return _MM


def to_head_space(P, box_lo, box_hi):
    """Minimoku's head box onto HEAD_SIZE round HEAD_C."""
    c = (box_lo + box_hi) / 2
    k = HEAD_SIZE / (box_hi - box_lo)
    return (P - c) * k + HEAD_C


def split_islands(o):
    """Each connected piece of `o` as its own object (sorted by x)."""
    import mad_joker_design as MD
    lab = MD.face_components(o)
    out = []
    for l in np.unique(lab):
        out.append(G.duplicate_faces(o, f"{o.name}-{l}", lab == l))
    out.sort(key=lambda x: S.verts(x)[:, 0].mean())
    bpy.data.objects.remove(o)
    return out


def close_bottom(o):
    """Cap the head's open neck with a domed fan (no hole under the chin)."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    edges = [e for e in bm.edges if e.is_boundary]
    if edges:
        res = bmesh.ops.holes_fill(bm, edges=edges, sides=0)
        faces = res["faces"]
        bmesh.ops.triangulate(bm, faces=faces)
        bmesh.ops.poke(bm, faces=[f for f in bm.faces if f in set(faces) or False])
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


def close_part(o, voxel, smooth_iters=2, weld=None):
    """One closed, welded solid from an open-shelled source part (Minimoku's parts are front and
    back half-shells): welded, its holes filled, voxel-remeshed."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=weld or voxel * 0.3)
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()
    G.fill_holes(o)
    G.remesh(o, voxel, smooth_iters=smooth_iters)
    return o


def ellipsoid(c, r, name, seg=20, rings=12):
    P, F = [], []
    for i in range(1, rings):
        th = math.pi * i / rings
        for j in range(seg):
            ph = 2 * math.pi * j / seg
            P.append(np.asarray(c) + np.array([math.sin(th) * math.cos(ph) * r[0], -math.cos(th) * r[1] * 0 + math.sin(th) * math.sin(ph) * r[1],
                                               math.cos(th) * r[2]]))
    top = len(P)
    P.append(np.asarray(c) + [0, 0, r[2]])
    bot = len(P)
    P.append(np.asarray(c) - [0, 0, r[2]])
    for i in range(rings - 2):
        for j in range(seg):
            a, b = i * seg + j, i * seg + (j + 1) % seg
            F.append((a, b, b + seg, a + seg))
    for j in range(seg):
        F.append((top, (j + 1) % seg, j))
        base = (rings - 2) * seg
        F.append((bot, base + j, base + (j + 1) % seg))
    o = G.obj_from(name, P, F)
    G.recalc_outward(o)
    return o


def head(neck_ring_z=1.665):
    """The mascot head: {head, eyes, lids, brows, nose, teeth, ear-R, ear-L, inner-R, inner-L}."""
    mm = minimoku()
    for o in mm.values():
        o.hide_render = True
    src = mm["head"]
    HP = S.verts(src)
    lo, hi = HP.min(0), HP.max(0)
    out = {}
    for key in ("head", "eyes", "eyebrow", "nose", "ears", "inner"):
        o = mm[key].copy()
        o.data = mm[key].data.copy()
        G.link(o)
        o.hide_render = False
        o.name = f"src-{key}"
        S.set_verts(o, to_head_space(S.verts(mm[key]), lo, hi))
        out[key] = o
    h = out["head"]
    # Closed under the chin; remeshed to an even, welded surface (the source is two half-shells).
    close_part(h, 0.0042, weld=0.0025)
    P = S.verts(h)
    rel = (P - HEAD_C) / (HEAD_SIZE / 2)
    # The muzzle forward and down, the cheeks fuller, the crown a little narrower.
    muzzle = np.exp(-((rel[:, 0] / 0.42) ** 2 + ((rel[:, 2] + 0.32) / 0.34) ** 2)) * smoothstep(-0.2, -0.85, rel[:, 1])
    P[:, 1] -= 0.024 * muzzle
    P[:, 2] -= 0.006 * muzzle
    cheek = np.exp(-(((np.abs(rel[:, 0]) - 0.55) / 0.3) ** 2 + ((rel[:, 2] + 0.25) / 0.3) ** 2)) * smoothstep(0.3, -0.6, rel[:, 1])
    P[:, 0] += np.sign(rel[:, 0]) * 0.010 * cheek
    P[:, 1] -= 0.006 * cheek
    crown = smoothstep(0.45, 1.0, rel[:, 2])
    P[:, 0] *= 1 - 0.05 * crown
    # The bottom drawn in to rest on the collar.
    low = smoothstep(-0.55, -1.0, rel[:, 2])
    P[:, 0] = P[:, 0] * (1 - 0.18 * low)
    P[:, 1] = HEAD_C[1] + (P[:, 1] - HEAD_C[1]) * (1 - 0.12 * low)
    P[:, 2] = np.maximum(P[:, 2], neck_ring_z - 0.003)
    S.set_verts(h, P)
    G.smooth(h, 2, 0.4, keep_boundary=False)
    # The eyes: the source's bead positions, our own closed beads, in sockets pressed into the face.
    import mad_joker_design as MD
    E = S.verts(out["eyes"])
    beads = []
    for sx in (-1, 1):
        Q = E[(E[:, 0] - HEAD_C[0]) * sx > 0]
        c = (Q.min(0) + Q.max(0)) / 2
        r = (Q.max(0) - Q.min(0)) / 2
        beads.append((c, np.array([r[0] * 1.08, max(r[1], 0.006), r[2] * 1.12])))
    bpy.data.objects.remove(out["eyes"])
    P = S.verts(h)
    for c, r in beads:
        d = np.linalg.norm((P - c)[:, [0, 2]] / [r[0] * 1.5, r[2] * 1.5], axis=1)
        P[:, 1] += 0.007 * np.exp(-d ** 2) * (P[:, 1] < c[1] + 0.02)
    S.set_verts(h, P)
    tree = G.bvh(h)
    eyes = []
    for k, (c, r) in enumerate(beads):
        loc, _ = G.cast(tree, c + np.array([0, -0.15, 0]), np.array([0, 1.0, 0]), 0.3)
        y = loc[1] if loc is not None else c[1]
        e = ellipsoid((c[0], y + 0.001, c[2]), (r[0], 0.0075, r[2]), f"src-eye{k}")
        eyes.append(e)
    out["eyes"] = G.join(eyes, "src-eyes")
    out["lids"] = lids(tree, eyes_obj=out["eyes"])
    # Brows: closed, turned down toward the nose (a level glare, not a cartoon smile).
    brows = []
    B = out["eyebrow"]
    BP = S.verts(B)
    for sx in (-1, 1):
        keep = np.array([(G.face_centres(B)[i, 0] - HEAD_C[0]) * sx > 0 for i in range(len(B.data.polygons))])
        b = G.duplicate_faces(B, f"src-brow{sx}", keep)
        close_part(b, 0.0016, smooth_iters=1)
        Q = S.verts(b)
        c = Q.mean(0)
        a = math.radians(17) * sx
        R = np.array([[math.cos(a), 0, -math.sin(a)], [0, 1, 0], [math.sin(a), 0, math.cos(a)]])
        Q = (Q - c) @ R.T + c + np.array([-sx * 0.002, 0, -0.006])
        loc, n = G.cast(tree, Q.mean(0) + np.array([0, -0.15, 0]), np.array([0, 1.0, 0]), 0.3)
        if loc is not None:
            Q[:, 1] += loc[1] - Q[:, 1].max() + 0.0035
        S.set_verts(b, Q)
        brows.append(b)
    bpy.data.objects.remove(B)
    out["brows"] = G.join(brows, "src-brows")
    del out["eyebrow"]
    # The nose: closed, onto the new muzzle's tip.
    n = close_part(out["nose"], 0.0015, smooth_iters=1)
    Q = S.verts(n)
    c = Q.mean(0)
    Q = (Q - c) * [1.25, 1.1, 1.15] + c
    loc, _ = G.cast(tree, c + np.array([0, -0.15, 0.004]), np.array([0, 1.0, 0]), 0.3)
    if loc is not None:
        Q[:, 1] += loc[1] - Q[:, 1].max() + 0.006
        Q[:, 2] += 0.004
    S.set_verts(n, Q)
    out["teeth"] = buck_teeth(tree, S.verts(n))
    ears = ears_from(out["ears"], out["inner"], tree)
    del out["ears"], out["inner"]
    out.update(ears)
    return out


def lids(tree, eyes_obj):
    """Upper lids: over each eye a plush shell from its top down past its middle, tilted down
    toward the nose (the glare)."""
    E = S.verts(eyes_obj)
    res = []
    for sx in (-1, 1):
        Q = E[(E[:, 0] * sx) > 0]
        c = Q.mean(0)
        rx, rz = (Q[:, 0].max() - Q[:, 0].min()) / 2, (Q[:, 2].max() - Q[:, 2].min()) / 2
        rows, cols = 7, 18
        rings = []
        for i in range(rows):
            t = i / (rows - 1)
            ring = []
            for j in range(cols):
                a = math.pi * j / (cols - 1)  # across the top half of the eye
                x = -math.cos(a) * rx * 1.18
                tilt = 0.32 * (x * sx) / rx  # the inner corner (toward the nose) lower
                zt = rz * (1.2 - 0.75 * t) * math.sin(a) ** 0.6 + rz * (0.05 - 0.25 * t) - tilt * rz * 0.6 * t
                p = c + np.array([x, -0.05, zt])
                loc, nn = G.cast(tree, p, np.array([0, 1.0, 0]), 0.2)
                if loc is None:
                    loc = c + np.array([x, 0, zt])
                bulge = 0.0055 * math.sin(math.pi * min(1.0, t * 1.15)) + 0.0025
                ring.append(np.array([loc[0], loc[1] - bulge, loc[2]]))
            rings.append(ring)
        rings = np.array(rings)
        # Closed: the front sheet and a back sheet 3 mm into the head.
        back = rings + np.array([0, 0.004, 0])
        res.append(sheet_solid(rings, back, f"src-lid{sx}"))
    return G.join(res, "src-lids")


def sheet_solid(front, back, name):
    """A closed solid from two (rows, cols, 3) grids (front out, back in) and the walls between."""
    r, c, _ = front.shape
    P = list(front.reshape(-1, 3)) + list(back.reshape(-1, 3))
    off = r * c
    F = []
    for i in range(r - 1):
        for j in range(c - 1):
            a, b, cc, d = i * c + j, i * c + j + 1, (i + 1) * c + j + 1, (i + 1) * c + j
            F.append((a, b, cc, d))
            F.append((off + d, off + cc, off + b, off + a))
    border = [(0, j) for j in range(c)] + [(i, c - 1) for i in range(1, r)] + \
             [(r - 1, j) for j in range(c - 2, -1, -1)] + [(i, 0) for i in range(r - 2, 0, -1)]
    for k in range(len(border)):
        i0, j0 = border[k]
        i1, j1 = border[(k + 1) % len(border)]
        a, b = i0 * c + j0, i1 * c + j1
        F.append((a, off + a, off + b, b))
    o = G.obj_from(name, P, F)
    G.recalc_outward(o)
    return o


def buck_teeth(tree, nose):
    """Two felt buck teeth under the nose, their tops sunk into the muzzle."""
    c = nose.mean(0)
    zt = nose[:, 2].min() - 0.016
    out = []
    for sx in (-1, 1):
        x = sx * 0.0072
        loc, n = G.cast(tree, np.array([x, c[1] - 0.1, zt - 0.006]), np.array([0, 1.0, 0]), 0.3)
        if loc is None:
            continue
        t = G.box(loc + np.array([0, -0.0025, -0.004]), (1, 0, 0), (0, 1, 0), (0, 0, 1), (0.0125, 0.008, 0.024),
                  f"src-tooth{sx}", bevel=0.0025)
        out.append(t)
    return G.join(out, "src-teeth")


EAR_LEN = 1.75  # the ears' length over the source's (scaled with the head)


def ears_from(ears, inner, tree):
    """Each ear (outer and inner panel) stretched up from its root; the left ear folded forward
    and down from 46 % of its length. Each vertex carries `ear_t` (0 root .. 1 tip, along its own
    ear) for the cosmetic bones."""
    out = {}
    import mad_joker_design as MD
    pairs = []
    CE, CI = G.face_centres(ears), G.face_centres(inner)
    labI = MD.face_components(inner)
    big = [l for l in np.unique(labI) if (labI == l).sum() > 50]
    for sx in (-1, 1):
        eo = G.duplicate_faces(ears, f"src-ear{sx}", (CE[:, 0] - HEAD_C[0]) * sx > 0)
        close_part(eo, 0.0022, smooth_iters=2, weld=0.0016)
        io = G.duplicate_faces(inner, f"src-inner{sx}", ((CI[:, 0] - HEAD_C[0]) * sx > 0) & np.isin(labI, big))
        pairs.append((eo, io))
    bpy.data.objects.remove(ears)
    bpy.data.objects.remove(inner)
    for side, (eo, io) in (("R", pairs[0]), ("L", pairs[1])):
        Q = S.verts(eo)
        zr = Q[:, 2].min()
        cx = Q[:, 0].mean()
        top = Q[:, 2].max()
        L0 = top - zr
        L = L0 * EAR_LEN
        cy = Q[:, 1].mean()
        res = {}
        for key, o in (("ear", eo), ("inner", io)):
            P = S.verts(o)
            t = (P[:, 2] - zr) / L0
            P[:, 2] = zr + t * L
            # A slimmer, longer leaf: narrower toward the tip, a little splay outward.
            w = 1.0 - 0.18 * smoothstep(0.5, 1.0, t)
            P[:, 0] = cx + (P[:, 0] - cx) * w + np.sign(cx) * 0.035 * t ** 1.5
            P[:, 1] = cy + (P[:, 1] - cy) * 0.72 + 0.012 * t  # thinner, leaning back a touch
            res[key] = (o, P, np.clip(t, 0, 1))
        # The root sunk 1.5 cm into the head.
        for key, (o, P, t) in res.items():
            P[:, 2] -= 0.012
        if side == "L":
            fold = 0.46
            pivot_z = zr - 0.012 + fold * L
            for key, (o, P, t) in res.items():
                above = t > fold
                # Rotate about the X axis through the fold (forward and down) by up to 125 degrees,
                # bending over a short knuckle (rounded, not creased).
                s = smoothstep(fold - 0.02, fold + 0.12, t)
                ang = np.radians(142) * s
                piv = np.array([0, P[:, 1].mean() - 0.004, pivot_z])
                y, z = P[:, 1] - piv[1], P[:, 2] - piv[2]
                # (Forward: toward -Y; a rotation about +X by -ang.)
                ny = y * np.cos(ang) - z * np.sin(ang)
                nz = y * np.sin(ang) + z * np.cos(ang)
                P[:, 1] = np.where(t > fold - 0.02, piv[1] + ny, P[:, 1])
                P[:, 2] = np.where(t > fold - 0.02, piv[2] + nz, P[:, 2])
                # The hanging part out over the side a little.
                P[:, 0] += 0.045 * smoothstep(fold, 1.0, t)
        for key, (o, P, t) in res.items():
            S.set_verts(o, P)
            o.name = f"src-{key}-{side}"
            a = o.data.attributes.new("ear_t", "FLOAT", "POINT")
            a.data.foreach_set("value", t.astype(np.float32))
            if key == "inner":
                # On the ear's own front surface (the remesh thickened the ear over it), then a
                # 1.6 mm felt panel standing on it.
                et = G.bvh(out[f"ear-{side}"])
                Q = S.verts(o)
                for i, q in enumerate(Q):
                    loc, nn, _, _ = et.find_nearest(Vector(q), 0.05)
                    if loc is not None:
                        Q[i] = np.array(loc) + np.array(nn) * 0.0004
                S.set_verts(o, Q)
                G.apply_mod(o, "SOLIDIFY", thickness=0.0016, offset=1.0, use_rim=True, use_even_offset=True)
                G.recalc_outward(o)
            out[f"{key}-{side}"] = o
    return out


# ---- the collar, belly, tail, patches -------------------------------------------------------------


def collar(suit_obj, z=1.668, sides=40):
    """A padded ring round the neck under the head's rim: a torus flattened to an oval, its inner
    side in the suit's neck."""
    tree = G.bvh(suit_obj)
    c = np.array([0.0, 0.012, z])
    rings = []
    # Measure the neck's radius at this height by rays from outside.
    rad = []
    for j in range(sides):
        a = 2 * math.pi * j / sides
        d = np.array([math.sin(a), -math.cos(a), 0])
        loc, _ = G.outer_point(tree, c, d, 0.3)
        rad.append(np.linalg.norm((loc - c)[:2]) if loc is not None else 0.065)
    rad = np.array(rad)
    from scipy.ndimage import uniform_filter1d
    rad = uniform_filter1d(rad, 5, mode="wrap")
    P, F = [], []
    tube = 12
    for j in range(sides):
        a = 2 * math.pi * j / sides
        d = np.array([math.sin(a), -math.cos(a), 0])
        R = rad[j] + 0.012
        for k in range(tube):
            b = 2 * math.pi * k / tube
            P.append(c + d * (R + 0.020 * math.cos(b)) + np.array([0, 0, 0.016 * math.sin(b)]))
    for j in range(sides):
        for k in range(tube):
            a0, a1 = j * tube + k, j * tube + (k + 1) % tube
            b1, b0 = ((j + 1) % sides) * tube + (k + 1) % tube, ((j + 1) % sides) * tube + k
            F.append((a0, a1, b1, b0))
    o = G.obj_from("src-collar", P, F)
    G.recalc_outward(o)
    return o


def neck_sock(suit_obj, head_obj, z=1.668, z0=1.652, z1=1.715, sides=28, rings=6):
    """A closed plush sleeve from inside the collar up into the head (the suit's neck carried on
    under the mascot head), so no slit opens between the collar and the head's rim when the head
    turns or sits lower on a rig (the Police head does)."""
    tree = G.bvh(suit_obj)
    c = np.array([0.0, 0.012, z])
    rad = []
    for j in range(sides):
        a = 2 * math.pi * j / sides
        d = np.array([math.sin(a), -math.cos(a), 0])
        loc, _ = G.outer_point(tree, c, d, 0.3)
        rad.append(np.linalg.norm((loc - c)[:2]) if loc is not None else 0.065)
    from scipy.ndimage import uniform_filter1d
    rad = uniform_filter1d(np.array(rad), 5, mode="wrap") + 0.002
    P, F = [], []
    for i in range(rings + 1):
        zz = z0 + (z1 - z0) * i / rings
        for j in range(sides):
            a = 2 * math.pi * j / sides
            P.append((rad[j] * math.sin(a), 0.012 - rad[j] * math.cos(a), zz))
    for i in range(rings):
        for j in range(sides):
            a0, a1 = i * sides + j, i * sides + (j + 1) % sides
            F.append((a0, a1, a1 + sides, a0 + sides))
    bot, top = len(P), len(P) + 1
    P += [(0.0, 0.012, z0), (0.0, 0.012, z1)]
    for j in range(sides):
        F.append((bot, (j + 1) % sides, j))
        F.append((top, rings * sides + j, rings * sides + (j + 1) % sides))
    # Above the collar the sleeve narrows and leans to the head's centre, and never stands out of
    # the head: a vertex that would is drawn back 5 mm inside the head's surface.
    P = np.array(P)
    ht = G.bvh(head_obj)
    for i, p in enumerate(P):
        f = smoothstep(1.684, z1, p[2])
        if f <= 0:
            continue
        p[0] *= 1 - 0.35 * f
        p[1] = HEAD_C[1] + (p[1] - HEAD_C[1]) * (1 - 0.35 * f)
        loc, n, _, _ = ht.find_nearest(Vector(p))
        if loc is not None and (Vector(p) - loc).dot(n) > -0.005:
            P[i] = np.array(loc - n * 0.005)
    o = G.obj_from("src-sock", P.tolist(), F)
    G.recalc_outward(o)
    return o


def belly(suit_obj, Lc):
    """The padded off-white belly panel: an oval pillow on the suit's front."""
    tree = G.bvh(suit_obj)
    c, n = G.outer_point(tree, (0, 0.0, 1.235), (0, -1.0, 0), 0.4)
    o = G.patch_solid(tree, c, (0, -1.0, 0.08), (0, 0, 1), 0.27, 0.33, 0.016, "src-belly", n=22, m=26,
                      inset=0.004, round_=2.2)
    return o


def tail(suit_obj, Lc):
    """A small white pom-pom on the seat: a lumpy ball half sunk in."""
    tree = G.bvh(suit_obj)
    c, n = G.outer_point(tree, (0, 0.0, 0.985), (0, 1.0, 0.15), 0.4)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=0.048)
    me = bpy.data.meshes.new("src-tail")
    bm.to_mesh(me)
    bm.free()
    o = G.link(bpy.data.objects.new("src-tail", me))
    o.data.uv_layers.new(name="UVMap")
    P = S.verts(o)
    u = P / np.linalg.norm(P, axis=1)[:, None]
    lump = 1 + 0.10 * np.sin(u[:, 0] * 9) * np.sin(u[:, 1] * 7 + 1) * np.sin(u[:, 2] * 8 + 2)
    P = u * 0.048 * lump[:, None] * [1.0, 0.85, 0.95]
    S.set_verts(o, P + c + n * 0.022)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


PATCHES = (
    # name, origin, direction (the ray in), width, height, up
    ("knee-L", (0.085, -0.4, 0.6), (0, 1.0, 0), 0.095, 0.085, (0, 0, 1)),
    ("elbow-R", (-0.41, 0.4, 1.46), (0, -1.0, 0), 0.07, 0.075, (-0.45, 0, 0.9)),
    ("back-L", (0.1, 0.4, 1.40), (0, -1.0, 0), 0.085, 0.07, (0, 0, 1)),
)


def patches(suit_obj):
    """Sewn-on repair patches: thin pillows on the suit (their art in bunny_tex)."""
    tree = G.bvh(suit_obj)
    out = []
    for name, o_, d, w, h, up in PATCHES:
        loc, n = G.cast(tree, np.array(o_), np.array(d, float), 1.0)
        if loc is None:
            continue
        p = G.patch_solid(tree, loc, n, up, w, h, 0.0028, f"src-patch-{name}", n=8, m=8, inset=0.0025,
                          round_=3.0 if "knee" not in name else 6.0)
        out.append(p)
    return out


# ---- the belt's pouches ---------------------------------------------------------------------------


def belt_pouches(belt, Lc):
    """bronelovec's tactical pouch twice on the belt, at the hips (its long side round the body,
    hung from the belt's top edge), and a small dump pouch at the back right."""
    import mad_joker_design as MD
    tree = G.bvh(belt)
    BP = S.verts(belt)
    zc = (BP[:, 2].min() + BP[:, 2].max()) / 2
    mp = MD.import_src("magpouch", "tmp-mp")
    G.decimate_to(mp, 520)
    Q0 = S.verts(mp)
    Q0 -= (Q0.min(0) + Q0.max(0)) / 2
    out = []
    for name, az, k in (("pouch-L", 62, (0.62, 0.95, 0.9)), ("pouch-R", -62, (0.62, 0.95, 0.9)),
                        ("pouch-B", -148, (0.5, 0.85, 0.8))):
        a = math.radians(az)
        d = np.array([math.sin(a), -math.cos(a), 0])
        cc, nn = G.outer_point(tree, (0, Lc["Hips"][1], zc), d, 0.5)
        nn = np.array([nn[0], nn[1], 0.0])
        nn /= np.linalg.norm(nn)
        o = mp.copy()
        o.data = mp.data.copy()
        G.link(o)
        o.name = f"src-{name}"
        t = np.cross((0, 0, 1.0), nn)
        t /= np.linalg.norm(t)
        Q = Q0 * k
        h = Q[:, 2].max() - Q[:, 2].min()
        W = cc + nn * (-Q[:, 1:2].min() * 1.0 + 0.002) + Q[:, 0:1] * t + (-Q[:, 1:2]) * nn \
            + (Q[:, 2:3] - h * 0.32) * np.array([0, 0, 1.0])
        S.set_verts(o, W)
        if np.dot(np.cross(t, -nn), [0, 0, 1]) < 0:
            bm = bmesh.new()
            bm.from_mesh(o.data)
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
            bm.to_mesh(o.data)
            bm.free()
        o["image"] = os.path.join(SRC, "magpouch", "textures", "Scene_-_Root_baseColor.png")
        out.append(o)
    bpy.data.objects.remove(mp)
    return out
