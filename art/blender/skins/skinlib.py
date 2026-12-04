"""
Shared helpers for the character skin build (build_skin.py): load the game's rigged character,
load a downloaded garment, warp the garment from its own landmarks onto the rig's joints, keep it
off the body, transfer the body's skin weights, and pose the rig for checks.

Everything runs in Blender's space after glTF import: metres, z up, the character facing -y.
"""
import re
import bpy, bmesh, json, math, os
import numpy as np
from mathutils import Vector, Matrix, Quaternion
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def outfit_level(o, role, lod=0):
    """Whether `o` is the skin's outfit mesh for `role` at level of detail `lod` (skin_lods.mjs:
    "<role>-outfit" is the full one, "<role>-lod<N>-outfit" the lighter ones), so a check never
    draws two levels at once (they would cover each other's holes)."""
    if o.type != "MESH":
        return False
    if lod:
        return re.match(rf"{role}-lod{lod}-outfit", o.name) is not None
    return o.name.startswith(role) and re.search(r"-lod\d+-outfit", o.name) is None


ROBE_BONE = re.compile(r"^robe_[A-Z]\d$")
EAR_BONE = re.compile(r"^ear_[A-Z]\d$")


def fold_robe(o):
    """The Champion's robe chains (robe_*: cosmetic bones the game hangs from the hips and swings,
    character-cloak.ts) at rest for a check on the base skeleton, which has no such bones: their
    weights moved to Hips, where the chains hang from (otherwise the armature would drop them
    and the skirt would follow the thighs alone). Battle Bunny's ear chains (ear_*, hung from Head,
    character-ears.ts) the same way into Head."""
    for pattern, parent in ((ROBE_BONE, "Hips"), (EAR_BONE, "Head")):
        groups = [g for g in o.vertex_groups if pattern.match(g.name)]
        if not groups:
            continue
        to = o.vertex_groups.get(parent) or o.vertex_groups.new(name=parent)
        idx = {g.index for g in groups}
        for v in o.data.vertices:
            w = sum(g.weight for g in v.groups if g.group in idx)
            if w > 0:
                to.add([v.index], w, "ADD")
        for g in groups:
            o.vertex_groups.remove(g)


def import_gltf(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)
    for o in new:
        if o.animation_data:
            o.animation_data_clear()
    # Sketchfab preview spheres and empties.
    for o in list(new):
        if o.type == "MESH" and (o.name.startswith("Icosphere") or not o.data.materials):
            new.remove(o)
            bpy.data.objects.remove(o)
    return new


def bake_world(objs):
    """Apply every object's world transform to its data and unparent (garments only)."""
    out = []
    for o in objs:
        if o.type != "MESH":
            continue
        mw = o.matrix_world.copy()
        o.parent = None
        o.data.transform(mw)
        o.matrix_world = Matrix.Identity(4)
        out.append(o)
    for o in list(bpy.data.objects):
        if o.type == "EMPTY" and not o.children:
            bpy.data.objects.remove(o)
    return out


def verts(o):
    n = len(o.data.vertices)
    a = np.empty(n * 3)
    o.data.vertices.foreach_get("co", a)
    a = a.reshape(n, 3)
    mw = np.array(o.matrix_world)
    return a @ mw[:3, :3].T + mw[:3, 3]


def set_verts(o, P):
    mw = np.array(o.matrix_world.inverted())
    L = P @ mw[:3, :3].T + mw[:3, 3]
    o.data.vertices.foreach_set("co", L.ravel())
    o.data.update()


def bone_heads(rig):
    return {b.name: np.array(rig.matrix_world @ b.head_local) for b in rig.data.bones}


# --- Stage 1: landmark warp ---------------------------------------------------------------

SEGMENTS = {
    # name: (from landmark, to landmark), which garments use it
    "torso": ("Hips", "Neck"),
    "LeftUpperArm": ("LeftArm", "LeftForeArm"),
    "LeftLowerArm": ("LeftForeArm", "LeftHand"),
    "RightUpperArm": ("RightArm", "RightForeArm"),
    "RightLowerArm": ("RightForeArm", "RightHand"),
    "LeftThigh": ("LeftUpLeg", "LeftLeg"),
    "LeftShin": ("LeftLeg", "LeftFoot"),
    "RightThigh": ("RightUpLeg", "RightLeg"),
    "RightShin": ("RightLeg", "RightFoot"),
}
TOP_SEGMENTS = ["torso", "LeftUpperArm", "LeftLowerArm", "RightUpperArm", "RightLowerArm"]
LEG_SEGMENTS = ["torso", "LeftThigh", "LeftShin", "RightThigh", "RightShin"]


def mirrored(landmarks):
    out = {k: np.array(v, float) for k, v in landmarks.items()}
    for k, v in list(out.items()):
        if k.startswith("Left"):
            out["Right" + k[4:]] = v * np.array([-1, 1, 1])
    return out


def rotation_between(a, b):
    a = a / np.linalg.norm(a)
    b = b / np.linalg.norm(b)
    q = Vector(a).rotation_difference(Vector(b))
    return np.array(q.to_matrix())


