"""
Blackwater Raider's outfit (blackwater.py), designed in the fighter's bind space (metres, z up,
facing -y) round the body of blackwater_body.

The wrap (the skin's signature part) is layered cloth, not a mask:
* the head and face: finnishssovec's "shemag" (`sources/bw_shemag`, CC BY), a shemagh wound over
  the crown and across the lower face with the eyes left open, fitted to his head and kept off it;
* the neck: two rolled turns of cloth round the throat and the base of the neck, from the folds of
  shimtimultimedia's "Turban (Open)" (`sources/bw_turban`, CC BY), its twisted ring opened out
  round the neck;
* a drape from the lower turn over the tops of the shoulders and the upper back and chest;
* two tails from the knot at the back of the head down the upper back (cosmetic bones,
  blackwater.py).
"""
import math
import bpy
import numpy as np

import skinlib as S
import sakura_geo as G

HERE = S.HERE


def imported(folder, name):
    objs = S.import_gltf(f"{HERE}/sources/{folder}/scene.gltf")
    ms = [o for o in objs if o.type == "MESH"]
    S.bake_world(ms)
    o = G.join(ms, name)
    for x in list(bpy.data.objects):
        if x.type == "EMPTY":
            bpy.data.objects.remove(x)
    return o


def band(X, z0, z1):
    return X[(X[:, 2] > z0) & (X[:, 2] < z1)]


def keep_off(o, bodies, margin, reach=0.06, iters=2):
    tree, bm = S.bvh_of(bodies)
    P = S.verts(o)
    for _ in range(iters):
        P2, moved = S.push_out(P, tree, margin, reach)
        P = S.relax(o, P2, iters=1, factor=0.35, mask=moved)
    P, _ = S.push_out(P, tree, margin, reach)
    S.set_verts(o, P)
    bm.free()
    return o


# ---- the head and face -------------------------------------------------------------------------

SHEMAG_SCALE = 0.146


def shemag(skin):
    """The shemag on his head: scaled to the head, its crown band's centre on the head's (the
    band 3-9 cm under the top), its top 1 cm over the scalp; then kept 4 mm off the skin."""
    o = imported("bw_shemag", "wrap-head")
    o["image"] = f"{HERE}/sources/bw_shemag/textures/ahmad_ghazzawi_head_Mat_INST_baseColor.png"
    P = S.verts(skin)
    Q = S.verts(o)
    ht = P[:, 2].max()
    hb = band(P, ht - 0.09, ht - 0.03)
    qt = Q[:, 2].max()
    qb = band(Q, qt - 0.09 / SHEMAG_SCALE, qt - 0.03 / SHEMAG_SCALE)
    hc = (hb.min(0) + hb.max(0)) / 2
    qc = (qb.min(0) + qb.max(0)) / 2
    Q = (Q - np.array([qc[0], qc[1], qt])) * SHEMAG_SCALE + np.array([hc[0], hc[1] + 0.004, ht + 0.012])
    # Wider over the ears (the cloth is wound over them, not tucked behind): x 9 % at the ears'
    # height, faded out at the crown and the chin.
    ez = ht - 0.115
    k = np.clip(1 - np.abs(Q[:, 2] - ez) / 0.08, 0, 1)
    Q[:, 0] = hc[0] + (Q[:, 0] - hc[0]) * (1 + 0.09 * k)
    S.set_verts(o, Q)
    # The face cloth stands off the lips, nose and chin (taut over them, not printed with them):
    # the lower front pushed out 6 mm more, faded out above the nose and round to the cheeks.
    Q = S.verts(o)
    face = np.clip((-(Q[:, 1] - hc[1]) - 0.04) / 0.04, 0, 1) * np.clip((ht - 0.155 - Q[:, 2]) / 0.03, 0, 1)
    Q[:, 1] -= 0.006 * face
    S.set_verts(o, Q)
    keep_off(o, [skin], 0.004, reach=0.05, iters=3)
    tree, bm = S.bvh_of([skin])
    Q = S.verts(o)
    Q2, _ = S.push_out(Q, tree, 0.009, 0.05, mask=face > 0.3)
    S.set_verts(o, S.relax(o, Q2, iters=3, factor=0.4, mask=face > 0.05))
    bm.free()
    return o


# ---- the neck ------------------------------------------------------------------------------------


def ring_frame(Q):
    """Centre and axes of a ring-shaped point cloud (PCA: the smallest axis is the ring's)."""
    c = Q.mean(0)
    w, V = np.linalg.eigh(np.cov((Q - c).T))
    ax = V[:, 0]
    e1 = V[:, 2]
    e2 = np.cross(ax, e1)
    return c, ax, e1, e2


