"""
Officer Vice's outfit, designed in Anna's bind space (officer_vice.py fits it all to both rigs
with her own weights, as Mad Queen's): owner's brief and reference image (2026-12-05), a
police-themed glamour character of the Vice City Patrol collection; original, no real agency.
Coverage as the reference, with nothing exposed (handoff: "Keep coverage as in the reference (no
nudity)").

  face      Antipov's Female Head Textured wrapped onto Anna's head (officer_vice_face)
  hair      blonde: the scalp lifted and painted (darker roots), a high ponytail from under the
            cap's back falling over her right shoulder onto the chest (clear of a backpack), two
            loose strands framing the face
  cap       alexhanks's POLICE CAP 1, reduced, navy crown, black visor, a fictional badge
  top       navy vinyl halter bikini top, a deep V, full cups, halter straps to the nape
  briefs    navy vinyl high-cut briefs (closed tubes cut by a high leg line)
  jacket    srgallimore's cropped jacket cut to a short-sleeved open uniform shirt, rolled cuffs
  harness   an under-bust strap with a buckle, two straps up from it to the choker's ring
  gear      choker with an O-ring, duty belt (Falcon-like band, oparaskos's buckle), radio
            (KrylatovKim/oblivionhero), handcuffs (Jan Koorteman), pouch (bronelovec), a drop-leg
            holster (empty), garter straps to stocking bands, wrist cuffs, silver hoops, badges
            (oparaskos) on the cap and the top
  boots     over-the-knee black boots built here (flat sole, the game's flat-foot pose); the
            shaft is pushed onto each rig's leg
Fishnets, makeup, gloves and patches are painted (officer_vice_tex).
"""
import bpy, bmesh, math, os
import numpy as np
from mathutils import Vector

import skinlib as S
import sakura_geo as G
import sakura_design as SD
import mad_queen_design as MD

HEAD_C = SD.HEAD_C
Y_MID = SD.Y_MID
has = SD.has
SRC = lambda k: os.path.join(S.HERE, "sources", k, "scene.gltf")

# The ponytail's base: at the back of the head, low enough to come out under the cap's band.
MD.PONY_AZ, MD.PONY_EL = 180.0, 2.0
PONY_DIR = np.array([0.0, 1.0, 0.03]) / np.linalg.norm([0.0, 1.0, 0.03])


