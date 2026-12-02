"""
Mesh building blocks for Sakura Rogue (sakura.py), all in Anna's bind space (metres, z up, facing
-y) before anything is fitted to a rig: closed solids only, so nothing can be seen through.

  iso_cut      cut a surface along the zero line of a field (clean garment edges at any density)
  solid_shell  a surface thickened into a closed shell (rim included)
  remesh       voxel union of overlapping solids into one watertight surface
  patch_solid  a pillow-shaped solid laid on a surface (pockets, pads, pouches, holster)
  ring_band    a closed band round a limb or the waist, hugging what is under it
  ribbon       a closed strap along a path over a surface (harness, straps)
  tube         a closed tapered tube along a path (hair, chains, cords)
"""
import bpy, bmesh, math
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import skinlib as S


def link(o):
    bpy.context.scene.collection.objects.link(o)
    return o


def obj_from(name, P, F, smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(map(float, p)) for p in P], [], [tuple(map(int, f)) for f in F])
    me.update()
    me.uv_layers.new(name="UVMap")
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    return link(bpy.data.objects.new(name, me))


def apply_mod(o, kind, **kw):
    m = o.modifiers.new(kind.lower(), kind)
    for k, v in kw.items():
        setattr(m, k, v)
    bpy.context.view_layer.objects.active = o
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    o.select_set(True)
    bpy.ops.object.modifier_apply(modifier=m.name)
    return o


def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def decimate_to(o, target):
    t = tris(o)
    if t > target:
        apply_mod(o, "DECIMATE", ratio=target / t, use_collapse_triangulate=True)
    return o


def triangulate(o):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


def bvh(objs):
    tree, bm = S.bvh_of(objs if isinstance(objs, (list, tuple)) else [objs])
    return tree


def vertex_normals(o):
    o.data.update()
    n = len(o.data.vertices)
    N = np.empty(n * 3)
    o.data.vertices.foreach_get("normal", N)
    return N.reshape(n, 3)


def duplicate_faces(src, name, keep_face):
    """A new object of the faces of `src` where keep_face[i]; vertex groups and UVs kept."""
    o = src.copy()
    o.data = src.data.copy()
    o.name = name
    o.data.name = name
    link(o)
    for m in list(o.modifiers):
        o.modifiers.remove(m)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep_face[f.index]], context="FACES")
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()
    return o


def delete_faces(o, kill_face):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if kill_face[f.index]], context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


def face_centres(o):
    n = len(o.data.polygons)
    C = np.empty(n * 3)
    o.data.polygons.foreach_get("center", C)
    C = C.reshape(n, 3)
    mw = np.array(o.matrix_world)
    return C @ mw[:3, :3].T + mw[:3, 3]


