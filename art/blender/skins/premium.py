"""
The premium skins' own parts (Azrael, The Enforcer), built by build_skin.py on the game's
skeletons like every other garment: a fitted skull mask, a hood, a shoulder mantle and a torn
cloak (Azrael); a gunmetal face guard, bare muscular arms with original tattoos and industrial
shoulder plates (The Enforcer).

Each part is a mesh in the rig's bind pose, weighted to the rig's own bones (and, for the cloak,
a few cosmetic bones that hang from them: `cloak_*`, driven by the game, character-cloak.ts),
with UVs in [0, 1] and its own baked maps (colour, normal, roughness/metal), which build_skin
pastes into the skin's atlas cell for the part (skins.json "cells").

The looks are baked from procedural shaders in Cycles (bone, worn fabric, gunmetal, skin), so the
build stays reproducible and every texture is our own.
"""
import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import skinlib as S

HERE = S.HERE
SRC2 = os.path.join(HERE, "sources")


def src(*p):
    return os.path.join(SRC2, *p)


# ---- small mesh helpers --------------------------------------------------------------------


def link(o):
    bpy.context.scene.collection.objects.link(o)
    return o


def grid_object(name, G, UV, keep=None, wrap=False):
    """A quad grid from points G (rows, cols, 3) and UVs (rows, cols, 2); `keep` (rows-1,
    cols-1 or cols when wrapping) drops cells; `wrap` closes each row (last col to first)."""
    R, C = G.shape[:2]
    bm = bmesh.new()
    V = [[bm.verts.new(G[r, c]) for c in range(C)] for r in range(R)]
    cells = []
    ncol = C if wrap else C - 1
    for r in range(R - 1):
        for c in range(ncol):
            if keep is not None and not keep[r, c]:
                continue
            c2 = (c + 1) % C
            f = bm.faces.new((V[r][c], V[r][c2], V[r + 1][c2], V[r + 1][c]))
            cells.append((f, r, c))
    bm.faces.ensure_lookup_table()
    uvl = bm.loops.layers.uv.new("UVMap")
    for f, r, c in cells:
        c2 = c + 1
        corners = [(r, c), (r, c2), (r + 1, c2), (r + 1, c)]
        for loop, (rr, cc) in zip(f.loops, corners):
            if cc < C:
                loop[uvl].uv = tuple(UV[rr, cc])
            else:  # the wrap's last column: one past the end in u
                v = UV[rr, 0][1]
                loop[uvl].uv = (UV[rr, C - 1][0] + (UV[rr, C - 1][0] - UV[rr, C - 2][0]), v)
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context="VERTS")
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return link(bpy.data.objects.new(name, me))


def recalc_normals(o, inside=False):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if inside:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    bm.to_mesh(o.data)
    bm.free()


def vertex_normals(o):
    me = o.data
    N = np.array([o.matrix_world.to_3x3() @ v.normal for v in me.vertices])
    return N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-9)


def with_back(o, gap=0.004):
    """Cloth seen from both sides on a single-sided material: a flipped copy `gap` behind."""
    me = o.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.normal_update()
    dup = bmesh.ops.duplicate(bm, geom=bm.faces[:] + bm.edges[:] + bm.verts[:])
    nv = [e for e in dup["geom"] if isinstance(e, bmesh.types.BMVert)]
    nf = [e for e in dup["geom"] if isinstance(e, bmesh.types.BMFace)]
    for v in nv:
        v.co -= v.normal * gap
    bmesh.ops.reverse_faces(bm, faces=nf)
    bm.to_mesh(me)
    bm.free()
    me.update()


def decimate(o, faces):
    n = len(o.data.polygons)
    if n <= faces:
        return
    m = o.modifiers.new("dec", "DECIMATE")
    m.ratio = faces / n
    m.use_collapse_triangulate = True
    bpy.context.view_layer.objects.active = o
    for x in bpy.context.view_layer.objects:
        x.select_set(x is o)
    bpy.ops.object.modifier_apply(modifier=m.name)


def solidify(o, thickness, offset=-1.0):
    m = o.modifiers.new("sol", "SOLIDIFY")
    m.thickness = thickness
    m.offset = offset
    m.use_rim = True
    m.use_even_offset = False
    m.use_quality_normals = True
    bpy.context.view_layer.objects.active = o
    for x in bpy.context.view_layer.objects:
        x.select_set(x is o)
    bpy.ops.object.modifier_apply(modifier=m.name)


def weight_to(o, rig, weights_fn):
    """Vertex groups from a function of the world position → {bone: weight}."""
    for g in list(o.vertex_groups):
        o.vertex_groups.remove(g)
    P = S.verts(o)
    groups = {}
    for i, p in enumerate(P):
        w = weights_fn(p)
        tot = sum(w.values())
        for b, x in w.items():
            if x <= 0:
                continue
            g = groups.get(b) or o.vertex_groups.new(name=b)
            groups[b] = g
            g.add([i], x / tot, "REPLACE")
    o.modifiers.new("Armature", "ARMATURE").object = rig


def planar_uv(o, axis_u=0, axis_v=2, box=None):
    """UVs from a planar projection (world x/z by default), filling [0, 1]."""
    P = S.verts(o)
    lo, hi = (P.min(0), P.max(0)) if box is None else box
    me = o.data
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    uvl = me.uv_layers.active.data
    for li, loop in enumerate(me.loops):
        p = P[loop.vertex_index]
        uvl[li].uv = ((p[axis_u] - lo[axis_u]) / (hi[axis_u] - lo[axis_u]),
                      (p[axis_v] - lo[axis_v]) / (hi[axis_v] - lo[axis_v]))


def uv_fill(o, margin=0.01):
    """Stretch the used UVs to fill [margin, 1 - margin]."""
    uv = o.data.uv_layers.active.data
    a = np.empty(len(uv) * 2)
    uv.foreach_get("uv", a)
    a = a.reshape(-1, 2)
    lo, hi = a.min(0), a.max(0)
    a = margin + (a - lo) / np.maximum(hi - lo, 1e-6) * (1 - 2 * margin)
    uv.foreach_set("uv", a.ravel())


# ---- baking --------------------------------------------------------------------------------


def bake(o, build_shader, size, kinds=("color", "normal", "rough"), samples=16, margin=8):
    """Bake a procedural material on `o` (its UVs) to images: colour (emission), tangent normal,
    roughness (emission of the roughness value), metal (emission). Returns {kind: float RGB}."""
    if os.environ.get("SKIN_FAST"):  # quick geometry iterations: flat maps
        return {"color": np.full((8, 8, 3), 0.3), "normal": np.full((8, 8, 3), [0.5, 0.5, 1.0]),
                "rough": np.full((8, 8, 3), 0.8)}
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    if not sc.world:
        sc.world = bpy.data.worlds.new("w")
    out = {}
    saved = list(o.data.materials)
    mat = bpy.data.materials.new(f"bake-{o.name}")
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    outn = nt.nodes.new("ShaderNodeOutputMaterial")
    sockets = build_shader(nt)  # {"color": socket, "rough": socket, "metal": socket, "normal": socket}
    img_node = nt.nodes.new("ShaderNodeTexImage")
    o.data.materials.clear()
    o.data.materials.append(mat)
    for p in o.data.polygons:
        p.material_index = 0
    for x in bpy.context.view_layer.objects:
        x.select_set(False)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    for kind in kinds:
        img = bpy.data.images.new(f"{o.name}-{kind}", size, size, float_buffer=True)
        if kind != "color":
            img.colorspace_settings.name = "Non-Color"
        img_node.image = img
        nt.nodes.active = img_node
        for l in list(outn.inputs["Surface"].links):
            nt.links.remove(l)
        if kind == "normal":
            bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
            if sockets.get("normal") is not None:
                nt.links.new(sockets["normal"], bsdf.inputs["Normal"])
            nt.links.new(bsdf.outputs[0], outn.inputs["Surface"])
            sc.cycles.samples = 1
            bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT", margin=margin)
            nt.nodes.remove(bsdf)
        else:
            em = nt.nodes.new("ShaderNodeEmission")
            src_ = sockets.get(kind)
            if src_ is None:
                nt.nodes.remove(em)
                continue
            nt.links.new(src_, em.inputs["Color"])
            nt.links.new(em.outputs[0], outn.inputs["Surface"])
            sc.cycles.samples = samples if kind == "color" else 4
            bpy.ops.object.bake(type="EMIT", margin=margin)
            nt.nodes.remove(em)
        a = np.empty(size * size * 4, np.float32)
        img.pixels.foreach_get(a)
        a = np.flipud(a.reshape(size, size, 4)[..., :3])
        if kind == "color":  # linear → sRGB for the atlas (PNG, sRGB)
            a = np.where(a <= 0.0031308, a * 12.92, 1.055 * np.power(np.clip(a, 0, None), 1 / 2.4) - 0.055)
        out[kind] = np.clip(a, 0, 1)
        bpy.data.images.remove(img)
    o.data.materials.clear()
    for m in saved:
        o.data.materials.append(m)
    bpy.data.materials.remove(mat)
    return out


def node(nt, kind, **inputs):
    n = nt.nodes.new(kind)
    for k, v in inputs.items():
        if k.startswith("_"):
            setattr(n, k[1:], v)
        else:
            n.inputs[k].default_value = v
    return n


