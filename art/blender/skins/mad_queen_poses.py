"""
Renders of Mad Queen in the game's own poses (game-poses.json): the outfit posed exactly as the
layer and hole checks see it (gamepose.posed, the vertices as the game draws them), with its atlas.

  python mad_queen_poses.py -- <mad_queen.glb> <police|terrorist> <out prefix>
      [--poses idle,aim,run,crouch] [--views front:0,diag:35] [--size 560]
      [--centre 0,0,0.95] [--scale 2.1] [--mark <triangle ids>]
"""
import math
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamepose as GP
import skinlib as S
from glbedit import accessor as _raw_accessor, read_glb


def accessor(j, bin_, k):
    """An accessor as stored, normalised integers (skin_lods.mjs quantises UVs and weights) as
    floats in 0-1."""
    a = _raw_accessor(j, bin_, k)
    acc = j["accessors"][k]
    if acc.get("normalized"):
        return a.astype(np.float64) / np.iinfo(a.dtype).max
    return a

argv = sys.argv[sys.argv.index("--") + 1:]
GLB, ROLE, OUT = argv[0], argv[1], argv[2]


def opt(k, d):
    return argv[argv.index(k) + 1] if k in argv else d


POSES = opt("--poses", "idle,aim,run,crouch").split(",")
VIEWS = [(v.split(":")[0], float(v.split(":")[1])) for v in opt("--views", "front:0,diag:35").split(",")]
SIZE = int(opt("--size", "560"))
CENTRE = tuple(float(x) for x in opt("--centre", "0,0,0.95").split(","))
SCALE = float(opt("--scale", "2.1"))
MARK = [int(t) for t in opt("--mark", "").split(",") if t]


def material(j, bin_, prim, tmp):
    """The file's own atlas (colour, normal, metal-roughness) on a Principled BSDF."""
    m = bpy.data.materials.new("atlas")
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    gm = j["materials"][prim["material"]]
    pbr = gm.get("pbrMetallicRoughness", {})

    def image(tex, key):
        src = j["textures"][tex["index"]]
        im = j["images"][src.get("source", src.get("extensions", {}).get("EXT_texture_webp", {}).get("source"))]
        bv = j["bufferViews"][im["bufferView"]]
        ext = im["mimeType"].split("/")[1]
        p = os.path.join(tmp, f"{key}.{ext}")
        open(p, "wb").write(bytes(bin_[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]]))
        node = nt.nodes.new("ShaderNodeTexImage")
        node.image = bpy.data.images.load(p)
        if key != "color":
            node.image.colorspace_settings.name = "Non-Color"
        return node

    if "baseColorTexture" in pbr:
        nt.links.new(image(pbr["baseColorTexture"], "color").outputs[0], bsdf.inputs["Base Color"])
    if "metallicRoughnessTexture" in pbr:
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(image(pbr["metallicRoughnessTexture"], "mr").outputs[0], sep.inputs[0])
        nt.links.new(sep.outputs[1], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs[2], bsdf.inputs["Metallic"])
    if "normalTexture" in gm:
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(image(gm["normalTexture"], "normal").outputs[0], nm.inputs["Color"])
        nt.links.new(nm.outputs[0], bsdf.inputs["Normal"])
    return m


def main():
    S.reset()
    j, bin_ = read_glb(GLB)
    tmp = os.path.join(os.path.dirname(os.path.abspath(OUT)), "_pose_tex")
    os.makedirs(tmp, exist_ok=True)
    node = next(n for n in j["nodes"] if n.get("name") == f"{ROLE}-outfit")
    prim = j["meshes"][node["mesh"]]["primitives"][0]
    att = prim["attributes"]
    P = accessor(j, bin_, att["POSITION"]).astype(np.float64)
    UV = accessor(j, bin_, att["TEXCOORD_0"]).astype(np.float64)
    Jt = accessor(j, bin_, att["JOINTS_0"]).astype(np.int64)
    Wt = accessor(j, bin_, att["WEIGHTS_0"]).astype(np.float64)
    I = accessor(j, bin_, prim["indices"]).astype(np.int64).reshape(-1, 3)
    names = [j["nodes"][k]["name"] for k in j["skins"][node["skin"]]["joints"]]
    mat = material(j, bin_, prim, tmp)
    files = []
    for pose in POSES:
        Q = P if pose == "rest" else GP.posed(P, Jt, Wt, names, ROLE, pose)[0]
        # glTF y up -> Blender z up, facing -y (the file faces +z; the game turns it to face -z).
        V = np.stack([Q[:, 0], -Q[:, 2], Q[:, 1]], 1) if pose == "rest" else np.stack([-Q[:, 0], Q[:, 2], Q[:, 1]], 1)
        me = bpy.data.meshes.new(f"posed-{pose}")
        me.from_pydata(V.tolist(), [], I.tolist())
        uvl = me.uv_layers.new(name="UVMap")
        lv = np.empty(len(me.loops), int)
        me.loops.foreach_get("vertex_index", lv)
        uv = UV[lv].copy()
        uv[:, 1] = 1 - uv[:, 1]
        uvl.data.foreach_set("uv", uv.astype(np.float32).ravel())
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
        me.materials.append(mat)
        if MARK:  # triangles to show in green (a check's finds)
            mk = bpy.data.materials.get("mark") or bpy.data.materials.new("mark")
            mk.use_nodes = True
            mk.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0, 1, 0, 1)
            mk.node_tree.nodes["Principled BSDF"].inputs["Emission Color"].default_value = (0, 1, 0, 1)
            mk.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 2.0
            me.materials.append(mk)
            idx = np.zeros(len(me.polygons), int)
            idx[[t for t in MARK if t < len(idx)]] = 1
            me.polygons.foreach_set("material_index", idx)
        o = bpy.data.objects.new(f"posed-{pose}", me)
        bpy.context.scene.collection.objects.link(o)
        for other in bpy.data.objects:
            if other.type == "MESH":
                other.hide_render = other is not o
        files += S.render_views(f"{OUT}-{pose}", views=VIEWS, centre=CENTRE, scale=SCALE, size=SIZE,
                                engine="CYCLES", samples=12)
    S.montage(files, f"{OUT}.png", cols=min(len(files), 6))
    print("WROTE", f"{OUT}.png")


main()
