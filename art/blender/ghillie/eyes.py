"""
Woodland Ghillie: eyes behind the face net (owner, 2026-12-02: "the face is blocked, atleast
show the eyes for this character skin").

The hood's face was a flat dark net (16 big triangles) a couple of centimetres in front of the
under-suit's faceless camo head: no eyes at all. Here, on both rigs:

  1. the net is drawn up to the hood's rim (owner: "make sure the fit the entire face area":
     the hood's lit inside showed above it as a pointed patch over the brow), and an eye slit
     cut through it and the under-suit's face behind it (SLIT, round the eyes' height), each
     cut triangle split along the slit's edges; the whole mask, the slit's edges included,
     mapped flat across the net's cell of the atlas;
  2. behind it go the game's own eyes: the Police head's eyes, lids and the skin round them
     (police-swat.glb, Object_7), moved in to sit just behind the under-suit's face, bound to
     the head; the same piece on the Terrorist, whose suit's head sits further back;
  3. their texture goes into a free corner of the suit's atlas (FREE), the skin under dark
     camouflage face paint (olive, earth and black in the suit's palette), the eyes left clear;
     the normal map flat there.

  python eyes.py <ghillie.glb> <police-swat.glb> <out.glb>

Both inputs unpacked first (node unpack.mjs: dequantised, PNG); pack.mjs packs the result.
"""
import io
import os
import sys

import bpy  # noqa: F401 (mathutils comes with it)
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from PIL import Image, ImageFilter

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "skins"))
from glbedit import accessor, read_glb, write_glb  # noqa: E402

# the slit, in the file's space (x across, y up; the face looks down +z): both eyes and their
# lids, a little of the brow and cheek
SLIT = dict(x=0.064, y0=1.652, y1=1.688)
# the piece of the Police head behind it (a margin round the slit so no edge shows)
PIECE = dict(x=0.075, y0=1.641, y1=1.699, z=0.06)
FREE = (848, 2, 1022, 452)  # an unused strip of the 1024 atlas (x0, y0, x1, y1), pixels
FACE_SCALE, EYE_SCALE = 0.36, 0.6  # texels of the head's texture kept, face and eyes
BEHIND = 0.003  # the piece's skin this far behind the under-suit's face round the slit
RIM_OVER = 0.01  # the mask's new brow reaches this far up under the hood's rim
PAINT = [(0x56, 0x66, 0x3B), (0x35, 0x47, 0x2B), (0x1E, 0x22, 0x18), (0x51, 0x46, 0x36)]  # the suit's palette


def image_of(j, bin_, k):
    bv = j["bufferViews"][j["images"][k]["bufferView"]]
    off = bv.get("byteOffset", 0)
    return Image.open(io.BytesIO(bytes(bin_[off:off + bv["byteLength"]]))).convert("RGB")


def set_image(j, bin_, k, im):
    buf = io.BytesIO()
    im.save(buf, "PNG")
    data = buf.getvalue()
    while len(bin_) % 4:
        bin_.append(0)
    bv = j["bufferViews"][j["images"][k]["bufferView"]]
    bv["byteOffset"], bv["byteLength"] = len(bin_), len(data)
    bin_ += data
    j["images"][k]["mimeType"] = "image/png"


def mesh_of(j, bin_, node):
    prim = j["meshes"][node["mesh"]]["primitives"][0]
    att = prim["attributes"]
    return prim, {k: accessor(j, bin_, att[k]).astype(np.float64) for k in
                  ("POSITION", "NORMAL", "TEXCOORD_0", "JOINTS_0", "WEIGHTS_0")}, \
        accessor(j, bin_, prim["indices"]).astype(np.int64).reshape(-1, 3)


def islands(tris):
    parent = {}

    def find(a):
        parent.setdefault(a, a)
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    for t in tris:
        parent[find(t[0])] = find(t[1])
        parent[find(t[1])] = find(t[2])
    out = {}
    for k, t in enumerate(tris):
        out.setdefault(find(t[0]), []).append(k)
    return list(out.values())