def turban_roll(src, centre, tilt_deg, ri, ro, height, ex=1.0, name="roll"):
    """The turban's twisted ring as a roll round an axis: its own ring frame mapped to `centre`,
    its axis tilted `tilt_deg` forward (the front lower), each point's radius mapped from the
    ring's inner..outer to ri..ro (x stretched by ex: the neck's base is wider than deep), its
    height to `height`."""
    o = src.copy()
    o.data = src.data.copy()
    o.name = name
    G.link(o)
    Q = S.verts(o)
    c, ax, e1, e2 = ring_frame(Q)
    d = Q - c
    a, b, h = d @ e1, d @ e2, d @ ax
    r = np.hypot(a, b)
    th = np.arctan2(b, a)
    r0, r1 = np.percentile(r, 1), np.percentile(r, 99)
    h0, h1 = np.percentile(h, 1), np.percentile(h, 99)
    rn = ri + (r - r0) / (r1 - r0) * (ro - ri)
    hn = (h - (h0 + h1) / 2) / (h1 - h0) * height
    x = np.cos(th) * rn * ex
    y = np.sin(th) * rn
    t = math.radians(tilt_deg)
    # Tilt about x: the front (-y) down.
    y2 = y * math.cos(t) - hn * math.sin(t)
    z2 = y * math.sin(t) + hn * math.cos(t)
    S.set_verts(o, np.stack([x, y2, z2], 1) + np.asarray(centre))
    return o


def cloth_roll(skin, centre, tilt_deg, tube_r, name, folds=3, twist=2.5, k=48, m=10, gap=0.004):
    """A rolled turn of cloth round the neck: a closed tube whose centre line follows the neck at
    `tube_r + gap` off its surface (cast out from the neck's axis in a plane tilted `tilt_deg`
    down at the front), its section lobed by `folds` twisted folds so it reads as rolled fabric."""
    from mathutils import Vector
    tree, bm = S.bvh_of([skin])
    c = np.asarray(centre, float)
    t = math.radians(tilt_deg)
    # The plane's axes: x across, f forward (-y) tipped down by the tilt.
    ex = np.array([1.0, 0, 0])
    fw = np.array([0, -math.cos(t), -math.sin(t)])
    up = np.cross(ex, fw)
    up = up if up[2] > 0 else -up
    path = []
    for i in range(k):
        a = 2 * math.pi * i / k
        d = ex * math.sin(a) + fw * math.cos(a)
        hit = tree.ray_cast(Vector(c + d * 0.25), Vector(-d), 0.25)
        dist = 0.25 - hit[3] if hit[0] is not None else 0.06
        path.append(c + d * (dist + tube_r + gap))
    bm.free()
    path = np.asarray(path)
    # Ease the line (no kinks where the cast caught the larynx or a tendon).
    for _ in range(4):
        path = 0.5 * path + 0.25 * (np.roll(path, 1, 0) + np.roll(path, -1, 0))
    rings = []
    for i in range(k + 1):
        p = path[i % k]
        tg = path[(i + 1) % k] - path[(i - 1) % k]
        tg /= np.linalg.norm(tg)
        out = p - c
        out -= tg * (out @ tg)
        out /= np.linalg.norm(out)
        bn = np.cross(tg, out)
        ring = []
        for j in range(m):
            b = 2 * math.pi * j / m
            ph = 2 * math.pi * twist * i / k
            rr = tube_r * (1 + 0.16 * math.sin(folds * b + ph) + 0.05 * math.sin(7 * b - 3 * ph))
            # flatter against the body (inner side), fuller outward
            fl = 0.8 if math.cos(b) < 0 else 1.0
            ring.append(p + out * math.cos(b) * rr * fl + bn * math.sin(b) * rr * 0.85)
        rings.append(ring)
    o = G.loft(rings, name, False, False)
    import bmesh
    b2 = bmesh.new()
    b2.from_mesh(o.data)
    bmesh.ops.remove_doubles(b2, verts=b2.verts, dist=1e-5)
    b2.to_mesh(o.data)
    b2.free()
    return o


def outermost(tree, path, N, reach=0.06, centre=(0.0, 0.03, 1.35)):
    """Each path point moved to the outermost surface (cast in from `reach` out along its normal,
    turned outward from the torso's middle where it points in), with that surface's normal: a
    strap snapped to the nearest surface can sit on the skin or the cloth's inner wall."""
    from mathutils import Vector
    out, nout = np.array(path, float), np.array(N, float)
    c = np.asarray(centre, float)
    for i, (p, n) in enumerate(zip(path, N)):
        n = np.asarray(n, float)
        if n @ (p - c) < 0:
            n = -n
        hit = tree.ray_cast(Vector(p + n * reach), Vector(-n), reach * 1.5)
        if hit[0] is not None:
            out[i] = np.array(hit[0])
            hn = np.array(hit[1])
            nout[i] = hn if hn @ n > 0 else -hn
    # Ease the line and its normals.
    for _ in range(2):
        out[1:-1] = 0.5 * out[1:-1] + 0.25 * (out[:-2] + out[2:])
        nout[1:-1] = 0.5 * nout[1:-1] + 0.25 * (nout[:-2] + nout[2:])
    nout /= np.linalg.norm(nout, axis=1)[:, None]
    return out, nout