def iso_cut(o, field, keep="positive"):
    """Split the surface along field == 0 and delete the negative side; `field`: (n,3) -> (n,)."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.verts.ensure_lookup_table()
    P = np.array([v.co[:] for v in bm.verts])
    fv = field(P)
    if keep != "positive":
        fv = -fv
    f = {v: float(fv[i]) for i, v in enumerate(bm.verts)}
    new = set()
    for e in list(bm.edges):
        a, b = e.verts
        fa, fb = f[a], f[b]
        if (fa > 0) == (fb > 0) or fa == fb:
            continue
        t = fa / (fa - fb)
        if t <= 1e-4 or t >= 1 - 1e-4:
            v = a if t <= 1e-4 else b
            f[v] = 0.0
            new.add(v)
            continue
        _, nv = bmesh.utils.edge_split(e, a, t)
        f[nv] = 0.0
        new.add(nv)
    for face in list(bm.faces):
        vs = [v for v in face.verts if v in new]
        if len(vs) == 2:
            a, b = vs
            if any(a in e.verts and b in e.verts for e in face.edges):
                continue
            try:
                bmesh.utils.face_split(face, a, b)
            except Exception:
                pass
    kill = [fc for fc in bm.faces if sum(f[v] for v in fc.verts) / len(fc.verts) < 0
            or (all(abs(f[v]) < 1e-9 for v in fc.verts))]
    bmesh.ops.delete(bm, geom=kill, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()
    return o


def boundary_mask(o):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    m = np.zeros(len(bm.verts), bool)
    for e in bm.edges:
        if e.is_boundary:
            for v in e.verts:
                m[v.index] = True
    bm.free()
    return m


def neighbours(o):
    nbr = [[] for _ in range(len(o.data.vertices))]
    for e in o.data.edges:
        a, b = e.vertices
        nbr[a].append(b)
        nbr[b].append(a)
    return nbr


def smooth(o, iters=4, factor=0.5, mask=None, keep_boundary=True):
    P = S.verts(o)
    nbr = neighbours(o)
    fixed = boundary_mask(o) if keep_boundary else np.zeros(len(P), bool)
    if mask is not None:
        fixed |= ~mask
    idx = [i for i in range(len(P)) if not fixed[i] and nbr[i]]
    for _ in range(iters):
        Q = P.copy()
        for i in idx:
            Q[i] = P[i] * (1 - factor) + P[nbr[i]].mean(0) * factor
        P = Q
    S.set_verts(o, P)


def smooth_boundary(o, iters=6, factor=0.5):
    """Relax boundary loops along themselves (a cut edge's zigzag)."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bnb = {}
    for e in bm.edges:
        if e.is_boundary:
            a, b = e.verts
            bnb.setdefault(a.index, []).append(b.index)
            bnb.setdefault(b.index, []).append(a.index)
    bm.free()
    P = S.verts(o)
    for _ in range(iters):
        Q = P.copy()
        for i, nb in bnb.items():
            if len(nb) == 2:
                Q[i] = P[i] * (1 - factor) + P[nb].mean(0) * factor
        P = Q
    S.set_verts(o, P)


def fill_holes(o):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


def remesh(o, voxel, smooth_iters=0):
    apply_mod(o, "REMESH", mode="VOXEL", voxel_size=voxel, use_smooth_shade=True, adaptivity=0.0)
    if smooth_iters:
        smooth(o, smooth_iters, 0.5, keep_boundary=False)
    return o


def solid_shell(o, thickness, offset=-1.0):
    apply_mod(o, "SOLIDIFY", thickness=thickness, offset=offset, use_rim=True, use_even_offset=True,
              use_quality_normals=True)
    return o


def join(objs, name):
    objs = [o for o in objs if o is not None]
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    out = bpy.context.view_layer.objects.active
    out.name = name
    out.data.name = name
    return out


# ---- surface queries ----------------------------------------------------------------------


def nearest(tree, P, reach=0.5):
    L = np.zeros_like(P)
    N = np.zeros_like(P)
    D = np.full(len(P), np.inf)
    for i, p in enumerate(P):
        loc, nor, _, d = tree.find_nearest(Vector(p), reach)
        if loc is not None:
            L[i], N[i], D[i] = loc, nor, d
    return L, N, D


def cast(tree, origin, direction, reach=2.0):
    loc, nor, _, d = tree.ray_cast(Vector(origin), Vector(direction), reach)
    return (None, None) if loc is None else (np.array(loc), np.array(nor))


def outer_point(tree, axis_point, direction, reach=0.5):
    """The outermost surface point seen from outside along -direction toward axis_point."""
    o = np.asarray(axis_point) + np.asarray(direction) * reach
    loc, nor = cast(tree, o, -np.asarray(direction), reach)
    return loc, nor


def catmull(points, n):
    """n samples along a Catmull-Rom spline through points (with end tangents)."""
    P = np.asarray(points, float)
    P = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
    seg = len(P) - 3
    out = []
    for k in range(n):
        u = k / (n - 1) * seg
        i = min(int(u), seg - 1)
        t = u - i
        p0, p1, p2, p3 = P[i:i + 4]
        out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                          + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    return np.array(out)


def resample(path, step):
    path = np.asarray(path, float)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
    n = max(2, int(math.ceil(d[-1] / step)) + 1)
    s = np.linspace(0, d[-1], n)
    return np.stack([np.interp(s, d, path[:, k]) for k in range(3)], 1)


def dist_to_path(P, path):
    best = np.full(len(P), np.inf)
    for a, b in zip(path[:-1], path[1:]):
        d, _ = S.point_segment_distance(P, a, b)
        best = np.minimum(best, d)
    return best


def frames_along(path, normals):
    """Tangent, normal (from the surface), binormal per sample."""
    T = np.gradient(path, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    N = normals - (normals * T).sum(1, keepdims=True) * T
    N /= np.linalg.norm(N, axis=1, keepdims=True)
    Bn = np.cross(T, N)
    return T, N, Bn


# ---- closed solids --------------------------------------------------------------------------


def loft(rings, name, cap_start=True, cap_end=True, closed_rings=True):
    """Rings (k, m, 3) -> a closed solid (rings joined, ends capped by a fan)."""
    rings = np.asarray(rings, float)
    k, m, _ = rings.shape
    P = list(rings.reshape(-1, 3))
    F = []
    for i in range(k - 1):
        for j in range(m if closed_rings else m - 1):
            a, b = i * m + j, i * m + (j + 1) % m
            c, d = (i + 1) * m + (j + 1) % m, (i + 1) * m + j
            F.append((a, b, c, d))
    if cap_start:
        P.append(rings[0].mean(0))
        c = len(P) - 1
        F += [(c, (j + 1) % m, j) for j in range(m)]
    if cap_end:
        P.append(rings[-1].mean(0))
        c = len(P) - 1
        base = (k - 1) * m
        F += [(c, base + j, base + (j + 1) % m) for j in range(m)]
    o = obj_from(name, P, F)
    # UVs: u round the rings (0..1, the seam column at 1), v along them (0..1).
    loops_uv = []
    nq = (k - 1) * (m if closed_rings else m - 1)
    for fi, poly in enumerate(o.data.polygons):
        if fi < nq:
            i, j = divmod(fi, m if closed_rings else m - 1)
            uvs = [(j / m, i / (k - 1)), ((j + 1) / m, i / (k - 1)), ((j + 1) / m, (i + 1) / (k - 1)), (j / m, (i + 1) / (k - 1))]
        else:
            vv = 0.0 if fi < nq + m else 1.0
            uvs = [(0.5, vv)] * len(poly.loop_indices)
        loops_uv += uvs
    o.data.uv_layers.active.data.foreach_set("uv", np.array(loops_uv, float).ravel())
    recalc_outward(o)
    return o


def recalc_outward(o):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


def tube(path, radius, name, sides=8, flat=1.0, normals=None, twist=0.0, cap=True, lobes=None):
    """A tapered closed tube; radius: scalar or per sample; flat: the cross-section's y/x ratio
    (x across the surface's binormal when normals are given)."""
    path = np.asarray(path, float)
    r = np.broadcast_to(np.asarray(radius, float), (len(path),))
    if normals is None:
        ref = np.array([0, 0, 1.0]) if abs(np.gradient(path, axis=0)[0][2]) < 0.9 else np.array([1.0, 0, 0])
        normals = np.repeat(ref[None], len(path), 0)
    T, N, Bn = frames_along(path, np.asarray(normals, float))
    rings = []
    for i, p in enumerate(path):
        ring = []
        for j in range(sides):
            a = 2 * math.pi * j / sides + twist * i
            rr = r[i] * (1 + (lobes(i, a) if lobes else 0))
            ring.append(p + Bn[i] * math.cos(a) * rr + N[i] * math.sin(a) * rr * flat)
        rings.append(ring)
    return loft(rings, name, cap, cap)


def ribbon(path, normals, width, thickness, name, lift=0.0):
    """A closed strap: a flat box section (width across, thickness out of the surface)."""
    T, N, Bn = frames_along(path, normals)
    w = np.broadcast_to(np.asarray(width, float), (len(path),))
    rings = []
    for i, p in enumerate(path):
        base = p + N[i] * lift
        hw = w[i] / 2
        e = min(0.0015, thickness / 2)
        ring = [base - Bn[i] * hw, base - Bn[i] * (hw - e) + N[i] * thickness, base + Bn[i] * (hw - e) + N[i] * thickness,
                base + Bn[i] * hw]
        rings.append(ring)
    rings = np.array(rings)
    # Box ends: the loft caps with a fan.
    return loft(rings, name)


def ring_band(tree, axis_a, axis_b, t0, t1, off, thickness, name, sides=40, rows=4, ref=None, profile=None):
    """A band round the axis a->b between fractions t0..t1 of it: each point the surface seen
    from outside (radially), lifted by `off`, the band `thickness` thick (closed: inner, outer,
    edges)."""
    a, b = np.asarray(axis_a, float), np.asarray(axis_b, float)
    u = (b - a) / np.linalg.norm(b - a)
    ref = np.asarray(ref if ref is not None else ([0, -1.0, 0] if abs(u[1]) < 0.9 else [1.0, 0, 0]), float)
    e1 = ref - (ref @ u) * u
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(u, e1)
    inner, outer = [], []
    for r in range(rows):
        t = t0 + (t1 - t0) * r / (rows - 1)
        c = a + (b - a) * t
        ri, ro = [], []
        for j in range(sides):
            ang = 2 * math.pi * j / sides
            d = e1 * math.cos(ang) + e2 * math.sin(ang)
            loc, nor = cast(tree, c, d, 0.4)  # from the axis out: its own surface first
            if loc is None:
                loc = c + d * 0.05
            rad = np.linalg.norm((loc - c) - ((loc - c) @ u) * u)
            k = 1.0 if profile is None else profile(r / (rows - 1), ang)
            ri.append(c + ((loc - c) @ u) * u * 0 + d * (rad + off))
            ro.append(c + d * (rad + off + thickness * k))
        inner.append(ri)
        outer.append(ro)
    # Closed band: outer rows forward, then inner rows back.
    rings = np.array(outer + inner[::-1])
    o = loft_closed_band(rings, name)
    smooth(o, 2, 0.3, keep_boundary=False)
    return o


def loft_closed_band(rings, name):
    """Rings forming a closed loop of rows (outer then inner reversed): a torus-like solid."""
    k, m, _ = rings.shape
    P = rings.reshape(-1, 3)
    F = []
    for i in range(k):
        i2 = (i + 1) % k
        for j in range(m):
            F.append((i * m + j, i * m + (j + 1) % m, i2 * m + (j + 1) % m, i2 * m + j))
    o = obj_from(name, P, F)
    # UVs: u round (0..1), v across the rows (outer rows first half, inner second).
    uvs = []
    for i in range(k):
        for j in range(m):
            j2 = j + 1
            uvs += [(j / m, i / k), (j2 / m, i / k), (j2 / m, (i + 1) / k), (j / m, (i + 1) / k)]
    o.data.uv_layers.active.data.foreach_set("uv", np.array(uvs, float).ravel())
    recalc_outward(o)
    return o


def patch_solid(tree, centre, normal, up, w, h, depth, name, n=10, m=12, inset=0.003, round_=4.0,
                bulge=None, lift=0.0):
    """A pillow on a surface: a superelliptic patch (w across, h along `up`) projected onto the
    surface along -normal; its back `inset` inside the surface, its front `depth` out."""
    nrm = np.asarray(normal, float) / np.linalg.norm(normal)
    upv = np.asarray(up, float) - (np.asarray(up, float) @ nrm) * nrm
    upv /= np.linalg.norm(upv)
    side = np.cross(upv, nrm)
    # Grid on the patch: rows along up, columns across; the outline a superellipse.
    U = np.linspace(-1, 1, n)
    V = np.linspace(-1, 1, m)
    G_out = np.zeros((m, n, 3))
    G_in = np.zeros((m, n, 3))
    for i, v in enumerate(V):
        for j, uu in enumerate(U):
            # Squash the square grid into the superellipse.
            r = max(abs(uu), abs(v))
            if r > 0:
                k = (abs(uu) ** round_ + abs(v) ** round_) ** (1 / round_)
                s = r / k
            else:
                s = 1.0
            x, y = uu * s * w / 2, v * s * h / 2
            p = np.asarray(centre) + side * x + upv * y
            loc, nn = cast(tree, p + nrm * 0.15, -nrm, 0.4)
            if loc is None:
                loc, nn = p, nrm
            edge = (abs(uu * s) ** round_ + abs(v * s) ** round_) ** (1 / round_)
            prof = 1 - min(1.0, edge) ** 6 if bulge is None else bulge(uu * s, v * s)
            d = depth * (0.35 + 0.65 * prof)
            G_in[i, j] = loc - nrm * inset + nrm * lift
            G_out[i, j] = loc + nrm * (d + lift)
    # Closed solid: front grid + back grid + walls on the border.
    P = list(G_out.reshape(-1, 3)) + list(G_in.reshape(-1, 3))
    off = m * n
    F = []
    for i in range(m - 1):
        for j in range(n - 1):
            a, b, c, d = i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j
            F.append((a, b, c, d))
            F.append((off + d, off + c, off + b, off + a))
    border = [(0, j) for j in range(n)] + [(i, n - 1) for i in range(1, m)] + \
             [(m - 1, j) for j in range(n - 2, -1, -1)] + [(i, 0) for i in range(m - 2, 0, -1)]
    for k in range(len(border)):
        i0, j0 = border[k]
        i1, j1 = border[(k + 1) % len(border)]
        a, b = i0 * n + j0, i1 * n + j1
        F.append((a, off + a, off + b, b))
    o = obj_from(name, P, F)
    recalc_outward(o)
    return o


def box(centre, x, y, z, size, name, bevel=0.0):
    """A box with axes x, y, z (unit vectors) and size (sx, sy, sz)."""
    c = np.asarray(centre, float)
    ax = [np.asarray(v, float) / np.linalg.norm(v) for v in (x, y, z)]
    P = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            for sz in (-1, 1):
                P.append(c + ax[0] * sx * size[0] / 2 + ax[1] * sy * size[1] / 2 + ax[2] * sz * size[2] / 2)
    F = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    o = obj_from(name, P, F, smooth=False)
    recalc_outward(o)
    if bevel:
        apply_mod(o, "BEVEL", width=bevel, segments=2, limit_method="NONE")
    return o


def torus(centre, axis, R, r, name, seg=24, sides=8, squash=1.0):
    axis = np.asarray(axis, float) / np.linalg.norm(axis)
    ref = np.array([1.0, 0, 0]) if abs(axis[0]) < 0.9 else np.array([0, 1.0, 0])
    e1 = np.cross(axis, ref)
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(axis, e1)
    P, F = [], []
    for i in range(seg):
        a = 2 * math.pi * i / seg
        d = e1 * math.cos(a) + e2 * math.sin(a)
        for j in range(sides):
            b = 2 * math.pi * j / sides
            P.append(np.asarray(centre) + d * (R + r * math.cos(b)) + axis * r * math.sin(b) * squash)
    for i in range(seg):
        for j in range(sides):
            a, b = i * sides + j, i * sides + (j + 1) % sides
            c, d = ((i + 1) % seg) * sides + (j + 1) % sides, ((i + 1) % seg) * sides + j
            F.append((a, b, c, d))
    o = obj_from(name, P, F)
    recalc_outward(o)
    return o


# ---- weights (Anna's bones, in her bind space) ----------------------------------------------


def weights_from(dst, skin, smooth_iters=1, only=None):
    """Anna's skin weights onto `dst` (nearest face, interpolated), limited to 4, normalised."""
    S.transfer_weights(dst, skin, None, smooth=smooth_iters)
    for m in list(dst.modifiers):
        dst.modifiers.remove(m)
    if only is not None:
        restrict(dst, only)


def restrict(o, allowed):
    """Keep only weights in `allowed` (names or a predicate); renormalise (a vertex left with
    none takes the strongest allowed of its neighbours' or the first allowed)."""
    ok = allowed if callable(allowed) else (lambda n: n in allowed)
    names = {g.index: g.name for g in o.vertex_groups}
    for v in o.data.vertices:
        ws = [(g.group, g.weight) for g in v.groups if ok(names[g.group])]
        tot = sum(w for _, w in ws)
        for g in list(v.groups):
            o.vertex_groups[names[g.group]].remove([v.index])
        if tot <= 0:
            continue
        for gi, w in ws:
            o.vertex_groups[names[gi]].add([v.index], w / tot, "REPLACE")
    empty = [v.index for v in o.data.vertices if not any(g.weight > 0 for g in v.groups)]
    if empty:
        filled = np.array([any(g.weight > 0 for g in v.groups) for v in o.data.vertices])
        P = S.verts(o)
        src = np.nonzero(filled)[0]
        if len(src):
            from scipy.spatial import cKDTree
            kd = cKDTree(P[src])
            _, k = kd.query(P[empty])
            for vi, si in zip(empty, src[k]):
                for g in o.data.vertices[int(si)].groups:
                    o.vertex_groups[names[g.group]].add([vi], g.weight, "REPLACE")


def rigid(o, weights):
    """Every vertex the same weights ({bone: w})."""
    for g in list(o.vertex_groups):
        o.vertex_groups.remove(g)
    idx = list(range(len(o.data.vertices)))
    for b, w in weights.items():
        o.vertex_groups.new(name=b).add(idx, w, "REPLACE")


def weights_at(skin_obj, point):
    """The skin's weights at the surface point nearest `point` ({bone: w})."""
    tree = bvh(skin_obj)
    loc, _, fi, _ = tree.find_nearest(Vector(point), 1.0)
    P = S.verts(skin_obj)
    vs = [skin_obj.data.loops[li].vertex_index for li in skin_obj.data.polygons[fi].loop_indices] if fi is not None and fi < len(skin_obj.data.polygons) else []
    if not vs:
        d = np.linalg.norm(P - point, axis=1)
        vs = [int(d.argmin())]
    names = {g.index: g.name for g in skin_obj.vertex_groups}
    acc = {}
    for vi in vs:
        for g in skin_obj.data.vertices[vi].groups:
            acc[names[g.group]] = acc.get(names[g.group], 0) + g.weight
    tot = sum(acc.values())
    top = sorted(acc.items(), key=lambda t: -t[1])[:3]
    s = sum(w for _, w in top)
    return {k: w / s for k, w in top}
