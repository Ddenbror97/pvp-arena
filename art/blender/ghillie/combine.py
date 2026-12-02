"""Both fitted suits in one skin file, in the skin system's layout (character-skin-mesh.ts):
node "<rig>-rig" (the armature) with one skinned mesh "<rig>-outfit". Only the given LOD is kept
(the skin system draws one outfit; it has no LODs yet).

usage: python3.13 combine.py <police.glb> <terrorist.glb> <out.glb> [lod=0]
"""
import sys

import bpy

police, terrorist, out = sys.argv[1:4]
LOD = sys.argv[4] if len(sys.argv) > 4 else "0"
bpy.ops.wm.read_factory_settings(use_empty=True)
for rig, path in (("police", police), ("terrorist", terrorist)):
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.context.scene.objects if o not in before]
    for o in new:
        if o.type == "ARMATURE":
            o.name = o.data.name = f"{rig}-rig"
    for o in new:
        if o.type != "MESH":
            continue
        if o.name.startswith("Icosphere") or not o.name.startswith(f"ghillie-lod{LOD}"):
            bpy.data.objects.remove(o, do_unlink=True)
            continue
        o.name = o.data.name = f"{rig}-outfit"
        o["triangles"] = sum(len(p.vertices) - 2 for p in o.data.polygons)
        print(rig, "outfit triangles", o["triangles"])
bpy.ops.export_scene.gltf(
    filepath=out, export_format="GLB", export_animations=False, export_extras=True
)
print("WROTE", out)