def neck_rolls(skin, J):
    """Two rolled turns round the neck: a tight one up under the jaw, a fuller one low over the
    collarbones and the tank's neckline."""
    n1 = np.asarray(J["CC_Base_NeckTwist01"], float)
    upper = cloth_roll(skin, (0.0, n1[1] - 0.004, n1[2] + 0.026), 24.0, 0.024, "wrap-neck-upper",
                       folds=3, twist=3.0)
    lower = cloth_roll(skin, (0.0, n1[1] + 0.008, n1[2] - 0.040), 12.0, 0.032, "wrap-neck-lower",
                       folds=4, twist=2.0)
    for o in (upper, lower):
        keep_off(o, [skin], 0.004, reach=0.05, iters=3)
    return upper, lower


def sink_under(skin, covers, gap=0.006, depth=0.012, zmin=None):
    """The skin drawn in under a close cover (the lips, the nose's tip and the chin under the face
    cloth): every skin vertex nearer the cover than `gap`, or through it, moved in along its
    normal until it is `gap` under it (at most `depth`), and its neighbours eased after it. The
    head stays closed (nothing is cut): through the eye slit or past an edge it is still skin."""
    tree, bm = S.bvh_of(covers)
    P = S.verts(skin)
    N = np.nan_to_num(G.vertex_normals(skin))
    from mathutils import Vector
    moved = np.zeros(len(P), bool)
    out = P.copy()
    for i, p in enumerate(P):
        if zmin is not None and p[2] < zmin:
            continue
        # The cover straight out along the normal, or the skin already through it.
        hit = tree.ray_cast(Vector(p - N[i] * 0.02), Vector(N[i]), 0.02 + gap)
        if hit[0] is None:
            continue
        d = np.linalg.norm(np.array(hit[0]) - p) * (1 if (np.array(hit[0]) - p) @ N[i] > 0 else -1)
        if d < gap and np.isfinite(d) and np.linalg.norm(N[i]) > 0.5:
            out[i] = p - N[i] * min(depth, gap - d)
            moved[i] = True
    out = S.relax(skin, out, iters=2, factor=0.4, mask=moved)
    S.set_verts(skin, out)
    bm.free()
    return int(moved.sum())


# ---- goggles -------------------------------------------------------------------------------------

GOGGLE_WIDTH = 0.178


def goggles(skin, wrap, J):
    """vinigor's "Glasses yellow" (`sources/bw_glasses`, CC BY): its lens (Object_2) and frame
    (Object_3), scaled to GOGGLE_WIDTH across, the lens' centre at the eyes' height, its back
    7 mm in front of the nose's bridge; the arms laid over the wrap at the temples (kept 3 mm off
    it). Returns (lens, frame)."""
    objs = S.import_gltf(f"{HERE}/sources/bw_glasses/scene.gltf")
    ms = [o for o in objs if o.type == "MESH"]
    S.bake_world(ms)
    for x in list(bpy.data.objects):
        if x.type == "EMPTY":
            bpy.data.objects.remove(x)
    lens = next(o for o in ms if "Glass" in o.data.materials[0].name)
    frame = next(o for o in ms if o is not lens)
    lens.name, frame.name = "goggle-lens", "goggle-frame"
    L = S.verts(lens)
    sc = GOGGLE_WIDTH / np.ptp(np.concatenate([L, S.verts(frame)])[:, 0])
    eL, eR = J["CC_Base_L_Eye"], J["CC_Base_R_Eye"]
    eyes = (eL + eR) / 2
    P = S.verts(skin)
    bridge = P[(np.abs(P[:, 0]) < 0.006) & (np.abs(P[:, 2] - eyes[2]) < 0.008)]
    yb = bridge[:, 1].min()
    lc = np.array([(L[:, 0].min() + L[:, 0].max()) / 2, 0, (L[:, 2].min() + L[:, 2].max()) / 2])
    # The lens' back at its centre column.
    mid = L[np.abs(L[:, 0] - lc[0]) < 0.4]
    lc[1] = mid[:, 1].max()
    for o in (lens, frame):
        Q = (S.verts(o) - lc) * sc + np.array([eyes[0], yb - 0.007, eyes[2] + 0.004])
        S.set_verts(o, Q)
    keep_off(frame, [wrap, skin], 0.003, reach=0.03, iters=2)
    return lens, frame