def import_meshes(path, keep=None):
    """A download's meshes in world space (Blender units as imported), each as its own object."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = []
    for o in new:
        if o.type == "MESH" and (keep is None or keep(o.name)):
            mw = o.matrix_world.copy()
            o.parent = None
            o.data = o.data.copy()
            o.data.transform(mw)
            o.matrix_world.identity()
            meshes.append(o)
    for o in new:
        if o not in meshes:
            bpy.data.objects.remove(o)
    return meshes


def joined(meshes, name, weld=1e-5):
    o = G.join(meshes, name) if len(meshes) > 1 else meshes[0]
    o.name = name
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=weld)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()
    if not o.data.uv_layers:
        o.data.uv_layers.new(name="UVMap")
    return o


def place(o, R, s, t):
    """P -> s R P + t."""
    P = S.verts(o)
    S.set_verts(o, (s * (np.asarray(R) @ P.T)).T + np.asarray(t))


def frame_from(n, up):
    n = np.asarray(n, float) / np.linalg.norm(n)
    up = np.asarray(up, float) - (np.asarray(up, float) @ n) * n
    up /= np.linalg.norm(up)
    return np.cross(up, n), up, n


# ---- hair ------------------------------------------------------------------------------------------


def ponytail(tree, avoid_tree):
    """One high ponytail: from under the cap's back band, out and round her right side of the
    neck, over the right shoulder (in front of it: clear of a backpack) onto the upper chest.
    Five twisted clumps of hair, each a tapered tube; a black band round its base."""
    base, _ = G.outer_point(tree, HEAD_C + np.array([0, 0, 0.0]), PONY_DIR, 0.3)
    ctrl = [base - PONY_DIR * 0.008, base + np.array([-0.006, 0.026, -0.006])] + [np.array(p) for p in (
        (-0.04, 0.125, 1.54), (-0.08, 0.09, 1.49), (-0.115, 0.035, 1.45), (-0.135, -0.03, 1.405),
        (-0.142, -0.085, 1.34), (-0.138, -0.115, 1.27), (-0.132, -0.125, 1.21))]
    path = G.resample(G.catmull(np.array(ctrl), 100), 0.011)
    Rof = lambda s: np.interp(s, [0, 0.06, 0.18, 0.45, 0.75, 1.0], [0.012, 0.016, 0.024, 0.026, 0.02, 0.009])
    raw = path.copy()
    path = drape(path, avoid_tree, lambda s: 1.25 * Rof(s))
    print("[officer_vice] ponytail", base.round(3), np.round(raw[::8], 3).tolist(), np.round(path[::8], 3).tolist(), flush=True)
    n = len(path)
    s = np.linspace(0, 1, n)
    T, Nn, Bn = G.frames_along(path, np.repeat(np.array([[0, -1.0, 0]]), n, 0))
    rng = np.random.default_rng(55)
    R = Rof(s)
    clumps = []
    for c in range(5):
        ph = c * 2 * math.pi / 5 + rng.uniform(-0.3, 0.3)
        spin = 1.3 + rng.uniform(-0.2, 0.2)
        length = 1.0 - (0.0 if c == 0 else rng.uniform(0.03, 0.14))
        m = max(4, int(n * length))
        off = R[:m] * np.interp(s[:m], [0, 0.12, 1], [0.25, 0.55, 0.78])
        ang = ph + spin * s[:m] * math.pi
        cp = path[:m] + (Bn[:m] * np.cos(ang)[:, None] + Nn[:m] * np.sin(ang)[:, None]) * off[:, None]
        sm = np.linspace(0, 1, m)
        rad = R[:m] * 0.6 * np.interp(sm, [0, 0.1, 0.6, 0.85, 1.0], [0.75, 1.0, 1.0, 0.62, 0.12])
        phs = rng.uniform(0, 6.28, 2)
        o = G.tube(cp, rad, f"src-pony-{c}", sides=7, flat=0.8, normals=np.repeat(np.array([[0, -1.0, 0]]), m, 0),
                   twist=0.04, lobes=lambda i, a, phs=phs: 0.12 * math.sin(3 * a + phs[0] + i * 0.3))
        clumps.append(o)
    tail = G.join(clumps, "src-ponytail")
    tail["path"] = path.ravel().tolist()
    tie = G.torus(base + PONY_DIR * 0.012, PONY_DIR, 0.0125, 0.0042, "src-hairtie", seg=18, sides=6)
    return tail, tie, base, path


def drape(path, tree, margin_of, iters=12):
    """Each point of a path (past its first 10 %, at the head) moved out to `margin_of(s)` + 4 mm
    off the surface (along the surface's normal, the point alone), then the path smoothed (its
    ends held), repeated until nothing is closer."""
    path = path.copy()
    n = len(path)
    s = np.linspace(0, 1, n)
    i0 = max(2, int(0.1 * n))
    for _ in range(iters):
        moved = False
        for i in range(i0, n):
            loc, nor, _, _ = tree.find_nearest(Vector(path[i]), 0.2)
            if loc is None:
                continue
            loc, nor = np.array(loc), np.array(nor)
            need = 0.004 + margin_of(s[i])
            dd = (path[i] - loc) @ nor
            if dd < need:
                path[i] += nor * (need - dd)
                moved = True
        sm = path.copy()
        sm[i0:-1] = 0.25 * path[i0 - 1:-2] + 0.5 * path[i0:-1] + 0.25 * path[i0 + 1:]
        path = sm
        if not moved:
            break
    return G.resample(path, 0.011)


def face_strands(tree, J):
    """Two loose locks from the temples, down past the cheeks to the jaw (solid, on the head)."""
    eL, eR = np.asarray(J["CC_Base_L_Eye"]), np.asarray(J["CC_Base_R_Eye"])
    out = []
    for sx, e, key in ((1, eL, "L"), (-1, eR, "R")):
        ctrl = [e + np.array([0.022 * sx, 0.012, 0.05]), e + np.array([0.034 * sx, 0.004, 0.02]),
                e + np.array([0.04 * sx, 0.002, -0.025]), e + np.array([0.042 * sx, 0.006, -0.07]),
                e + np.array([0.036 * sx, 0.004, -0.105])]
        path = G.resample(G.catmull(np.array(ctrl), 40), 0.006)
        L, N, D = G.nearest(tree, path, 0.1)
        ok = np.isfinite(D)
        lift = np.interp(np.linspace(0, 1, len(path)), [0, 0.3, 1], [0.004, 0.005, 0.009])
        path[ok] = L[ok] + N[ok] * lift[ok, None]
        m = len(path)
        rad = 0.0042 * np.interp(np.linspace(0, 1, m), [0, 0.15, 0.7, 1.0], [0.7, 1.0, 0.8, 0.15])
        out.append(G.tube(path, rad, f"src-strand-{key}", sides=6, flat=0.45, normals=N, twist=0.05))
    return out


# ---- cap -----------------------------------------------------------------------------------------------

CAP_BUDGET = 2600


def cap(skin, J):
    """The peaked cap on her head: its band's inside fitted round the head 9 mm above the brows
    in front, tilted back 8 degrees, the visor forward; reduced to the budget; kept clear of the
    head (8 mm: the hair under it is painted, the scalp lifted)."""
    # (its second copy of the crown, a non-ASCII name, and the logo are left out)
    ms = import_meshes(SRC("cap"), keep=lambda n: not n.startswith("LOGO") and n.isascii())
    share = {"CURV": 1100, "H_": 520, "K_": 320, "Circle": 180, "Sphere": 80}
    names = []
    for i, m in enumerate(ms):
        G.decimate_to(m, next((v for k, v in share.items() if m.name.startswith(k)), 200))
        a = m.data.attributes.new("piece", "INT", "FACE")
        a.data.foreach_set("value", [i] * len(m.data.polygons))
        names.append(m.name)
    o = joined(ms, "src-cap", weld=1e-6)
    o["pieces"] = names
    P = S.verts(o)
    lo, hi = P.min(0), P.max(0)
    # Its axes: up is z. The visor: the far side of the lowest band of vertices.
    low = P[P[:, 2] < lo[2] + 0.25 * (hi[2] - lo[2])]
    c0 = np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2])
    d = low[:, :2] - c0
    far = low[np.argmax(np.linalg.norm(d, axis=1))]
    vdir = far[:2] - c0
    ang = math.atan2(vdir[0], -vdir[1])  # the visor to -y
    ca, sa = math.cos(ang), math.sin(ang)
    Rz = np.array([[ca, -sa, 0], [sa, ca, 0], [0, 0, 1]])
    P = (Rz @ (P - np.array([c0[0], c0[1], lo[2]])).T).T
    # The band: the vertical wall; its width across (x) at a quarter height.
    band = P[(P[:, 2] > 0.1 * (hi[2] - lo[2])) & (P[:, 2] < 0.3 * (hi[2] - lo[2])) & (P[:, 1] > 0)]
    band_w = band[:, 0].max() - band[:, 0].min()
    band_d = P[(P[:, 2] > 0.1 * (hi[2] - lo[2])) & (P[:, 2] < 0.3 * (hi[2] - lo[2])), 1].max() * 2
    # Her head's width and depth at the band's height.
    eL, eR = np.asarray(J["CC_Base_L_Eye"]), np.asarray(J["CC_Base_R_Eye"])
    ez = (eL[2] + eR[2]) / 2
    H = S.verts(skin)
    zb = ez + 0.045
    ring = H[(np.abs(H[:, 2] - zb) < 0.006) & (np.abs(H[:, 0]) < 0.12) & (np.abs(H[:, 1] - HEAD_C[1]) < 0.14)]
    head_w = ring[:, 0].max() - ring[:, 0].min()
    k = (head_w + 0.022) / band_w
    tilt = math.radians(-8)
    Rx = np.array([[1, 0, 0], [0, math.cos(tilt), -math.sin(tilt)], [0, math.sin(tilt), math.cos(tilt)]])
    front_y = ring[:, 1].min()
    cy = (ring[:, 1].min() + ring[:, 1].max()) / 2
    P = (Rx @ (P * k).T).T + np.array([0.0, cy + 0.004, zb - 0.022])
    S.set_verts(o, P)
    G.triangulate(o)
    # Off the head: every vertex of the cap at least 8 mm outside it (the band's inside).
    tree = G.bvh(skin)
    MD.clear_of(o, [(tree, 0.008)], iters=3)
    print(f"[officer_vice] cap: scale {k:.4f}, head {head_w * 100:.1f} cm, {G.tris(o)} tris", flush=True)
    return o


def badge(centre, normal, up, height, name):
    """oparaskos's shield badge, `height` tall, its face along `normal`."""
    ms = import_meshes(SRC("badge"))
    o = joined(ms, name, weld=1e-5)
    P = S.verts(o)
    lo, hi = P.min(0), P.max(0)
    c = (lo + hi) / 2
    P = P - c
    # Its face looks -y (thin in y), up z.
    k = height / (hi[2] - lo[2])
    ac, upv, n = frame_from(normal, up)
    M = np.stack([-ac, -n, upv], 1)  # x -> -across (reads right), -y -> normal, z -> up
    P = (M @ (P * k).T).T + np.asarray(centre) + n * (hi[1] - lo[1]) * k * 0.5
    S.set_verts(o, P)
    G.decimate_to(o, 420)
    return o


