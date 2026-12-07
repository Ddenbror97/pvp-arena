"""
The world's flicker survey (2026-12-07, owner on Intel UHD: "Audit the entire world for this
flimmer, maybe use this red colour on the world to find more"): a walk at each of the island's
named places (world-survey.json: the eye on open ground looking at the place, stepping and
turning a little each frame), and for each, what flickers and on what.

  node scripts/br/explorer/edge-walk.mjs <captureDir> scripts/br/explorer/world-survey.json \
      --size=1392x661 --chromium=<headless chromium>
  python3 scripts/br/explorer/world-survey.py <captureDir> <outDir> [idsRoot|-] [run=low]

(A headless page holds about five places before it runs out of memory: give edge-walk.mjs the
plan in parts of five sequences each, the same `runs` entry with a shorter list.)

Per place: the points whose brightness wanders by more than 24 grey levels in at least four
frames with the view followed (restless, red in <outDir>/<place>.png) and the ones that jump
and come back by more than 16 within two frames (one-frame blinks, yellow), as edge-walk.py
measures them, and what they are on: each point put down to the models and materials its 3x3
block of the id pass shows (edge-walk.mjs `"ids": true`, window.explorer.ids), 1/k to each of
the k distinct ones. Pixels that show glass (an id named "(see-through)") or water (br-water)
are counted apart (blue): through glass a pixel holds a room and a reflection at once, which
following the view cannot hold still, and the water moves and glints by design. What is left
is what flickers on solid things. Ids may come from another capture of the same views
(`idsRoot`), so two runs (before and after a change) are put down to the same things.
Writes <outDir>/<place>.png and <outDir>/summary.json (places already in it are skipped).
"""
import glob, importlib.util, json, os, sys
import numpy as np
from PIL import Image, ImageDraw

spec = importlib.util.spec_from_file_location("ew", os.path.join(os.path.dirname(os.path.abspath(__file__)), "edge-walk.py"))
ew = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ew)

root, out = sys.argv[1], sys.argv[2]
ids_root = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] != "-" else root
run = sys.argv[4] if len(sys.argv) > 4 else "low"
os.makedirs(out, exist_ok=True)
summary = json.load(open(f"{out}/summary.json")) if os.path.exists(f"{out}/summary.json") else {}
only = os.environ.get("ONLY")
for d in sorted(glob.glob(f"{root}/{run}.*")):
    seq = os.path.basename(d).split(".", 1)[1]
    if only and seq not in only.split(","):
        continue
    di = f"{ids_root}/{run}.{seq}"
    if seq in summary or not os.path.exists(f"{di}/ids.json") or not glob.glob(f"{d}/023.f16"):
        continue
    cams = json.load(open(f"{d}/cameras.json"))
    W, H = cams["width"], cams["height"]
    L = ew.frames(d, W)
    S, ok, D0 = ew.follow(L, d, cams)
    dd = np.diff(S, axis=0)
    a, b = dd[:-1], dd[1:]
    blink = (((a * b) < 0) & (np.abs(a) > 16) & (np.abs(b) > 16)).any(axis=0) & ok
    restless = (np.sort(np.abs(S - np.median(S, axis=0)), axis=0)[-4] > 24) & ok
    meta = json.load(open(f"{di}/ids.json"))
    k = meta["width"] // W
    raw = np.fromfile(f"{di}/ids.rgba", np.uint8).reshape(meta["height"], meta["width"], 4).astype(np.int64)
    ids = raw[..., 0] + raw[..., 1] * 256 + raw[..., 2] * 65536
    ids = ids[: H * k, : W * k].reshape(H, k, W, k).transpose(0, 2, 1, 3).reshape(H, W, k * k)
    names = meta["names"]
    # (Glass, not the generic buildings' window frames, which are drawn blended to fade out.)
    glass_ids = np.array([i for i, n in enumerate(names) if n.endswith("(see-through)") and "frames" not in n] or [-1])
    water_ids = np.array([i for i, n in enumerate(names) if n.startswith("br-water|")] or [-1])
    glass = np.isin(ids, glass_ids).any(axis=2)
    water = np.isin(ids, water_ids).any(axis=2) & ~glass
    solid = ~glass & ~water
    def attribute(mask):
        score = {}
        ys, xs = np.nonzero(mask)
        for y, x in zip(ys, xs):
            u = np.unique(ids[y, x])
            for i in u:
                n = names[i] if i < len(names) else f"?{i}"
                score[n] = score.get(n, 0.0) + 1.0 / len(u)
        return sorted(score.items(), key=lambda t: -t[1])
    rs, bl = attribute(restless & solid), attribute(blink & solid)
    dist = D0[restless & solid]
    bands = {f"<{e}": int(((dist >= s) & (dist < e)).sum()) for s, e in [(0, 25), (25, 50), (50, 100), (100, 200), (200, 400), (400, 1e9)]}
    base = S[0] * 0.55
    rgb = np.stack([base] * 3, axis=-1)
    rgb[glass | water] *= 0.5
    rgb[restless & solid] = [255, 0, 0]
    rgb[blink & solid] = [255, 230, 0]
    rgb[(restless | blink) & ~solid] = [70, 110, 255]
    im = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))
    ImageDraw.Draw(im).text((6, 4), f"{seq}: on solid things restless {int((restless & solid).sum())} (red), one-frame blinks {int((blink & solid).sum())} (yellow); through glass or on water {int(((restless | blink) & ~solid).sum())} (blue)", fill=(255, 255, 255))
    im.save(f"{out}/{seq}.png", optimize=True)
    summary[seq] = {
        "restless": int((restless & solid).sum()), "blinks": int((blink & solid).sum()),
        "glass": {"restless": int((restless & glass).sum()), "blinks": int((blink & glass).sum())},
        "water": {"restless": int((restless & water).sum()), "blinks": int((blink & water).sum())},
        "points": int(ok.sum()), "bands": bands,
        "restlessBy": [[n, round(v, 1)] for n, v in rs[:40]], "blinkBy": [[n, round(v, 1)] for n, v in bl[:30]],
    }
    json.dump(summary, open(f"{out}/summary.json", "w"), indent=1)
    print(f"{seq:28s} solid restless {summary[seq]['restless']:5d} blinks {summary[seq]['blinks']:5d} | glass {summary[seq]['glass']} water {summary[seq]['water']} | " + "; ".join(f"{n} {v:.0f}" for n, v in bl[:3]), flush=True)