# ---- chest rig -----------------------------------------------------------------------------------


def head_core(skin, J, margin=0.005):
    """A dark closed shell inside the head (never seen: everywhere at least `margin` inside the
    skin): at the far levels of detail the face's skin under the wrap is simplified away from
    the wrap's eye slit, and level rays slipped between the eyelids and past the goggles into the
    head (gap_check.py --lod 2/3). Shrunk toward the head's centre until it is inside."""
    import bmesh
    from mathutils import Vector
    eyes = (np.asarray(J["CC_Base_L_Eye"], float) + np.asarray(J["CC_Base_R_Eye"], float)) / 2
    c = eyes + np.array([0.0, 0.06, 0.005])
    me = bpy.data.meshes.new("head-core")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=1.0)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new("head-core", me)
    G.link(o)
    me.uv_layers.new()
    U = S.verts(o)
    tree, bm2 = S.bvh_of([skin])
    rad = np.array([0.2, 0.2, 0.2])  # (the skin bounds it everywhere)
    # Each vertex out along its own direction to the skin, less the margin (capped by `rad`).
    P = np.empty_like(U)
    for i, u in enumerate(U):
        d = u * rad
        d = d / np.linalg.norm(d)
        hit = tree.ray_cast(Vector(c), Vector(d), 0.3)
        lim = (hit[3] - margin) if hit[0] is not None else 0.04
        P[i] = c + d * max(0.01, min(np.linalg.norm(u * rad), lim))
    bm2.free()
    S.set_verts(o, P)
    r = np.linalg.norm(P - c, axis=1)
    print("head core: centre", np.round(c, 3), "radius", round(float(r.min()), 3), "-", round(float(r.max()), 3), flush=True)
    return o


def place_box(o, centre, x, up, n, size, name):
    """Map a source mesh's bounding box onto a box at `centre` with axes x (across), up and n (out
    of the body): its own x -> x, z -> up, -y (its front) -> n; scaled to `size` (w, h, d)."""
    Q = S.verts(o)
    lo, hi = Q.min(0), Q.max(0)
    c = (lo + hi) / 2
    e = np.maximum(hi - lo, 1e-9)
    q = (Q - c) / e  # -0.5..0.5
    W = (np.asarray(centre) + np.outer(q[:, 0] * size[0], x) + np.outer(q[:, 2] * size[1], up)
         + np.outer((-q[:, 1] + 0.5) * size[2], n))
    S.set_verts(o, W)
    if np.dot(np.cross(x, up), n) < 0:
        G.recalc_outward(o)
    o.name = name
    return o