# ---- halter bikini top ------------------------------------------------------------------------------


def top_strap_spec(sx):
    return [(0.066 * sx, 1.32, "front", 0), (0.058 * sx, 1.35, "front", 0), (0.05 * sx, 1.405, "front", 0),
            (0.05 * sx, 1.435, "back", 0), (0.025 * sx, 1.445, "back", 0), (0.0, 1.445, "back", 0)]


CUP = {"inner": (0.008, 1.152), "apex": (0.066, 1.335), "outer": (0.188, 1.156)}
TOP_HEM = 1.15
BAND_TOP = 1.176


def _side(u, z, a, b):
    """Signed distance of (u, z) from the line a->b, positive on its right."""
    (au, az), (bu, bz) = a, b
    du, dz = bu - au, bz - az
    return ((u - au) * dz - (z - az) * du) / math.hypot(du, dz)


def cups_field(P):
    """The two triangle cups seen from the front (each: over the inner edge, under the outer, above
    the hem), on the front half only."""
    z = P[:, 2]
    f = np.full(len(P), -1.0)
    for sx in (1, -1):
        u = P[:, 0] * sx
        c = np.minimum.reduce([z - TOP_HEM, _side(u, z, CUP["inner"], CUP["apex"]),
                               -_side(u, z, CUP["outer"], CUP["apex"])])
        f = np.maximum(f, np.where(P[:, 1] < 0.0, c, -1.0))
    return f


def top_field(P, paths):
    z = P[:, 2]
    band = np.minimum(z - TOP_HEM, BAND_TOP - z)  # the band round the back and the gore between
    f = SD.smax(cups_field(P), band, 0.006)
    r = np.hypot(P[:, 0], (P[:, 1] - Y_MID) * 1.25)
    f = np.minimum(f, 0.21 - r)
    for path in paths:
        f = SD.smax(f, 0.0075 - np.nan_to_num(G.dist_to_path(P, path), nan=1.0), 0.01)
    return f


