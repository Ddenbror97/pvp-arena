"""
Neon Maverick, the finishing pass (owner, 2026-12-02: "this skin is sloppy / incorrect built
with holes in it. please audit and re build to look completed").

build_skin.py fits the downloaded hoodie (an open zip hoodie) and the stylized.py parts onto the
rigs; this pass takes its GLB (a fresh build, or the last one in git: README.md) and rebuilds
what read as unfinished, on each rig's bind pose:

- the hoodie: one closed, clean shell (the download is an open zip hoodie: a recessed panel
  behind the zip, a torn neckline, open armhole seams, pocket slits). The torso, both sleeves
  and a collar are built as closed solids from the fitted cloth's outermost surface (each
  cross-section its convex hull), united by a voxel remesh, thinned, and cut clean at the neck,
  at the rolled sleeves and at the waist. A ribbed hem band sits over the trousers just above
  the belt there (the long hem let the baggy trousers poke through it); the trousers stop
  inside the band;
- the PvP marks (chest, back) and the shoulder chevrons printed into the hoodie's own texture
  (they were patches floating 4 mm off it, and stretched apart from the sleeve when it bent);
- rolled cuffs: a closed roll round the clean sleeve end that tightens onto the forearm (no
  view into the sleeve); the cuff and the sleeve's last 5 cm on the forearm's weights;
- the hood, down: a smooth roll round the back of the neck on the new neckline, its ends
  tucked into the hoodie; the drawstrings out of the neckline;
- the wristbands closed onto the wrist (they were open tubes); the fingerless gloves painted on
  the hands (the separate decimated shells showed as jagged shards), the hands' skin matched to
  the forearms, the hands trimmed under the bands;
- the trousers' split seams (both inseams, the crotch) zipped and filled; the forearms' ragged
  tops swept up into the cuffs;
- the chest rig refitted to the new hoodie's torso (its band had been measured a quarter turn
  round), its pouches rounded, on the hoodie's weights; the thigh holster hung from the belt on
  a strap, its body rounded, a pistol grip in it, its leg straps on the thigh.

The head, sunglasses, headset, forearms, trousers, sneakers and knee pads are kept as built;
everything else is made here. It runs on build_skin.py's output (a finished file is refused:
the hoodie would be remeshed twice).

  python neon_finish.py -- <in.glb> <out.glb>        (SKIN_TRIS=1: the triangles by part)
"""
import json
import math
import os
import sys

import bpy  # (before bmesh: the module needs it loaded)
import bmesh
import numpy as np
from mathutils import Vector
from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import premium as PM
import skinlib as S
import skintex as T
import stylized as ST

HERE = S.HERE
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
SKIN = "neon_maverick"
CFG = json.load(open(os.path.join(HERE, "skins.json")))[SKIN]
FIN = CFG.get("finish", {})
BASE = {"police": "police-swat.glb", "terrorist": "terrorist-fighter.glb"}
ROLES = ("police", "terrorist")


def fin(key, default):
    return FIN.get(key, default)


# ---- reading the built GLB ----------------------------------------------------------------


def face_uv_centres(me):
    uv = me.uv_layers.active.data
    a = np.empty(len(uv) * 2)
    uv.foreach_get("uv", a)
    a = a.reshape(-1, 2)
    ls = np.empty(len(me.polygons), int)
    lt = np.empty(len(me.polygons), int)
    me.polygons.foreach_get("loop_start", ls)
    me.polygons.foreach_get("loop_total", lt)
    return np.array([a[s:s + t].mean(0) for s, t in zip(ls, lt)])


def in_box(c, box):
    u0, v0, u1, v1 = box
    return (c[:, 0] >= u0) & (c[:, 0] <= u1) & (c[:, 1] >= v0) & (c[:, 1] <= v1)


def classify(me, role):
    """Each face's part, from where its UVs sit in the atlas (the cells of skins.json, the gear
    cell's bands and the decal cell's quarters, the hoodie cell's strip of cuffs and hood)."""
    c = face_uv_centres(me)
    cells = {k: tuple(v) for k, v in CFG["cells"].items()}
    cls = np.full(len(c), "", dtype=object)
    for k, box in cells.items():
        cls[(cls == "") & in_box(c, box)] = k
    sh = cells["shirt"]
    strip = (cls == "shirt") & in_box(c, ST.sub(sh, (0.0, 0.895, 1.0, 1.0)))
    cls[strip] = "hoodie-strip"
    for k, band in ST.GEAR_BANDS.items():
        cls[(cls == "gear") & in_box(c, ST.sub(cells["gear"], band))] = f"gear-{k}"
    for k, q in ST.DECALS.items():
        cls[(cls == "decals") & in_box(c, ST.sub(cells["decals"], q))] = f"decal-{k}"
    return cls


def atlas_from(outfit):
    """The built atlas back as arrays (sRGB colour, raw normal and metal/rough)."""
    atlas = T.Atlas(SKIN, CFG)
    for n in outfit.data.materials[0].node_tree.nodes:
        if n.type != "TEX_IMAGE" or not n.image:
            continue
        im = n.image
        key = next((k for k in ("color", "normal", "mr") if im.name.startswith(k)), None)
        if key is None:
            continue
        w, h = im.size
        a = np.empty(w * h * 4, np.float32)
        im.pixels.foreach_get(a)
        a = np.flipud(a.reshape(h, w, 4)[..., :3]).copy()
        want = getattr(atlas, key).shape[0]
        if w != want:
            a = T.resize(a, (want, want))
        setattr(atlas, key, a)
    return atlas


def bake_world_one(o):
    mw = o.matrix_world.copy()
    o.parent = None
    o.data.transform(mw)
    o.matrix_world.identity()


def clear_custom_normals(o):
    me = o.data
    if me.has_custom_normals:
        bpy.context.view_layer.objects.active = o
        for x in bpy.context.view_layer.objects:
            x.select_set(x is o)
        bpy.ops.mesh.customdata_custom_splitnormals_clear()


def part(outfit, mask, name, rig, weld=True):
    o = outfit.copy()
    o.data = outfit.data.copy()
    o.name = name
    o.data.name = name
    PM.link(o)
    for m in list(o.modifiers):
        o.modifiers.remove(m)
    PM.keep_faces(o, mask)
    clear_custom_normals(o)
    if weld:  # (the file splits vertices at UV seams; one surface again, the seams kept in the UVs)
        PM.weld(o, 1e-6)
    o.modifiers.new("Armature", "ARMATURE").object = rig
    return o


def components_of(o):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.verts.ensure_lookup_table()
    comp = np.full(len(bm.verts), -1)
    c = 0
    for v in bm.verts:
        if comp[v.index] >= 0:
            continue
        stack = [v]
        comp[v.index] = c
        while stack:
            x = stack.pop()
            for e in x.link_edges:
                y = e.other_vert(x)
                if comp[y.index] < 0:
                    comp[y.index] = c
                    stack.append(y)
        c += 1
    bm.free()
    return comp


def load():
    """The built file's outfits, split into parts on the game's own rigs (the base characters'
    skeletons, as build_skin.py builds on), and its atlas."""
    S.reset()
    built = S.import_gltf(IN)
    for o in built:
        if o.type == "ARMATURE":
            o.name = "built-" + o.name
    atlas = None
    roles = {}
    for role in ROLES:
        base = S.import_gltf(os.path.join(REPO, "public", "fps", "models", BASE[role]))
        rig = next(o for o in base if o.type == "ARMATURE")
        meshes = [o for o in base if o.type == "MESH"]
        body = max(meshes, key=lambda o: len(o.data.polygons))
        others = [o for o in meshes if o is not body]
        outfit = bpy.data.objects[f"{role}-outfit"]
        bake_world_one(outfit)
        if atlas is None:
            atlas = atlas_from(outfit)
        cls = classify(outfit.data, role)
        J = S.bone_heads(rig)
        g = lambda k: (cls == k)
        p = {
            "kept": part(outfit, g(f"kept-{role}"), f"{role}-kept", rig),
            "head": part(outfit, g("head"), f"{role}-toonhead", rig),
            "glasses": part(outfit, g("gear-lens"), f"{role}-glasses", rig),
            "headset": part(outfit, g("headset"), f"{role}-headset", rig),
            "arms": part(outfit, g("arms"), f"{role}-arms", rig),
            "hoodie": part(outfit, g("shirt"), f"{role}-hoodie-built", rig),
            "trousers": part(outfit, g("trousers"), f"{role}-trousers", rig),
            "boots": part(outfit, g("boots"), f"{role}-boots", rig),
            "knee": part(outfit, g("decal-knee"), f"{role}-kneepads", rig),
        }
        roles[role] = {"rig": rig, "body": body, "others": others, "parts": p, "J": J}
        bpy.data.objects.remove(outfit)
    for o in list(bpy.data.objects):
        if o.name.startswith("built-") or o.name.endswith("-outfit"):
            bpy.data.objects.remove(o)
    return roles, atlas


# ---- helpers -------------------------------------------------------------------------------


def select_only(o):
    for x in bpy.context.view_layer.objects:
        x.select_set(x is o)
    bpy.context.view_layer.objects.active = o


def apply_mod(o, m):
    select_only(o)
    bpy.ops.object.modifier_apply(modifier=m.name)


def join(objs, name):
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    o.data.name = name
    return o


def mesh_copy(o, name):
    c = o.copy()
    c.data = o.data.copy()
    c.name = name
    for m in list(c.modifiers):
        c.modifiers.remove(m)
    for g in list(c.vertex_groups):
        c.vertex_groups.remove(g)
    return PM.link(c)


def face_centres(o):
    return np.array([p.center[:] for p in o.data.polygons])


def face_normals(o):
    return np.array([p.normal[:] for p in o.data.polygons])


def nearest_on_polyline(p, pts):
    best, bd = None, 1e9
    for a, b in zip(pts[:-1], pts[1:]):
        ab = b - a
        t = float(np.clip((p - a) @ ab / max(ab @ ab, 1e-12), 0, 1))
        q = a + ab * t
        d = float(np.linalg.norm(p - q))
        if d < bd:
            best, bd = q, d
    return best


def triangulate(o):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


def smooth_ring(r, it=2):
    for _ in range(it):
        r = (np.roll(r, 1) + 2 * r + np.roll(r, -1)) / 4
    return r


# ---- the hoodie ----------------------------------------------------------------------------