def segment_transform(sa, sb, ta, tb):
    """src segment -> target segment: rotate the axis onto the target's, scale along it."""
    ds, dt = sb - sa, tb - ta
    R = rotation_between(ds, dt)
    k = np.linalg.norm(dt) / np.linalg.norm(ds)
    u = ds / np.linalg.norm(ds)
    S = np.eye(3) + (k - 1) * np.outer(u, u)  # stretch along the source axis only
    A = R @ S
    return A, ta - A @ sa


def point_segment_distance(P, a, b):
    ab = b - a
    t = np.clip(((P - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(P - (a + t[:, None] * ab), axis=1), t


def seam_side(P, seam, side):
    """0 on the torso's side of a sleeve seam, 1 on the sleeve's: the seam is a polyline of
    (x, z) points for the left side (x > 0), mirrored for the right; a 3 cm soft band."""
    xs = np.array([p[0] for p in seam], float)
    zs = np.array([p[1] for p in seam], float)
    order = np.argsort(zs)
    edge = np.interp(P[:, 2], zs[order], xs[order])
    d = P[:, 0] * side - edge
    t = np.clip((d + 0.01) / 0.03, 0, 1)
    return t * t * (3 - 2 * t)


def warp(P, src, dst, names, sharp=6.0, pad=0.025, seam=None):
    """Linear-blend warp: each vertex blends the segment transforms by inverse distance; with a
    sleeve seam, the arms' transforms act only beyond it and the torso's only inside it."""
    W, X = [], []
    arm = None
    if seam is not None:
        arm = {"Left": seam_side(P, seam, 1), "Right": seam_side(P, seam, -1)}
    for n in names:
        a, b = SEGMENTS[n]
        d, _ = point_segment_distance(P, src[a], src[b])
        w = 1.0 / (d + pad) ** sharp
        if arm is not None:
            if n == "torso":
                w = w * (1 - np.maximum(arm["Left"], arm["Right"])) + 1e-12
            elif "Arm" in n:
                w = w * arm["Left" if n.startswith("Left") else "Right"]
        W.append(w)
        A, t = segment_transform(src[a], src[b], dst[a], dst[b])
        X.append(P @ A.T + t)
    W = np.array(W)
    W /= W.sum(0)
    return np.einsum("sn,snk->nk", W, np.array(X))


# --- Stage 2: keep the garment off the kept body ------------------------------------------


def bvh_of(objs):
    bm = bmesh.new()
    for o in objs:
        m = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        m2 = m.copy()
        m2.transform(o.matrix_world)
        bm.from_mesh(m2)
        bpy.data.meshes.remove(m2)
        o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh_clear()
    bm.normal_update()
    return BVHTree.FromBMesh(bm), bm


def push_out(P, tree, margin, reach=0.06, mask=None):
    """Move points inside (or within `margin` of) a surface out along its normal."""
    out = P.copy()
    moved = np.zeros(len(P), bool)
    for i, p in enumerate(P):
        if mask is not None and not mask[i]:
            continue
        hit = tree.find_nearest(Vector(p), reach)
        if hit[0] is None:
            continue
        loc, nor = np.array(hit[0]), np.array(hit[1])
        d = (p - loc) @ nor
        if d < margin:
            out[i] = p + (margin - d) * nor
            moved[i] = True
    return out, moved


def relax(o, P, iters=2, factor=0.5, mask=None):
    """Laplacian smoothing of moved points (vertex neighbours from the mesh edges)."""
    n = len(P)
    nbr = [[] for _ in range(n)]
    for e in o.data.edges:
        a, b = e.vertices
        nbr[a].append(b)
        nbr[b].append(a)
    for _ in range(iters):
        Q = P.copy()
        for i in range(n):
            if (mask is not None and not mask[i]) or not nbr[i]:
                continue
            Q[i] = P[i] * (1 - factor) + P[nbr[i]].mean(0) * factor
        P = Q
    return P


# --- Weights ------------------------------------------------------------------------------


def transfer_weights(dst, src, rig, smooth=2, limit=4):
    """Copy the body's skin weights onto `dst` (nearest face, interpolated), smooth, limit."""
    for g in src.vertex_groups:
        if g.name not in dst.vertex_groups:
            dst.vertex_groups.new(name=g.name)
    bpy.context.view_layer.objects.active = dst
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    dst.select_set(True)
    mod = dst.modifiers.new("wt", "DATA_TRANSFER")
    mod.object = src
    mod.use_vert_data = True
    mod.data_types_verts = {"VGROUP_WEIGHTS"}
    mod.vert_mapping = "POLYINTERP_NEAREST"
    mod.layers_vgroup_select_src = "ALL"
    mod.layers_vgroup_select_dst = "NAME"
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
    bpy.ops.object.vertex_group_clean(group_select_mode="ALL", limit=0.01)
    if smooth:
        bpy.ops.object.vertex_group_smooth(group_select_mode="ALL", factor=0.5, repeat=smooth)
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=limit)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    # Drop empty groups.
    used = set()
    for v in dst.data.vertices:
        for g in v.groups:
            if g.weight > 0:
                used.add(g.group)
    unused = [g.name for g in dst.vertex_groups if g.index not in used]
    for name in unused:  # by name: removing a group renumbers the ones after it
        dst.vertex_groups.remove(dst.vertex_groups[name])
    mod = dst.modifiers.new("Armature", "ARMATURE")
    mod.object = rig


def dominant_bone(o):
    names = {g.index: g.name for g in o.vertex_groups}
    out = []
    for v in o.data.vertices:
        best = max(v.groups, key=lambda g: g.weight, default=None)
        out.append(names[best.group] if best else None)
    return out


def check_weights(o, allowed=None):
    """No unweighted vertices; sums are 1; at most 4 influences; only allowed bones."""
    names = {g.index: g.name for g in o.vertex_groups}
    bad = {"unweighted": 0, "sum": 0, "over4": 0, "foreign": set()}
    for v in o.data.vertices:
        ws = [g for g in v.groups if g.weight > 1e-4]
        if not ws:
            bad["unweighted"] += 1
            continue
        if abs(sum(g.weight for g in ws) - 1) > 0.01:
            bad["sum"] += 1
        if len(ws) > 4:
            bad["over4"] += 1
        if allowed is not None:
            for g in ws:
                if names[g.group] not in allowed:
                    bad["foreign"].add(names[g.group])
    bad["foreign"] = sorted(bad["foreign"])
    return bad


# --- Posing for checks --------------------------------------------------------------------


def pose(rig, rotations):
    """rotations: {bone: (x, y, z) degrees, applied in the bone's local space}."""
    for pb in rig.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = (0, 0, 0)
        pb.location = (0, 0, 0)
    for name, deg in rotations.items():
        pb = rig.pose.bones.get(name)
        if pb:
            pb.rotation_euler = tuple(math.radians(d) for d in deg)
    bpy.context.view_layer.update()


def world_rotate(rig, name, axis, deg):
    """Rotate a pose bone about a world axis through its head (composes with what is there)."""
    pb = rig.pose.bones[name]
    bpy.context.view_layer.update()
    R = Matrix.Rotation(math.radians(deg), 4, Vector(axis))
    M = rig.matrix_world.inverted() @ R @ rig.matrix_world
    head = pb.matrix.translation.copy()
    m = pb.matrix.copy()
    m.translation = (0, 0, 0)
    m = M @ m
    m.translation = head
    pb.matrix = m
    bpy.context.view_layer.update()


# --- Renders for checks -------------------------------------------------------------------


def render_views(out_prefix, views=(("front", 0), ("side", 90), ("back", 180), ("diag", 35)),
                 centre=(0, 0, 0.9), scale=2.0, size=480, engine="BLENDER_WORKBENCH", elev=0.0,
                 samples=12):
    sc = bpy.context.scene
    sc.render.engine = engine
    sc.render.resolution_x = sc.render.resolution_y = size
    sc.render.film_transparent = False
    if engine == "CYCLES":
        sc.cycles.samples = samples
        sc.cycles.device = "CPU"
        if not sc.world:
            sc.world = bpy.data.worlds.new("w")
        sc.world.use_nodes = True
        bg = sc.world.node_tree.nodes["Background"]
        bg.inputs[0].default_value = (0.62, 0.64, 0.68, 1)
        bg.inputs[1].default_value = 0.9
        if "key" not in bpy.data.objects:
            for nm, rot, en in (("key", (50, 0, 35), 3.5), ("fill", (60, 0, 210), 1.2)):
                L = bpy.data.lights.new(nm, "SUN")
                L.energy = en
                lo = bpy.data.objects.new(nm, L)
                sc.collection.objects.link(lo)
                lo.rotation_euler = tuple(math.radians(r) for r in rot)
    else:
        sc.display.shading.color_type = "TEXTURE"
        sc.display.shading.light = "STUDIO"
        sc.display.shading.show_cavity = True
    cam = bpy.data.objects.get("check-cam")
    if not cam:
        cam = bpy.data.objects.new("check-cam", bpy.data.cameras.new("check-cam"))
        sc.collection.objects.link(cam)
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = scale
    sc.camera = cam
    files = []
    c = Vector(centre)
    for name, deg in views:
        a = math.radians(deg)
        e = math.radians(elev)
        d = 6
        cam.location = c + Vector((d * math.sin(a) * math.cos(e), -d * math.cos(a) * math.cos(e), d * math.sin(e)))
        cam.rotation_euler = (math.radians(90) - e, 0, a)
        f = f"{out_prefix}_{name}.png"
        sc.render.filepath = f
        bpy.ops.render.render(write_still=True)
        files.append(f)
    return files


def montage(files, out, cols=None):
    from PIL import Image
    ims = [Image.open(f) for f in files]
    cols = cols or len(ims)
    rows = (len(ims) + cols - 1) // cols
    w, h = ims[0].size
    M = Image.new("RGB", (w * cols, h * rows), (200, 200, 200))
    for i, im in enumerate(ims):
        M.paste(im.convert("RGB"), ((i % cols) * w, (i // cols) * h))
    M.save(out)
    return out