def decimate_keep_edges(o, target, rings=2):
    """Decimate with the open edges (and `rings` rows in from them) protected, so a cut hem
    stays a smooth line instead of the collapse's zigzag."""
    import bmesh
    t = G.tris(o)
    if t <= target:
        return o
    bm = bmesh.new()
    bm.from_mesh(o.data)
    keep = {v.index for e in bm.edges if e.is_boundary for v in e.verts}
    for _ in range(rings):
        keep |= {w.index for v in bm.verts if v.index in keep for e in v.link_edges for w in e.verts}
    bm.free()
    vg = o.vertex_groups.new(name="keep")
    vg.add(sorted(keep), 1.0, "REPLACE")
    G.apply_mod(o, "DECIMATE", ratio=target / t, use_collapse_triangulate=True,
                vertex_group="keep", vertex_group_factor=1000.0, invert_vertex_group=True)
    o.vertex_groups.remove(o.vertex_groups["keep"])
    return o


def shell(o, thickness):
    """A closed shell inward (Solidify without even offset: its even offset throws a vertex off
    where a decimated cut corner folds), then any inner vertex still farther than 2x the
    thickness from its outer twin put back on the twin's normal."""
    n = len(o.data.vertices)
    P0 = S.verts(o)
    N0 = G.vertex_normals(o)
    G.apply_mod(o, "SOLIDIFY", thickness=thickness, offset=-1.0, use_rim=True, use_even_offset=False,
                use_quality_normals=True)
    P = S.verts(o)
    if len(P) >= 2 * n:
        d = np.linalg.norm(P[n:2 * n] - P0, axis=1)
        bad = d > thickness * 2
        P[n:2 * n][bad] = P0[bad] - N0[bad] * thickness
        S.set_verts(o, P)
        if bad.any():
            print("[officer_vice] shell fixed", int(bad.sum()), o.name, flush=True)
    return o


