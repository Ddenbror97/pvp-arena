"""
Whiskey Rose's first-person fingerless gloves (the brief: "fingerless leather gloves, with high
first-person quality"): maps in the UV layout of the game's own first-person glove texture, which
every viewmodel shares (authored-assets.ts: viewmodel-shared.glb, by key), so the hands, their
animation and every grip stay the guns' own (first-person-skin.ts swaps maps only).

Per shared glove texture (the rifles' and the pistol's arms): the glove mesh is rasterised in its
UV space (per texel: its rest position and its weights on each finger's bones). Along each finger
the proximal phalanx is covered to just past half its length (the thumb's to half), with a rolled,
stitched leather hem; beyond it, her skin with nude nails. The leather keeps the source glove's
light and dark (seams, padding) in saddle brown; the skin part gets a flat normal.

  node fp_decode.mjs <viewmodel.glb> <plain.glb>        (meshopt / quantisation off)
  python whiskey_fp_gloves.py -- <plain.glb> <shared pack plain.glb> <key> <out prefix> [skin r,g,b]

Writes <out prefix>.webp (colour, sRGB) and <out prefix>-normal.webp (tangent space, half size).
"""
import io, math, os, sys
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from glbedit import read_glb

argv = sys.argv[sys.argv.index("--") + 1:]
# Optional, for other skins' gloves (defaults are Whiskey Rose's): --leather=r,g,b (linear),
# --cover=<share of each finger's first bone covered; the thumb's is 0.86 of it>, --nail=r,g,b.
OPT = {a[2:].split("=")[0]: a.split("=", 1)[1] for a in argv if a.startswith("--")}
argv = [a for a in argv if not a.startswith("--")]
GLB, PACK, KEY, OUT = argv[:4]
SKIN = np.array([float(x) for x in argv[4].split(",")], np.float32) if len(argv) > 4 else np.array([0.76, 0.57, 0.48], np.float32)
LEATHER = np.array([float(x) for x in OPT.get("leather", "0.3,0.176,0.096").split(",")], np.float32)
COVER = float(OPT.get("cover", 0.58))
NAIL = np.array([float(x) for x in OPT.get("nail", "0.88,0.69,0.65").split(",")], np.float32)

DT = {5126: np.float32, 5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5120: np.int8, 5122: np.int16}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def acc(j, b, i):
    """An accessor as an array (interleaved buffer views too)."""
    a = j["accessors"][i]
    bv = j["bufferViews"][a["bufferView"]]
    dt, n = np.dtype(DT[a["componentType"]]), NC[a["type"]]
    off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    stride = bv.get("byteStride", n * dt.itemsize)
    out = np.ndarray((a["count"], n), dt, buffer=b, offset=off, strides=(stride, dt.itemsize)).copy()
    if a.get("normalized"):
        out = out.astype(np.float32) / np.iinfo(dt).max
    return out[:, 0] if n == 1 else out


def image(j, b, name):
    for img in j["images"]:
        if img.get("name") == name:
            bv = j["bufferViews"][img["bufferView"]]
            return Image.open(io.BytesIO(b[bv.get("byteOffset", 0): bv.get("byteOffset", 0) + bv["byteLength"]]))
    raise KeyError(name)


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


