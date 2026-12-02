"""Side and top silhouettes of a dumped gun, parts coloured, for designing the skin's patterns."""
import sys
import numpy as np
from PIL import Image
sys.path.insert(0, __import__("os").path.dirname(__file__))
from gunmesh import load, raster_triangles

parts = load(sys.argv[1])
out = sys.argv[2]
allp = np.concatenate([p.pos for p in parts])
lo, hi = allp.min(0), allp.max(0)
S = 1400 / (hi[2] - lo[2])
views = {"side": (2, 1, 0, 1), "top": (2, 0, 1, 1), "left": (2, 1, 0, -1)}
colors = np.array([[230, 80, 80], [80, 200, 80], [80, 120, 240], [230, 200, 60], [200, 80, 220], [60, 210, 210], [240, 140, 40], [150, 150, 150], [120, 60, 30], [250, 250, 250], [90, 170, 120], [170, 90, 120]])
for vname, (ax, ay, az, sgn) in views.items():
    W = 1500; Hh = int((hi[ay] - lo[ay]) * S) + 100
    img = np.zeros((Hh, W, 3), np.uint8) + 20
    zb = np.full((Hh, W), -1e9)
    for k, p in enumerate(parts):
        tri = p.pos[p.index]
        xy = np.stack([(tri[..., ax] - lo[ax]) * S + 50, Hh - 50 - (tri[..., ay] - lo[ay]) * S], -1)
        if sgn < 0:
            xy[..., 0] = W - xy[..., 0]
        nt = p.nor[p.index].mean(1)
        for t, ys, xs, bc in raster_triangles(xy, (W, Hh)):
            depth = (bc * (tri[t, :, az] * sgn)[None]).sum(1)
            m = depth > zb[ys, xs]
            shade = 0.35 + 0.65 * abs(nt[t][az])
            img[ys[m], xs[m]] = (colors[k % len(colors)] * shade).astype(np.uint8)
            zb[ys[m], xs[m]] = depth[m]
    # ruler every 0.1 along z
    for zz in np.arange(np.ceil(lo[2] * 10) / 10, hi[2], 0.1):
        x = int((zz - lo[2]) * S + 50)
        x = W - x if sgn < 0 else x
        img[:12, x] = 255
    Image.fromarray(img).save(f"{out}-{vname}.png")
print("parts:", [(k, p.name) for k, p in enumerate(parts)])