def drop_islands(o, min_frac=0.08):
    """Delete loose pieces an iso-cut left (smaller than min_frac of the biggest piece's area)."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.faces.ensure_lookup_table()
    seen, islands = set(), []
    for f in bm.faces:
        if f.index in seen:
            continue
        stack, isl = [f], []
        seen.add(f.index)
        while stack:
            g = stack.pop()
            isl.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen:
                        seen.add(h.index)
                        stack.append(h)
        islands.append((sum(g.calc_area() for g in isl), isl))
    big = max(a for a, _ in islands) if islands else 0
    gone = [g for a, isl in islands if a < big * min_frac for g in isl]
    if gone:
        bmesh.ops.delete(bm, geom=gone, context="FACES")
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()
    return len([1 for a, _ in islands if a < big * min_frac])


def bikini_top(skin, tree, budget):
    """The halter top: the torso's skin cut along top_field (with the halter straps), lifted
    4 mm, the underside of each cup drawn taut (no bridge across the cleavage), a 2.5 mm closed
    shell."""
    paths = [SD.surface_path(tree, top_strap_spec(sx))[0] for sx in (1, -1)]
    vdom = SD.dominant(skin)
    fdom = SD.face_dominant(skin, vdom)
    part = SD.part_of_faces(skin)
    C = G.face_centres(skin)
    keep = np.array([pt == "body" for pt in part])
    keep &= (C[:, 2] > 1.12) & (C[:, 2] < 1.48)
    keep &= np.array([not has(d, SD.ARM_BONES + SD.HEAD_BONES[:5]) for d in fdom])
    top = G.duplicate_faces(skin, "src-top", keep)
    field = lambda Q: top_field(Q, paths)
    G.triangulate(top)
    G.apply_mod(top, "SUBSURF", levels=1, render_levels=1, subdivision_type="SIMPLE")
    G.triangulate(top)
    G.iso_cut(top, field)
    print("[officer_vice] top islands dropped", drop_islands(top, 0.2), flush=True)
    G.smooth_boundary(top, 10, 0.5)
    P = S.verts(top)
    N = G.vertex_normals(top)
    P0 = P + N * 0.004
    P = P0.copy()
    for _ in range(2):
        SD.front_envelope(P, bins=0, along=2, z0=1.15, z1=1.3)
    lift = P0[:, 1] - P[:, 1]
    nbr = G.neighbours(top)
    for _ in range(10):
        lift = np.array([0.5 * lift[i] + 0.5 * lift[nb].mean() if nb else lift[i] for i, nb in enumerate(nbr)])
    P[:, 1] = np.minimum(P0[:, 1] - lift, P0[:, 1])
    S.set_verts(top, P)
    G.decimate_to(top, budget // 2 - 40)
    shell(top, 0.0025)
    G.triangulate(top)
    return top, field, paths


# ---- briefs ----------------------------------------------------------------------------------------------


def leg_line(P):
    """The high-cut leg opening: at the crotch low, rising steeply to the hip bone in front and
    more gently at the back (full seat)."""
    ax = np.abs(P[:, 0])
    t = np.clip((P[:, 1] + 0.02) / 0.09, 0, 1)
    t = t * t * (3 - 2 * t)
    a = np.clip(ax / 0.135, 0, 1)
    front = 0.80 + 0.16 * a ** 1.1
    back = 0.795 + 0.12 * a ** 1.4
    # (down under the crotch in the middle: the gusset closes between the thighs)
    dip = 0.05 * np.exp(-(ax / 0.045) ** 2)
    return front * (1 - t) + back * t - dip


def briefs_field(P):
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    top = 0.968 + 0.008 * np.clip((y + 0.02) / 0.1, 0, 1) - 0.008 * np.exp(-(x / 0.06) ** 2) * (y < 0)
    return np.minimum(top - z, z - leg_line(P))


def briefs(skin, Lc):
    """Mad Queen's shorts' construction (closed tubes round the thighs and hips united, the front
    drawn from the hips) cut by briefs_field; a 2 mm closed shell."""
    tree = G.bvh(skin)
    loose_leg = lambda c, d, r: 0.004
    loose_hip = lambda c, d, r: float(np.interp(c[2], [0.8, 0.9, 0.97, 1.05], [0.006, 0.005, 0.004, 0.004]))
    solids = []
    for side in ("Left", "Right"):
        hip, knee = Lc[side + "UpLeg"], Lc[side + "Leg"]
        axis = [hip + np.array([0, 0, 0.03]), hip + (knee - hip) * 0.2, hip + (knee - hip) * 0.35]
        solids.append(G.loft(SD.radial_rings(tree, axis, loose_leg), f"src-briefs-{side}"))
    pel = Lc["Hips"]
    axis = [np.array([0, pel[1] + 0.005, 0.8]), np.array([0, pel[1] - 0.005, 1.02])]
    solids.append(G.loft(SD.radial_rings(tree, axis, loose_hip, sides=48), "src-briefs-hips"))
    o = G.join(solids, "src-briefs")
    G.remesh(o, 0.0045)
    G.smooth(o, 4, 0.5, keep_boundary=False)
    G.iso_cut(o, briefs_field)
    drop_islands(o, 0.05)
    G.smooth_boundary(o, 14, 0.5)
    G.smooth(o, 2, 0.4)
    MD.clear_of(o, [(tree, 0.004)])
    shell(o, 0.002)
    G.triangulate(o)
    return o


# ---- the open uniform shirt (the cropped jacket, re-cut) ----------------------------------------------------


def jacket_body_field(Q):
    """The jacket's outline on the body (> 0 kept): open wide at the front, a bolero hem under
    the shoulder blades rising over the bust's top in front, and 1 cm clear of the top's cups and
    band (so it never runs under the top and pokes through). The skin cut uses it too."""
    x, y, z = Q[:, 0], Q[:, 1], Q[:, 2]
    open_w = np.interp(z, [1.12, 1.2, 1.3, 1.36, 1.41, 1.45, 1.48], [0.175, 0.175, 0.16, 0.12, 0.075, 0.04, 0.0])
    front = np.clip(-y / 0.03, 0, 1)
    f_open = np.abs(x) - open_w * front - 0.0001
    rise = np.clip((0.1 - y) / 0.06, 0, 1)
    rise = rise * rise * (3 - 2 * rise)
    f_hem = z - (1.165 + 0.135 * rise)
    f_top = -(SD.smax(cups_field(Q), np.minimum(z - TOP_HEM, BAND_TOP - z), 0.006) + 0.01)
    return np.minimum.reduce([f_open, f_hem, f_top])


def shirt(skin, top, Lc):
    """srgallimore's cropped jacket warped onto her (as Mad Queen's), cut to short sleeves (to 42 %
    of the upper arm), wide open at the front (the top shows), cropped under the bust; kept off the
    top and the skin."""
    o = MD.load_jacket()
    k, a_src = MD.JACKET_SCALE, np.array(MD.JACKET_LAND["Neck"], float)
    a_dst = np.asarray(Lc["Neck"], float) + np.array([0, 0, 0.01])
    sc = lambda Q: (np.asarray(Q, float) - a_src) * k + a_dst
    src = S.mirrored({n: sc(v).tolist() for n, v in MD.JACKET_LAND.items()})
    seam = [[x * k, (z - a_src[2]) * k + a_dst[2]] for x, z in MD.JACKET_SEAM]
    dst = {n: np.asarray(Lc[n], float) for n in src}
    S.set_verts(o, S.warp(sc(S.verts(o)), src, dst, S.TOP_SEGMENTS, seam=seam))

    def jfield(Q):
        # The sleeves (out past the shoulder joint) are cut only at their ends: the body's hem and
        # front opening would take their undersides away.
        f = jacket_body_field(Q)
        for side, s in (("Left", 1), ("Right", -1)):
            a, b = np.asarray(Lc[side + "Arm"]), np.asarray(Lc[side + "ForeArm"])
            u = b - a
            t = ((Q - a) @ u) / (u @ u)
            on = (Q[:, 0] * s) > 0.14
            f_end = (0.42 - t) * np.linalg.norm(u)
            arm = np.clip((t - 0.02) / 0.06, 0, 1)
            f = np.where(on, np.minimum(f * (1 - arm) + 1.0 * arm, f_end), f)
        return f

    G.triangulate(o)
    G.apply_mod(o, "SUBSURF", levels=2, render_levels=2, subdivision_type="SIMPLE")
    G.triangulate(o)
    G.iso_cut(o, jfield)
    print("[officer_vice] jacket islands dropped", drop_islands(o, 0.05), flush=True)
    G.smooth_boundary(o, 24, 0.5)
    # Pinholes the cut left (loops under 3 cm round) filled; the real openings stay open.
    bm = bmesh.new()
    bm.from_mesh(o.data)
    small = [e for loop in MD.boundary_loops(bm) if sum(e.calc_length() for e in loop) < 0.03 for e in loop]
    if small:
        bmesh.ops.holes_fill(bm, edges=small, sides=12)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()
    o.name = "src-jacket"
    MD.clear_of(o, [(MD.outer_bvh(top, skin), 0.0085), (G.bvh(skin), 0.0105)])
    return o


def sleeve_cuffs(jk, Lc):
    """A rolled cuff round each short sleeve's end, on the upper arm."""
    tree = G.bvh(jk)
    out = []
    for side in ("Left", "Right"):
        a, b = np.asarray(Lc[side + "Arm"]), np.asarray(Lc[side + "ForeArm"])
        out.append(G.ring_band(tree, a, b, 0.35, 0.44, 0.0005, 0.005, f"src-cuff-{side}", sides=28, rows=4,
                               profile=lambda r, ang: 0.6 + 0.4 * math.sin(math.pi * r)))
    return out


