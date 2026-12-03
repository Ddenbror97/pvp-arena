"""
Whiskey Rose in every one of the game's poses (game-poses.json: the bone matrices of the game's
own characters and update loop: idle, aim, run, sprint, strafe, crouch, crouch-walk, reload,
prone, crawl, swim, canopy, bike, zip, jump, death), per rig, from the built GLB as the game
binds it:

  see-through  lines from points on the body's axes (the spine, each arm and leg; points inside the
               body) out in all directions; one that meets no surface means a viewer far off that
               way looks into the character (a hole);
  poke-through each layer that lies under another at rest (the skin under the top and the jeans,
               the top under the jeans, the jeans under the boots and the belt): its vertices that
               come out through the layer over them by more than 1.5 mm in the pose;
  sheets       renders of every pose (front, three-quarter, side, back) with the atlas.

  python whiskey_check.py -- <whiskey_rose.glb> <out dir> [--rigs police,terrorist]
         [--poses idle,aim,...] [--no-render] [--strict]

Prints a table per rig and pose; with --strict exits non-zero on any hole.
"""
import json, math, os, sys
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gamepose as GP
from glbedit import accessor, read_glb
import whiskey_tex as WT

argv = sys.argv[sys.argv.index("--") + 1:]
GLB, OUT = argv[0], argv[1]
RIGS = (argv[argv.index("--rigs") + 1] if "--rigs" in argv else "police,terrorist").split(",")
os.makedirs(OUT, exist_ok=True)

j, bin_ = read_glb(GLB)


def node_by_name(name):
    for i, n in enumerate(j["nodes"]):
        if n.get("name") == name:
            return i, n
    raise KeyError(name)


def part_of(cen):
    out = np.full(len(cen), "other", dtype=object)
    for name, (u0, v0, u1, v1) in WT.CELLS.items():
        m = (cen[:, 0] >= u0) & (cen[:, 0] <= u1) & (cen[:, 1] >= v0) & (cen[:, 1] <= v1) & (out == "other")
        out[m] = name
    return out