def convex_hull(P):
    """2D convex hull (counter-clockwise), Andrew's monotone chain."""
    P = sorted(map(tuple, P))
    if len(P) < 3:
        return np.array(P)

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    lo, hi = [], []
    for p in P:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], p) <= 0:
            lo.pop()
        lo.append(p)
    for p in reversed(P):
        while len(hi) >= 2 and cross(hi[-2], hi[-1], p) <= 0:
            hi.pop()
        hi.append(p)
    return np.array(lo[:-1] + hi[:-1])


def hull_radii(r, dirs):
    """Radii (per direction, from the origin) of the convex hull of the points r·dir: a
    cross-section with its dents (the open zip's recess, a slit) bridged over."""
    ok = ~np.isnan(r)
    if ok.sum() < 3:
        return r
    H = convex_hull(dirs[ok] * r[ok, None])
    out = np.empty(len(dirs))
    for k, d in enumerate(dirs):
        best = 0.0
        for a, b in zip(H, np.roll(H, -1, axis=0)):
            e = b - a
            den = d[0] * (-e[1]) - d[1] * (-e[0])
            if abs(den) < 1e-12:
                continue
            t = (a[0] * (-e[1]) - a[1] * (-e[0])) / den
            s = (d[0] * a[1] - d[1] * a[0]) / den
            if t > 0 and -1e-9 <= s <= 1 + 1e-9:
                best = max(best, t)
        out[k] = best if best > 0 else np.nanmax(r)
    return out


def fill_nan_circular(r):
    ok = ~np.isnan(r)
    if ok.all() or ok.sum() < 2:
        return r
    n = len(r)
    k = np.arange(n)
    return np.interp(k, np.concatenate([k[ok] - n, k[ok], k[ok] + n]), np.tile(r[ok], 3))


def tube_solid(name, rings):
    """A closed tube from rings (n, seg, 3): its two ends capped."""
    bm = bmesh.new()
    n, seg = rings.shape[:2]
    V = [[bm.verts.new(rings[i, k]) for k in range(seg)] for i in range(n)]
    for i in range(n - 1):
        for k in range(seg):
            k2 = (k + 1) % seg
            bm.faces.new((V[i][k], V[i][k2], V[i + 1][k2], V[i + 1][k]))
    for i, rev in ((0, True), (n - 1, False)):
        c = bm.verts.new(rings[i].mean(0))
        for k in range(seg):
            k2 = (k + 1) % seg
            f = (V[i][k], V[i][k2], c)
            bm.faces.new(f[::-1] if rev else f)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return PM.link(bpy.data.objects.new(name, me))


def dist_polyline(p, pts):
    q = nearest_on_polyline(p, pts)
    return float(np.linalg.norm(p - q))


def by_axis(P, J):
    """Each point's part of a top by the nearest body axis: "torso" (the spine) or an arm
    ("Left", "Right": shoulder joint to hand). Geometry, not weights: on the A-posed rig the
    collarbone's weights reach far down the sleeve."""
    spine = [J[k] for k in ("Hips", "Spine", "Spine1", "Spine2", "Neck")]
    arms = {s: [J[f"{s}Arm"], J[f"{s}ForeArm"], J[f"{s}Hand"]] for s in ("Left", "Right")}
    out = []
    for p in P:
        ds = dist_polyline(p, spine)
        da = {s: dist_polyline(p, pts) for s, pts in arms.items()}
        s = min(da, key=da.get)
        out.append(s if da[s] < ds else "torso")
    return np.array(out)


def chain_faces(old, J):
    """The fitted hoodie's faces by the body axis they wrap: the torso (with the shoulders'
    caps, the first quarter of each upper arm) and each sleeve."""
    C = face_centres(old)
    lab = by_axis(C, J)
    for side in ("Left", "Right"):
        a, b = J[f"{side}Arm"], J[f"{side}ForeArm"]
        t = (C - a) @ (b - a) / ((b - a) @ (b - a))
        lab[(lab == side) & (t < fin("cap", 0.25))] = "torso"
    return {k: list(np.nonzero(lab == k)[0]) for k in ("torso", "Left", "Right")}


def torso_mask(o, J):
    """`o`'s faces that are not sleeve: a sleeve face lies within `sleeve_reach` of its arm's
    axis, past the shoulder's cap (nearest-axis alone took the A-posed back for sleeve: the
    hanging upper arm is nearer to it than the spine is)."""
    C = face_centres(o)
    arm = np.zeros(len(C), bool)
    reach = fin("sleeve_reach", 0.09)
    for side in ("Left", "Right"):
        a, b, c = J[f"{side}Arm"], J[f"{side}ForeArm"], J[f"{side}Hand"]
        for p0, p1, t0 in ((a, b, fin("cap", 0.25)), (b, c, -1.0)):
            e = p1 - p0
            t = (C - p0) @ e / (e @ e)
            q = p0 + np.clip(t, 0, 1)[:, None] * e
            d = np.linalg.norm(C - q, axis=1)
            arm |= (d < reach) & (t > t0) & (t <= 1.05)
    return ~arm


def torso_bvh(o, J):
    """A BVH of `o`'s torso only (its sleeves left out: on the A-posed rig they hang beside the
    waist and the chest rig's band, and rays there met them)."""
    return sub_bvh(o, list(np.nonzero(torso_mask(o, J))[0]))


def sub_bvh(o, faces):
    c = mesh_copy(o, "tmp-sub")
    keep = np.zeros(len(c.data.polygons), bool)
    keep[faces] = True
    PM.keep_faces(c, keep)
    tree, _ = S.bvh_of([c])
    bpy.data.objects.remove(c)
    return tree


def torso_solid(role, old, faces, J):
    """The hoodie's body as a closed solid, from the fitted cloth's outermost surface: below the
    chest, rings round the spine's vertical line (each the convex hull of the cloth there: the
    open zip's recess bridged); above, the shoulders and collar as seen from the upper chest
    (every direction up and out, one hit each), so the shoulders slope and round off."""
    tree = sub_bvh(old, faces)
    seg = 64
    th = np.linspace(0, 2 * math.pi, seg, endpoint=False)
    dirs = np.stack([np.sin(th), -np.cos(th)], 1)  # 0: the front (−y), +pi/2: the left (+x)
    sp = np.array([J[k] for k in ("Hips", "Spine", "Spine1", "Spine2", "Neck")])
    z0 = J["Hips"][2] + fin("hem_above_hips", 0.06) - 0.05
    zs_ = J["Spine2"][2]
    zs = np.linspace(z0, zs_ + 0.06, 22)
    rings = []
    for z in zs:
        yc = float(np.interp(z, sp[:, 2], sp[:, 1]))
        r = np.full(seg, np.nan)
        for k, d in enumerate(dirs):
            hit = tree.ray_cast(Vector((d[0] * 0.5, yc + d[1] * 0.5, z)), Vector((-d[0], -d[1], 0)), 0.5)
            if hit[0] is not None:
                r[k] = 0.5 - hit[3]
        rings.append((yc, z, hull_radii(fill_nan_circular(r), dirs)))
    A = np.array([a for _, _, a in rings])
    for _ in range(fin("torso_smooth", 3)):
        A[1:-1] = 0.5 * A[1:-1] + 0.25 * (A[:-2] + A[2:])
        A = 0.5 * A + 0.25 * (np.roll(A, 1, 1) + np.roll(A, -1, 1))
    lower = tube_solid(f"{role}-torso-low", np.array(
        [np.stack([dirs[:, 0] * a, yc + dirs[:, 1] * a, np.full(seg, z)], 1) for (yc, z, _), a in zip(rings, A)]))
    # The shoulders and the collar, from the upper chest's centre.
    c = np.array([0.0, float(np.interp(zs_, sp[:, 2], sp[:, 1])), zs_])
    els = np.radians(np.linspace(-25, 88, 30))
    G = np.full((len(els), seg), np.nan)
    for i, e in enumerate(els):
        for k, d in enumerate(dirs):
            v = np.array([d[0] * math.cos(e), d[1] * math.cos(e), math.sin(e)])
            hit = tree.ray_cast(Vector(c + v * 0.5), Vector(-v), 0.5)
            if hit[0] is not None:
                G[i, k] = 0.5 - hit[3]
    for i in range(len(els)):  # each row: its open zip bridged (the hull of its plan)
        if (~np.isnan(G[i])).sum() >= seg // 3:
            ce = math.cos(els[i])
            G[i] = hull_radii(fill_nan_circular(G[i]) * ce, dirs) / ce
    for k in range(seg):  # the neck's hole and the armholes: from around them
        ok = ~np.isnan(G[:, k])
        G[:, k] = np.interp(np.arange(len(els)), np.nonzero(ok)[0], G[ok, k]) if ok.any() else np.nanmean(G)
    for _ in range(fin("shoulder_smooth", 3)):
        G[1:-1] = 0.5 * G[1:-1] + 0.25 * (G[:-2] + G[2:])
        G = 0.5 * G + 0.25 * (np.roll(G, 1, 1) + np.roll(G, -1, 1))
    # Below the top of the rings, never wider than the rings there (no shelf over the chest).
    zr = np.array([z for _, z, _ in rings])
    for i, e in enumerate(els):
        for k, d in enumerate(dirs):
            z = c[2] + G[i, k] * math.sin(e)
            if z < zr[-1]:
                lim = float(np.interp(z, zr, A[:, k]))
                G[i, k] = min(G[i, k], lim / max(math.cos(e), 1e-3))
    up = np.array([[c + np.array([d[0] * math.cos(e), d[1] * math.cos(e), math.sin(e)]) * G[i, k]
                    for k, d in enumerate(dirs)] for i, e in enumerate(els)])
    upper = tube_solid(f"{role}-torso-up", up)
    return join([lower, upper], f"{role}-torso-solid")