# ---- harness, choker, earrings -----------------------------------------------------------------------------


def choker(skin):
    """A black leather choker and a silver O-ring at its front."""
    tree = G.bvh(skin)
    a, b = np.array([0, 0.03, 1.40]), np.array([0, 0.015, 1.52])
    band = G.ring_band(tree, a, b, 0.40, 0.52, 0.0012, 0.004, "src-choker", sides=32, rows=3)
    loc, nor = G.cast(G.bvh(band), (0, -0.5, 1.445), (0, 1, 0), 1.0)
    ring = G.torus(loc + nor * 0.002 + np.array([0, 0, -0.013]), nor, 0.0095, 0.0019, "src-oring", seg=18, sides=6)
    return [band, ring], loc + np.array([0, 0, -0.022])


def harness(skin, top, ring_at):
    """An under-bust strap just under the top's hem with a silver buckle in front; from it two
    straps up over the inner edges of the cups to the choker's O-ring."""
    tree = G.bvh([skin, top])
    band = G.ring_band(tree, (0, Y_MID, 1.0), (0, Y_MID, 1.3), (1.128 - 1.0) / 0.3, (1.15 - 1.0) / 0.3,
                       0.0012, 0.004, "src-underbust", sides=44, rows=3)
    loc, nor = G.cast(G.bvh(band), (0, -0.5, 1.139), (0, 1, 0), 1.0)
    ac, up, n = frame_from(nor, (0, 0, 1))
    buckle = G.box(loc + nor * 0.003, ac, up, n, (0.034, 0.024, 0.004), "src-hbuckle", bevel=0.001)
    out = [band, buckle]
    for sx in (1, -1):
        spec = [(0.075 * sx, 1.142, "front", 0), (0.06 * sx, 1.2, "front", 0), (0.04 * sx, 1.29, "front", 0),
                (0.022 * sx, 1.37, "front", 0), (0.006 * sx, ring_at[2] + 0.004, "front", 0)]
        path, N = SD.surface_path(G.bvh([skin, top, band]), spec, step=0.02)
        out.append(G.ribbon(path, N, 0.016, 0.0028, f"src-hstrap-{'L' if sx > 0 else 'R'}", lift=0.0035))
    return out


def earrings(skin):
    """Small silver hoops through each lobe (as Mad Queen's, smaller)."""
    H = S.verts(skin)
    part = SD.part_of_faces(skin)
    hv = np.zeros(len(H), bool)
    for p, k in zip(skin.data.polygons, part):
        if k == "head":
            hv[list(p.vertices)] = True
    out = []
    for sx, key in ((1, "L"), (-1, "R")):
        m = hv & (H[:, 0] * sx > 0.03) & (H[:, 2] > 1.5) & (H[:, 2] < 1.62) & (H[:, 1] > -0.02) & (H[:, 1] < 0.06)
        Q = H[m]
        if not len(Q):
            continue
        ear_c = Q[np.argmax(Q[:, 0] * sx)]
        rim = Q[(np.linalg.norm(Q - ear_c, axis=1) < 0.035) & (Q[:, 0] * sx > ear_c[0] * sx - 0.014)]
        lobe = rim[np.argmin(rim[:, 2])]
        c = lobe + np.array([0.0015 * sx, 0.0, -0.0075])
        out.append(G.torus(c, (1, 0, 0), 0.007, 0.0009, f"src-hoop-{key}", seg=18, sides=5))
    return out


# ---- duty belt and what hangs from it ------------------------------------------------------------------------


