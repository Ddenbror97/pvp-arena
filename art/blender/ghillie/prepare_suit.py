"""Bake darlak97's "Full Ghillie Suits" (woodland layer W + base clothes) into static meshes.

usage: python3.13 prepare_suit.py <full/scene.gltf> <out.glb>
The source animates its layers' scale (an Alembic timeline); at frame 1 every layer is shown.
U and D (other textures on the same geometry) and Body1 (a second skin) are dropped.
"""
import sys

import bpy

src, out = sys.argv[1], sys.argv[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
scene = bpy.context.scene
scene.frame_set(1)
dg = bpy.context.evaluated_depsgraph_get()

keep = {
    "Full_Ghillie_2_W": "strips",
    "Full_Ghillie_Cap2": "hood",
    "Full_Ghillie_Top2": "top",
    "Full_GhillieTrousers2": "trousers",
    "Full_Ghillie_Gloves2": "gloves",
    "Full_Ghillie_boots2": "boots",
    "Body2": "body",
}
made = []
for o in list(scene.objects):
    if o.type != "MESH":
        continue
    tag = next((v for k, v in keep.items() if o.name.startswith(k)), None)
    if not tag:
        continue
    # Each layer is shown (scale 1) only in part of the timeline: take its first shown frame.
    for f in range(1, 240):
        scene.frame_set(f)
        if o.matrix_world.to_scale().length > 1e-3:
            break
    print("FRAME", o.name, f)
    dg = bpy.context.evaluated_depsgraph_get()
    e = o.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(e)
    me.transform(e.matrix_world)
    ob = bpy.data.objects.new(tag, me)
    made.append(ob)
for o in list(scene.objects):
    bpy.data.objects.remove(o, do_unlink=True)
for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)
for ob in made:
    scene.collection.objects.link(ob)
    z = [v.co.z for v in ob.data.vertices]
    x = [v.co.x for v in ob.data.vertices]
    print(f"PART {ob.name:9s} tris {sum(len(p.vertices) - 2 for p in ob.data.polygons):6d} z {min(z):.3f}..{max(z):.3f} x {min(x):.3f}..{max(x):.3f} mats {[m.name for m in ob.data.materials]}")
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_animations=False)
print("WROTE", out)