j, b = read_glb(GLB)
node = next(n for n in j["nodes"] if n.get("name") == "FPArms")
prim = j["meshes"][node["mesh"]]["primitives"][0]
A = prim["attributes"]
P = acc(j, b, A["POSITION"]).astype(np.float64)
Nn = acc(j, b, A["NORMAL"]).astype(np.float64)
UV = acc(j, b, A["TEXCOORD_0"]).astype(np.float64)
JI = acc(j, b, A["JOINTS_0"]).astype(np.int64)
JW = acc(j, b, A["WEIGHTS_0"]).astype(np.float64)
I = acc(j, b, prim["indices"]).astype(np.int64).reshape(-1, 3)
skin = j["skins"][node["skin"]]
names = [j["nodes"][k]["name"] for k in skin["joints"]]
IBM = acc(j, b, skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
head = {n: np.linalg.inv(m)[:3, 3] for n, m in zip(names, IBM)}
col_src = np.asarray(image(*read_glb(PACK), KEY).convert("RGB"), np.float32) / 255
H, Wd = col_src.shape[:2]

# The fingers: (bones from the knuckle out, the covered length as a share of the first bone).
CHAINS = []
for side in ("L", "R"):
    for a, bb, c in (("005", "006", "007"), ("009", "010", "011"), ("013", "014", "015"), ("017", "018", "019")):
        CHAINS.append(([f"Bone_{side}.{a}", f"Bone_{side}.{bb}", f"Bone_{side}.{c}", f"Bone_{side}.{c}_end"], COVER))
    CHAINS.append(([f"Bone_{side}.021", f"Bone_{side}.022", f"Bone_{side}.022_end"], COVER * 0.5 / 0.58))
CHAINS = [(c, k) for c, k in CHAINS if all(n in head for n in c)]
assert CHAINS, "no finger bones"
idx = {n: i for i, n in enumerate(names)}
# Per vertex: its weight on each chain's bones.
CW = np.zeros((len(P), len(CHAINS)))
for ci, (chain, _) in enumerate(CHAINS):
    ids = [idx[n] for n in chain[:-1]]
    CW[:, ci] = (np.isin(JI, ids) * JW).sum(1)

# Hand frames: the palm side (the thumb's tip lies that way of the knuckles' plane), for the nails.
dorsal = {}
for side in ("L", "R"):
    k = [head.get(f"Bone_{side}.{n}") for n in ("005", "017", "022_end")]
    w = head.get(f"Hand_{side}")
    if any(v is None for v in k) or w is None:
        continue
    n = np.cross(k[0] - w, k[1] - w)
    n /= np.linalg.norm(n)
    dorsal[side] = -n if (k[2] - w) @ n > 0 else n


def raster():
    """Per texel: rest position, normal, chain weights (barycentric over the glove's triangles)."""
    pos = np.zeros((H, Wd, 3), np.float32)
    nrm = np.zeros((H, Wd, 3), np.float32)
    cw = np.zeros((H, Wd, len(CHAINS)), np.float32)
    hit = np.zeros((H, Wd), bool)
    T = UV[I] * [Wd, H] - 0.5  # glTF: v runs down the image
    for t, tri in enumerate(I):
        q = T[t]
        x0, y0 = np.floor(q.min(0)).astype(int)
        x1, y1 = np.ceil(q.max(0)).astype(int)
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, Wd - 1), min(y1, H - 1)
        if x1 < x0 or y1 < y0:
            continue
        yy, xx = np.mgrid[y0:y1 + 1, x0:x1 + 1]
        (ax, ay), (bx, by), (cx, cy) = q
        den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(den) < 1e-12:
            continue
        l0 = ((by - cy) * (xx - cx) + (cx - bx) * (yy - cy)) / den
        l1 = ((cy - ay) * (xx - cx) + (ax - cx) * (yy - cy)) / den
        l2 = 1 - l0 - l1
        m = (l0 >= -0.02) & (l1 >= -0.02) & (l2 >= -0.02)
        if not m.any():
            continue
        L = np.stack([l0[m], l1[m], l2[m]], 1)
        ys, xs = yy[m], xx[m]
        pos[ys, xs] = L @ P[tri]
        nrm[ys, xs] = L @ Nn[tri]
        cw[ys, xs] = L @ CW[tri]
        hit[ys, xs] = True
    n = np.linalg.norm(nrm, axis=-1, keepdims=True)
    return pos, nrm / np.maximum(n, 1e-9), cw, hit


def along(Q, pts):
    """Distance along the polyline `pts` of each point's nearest point on it (from pts[0])."""
    best = np.full(len(Q), np.inf)
    out = np.zeros(len(Q))
    acc_len = 0.0
    for a, c in zip(pts[:-1], pts[1:]):
        d = c - a
        L = np.linalg.norm(d)
        t = np.clip((Q - a) @ d / (L * L), 0, 1)
        dist = np.linalg.norm(Q - (a + t[:, None] * d), axis=1)
        better = dist < best
        best = np.where(better, dist, best)
        out = np.where(better, acc_len + t * L, out)
        acc_len += L
    return out, acc_len


