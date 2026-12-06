"""
What flickers in edge-walk.mjs's frames, as an eye following the view sees it (needs numpy,
Pillow and OpenCV).

  python3 scripts/br/explorer/edge-walk.py <outDir> <sequence> <run> [<run> …]
      [--distances=<run>] [--box=name:x0,y0,x1,y1 …] [--picture=<out.png>] [--zoom=3]

The camera moves in every frame, so a pixel changing is not yet flicker: the picture moved. With
each frame's distances (a run captured with "distances": true) every point of the first frame
is followed through the others, wherever the camera went: each frame is scaled up as a screen
shows it (bilinear, 3×), sampled where the first frame's points now are, blurred a little (the
eye) and averaged back down. A point of a wall then keeps its place, and what its brightness
still does is the renderer's doing. Points hidden or out of view in any frame are left out.

Per run, over the view or a box of it:
  - flashing: points that go more than 16 of 255 one way and at once back (a one-frame blink);
  - unrest:   the mean change a frame that is not a steady drift (grey levels: blinks of any
              length, and crawling edges);
  - restless: points more than 24 off their own usual brightness in at least 4 frames (what
              reads as an edge crawling or a thin thing blinking);
  - sharp:    the mean step between neighbouring pixels of the frames as drawn (a blur shows
              here: every way of steadying a picture softens it a little).
A run drawn at three times the size ("scale": 3) is averaged down first: the picture an ideal
anti-aliasing would give, to read the others against.
--picture: the first frame of each run with its restless points in red, one above the other.
"""
import glob
import json
import math
import os
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw

LUMA = np.array([0.299, 0.587, 0.114], np.float32)
UP = 3  # the screen's scale-up the eye is modelled at
EYE_SIGMA = 1.5  # in scaled-up pixels: half a pixel of the frame


def to_linear(c):
    c = c / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_display(c):
    return 255.0 * np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - 0.055)


def picture(f, width):
    """A frame as RGB (0-255 floats). One drawn larger (a reference run) is averaged down, as light."""
    a = np.asarray(Image.open(f).convert("RGB"), np.float32)
    k = a.shape[1] // width
    if k > 1:
        h, w = a.shape[0] // k, a.shape[1] // k
        a = to_display(to_linear(a[: h * k, : w * k]).reshape(h, k, w, k, 3).mean(axis=(1, 3))).astype(np.float32)
    return a


def frames(d, width=1280):
    files = sorted(glob.glob(f"{d}/[0-9][0-9][0-9].png"))
    return np.stack([picture(f, width) @ LUMA for f in files])


def basis(eye, look):
    """The camera's axes in the world (columns: right, up, back), as three.js' lookAt."""
    f = np.array(look, float) - np.array(eye, float)
    f /= np.linalg.norm(f)
    r = np.cross(f, [0, 1, 0])
    r /= np.linalg.norm(r)
    return np.stack([r, np.cross(r, f), -f], axis=1)