def belt(br, skin):
    """A 4 cm black duty belt low on the hips over the briefs' waist, oparaskos's buckle (silver)
    in front."""
    tree = G.bvh([br, skin])
    band = G.ring_band(tree, (0, 0.01, 0.9), (0, 0.01, 1.0), 0.33, 0.78, 0.0014, 0.0055, "src-belt", sides=48, rows=3)
    bt = G.bvh(band)
    loc, nor = G.cast(bt, (0, -0.5, 0.952), (0, 1, 0), 1.0)
    ms = import_meshes(SRC("ut_belt_buckle"))
    bk = joined(ms, "src-buckle")
    P = S.verts(bk)
    lo, hi = P.min(0), P.max(0)
    # Its long axis x, its face z (thin): 5.5 cm wide.
    k = 0.055 / (hi[0] - lo[0])
    ac, up, n = frame_from(nor, (0, 0, 1))
    M = np.stack([ac, up, n], 1)
    P = (M @ ((P - (lo + hi) / 2) * k).T).T + loc + nor * (0.002 + (hi[2] - lo[2]) * k / 2)
    S.set_verts(bk, P)
    G.decimate_to(bk, 500)
    return band, bk


def on_belt(o, band_tree, az_deg, z, depth_axis, up_axis, size, hang=0.0, out=0.004):
    """Place a download on the belt's outside at azimuth `az_deg` (0 front, + her left) and
    height z: its `depth_axis` (index, sign) against the belt, `up_axis` up, longest side `size`."""
    P = S.verts(o)
    lo, hi = P.min(0), P.max(0)
    P = (P - (lo + hi) / 2) * (size / (hi - lo).max())
    a = math.radians(az_deg)
    d = np.array([math.sin(a), -math.cos(a), 0.0])
    loc, nor = G.outer_point(band_tree, np.array([0, 0.01, z]), d, 0.5)
    ac, up, n = frame_from(nor, (0, 0, 1))
    ax = {0: np.array([1.0, 0, 0]), 1: np.array([0, 1.0, 0]), 2: np.array([0, 0, 1.0])}
    di, ds = depth_axis
    ui, us = up_axis
    ai = 3 - di - ui
    # Columns: where each of the source's axes goes.
    M = np.zeros((3, 3))
    M[:, di] = -n * ds  # its back (depth) onto the belt
    M[:, ui] = up * us
    M[:, ai] = np.cross(M[:, ui] if us > 0 else -M[:, ui], -M[:, di] * 1) * 1
    if np.linalg.det(M) < 0:
        M[:, ai] *= -1
    P = (M @ P.T).T
    half = (P @ n).max() - (P @ n).min()
    P = P + loc + n * (half / 2 + out) - up * hang
    S.set_verts(o, P)
    return o


def radio(band_tree):
    ms = import_meshes(SRC("radio"), keep=lambda n: "Antenna" not in n or "Frame" in n)
    o = joined(ms, "src-radio")
    # z is its thin side (depth), y its length (antenna up), 11 cm without the antenna.
    on_belt(o, band_tree, 28, 0.952, (2, -1), (1, 1), 0.13, hang=0.035)
    G.decimate_to(o, 700)
    return o


def handcuffs(band_tree):
    ms = import_meshes(SRC("cuffs"))
    o = joined(ms, "src-handcuffs", weld=1e-4)
    # Lying flat (z thin); hung by one ring from the belt on her right front.
    on_belt(o, band_tree, -32, 0.94, (2, 1), (1, 1), 0.15, hang=0.07, out=0.006)
    G.decimate_to(o, 900)
    return o


def pouch(band_tree):
    ms = import_meshes(SRC("magpouch"))
    o = joined(ms, "src-pouch")
    on_belt(o, band_tree, 72, 0.952, (1, 1), (2, 1), 0.11, hang=0.01)
    G.decimate_to(o, 500)
    return o


def leg_bands(skin, Lc, t=0.6, name="src-stockband"):
    """A wide black band round each thigh where the stockings end."""
    tree = G.bvh(skin)
    out = []
    for side in ("Left", "Right"):
        hip, knee = Lc[side + "UpLeg"], Lc[side + "Leg"]
        out.append(G.ring_band(tree, hip, knee, t, t + 0.075, 0.0012, 0.004, f"{name}-{side}", sides=34, rows=4))
    return out


def garters(skin, br, bands, belt_band, Lc):
    """A garter strap down the front of each thigh, from the belt to the stocking band."""
    tree = G.bvh([skin, br, belt_band] + bands)
    out = []
    for sx, side in ((1, "Left"), (-1, "Right")):
        hip, knee = np.asarray(Lc[side + "UpLeg"]), np.asarray(Lc[side + "Leg"])
        top_z = 0.938
        bot = hip + (knee - hip) * 0.635
        spec = [(0.085 * sx, top_z, "front", 0), (0.088 * sx, 0.88, "front", 0), (0.088 * sx, 0.8, "front", 0),
                (bot[0] + 0.004 * sx, bot[2] + 0.02, "front", 0)]
        path, N = SD.surface_path(tree, spec, step=0.015)
        out.append(G.ribbon(path, N, 0.014, 0.0025, f"src-garter-{side}", lift=0.0025))
    return out