def sleeve_solid(role, side, old, faces, J, cut):
    """One sleeve as a closed tube along the arm (from inside the shoulder to past the roll):
    each ring the convex hull of the fitted sleeve round the arm's axis."""
    tree = sub_bvh(old, faces)
    a0 = J[f"{side}Shoulder"] * 0.4 + J[f"{side}Arm"] * 0.6
    pts = [a0, J[f"{side}Arm"], J[f"{side}ForeArm"], cut]
    L = np.concatenate([[0], np.cumsum([np.linalg.norm(b - a) for a, b in zip(pts[:-1], pts[1:])])])
    n, seg = 30, 40
    th = np.linspace(0, 2 * math.pi, seg, endpoint=False)
    ss = np.linspace(0, L[-1], n)
    C = np.array([np.array([np.interp(s, L, [p[i] for p in pts]) for i in range(3)]) for s in ss])
    # the axis smoothed through the elbow (a kinked line folds the rings onto each other)
    for _ in range(6):
        C[1:-1] = 0.5 * C[1:-1] + 0.25 * (C[:-2] + C[2:])
    T_ = np.gradient(C, axis=0)
    T_ /= np.linalg.norm(T_, axis=1)[:, None]
    up = np.array([0, 0, 1.0])
    x1 = up - T_[0] * (up @ T_[0])
    x1 /= np.linalg.norm(x1)
    frames = []
    for i in range(n):  # parallel transport: no twist
        x1 = x1 - T_[i] * (x1 @ T_[i])
        x1 /= np.linalg.norm(x1)
        frames.append((x1.copy(), np.cross(T_[i], x1)))
    R = np.full((n, seg), np.nan)
    for i in range(n):
        for k in range(seg):
            d = frames[i][0] * math.cos(th[k]) + frames[i][1] * math.sin(th[k])
            hit = tree.ray_cast(Vector(C[i] + d * 0.25), Vector(-d), 0.25)
            if hit[0] is not None:
                R[i, k] = 0.25 - hit[3]
    dirs = np.stack([np.cos(th), np.sin(th)], 1)
    # (only rings the cloth goes all round: the fitted sleeve's own end was cut ragged, and a
    # ring with half its rays past that end came out dented on the missing side)
    good = [i for i in range(n) if (~np.isnan(R[i])).sum() >= 0.85 * seg]
    A = np.full((n, seg), np.nan)
    for i in good:
        A[i] = hull_radii(R[i], dirs)
    for k in range(seg):  # rings without cloth (inside the shoulder): from their neighbours
        ok = ~np.isnan(A[:, k])
        A[:, k] = np.interp(np.arange(n), np.nonzero(ok)[0], A[ok, k])
    for _ in range(fin("sleeve_smooth", 3)):
        A[1:-1] = 0.5 * A[1:-1] + 0.25 * (A[:-2] + A[2:])
        A = 0.5 * A + 0.25 * (np.roll(A, 1, 1) + np.roll(A, -1, 1))
    rings = np.array([[C[i] + (frames[i][0] * math.cos(th[k]) + frames[i][1] * math.sin(th[k])) * A[i, k]
                       for k in range(seg)] for i in range(n)])
    return tube_solid(f"{role}-sleeve-{side}", rings)


def rebuild_hoodie(role, R):
    """The hoodie as one clean closed shell: the torso and both sleeves as solids (from the
    fitted cloth), united by a voxel remesh, then cut open at the waist, the neck and the
    rolled sleeves."""
    J = R["J"]
    old = R["parts"]["hoodie"]
    faces = chain_faces(old, J)
    cuts = {}
    solids = [torso_solid(role, old, faces["torso"], J)]
    for side in ("Left", "Right"):
        b, c = J[f"{side}ForeArm"], J[f"{side}Hand"]
        u = (c - b) / np.linalg.norm(c - b)
        cut = b + (c - b) * CFG.get("roll_at", 0.32)
        cuts[side] = (cut, u)
        solids.append(sleeve_solid(role, side, old, faces[side], J, cut + u * 0.03))
    solids.append(collar_solid(role, R))
    o = join(solids, f"{role}-hoodie")
    o.data.remesh_voxel_size = fin("voxel", 0.006)
    o.data.remesh_voxel_adaptivity = 0.0
    select_only(o)
    bpy.ops.object.voxel_remesh()
    m = o.modifiers.new("smooth", "SMOOTH")  # the voxels' steps and the solids' seams
    m.factor, m.iterations = 0.6, fin("shell_smooth", 12)
    apply_mod(o, m)
    print(f"  shell: {len(o.data.polygons)} faces")
    # Thinned first, then opened (a cut made before the thinning came out sawtoothed): the
    # waist (the hem band covers it), the rolled sleeves, the neck.
    triangulate(o)
    PM.decimate(o, fin("hoodie_faces", 3700))
    PM.clean(o)
    zh = J["Hips"][2] + fin("hem_above_hips", 0.06)
    cut_plane(o, (0, 0, zh), (0, 0, -1.0))
    for side, (cut, u) in cuts.items():
        b = J[f"{side}ForeArm"]
        cut_plane(o, cut, u, lambda c, b=b, u=u: np.linalg.norm(np.cross(c - b, u)) < 0.15)
    neck_opening(o, R)
    PM.smooth_boundary(o, iters=4, factor=0.5)
    print(f"  hoodie: {len(o.data.polygons)} faces")
    R["cuts"] = cuts
    return o