def chest_rig(skin, top):
    """The black chest rig of the concept: a placard hugging the torso, three tall worn-leather
    magazine pouches on it (Dominik Bialy's "Ammo Pouches PBR asset", `sources/bw_leather_pouches`,
    CC BY: its row of three, stretched taller), a closed leather pouch with a skull on his right
    (Janovich's "Leather Ammo Pouch (ww1)", `sources/bw_leather_pouch`, CC BY: the closed one),
    two brass canisters and a burgundy one on the left strap, a band round the back and H straps
    over the shoulders with brass adjusters."""
    tree = G.bvh([skin, top])
    c, n = G.cast(tree, (0, -0.6, 1.232), (0, 1, 0), 1.2)
    panel = G.patch_solid(tree, c, (0, -1, 0), (0, 0, 1), 0.31, 0.16, 0.012, "src-rig", n=15, m=6, round_=10, lift=0.004)
    ptree = G.bvh(panel)
    out = [panel]
    # The three pouches, across the placard's front, standing up over its top.
    pr = imported("bw_leather_pouches", "src-pouches")
    G.decimate_to(pr, 2000)
    pc, pn = G.cast(ptree, (0, -0.6, 1.24), (0, 1, 0), 1.2)
    place_box(pr, np.asarray(pc) + np.array([0, 0.012, 0.012]), np.array([1.0, 0, 0]), np.array([0, 0, 1.0]),
              np.array([0, -1.0, 0]), (0.25, 0.165, 0.05), "src-pouches")
    keep_off(pr, [panel, top, skin], 0.002, reach=0.05, iters=2)
    pr["image"] = f"{HERE}/sources/bw_leather_pouches/textures/Ammo_Pouches_baseColor.jpeg"
    pr["normal_image"] = f"{HERE}/sources/bw_leather_pouches/textures/Ammo_Pouches_normal.jpeg"
    out.append(pr)
    # The skull pouch: the closed pouch's parts (material "Material"), on his right side.
    objs = S.import_gltf(f"{HERE}/sources/bw_leather_pouch/scene.gltf")
    ms = [o for o in objs if o.type == "MESH"]
    S.bake_world(ms)
    keep = [o for o in ms if o.data.materials and o.data.materials[0].name == "Material"]
    for o in ms:
        if o not in keep:
            bpy.data.objects.remove(o)
    for x in list(bpy.data.objects):
        if x.type == "EMPTY":
            bpy.data.objects.remove(x)
    sp = G.join(keep, "src-skullpouch")
    G.decimate_to(sp, 900)
    a = math.radians(-58)
    d = np.array([math.sin(a), -math.cos(a), 0])
    cc, nn = G.outer_point(tree, (0, 0.0, 1.20), d, 0.5)
    nn = np.array([nn[0], nn[1], 0.0])
    nn /= np.linalg.norm(nn)
    xx = np.cross((0, 0, 1.0), nn)
    place_box(sp, np.asarray(cc) + nn * 0.004, xx, np.array([0, 0, 1.0]), nn, (0.085, 0.12, 0.045), "src-skullpouch")
    keep_off(sp, [panel, top, skin], 0.002, reach=0.05)
    sp["image"] = f"{HERE}/sources/bw_leather_pouch/textures/Material_baseColor.jpeg"
    sp["normal_image"] = f"{HERE}/sources/bw_leather_pouch/textures/Material_normal.png"
    out.append(sp)
    # The back band (round the torso; under the placard in front).
    band = G.ring_band(G.bvh(top), (0, 0.01, 1.0), (0, 0.01, 1.4), 0.46, 0.555, 0.0045, 0.004, "src-rigband", sides=48, rows=3)
    out.append(band)
    import sakura_design as D
    stree = G.bvh([skin, top, panel, band])
    for sx in (1, -1):
        spec = [(0.098 * sx, 1.296, "front", 0), (0.1 * sx, 1.38, "front", 0), (0.104 * sx, 1.47, "front", 0),
                (0.11 * sx, 0, "top", 0.02), (0.1 * sx, 1.49, "back", 0), (0.08 * sx, 1.38, "back", 0),
                (0.075 * sx, 1.27, "back", 0), (0.08 * sx, 1.212, "back", 0)]
        path, N = D.surface_path(stree, spec, step=0.008)
        path, N = np.asarray(path, float), np.asarray(N, float)
        keep = np.r_[True, np.linalg.norm(np.diff(path, axis=0), axis=1) > 1e-4] & np.isfinite(path).all(1) & np.isfinite(N).all(1)
        path, N = path[keep], N[keep]
        path, N = outermost(stree, path, N)
        out.append(G.ribbon(path, N, 0.046, 0.0045, f"src-hstrap-{'L' if sx > 0 else 'R'}", lift=0.004))
        cc, nn = G.cast(stree, (0.1 * sx, -0.6, 1.415), (0, 1, 0), 1.2)
        out.append(G.box(cc + nn * 0.009, (1, 0, 0), (0, 0, 1), nn, (0.036, 0.02, 0.006), f"src-adjuster-{'L' if sx > 0 else 'R'}",
                         bevel=0.002))
    # Canisters on his left strap (brass, brass, burgundy), upright, side by side.
    for k, (dx, h, r, kind) in enumerate(((0.0, 0.085, 0.017, "brass"), (0.036, 0.07, 0.014, "brass"),
                                         (-0.036, 0.075, 0.016, "burgundy"))):
        x0 = 0.13 + dx
        cc, nn = G.cast(stree, (x0, -0.6, 1.35), (0, 1, 0), 1.2)
        base = np.asarray(cc) + np.asarray(nn) * (r + 0.004)
        zz = np.linspace(-h / 2, h / 2, 7)
        prof = np.array([0.85, 1, 1, 1, 1, 0.92, 0.7])
        path = np.array([base + np.array([0, 0, z]) for z in zz])
        out.append(G.tube(path, r * prof, f"src-canister{k}-{kind}", sides=14,
                          normals=np.repeat(np.asarray(nn, float)[None], len(path), 0)))
    return out


# ---- belt and anchor buckle ----------------------------------------------------------------------