def main():
    pos, nrm, cw, hit = raster()
    Q = pos[hit].astype(np.float64)
    CWt = cw[hit]
    bare = np.zeros(len(Q))   # 0 leather, 1 skin
    hem = np.zeros(len(Q))    # the rolled edge, on the leather side
    nail = np.zeros(len(Q))
    for ci, (chain, share) in enumerate(CHAINS):
        pts = [head[n] for n in chain]
        s, total = along(Q, pts)
        cut = share * np.linalg.norm(pts[1] - pts[0])
        on = smooth((CWt[:, ci] - 0.3) / 0.35)
        b_ = smooth((s - cut) / 0.0016 + 0.5) * on
        h_ = np.exp(-((s - (cut - 0.0012)) / 0.0011) ** 2) * on
        bare = np.maximum(bare, b_)
        hem = np.maximum(hem, h_ * (1 - b_))
        # The nail: the last 45 % of the distal bone, on the back of the finger.
        side = chain[0][5]
        if side in dorsal:
            dl = np.linalg.norm(pts[-1] - pts[-2])
            f = smooth((s - (total - 0.45 * dl)) / 0.0015)
            back = smooth((nrm[hit] @ dorsal[side] - 0.35) / 0.25)
            nail = np.maximum(nail, f * back * on)
    rng = np.random.default_rng(5)
    # Leather: the source glove's light and dark (seams, panels, padding) in saddle brown.
    src = col_src[hit]
    l = src @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    mean = np.mean(l[l > 0.012]) if (l > 0.012).any() else 0.2
    # A narrow range: the charcoal glove's pale knuckle pads must not read as bare skin.
    leather = LEATHER[None] * np.clip(l / mean, 0.7, 1.25)[:, None] ** 0.8
    leather = leather * (1 - 0.35 * hem[:, None])
    # Skin: her tone, warmer at the knuckles' creases and the tips, faintly mottled.
    mott = rng.normal(0, 0.018, (len(Q), 1)).astype(np.float32)
    skin = np.clip(SKIN[None] * (1 + mott) * np.array([1.0, 0.985, 0.98], np.float32), 0, 1)
    nailc = NAIL
    skin = skin * (1 - nail[:, None] * 0.85) + nailc * (nail[:, None] * 0.85)
    col = leather * (1 - bare[:, None]) + skin * bare[:, None]
    out = col_src.copy()
    out[hit] = col
    # Spread into the gutters (mip-mapping), from the painted texels outward.
    from scipy import ndimage
    idx_ = ndimage.distance_transform_edt(~hit, return_distances=False, return_indices=True)
    out = out[idx_[0], idx_[1]]
    Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8)).save(OUT + ".webp", quality=88, method=6)
    # Normal: the source's (leather) where covered, flat on the skin, a raised roll at the hem.
    nsrc = np.asarray(image(*read_glb(PACK), NORMAL_KEY).convert("RGB"), np.float32) / 255 if NORMAL_KEY else None
    flat = np.array([0.5, 0.5, 1.0], np.float32)
    if nsrc is not None and nsrc.shape[:2] != (H, Wd):
        nsrc = np.asarray(Image.fromarray((nsrc * 255).astype(np.uint8)).resize((Wd, H), Image.BILINEAR), np.float32) / 255
    nout = nsrc.copy() if nsrc is not None else np.broadcast_to(flat, (H, Wd, 3)).copy()
    nn = nout[hit] * (1 - bare[:, None]) + flat * bare[:, None]
    nout[hit] = nn
    nout = nout[idx_[0], idx_[1]]
    # Half size: the leather's relief reads the same at arm's length (and the file is a third).
    Image.fromarray((np.clip(nout, 0, 1) * 255 + 0.5).astype(np.uint8)).resize((Wd // 2, H // 2), Image.LANCZOS) \
        .save(OUT + "-normal.webp", quality=88, method=6)
    cov = hit.mean()
    print(f"{OUT}: {hit.sum()} texels ({cov:.1%}), bare {bare.mean():.1%} of them, nails {(nail > 0.5).sum()}")


NORMAL_KEY = argv[5] if len(argv) > 5 else None
main()