def cut_plane(o, co, no, where=None):
    """Cut along a plane and drop the faces on its normal's side (only those `where` allows)."""
    co, no = np.asarray(co, float), np.asarray(no, float)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=Vector(co),
                           plane_no=Vector(no), dist=1e-6)
    bm.faces.ensure_lookup_table()
    dead = []
    for f in bm.faces:
        c = np.array(f.calc_center_median())
        if (c - co) @ no > 0 and (where is None or where(c)):
            dead.append(f)
    bmesh.ops.delete(bm, geom=dead, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


def neck_ring(R):
    """Round the head's neck just under the jaw: its centre and its radius per angle (64, from
    the front, toward +x), measured on the cartoon head's own neck."""
    J = R["J"]
    head = R["parts"]["head"]
    P = S.verts(head)
    z = J["Neck"][2] - 0.005
    band = P[np.abs(P[:, 2] - z) < 0.012]
    c = np.array([band[:, 0].mean(), band[:, 1].mean(), z]) if len(band) > 8 else np.array([J["Neck"][0], J["Neck"][1], z])
    tree, _ = S.bvh_of([head])
    th = np.linspace(0, 2 * math.pi, 64, endpoint=False)
    r = np.full(64, np.nan)
    for k, t in enumerate(th):
        d = np.array([math.sin(t), -math.cos(t), 0.0])
        hit = tree.ray_cast(Vector(c + d * 0.2), Vector(-d), 0.2)
        if hit[0] is not None:
            r[k] = 0.2 - hit[3]
    r = smooth_ring(fill_nan_circular(r), 3)
    return c, th, r


def collar_solid(role, R):
    """A collar round the neck, from inside the chest to the neckline (higher at the nape), so
    the hoodie rises round the neck instead of stopping flat at the shoulders."""
    J = R["J"]
    c, th, r = neck_ring(R)
    rc = r + fin("collar_gap", 0.006) + 0.004
    zf = J["Neck"][2] + fin("neck_front", -0.008)
    zb = J["Neck"][2] + fin("neck_back", 0.026)
    ztop = zf + (zb - zf) * (1 - np.cos(th)) / 2
    z0 = J["Spine2"][2] + 0.04
    rings = []
    for t in np.linspace(0, 1, 8):
        z = z0 + (ztop - z0) * t
        rings.append(np.stack([c[0] + np.sin(th) * rc, c[1] - np.cos(th) * rc, z], 1))
    R["neck"] = (c, th, r, ztop)
    return tube_solid(f"{role}-collar", np.array(rings))


def neck_opening(o, R):
    """The neck's hole: everything round the neck inside the collar's wall, above the chest."""
    c, th, r, _ = R["neck"]
    rc = r + fin("collar_gap", 0.006)
    z0 = R["J"]["Spine2"][2] + 0.06
    bm = bmesh.new()
    bm.from_mesh(o.data)
    dead = []
    for f in bm.faces:
        p = np.array(f.calc_center_median())
        if p[2] < z0:
            continue
        a = math.atan2(p[0] - c[0], -(p[1] - c[1])) % (2 * math.pi)
        if math.hypot(p[0] - c[0], p[1] - c[1]) < np.interp(a, np.append(th, 2 * math.pi), np.append(rc, rc[0])):
            dead.append(f)
    bmesh.ops.delete(bm, geom=dead, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


# ---- the trousers' seams, the forearms' tops ----------------------------------------------


def boundary_loops(bm):
    """The mesh's open boundaries, each as its list of edges."""
    edges = [e for e in bm.edges if e.is_boundary]
    adj = {}
    for e in edges:
        for v in e.verts:
            adj.setdefault(v, []).append(e)
    seen, out = set(), []
    for e0 in edges:
        if e0 in seen:
            continue
        comp, stack = [], [e0]
        seen.add(e0)
        while stack:
            e = stack.pop()
            comp.append(e)
            for v in e.verts:
                for e2 in adj[v]:
                    if e2 not in seen:
                        seen.add(e2)
                        stack.append(e2)
        out.append(comp)
    return out


def close_trouser_seams(R):
    """The Gorka trousers came apart along their seams (the inside of each leg, the crotch
    front and back, above the ankles): slits that opened when the legs moved. Their edges are
    zipped where they nearly meet and what is left is filled; only the waist (inside the hem
    band) and the two hems (inside the sneakers) stay open."""
    J = R["J"]
    pants = R["parts"]["trousers"]
    zh = J["Hips"][2] + fin("hem_above_hips", 0.06)
    boot_top = max(float(S.verts(b)[:, 2].max()) for b in [R["parts"]["boots"]])

    def seams(bm):
        out = []
        for loop in boundary_loops(bm):
            P = np.array([v.co[:] for e in loop for v in e.verts])
            if P[:, 2].min() > zh - 0.035:  # the waist
                continue
            if P[:, 2].max() < boot_top + 0.01 and sum(e.calc_length() for e in loop) > 0.3:  # a hem
                continue
            out.append(loop)
        return out

    bm = bmesh.new()
    bm.from_mesh(pants.data)
    before = len(seams(bm))
    vs = list({v for loop in seams(bm) for e in loop for v in e.verts})
    bmesh.ops.remove_doubles(bm, verts=vs, dist=fin("seam_zip", 0.012))
    left = seams(bm)
    uvl = bm.loops.layers.uv.active
    filled = 0
    for loop in left:
        res = bmesh.ops.holes_fill(bm, edges=loop, sides=0)
        new = res["faces"]
        if not new:
            continue
        tri = bmesh.ops.triangulate(bm, faces=new)["faces"]
        for f in tri:
            # one texel's colour (the two sides of a seam sit in different UV islands)
            uv0 = None
            for l in f.loops:
                for l2 in l.vert.link_loops:
                    if l2.face not in tri:
                        uv0 = l2[uvl].uv.copy()
                        break
                if uv0 is not None:
                    break
            for l in f.loops:
                l[uvl].uv = uv0 if uv0 is not None else l[uvl].uv
            f.smooth = True
        filled += len(tri)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(pants.data)
    bm.free()
    pants.data.update()
    print(f"  trousers: {before} open seams, {len(left)} left after zipping, {filled} faces filled")


def close_forearm_tops(R):
    """The bare forearms' tops (inside the rolled cuffs) were cut ragged, a tooth reaching out
    past the cuff on the underside: each top edge is swept up into the cuff to a clean ring."""
    arms = R["parts"]["arms"]
    bm = bmesh.new()
    bm.from_mesh(arms.data)
    deform = bm.verts.layers.deform.active
    uvl = bm.loops.layers.uv.active
    made = 0
    for side, (cut, u) in R["cuts"].items():
        top = None
        for loop in boundary_loops(bm):
            P = np.array([v.co[:] for e in loop for v in e.verts])
            s = (P - cut) @ u
            if s.mean() < 0.06 and np.linalg.norm(P.mean(0) - cut) < 0.12:
                top = loop
        if top is None:
            continue
        to = fin("arm_top_to", -0.032)
        new = {}
        for e in top:
            for v in e.verts:
                if v in new:
                    continue
                p = np.array(v.co)
                sp = (p - cut) @ u
                q = p + u * (to - sp)
                nv = bm.verts.new(q)
                if deform is not None:
                    for k, w in v[deform].items():
                        nv[deform][k] = w
                new[v] = nv
        for e in top:
            a, b = e.verts
            f_old = e.link_faces[0]
            # keep the old face's winding: the new quad runs the edge the other way round
            la = next(l for l in f_old.loops if l.vert == a)
            if la.link_loop_next.vert == b:
                quad = (b, a, new[a], new[b])
            else:
                quad = (a, b, new[b], new[a])
            try:
                f = bm.faces.new(quad)
            except ValueError:
                continue
            uva = la[uvl].uv.copy()
            lb = next(l for l in f_old.loops if l.vert == b)
            uvb = lb[uvl].uv.copy()
            for l in f.loops:
                l[uvl].uv = uva if l.vert in (a, new[a]) else uvb
            f.smooth = True
            made += 1
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges[:], dist=1e-5)
    bm.to_mesh(arms.data)
    bm.free()
    arms.data.update()
    print(f"  forearm tops swept into the cuffs: {made} faces")


# ---- the waist: the trousers under the hoodie, the hem band --------------------------------


def spine_centre(J, z):
    sp = np.array([J[k] for k in ("Hips", "Spine", "Spine1", "Spine2", "Neck")])
    return np.array([0.0, float(np.interp(z, sp[:, 2], sp[:, 1])), z])


def ring_radii(tree, centre, seg=64, reach=0.4):
    th = np.linspace(0, 2 * math.pi, seg, endpoint=False)
    r = np.full(seg, np.nan)
    for k, t in enumerate(th):
        d = np.array([math.sin(t), -math.cos(t), 0.0])
        hit = tree.ray_cast(Vector(centre + d * reach), Vector(-d), reach)
        if hit[0] is not None:
            r[k] = reach - hit[3]
    return fill_nan_circular(r)


def fit_waist(R, hoodie):
    """The trousers' top drawn in under the hoodie's waist (the Gorka's baggy waist stood out of
    it) and cut off inside the hem band; returns the band's heights."""
    J = R["J"]
    pants = R["parts"]["trousers"]
    zh = J["Hips"][2] + fin("hem_above_hips", 0.06)
    tree_h = torso_bvh(hoodie, J)
    rh = smooth_ring(ring_radii(tree_h, spine_centre(J, zh + 0.012)), 2)
    th = np.linspace(0, 2 * math.pi, len(rh), endpoint=False)
    P = S.verts(pants)
    z_lo = J["Hips"][2] - fin("waist_blend", 0.07)
    moved = np.zeros(len(P), bool)
    for i, p in enumerate(P):
        if p[2] < z_lo:
            continue
        c = spine_centre(J, p[2])
        dx, dy = p[0] - c[0], p[1] - c[1]
        rho = math.hypot(dx, dy)
        a = math.atan2(dx, -dy) % (2 * math.pi)
        lim = float(np.interp(a, np.append(th, 2 * math.pi), np.append(rh, rh[0]))) - fin("waist_inside", 0.01)
        w = float(np.clip((p[2] - z_lo) / (zh - z_lo), 0, 1))
        w = w * w * (3 - 2 * w)
        if rho > lim:
            k = (lim + (rho - lim) * (1 - w)) / rho
            P[i, 0], P[i, 1] = c[0] + dx * k, c[1] + dy * k
            moved[i] = True
    S.set_verts(pants, S.relax(pants, P, iters=1, factor=0.3, mask=moved))
    # Inside the band only a lip of the trousers stays (none shows above it).
    z_top = zh + fin("band_height", 0.05) * 0.5
    PM.delete_verts(pants, S.verts(pants)[:, 2] > z_top)
    print(f"  waist: trousers drawn in under the hoodie ({int(moved.sum())} vertices), cut at {z_top:.3f}")
    return zh


def hem_band(role, R, hoodie, zh):
    """The hoodie's ribbed hem: a closed band (rounded edges) round the waist from just above
    the belt, over the hoodie's cut edge and the trousers' top."""
    J = R["J"]
    pants = R["parts"]["trousers"]
    tree_h = torso_bvh(hoodie, J)
    tree_p, _ = S.bvh_of([pants])
    H = fin("band_height", 0.05)
    th_ = fin("band_thick", 0.009)
    z0, z1 = zh - H * 0.35, zh + H * 0.65
    seg = 40
    rh = smooth_ring(ring_radii(tree_h, spine_centre(J, z1 + 0.01), seg), 2)
    rp = smooth_ring(np.nan_to_num(ring_radii(tree_p, spine_centre(J, (z0 + zh) / 2), seg), nan=0.0), 2)
    ri = np.maximum(rh + 0.002, rp + 0.004)  # the band's inside: over the hoodie's edge and the trousers
    th = np.linspace(0, 2 * math.pi, seg, endpoint=False)
    # the hoodie's last centimetres inside the band (a flare of its edge showed through it)
    P = S.verts(hoodie)
    lab = torso_mask(hoodie, J)
    tor = np.zeros(len(P), bool)
    for f in np.nonzero(lab)[0]:
        tor[list(hoodie.data.polygons[f].vertices)] = True
    for i, p in enumerate(P):
        if not tor[i] or p[2] > z1 + 0.004:
            continue
        cc = spine_centre(J, p[2])
        dx, dy = p[0] - cc[0], p[1] - cc[1]
        rho = math.hypot(dx, dy)
        a = math.atan2(dx, -dy) % (2 * math.pi)
        lim = float(np.interp(a, np.append(th, 2 * math.pi), np.append(ri, ri[0]))) - 0.003
        if rho > lim:
            P[i, 0], P[i, 1] = cc[0] + dx * lim / rho, cc[1] + dy * lim / rho
    S.set_verts(hoodie, P)
    prof = capsule(z0, z1, th_, sides=3, rounds=5)
    G = np.zeros((seg, len(prof), 3))
    UV = np.zeros((seg, len(prof), 2))
    for k, t in enumerate(th):
        d = np.array([math.sin(t), -math.cos(t), 0.0])
        for j, (z, off, _) in enumerate(prof):
            G[k, j] = spine_centre(J, z) + d * (ri[k] + off)
            UV[k, j] = (k / seg, j / len(prof))
    o = closed_grid(f"{role}-hemband", G, UV)
    print(f"  hem band: z {z0:.3f}..{z1:.3f}")
    return o


def capsule(a, b, th, sides=9, rounds=7, fold=0.0):
    """A closed cross-section from `a` to `b` along, `th` thick, its ends round: (along, offset
    out from the inside, 1 outer / 0 edge / -1 inner). `fold`: a dip round the outer middle."""
    prof = []
    for s in np.linspace(a + th / 2, b - th / 2, sides):
        m = (s - a) / (b - a)
        prof.append((s, th * (1 - fold * math.exp(-((m - 0.5) / 0.08) ** 2)), 1))
    for t in np.linspace(0.5 * math.pi, -0.5 * math.pi, rounds)[1:-1]:
        prof.append((b - th / 2 + math.cos(t) * th / 2, th / 2 + math.sin(t) * th / 2, 0))
    for s in np.linspace(b - th / 2, a + th / 2, sides):
        prof.append((s, 0.0, -1))
    for t in np.linspace(-0.5 * math.pi, -1.5 * math.pi, rounds)[1:-1]:
        prof.append((a + th / 2 + math.cos(t) * th / 2, th / 2 + math.sin(t) * th / 2, 0))
    return prof


def closed_grid(name, G, UV=None):
    """A grid closed both ways (a torus): rows along the first axis, rings along the second."""
    A, B = G.shape[:2]
    bm = bmesh.new()
    V = [[bm.verts.new(G[i, j]) for j in range(B)] for i in range(A)]
    faces = []
    for i in range(A):
        for j in range(B):
            i2, j2 = (i + 1) % A, (j + 1) % B
            faces.append((bm.faces.new((V[i][j], V[i2][j], V[i2][j2], V[i][j2])), i, j))
    uvl = bm.loops.layers.uv.new("UVMap")
    for f, i, j in faces:  # u round the rows (0..1), v round the rings (0..1)
        for loop, (ii, jj) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
            loop[uvl].uv = (ii / A, jj / B)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = PM.link(bpy.data.objects.new(name, me))
    for p in o.data.polygons:
        p.use_smooth = True
    return o


# ---- rolled cuffs, the hood ----------------------------------------------------------------


def frame_of(axis):
    up = np.array([0, 0, 1.0]) if abs(axis[2]) < 0.9 else np.array([1.0, 0, 0])
    x1 = up - axis * (up @ axis)
    x1 /= np.linalg.norm(x1)
    return x1, np.cross(axis, x1)


def radii_about(tree, centre, axis, seg, reach=0.15):
    x1, y1 = frame_of(axis)
    r = np.full(seg, np.nan)
    for k in range(seg):
        a = 2 * math.pi * k / seg
        d = x1 * math.cos(a) + y1 * math.sin(a)
        hit = tree.ray_cast(Vector(centre + d * reach), Vector(-d), reach)
        if hit[0] is not None:
            r[k] = reach - hit[3]
    return fill_nan_circular(r)


def taper_sleeve_end(hoodie, R):
    """The sleeve's last few centimetres drawn in toward the forearm (a loose sleeve under a
    rolled cuff stood far off the arm), so the cuff can close onto the arm without a funnel;
    never closer than `sleeve_over_arm` to the forearm at that point along it (the bare
    forearm swells toward the elbow)."""
    J = R["J"]
    arms = R["parts"]["arms"]
    tree_a, _ = S.bvh_of([arms])
    P = S.verts(hoodie)
    L = fin("taper_len", 0.07)
    gap = fin("sleeve_over_arm", 0.012)
    ang = np.linspace(0, 2 * math.pi, 49)
    for side, (cut, u) in R["cuts"].items():
        b = J[f"{side}ForeArm"]
        x1, y1 = frame_of(u)
        ss = np.linspace(-L - 0.02, 0.01, 8)
        RF = np.array([np.nan_to_num(radii_about(tree_a, cut + u * s_, u, 48), nan=0.0) for s_ in ss])
        # (above the forearm's top, inside the sleeve, the rays meet nothing: there the arm's
        # widest further down stands in, so the sleeve is never drawn in onto empty space)
        top = RF.max(0)
        RF = np.where(RF > 0, RF, top[None, :])
        RF = np.array([smooth_ring(r, 1) for r in RF])
        for i, p in enumerate(P):
            s = (p - cut) @ u
            if s < -L or s > 0.01 or np.linalg.norm(np.cross(p - b, u)) > 0.16:
                continue
            q = cut + u * s
            d = p - q
            rho = np.linalg.norm(d)
            a = math.atan2(d @ y1, d @ x1) % (2 * math.pi)
            rf = np.array([np.interp(a, ang, np.append(r, r[0])) for r in RF])
            # the forearm's widest from here to the cut (the sleeve must clear all of it)
            lim = float(np.max(rf[ss >= s - 0.012])) + gap
            w = float(np.clip((s + L) / L, 0, 1)) ** 2
            if lim <= gap:  # no forearm round this side at all
                continue
            if rho > lim:
                P[i] = q + d / rho * (rho - (rho - lim) * w)
            elif rho < lim - gap + 0.004:  # (inside the arm: out to clear it)
                P[i] = q + d / max(rho, 1e-6) * (lim - gap + 0.004)
    S.set_verts(hoodie, P)


def rolled_cuff(role, side, R, hoodie):
    """A rolled-up sleeve: a closed roll of cloth round the sleeve's clean end, from 3 cm up the
    sleeve to 2 cm past it, its inside tightening onto the forearm (nothing to see into), a
    fold round its middle."""
    cut, u = R["cuts"][side]
    x1, y1 = frame_of(u)
    seg = 22
    tree_h, _ = S.bvh_of([hoodie])
    tree_a, _ = S.bvh_of([R["parts"]["arms"]])
    rs = smooth_ring(radii_about(tree_h, cut - u * 0.006, u, seg), 2)
    a_, b_ = -fin("cuff_up", 0.03), fin("cuff_down", 0.02)
    rf = smooth_ring(radii_about(tree_a, cut + u * b_, u, seg), 2)
    th_ = fin("cuff_thick", 0.012)

    def inner(s, k):
        t = float(np.clip(s / b_, 0, 1))
        t = t * t * (3 - 2 * t)
        return (rs[k] + 0.0015) * (1 - t) + (rf[k] + 0.003) * t

    prof = capsule(a_, b_, th_, sides=5, rounds=5, fold=0.22)
    G = np.zeros((seg, len(prof), 3))
    UV = np.zeros((seg, len(prof), 2))
    for k in range(seg):
        a = 2 * math.pi * k / seg
        d = x1 * math.cos(a) + y1 * math.sin(a)
        for j, (s, off, _) in enumerate(prof):
            G[k, j] = cut + u * s + d * (inner(s, k) + off)
            UV[k, j] = (k / seg, j / len(prof))
    return closed_grid(f"{role}-cuff-{side}", G, UV)


def neck_boundary(hoodie, R):
    """The neck hole's edge: per angle round the neck, its radius and height."""
    c, th, _, _ = R["neck"]
    bm = bmesh.new()
    bm.from_mesh(hoodie.data)
    pts = []
    for e in bm.edges:
        if e.is_boundary:
            for v in e.verts:
                p = np.array(v.co)
                if p[2] > R["J"]["Spine2"][2] + 0.05 and math.hypot(p[0] - c[0], p[1] - c[1]) < 0.14:
                    pts.append(p)
    bm.free()
    pts = np.unique(np.round(np.array(pts), 5), axis=0)
    a = np.arctan2(pts[:, 0] - c[0], -(pts[:, 1] - c[1])) % (2 * math.pi)
    rho = np.hypot(pts[:, 0] - c[0], pts[:, 1] - c[1])
    o = np.argsort(a)
    a, rho, z = a[o], rho[o], pts[o, 2]
    ext = lambda v: np.concatenate([v - 2 * math.pi, v, v + 2 * math.pi])
    r = smooth_ring(np.interp(th, ext(a), np.tile(rho, 3)), 3)
    zz = smooth_ring(np.interp(th, ext(a), np.tile(z, 3)), 3)
    return r, zz


def hood_roll(role, R, hoodie):
    """The hood, down: a soft roll round the back and sides of the neck, sitting on the collar's
    edge, fullest at the nape, tapering toward the front where its ends tuck into the hoodie."""
    c, th, _, _ = R["neck"]
    rb, zb = neck_boundary(hoodie, R)
    span = math.radians(fin("hood_span_deg", 140))
    R0 = fin("hood_roll", 0.036)
    n, seg = 28, 12
    G = np.zeros((n, seg, 3))
    UV = np.zeros((n, seg, 2))
    ts = np.linspace(-span, span, n)
    for i, t in enumerate(ts):
        a = (math.pi + t) % (2 * math.pi)  # 0 at the front: the back is pi
        r0 = float(np.interp(a, np.append(th, 2 * math.pi), np.append(rb, rb[0])))
        z0 = float(np.interp(a, np.append(th, 2 * math.pi), np.append(zb, zb[0])))
        f = math.cos(t / span * math.pi / 2)  # 1 at the nape, 0 at the ends
        Rr = 0.006 + (R0 - 0.006) * f ** 0.8
        radial = np.array([math.sin(a), -math.cos(a), 0.0])
        # sits on the collar's edge, out over the shoulders; its ends sink into the cloth
        ctr = np.array([c[0], c[1], 0.0]) + radial * (r0 + Rr * 0.75) + np.array([0, 0, z0 - Rr * (0.15 + 0.5 * (1 - f))])
        for k in range(seg):
            ph = 2 * math.pi * k / seg
            G[i, k] = ctr + radial * math.cos(ph) * Rr * 1.1 + np.array([0, 0, 1.0]) * math.sin(ph) * Rr * 0.85
            UV[i, k] = (k / seg, i / (n - 1))
    o = PM.grid_object(f"{role}-hoodroll", G, UV, wrap=True)
    # closed ends (they are inside the cloth, but a closed roll never shows a hole)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=seg)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(o.data)
    bm.free()
    for p in o.data.polygons:
        p.use_smooth = True
    return o


# ---- weights -------------------------------------------------------------------------------

TOP_EXCLUDE = ("UpLeg", "Leg", "Foot", "Toe", "Head", "Eye", "Jaw")


def restrict_weights(o, allowed):
    """Fold weights of bones outside `allowed` into their nearest allowed ancestor; at most 4,
    normalised (build_skin.restrict_weights)."""
    rig = o.modifiers["Armature"].object

    def up(n):
        b = rig.data.bones.get(n)
        while b and b.name not in allowed:
            b = b.parent
        return b.name if b else "Hips"

    for g in list(o.vertex_groups):
        if g.name in allowed:
            continue
        t = up(g.name)
        tg = o.vertex_groups.get(t) or o.vertex_groups.new(name=t)
        for v in o.data.vertices:
            for e in v.groups:
                if e.group == g.index and e.weight > 0:
                    tg.add([v.index], e.weight, "ADD")
        o.vertex_groups.remove(g)
    select_only(o)
    bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
    bpy.ops.object.mode_set(mode="OBJECT")


def follow(o, src, rig, allowed, smooth=1):
    for m in list(o.modifiers):
        o.modifiers.remove(m)
    S.transfer_weights(o, src, rig, smooth=smooth)
    restrict_weights(o, set(allowed) & set(rig.data.bones.keys()))


def top_bones(rig):
    return {b.name for b in rig.data.bones if not any(k in b.name for k in TOP_EXCLUDE)}


# ---- the pass ------------------------------------------------------------------------------


def weights_of(o):
    names = {g.index: g.name for g in o.vertex_groups}
    return [{names[e.group]: e.weight for e in v.groups if e.weight > 0} for v in o.data.vertices]


def set_weights(o, W):
    for g in list(o.vertex_groups):
        o.vertex_groups.remove(g)
    groups = {}
    for i, w in enumerate(W):
        tot = sum(w.values()) or 1.0
        for b, x in sorted(w.items(), key=lambda kv: -kv[1])[:4]:
            g = groups.get(b) or o.vertex_groups.new(name=b)
            groups[b] = g
            g.add([i], x / tot, "REPLACE")


def sleeve_ends_on_forearms(hoodie, R):
    """The sleeve's last 5 cm take on the bare forearm's weights (blended in): the rolled cuff
    and the arm inside it follow the forearm alone, and with the sleeve's end on the upper
    arm's blend too the arm tore through the cuff when the elbow bent."""
    rig = R["rig"]
    tmp = mesh_copy(hoodie, "tmp-forearm-weights")
    S.transfer_weights(tmp, R["parts"]["arms"], rig, smooth=1)
    Wf = weights_of(tmp)
    bpy.data.objects.remove(tmp)
    W = weights_of(hoodie)
    P = S.verts(hoodie)
    L = fin("sleeve_end_blend", 0.06)
    n = 0
    for side, (cut, u) in R["cuts"].items():
        b = R["J"][f"{side}ForeArm"]
        for i, p in enumerate(P):
            sp = (p - cut) @ u
            if sp < -L or np.linalg.norm(np.cross(p - b, u)) > 0.16:
                continue
            t = float(np.clip((sp + L) / (L - 0.012), 0, 1))
            t = t * t * (3 - 2 * t)
            keys = set(W[i]) | set(Wf[i])
            W[i] = {k: (1 - t) * W[i].get(k, 0.0) + t * Wf[i].get(k, 0.0) for k in keys}
            n += 1
    set_weights(hoodie, W)
    print(f"  sleeve ends on the forearms' weights: {n} vertices")


def finish_hoodie(role, R):
    """The hoodie, its hem band, rolled cuffs and hood, weighted; the trousers fitted under it."""
    rig = R["rig"]
    hoodie = rebuild_hoodie(role, R)
    close_trouser_seams(R)
    close_forearm_tops(R)
    zh = fit_waist(R, hoodie)
    taper_sleeve_end(hoodie, R)
    p = R["parts"]
    tree, _ = S.bvh_of([p["head"], p["arms"], p["kept"]])
    P, moved = S.push_out(S.verts(hoodie), tree, 0.005, reach=0.04)
    S.set_verts(hoodie, S.relax(hoodie, P, iters=1, factor=0.3, mask=moved))
    P, moved2 = S.push_out(S.verts(hoodie), tree, 0.004, reach=0.04)  # (what the relax pulled back)
    S.set_verts(hoodie, P)
    print(f"  hoodie off the head, arms and hands: {int(moved.sum())} + {int(moved2.sum())} vertices")
    band = hem_band(role, R, hoodie, zh)
    cuffs = [rolled_cuff(role, side, R, hoodie) for side in ("Left", "Right")]
    roll = hood_roll(role, R, hoodie)
    hoodie.modifiers.clear()
    follow(hoodie, p["hoodie"], rig, top_bones(rig), smooth=2)
    sleeve_ends_on_forearms(hoodie, R)
    for x in [roll, band]:
        follow(x, hoodie, rig, top_bones(rig), smooth=1)
    for x in cuffs:  # on the forearm's own weights: the cuff, the sleeve's end and the arm in it
        follow(x, p["arms"], rig, top_bones(rig), smooth=1)  # move as one when the elbow bends
    for q in hoodie.data.polygons:
        q.use_smooth = True
    R["new"] = {"hoodie": hoodie, "band": band, "cuffs": cuffs, "roll": roll}
    return R["new"]


# ---- wristbands, gloves --------------------------------------------------------------------


def wristband(role, side, R):
    """A sweatband over the wrist, closed (rounded edges, its inside on the forearm's end and the
    hand), where the bare forearm meets the hand."""
    J = R["J"]
    b, c = J[f"{side}ForeArm"], J[f"{side}Hand"]
    u = (c - b) / np.linalg.norm(c - b)
    x1, y1 = frame_of(u)
    seg = 16
    tree_a, _ = S.bvh_of([R["parts"]["arms"]])
    tree_k, _ = S.bvh_of([R["parts"]["kept"]])
    a_, b_ = -fin("wrist_up", 0.036), fin("wrist_down", 0.006)
    th_ = fin("wrist_thick", 0.006)
    ss = np.linspace(a_, b_, 6)
    rr = []
    for s in ss:
        ra = radii_about(tree_a, c + u * s, u, seg, reach=0.1)
        rk = radii_about(tree_k, c + u * s, u, seg, reach=0.1)
        r = np.fmax(np.nan_to_num(ra, nan=0.0), np.nan_to_num(rk, nan=0.0))
        rr.append(r)
    rr = np.array(rr)
    # the band is straight-sided: the widest along it, round each angle
    ri = smooth_ring(rr.max(0), 2) + 0.0015
    prof = capsule(a_, b_, th_, sides=3, rounds=4)
    G = np.zeros((seg, len(prof), 3))
    for k in range(seg):
        a = 2 * math.pi * k / seg
        d = x1 * math.cos(a) + y1 * math.sin(a)
        for j, (s, off, _) in enumerate(prof):
            G[k, j] = c + u * s + d * (ri[k] + off)
    o = closed_grid(f"{role}-wrist-{side}", G)
    return o


def trim_hands(R):
    """The kept hands end under the wristband: the base hands run up the wrist into the forearm
    (the Terrorist's far up it), and poked out through the bare forearm as black shards."""
    J = R["J"]
    kept = R["parts"]["kept"]
    P = S.verts(kept)
    dead = np.zeros(len(P), bool)
    for side in ("Left", "Right"):
        b, c = J[f"{side}ForeArm"], J[f"{side}Hand"]
        u = (c - b) / np.linalg.norm(c - b)
        s = (P - c) @ u
        near = np.linalg.norm(np.cross(P - c, u), axis=1) < 0.1
        dead |= near & (s < -fin("hand_trim", 0.016)) & (s > -0.4)
    # loose bits (a strap of the Terrorist's glove, hanging round the wrist as a black loop)
    comp = components_of(kept)
    dead |= np.bincount(comp)[comp] < fin("hand_bits", 40)
    PM.delete_verts(kept, dead)
    # what is left of the wrist (a glove's flared cuff on the Terrorist) inside the forearm's
    # width, so the wristband closes over it
    tree_a, _ = S.bvh_of([R["parts"]["arms"]])
    P = S.verts(kept)
    for side in ("Left", "Right"):
        b, c = J[f"{side}ForeArm"], J[f"{side}Hand"]
        u = (c - b) / np.linalg.norm(c - b)
        x1, y1 = frame_of(u)
        ra = radii_about(tree_a, c - u * 0.024, u, 32, reach=0.1)
        if ra is None or np.isnan(ra).all():
            continue
        ra = smooth_ring(np.nan_to_num(ra, nan=np.nanmax(ra)), 1)
        for i, p in enumerate(P):
            sp = (p - c) @ u
            if sp < -0.03 or sp > 0.014 or np.linalg.norm(np.cross(p - c, u)) > 0.1:
                continue
            q = c + u * sp
            d = p - q
            rho = np.linalg.norm(d)
            a = math.atan2(d @ y1, d @ x1) % (2 * math.pi)
            lim = float(np.interp(a, np.linspace(0, 2 * math.pi, 33), np.append(ra, ra[0]))) + 0.003
            w = float(np.clip((0.014 - sp) / 0.014, 0, 1))
            if rho > lim:
                P[i] = q + d / rho * (rho - (rho - lim) * w)
    S.set_verts(kept, P)
    print(f"  hands trimmed at the wrist: {int(dead.sum())} vertices")


GLOVED = ("Hand", "fix wrist") + tuple(ST.FINGER_BASE)


def glove_factor(o):
    """Per vertex: how much of it the fingerless glove covers (its weights on the hand and the
    fingers' first bones)."""
    names = {g.index: g.name for g in o.vertex_groups}

    def gloved(n):
        if any(k in n for k in ST.FINGER_BASE):
            return True
        return ("Hand" in n and not any(f in n for f in ("Index", "Middle", "Ring", "Pinky", "Thumb"))) or "fix wrist" in n

    g = np.zeros(len(o.data.vertices))
    for v in o.data.vertices:
        g[v.index] = sum(e.weight for e in v.groups if gloved(names[e.group]))
    return g


def raster(o, values, size):
    """Rasterise `o`'s faces in its UV space at `size`²: (mask, interpolated per-vertex values)."""
    me = o.data
    uv = me.uv_layers.active.data
    mask = np.zeros((size, size), bool)
    val = np.zeros((size, size), np.float32)
    for p in me.polygons:
        li = list(p.loop_indices)
        for t in range(1, len(li) - 1):
            tri = [li[0], li[t], li[t + 1]]
            Q = np.array([[uv[l].uv[0] * size, (1 - uv[l].uv[1]) * size] for l in tri])
            V = np.array([values[me.loops[l].vertex_index] for l in tri])
            x0, y0 = np.floor(Q.min(0)).astype(int) - 1
            x1, y1 = np.ceil(Q.max(0)).astype(int) + 1
            x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, size), min(y1, size)
            if x1 <= x0 or y1 <= y0:
                continue
            ys, xs = np.mgrid[y0:y1, x0:x1].astype(np.float32) + 0.5
            (ax, ay), (bx, by), (cx, cy) = Q
            den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
            if abs(den) < 1e-9:
                continue
            w0 = ((by - cy) * (xs - cx) + (cx - bx) * (ys - cy)) / den
            w1 = ((cy - ay) * (xs - cx) + (ax - cx) * (ys - cy)) / den
            w2 = 1 - w0 - w1
            ins = (w0 >= -0.02) & (w1 >= -0.02) & (w2 >= -0.02)
            sub = mask[y0:y1, x0:x1]
            vv = val[y0:y1, x0:x1]
            vv[ins] = (w0 * V[0] + w1 * V[1] + w2 * V[2])[ins]
            sub[ins] = True
    return mask, val