def anchor_relief(plate_tree, centre, normal, height, name):
    """wolfgar74's "Medieval Anchor (Free)" (`sources/bw_anchor`, CC BY) flattened into a relief on
    the buckle: its long axis up the plate, its depth squashed to 3.5 mm, its back sunk 1 mm
    into the plate."""
    o = imported("bw_anchor", name)
    Q = S.verts(o)
    c = (Q.min(0) + Q.max(0)) / 2
    Q = Q - c
    ext = np.ptp(Q, 0)
    ax = np.argsort(-ext)  # long, wide, thin
    long, wide, thin = Q[:, ax[0]], Q[:, ax[1]], Q[:, ax[2]]
    s = height / ext[ax[0]]
    n = np.asarray(normal, float)
    n /= np.linalg.norm(n)
    up = np.array([0, 0, 1.0]) - n * n[2]
    up /= np.linalg.norm(up)
    x = np.cross(up, n)
    # Which way the crown points: the anchor's ring (narrow end) up.
    top_w = np.ptp(wide[long > 0.3 * ext[ax[0]]]) if (long > 0.3 * ext[ax[0]]).any() else 0
    bot_w = np.ptp(wide[long < -0.3 * ext[ax[0]]]) if (long < -0.3 * ext[ax[0]]).any() else 0
    if top_w > bot_w:
        long = -long
    depth = (thin - thin.min()) / max(np.ptp(thin), 1e-9) * 0.0035 - 0.001
    W = np.asarray(centre) + np.outer(long * s, up) + np.outer(wide * s, x) + np.outer(depth, n)
    S.set_verts(o, W)
    G.decimate_to(o, 420)
    G.recalc_outward(o)
    return o


def belt(pants, Lc):
    """The black leather belt (5 cm, in the trousers' loops) with a rectangular antique-brass
    buckle plate, an anchor in relief on it."""
    tree = G.bvh(pants)
    band = G.ring_band(tree, (0, 0.006, 1.0), (0, 0.006, 1.15), 0.44, 0.78, 0.0015, 0.0055, "src-belt",
                       sides=56, rows=4)
    bt = G.bvh(band)
    zc = 1.0 + 0.15 * 0.61
    loc, nor = G.cast(bt, (0.0, -0.5, zc), (0, 1, 0), 1.0)
    plate = G.patch_solid(bt, loc, nor, (0, 0, 1), 0.086, 0.066, 0.007, "src-buckle", n=10, m=8, round_=6.0, lift=0.0)
    pt = G.bvh(plate)
    loc2, nor2 = G.cast(pt, (0.0, -0.5, zc), (0, 1, 0), 1.0)
    anchor = anchor_relief(pt, np.asarray(loc2), nor2, 0.052, "src-buckleanchor")
    return [band, plate, anchor]


# ---- the necklace ----------------------------------------------------------------------------------

def chain_strand(tree, pts, r, name, lift=0.002):
    """A gold chain: a thin tube through `pts` (snapped onto the outermost surface seen from the
    front, lifted `r + lift`), its section lobed every few mm so the links read in silhouette."""
    pts = [np.asarray(p, float) for p in pts]
    path = G.resample(G.catmull(pts, 160), 0.006)
    from mathutils import Vector
    out = []
    for p in path:
        hit = tree.ray_cast(Vector((p[0], -0.6, p[2])), Vector((0, 1, 0)), 1.2)
        q = np.array(hit[0]) if hit[0] is not None else p
        n = np.array(hit[1]) if hit[0] is not None else np.array([0, -1.0, 0])
        if n[1] > 0:
            n = -n
        out.append(q + n * (r + lift))
    out = np.array(out)
    for _ in range(3):
        out[1:-1] = 0.5 * out[1:-1] + 0.25 * (out[:-2] + out[2:])
    return G.tube(out, r, name, sides=6, twist=0.9,
                  lobes=lambda i, a: 0.28 * math.cos(2 * a) * (1 if i % 2 else -1))


def necklace(covers, rig_objs):
    """Two gold chains from under the neck turns: a short one at the collarbones and a long one
    down to a ship's-wheel pendant (the downloaded wheel, 6 cm across) with a gold skull-and-
    compass medallion on its hub, hanging on the tank between the straps."""
    tree = G.bvh(covers + rig_objs)
    out = []
    short = chain_strand(tree, [(0.085, 0, 1.545), (0.06, 0, 1.505), (0.0, 0, 1.485), (-0.06, 0, 1.505),
                                (-0.085, 0, 1.545)], 0.0019, "src-chain-short")
    out.append(short)
    pz = 1.405
    long = chain_strand(tree, [(0.075, 0, 1.55), (0.06, 0, 1.49), (0.025, 0, 1.44), (0.0, 0, pz + 0.032),
                               (-0.025, 0, 1.44), (-0.06, 0, 1.49), (-0.075, 0, 1.55)], 0.0021, "src-chain-long")
    out.append(long)
    # The pendant: the wheel stood in the xz plane (its axis along y), in front of the tank.
    w = imported("bw_wheel", "src-pendant")
    G.decimate_to(w, 460)
    P = S.verts(w)
    P = (P - (P.max(0) + P.min(0)) / 2) * (0.058 / np.ptp(P[:, 0]))
    from mathutils import Vector
    hit = tree.ray_cast(Vector((0.0, -0.6, pz)), Vector((0, 1, 0)), 1.2)
    yfront = hit[0][1] if hit[0] is not None else -0.13
    P[:, 1] = P[:, 1] * 0.8 + (yfront - 0.006 - P[:, 1].max() * 0.8)
    P[:, 2] += pz
    S.set_verts(w, P)
    out.append(w)
    hub_y = P[:, 1].min()
    medal = G.tube(np.array([[0, hub_y + 0.004, pz], [0, hub_y - 0.003, pz]]), 0.0125, "src-medallion", sides=20)
    out.append(medal)
    return out