def outfit(rig):
    _, node = node_by_name(f"{rig}-outfit")
    prim = j["meshes"][node["mesh"]]["primitives"][0]
    A = prim["attributes"]
    P = accessor(j, bin_, A["POSITION"]).astype(np.float64)
    UV = accessor(j, bin_, A["TEXCOORD_0"]).astype(np.float64)
    J_ = accessor(j, bin_, A["JOINTS_0"]).astype(np.int64)
    W = accessor(j, bin_, A["WEIGHTS_0"]).astype(np.float64)
    if W.max() > 1.5:  # normalised integer weights
        W = W / W.sum(1, keepdims=True)
    I = accessor(j, bin_, prim["indices"]).astype(np.int64).reshape(-1, 3)
    skin = j["skins"][node["skin"]]
    names = [j["nodes"][k]["name"] for k in skin["joints"]]
    IBM = accessor(j, bin_, skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
    rest = {n: np.linalg.inv(m)[:3, 3] for n, m in zip(names, IBM)}
    cen = np.stack([UV[:, 0], 1 - UV[:, 1]], 1)[I].mean(1)
    hat_from = int(node.get("extras", {}).get("hatStart", len(I) * 3)) // 3
    parts = part_of(cen)
    parts[np.arange(len(I)) >= hat_from] = "hat"
    return P, UV, J_, W, I, names, rest, parts


def bvh(Q, I):
    from mathutils.bvhtree import BVHTree
    return BVHTree.FromPolygons([tuple(map(float, q)) for q in Q], [tuple(map(int, t)) for t in I], epsilon=0.0)


def inside(tree, o, d, far=3.0):
    from mathutils import Vector
    n, t, p = 0, 0.0, Vector(o)
    while t < far:
        hit = tree.ray_cast(p, Vector(d), far - t)
        if hit[0] is None:
            break
        n += 1
        t += hit[3] + 1e-4
        p = hit[0] + Vector(d) * 1e-4
    return n % 2 == 1


AXES = {  # bone names; per rig the game's own (mixamo-like) skeleton
    "torso": ("Hips", "Neck", (0.12, 0.95), 0.6),
    "L upper arm": ("LeftArm", "LeftForeArm", (0.15, 0.85), 0.3),
    "L forearm": ("LeftForeArm", "LeftHand", (0.15, 0.9), 0.3),
    "R upper arm": ("RightArm", "RightForeArm", (0.15, 0.85), 0.3),
    "R forearm": ("RightForeArm", "RightHand", (0.15, 0.9), 0.3),
    "L thigh": ("LeftUpLeg", "LeftLeg", (0.15, 0.85), 0.35),
    "L shin": ("LeftLeg", "LeftFoot", (0.15, 0.9), 0.35),
    "R thigh": ("RightUpLeg", "RightLeg", (0.15, 0.85), 0.35),
    "R shin": ("RightLeg", "RightFoot", (0.15, 0.9), 0.35),
}


def find(names, key):
    for n in names:
        if n.replace("mixamorig", "").replace(":", "") == key or n == key:
            return n
    return None


def see_through(Q, I, joints):
    from mathutils import Vector
    tree = bvh(Q, I)
    out = {}
    for name, (a_, b_, (t0, t1), reach) in AXES.items():
        if a_ not in joints or b_ not in joints:
            continue
        a, b = joints[a_], joints[b_]
        u = (b - a) / np.linalg.norm(b - a)
        up = np.array([0, 1.0, 0]) if abs(u[1]) < 0.9 else np.array([1.0, 0, 0])
        x1 = up - u * (up @ u)
        x1 /= np.linalg.norm(x1)
        y1 = np.cross(u, x1)
        holes = rays = skipped = 0
        for t in np.linspace(t0, t1, 24):
            c = a + (b - a) * t
            # Only axis points inside the body (by most of six parity rays): at a bent joint the
            # bone's line can leave the skin, and a ray to it then shows nothing of the inside.
            if sum(inside(tree, c, d) for d in (x1, -x1, y1, -y1, u, -u)) < 4:
                skipped += 1
                continue
            for k in range(40):
                ang = 2 * math.pi * k / 40
                for tilt in (-0.35, 0.0, 0.35):
                    d = x1 * math.cos(ang) + y1 * math.sin(ang) + u * tilt
                    d /= np.linalg.norm(d)
                    # A viewer far off along d sees the axis point when nothing lies between.
                    rays += 1
                    if tree.ray_cast(Vector(c + d * 1e-4), Vector(d), 3.0)[0] is None:
                        holes += 1
        out[name] = (holes, rays)
    return out


# Layer pairs (under, over): the under layer's vertices near the over layer at rest.
LAYERS = [(("head", "arm", "body"), ("top",)), (("head", "arm", "body"), ("jeans",)), (("top",), ("jeans",)),
          (("jeans",), ("boots",)), (("jeans", "top"), ("belt", "buckle"))]


def signed(tree, P):
    """Signed distance of each point to the surface (+ outside along the nearest face's normal)."""
    from mathutils import Vector
    out = np.full(len(P), np.inf)
    for i, p in enumerate(P):
        loc, nor, _, d = tree.find_nearest(Vector(p), 0.03)
        if loc is not None:
            out[i] = float((p - np.array(loc)) @ np.array(nor))
    return out


def layer_sets(P, I, parts):
    """At rest: for each pair, the under layer's vertices within 2 cm under the over layer."""
    sets = []
    for under, over in LAYERS:
        tri_o = np.isin(parts, over)
        tri_u = np.isin(parts, under)
        if not tri_o.any() or not tri_u.any():
            sets.append(None)
            continue
        vu = np.unique(I[tri_u])
        tree = bvh(P, I[tri_o])
        d = signed(tree, P[vu])
        sets.append(vu[(d < -0.0005) & (d > -0.02)])
    return sets


def poke(Q, I, parts, sets):
    out = []
    for (under, over), vu in zip(LAYERS, sets):
        if vu is None or not len(vu):
            out.append(0)
            continue
        tree = bvh(Q, I[np.isin(parts, over)])
        d = signed(tree, Q[vu])
        out.append(int(((d > 0.0015) & np.isfinite(d)).sum()))
    return out


def render(rig, pose, Q, UV, I, out):
    import bpy
    import skinlib as S
    S.reset()
    Z = np.stack([Q[:, 0], -Q[:, 2], Q[:, 1]], 1)
    me = bpy.data.meshes.new("posed")
    me.from_pydata([tuple(p) for p in Z], [], [tuple(t) for t in I])
    me.update()
    uv = me.uv_layers.new(name="UVMap")
    loops = np.empty(len(me.loops), int)
    me.loops.foreach_get("vertex_index", loops)
    uv.data.foreach_set("uv", np.stack([UV[:, 0], 1 - UV[:, 1]], 1)[loops].ravel())  # glTF v runs down
    for p in me.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new("posed", me)
    bpy.context.scene.collection.objects.link(o)
    mat = bpy.data.materials.new("atlas")
    mat.use_nodes = True
    nt = mat.node_tree
    b = nt.nodes["Principled BSDF"]
    t = nt.nodes.new("ShaderNodeTexImage")
    t.image = bpy.data.images.load(os.path.join(os.path.dirname(GLB), "whiskey_rose", "color.png"))
    nt.links.new(t.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.6
    me.materials.append(mat)
    lo, hi = Z.min(0), Z.max(0)
    c = (lo + hi) / 2
    ext = max(hi[2] - lo[2], hi[0] - lo[0], hi[1] - lo[1]) * 1.1
    files = S.render_views(out, views=(("front", 0), ("diag", 35), ("side", 90), ("back", 180)), centre=tuple(c),
                           scale=ext, size=300, engine="CYCLES", samples=8, elev=12)
    return files


def main():
    import skinlib as S
    POSES = argv[argv.index("--poses") + 1].split(",") if "--poses" in argv else None
    total_holes = 0
    summary = {}
    for rig in RIGS:
        P, UV, J_, W, I, names, rest, parts = outfit(rig)
        sets = layer_sets(P, I, parts)
        sheet = []
        for pose in POSES or GP.poses(rig):
            Q, _ = GP.posed(P, J_, W, names, rig, pose)
            lib = GP.library()[rig][pose]
            joints = {}
            for key in {a for a, *_ in AXES.values()} | {b for _, b, *_ in AXES.values()}:
                n = find(names, key) or find(list(rest), key)
                if n is None or n not in rest:
                    continue
                m = lib.get(n, lib.get(GP.sanitized(n)))
                if m is None:
                    continue
                M = np.array(m, dtype=np.float64).reshape(4, 4).T
                joints[key] = M[:3, :3] @ rest[n] + M[:3, 3]
            st = see_through(Q, I, joints)
            pk = poke(Q, I, parts, sets)
            holes = sum(h for h, _ in st.values())
            total_holes += holes
            summary[f"{rig} {pose}"] = {"see_through": {k: list(v) for k, v in st.items()},
                                        "poke": dict(zip(["skin>top", "skin>jeans", "top>jeans", "jeans>boots", "under>belt"], pk))}
            print(f"[{rig} {pose:11s}] holes {holes:3d} | " + ", ".join(f"{k} {h}/{r}" for k, (h, r) in st.items() if h)
                  + " | poke " + " ".join(map(str, pk)), flush=True)
            if "--no-render" not in argv:
                sheet += render(rig, pose, Q, UV, I, os.path.join(OUT, f"{rig}-{pose}"))
        if sheet:
            S.montage(sheet, os.path.join(OUT, f"{rig}-poses.png"), cols=8)
            for f in sheet:
                os.remove(f)
    json.dump(summary, open(os.path.join(OUT, "check.json"), "w"), indent=1)
    print("TOTAL see-through", total_holes)
    if "--strict" in argv and total_holes:
        sys.exit(1)


main()