def ramp(nt, src_socket, stops):
    r = nt.nodes.new("ShaderNodeValToRGB")
    els = r.color_ramp.elements
    while len(els) > 2:
        els.remove(els[-1])
    for i, (pos, col) in enumerate(stops):
        e = els[i] if i < 2 else els.new(pos)
        e.position = pos
        e.color = (*col, 1) if len(col) == 3 else col
    nt.links.new(src_socket, r.inputs["Fac"])
    return r


def srgb(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def mix(nt, a, b, fac, blend="MIX"):
    m = nt.nodes.new("ShaderNodeMix")
    m.data_type = "RGBA"
    m.blend_type = blend
    nt.links.new(fac, m.inputs["Factor"]) if not isinstance(fac, (int, float)) else None
    if isinstance(fac, (int, float)):
        m.inputs["Factor"].default_value = fac
    for sock, val in ((m.inputs[6], a), (m.inputs[7], b)):
        if isinstance(val, tuple):
            sock.default_value = (*val, 1)
        else:
            nt.links.new(val, sock)
    return m.outputs[2]


def math_node(nt, op, a, b=None, clamp=True):
    m = nt.nodes.new("ShaderNodeMath")
    m.operation = op
    m.use_clamp = clamp
    for sock, val in ((m.inputs[0], a), (m.inputs[1], b)):
        if val is None:
            continue
        if isinstance(val, (int, float)):
            sock.default_value = val
        else:
            nt.links.new(val, sock)
    return m.outputs[0]


# ---- head frame ----------------------------------------------------------------------------


def head_frame(rig, surfaces):
    """Eyes, the face's front and width, the chin, from the rig's joints and the kept head."""
    J = S.bone_heads(rig)
    tree, _ = S.bvh_of(surfaces)
    if "LeftEye" in J:
        eye = (J["LeftEye"] + J["RightEye"]) / 2
        half = abs(J["LeftEye"][0] - J["RightEye"][0]) / 2
    else:  # the Terrorist rig has no eye bones: 42 % up the head, measured on the face below
        eye = J["Head"] + [0, 0, 0.42 * (J["HeadTop_End"][2] - J["Head"][2])]
        half = 0.031
    def front(x, z):
        hit = tree.ray_cast(Vector((x, -1.0, z)), Vector((0, 1, 0)), 2.0)
        return hit[0].y if hit[0] is not None else None
    yf = front(0, eye[2])
    # The Terrorist's eye centres sit 5.5 cm behind the bridge of the nose, as the Police's do.
    if "LeftEye" not in J:
        eye = np.array([0, yf + 0.055, eye[2]])
    # Chin: down the face's centre line until the surface falls back under the jaw.
    chin = eye[2] - 0.12
    nose_y = min(front(0, eye[2] - k * 0.005) or 9 for k in range(4, 12))
    for k in range(40):
        z = eye[2] - 0.06 - k * 0.0025
        y = front(0, z)
        if y is None or y > nose_y + 0.065:
            chin = z + 0.0025
            break
    def side(z, s):
        hit = tree.ray_cast(Vector((s * 1.0, eye[1] - 0.01, z)), Vector((-s, 0, 0)), 2.0)
        return hit[0].x if hit[0] is not None else s * 0.07
    width = side(eye[2] - 0.02, 1) - side(eye[2] - 0.02, -1)
    top = J["HeadTop_End"][2]
    return {"eye": np.array(eye, float), "half": half, "front": yf, "chin": chin, "width": width,
            "top": top, "tree": tree, "J": J}


# ---- Azrael: the skull mask ----------------------------------------------------------------


def skull_mask(role, rig, surfaces, cfg):
    """An original skull-inspired face mask: the front of a skull mesh (PolyOne's pack, CC BY)
    cut to a mask (brow to jaw, open eye sockets), fitted to this face (eyes to the rig's eyes,
    width to the cheeks, jaw to the chin), standing 6 mm off it, 4 mm thick, its bone baked."""
    H = head_frame(rig, surfaces)
    objs = S.import_gltf(src("skull", "scene.gltf"))
    sk = next(o for o in objs if o.name == cfg.get("skull_object", "Object_5"))
    for o in objs:
        if o is not sk and o.type == "MESH":
            bpy.data.objects.remove(o)
    S.bake_world([sk])
    weld(sk, 1e-4 * float(np.ptp(S.verts(sk), axis=0).max()))
    recalc_normals(sk)
    planar_uv(sk)  # in the skull's own units: the same layout on every rig
    P = S.verts(sk)
    lo, hi = P.min(0), P.max(0)
    W, Hh = hi[0] - lo[0], hi[2] - lo[2]
    tree = BVHTree.FromPolygons([tuple(p) for p in P], [tuple(p.vertices) for p in sk.data.polygons])
    # Depth map from the front: the orbits are the deepest pits in the upper half.
    xs = np.linspace(lo[0], hi[0], 81)
    zs = np.linspace(lo[2], hi[2], 101)
    D = np.full((len(zs), len(xs)), np.nan)
    for i, z in enumerate(zs):
        for j, x in enumerate(xs):
            hit = tree.ray_cast(Vector((x, lo[1] - 1, z)), Vector((0, 1, 0)), 1000)
            if hit[0] is not None:
                D[i, j] = hit[0].y
    cx = (lo[0] + hi[0]) / 2
    orbits, deep = [], []
    for s in (1, -1):
        band = (zs > lo[2] + 0.5 * Hh) & (zs < lo[2] + 0.78 * Hh)
        cols = (s * (xs - cx) > 0.08 * W) & (s * (xs - cx) < 0.3 * W)
        sub = D[np.ix_(band, cols)]
        thr = np.nanpercentile(sub, 85)
        ii, jj = np.nonzero(np.nan_to_num(sub, nan=-1e9) >= thr)
        orbits.append(np.array([xs[cols][jj].mean(), zs[band][ii].mean()]))
        deep.append(float(np.nanmax(sub)))
    oc = (orbits[0] + orbits[1]) / 2
    # Each socket: the pit round its orbit, deeper than a share of the way from the bridge to
    # its bottom (flood-filled on the depth map from the orbit's centre).
    socket = np.zeros(D.shape, bool)
    socket_thr = np.full(D.shape, np.inf)
    jb = int(np.argmin(np.abs(xs - cx)))
    ib = int(np.argmin(np.abs(zs - oc[1])))
    bridge0 = np.nanmin(D[ib - 2:ib + 3, jb - 2:jb + 3])
    for k, o in enumerate(orbits):
        thr = bridge0 + cfg.get("socket_depth", 0.3) * (deep[k] - bridge0)
        i0 = int(np.argmin(np.abs(zs - o[1])))
        j0 = int(np.argmin(np.abs(xs - o[0])))
        stack = [(i0, j0)]
        seen = set()
        while stack:
            i, j = stack.pop()
            if (i, j) in seen or not (0 <= i < len(zs) and 0 <= j < len(xs)):
                continue
            seen.add((i, j))
            if not (D[i, j] > thr) or ((xs[j] - o[0]) / (cfg.get("socket_w", 0.13) * W)) ** 2 + ((zs[i] - o[1]) / (cfg.get("socket_h", 0.095) * Hh)) ** 2 > 1:
                continue
            socket[i, j] = True
            socket_thr[i, j] = thr
            stack += [(i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)]
    # Grown by a cell so the rim's last faces go too.
    grown = socket.copy()
    grown[1:] |= socket[:-1]; grown[:-1] |= socket[1:]; grown[:, 1:] |= socket[:, :-1]; grown[:, :-1] |= socket[:, 1:]
    socket_thr = np.where(grown & ~socket, np.nanmax(np.where(socket, socket_thr, -np.inf)), socket_thr)
    socket = grown
    jo = int(np.argmin(np.abs(xs - cx)))
    io = int(np.argmin(np.abs(zs - oc[1])))
    bridge_y = np.nanmin(D[io - 2:io + 3, jo - 2:jo + 3])
    menton = lo[2]
    # Width of the skull at the cheekbones (just under the orbits).
    band = P[(P[:, 2] > oc[1] - 0.18 * Hh) & (P[:, 2] < oc[1] - 0.05 * Hh)]
    cheek_w = band[:, 0].max() - band[:, 0].min()
    # Fit (metres): x from the face's width, z from eyes-to-chin, y their mean.
    sx = (H["width"] + cfg.get("mask_width_pad", 0.018)) / cheek_w
    sz = (H["eye"][2] - H["chin"] + cfg.get("mask_chin_pad", 0.012)) / (oc[1] - menton)
    sy = (sx + sz) / 2
    print(f"[{role}] skull fit: sx {sx:.4f} sy {sy:.4f} sz {sz:.4f}; orbits {orbits}, cheek {cheek_w:.3f}, menton {menton:.3f}, bridge {bridge_y:.3f}")
    Q = np.empty_like(P)
    Q[:, 0] = (P[:, 0] - cx) * sx
    Q[:, 2] = (P[:, 2] - oc[1]) * sz + H["eye"][2] + cfg.get("mask_lift", 0.0)
    Q[:, 1] = (P[:, 1] - bridge_y) * sy + H["front"] - cfg.get("mask_stand", 0.012)
    S.set_verts(sk, Q)
    # Cut to a mask: the front (to the temples), brow to jaw.
    E = H["eye"]
    ycut = E[1] + cfg.get("mask_depth", 0.025)
    ztop = E[2] + cfg.get("mask_brow", 0.05)
    # Clean straight edges at the brow and the temples (a face-by-face cut zigzags).
    bisect(sk, (0, 0, ztop), (0, 0, 1))
    bisect(sk, (0, ycut, 0), (0, 1, 0))
    Q = S.verts(sk)
    keep = []
    for poly in sk.data.polygons:
        c = Q[list(poly.vertices)].mean(0)
        n = np.array(poly.normal)
        ok = n[1] < 0.35  # the skull's inside and the teeth's backs face backward
        # The socket's back (in the skull's own units): open.
        xs_ = c[0] / sx + cx
        zs_ = (c[2] - E[2] - cfg.get("mask_lift", 0.0)) / sz + oc[1]
        ys = (c[1] - H["front"] + cfg.get("mask_stand", 0.012)) / sy + bridge_y
        j = int(np.clip(np.searchsorted(xs, xs_), 0, len(xs) - 1))
        i = int(np.clip(np.searchsorted(zs, zs_), 0, len(zs) - 1))
        if socket[i, j] and ys > socket_thr[i, j]:
            ok = False
        keep.append(ok)
    print(f"[{role}] mask cut: {len(keep)} faces, {len(keep) - sum(keep)} dropped; socket cells {int(socket.sum())}; deep {deep}, bridge {bridge0:.3f}")
    keep_faces(sk, keep)
    # Small islands (bits of the cranium's inside) go.
    comp = components(sk)
    sizes = np.bincount(comp)
    delete_verts(sk, sizes[comp] < 0.05 * sizes.max())
    decimate(sk, cfg.get("mask_faces", 1300))
    clean(sk)
    smooth_boundary(sk, 4, 0.5)
    # Off the face: nothing within 6 mm of the head (or its balaclava).
    for _ in range(3):
        Pm, moved = S.push_out(S.verts(sk), H["tree"], cfg.get("mask_gap", 0.007), reach=0.05)
        S.set_verts(sk, S.relax(sk, Pm, iters=1, factor=0.3, mask=moved))
    Pm, _ = S.push_out(S.verts(sk), H["tree"], cfg.get("mask_gap", 0.007) - 0.002, reach=0.05)
    S.set_verts(sk, Pm)
    for p in sk.data.polygons:
        p.use_smooth = True
    sk.name = f"{role}-skullmask"
    maps = bake(sk, lambda nt: bone_shader(nt, cfg), 512)
    if cfg.get("mask_thick", 0.004) > 0:
        solidify(sk, cfg.get("mask_thick", 0.004), offset=1.0)
    weight_to(sk, rig, lambda p: {"Head": 1.0})
    return sk, maps


def bone_shader(nt, cfg):
    """Weathered bone: ivory, mottled, darker and dirtier down in every hollow, fine cracks."""
    tc = node(nt, "ShaderNodeTexCoord")
    ao = node(nt, "ShaderNodeAmbientOcclusion", Distance=0.025, _samples=24, _only_local=True)
    noise = node(nt, "ShaderNodeTexNoise", Scale=60.0, Detail=10.0, Roughness=0.6)
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])
    big = node(nt, "ShaderNodeTexNoise", Scale=9.0, Detail=4.0)
    nt.links.new(tc.outputs["Object"], big.inputs["Vector"])
    vor = node(nt, "ShaderNodeTexVoronoi", Scale=70.0, _feature="DISTANCE_TO_EDGE")
    nt.links.new(tc.outputs["Object"], vor.inputs["Vector"])
    cracks = math_node(nt, "LESS_THAN", vor.outputs["Distance"], 0.012)
    crack_mask = math_node(nt, "MULTIPLY", cracks, math_node(nt, "GREATER_THAN", big.outputs["Fac"], 0.6))
    ivory = srgb(cfg["palette"]["bone"])
    stain = srgb(cfg["palette"].get("bone_stain", "#8F8676"))
    grime = srgb(cfg["palette"].get("bone_grime", "#2E2A25"))
    tone = mix(nt, ivory, stain, math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", big.outputs["Fac"], 0.3), 1.4))
    tone = mix(nt, tone, (0.0, 0.0, 0.0), math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", noise.outputs["Fac"], 0.45), 0.35), "MULTIPLY")
    occl = ramp(nt, ao.outputs["AO"], [(0.35, (1, 1, 1)), (0.97, (0, 0, 0))])
    col = mix(nt, tone, grime, occl.outputs["Color"])
    col = mix(nt, col, grime, math_node(nt, "MULTIPLY", crack_mask, 0.75))
    # Old dirt: soft darker smears on the lower half (where hands and grime go).
    smear = node(nt, "ShaderNodeTexNoise", Scale=14.0, Detail=2.0)
    nt.links.new(tc.outputs["Object"], smear.inputs["Vector"])
    col = mix(nt, col, stain, math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", smear.outputs["Fac"], 0.45), 1.2))
    rough = math_node(nt, "ADD", math_node(nt, "MULTIPLY", noise.outputs["Fac"], 0.2), 0.62)
    bump = node(nt, "ShaderNodeBump", Strength=0.35, Distance=0.002)
    hgt = math_node(nt, "SUBTRACT", noise.outputs["Fac"], math_node(nt, "MULTIPLY", crack_mask, 0.6), clamp=False)
    nt.links.new(hgt, bump.inputs["Height"])
    return {"color": col, "rough": rough, "normal": bump.outputs["Normal"]}


# ---- generic mesh ops (as in build_skin) ---------------------------------------------------


def components(o):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.verts.ensure_lookup_table()
    comp = [-1] * len(bm.verts)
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
    return np.array(comp)


def clean(o):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges[:], dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


def smooth_boundary(o, iters=6, factor=0.6):
    """Round off an edge cut from a grid (a staircase): each border vertex toward the mean of
    its two border neighbours."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.verts.ensure_lookup_table()
    nb = {}
    for e in bm.edges:
        if e.is_boundary:
            a, b = e.verts
            nb.setdefault(a.index, []).append(b.index)
            nb.setdefault(b.index, []).append(a.index)
    P = np.array([v.co[:] for v in bm.verts])
    for _ in range(iters):
        Q = P.copy()
        for i, ns in nb.items():
            if len(ns) == 2:
                Q[i] = P[i] * (1 - factor) + (P[ns[0]] + P[ns[1]]) / 2 * factor
        P = Q
    for v in bm.verts:
        v.co = P[v.index]
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


def bisect(o, co, no):
    """Cut `o` by a plane and drop what lies on the normal's side."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=Vector(co),
                           plane_no=Vector(no), clear_outer=True)
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


def weld(o, dist):
    """The download is a triangle soup (every triangle its own corners): merge them."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=dist)
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


def delete_verts(o, mask):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.verts[i] for i in np.nonzero(mask)[0]], context="VERTS")
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


def keep_faces(o, keep):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep[f.index]], context="FACES")
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


# ---- Azrael: the hood ----------------------------------------------------------------------


def smooth_grid(A, it=3, wrap_cols=True):
    for _ in range(it):
        B = A.copy()
        B[1:-1] = (A[:-2] + 2 * A[1:-1] + A[2:]) / 4
        if wrap_cols:
            B = (np.roll(B, 1, 1) + 2 * B + np.roll(B, -1, 1)) / 4
        A = B
    return A


def hood(role, rig, surfaces, body, cfg, rng_seed=7):
    """A deep hood with its cowl: a grid round the head (by azimuth) and up it (by elevation,
    from a torn hem on the shoulders to the crown) cast in onto the head, the mask and the
    shoulders (`body`: shirt, vest), smoothed (no ears, no nose, no straps), loose over the crown
    and the back of the head, resting on the shoulders below. The face's opening is drawn forward
    into a tunnel with an overhanging brim, so the mask sits in its shadow. The hem is torn and
    uneven: high at the chest, long over the left shoulder and the back. Cloth on both sides; the
    head carries the hood, the shirt's own bones the cowl."""
    Hf = head_frame(rig, surfaces)
    J = Hf["J"]
    E = Hf["eye"]
    tree, _ = S.bvh_of(list(surfaces) + list(body))
    C = np.array([0.0, E[1] + 0.045, E[2] + 0.012])
    cols, rows = cfg.get("hood_cols", 40), cfg.get("hood_rows", 21)
    A = np.linspace(-math.pi, math.pi, cols, endpoint=False)
    rng = np.random.default_rng(rng_seed)
    ca, sa = np.cos(A), np.sin(A)
    # The hem's height round the body: on the chest, down the back, over the shoulders (the
    # left lower: the cloak's side), torn into a few strips and a ragged edge.
    s2, arm = J["Spine2"][2], J["LeftArm"][2]
    f, b_, sd = np.clip(ca, 0, 1), np.clip(-ca, 0, 1), np.abs(sa)
    hem_z = (f * (s2 + cfg.get("cowl_front", 0.03)) + b_ * (s2 - cfg.get("cowl_back", 0.05))
             + sd * (arm - 0.01)) / (f + b_ + sd)
    hem_z -= cfg.get("cowl_left", 0.05) * np.clip(sa, 0, 1) ** 2
    for centre, depth, width in cfg.get("cowl_tears", [[150, 0.11, 12], [-120, 0.07, 9], [100, 0.09, 10],
                                                        [-160, 0.08, 8], [55, 0.06, 7], [178, 0.1, 9],
                                                        [-60, 0.05, 7], [25, 0.04, 6]]):
        d = np.degrees(np.angle(np.exp(1j * (A - math.radians(centre)))))
        hem_z -= depth * np.clip(1 - np.abs(d) / width, 0, 1)
    hem_z -= 0.025 * (np.arange(cols) % 2) + rng.uniform(0, 0.02, cols)
    # How far out over the shoulder: the Police's arms stand out level (its T pose), and a cowl
    # laid along them would stay out there when they come down, so it ends at his shoulder.
    level_arms = abs(J["LeftForeArm"][2] - J["LeftArm"][2]) < 0.05
    xlim = abs(J["LeftArm"][0]) + (cfg.get("cowl_reach_t", 0.025) if level_arms else cfg.get("cowl_reach", 0.07))
    hem = np.zeros(cols)
    for c, a in enumerate(A):
        e_pick = math.radians(-80)
        for deg in np.arange(-15, -86, -1.0):
            e = math.radians(deg)
            d = np.array([math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)])
            hit = tree.ray_cast(Vector(C + d * 0.7 + [2e-4, 0, 0]), Vector(-d), 0.7)
            if hit[0] is None:
                continue
            if hit[0].z <= hem_z[c] or abs(hit[0].x) > xlim:
                e_pick = e
                break
        hem[c] = e_pick
    hem = np.degrees(hem)
    hem = np.radians(hem)
    top = math.radians(89)
    T = np.linspace(0, 1, rows)[:, None]
    Eg = hem[None, :] + (top - hem[None, :]) * T  # (rows, cols)
    D = np.stack([np.sin(A)[None, :] * np.cos(Eg), -np.cos(A)[None, :] * np.cos(Eg), np.sin(Eg)], -1)
    R0 = np.zeros((rows, cols))
    L = 0.7
    for r in range(rows):
        for c in range(cols):
            d = D[r, c]
            hit = tree.ray_cast(Vector(C + d * L + [2e-4, 0, 0]), Vector(-d), L)  # (off any seam at x = 0)
            R0[r, c] = L - hit[3] if hit[0] is not None else np.nan
    # A ray through a gap (between the mask and the cloth): its neighbours' distance.
    for r in range(rows):
        bad = np.isnan(R0[r])
        if bad.any() and (~bad).any():
            idx = np.arange(cols)
            R0[r, bad] = np.interp(idx[bad], idx[~bad], R0[r, ~bad], period=cols)
        elif bad.all():
            R0[r] = R0[r - 1] if r else 0.1
    Rs = np.maximum(smooth_grid(R0, 5), R0 + 0.006)
    se = np.sin(Eg)
    head_part = np.clip((se + 0.55) / 0.3, 0, 1)  # 1 round the head, 0 on the shoulders
    loose = (cfg.get("hood_loose", 0.022) + 0.014 * np.clip(se, 0, 1) + 0.012 * np.clip(-ca, 0, 1)[None, :]) * head_part
    loose += (cfg.get("cowl_loose", 0.012) + cfg.get("cowl_flare", 0.016) * (1 - T) ** 2) * (1 - head_part)  # the cowl flares toward its hem
    R = Rs + loose
    t = np.clip((Eg - math.radians(55)) / math.radians(34), 0, 1)
    R = R * (1 - t) + R.mean(1, keepdims=True) * t
    R += 0.005 * np.sin(A[None, :] * 7 + Eg * 3) * (0.3 + (1 - head_part))
    G = C + D * R[..., None]
    # The face's opening: an oval round the mask (azimuth half-width by elevation).
    em = math.radians(cfg.get("hood_open_mid", -8))
    half = math.radians(cfg.get("hood_open_half", 62))
    eh_top, eh_bot = math.radians(cfg.get("hood_open_top", 30)), math.radians(cfg.get("hood_open_bottom", -48))
    def opening(a, e):
        span = (eh_top - em) if e > em else (em - eh_bot)
        tt = (e - em) / span
        return abs(a) < half * math.sqrt(max(0.0, 1 - tt * tt))
    cell = np.ones((rows - 1, cols), bool)
    for r in range(rows - 1):
        for c in range(cols):
            c2 = (c + 1) % cols
            a = (A[c] + (A[c2] if c2 else math.pi)) / 2
            e = (Eg[r, c] + Eg[r, c2] + Eg[r + 1, c] + Eg[r + 1, c2]) / 4
            if opening(a, e):
                cell[r, c] = False
    rr_, cc_ = np.nonzero(~cell)
    dist = np.full((rows, cols), 99.0)
    for r in range(rows):
        for c in range(cols):
            if len(rr_):
                dc = np.minimum(np.abs(cc_ + 0.5 - c), cols - np.abs(cc_ + 0.5 - c))
                dist[r, c] = np.min(np.hypot(rr_ + 0.5 - r, dc))
    near = np.clip(1 - dist / cfg.get("hood_tunnel_cells", 5.0), 0, 1) ** 1.6
    rise = np.clip((Eg - em) / (eh_top - em), 0, 1.4)
    mid = np.clip(1 - np.abs(A)[None, :] / half, 0, 1) ** 0.6
    fwd = smooth_grid(cfg.get("hood_tunnel", 0.034) * near, 2)
    brim = smooth_grid(cfg.get("hood_brim", 0.03) * near * rise * mid, 2)
    G[..., 1] -= fwd + brim
    G[..., 2] -= 0.4 * brim
    UV = np.zeros((rows, cols, 2))
    UV[..., 0] = np.arange(cols)[None, :] / cols
    UV[..., 1] = np.linspace(0, 1, rows)[:, None]
    o = grid_object(f"{role}-hood", G, UV, keep=cell, wrap=True)
    smooth_boundary(o, 8, 0.5)
    recalc_normals(o)
    P = S.verts(o)
    N = vertex_normals(o)
    if ((P - C) * N).sum(1).mean() < 0:
        recalc_normals(o, inside=True)
    for _ in range(3):
        Pm, moved = S.push_out(S.verts(o), tree, 0.016, reach=0.1)
        S.set_verts(o, S.relax(o, Pm, iters=1, factor=0.3, mask=moved))
    Pm, _ = S.push_out(S.verts(o), tree, 0.012, reach=0.1)
    S.set_verts(o, Pm)
    for p_ in o.data.polygons:
        p_.use_smooth = True
    return o


def blend_weights(o, rig, body_src, head_fn, blend_fn):
    """Each vertex: (1 - b) × head_fn's weights + b × the body's own (copied from `body_src`)."""
    S.transfer_weights(o, body_src, rig, smooth=1)
    names = {g.index: g.name for g in o.vertex_groups}
    body_w = [{names[g.group]: g.weight for g in v.groups if g.weight > 0} for v in o.data.vertices]
    for m in list(o.modifiers):
        o.modifiers.remove(m)
    P = S.verts(o)
    order = iter(range(len(P)))  # weight_to visits the vertices in order

    def fn(_p):
        i = next(order)
        b = blend_fn(P[i])
        w = {k: (1 - b) * x for k, x in head_fn(P[i]).items()}
        for k, x in body_w[i].items():
            w[k] = w.get(k, 0) + b * x
        top = sorted(w.items(), key=lambda kv: -kv[1])[:4]
        return dict(top)
    weight_to(o, rig, fn)


def cloth_shader(nt, cfg, part):
    """Weathered heavy cotton: charcoal and weathered grey in large patches, a fine twill, wear
    on the raised threads, darker dirt in the folds and toward the hem."""
    pal = cfg["palette"]
    tc = node(nt, "ShaderNodeTexCoord")
    big = node(nt, "ShaderNodeTexNoise", Scale=4.0, Detail=3.0)
    nt.links.new(tc.outputs["Object"], big.inputs["Vector"])
    mid = node(nt, "ShaderNodeTexNoise", Scale=22.0, Detail=6.0, Roughness=0.55)
    nt.links.new(tc.outputs["Object"], mid.inputs["Vector"])
    # Twill: diagonal waves on the object's coordinates.
    wave = node(nt, "ShaderNodeTexWave", Scale=180.0, Distortion=1.5, Detail=1.0, _wave_type="BANDS",
                _bands_direction="DIAGONAL")
    nt.links.new(tc.outputs["Object"], wave.inputs["Vector"])
    ao = node(nt, "ShaderNodeAmbientOcclusion", Distance=0.05, _samples=16, _only_local=True)
    base = mix(nt, srgb(pal["cloth"]), srgb(pal["cloth_light"]), math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", big.outputs["Fac"], 0.5), cfg.get("cloth_patch", 1.1)))
    base = mix(nt, base, (0.0, 0.0, 0.0), math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", mid.outputs["Fac"], 0.4), 0.45), "MULTIPLY")
    base = mix(nt, base, srgb(pal.get("cloth_wear", "#6A6C70")), math_node(nt, "MULTIPLY", wave.outputs["Fac"], 0.12))
    dirt = ramp(nt, ao.outputs["AO"], [(0.3, (1, 1, 1)), (0.95, (0, 0, 0))])
    col = mix(nt, base, srgb(pal.get("dirt", "#1A1814")), math_node(nt, "MULTIPLY", dirt.outputs["Color"], 0.8))
    rough = math_node(nt, "ADD", math_node(nt, "MULTIPLY", mid.outputs["Fac"], 0.08), 0.88)
    bump = node(nt, "ShaderNodeBump", Strength=0.25, Distance=0.002)
    nt.links.new(math_node(nt, "ADD", wave.outputs["Fac"], math_node(nt, "MULTIPLY", mid.outputs["Fac"], 1.5), clamp=False), bump.inputs["Height"])
    return {"color": col, "rough": rough, "normal": bump.outputs["Normal"]}


# ---- Azrael: the torn cloak ----------------------------------------------------------------

CLOAK_COLS = (-1, 0, 1)  # the cosmetic chains across the cloak: right, middle, left


def cloak(role, rig, body, cfg, rng_seed=11):
    """A torn cloak hanging from the shoulders down the back, asymmetrical: wide over the left
    shoulder blade and long on the left (to the knee), shorter on the right; it hangs straight
    from the shoulders behind the body's fullest point (never into the small of the back), bows
    round the sides, flares toward the hem in soft vertical folds; its hem cut in uneven tears.
    Cloth on both sides. Carried by the spine at its top and by six cosmetic bones below
    (cloak_<R|M|L><1|2>: hanging from Spine2, at the hips), which the game swings from the
    character's own movement (character-cloak.ts); nothing of the gameplay skeleton changes."""
    J = S.bone_heads(rig)
    tree, _ = S.bvh_of(list(body))
    rng = np.random.default_rng(rng_seed)
    z_top = J["Spine2"][2] + cfg.get("cloak_top", 0.07)
    hips = J["Hips"][2]
    knee = J["LeftLeg"][2]
    xl, xr = cfg.get("cloak_left", 0.24), cfg.get("cloak_right", -0.17)
    cols, rows = cfg.get("cloak_cols", 26), cfg.get("cloak_rows", 20)
    X = np.linspace(xr, xl, cols)
    # Hem: long on the left (below the knee), short on the right (mid thigh), torn.
    u = (X - xr) / (xl - xr)
    hem = (hips - cfg.get("cloak_short", 0.26)) + (knee - cfg.get("cloak_long", 0.05) - (hips - cfg.get("cloak_short", 0.26))) * u ** 0.8
    for centre, depth, width in cfg.get("cloak_tears", [[0.18, 0.09, 0.05], [0.42, 0.13, 0.06], [0.63, 0.07, 0.04],
                                                        [0.85, 0.12, 0.05], [0.3, 0.05, 0.03], [0.74, 0.06, 0.03]]):
        hem -= depth * np.clip(1 - np.abs(u - centre) / width, 0, 1) ** 1.2
    hem += rng.uniform(0, 0.025, cols) * (np.arange(cols) % 2)
    # The back's profile (furthest back at each height and below it): the cloak hangs from it.
    zs = np.linspace(z_top, hem.min(), 60)
    back = np.full((len(zs), cols), np.nan)
    for i, z in enumerate(zs):
        for j, x in enumerate(X):
            hit = tree.ray_cast(Vector((x, 1.0, z)), Vector((0, -1, 0)), 2.0)
            if hit[0] is not None:
                back[i, j] = hit[0].y
    # Columns past the body's side take their neighbours' depth.
    for i in range(len(zs)):
        row = back[i]
        if np.all(np.isnan(row)):
            back[i] = back[i - 1] if i else 0.12
            continue
        idx = np.arange(cols)
        ok = ~np.isnan(row)
        back[i] = np.interp(idx, idx[ok], row[ok])
    hang = np.maximum.accumulate(back, axis=0)  # never back in toward the body lower down
    gap = cfg.get("cloak_gap", 0.022)
    T = np.linspace(0, 1, rows)[:, None]
    Z = z_top + (hem[None, :] - z_top) * T
    G = np.zeros((rows, cols, 3))
    UV = np.zeros((rows, cols, 2))
    for j in range(cols):
        prof = np.interp(-Z[:, j], -zs, hang[:, j])
        flare = cfg.get("cloak_flare", 0.07) * T[:, 0] ** 1.6
        fold = 0.012 * np.sin(X[j] / 0.045 * math.pi + 0.6) * (0.25 + T[:, 0])
        bow = -0.05 * ((X[j] - (xl + xr) / 2) / ((xl - xr) / 2)) ** 2  # its sides come round
        G[:, j, 0] = X[j] * (1 + 0.08 * T[:, 0])
        G[:, j, 1] = prof + gap + flare + fold + bow * (1 - 0.5 * T[:, 0])
        G[:, j, 2] = Z[:, j]
        UV[:, j, 0] = u[j]
        UV[:, j, 1] = 1 - T[:, 0]
    o = grid_object(f"{role}-cloak", G, UV)
    recalc_normals(o)
    N = vertex_normals(o)
    if N[:, 1].mean() < 0:  # outward is +y (behind the character)
        recalc_normals(o, inside=True)
    Pm, moved = S.push_out(S.verts(o), tree, gap * 0.6, reach=0.08)
    S.set_verts(o, S.relax(o, Pm, iters=1, factor=0.3, mask=moved))
    for p_ in o.data.polygons:
        p_.use_smooth = True
    return o


def add_cloak_bones(rig, cfg):
    """The cloak's cosmetic bones (three chains of two) under Spine2: head on the cloak's top
    line, the first bone to the hips, the second to the hem."""
    J = S.bone_heads(rig)
    bpy.context.view_layer.objects.active = rig
    for x in bpy.context.view_layer.objects:
        x.select_set(x is rig)
    bpy.ops.object.mode_set(mode="EDIT")
    eb = rig.data.edit_bones
    inv = rig.matrix_world.inverted()
    z_top = J["Spine2"][2] + cfg.get("cloak_top", 0.07)
    hips = J["Hips"][2]
    knee = J["LeftLeg"][2]
    y0 = J["Spine2"][1] + cfg.get("cloak_bone_back", 0.14)
    xl, xr = cfg.get("cloak_left", 0.24), cfg.get("cloak_right", -0.17)
    chains = {}
    for k, tag in zip(CLOAK_COLS, "RML"):
        x = {-1: xr * 0.6, 0: (xl + xr) / 2, 1: xl * 0.65}[k]
        b1 = eb.new(f"cloak_{tag}1")
        b1.head = inv @ Vector((x, y0, z_top))
        b1.tail = inv @ Vector((x, y0 + 0.03, hips - 0.02))
        b1.parent = eb["Spine2"]
        b2 = eb.new(f"cloak_{tag}2")
        b2.head = b1.tail
        b2.tail = inv @ Vector((x, y0 + 0.08, knee))
        b2.parent = b1
        b2.use_connect = True
        chains[k] = (b1.name, b2.name)
    bpy.ops.object.mode_set(mode="OBJECT")
    return chains


def cloak_weights(o, rig, cfg, chains):
    """The top rides the spine; down the cloak each chain takes over by height (its upper bone
    to the hips, the lower to the hem), blended across by the chains' columns."""
    J = S.bone_heads(rig)
    z_top = J["Spine2"][2] + cfg.get("cloak_top", 0.07)
    hips = J["Hips"][2]
    xl, xr = cfg.get("cloak_left", 0.24), cfg.get("cloak_right", -0.17)
    cx = {-1: xr * 0.6, 0: (xl + xr) / 2, 1: xl * 0.65}
    def w(p):
        out = {}
        a = float(np.clip((z_top - p[2]) / 0.16, 0, 1))  # 0 at the top: the spine
        out["Spine2"] = 1 - a
        # across: linear between the neighbouring columns
        xs = [cx[-1], cx[0], cx[1]]
        if p[0] <= xs[0]:
            ws = {-1: 1.0}
        elif p[0] >= xs[2]:
            ws = {1: 1.0}
        elif p[0] <= xs[1]:
            t = (p[0] - xs[0]) / (xs[1] - xs[0]); ws = {-1: 1 - t, 0: t}
        else:
            t = (p[0] - xs[1]) / (xs[2] - xs[1]); ws = {0: 1 - t, 1: t}
        low = float(np.clip((hips + 0.04 - p[2]) / 0.12, 0, 1))
        for k, wk in ws.items():
            b1, b2 = chains[k]
            out[b1] = out.get(b1, 0) + a * wk * (1 - low)
            out[b2] = out.get(b2, 0) + a * wk * low
        return {k: v for k, v in out.items() if v > 1e-4}
    weight_to(o, rig, w)


# ---- The Enforcer: bare muscular arms ------------------------------------------------------

# The bodybuilder study's left arm (AaronJOlson, CC BY; its own units, T pose along +x):
# shoulder joint, elbow, wrist on the arm's centre line; the torso's line for the deltoid.
BB_ARM = {"Hips": [0.0, 0.2, 6.6], "Neck": [0.0, 0.3, 11.2], "LeftArm": [1.5, 0.42, 10.05],
          "LeftForeArm": [3.0, 0.42, 10.04], "LeftHand": [5.0, 0.15, 10.16]}
# Target diameters (m) along the arm, shoulder (0) to wrist (1): heavy but human.
ARM_PROFILE = [(0.0, 0.17), (0.18, 0.165), (0.3, 0.158), (0.4, 0.122), (0.45, 0.112),
               (0.55, 0.128), (0.7, 0.108), (0.9, 0.078), (1.0, 0.068)]


def arm_param(P, a, b, c):
    """Position along shoulder→elbow→wrist (0..1 by length) and the nearest axis point."""
    l1, l2 = np.linalg.norm(b - a), np.linalg.norm(c - b)
    d1, t1 = S.point_segment_distance(P, a, b)
    d2, t2 = S.point_segment_distance(P, b, c)
    first = d1 <= d2
    s = np.where(first, t1 * l1, l1 + t2 * l2) / (l1 + l2)
    axis = np.where(first[:, None], a + t1[:, None] * (b - a), b + t2[:, None] * (c - b))
    return s, axis


def muscular_arms(role, rig, body, cfg):
    """Both bare arms from the bodybuilder study: cut off at the deltoid, made to a heavy but
    human size (ARM_PROFILE: the source's arms are a sculptor's exaggeration), warped onto this
    rig's arm bones (its T or A pose), cut inside the glove's cuff, thinned to a game budget;
    the body's own arm weights. UVs round each arm (u: round it, the seam underneath; v: shoulder
    to wrist), the left arm in the cell's left half and the right in its right."""
    raw = S.bake_world(S.import_gltf(src("bodybuilder", "scene.gltf")))[0]
    weld(raw, 1e-4)
    J = S.bone_heads(rig)
    out = []
    for side, sx in (("Left", 1), ("Right", -1)):
        o = raw.copy()
        o.data = raw.data.copy()
        link(o)
        o.name = f"{role}-arm-{side}"
        P = S.verts(o)
        L = {k: np.array(v, float) for k, v in BB_ARM.items()}
        if sx < 0:
            for k in list(L):
                L[k][0] *= -1
        keep = P[:, 0] * sx > cfg.get("arm_cut_x", 1.1)
        delete_verts(o, ~keep)
        comp = components(o)
        delete_verts(o, comp != np.bincount(comp).argmax())
        P = S.verts(o)
        a, b, c = L["LeftArm"], L["LeftForeArm"], L["LeftHand"]
        s, axis = arm_param(P, a, b, c)
        k = 0.1606  # metres per unit (the rig's arm length over the source's)
        # Radial size to the profile.
        R = P - axis
        bins = np.linspace(0, 1, 41)
        idx = np.clip(np.digitize(s, bins) - 1, 0, 39)
        rad = np.linalg.norm(R, axis=1)
        src_d = np.array([2 * np.percentile(rad[idx == i], 80) if (idx == i).sum() > 8 else np.nan for i in range(40)])
        ok = ~np.isnan(src_d)
        src_d = np.interp(np.arange(40), np.arange(40)[ok], src_d[ok])
        tgt = np.interp((bins[:-1] + bins[1:]) / 2, [p[0] for p in ARM_PROFILE], [p[1] for p in ARM_PROFILE])
        scale = tgt / (src_d * k) * cfg.get("arm_girth", 1.0)
        scale = np.convolve(np.pad(scale, 2, mode="edge"), np.ones(5) / 5, mode="valid")
        f = np.interp(s, (bins[:-1] + bins[1:]) / 2, scale)
        # (Toward the torso the deltoid keeps the source's size, blending over its first 15 %.)
        f = np.where(s < 0.15, f * (s / 0.15) + (1 - s / 0.15) * scale[0], f)
        P = axis + R * f[:, None]
        Pm = P * k
        Lm = {kk: v * k for kk, v in L.items()}
        dst = {kk: J[kk if sx > 0 else kk.replace("Left", "Right")] for kk in ("Hips", "Neck", "LeftArm", "LeftForeArm", "LeftHand")}
        src_l = {"Hips": Lm["Hips"], "Neck": Lm["Neck"], "LeftArm": Lm["LeftArm"], "LeftForeArm": Lm["LeftForeArm"],
                 "LeftHand": Lm["LeftHand"]}
        # warp() works in "Left" names; the right arm takes the right side's joints under them.
        Q = S.warp(Pm, src_l, dst, ["torso", "LeftUpperArm", "LeftLowerArm"], sharp=6.0, pad=0.03)
        S.set_verts(o, Q)
        # Cut 2.5 cm inside the glove's cuff.
        hand = dst["LeftHand"]
        fa = dst["LeftForeArm"]
        u = (hand - fa) / np.linalg.norm(hand - fa)
        delete_verts(o, (Q - hand) @ u > -cfg.get("arm_cuff", 0.025))
        decimate(o, cfg.get("arm_faces", 1500))
        clean(o)
        if sx < 0:
            recalc_normals(o)
        # UVs round the arm.
        P = S.verts(o)
        s, axis = arm_param(P, dst["LeftArm"], fa, hand)
        up = np.array([0, 0, 1.0])
        me = o.data
        if not me.uv_layers:
            me.uv_layers.new(name="UVMap")
        uvl = me.uv_layers.active.data
        ang = np.zeros(len(P))
        for i, p in enumerate(P):
            t = (fa - dst["LeftArm"]) if s[i] < 0.45 else (hand - fa)
            t = t / np.linalg.norm(t)
            x1 = up - t * (up @ t); x1 /= np.linalg.norm(x1) + 1e-9
            y1 = np.cross(t, x1)
            r = p - axis[i]
            ang[i] = math.atan2(r @ y1 * sx, r @ x1)  # 0 on top, seam underneath (±π)
        half0 = 0.0 if sx > 0 else 0.5
        for poly in me.polygons:
            us = [ang[me.loops[li].vertex_index] for li in poly.loop_indices]
            if max(us) - min(us) > math.pi:
                us = [x + 2 * math.pi if x < 0 else x for x in us]
            for li, x in zip(poly.loop_indices, us):
                vi = me.loops[li].vertex_index
                uu = np.clip((x / (2 * math.pi) + 0.5), 0.002, 0.998)
                uvl[li].uv = (half0 + 0.5 * uu, 1 - np.clip(s[vi], 0, 1))
        for p_ in me.polygons:
            p_.use_smooth = True
        S.transfer_weights(o, body, rig, smooth=1)
        out.append(o)
    bpy.data.objects.remove(raw)
    return out


def skin_shader(nt, cfg, tattoo_img):
    """Skin with the tattoo ink (an image in the arm's UV layout): tone variation, faint veins
    on the forearms, deeper tone in the creases, a little sheen."""
    pal = cfg["palette"]
    tc = node(nt, "ShaderNodeTexCoord")
    n1 = node(nt, "ShaderNodeTexNoise", Scale=30.0, Detail=6.0)
    nt.links.new(tc.outputs["Object"], n1.inputs["Vector"])
    n2 = node(nt, "ShaderNodeTexNoise", Scale=6.0, Detail=2.0)
    nt.links.new(tc.outputs["Object"], n2.inputs["Vector"])
    ao = node(nt, "ShaderNodeAmbientOcclusion", Distance=0.03, _samples=16, _only_local=True)
    base = mix(nt, srgb(pal["skin"]), srgb(pal["skin_dark"]), math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", n2.outputs["Fac"], 0.35), 1.2))
    base = mix(nt, base, srgb(pal.get("skin_red", "#9A5A4A")), math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", n1.outputs["Fac"], 0.5), 0.5))
    crease = ramp(nt, ao.outputs["AO"], [(0.4, (1, 1, 1)), (0.95, (0, 0, 0))])
    base = mix(nt, base, srgb(pal["skin_dark"]), math_node(nt, "MULTIPLY", crease.outputs["Color"], 0.7))
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = tattoo_img
    nt.links.new(tc.outputs["UV"], tex.inputs["Vector"])
    ink = srgb(pal.get("ink", "#22272B"))
    col = mix(nt, base, ink, math_node(nt, "MULTIPLY", tex.outputs["Color"], 0.92))
    rough = math_node(nt, "ADD", math_node(nt, "MULTIPLY", n1.outputs["Fac"], 0.12), 0.5)
    bump = node(nt, "ShaderNodeBump", Strength=0.12, Distance=0.001)
    nt.links.new(n1.outputs["Fac"], bump.inputs["Height"])
    return {"color": col, "rough": rough, "normal": bump.outputs["Normal"]}


def tattoo_image(size=1024, seed=3):
    """Original tattoo work in the arms' UV layout (left arm the left half, right the right;
    u round the arm with its top at each half's middle, v from the wrist (0) to the shoulder (1)).
    Left: a fine-line compass rose on the shoulder over thin double bands and a small sawtooth,
    dotwork shading fading down the forearm. Right: a gear between two rivet bands round the
    biceps, a hex pattern down the forearm, chevrons at the wrist. Ink only (white = ink)."""
    from PIL import Image, ImageDraw, ImageFilter
    W = H = size
    S2 = size / 1024
    im = Image.new("L", (W, H), 0)
    d = ImageDraw.Draw(im)
    rng = np.random.default_rng(seed)
    lw = max(2, int(3 * S2))
    def y(v):
        return int((1 - v) * H)
    hw = W // 2
    # ---- left arm ----
    cx = hw // 2
    r = 0.06 * H
    cy = y(0.86)
    for k in range(16):
        a = k * math.pi / 8
        L = r if k % 4 == 0 else (r * 0.62 if k % 2 == 0 else r * 0.36)
        tip = (cx + L * math.sin(a), cy - L * math.cos(a))
        l = (cx + 0.12 * r * math.sin(a - math.pi / 2), cy - 0.12 * r * math.cos(a - math.pi / 2))
        rr = (cx + 0.12 * r * math.sin(a + math.pi / 2), cy - 0.12 * r * math.cos(a + math.pi / 2))
        d.polygon([tip, l, (cx, cy)], fill=255)
        d.polygon([tip, rr, (cx, cy)], outline=255, fill=90)
    for rad, wdt in ((1.12, lw), (1.24, max(1, lw - 1))):
        d.ellipse([cx - r * rad, cy - r * rad, cx + r * rad, cy + r * rad], outline=255, width=wdt)
    for k in range(36):  # tick marks round the rose
        a = k * math.pi / 18
        d.line([(cx + 1.24 * r * math.sin(a), cy - 1.24 * r * math.cos(a)),
                (cx + 1.34 * r * math.sin(a), cy - 1.34 * r * math.cos(a))], fill=255, width=max(1, lw - 1))
    # thin double bands with a small sawtooth between, round the upper arm
    for v0 in (0.66, 0.645, 0.575, 0.56):
        d.rectangle([0, y(v0 + 0.004), hw - 1, y(v0)], fill=255)
    teeth = 22
    for t_ in range(teeth):
        x0 = t_ * hw / teeth
        d.polygon([(x0, y(0.575)), (x0 + hw / teeth, y(0.575)), (x0 + hw / teeth / 2, y(0.635))], fill=255)
    # forearm: a band, then dotwork fading toward the wrist
    for v0 in (0.4, 0.388):
        d.rectangle([0, y(v0 + 0.004), hw - 1, y(v0)], fill=255)
    for _ in range(int(3200 * S2 * S2)):
        v = rng.uniform(0.14, 0.38)
        u = rng.uniform(0.06, 0.44) * W
        if rng.random() < ((v - 0.14) / 0.24) ** 1.3:
            s_ = rng.uniform(0.8, 1.8) * S2
            d.ellipse([u - s_, y(v) - s_, u + s_, y(v) + s_], fill=255)
    # ---- right arm ----
    cx = hw + hw // 2
    cy = y(0.75)
    R1, R2 = 0.048 * H, 0.037 * H
    teeth = 14
    pts = []
    for k in range(teeth * 4):
        a = k * math.pi / (teeth * 2)
        rad_ = R1 if (k % 4) in (1, 2) else R2
        pts.append((cx + rad_ * math.sin(a), cy - rad_ * math.cos(a)))
    d.polygon(pts, outline=255, fill=200)
    d.ellipse([cx - 0.022 * H, cy - 0.022 * H, cx + 0.022 * H, cy + 0.022 * H], fill=0, outline=255, width=lw)
    for k in range(6):
        a = k * math.pi / 3
        d.line([(cx + 0.008 * H * math.sin(a), cy - 0.008 * H * math.cos(a)),
                (cx + 0.022 * H * math.sin(a), cy - 0.022 * H * math.cos(a))], fill=255, width=lw)
    for v0 in (0.64, 0.86):
        d.rectangle([hw, y(v0 + 0.005), W - 1, y(v0)], fill=255)
        for k in range(24):
            x0 = hw + (k + 0.5) * hw / 24
            rr_ = 3 * S2
            d.ellipse([x0 - rr_, y(v0 + 0.018) - rr_, x0 + rr_, y(v0 + 0.018) + rr_], fill=255)
    hr = 0.017 * H
    for row in range(11):
        v = 0.43 - row * 0.026
        for col in range(12):
            x0 = hw + (col + 0.5 * (row % 2)) * hr * 1.75 + hr
            if x0 > W - hr:
                continue
            if rng.random() < row * 0.075:
                continue
            hexp = [(x0 + hr * 0.82 * math.cos(math.pi / 3 * j), y(v) + hr * 0.82 * math.sin(math.pi / 3 * j)) for j in range(6)]
            d.polygon(hexp, outline=255, width=max(1, lw - 1))
    for k in range(3):
        v0 = 0.07 + k * 0.022
        for j in range(12):
            x0 = hw + j * hw / 12
            d.line([(x0, y(v0)), (x0 + hw / 24, y(v0 + 0.014)), (x0 + hw / 12, y(v0))], fill=255, width=lw)
    return im.filter(ImageFilter.GaussianBlur(0.8 * S2))


# ---- The Enforcer: the face guard -----------------------------------------------------------


def face_guard(role, rig, surfaces, cfg):
    """An industrial welded face plate: gunmetal over the whole face from the brow to under the
    chin and back to the ears, cut with a narrow eye slit, standing 1.4 cm off the face, its
    surface reduced to a few dozen flat facets (plate steel, not a moulded face), 6 mm thick
    with a heavier jaw guard rim along its lower edge; vents, rivets and wear baked. Original."""
    Hf = head_frame(rig, surfaces)
    E = Hf["eye"]
    src_o = surfaces[0]
    o = src_o.copy()
    o.data = src_o.data.copy()
    for m in list(o.modifiers):
        o.modifiers.remove(m)
    link(o)
    o.name = f"{role}-faceguard"
    weld(o, 1e-4)
    P = S.verts(o)
    keep = []
    top = E[2] + cfg.get("guard_top", 0.055)
    bot = Hf["chin"] - cfg.get("guard_chin", 0.022)
    back = E[1] + cfg.get("guard_back", 0.05)
    for poly in o.data.polygons:
        cc = P[list(poly.vertices)].mean(0)
        keep.append(bot < cc[2] < top and cc[1] < back - 0.02 * max(0.0, (cc[2] - E[2]) / 0.05)
                    and np.array(poly.normal)[2] < 0.9)
    keep_faces(o, keep)
    comp = components(o)
    delete_verts(o, comp != np.bincount(comp).argmax())
    N = vertex_normals(o)
    S.set_verts(o, S.verts(o) + N * cfg.get("guard_stand", 0.014))
    bmask = boundary_mask(o)
    for _ in range(8):
        S.set_verts(o, S.relax(o, S.verts(o), iters=2, factor=0.5, mask=~bmask))
    smooth_boundary(o, 6, 0.5)
    Pm, _ = S.push_out(S.verts(o), Hf["tree"], cfg.get("guard_stand", 0.014) * 0.8, reach=0.06)
    S.set_verts(o, Pm)
    # The eye slit: a narrow band across both eyes.
    P = S.verts(o)
    slit_h, slit_w = cfg.get("guard_slit_h", 0.013), cfg.get("guard_slit_w", 0.058)
    keep = []
    for poly in o.data.polygons:
        cc = P[list(poly.vertices)].mean(0)
        dz = (cc[2] - E[2] - 0.002) / slit_h
        dx = cc[0] / slit_w
        keep.append(not (dz * dz + dx ** 8 < 1))
    keep_faces(o, keep)
    smooth_boundary(o, 3, 0.4)
    decimate(o, cfg.get("guard_faces", 220))
    clean(o)
    planar_uv(o)
    for p_ in o.data.polygons:
        p_.use_smooth = False  # facets
    return o


def jaw_rim(o, E, cfg):
    """Thicken the plate's lower edge into a jaw guard: the boundary loop below the cheeks
    pushed out and down a little (after solidify the rim reads as a heavier lip)."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.normal_update()
    for v in bm.verts:
        if v.is_boundary and v.co.z < E[2] - 0.05:
            v.co += v.normal * 0.006 + Vector((0, 0, -0.004))
    bm.to_mesh(o.data)
    bm.free()


def boundary_mask(o):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.verts.ensure_lookup_table()
    m = np.zeros(len(bm.verts), bool)
    for e in bm.edges:
        if e.is_boundary:
            for v in e.verts:
                m[v.index] = True
    bm.free()
    return m


def metal_shader(nt, cfg, part):
    """Gunmetal: dark, satin, worn to bare steel on its edges and high points, scratched; for the
    face guard horizontal breathing vents and rivets at its corners (from its planar UVs)."""
    pal = cfg["palette"]
    tc = node(nt, "ShaderNodeTexCoord")
    geo = node(nt, "ShaderNodeNewGeometry")
    edges = ramp(nt, geo.outputs["Pointiness"], [(0.5, (0, 0, 0)), (0.58, (1, 1, 1))])
    n1 = node(nt, "ShaderNodeTexNoise", Scale=40.0, Detail=8.0)
    nt.links.new(tc.outputs["Object"], n1.inputs["Vector"])
    big = node(nt, "ShaderNodeTexNoise", Scale=7.0, Detail=3.0)
    nt.links.new(tc.outputs["Object"], big.inputs["Vector"])
    # scratches: stretched noise lines
    sc = node(nt, "ShaderNodeTexWave", Scale=60.0, Distortion=8.0, Detail=4.0, _wave_type="BANDS")
    nt.links.new(tc.outputs["Object"], sc.inputs["Vector"])
    scratch = math_node(nt, "GREATER_THAN", sc.outputs["Fac"], 0.96)
    ao = node(nt, "ShaderNodeAmbientOcclusion", Distance=0.02, _samples=16, _only_local=True)
    gm = srgb(pal["metal"])
    steel = srgb(pal["metal_worn"])
    col = mix(nt, gm, (0, 0, 0), math_node(nt, "MULTIPLY", math_node(nt, "SUBTRACT", big.outputs["Fac"], 0.4), 0.5), "MULTIPLY")
    wear = math_node(nt, "MULTIPLY", edges.outputs["Color"], math_node(nt, "GREATER_THAN", n1.outputs["Fac"], 0.42))
    col = mix(nt, col, steel, math_node(nt, "ADD", wear, math_node(nt, "MULTIPLY", scratch, 0.6)))
    occl = ramp(nt, ao.outputs["AO"], [(0.4, (1, 1, 1)), (0.95, (0, 0, 0))])
    col = mix(nt, col, srgb(pal.get("grime", "#1A1B1A")), math_node(nt, "MULTIPLY", occl.outputs["Color"], 0.8))
    height = math_node(nt, "MULTIPLY", n1.outputs["Fac"], 0.2, clamp=False)
    if part == "guard":
        # vents: five horizontal slots across the mouth (planar UV: u across, v up)
        sep = node(nt, "ShaderNodeSeparateXYZ")
        nt.links.new(tc.outputs["UV"], sep.inputs["Vector"])
        u, v = sep.outputs["X"], sep.outputs["Y"]
        inband = math_node(nt, "MULTIPLY", math_node(nt, "GREATER_THAN", v, 0.2), math_node(nt, "LESS_THAN", v, 0.52))
        mid = math_node(nt, "LESS_THAN", math_node(nt, "ABSOLUTE", math_node(nt, "SUBTRACT", u, 0.5, clamp=False)), 0.17)
        stripes = math_node(nt, "GREATER_THAN", math_node(nt, "FRACT", math_node(nt, "MULTIPLY", v, 15.0, clamp=False)), 0.55)
        vent = math_node(nt, "MULTIPLY", math_node(nt, "MULTIPLY", inband, mid), stripes)
        col = mix(nt, col, (0.006, 0.006, 0.006), vent)
        # rivets: four round heads at the plate's sides
        riv = None
        for ru, rv in ((0.2, 0.62), (0.8, 0.62), (0.16, 0.3), (0.84, 0.3)):
            dx = math_node(nt, "SUBTRACT", u, ru, clamp=False)
            dy = math_node(nt, "SUBTRACT", v, rv, clamp=False)
            dd = math_node(nt, "ADD", math_node(nt, "MULTIPLY", dx, dx, clamp=False), math_node(nt, "MULTIPLY", dy, dy, clamp=False), clamp=False)
            one = math_node(nt, "LESS_THAN", dd, 0.00045)
            riv = one if riv is None else math_node(nt, "MAXIMUM", riv, one)
        col = mix(nt, col, steel, math_node(nt, "MULTIPLY", riv, 0.8))
        height = math_node(nt, "ADD", height, math_node(nt, "SUBTRACT", math_node(nt, "MULTIPLY", riv, 1.0), math_node(nt, "MULTIPLY", vent, 1.0), clamp=False), clamp=False)
    rough = math_node(nt, "ADD", math_node(nt, "MULTIPLY", n1.outputs["Fac"], 0.15), cfg.get("metal_rough", 0.46))
    rough = math_node(nt, "SUBTRACT", rough, math_node(nt, "MULTIPLY", wear, 0.12))
    metal = math_node(nt, "ADD", math_node(nt, "MULTIPLY", wear, 0.25), cfg.get("metal_metal", 0.6))
    bump = node(nt, "ShaderNodeBump", Strength=0.5, Distance=0.002)
    nt.links.new(height, bump.inputs["Height"])
    return {"color": col, "rough": rough, "metal": metal, "normal": bump.outputs["Normal"]}


def head_strap(role, rig, surfaces, cfg):
    """The face guard's strap: a band round the back of the head at the ears, 3 cm tall, just
    off the head (leather)."""
    Hf = head_frame(rig, surfaces)
    E = Hf["eye"]
    tree = Hf["tree"]
    C = np.array([0.0, E[1] + 0.06, E[2] - 0.02])
    cols, rows = 28, 3
    A = np.linspace(math.radians(70), math.radians(290), cols)
    G = np.zeros((rows, cols, 3))
    UV = np.zeros((rows, cols, 2))
    for r in range(rows):
        z = C[2] - 0.012 + 0.03 * r / (rows - 1) + 0.0
        for c, a in enumerate(A):
            d = np.array([math.sin(a), -math.cos(a), 0.0])
            o = np.array([C[0], C[1], z])
            hit = tree.ray_cast(Vector(o + d * 0.3), Vector(-d), 0.3)
            rad = (0.3 - hit[3]) if hit[0] is not None else 0.08
            G[r, c] = o + d * (rad + 0.004)
            UV[r, c] = (c / (cols - 1), r / (rows - 1))
    o = grid_object(f"{role}-strap", G, UV)
    recalc_normals(o)
    if (vertex_normals(o) * (S.verts(o) - C)).sum(1).mean() < 0:
        recalc_normals(o, inside=True)
    return o


# ---- The Enforcer: industrial shoulder plates ----------------------------------------------


def shoulder_plates(role, rig, arms, cfg):
    """Three overlapping steel lames over each shoulder (pauldrons), the top one over the
    shoulder's cap, each lower one tucked under the one above it, following the upper arm; 5 mm
    plate. Built round the arm's own axis (the T or A pose alike)."""
    J = S.bone_heads(rig)
    out = []
    for side, arm in zip(("Left", "Right"), arms):
        tree, _ = S.bvh_of([arm])
        a, b = J[f"{side}Arm"], J[f"{side}ForeArm"]
        t = (b - a) / np.linalg.norm(b - a)
        up = np.array([0, 0, 1.0])
        x1 = up - t * (up @ t); x1 /= np.linalg.norm(x1)
        y1 = np.cross(t, x1)
        lames = []
        for k, (s0, w, extra) in enumerate(((-0.045, 0.075, 0.024), (0.02, 0.06, 0.016), (0.065, 0.055, 0.008))):
            cols, rows = 16, 4
            G = np.zeros((rows, cols, 3))
            UV = np.zeros((rows, cols, 2))
            for r in range(rows):
                s = s0 + w * r / (rows - 1)
                for c in range(cols):
                    ang = math.radians(-105 + 210 * c / (cols - 1))
                    d = x1 * math.cos(ang) + y1 * math.sin(ang)
                    o = a + t * s
                    hit = tree.ray_cast(Vector(o + d * 0.3), Vector(-d), 0.3)
                    rad = (0.3 - hit[3]) if hit[0] is not None else 0.07
                    flare = 0.006 * (r / (rows - 1))  # each lame's lower edge stands out
                    G[r, c] = o + d * (rad + extra + flare)
                    UV[r, c] = ((k + c / (cols - 1)) / 3, r / (rows - 1))
            lame = grid_object(f"{role}-lame-{side}-{k}", G, UV)
            recalc_normals(lame)
            if (vertex_normals(lame) * (S.verts(lame) - a)).sum(1).mean() < 0:
                recalc_normals(lame, inside=True)
            lames.append(lame)
        for x in bpy.context.view_layer.objects:
            x.select_set(False)
        for l in lames:
            l.select_set(True)
        bpy.context.view_layer.objects.active = lames[0]
        bpy.ops.object.join()
        pl = bpy.context.view_layer.objects.active
        pl.name = f"{role}-plates-{side}"
        out.append(pl)
    return out


def forearm_texture(cfg, w=1024, h=512, seed=4):
    """The Enforcer's first-person forearm (the viewmodel's bare forearm, fitted-rifle-hands.ts:
    u round the arm with 0.5 toward the camera, v from the wrist at the bottom to the elbow at
    the top): his skin and the same ink as his third-person arms: chevrons at the wrist, the hex
    pattern fading up the forearm, a rivet band under the elbow."""
    from PIL import Image, ImageDraw, ImageFilter
    pal = cfg["palette"]
    rng = np.random.default_rng(seed)
    def hx(c):
        c = c.lstrip("#")
        return np.array([int(c[i:i + 2], 16) for i in (0, 2, 4)], np.float32) / 255
    def noise(n, k):
        a = rng.random((n, n * 2)).astype(np.float32)
        return np.asarray(Image.fromarray((a * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)).astype(np.float32) / 255 * k
    base = hx(pal["skin"])[None, None, :] * (0.92 + noise(6, 0.16)[..., None] + noise(40, 0.06)[..., None] - 0.06)
    base = base * (1 - noise(10, 0.1)[..., None]) + hx(pal.get("skin_red", "#A0624F"))[None, None, :] * noise(10, 0.1)[..., None]
    ink = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(ink)
    def y(v):
        return int((1 - v) * h)
    # chevrons at the wrist (all round)
    for k in range(3):
        v0 = 0.1 + k * 0.06
        for j in range(16):
            x0 = j * w / 16
            d.line([(x0, y(v0)), (x0 + w / 32, y(v0 + 0.04)), (x0 + w / 16, y(v0))], fill=235, width=6)
    # a gear on the visible side (u 0.5), over dotwork shading
    cx, cy = w * 0.5, y(0.52)
    R1, R2 = 0.16 * h, 0.125 * h
    teeth = 12
    pts = []
    for k in range(teeth * 4):
        a = k * math.pi / (teeth * 2)
        rr = R1 if (k % 4) in (1, 2) else R2
        pts.append((cx + rr * math.sin(a), cy - rr * math.cos(a)))
    for _ in range(1400):
        v = rng.uniform(0.3, 0.75)
        u = rng.uniform(0.3, 0.7) * w
        if rng.random() < 0.45:
            s_ = rng.uniform(1.0, 2.0)
            d.ellipse([u - s_, y(v) - s_, u + s_, y(v) + s_], fill=200)
    d.polygon(pts, fill=0)
    d.polygon(pts, outline=235, width=5)
    d.ellipse([cx - 0.07 * h, cy - 0.07 * h, cx + 0.07 * h, cy + 0.07 * h], outline=235, width=6)
    for k in range(6):
        a = k * math.pi / 3
        d.line([(cx + 0.025 * h * math.sin(a), cy - 0.025 * h * math.cos(a)),
                (cx + 0.07 * h * math.sin(a), cy - 0.07 * h * math.cos(a))], fill=235, width=5)
    # rivet band under the elbow
    d.rectangle([0, y(0.95), w, y(0.92)], fill=235)
    for k in range(20):
        x0 = (k + 0.5) * w / 20
        d.ellipse([x0 - 6, y(0.88) - 6, x0 + 6, y(0.88) + 6], fill=235)
    ink = ink.filter(ImageFilter.GaussianBlur(1.2))
    a = np.asarray(ink).astype(np.float32)[..., None] / 255 * 0.88
    col = base * (1 - a) + hx(pal.get("ink", "#1E2328"))[None, None, :] * a
    return Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8))