def holster(skin, br, belt_band, Lc):
    """An empty black drop-leg holster on her right thigh: Blue Spirit's holster body re-cut to a
    drop-leg (its belt and bullets left out), two thigh straps, a drop strap up to the belt."""
    tree = G.bvh(skin)
    hip, knee = np.asarray(Lc["RightUpLeg"]), np.asarray(Lc["RightLeg"])
    out = []
    for t in (0.32, 0.5):
        out.append(G.ring_band(tree, hip, knee, t, t + 0.045, 0.0012, 0.0035, f"src-legstrap{t}", sides=34, rows=3))
    ms = import_meshes(SRC("holster"), keep=lambda n: n.startswith("Holster_Holster"))
    o = joined(ms, "src-holster", weld=1e-4)
    P = S.verts(o)
    lo, hi = P.min(0), P.max(0)
    # Its length along z (the muzzle end down): 24 cm.
    k = 0.24 / (hi[2] - lo[2])
    P = (P - (lo + hi) / 2) * k
    d = np.array([-0.95, -0.3, 0.0])
    d /= np.linalg.norm(d)
    c, n = G.outer_point(G.bvh(out + [skin]), hip + (knee - hip) * 0.42, d, 0.5)
    ac, up, nn = frame_from(n, (0, 0, 1))
    # The holster's thin axis onto the thigh's normal.
    thin = int(np.argmin(hi[:2] - lo[:2]))
    wide = 1 - thin
    M = np.zeros((3, 3))
    M[:, thin] = nn
    M[:, wide] = ac
    M[:, 2] = up
    if np.linalg.det(M) < 0:
        M[:, wide] *= -1
    P = (M @ P.T).T
    half = (P @ nn).max() - (P @ nn).min()
    S.set_verts(o, P + c + nn * (half / 2 + 0.006) + up * 0.01)
    G.decimate_to(o, 900)
    out.append(o)
    # The drop strap: from the belt down to the holster's top.
    bt = G.bvh([skin, br, belt_band])
    top = S.verts(o)[np.argmax(S.verts(o)[:, 2])]
    spec = [(-0.135, 0.94, "front", 0), (-0.14, 0.9, "front", 0), (top[0], top[2] + 0.005, "front", 0)]
    path, N = SD.surface_path(bt, spec, step=0.012)
    out.append(G.ribbon(path, N, 0.03, 0.003, "src-dropstrap", lift=0.003))
    return out


def wrist_cuffs(skin, Lc):
    tree = G.bvh(skin)
    out = []
    for side in ("Left", "Right"):
        a, b = np.asarray(Lc[side + "ForeArm"]), np.asarray(Lc[side + "Hand"])
        out.append(G.ring_band(tree, a, b, 0.8, 0.94, 0.0015, 0.0045, f"src-wrist-{side}", sides=26, rows=3))
    return out


# ---- over-the-knee boots ---------------------------------------------------------------------------------------


BOOT_SHAFT_RINGS = 9
BOOT_RINGS = 9 + BOOT_SHAFT_RINGS + 4


def tall_boot(top, sides=30):
    """A black over-the-knee boot as one closed solid (normalised: toes to -y, sole on z 0,
    length 1): a thin flat sole with a low heel block, a rounded toe, a slim foot, the shaft up to
    `top` (normalised to the foot's length), a lining down to a closed floor. UVs: u round the
    boot, v up it."""

    def outline(yf, yb, wf, wb, z, n=sides):
        pts = []
        for k in range(n):
            u = k / n
            phi = 2 * math.pi * u
            cy, a = (yf + yb) / 2, (yb - yf) / 2
            c, s = math.cos(phi), math.sin(phi)
            y = cy + a * np.sign(c) * abs(c) ** (2 / 2.4)
            t = (y - yf) / max(yb - yf, 1e-6)
            w = wf + (wb - wf) * t
            x = w * np.sign(s) * abs(s) ** (2 / 2.4)
            pts.append((x, y, z))
        return pts

    # (A foot's own lines: a low toe box, a steep instep up to the ankle, no wedge.)
    prof = [(0.0, -0.5, 0.42, 0.18, 0.125), (0.03, -0.51, 0.43, 0.185, 0.13), (0.06, -0.5, 0.425, 0.18, 0.128),
            (0.1, -0.45, 0.415, 0.165, 0.124), (0.14, -0.3, 0.4, 0.15, 0.12), (0.19, -0.14, 0.37, 0.135, 0.115),
            (0.25, -0.03, 0.34, 0.122, 0.112), (0.33, 0.0, 0.31, 0.114, 0.109), (0.45, 0.0, 0.3, 0.112, 0.108)]
    zs = np.linspace(0.6, top, BOOT_SHAFT_RINGS)
    for z in zs:
        prof.append((z, 0.0, 0.3, 0.112, 0.108))
    rings = [outline(*p[1:], p[0]) for p in prof]
    z, yf, yb, wf, wb = prof[-1]
    for dz, ins in ((0.012, 0.018), (0.0, 0.03), (-0.12, 0.032), (-0.3, 0.032)):
        rings.append(outline(yf + ins, yb - ins, wf - ins, wb - ins, z + dz))
    o = G.loft(np.array(rings), "src-boot")
    return o
