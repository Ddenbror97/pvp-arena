"""Build a Woodland Ghillie character GLB from a fitted suit (fit.py output).

usage: python3.13 build_glb.py <fit.glb> <basecolor.png> <normal.png> <out.glb> [lod fractions 1,0.3,0.08]

- All strip/leaf cards (strips, hood, top, trousers, gloves, boots: ~10,700 small islands) are
  one mesh on ONE material ("woodland-ghillie": the atlas, its normal map, rough fabric,
  double-sided, opaque).
- The plain base body under them is kept as the under-suit (826 triangles): gaps between
  strips show camo cloth, never skin. Its UVs are moved into a plain camo part of the atlas.
- LODs: `ghillie-lod0/1/2` keep a share of the cards, the biggest first (an area-weighted
  draw with a fixed seed, so builds repeat), each with the under-suit. Same skeleton,
  same material.
"""
import random
import sys

import bpy  # noqa: I001 (bmesh needs bpy loaded first)
import bmesh

src, bc_path, nrm_path, out = sys.argv[1:5]
fractions = [float(x) for x in (sys.argv[5] if len(sys.argv) > 5 else "1,0.3,0.08").split(",")]
# Team armbands (5v5: Police and Terrorist must still be told apart): the atlas swatch to use.
TEAM = sys.argv[6] if len(sys.argv) > 6 else None
SWATCH_U = {"police": 0.035, "terrorist": 0.105}

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
scene = bpy.context.scene
for o in list(scene.objects):
    if o.name.startswith("Icosphere"):
        bpy.data.objects.remove(o, do_unlink=True)
arm = next(o for o in scene.objects if o.type == "ARMATURE")
meshes = [o for o in scene.objects if o.type == "MESH"]
body = next(o for o in meshes if o.data.materials and o.data.materials[0].name.startswith("Body"))
cards = [o for o in meshes if o is not body]

# --- one material ---------------------------------------------------------------------------
mat = bpy.data.materials.new("woodland-ghillie")
mat.use_nodes = True
nt = mat.node_tree
bsdf = nt.nodes["Principled BSDF"]
bsdf.inputs["Roughness"].default_value = 0.92
bsdf.inputs["Metallic"].default_value = 0.0
img = nt.nodes.new("ShaderNodeTexImage")
img.image = bpy.data.images.load(bc_path)
nt.links.new(img.outputs["Color"], bsdf.inputs["Base Color"])
nimg = nt.nodes.new("ShaderNodeTexImage")
nimg.image = bpy.data.images.load(nrm_path)
nimg.image.colorspace_settings.name = "Non-Color"
nmap = nt.nodes.new("ShaderNodeNormalMap")
nmap.inputs["Strength"].default_value = 0.8
nt.links.new(nimg.outputs["Color"], nmap.inputs["Color"])
nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
mat.use_backface_culling = False


def select_only(objs, active):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active


# --- the cards as one mesh ---------------------------------------------------------------
for o in cards:
    o.data.materials.clear()
    o.data.materials.append(mat)
select_only(cards, cards[0])
bpy.ops.object.join()
cards = bpy.context.view_layer.objects.active
cards.name = "cards"

# --- the under-suit: plain camo, no skin ----------------------------------------------------
body.data.materials.clear()
body.data.materials.append(mat)
uv = body.data.uv_layers.active.data
for l in uv:  # into the atlas's plain camo band (u 0.22-0.80, v 0.35-0.65 from the top)
    u, v = l.uv
    l.uv = (0.22 + u * 0.58, 1 - (0.35 + (1 - v) * 0.30))
body.name = "under"


def card_islands(o):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.faces.ensure_lookup_table()
    seen, islands = set(), []
    for f in bm.faces:
        if f.index in seen:
            continue
        stack, faces, area = [f], [], 0.0
        seen.add(f.index)
        while stack:
            g = stack.pop()
            faces.append(g.index)
            area += g.calc_area()
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen:
                        seen.add(h.index)
                        stack.append(h)
        islands.append((area, faces))
    bm.free()
    return islands


