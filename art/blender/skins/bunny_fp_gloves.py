"""
Battle Bunny's first-person mascot gloves: maps in the UV layout of the game's own first-person
glove texture (shared by every viewmodel, viewmodel-shared.glb), so the hands, every grip and
animation stay the guns' own (first-person-skin.ts swaps maps only), as Whiskey Rose's
(whiskey_fp_gloves.py, whose mesh reading this reuses).

Painted from the glove mesh's rest positions, not recoloured from the military glove: pink plush
over the back of the hand and the fingers (BannedSteak's bear pile, `sources/bb_teddy_hi`, by
position), rosy suede palms and finger pads with a stitched border, a heart-shaped paw pad in the
palm, white running stitches down each finger's sides, a ribbed cuff at the wrist and the grip's
grey wear on the palm.

  node fp_decode.mjs <viewmodel.glb> <plain.glb>        (meshopt / quantisation off)
  python bunny_fp_gloves.py -- <plain.glb> <shared pack plain.glb> <key> <out prefix>
"""
import os, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

# The glove mesh's raster and finger chains: whiskey_fp_gloves.py's own code, up to its main().
_src = open(os.path.join(HERE, "whiskey_fp_gloves.py")).read()
_ns = {"__file__": os.path.join(HERE, "whiskey_fp_gloves.py")}
exec(compile(_src[: _src.index("def main():")], "whiskey_fp_gloves.py", "exec"), _ns)
raster, along, CHAINS, head, dorsal, H, Wd = (_ns[k] for k in ("raster", "along", "CHAINS", "head", "dorsal", "H", "Wd"))
image, read_glb, argv = _ns["image"], _ns["read_glb"], _ns["argv"]
OUT = argv[3]
NORMAL_KEY = None  # (the normal is painted here, not the source glove's)

PINK = np.array([0.86, 0.34, 0.55], np.float32) * 0.96
SUEDE = np.array([0.62, 0.30, 0.38], np.float32)
THREAD = np.array([0.98, 0.86, 0.90], np.float32)
DIRT = np.array([0.36, 0.30, 0.27], np.float32)
PILE = os.path.join(HERE, "sources", "bb_teddy_hi", "textures", "BearMaterial_normal.png")
PILE_CROP = (365, 100, 633, 368)


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def pile_at(Q, N, tile=0.02):
    """The bear's pile normal by position (the plane each normal faces most, mirrored repeat)."""
    n = np.asarray(Image.open(PILE).convert("RGB").crop(PILE_CROP)).astype(np.float32) / 255
    h, w = n.shape[:2]
    ax = np.argmax(np.abs(N), 1)
    u = np.where(ax == 0, Q[:, 1], Q[:, 0])
    v = np.where(ax == 2, Q[:, 1], Q[:, 2])

    def mir(x, k):
        f = (x / tile) % 2.0
        f = np.where(f > 1, 2 - f, f)
        return np.clip((f * (k - 1)).astype(int), 0, k - 1)
    return n[mir(v, h), mir(u, w)]


def mesh_scale():
    """The glove mesh's units per metre (the viewmodels keep it normalised): from the wrist to
    the middle knuckle, about 8.5 cm on a hand."""
    d = [np.linalg.norm(head[f"Bone_{s}.009"] - head[f"Hand_{s}"]) for s in ("L", "R")
         if f"Bone_{s}.009" in head and f"Hand_{s}" in head]
    return float(np.mean(d)) / 0.085 if d else 1.0