# ---- the sash ----------------------------------------------------------------------------------

def sash(pants, top, skin):
    """The burgundy waist sash: a band round the waist showing above the belt, its knot low on his
    left front under the belt, two frayed tails from it down the front of his left thigh."""
    tree = G.bvh([pants, top])
    band = G.ring_band(tree, (0, 0.006, 1.0), (0, 0.006, 1.2), 0.53, 0.84, 0.002, 0.007, "src-sash",
                       sides=48, rows=5, profile=lambda t, a: 0.6 + 0.4 * math.sin(math.pi * t) * (1 + 0.25 * math.sin(5 * a)))
    from mathutils import Vector
    kx, kz = 0.065, 1.03
    loc, nor = G.cast(G.bvh([pants]), (kx, -0.6, kz), (0, 1, 0), 1.2)
    nor = np.asarray(nor) if nor[1] < 0 else -np.asarray(nor)
    kc = np.asarray(loc) + nor * 0.018
    # The knot: a squat, lumpy roll across the body.
    knot = G.tube(np.array([kc + np.array([-0.026, 0, 0.004]), kc + np.array([-0.008, -0.002, 0.0]),
                            kc + np.array([0.01, -0.002, -0.002]), kc + np.array([0.026, 0, -0.006])]),
                  np.array([0.011, 0.025, 0.024, 0.012]), "src-sashknot", sides=12, normals=np.repeat([[0, -1.0, 0]], 4, 0),
                  twist=0.6, lobes=lambda i, a: 0.18 * math.sin(3 * a + i))
    ptree = G.bvh([pants])
    tails = []
    for k, (x0, x1, z1, w0, w1) in enumerate(((0.05, 0.04, 0.56, 0.065, 0.1), (0.085, 0.11, 0.64, 0.055, 0.085))):
        zs = np.linspace(kz - 0.006, z1, 22)
        xs = np.linspace(x0, x1, 22)
        path, N = [], []
        for i, (x, z) in enumerate(zip(xs, zs)):
            l2, n2 = G.cast(ptree, (x, -0.6, z), (0, 1, 0), 1.2)
            n2 = np.asarray(n2) if n2[1] < 0 else -np.asarray(n2)
            # Off the thigh by the knot's depth at the top, easing in to 9 mm at the hem.
            off = 0.009 + 0.016 * max(0.0, 1 - i / 6)
            path.append(np.asarray(l2) + n2 * off)
            N.append(n2)
        path, N = np.array(path), np.array(N)
        for _ in range(2):
            path[1:-1] = 0.5 * path[1:-1] + 0.25 * (path[:-2] + path[2:])
        tails.append(G.ribbon(path, N, np.linspace(w0, w1, len(path)), 0.004, f"src-sashtail{k}"))
    # The tails' tops tuck behind the knot.
    return [band, knot] + tails


# ---- the scarf's tail down the back -------------------------------------------------------------

