"""Fit the static ghillie suit onto a game character's skeleton (Blender 5.3, bpy).

usage: python3.13 fit.py <character.glb> <suit-static.glb> <out.blend|out.glb> <scale> <dx,dy,dz>

1. The suit (T-pose, its own units) is scaled and moved onto the character.
2. A copy of the character's skeleton is posed to the suit's pose: each upper arm aims at the
   suit's wrist and the arm chain is scaled to reach it (Police: T-pose, arms a little lower;
   Terrorist: A-pose raised to the suit's T).
3. The character's own skin weights are copied onto the suit from its body in that pose
   (nearest face, interpolated), cut to 4 influences and normalised.
4. The suit is carried from that pose back to the character's bind pose by those weights,
   then bound to the character's real skeleton (same bones, same bind pose).
The character's own meshes are removed: the suit replaces the body (spec §14: no duplicate
character underneath).
"""
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

char_path, suit_path, out = sys.argv[1], sys.argv[2], sys.argv[3]
S = float(sys.argv[4])
D = Vector(float(x) for x in sys.argv[5].split(","))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=char_path)
arm = next(o for o in scene.objects if o.type == "ARMATURE")
body = [o for o in scene.objects if o.type == "MESH" and o.vertex_groups]
for o in list(scene.objects):
    if o.name.startswith("Icosphere"):
        bpy.data.objects.remove(o, do_unlink=True)
before = set(scene.objects)
bpy.ops.import_scene.gltf(filepath=suit_path)
suit = [o for o in scene.objects if o not in before and o.type == "MESH"]
for o in suit:
    o.matrix_world = Matrix.Translation(D) @ Matrix.Scale(S, 4) @ o.matrix_world
bpy.context.view_layer.update()


def verts(o):
    return np.array([o.matrix_world @ v.co for v in o.data.vertices])


# --- suit landmarks (world, after scaling) -------------------------------------------------
sb = verts(next(o for o in suit if o.name.startswith("body")))
gl = verts(next(o for o in suit if o.name.startswith("gloves")))


def wrist(side):
    """Where the glove begins: the inner end of the glove's hand part on that side."""
    g = gl[gl[:, 0] * side > 0]
    far = g[g[:, 0] * side > np.abs(g[:, 0]).max() * 0.82]
    x = far[:, 0].min() if side > 0 else far[:, 0].max()
    near = far[np.abs(far[:, 0] - x) < 0.04]
    return Vector((x, near[:, 1].mean(), near[:, 2].mean()))


W = {"Left": wrist(1), "Right": wrist(-1)}
print("SUIT wrists", {k: tuple(round(c, 3) for c in v) for k, v in W.items()})

# --- pose a copy of the skeleton to the suit ----------------------------------------------
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode="POSE")
pb = arm.pose.bones
for side in ("Left", "Right"):
    a = pb[f"{side}Arm"]
    hand = arm.data.bones[f"{side}Hand"]
    h = arm.matrix_world @ arm.data.bones[f"{side}Arm"].head_local
    w = arm.matrix_world @ hand.head_local
    target = W[side]
    # rotate the upper arm so the shoulder-to-wrist line points at the suit's wrist
    cur = (w - h).normalized()
    want = (target - h).normalized()
    q = cur.rotation_difference(want)
    rest = arm.matrix_world @ arm.data.bones[f"{side}Arm"].matrix_local
    m = Matrix.Translation(h) @ q.to_matrix().to_4x4() @ Matrix.Translation(-h) @ rest
    a.matrix = arm.matrix_world.inverted() @ m
    bpy.context.view_layer.update()
    k = (target - h).length / (w - h).length
    a.scale = (k, k, k)
    pb[f"{side}Hand"].scale = (1 / k, 1 / k, 1 / k)
    print(f"POSE {side}: aim {q.angle * 57.3:.1f} deg, arm length x{k:.3f}")
bpy.context.view_layer.update()
bpy.ops.object.mode_set(mode="OBJECT")

# --- copy the body's weights onto the suit (body in the suit's pose) ----------------------
src = []
for o in body:
    e = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = bpy.data.meshes.new_from_object(e)
    me.transform(o.matrix_world)
    so = bpy.data.objects.new("src-" + o.name, me)
    scene.collection.objects.link(so)
    for g in o.vertex_groups:
        so.vertex_groups.new(name=g.name)
    # new_from_object keeps the weights in the mesh; groups by index line up with the names.
    src.append(so)
bpy.ops.object.select_all(action="DESELECT")
for so in src:
    so.select_set(True)
bpy.context.view_layer.objects.active = src[0]
if len(src) > 1:
    bpy.ops.object.join()
source = bpy.context.view_layer.objects.active

for o in suit:
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    me = o.data
    me.transform(o.matrix_world)
    o.matrix_world = Matrix.Identity(4)
    for g in source.vertex_groups:
        o.vertex_groups.new(name=g.name)
    mod = o.modifiers.new("dt", "DATA_TRANSFER")
    mod.object = source
    mod.use_vert_data = True
    mod.data_types_verts = {"VGROUP_WEIGHTS"}
    mod.vert_mapping = "POLYINTERP_NEAREST"
    mod.layers_vgroup_select_src = "ALL"
    mod.layers_vgroup_select_dst = "NAME"
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
    bpy.ops.object.vertex_group_normalize_all(group_select_mode="ALL", lock_active=False)
    for g in list(o.vertex_groups):  # drop empty groups
        if not any(g.index in [x.group for x in v.groups] for v in me.vertices):
            o.vertex_groups.remove(g)
    unw = sum(1 for v in me.vertices if not v.groups)
    print(f"WEIGHTS {o.name}: groups {len(o.vertex_groups)}, unweighted {unw}")
bpy.data.objects.remove(source, do_unlink=True)

# --- carry the suit from the suit's pose back to the bind pose ----------------------------
# The skeleton's current pose is the suit's pose P. A skeleton whose rest is P, posed back to
# the bind pose R, moves the suit from P to R.
tmp = arm.copy()
tmp.data = arm.data.copy()
scene.collection.objects.link(tmp)
bpy.ops.object.select_all(action="DESELECT")
bpy.context.view_layer.objects.active = tmp
tmp.select_set(True)
bpy.ops.object.mode_set(mode="POSE")
bpy.ops.pose.armature_apply(selected=False)
# pose tmp so each bone lands on its bind-pose place (parents first)
def depth(b):
    n = 0
    while b.parent:
        b, n = b.parent, n + 1
    return n
for b in sorted(tmp.pose.bones, key=lambda b: depth(b.bone)):
    b.matrix = arm.data.bones[b.name].matrix_local.copy()
    bpy.context.view_layer.update()
bpy.ops.object.mode_set(mode="OBJECT")
for o in suit:
    mod = o.modifiers.new("back", "ARMATURE")
    mod.object = tmp
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.modifier_apply(modifier="back")
bpy.data.objects.remove(tmp, do_unlink=True)

# real skeleton back to its bind pose; bind the suit to it
for b in arm.pose.bones:
    b.matrix_basis = Matrix.Identity(4)
for o in body:
    bpy.data.objects.remove(o, do_unlink=True)
for o in suit:
    o.parent = arm
    o.matrix_parent_inverse = arm.matrix_world.inverted()
    mod = o.modifiers.new("Armature", "ARMATURE")
    mod.object = arm
bpy.context.view_layer.update()

tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in suit)
print("FIT done: suit triangles", tris)
if out.endswith(".blend"):
    bpy.ops.wm.save_as_mainfile(filepath=out)
else:
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_animations=False)
print("WROTE", out)