def main():
    k_ = mesh_scale()
    pos, nrm, cw, hit = raster()
    Q = pos[hit].astype(np.float64)
    Nq = nrm[hit].astype(np.float64)
    CWt = cw[hit]
    rng = np.random.default_rng(13)
    fingers = np.zeros(len(Q))
    seam = np.zeros(len(Q))
    for ci, (chain, _) in enumerate(CHAINS):
        pts = [head[n] for n in chain]
        s, total = along(Q, pts)
        on = smooth((CWt[:, ci] - 0.3) / 0.35)
        fingers = np.maximum(fingers, on)
        side = chain[0][5]
        if side in dorsal:
            # Down each finger's sides (where its normal turns from the back to the palm).
            d = np.abs(Nq @ dorsal[side])
            st = (d < 0.12) & ((((s / (0.0035 * k_)) % 1.0) < 0.55)) & (on > 0.5)
            seam = np.maximum(seam, st)
    palm = np.zeros(len(Q))
    pad = np.zeros(len(Q))
    cuff = np.zeros(len(Q))
    for side in dorsal:
        w = head.get(f"Hand_{side}")
        k = head.get(f"Bone_{side}.009")  # the middle finger's knuckle
        if w is None or k is None:
            continue
        # The palm: `dorsal` (whiskey_fp_gloves, its nails) lies on the palm side of these hands in
        # the grip, so the pad went onto the backs (the knife view showed it): the palm is +dorsal.
        pn = dorsal[side]
        facing = Nq @ pn
        near = np.linalg.norm(Q - w, axis=1) < 0.16 * k_
        palm = np.maximum(palm, smooth((facing - 0.2) / 0.15) * near)
        ax = (k - w) / np.linalg.norm(k - w)
        c = w + ax * np.linalg.norm(k - w) * 0.55
        q = Q - c
        a1 = q @ ax
        across = np.cross(ax, pn)
        a2 = q @ across
        # A heart: two lobes toward the fingers, a point toward the wrist.
        r = np.sqrt((a1 / (0.022 * k_)) ** 2 + (np.abs(a2) - 0.006 * k_ * smooth(a1 / (0.02 * k_) + 0.5)) ** 2 / (0.016 * k_) ** 2)
        pad = np.maximum(pad, smooth((1 - r) / 0.12) * (facing > 0.3) * near)
        # The cuff: behind the wrist.
        back = (Q - w) @ ax
        cuff = np.maximum(cuff, smooth((-back - 0.02 * k_) / (0.006 * k_)) * near)
    pile = pile_at(Q, Nq, 0.02 * k_)
    lum = 1 + 0.07 * ((pile[:, 0] - 0.5) + (pile[:, 1] - 0.5)) * 2
    mott = rng.normal(0, 0.015, (len(Q), 1)).astype(np.float32)
    col = PINK[None] * (lum[:, None] + mott)
    suede = SUEDE[None] * (0.94 + 0.06 * rng.random((len(Q), 1)).astype(np.float32))
    col = col * (1 - palm[:, None]) + suede * palm[:, None]
    col = col * (1 - pad[:, None] * 0.22)
    edge = (np.abs(palm - 0.5) < 0.2) & ((((Q[:, 0] + Q[:, 1] + Q[:, 2]) / (0.004 * k_)) % 1.0) < 0.55)
    col = np.where((edge | (seam > 0))[:, None], THREAD * 0.92, col)
    rib = 0.9 + 0.1 * np.sin(np.arctan2(Q[:, 1], Q[:, 0]) * 60)
    col = col * (1 - cuff[:, None] * (1 - rib[:, None] * 0.92))
    wear = palm * smooth(rng.random(len(Q)) * 0.6 + 0.2) * 0.25
    col = col * (1 - wear[:, None]) + DIRT * wear[:, None]
    out = np.zeros((H, Wd, 3), np.float32)
    out[hit] = np.clip(col, 0, 1)
    from scipy import ndimage
    idx_ = ndimage.distance_transform_edt(~hit, return_distances=False, return_indices=True)
    out = out[idx_[0], idx_[1]]
    Image.fromarray((out * 255 + 0.5).astype(np.uint8)).save(OUT + ".webp", quality=88, method=6)
    # Normal: the pile on the plush, smoother suede, the pad raised a little (tangent space of the
    # glove's UVs: the pile is isotropic, so its orientation there does not matter).
    flat = np.array([0.5, 0.5, 1.0], np.float32)
    nn = pile * (1 - palm[:, None] * 0.7) + flat * (palm[:, None] * 0.7)
    nn = nn * 0.6 + flat * 0.4
    nout = np.broadcast_to(flat, (H, Wd, 3)).copy()
    nout[hit] = nn
    nout = nout[idx_[0], idx_[1]]
    Image.fromarray((np.clip(nout, 0, 1) * 255 + 0.5).astype(np.uint8)).resize((Wd // 2, H // 2), Image.LANCZOS) \
        .save(OUT + "-normal.webp", quality=88, method=6)
    print(f"{OUT}: {hit.sum()} texels, palm {np.mean(palm > 0.5):.1%}, pad {np.mean(pad > 0.5):.1%}, fingers {np.mean(fingers > 0.5):.1%}")


main()