def box_blur(a, r):
    """A (2r+1)² box blur (twice is near a Gaussian), edges clamped."""
    for ax in (0, 1):
        p = np.pad(a, [(r + 1, r) if k == ax else (0, 0) for k in range(2)], mode="edge")
        c = np.cumsum(p, axis=ax)
        a = (np.take(c, range(2 * r + 1, c.shape[ax]), axis=ax) - np.take(c, range(0, c.shape[ax] - 2 * r - 1), axis=ax)) / (2 * r + 1)
    return a


def dilate(mask, val, px=3):
    for _ in range(px):
        m2 = mask.copy()
        v2 = val.copy()
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            sm = np.roll(mask, (dy, dx), (0, 1))
            sv = np.roll(val, (dy, dx), (0, 1))
            take = sm & ~m2
            v2[take] = sv[take]
            m2 |= sm
        mask, val = m2, v2
    return mask, val


def paint_hands(atlas, role, R):
    """The kept hands repainted in place: fingerless black gloves (palm, back, the fingers'
    first joints; the separate decimated shells showed as jagged shards), the skin in the
    forearms' own tone (it was a recoloured glove texture, paler than the arms)."""
    kept = R["parts"]["kept"]
    g = glove_factor(kept)
    n = atlas.color.shape[0]
    mask, gv = raster(kept, g, n)
    mask, gv = dilate(mask, gv, 3)
    # the glove's edge smooth (the weights change across whole triangles: a ragged line)
    blur = lambda a: box_blur(box_blur(a.astype(np.float32), 3), 3)
    gv = np.where(mask, blur(gv * mask) / np.maximum(blur(mask.astype(np.float32)), 1e-3), gv)
    col = atlas.color
    # the forearms' skin: the middle of their baked cell
    x0, y0, x1, y1 = atlas.rect("arms", n)
    arm = col[y0:y1, x0:x1].reshape(-1, 3)
    L_arm = T.lum(arm)
    skin = np.median(arm[(L_arm > np.percentile(L_arm, 30)) & (L_arm < np.percentile(L_arm, 90))], axis=0)
    L = T.lum(col)
    Lm = float(np.median(L[mask])) if mask.any() else 0.5
    detail = np.clip((L / max(Lm, 1e-3)) ** 0.6, 0.82, 1.12)
    rng = np.random.default_rng(21 if role == "police" else 22)
    noise = T.resize(rng.random((n // 16, n // 16)).astype(np.float32), (n, n))
    pal = CFG["palette"]
    leather = T.hexrgb(pal["black"]) * 1.05
    glove = leather[None, None, :] * (0.85 + 0.3 * noise[..., None]) * detail[..., None]
    hem = (np.abs(gv - 0.5) < 0.08)[..., None]  # a stitched edge where the glove ends
    glove = np.where(hem, glove * 0.6 + T.hexrgb("#3A3A46") * 0.4, glove)
    skin_px = skin[None, None, :] * detail[..., None]
    is_glove = (gv > 0.5)[..., None]
    out = np.where(is_glove, glove, skin_px)
    m3 = mask[..., None]
    atlas.color = np.where(m3, np.clip(out, 0, 1), col)
    # roughness: leather a little smoother than skin
    small = T.resize(mask.astype(np.float32), (atlas.mr.shape[0],) * 2) > 0.5
    gsmall = T.resize(gv.astype(np.float32), (atlas.mr.shape[0],) * 2)
    atlas.mr[..., 1] = np.where(small, np.where(gsmall > 0.5, 0.55, 0.6), atlas.mr[..., 1])
    # a hair of thickness where the glove is
    N = PM.vertex_normals(kept)
    S.set_verts(kept, S.verts(kept) + N * (np.clip(g, 0, 1) * fin("glove_over", 0.0012))[:, None])
    print(f"  hands: {int(mask.sum())} texels, skin {np.round(skin, 3)}")


# ---- belt, thigh holster, chest rig ---------------------------------------------------------


def rounded_box(name, centre, x_axis, y_axis, z_axis, size, radius=None, segments=2):
    """A box (as stylized.box) with its edges rounded: pouches and holsters read as sewn
    cloth and moulded plastic, not as cubes."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    Rm = np.stack([x_axis, y_axis, z_axis], 1)
    for v in bm.verts:
        v.co = Vector(centre + Rm @ (np.array(v.co) * np.array(size)))
    r = radius if radius is not None else min(0.006, 0.22 * min(size))
    if min(size) < 0.012 and radius is None:  # snaps, tabs, buckles: too small to see rounded
        r = 0
    if r > 0.0008:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=r, segments=segments, profile=0.5, affect="EDGES",
                        clamp_overlap=True)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.uv_layers.new(name="UVMap")
    o = PM.link(bpy.data.objects.new(name, me))
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def strip(name, path, side_dir, width, thick):
    """A flat strap along `path` (points), `width` across along `side_dir`, `thick` thick."""
    G = np.zeros((len(path), 2, 3))
    UV = np.zeros((len(path), 2, 2))
    for i, p in enumerate(path):
        G[i, 0] = p - side_dir * width / 2
        G[i, 1] = p + side_dir * width / 2
        UV[i] = ((0, i / (len(path) - 1)), (1, i / (len(path) - 1)))
    o = PM.grid_object(name, G, UV)
    PM.recalc_normals(o)
    PM.solidify(o, thick, offset=0.0)
    return o


def belt_and_holster(role, R):
    """The belt and buckle (stylized.belt_and_holster's, on the drawn-in trousers) and a drop-leg
    holster on the right thigh: a rounded holster body 6 mm off the trousers, a pistol grip in
    it, a retention flap, two leg straps round the thigh, a hanger strap down from the belt."""
    J = R["J"]
    rig = R["rig"]
    pants = R["parts"]["trousers"]
    belt, buckle, *old = ST.belt_and_holster(role, rig, pants, CFG)
    for x in old:
        bpy.data.objects.remove(x)
    tree, _ = S.bvh_of([pants])
    a, b = J["RightUpLeg"], J["RightLeg"]
    ax = (b - a) / np.linalg.norm(b - a)  # down the thigh
    out = np.array([-1.0, 0, 0]) - ax * (ax @ np.array([-1.0, 0, 0]))
    out /= np.linalg.norm(out)
    fwd = np.cross(ax, out)
    if fwd[1] > 0:
        fwd = -fwd  # toward the front (−y)
    t = fin("holster_at", 0.3)
    p = a + (b - a) * t
    hit = tree.ray_cast(Vector(p + out * 0.3), Vector(-out), 0.3)
    s0 = np.array(hit[0]) if hit[0] is not None else p + out * 0.08
    T_, W_, H_ = 0.042, 0.075, 0.15
    body_c = s0 + out * (0.006 + T_ / 2) + ax * 0.01
    body = rounded_box(f"{role}-holster", body_c, out, fwd, -ax, (T_, W_, H_), radius=0.009, segments=3)
    top = body_c - ax * H_ / 2
    tilt = math.radians(14)
    g_up = -ax * math.cos(tilt) - fwd * math.sin(tilt)  # the grip leans back
    g_fw = np.cross(g_up, out)
    if g_fw @ fwd < 0:
        g_fw = -g_fw
    grip = rounded_box(f"{role}-grip", top + g_up * 0.03 - fwd * 0.006, out, g_fw, g_up, (0.026, 0.034, 0.07), radius=0.006)
    flap = rounded_box(f"{role}-flap", top - ax * 0.002 + fwd * 0.008, out, fwd, -ax, (T_ + 0.008, W_ * 0.55, 0.016),
                       radius=0.004)
    straps = []
    for tt in (t - 0.02, t + 0.2):
        cc = a + (b - a) * tt
        straps.append(ST.ring(f"{role}-legstrap{tt:.2f}", cc, -ax, ST.radii_round(tree, cc, -ax, 0.004, seg=16, reach=0.2), 0.022, 0.003, seg=16))
    # the hanger: from under the belt, down the hip's side to the holster's top
    zb = J["Hips"][2] + 0.0
    p0 = np.array([s0[0], s0[1], zb])
    hit = tree.ray_cast(Vector(p0 + out * 0.3), Vector(-out), 0.3)
    p0 = np.array(hit[0]) if hit[0] is not None else p0
    path = []
    for k in range(7):
        q = p0 + (top - out * (T_ / 2) - p0) * (k / 6)
        h = tree.ray_cast(Vector(q + out * 0.3), Vector(-out), 0.3)
        path.append((np.array(h[0]) if h[0] is not None else q) + out * 0.005)
    hanger = strip(f"{role}-hanger", np.array(path), fwd, 0.032, 0.004)
    zt, zl = p0[2], top[2]
    PM.weight_to(hanger, rig, lambda q: {"Hips": float(np.clip((q[2] - zl) / max(zt - zl, 1e-3), 0, 1)),
                                         "RightUpLeg": 1 - float(np.clip((q[2] - zl) / max(zt - zl, 1e-3), 0, 1)) + 1e-4})
    for x in (body, grip, flap):
        PM.weight_to(x, rig, lambda q: {"RightUpLeg": 1.0})
    for x in straps:
        follow(x, pants, rig, {"RightUpLeg"})
    follow(belt, pants, rig, {"Hips", "Spine", "LeftUpLeg", "RightUpLeg"})
    PM.planar_uv(buckle)
    PM.weight_to(buckle, rig, lambda q: {"Hips": 1.0})
    return {"black": [belt, body, flap, hanger] + straps, "grip": [grip], "metal": [buckle]}


def chest_rig(role, R, hoodie):
    """stylized.chest_rig on the new hoodie, its pouches, flaps and buckles rounded."""
    keep = ST.box
    ST.box = lambda name, centre, xa, ya, za, size: rounded_box(name, centre, xa, ya, za, size, segments=1)
    # fitted to the torso alone (the A-posed rig's sleeves hang beside the band's height: its
    # rays met them and the band stood out behind the back)
    torso = mesh_copy(hoodie, f"{role}-torso-only")
    PM.keep_faces(torso, torso_mask(hoodie, R["J"]))
    try:
        rig_o, hw = ST.chest_rig(role, R["rig"], torso, CFG)
    finally:
        ST.box = keep
        bpy.data.objects.remove(torso)
    # (the straps' smoothed path cut into the hoodie over the shoulders' curve)
    tree, _ = S.bvh_of([hoodie])
    for x in (rig_o, hw):
        P, moved = S.push_out(S.verts(x), tree, fin("rig_over", 0.005), reach=0.03)
        S.set_verts(x, P)
    # The hoodie's own weights, shoulders and all: on torso bones alone the straps stayed put
    # while the shoulders under them moved with the arms, and cut into them.
    follow(rig_o, hoodie, R["rig"], top_bones(R["rig"]))
    follow(hw, hoodie, R["rig"], top_bones(R["rig"]))
    for p in rig_o.data.polygons:
        p.use_smooth = True
    return rig_o, hw


def drawstrings(role, R, hoodie):
    cords = ST.drawstrings(role, R["rig"], hoodie, CFG)
    for c in cords:
        follow(c, hoodie, R["rig"], {"Spine1", "Spine2", "Neck"})
    return cords


# ---- the hoodie's look: fabric, the printed marks ---------------------------------------------


def rgba_image(name, im):
    """A PIL RGBA picture as a Blender image (saved under build/, sRGB)."""
    d = os.path.join(HERE, "build", SKIN)
    os.makedirs(d, exist_ok=True)
    p = os.path.join(d, f"{name}.png")
    im.save(p)
    img = bpy.data.images.load(p, check_existing=False)
    img.name = name
    return img


def chevron_picture(w=512, h=420):
    """Two bold chevrons (the concept's sleeves): white over bright purple."""
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    for k, col in enumerate(((241, 239, 247, 255), (166, 77, 255, 255))):
        yy = h * (0.08 + 0.4 * k)
        d.polygon([(0, yy), (w * 0.5, yy + h * 0.24), (w, yy), (w, yy + h * 0.24),
                   (w * 0.5, yy + h * 0.48), (0, yy + h * 0.24)], fill=col)
    return im


def decal_specs(R):
    """Where each mark prints (rest pose): centre, its picture's right and up, the direction it
    faces, its size (m)."""
    J = R["J"]
    mark = ST.pvp_mark(mono=True)
    asp = mark.width / mark.height
    out = []
    w = fin("chest_mark_w", 0.11)
    out.append(("chest", mark, np.array([0.0, J["Spine2"][1], J["Neck"][2] - CFG.get("chest_mark_below", 0.21)]),
                np.array([0, -1.0, 0]), np.array([0, 0, 1.0]), w, w / asp))
    w = fin("back_mark_w", 0.15)
    out.append(("back", mark, np.array([0.0, J["Spine2"][1], J["Neck"][2] - CFG.get("back_mark_below", 0.25)]),
                np.array([0, 1.0, 0]), np.array([0, 0, 1.0]), w, w / asp))
    chev = chevron_picture()
    for side in ("Left", "Right"):
        a_, b_ = J[f"{side}Arm"], J[f"{side}ForeArm"]
        d = (b_ - a_) / np.linalg.norm(b_ - a_)
        n = np.array([-d[2], 0.0, d[0]]) if side == "Left" else np.array([d[2], 0.0, -d[0]])
        out.append((f"chevron-{side}", chev, a_ + (b_ - a_) * 0.38, n, -d, *ST.PATCH["chevron"]))
    return out


def vec_node(nt, op, a, b=None):
    n = nt.nodes.new("ShaderNodeVectorMath")
    n.operation = op
    for i, x in enumerate((a, b)):
        if x is None:
            continue
        if isinstance(x, (tuple, list, np.ndarray)):
            n.inputs[i].default_value = tuple(float(v) for v in x)
        else:
            nt.links.new(x, n.inputs[i])
    return n


def decal_mix(nt, base, img, C, N, U, w, h):
    """`img` projected along N onto the cloth facing N (planar, from the rest pose), mixed over
    `base` by its alpha."""
    Rt = np.cross(U, N)  # the picture's right, seen from outside
    tc = PM.node(nt, "ShaderNodeTexCoord")
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    rel = vec_node(nt, "SUBTRACT", tc.outputs["Object"], C)
    du = vec_node(nt, "DOT_PRODUCT", rel.outputs["Vector"], Rt)
    dv = vec_node(nt, "DOT_PRODUCT", rel.outputs["Vector"], U)
    dn = vec_node(nt, "DOT_PRODUCT", rel.outputs["Vector"], N)
    u = PM.math_node(nt, "ADD", PM.math_node(nt, "DIVIDE", du.outputs["Value"], w, clamp=False), 0.5, clamp=False)
    v = PM.math_node(nt, "ADD", PM.math_node(nt, "DIVIDE", dv.outputs["Value"], h, clamp=False), 0.5, clamp=False)
    xyz = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(u, xyz.inputs[0])
    nt.links.new(v, xyz.inputs[1])
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.extension = "CLIP"
    tex.interpolation = "Cubic"
    nt.links.new(xyz.outputs["Vector"], tex.inputs["Vector"])
    face = vec_node(nt, "DOT_PRODUCT", geo.outputs["Normal"], N)
    facing = PM.math_node(nt, "MULTIPLY", PM.math_node(nt, "SUBTRACT", face.outputs["Value"], 0.2), 4.0)  # clamped 0..1
    front = PM.math_node(nt, "GREATER_THAN", dn.outputs["Value"], 0.0)
    m = PM.math_node(nt, "MULTIPLY", PM.math_node(nt, "MULTIPLY", tex.outputs["Alpha"], facing), front)
    return PM.mix(nt, base, tex.outputs["Color"], m)


def hoodie_look(R, decals):
    pal = CFG["palette"]
    imgs = [(rgba_image(f"decal-{name}", im), C, N, U, w, h) for name, im, C, N, U, w, h in decals]

    def build(nt):
        s = ST.fabric_shader(nt, CFG, pal["purple"], pal["purple_dark"])
        col = s["color"]
        for img, C, N, U, w, h in imgs:
            col = decal_mix(nt, col, img, C, N, U, w, h)
        s["color"] = col
        return s

    return build


# ---- assembly ------------------------------------------------------------------------------


def gear_uv(o, band):
    ST.uv_into(o, ST.sub(ST.GEAR_BANDS[band], (0.02, 0.15, 0.98, 0.85)))
    T.set_uv(o, T.to_cell("gear"))


def finish_role(role, R, atlas):
    print(f"[{role}]")
    rig = R["rig"]
    p = R["parts"]
    new = finish_hoodie(role, R)
    hoodie, band, cuffs, roll = new["hoodie"], new["band"], new["cuffs"], new["roll"]
    cords = drawstrings(role, R, hoodie)
    trim_hands(R)
    wrists = [wristband(role, side, R) for side in ("Left", "Right")]
    for wb, side in zip(wrists, ("Left", "Right")):
        follow(wb, R["body"], rig, {f"{side}ForeArm", f"{side}Hand", f"arm {side.lower()} fix wrist",
                                    f"arm {side.lower()} fix forearm 1"})
    gear = belt_and_holster(role, R)
    crig, hw = chest_rig(role, R, hoodie)
    paint_hands(atlas, role, R)

    # UVs and looks. The hoodie with its cuffs and hood: one bake per rig (each rig's hoodie is
    # its own shape now) into its own cell, the marks printed in it; the cuffs and the hood in
    # the cell's top strip.
    stretch_unwrap(hoodie, CELL_PX[f"shirt-{role}"])
    ST.uv_into(hoodie, (0.0, 0.0, 1.0, 0.885))
    for i, c in enumerate(cuffs + [roll]):
        ST.uv_into(c, (i / 3 + 0.01, 0.9, (i + 1) / 3 - 0.01, 0.995))
    cloth = join([hoodie] + cuffs + [roll], f"{role}-hoodie")
    bake_into(atlas, cloth, f"shirt-{role}", hoodie_look(R, decal_specs(R)), fin("hoodie_bake", 1024))
    stretch_unwrap(band, CELL_PX[f"rib-{role}"])
    pal = CFG["palette"]
    bake_into(atlas, band, f"rib-{role}", lambda nt: ST.fabric_shader(nt, CFG, pal["purple_dark"], pal["black"], rib=True), 512)
    ST.smart_uv(crig, 0.008)
    bake_into(atlas, crig, f"vest-{role}", lambda nt: ST.fabric_shader(nt, CFG, pal["webbing"], pal["black"], knit=300.0), 512)
    for o, band_ in [(x, "black") for x in gear["black"] + gear["grip"]] + [(x, "metal") for x in gear["metal"]] + \
            [(c, "white") for c in cords] + [(w, "purple") for w in wrists] + [(hw, "metal")]:
        gear_uv(o, band_)
    parts = {
        "kept": [p["kept"]],
        "shirt": [cloth],
        "trousers": [p["trousers"]],
        "boots": [p["boots"]],
        "headwear": [],
        "premium": [(x, None) for x in [band, p["head"], p["glasses"], p["headset"], p["arms"], p["knee"]]
                    + cords + wrists + gear["black"] + gear["grip"] + gear["metal"]],
        "vest": [],
        "premium_vest": [(crig, None), (hw, None)],
    }
    return parts


# The finished atlas's own cells for what this pass bakes (u0, v0, u1, v1). Each rig's hoodie
# is its own mesh, so each has a whole cell (the Terrorist's where build_skin put both chest
# rigs); the chest rigs (dark webbing) and the hem bands take quarter cells where the unused
# headwear cell and the rib cell were.
CELLS = {
    "shirt-police": (0.0, 0.75, 0.5, 1.0),
    "shirt-terrorist": (0.0, 0.25, 0.5, 0.5),
    "vest-police": (0.25, 0.0, 0.375, 0.125),
    "vest-terrorist": (0.375, 0.0, 0.5, 0.125),
    "rib-police": (0.25, 0.125, 0.375, 0.25),
    "rib-terrorist": (0.375, 0.125, 0.5, 0.25),
}
CELL_PX = {k: (v[2] - v[0], v[3] - v[1]) for k, v in CELLS.items()}


def stretch_unwrap(o, wh, margin=0.006):
    """Smart-unwrap `o` and pack its islands so that, squeezed into a cell `wh` (its width and
    height, any unit) the texels are square."""
    ST.smart_uv(o, margin)
    k = wh[0] / wh[1]
    if abs(k - 1) < 1e-6:
        return
    uv = o.data.uv_layers.active.data
    a = np.empty(len(uv) * 2)
    uv.foreach_get("uv", a)
    a = a.reshape(-1, 2)
    a[:, 1] *= k
    uv.foreach_set("uv", a.ravel())
    select_only(o)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=False, margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")


def bake_into(atlas, o, cell, shader, size):
    """Bake `o`'s look (its UVs in [0, 1]) and paste it into the atlas cell; its UVs moved there."""
    m = PM.bake(o, shader, size)
    rough = m.get("rough")
    atlas.paste(CELLS[cell], color=m["color"], normal=m.get("normal"),
                rough=rough[..., 0] if rough is not None else None, metal=0.0)
    T.set_uv(o, T.to_cell(CELLS[cell]))


def main():
    global IN
    argv = sys.argv[sys.argv.index("--") + 1:]
    IN, OUT = argv[0], argv[1]
    S.reset()
    probe = S.import_gltf(IN)
    if any(o.get("finish") for o in probe):
        raise SystemExit(f"{IN} is already finished: run this on build_skin.py's output")
    roles, atlas = load()
    built = {}
    for role in ROLES:
        R = roles[role]
        built[role] = (R, finish_role(role, R, atlas))
    for me in list(bpy.data.meshes):  # (the built file's, so the new ones keep their names)
        if me.users == 0:
            bpy.data.meshes.remove(me)
    for m in list(bpy.data.materials):  # (the built file's, so the new one keeps the name)
        if m.name.startswith(f"skin-{SKIN}"):
            m.name = "built-" + m.name
    mat = atlas.material()
    report = {}
    for role, (R, parts) in built.items():
        for k in ("hoodie",):  # the fitted download's hoodie: replaced
            bpy.data.objects.remove(R["parts"][k])
        outfit = T.merge_parts(role, R["rig"], parts, mat)
        outfit["finish"] = 1
        report[role] = T.describe(outfit, R["rig"], R["body"], None)
        print(f"[{role}] outfit: {report[role]}")
    for role, (R, _) in built.items():
        for o in [R["body"]] + R["others"]:
            bpy.data.objects.remove(o)
    T.export(OUT, report, SKIN, CFG)


if __name__ == "__main__":
    main()