def follow(L, dist_dir, cams):
    """The frames with every point of frame 0 held in its place, and where that could be done."""
    n, H, W = L.shape
    F = (H / 2) / math.tan(math.radians(cams["fov"] / 2))
    D = [np.fromfile(f"{dist_dir}/{i:03d}.f16", np.float16).astype(np.float32).reshape(H, W) for i in range(n)]
    hw, hh = W * UP, H * UP
    xs = (np.arange(hw, dtype=np.float32) + 0.5) / UP
    ys = (np.arange(hh, dtype=np.float32) + 0.5) / UP
    z0 = cv2.resize(D[0], (hw, hh), interpolation=cv2.INTER_NEAREST)
    c0 = cams["cameras"][0]
    R0 = basis(c0["eye"], c0["look"]).astype(np.float32)
    px = ((xs[None, :] - W / 2) / F) * z0
    py = (-(ys[:, None] - H / 2) / F) * z0
    cam = np.stack([px, py, -z0], axis=-1)
    world = cam @ R0.T + np.array(c0["eye"], np.float32)
    out, ok = [], np.ones((H, W), bool)
    for t in range(n):
        c = cams["cameras"][t]
        Rt = basis(c["eye"], c["look"]).astype(np.float32)
        v = (world - np.array(c["eye"], np.float32)) @ Rt
        zt = np.maximum(-v[..., 2], 1e-3)
        u = W / 2 + F * v[..., 0] / zt
        w = H / 2 - F * v[..., 1] / zt
        mx, my = (u * UP - 0.5).astype(np.float32), (w * UP - 0.5).astype(np.float32)
        hi = cv2.resize(L[t], (hw, hh), interpolation=cv2.INTER_LINEAR)
        st = cv2.remap(hi, mx, my, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        st = cv2.GaussianBlur(st, (0, 0), EYE_SIGMA)
        out.append(cv2.resize(st, (W, H), interpolation=cv2.INTER_AREA))
        # Seen in this frame too: in view, and nothing nearer there (nor the thing gone).
        dt = cv2.remap(cv2.resize(D[t], (hw, hh), interpolation=cv2.INTER_NEAREST), mx, my, cv2.INTER_NEAREST)
        seen = (u > 2) & (u < W - 2) & (w > 2) & (w < H - 2) & (np.abs(dt - zt) < 0.03 * zt + 0.3)
        ok &= cv2.resize(seen.astype(np.float32), (W, H), interpolation=cv2.INTER_AREA) > 0.999
    return np.stack(out), ok, D[0]


def measure(S, ok, box=None, flash=16.0, off=24.0, frames_off=4):
    if box:
        x0, y0, x1, y1 = box
        S, ok = S[:, y0:y1, x0:x1], ok[y0:y1, x0:x1]
    d = np.diff(S, axis=0)
    a, b = d[:-1], d[1:]
    blink = (((a * b) < 0) & (np.abs(a) > flash) & (np.abs(b) > flash)).any(axis=0)
    unrest = (np.abs(d).sum(axis=0) - np.abs(S[-1] - S[0])) / len(d)
    restless = np.sort(np.abs(S - np.median(S, axis=0)), axis=0)[-frames_off] > off
    return {
        "flashing": int((blink & ok).sum()),
        "unrest": float(unrest[ok].mean()) if ok.any() else 0.0,
        "restless": int((restless & ok).sum()),
        "points": int(ok.sum()),
    }


def sharp(L, box=None):
    if box:
        x0, y0, x1, y1 = box
        L = L[:, y0:y1, x0:x1]
    return 0.5 * float(np.abs(np.diff(L, axis=2)).mean() + np.abs(np.diff(L, axis=1)).mean())


def restless_map(S):
    return np.sort(np.abs(S - np.median(S, axis=0)), axis=0)[-4]


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    opts = [a[2:].split("=", 1) for a in sys.argv[1:] if a.startswith("--") and "=" in a]
    root, seq, runs = args[0], args[1], args[2:]
    opt = dict(opts)
    boxes = {"view": None}
    for k, v in opts:
        if k == "box":
            name, at = v.split(":")
            boxes[name] = [int(n) for n in at.split(",")]
    with_dist = opt.get("distances") or next(
        (os.path.basename(d).rsplit("." + seq, 1)[0] for d in sorted(glob.glob(f"{root}/*.{seq}")) if glob.glob(f"{d}/*.f16")), None
    )
    if not with_dist:
        sys.exit(f'no run of {seq} in {root} has distances ("distances": true in the plan)')
    dist_dir = f"{root}/{with_dist}.{seq}"
    cams = json.load(open(f"{dist_dir}/cameras.json"))
    print(f"== {seq}: flashing / unrest / restless (of the points followed), and how sharp")
    print(f"{'run':22s}" + "".join(f"{k:>27s}" for k in boxes) + f"{'sharp':>8s}")
    tiles = []
    for r in runs:
        L = frames(f"{root}/{r}.{seq}", cams["width"])
        S, ok, _ = follow(L, dist_dir, cams)
        row = f"{r:22s}"
        for k, b in boxes.items():
            m = measure(S, ok, b)
            row += f"{m['flashing']:9d}/{m['unrest']:6.3f}/{m['restless']:8d}"
        b = boxes.get(opt.get("sharp-box", ""), None)
        print(row + f"{sharp(L, b):8.2f}")
        if "picture" in opt:
            x0, y0, x1, y1 = boxes.get(opt.get("picture-box", ""), None) or (0, 0, cams["width"], cams["height"])
            zoom = int(opt.get("zoom", 3))
            m = restless_map(S)[y0:y1, x0:x1]
            base = S[0][y0:y1, x0:x1]
            rgb = np.stack([base * 0.55] * 3, axis=-1)
            rgb[..., 0] = np.clip(rgb[..., 0] + np.clip((m - 12) * 6, 0, 255) * ok[y0:y1, x0:x1], 0, 255)
            im = Image.fromarray(rgb.astype(np.uint8)).resize(((x1 - x0) * zoom, (y1 - y0) * zoom), Image.NEAREST)
            ImageDraw.Draw(im).text((4, 2), r, fill=(255, 255, 0))
            tiles.append(im)
    if tiles:
        sheet = Image.new("RGB", (max(t.width for t in tiles), sum(t.height for t in tiles)))
        y = 0
        for t in tiles:
            sheet.paste(t, (0, y))
            y += t.height
        sheet.save(opt["picture"])