def back_tail(covers):
    """The shemag's long end hanging from under the neck turns down his back over the rig's
    straps to mid back, tapering a little, pointed at its hem."""
    tree = G.bvh(covers)
    from mathutils import Vector
    zs = np.linspace(1.565, 1.27, 20)
    path, N = [], []
    for z in zs:
        hit = tree.ray_cast(Vector((0.0, 0.6, z)), Vector((0, -1, 0)), 1.2)
        q = np.array(hit[0]); n = np.array(hit[1])
        if n[1] < 0:
            n = -n
        path.append(q)
        N.append(n)
    path, N = np.array(path), np.array(N)
    for _ in range(3):
        path[1:-1] = 0.5 * path[1:-1] + 0.25 * (path[:-2] + path[2:])
    # Bridge the straps: lift each point to the most out of its neighbours across the width.
    width = np.linspace(0.12, 0.085, len(path))
    lifted = []
    for p, n, w in zip(path, N, width):
        best = p
        for dx in np.linspace(-w / 2, w / 2, 7):
            h = tree.ray_cast(Vector((dx, 0.6, p[2])), Vector((0, -1, 0)), 1.2)
            if h[0] is not None and h[0][1] > best[1]:
                best = np.array([p[0], h[0][1], p[2]])
        lifted.append(best)
    path = np.array(lifted)
    for _ in range(2):
        path[1:-1] = 0.5 * path[1:-1] + 0.25 * (path[:-2] + path[2:])
    for _ in range(4):
        path[1:-1] = 0.5 * path[1:-1] + 0.25 * (path[:-2] + path[2:])
    T = np.gradient(path, axis=0)
    T /= np.linalg.norm(T, axis=1)[:, None]
    N = np.cross(T, np.array([1.0, 0, 0]))
    N *= np.sign(N[:, 1])[:, None]
    N /= np.linalg.norm(N, axis=1)[:, None]
    width[-2:] = [0.07, 0.03]
    return G.ribbon(path, N, width, 0.005, "src-backtail", lift=0.006)


# ---- wrists and knuckles ---------------------------------------------------------------------------

def wrist_gear(skin, Lc, J):
    """His left wrist: a gold link-band watch (round face on the back of the wrist) and a bead
    bracelet nearer the hand. His right: a wide black leather wristband and a thin cord above it.
    Brass knuckle domes over both gloves' knuckles."""
    tree = G.bvh(skin)
    out = []
    el, wr = np.asarray(Lc["LeftForeArm"], float), np.asarray(Lc["LeftHand"], float)
    strap = G.ring_band(tree, el, wr, 0.84, 0.9, 0.0015, 0.0042, "src-watchband", sides=20, rows=3)
    out.append(strap)
    u = (wr - el) / np.linalg.norm(wr - el)
    c = el + (wr - el) * 0.87
    up = np.array([0, 0, 1.0]) - (np.array([0, 0, 1.0]) @ u) * u
    up /= np.linalg.norm(up)
    loc, _ = G.outer_point(G.bvh(strap), c, up, 0.2)
    face = G.tube(np.array([loc - up * 0.001, loc + up * 0.0055, loc + up * 0.0075]), np.array([0.0165, 0.0165, 0.014]),
                  "src-watchface", sides=20, normals=np.repeat(u[None], 3, 0))
    out.append(face)
    beads = G.ring_band(tree, el, wr, 0.935, 0.965, 0.0015, 0.0055, "src-beads-L", sides=24, rows=3,
                        profile=lambda t, a: 0.55 + 0.45 * abs(math.cos(6 * a)))
    out.append(beads)
    el, wr = np.asarray(Lc["RightForeArm"], float), np.asarray(Lc["RightHand"], float)
    out.append(G.ring_band(tree, el, wr, 0.8, 0.92, 0.0015, 0.0055, "src-wristband-R", sides=20, rows=4))
    out.append(G.ring_band(tree, el, wr, 0.74, 0.765, 0.0012, 0.0028, "src-cord-R", sides=16, rows=3))
    # Knuckle domes: a lobed brass bar over the four knuckles' backs.
    for side in ("L", "R"):
        ks = [np.asarray(J[f"CC_Base_{side}_{f}1"], float) for f in ("Index", "Mid", "Ring", "Pinky")]
        pts = []
        for k in ks:
            loc, _ = G.cast(tree, k + np.array([0, 0, 0.08]), (0, 0, -1), 0.16)
            pts.append(np.asarray(loc) + np.array([0, 0, 0.0055]) if loc is not None else k + np.array([0, 0, 0.02]))
        pts = np.array(pts)
        ends = [pts[0] + (pts[0] - pts[1]) * 0.45, pts[-1] + (pts[-1] - pts[-2]) * 0.45]
        path = G.resample(G.catmull([ends[0]] + list(pts) + [ends[1]], 60), 0.0032)
        L = np.linalg.norm(np.diff(path, axis=0), axis=1).sum()
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]) / L
        # four domes: the radius peaks at each knuckle
        kpos = [np.argmin(np.linalg.norm(path - p, axis=1)) for p in pts]
        r = np.full(len(path), 0.0032)
        for kp in kpos:
            d = np.abs(np.arange(len(path)) - kp) * L / len(path)
            r = np.maximum(r, 0.0062 * np.clip(1 - (d / 0.0085) ** 2, 0, 1) ** 0.5)
        r[[0, -1]] = 0.002
        out.append(G.tube(path, r, f"src-knuckles-{side}", sides=8, normals=np.repeat([[0, 0, 1.0]], len(path), 0), flat=0.75))
        keep_off(out[-1], [skin], 0.0015, reach=0.02, iters=1)
    return out