def camo_paint(size, seed=7):
    """Face paint: blobs of the suit's dark tones, soft-edged; returns (colour, coverage)."""
    rng = np.random.default_rng(seed)
    w, h = size
    layers = []
    for scale in (5, 9):
        n = rng.random((max(2, h // scale), max(2, w // scale)))
        im = Image.fromarray((n * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
        layers.append(np.asarray(im.filter(ImageFilter.GaussianBlur(2))) / 255.0)
    a, b = layers
    col = np.zeros((h, w, 3))
    pick = np.select([a < 0.35, a < 0.6, b < 0.55], [0, 1, 2], 3)
    for k, c in enumerate(PAINT):
        col[pick == k] = c
    cover = np.clip(0.86 + 0.2 * (b - 0.5), 0, 1)
    return col, cover[..., None]


def build_piece(head_path, atlas, normal_atlas):
    """The Police head's eyes and the skin round them, its texture packed into FREE."""
    j, b = read_glb(head_path)
    node = next(n for n in j["nodes"] if n.get("name", "").endswith("Object_7") and "mesh" in n)
    prim, A, I = mesh_of(j, b, node)
    tex = image_of(j, b, j["textures"][j["materials"][prim["material"]]["pbrMetallicRoughness"]
                                         ["baseColorTexture"]["index"]]["source"])
    eyes = [np.array([s * 0.03, 1.669, 0.096]) for s in (1, -1)]
    names = [j["nodes"][k]["name"] for k in j["skins"][node["skin"]]["joints"]]
    for side in ("LeftEye", "RightEye"):  # (the rig's own eye joints when it has them)
        if side in names:
            ib = accessor(j, b, j["skins"][node["skin"]]["inverseBindMatrices"]).reshape(-1, 4, 4)
            eyes[("LeftEye", "RightEye").index(side)] = np.linalg.inv(ib[names.index(side)].T)[:3, 3]
    P, UV = A["POSITION"], A["TEXCOORD_0"]
    cen = P[I].mean(1)
    keep = ((np.abs(cen[:, 0]) <= PIECE["x"]) & (cen[:, 1] > PIECE["y0"]) & (cen[:, 1] < PIECE["y1"])
            & (cen[:, 2] > PIECE["z"]))
    T = I[keep]
    near_eye = np.min([np.linalg.norm(P[T].mean(1) - e, axis=1) for e in eyes], axis=0) < 0.015
    tw, th = tex.size
    x0, y0, x1, y1 = FREE
    shelf_x, shelf_y, shelf_h = x0, y0, 0
    newUV = UV.copy()
    used = set()
    paint_boxes = []
    for isl in sorted(islands(T), key=lambda k: -len(k)):
        verts = np.unique(T[isl])
        uv = UV[verts] * [tw, th]
        sx0, sy0 = np.floor(uv.min(0)).astype(int) - 2
        sx1, sy1 = np.ceil(uv.max(0)).astype(int) + 2
        eye = near_eye[isl].any() or len(isl) < 400  # (the eyeballs' own discs)
        s = EYE_SCALE if eye else FACE_SCALE
        dw, dh = max(4, int(round((sx1 - sx0) * s))), max(4, int(round((sy1 - sy0) * s)))
        if shelf_x + dw > x1:
            shelf_x, shelf_y, shelf_h = x0, shelf_y + shelf_h + 2, 0
        if shelf_y + dh > y1:
            raise SystemExit("the eyes' texture does not fit in FREE")
        crop = tex.crop((sx0, sy0, sx1, sy1)).resize((dw, dh), Image.LANCZOS)
        if not eye:
            col, cover = camo_paint((dw, dh))
            c = np.asarray(crop).astype(np.float64) * 0.55  # (the skin under it, darker)
            crop = Image.fromarray(np.clip(c * (1 - cover) + col * cover, 0, 255).astype(np.uint8))
            paint_boxes.append((shelf_x, shelf_y, dw, dh))
        atlas.paste(crop, (shelf_x, shelf_y))
        normal_atlas.paste((128, 128, 255), (shelf_x, shelf_y, shelf_x + dw, shelf_y + dh))
        for v in verts:
            if v in used:
                continue
            used.add(v)
            u = (UV[v, 0] * tw - sx0) / (sx1 - sx0) * dw + shelf_x
            w = (UV[v, 1] * th - sy0) / (sy1 - sy0) * dh + shelf_y
            newUV[v] = (u / atlas.size[0], w / atlas.size[1])
        shelf_x += dw + 2
        shelf_h = max(shelf_h, dh)
    verts, tris = np.unique(T, return_inverse=True)
    tris = tris.reshape(T.shape)
    return dict(P=P[verts], N=A["NORMAL"][verts], UV=newUV[verts], T=tris, eye_tris=near_eye)


def clip(poly, axis, value, keep_below):
    """Sutherland–Hodgman against one axis-aligned line; poly: list of attribute vectors (the
    position first)."""
    out = []
    for k in range(len(poly)):
        a, b = poly[k], poly[(k + 1) % len(poly)]
        ina = (a[axis] <= value) if keep_below else (a[axis] >= value)
        inb = (b[axis] <= value) if keep_below else (b[axis] >= value)
        if ina:
            out.append(a)
        if ina != inb:
            t = (value - a[axis]) / (b[axis] - a[axis])
            out.append(a + (b - a) * t)
    return out


def cut_slit(poly):
    """The pieces of a polygon outside the slit (the rectangle across the eyes)."""
    pieces = []
    rest = poly
    for axis, value, below in ((0, -SLIT["x"], True), (0, SLIT["x"], False),
                               (1, SLIT["y0"], True), (1, SLIT["y1"], False)):
        part = clip(rest, axis, value, below)
        if len(part) >= 3:
            pieces.append(part)
        rest = clip(rest, axis, value, not below)
        if len(rest) < 3:
            break
    return pieces


def finish_rig(j, bin_, node, piece, net_uv):
    prim, A, I = mesh_of(j, bin_, node)
    att = prim["attributes"]
    P = A["POSITION"]
    names = [j["nodes"][k]["name"] for k in j["skins"][node["skin"]]["joints"]]
    nj = len(names)
    Wd = np.zeros((len(P), nj))
    np.add.at(Wd, (np.repeat(np.arange(len(P)), 4), A["JOINTS_0"].astype(np.int64).ravel()),
              A["WEIGHTS_0"].ravel())
    cen = P[I].mean(1)
    uvc = A["TEXCOORD_0"][I].mean(1)
    net = ((uvc[:, 0] >= net_uv[0]) & (uvc[:, 0] <= net_uv[2]) & (uvc[:, 1] >= net_uv[1])
           & (uvc[:, 1] <= net_uv[3]))
    # the face behind the net: what a ray from the front meets at the slit's middle
    tree = BVHTree.FromPolygons([tuple(p) for p in P], [tuple(int(v) for v in t) for t in I[~net]])
    ym = (SLIT["y0"] + SLIT["y1"]) / 2
    face_z = tree.ray_cast(Vector((0.0, ym, 1.0)), Vector((0, 0, -1)), 2.0)[0].z
    # triangles over the slit: the net and the under-suit's face (not the back of the head)
    lo, hi = P[I].min(1), P[I].max(1)
    over = ((lo[:, 0] < SLIT["x"]) & (hi[:, 0] > -SLIT["x"]) & (lo[:, 1] < SLIT["y1"])
            & (hi[:, 1] > SLIT["y0"]) & (cen[:, 2] > face_z - 0.04))
    # the piece just behind that face, round the slit's edge
    ptree = BVHTree.FromPolygons([tuple(p) for p in piece["P"]], [tuple(int(v) for v in t) for t in piece["T"]])
    gaps = []
    for x in (-0.045, 0.0, 0.045):
        for y in (SLIT["y0"], SLIT["y1"]):
            a = tree.ray_cast(Vector((x, y, 1.0)), Vector((0, 0, -1)), 2.0)[0]
            b = ptree.ray_cast(Vector((x, y, 1.0)), Vector((0, 0, -1)), 2.0)[0]
            if a is not None and b is not None:
                gaps.append(a.z - b.z)
    dz = float(np.median(gaps)) - BEHIND
    # vertex attribute rows: position 3, normal 3, uv 2, weights nj
    rows = np.concatenate([P, A["NORMAL"], A["TEXCOORD_0"], Wd], 1)
    newrows, newtris = [], []
    base = len(rows)
    for t in I[over]:
        for poly in cut_slit([rows[v].copy() for v in t]):
            ids = []
            for r in poly:
                ids.append(base + len(newrows))
                newrows.append(r)
            for k in range(1, len(ids) - 1):
                newtris.append((ids[0], ids[k], ids[k + 1]))
    # the mask up to the hood's rim: the net stopped short of it and the hood's lit inside
    # showed above it, a pointed patch over the brow
    nv = np.unique(I[net])
    top = nv[P[nv][:, 1] > P[nv][:, 1].max() - 0.11]
    _, first = np.unique(np.round(P[top] / 1e-5), axis=0, return_index=True)
    low = top[first][np.argsort(P[top[first]][:, 0])]  # the net's upper edge, side to side
    lx, ly, lz = P[low][:, 0], P[low][:, 1], P[low][:, 2]
    xs = np.unique(np.concatenate([lx, (lx[:-1] + lx[1:]) / 2]))
    ext_lo, ext_hi = [], []
    for x in xs:
        y0, z0 = np.interp(x, lx, ly), np.interp(x, lx, lz)
        rim = y0
        for y in np.arange(y0, y0 + 0.12, 0.004):
            h = tree.ray_cast(Vector((x, y, 1.0)), Vector((0, 0, -1)), 2.0)
            if h[0] is not None and h[0].z > z0 + 0.015:  # (a strip of the hood, in front)
                rim = y
                break
        ext_lo.append((x, y0, z0))
        ext_hi.append((x, max(y0, rim + RIM_OVER), z0 - 0.004))
    near = rows[low[np.argmin(np.abs(lx[:, None] - xs[None]), axis=0)]]
    ext = []
    for k in range(len(xs)):
        for pt in (ext_lo[k], ext_hi[k]):
            r = near[k].copy()
            r[:3] = pt
            ext.append(r)
    e0 = base + len(newrows)
    newrows += ext
    for k in range(len(xs) - 1):
        a, b, c, d = e0 + 2 * k, e0 + 2 * k + 2, e0 + 2 * k + 3, e0 + 2 * k + 1  # lo, lo', hi', hi
        for tri in ((a, b, c), (a, c, d)):
            pa, pb, pc = (np.array(ext[t - e0][:3]) for t in tri)
            if np.linalg.norm(np.cross(pb - pa, pc - pa)) > 1e-8:
                newtris.append(tri if np.cross(pb - pa, pc - pa)[2] > 0 else (tri[0], tri[2], tri[1]))
    # one dark net over the whole face: the net, its new brow and what was cut round the slit
    # mapped flat across its cell of the atlas (make_texture.py's net)
    allp = np.concatenate([P[nv], np.array(ext_hi)])
    (x0, y0), (x1, y1) = allp[:, :2].min(0), allp[:, :2].max(0)

    def flat(r):
        r[6] = net_uv[0] + 0.004 + np.clip((r[0] - x0) / (x1 - x0), 0, 1) * (net_uv[2] - net_uv[0] - 0.008)
        r[7] = net_uv[1] + 0.004 + np.clip((r[1] - y0) / (y1 - y0), 0, 1) * (net_uv[3] - net_uv[1] - 0.008)
    for v in nv:
        flat(rows[v])
    for r in newrows:
        flat(r)
    head = names.index("Head")
    pw = np.zeros((len(piece["P"]), nj))
    pw[:, head] = 1.0
    prow = np.concatenate([piece["P"] + [0, 0, dz], piece["N"], piece["UV"], pw], 1)
    start = base + len(newrows)
    rows = np.concatenate([rows, np.array(newrows).reshape(-1, rows.shape[1]), prow])
    tris = np.concatenate([I[~over], np.array(newtris, dtype=np.int64).reshape(-1, 3), piece["T"] + start])
    Pn, Nn, UVn, Wn = rows[:, :3], rows[:, 3:6], rows[:, 6:8], rows[:, 8:]
    Nn /= np.maximum(np.linalg.norm(Nn, axis=1, keepdims=True), 1e-12)
    top = np.argsort(-Wn, axis=1)[:, :4]
    tw = np.take_along_axis(Wn, top, 1)
    tw /= np.maximum(tw.sum(1, keepdims=True), 1e-12)
    node.setdefault("extras", {})["triangles"] = int(len(tris))
    node["extras"]["eyes"] = 1
    print(f"[{node['name']}] slit through {int(over.sum())} triangles ({len(newtris)} pieces kept); "
          f"eyes {len(piece['T'])} triangles, {dz * 100:+.1f} cm; {len(tris)} triangles")
    return {att["POSITION"]: Pn.astype(np.float32), att["NORMAL"]: Nn.astype(np.float32),
            att["TEXCOORD_0"]: UVn.astype(np.float32), att["JOINTS_0"]: top.astype(np.uint8),
            att["WEIGHTS_0"]: tw.astype(np.float32), prim["indices"]: tris.reshape(-1, 1)}


def unshare(j, prims):
    """Each primitive its own accessors, each in a view of its own: the packer merges the two
    rigs' identical ones (the same UVs, the same triangles) and lays several accessors in one
    view, and each rig is changed here on its own (glbedit writes one accessor per view)."""
    seen, views = set(), set()
    for prim in prims:
        for key in list(prim["attributes"]) + ["indices"]:
            k = prim["attributes"][key] if key != "indices" else prim["indices"]
            if k in seen:
                j["accessors"].append(dict(j["accessors"][k]))
                k = len(j["accessors"]) - 1
                if key == "indices":
                    prim["indices"] = k
                else:
                    prim["attributes"][key] = k
            a = j["accessors"][k]
            if a["bufferView"] in views:
                j["bufferViews"].append(dict(j["bufferViews"][a["bufferView"]]))
                a["bufferView"] = len(j["bufferViews"]) - 1
            seen.add(k)
            views.add(a["bufferView"])


def main():
    src, head, dst = sys.argv[1:4]
    j, bin_ = read_glb(src)
    outfits = [n for n in j["nodes"] if n.get("name", "").endswith("-outfit") and "mesh" in n]
    if any(n.get("extras", {}).get("eyes") for n in outfits):
        raise SystemExit(f"{src}: the eyes are already in")
    unshare(j, [j["meshes"][n["mesh"]]["primitives"][0] for n in outfits])
    mat = j["materials"][0]
    ci = j["textures"][mat["pbrMetallicRoughness"]["baseColorTexture"]["index"]]["source"]
    ni = j["textures"][mat["normalTexture"]["index"]]["source"]
    atlas, normal_atlas = image_of(j, bin_, ci), image_of(j, bin_, ni)
    piece = build_piece(head, atlas, normal_atlas)
    # the face net: its cell of the atlas (make_texture.py's dark net over the face)
    net_uv = (0.0, 0.037, 0.158, 0.271)
    replace = {}
    for node in outfits:
        replace.update(finish_rig(j, bin_, node, piece, net_uv))
    set_image(j, bin_, ci, atlas)
    set_image(j, bin_, ni, normal_atlas)
    write_glb(dst, j, bin_, replace)
    print("WROTE", dst)


if __name__ == "__main__":
    main()