def armbands(team):
    """A band of team-coloured tape round each upper arm, over the strips (as tape is wrapped
    on a ghillie for force-on-force exercises). Bound to the upper-arm bone; the swatch in the
    atlas gives its colour, so it shares the suit's one material and draw."""
    import math

    import numpy as np

    co = np.array([v.co for v in cards.data.vertices])
    bm = bmesh.new()
    uv_l = bm.loops.layers.uv.new("UVMap")
    deform = bm.verts.layers.deform.verify()
    for side in ("Left", "Right"):
        a = arm.matrix_world @ arm.data.bones[f"{side}Arm"].head_local
        b = arm.matrix_world @ arm.data.bones[f"{side}ForeArm"].head_local
        axis = (b - a).normalized()
        c = a + (b - a) * 0.42  # a little above mid upper arm
        # radius: most of the strip cloud there, so the tape sits on the strips
        rel = co - np.array(c)
        along = rel @ np.array(axis)
        near = rel[np.abs(along) < 0.04]
        radial = np.linalg.norm(near - np.outer(near @ np.array(axis), np.array(axis)), axis=1)
        r = float(np.quantile(radial[radial < 0.2], 0.45)) + 0.006
        u = axis.orthogonal().normalized()
        w = axis.cross(u)
        g = 0 if side == "Left" else 1  # the band object's own groups (below)
        ring = []
        for k in range(18):
            t = 2 * math.pi * k / 18
            d = u * math.cos(t) + w * math.sin(t)
            for h in (-0.028, 0.028):
                v = bm.verts.new(c + axis * h + d * r)
                v[deform][g] = 1.0
                ring.append(v)
        for k in range(18):
            v0, v1 = ring[2 * k], ring[2 * k + 1]
            v2, v3 = ring[(2 * k + 3) % 36], ring[(2 * k + 2) % 36]
            f = bm.faces.new((v0, v1, v2, v3))
            for loop in f.loops:
                loop[uv_l].uv = (SWATCH_U[team], 1 - 0.015)
        print(f"ARMBAND {side}: radius {r:.3f} m")
    me = bpy.data.meshes.new("armbands")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("armbands", me)
    scene.collection.objects.link(ob)
    for gname in ("LeftArm", "RightArm"):  # indices 0 and 1, as written above
        ob.vertex_groups.new(name=gname)
    ob.data.materials.append(mat)
    return ob


band = armbands(TEAM) if TEAM else None

islands = card_islands(cards)
rng = random.Random(20261201)
# area-weighted order: an island's key is u^(1/area) (weighted sampling without replacement)
order = sorted(islands, key=lambda it: -(rng.random() ** (1.0 / max(it[0], 1e-9))))
total_faces = sum(len(f) for _, f in islands)
lods = []
for i, frac in enumerate(fractions):
    keep_faces = set()
    budget = frac * total_faces
    n = 0
    for area, faces in order:
        if n >= budget:
            break
        keep_faces.update(faces)
        n += len(faces)
    c = cards.copy()
    c.data = cards.data.copy()
    scene.collection.objects.link(c)
    bm = bmesh.new()
    bm.from_mesh(c.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index not in keep_faces], context="FACES")
    bm.to_mesh(c.data)
    bm.free()
    b = body.copy()
    b.data = body.data.copy()
    scene.collection.objects.link(b)
    parts = [c, b]
    if band:
        bd = band.copy()
        bd.data = band.data.copy()
        scene.collection.objects.link(bd)
        parts.append(bd)
    select_only(parts, c)
    bpy.ops.object.join()
    lod = bpy.context.view_layer.objects.active
    lod.name = f"ghillie-lod{i}"
    lod.data.name = lod.name
    lod.parent = arm
    if not any(m.type == "ARMATURE" for m in lod.modifiers):
        m = lod.modifiers.new("Armature", "ARMATURE")
        m.object = arm
    tris = sum(len(p.vertices) - 2 for p in lod.data.polygons)
    print(f"LOD{i}: keep {frac:.2f} of cards -> {tris} triangles")
    lods.append(lod)
bpy.data.objects.remove(cards, do_unlink=True)
bpy.data.objects.remove(body, do_unlink=True)
if band:
    bpy.data.objects.remove(band, do_unlink=True)
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_animations=False, export_image_format="AUTO")
print("WROTE", out)
