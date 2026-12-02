"""Weapon skins (2026-12-01): rebuild every shipped skin file from the gun GLBs.

  npm run build (not needed) - run by hand after changing a design:
  node art/blender/weapon-skins/run.mjs dump <stem> /tmp/ws/data/<stem>.json   (for each gun file)
  python3 -I art/blender/weapon-skins/build_skins.py /tmp/ws/data <carbon dir unused> public/fps/models/weapon-skins

Per skin: first-person/1v1 textures at three tiers (high 2048, medium 1024, low 512) on the
authored gun, one 512 set on the lighter third-person world rifle, and the runtime UV
sidecars (repack.py). Plus the shared star layers the galaxy shader scrolls (stars.webp).
"""
import os
import subprocess
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
TMP = "/tmp/ws/build"

SKINS = [
    # skin file stem, gun stem, baker, uv attrs authored / world, split meshes
    ("ak47-rainbow-overdrive", "ak47", "bake_ak47.py", "uv1", "uv1"),
    ("m4a1-galaxy-rift", "m4a1", "bake_m4a1.py", "uv0", "uv0"),
]
TIERS = {"high": 2048, "medium": 1024, "low": 512}
SPLIT = {"m4a1": "CarryHandleGeometry"}


def run(*args):
    subprocess.run([sys.executable, *args], check=True, cwd=HERE)


def stars(path, size=512, seed=7):
    """Three tileable star layers (R big and sparse, G medium, B fine and dense)."""
    rng = np.random.default_rng(seed)
    img = np.zeros((size, size, 3), np.float32)
    yy, xx = np.mgrid[0:size, 0:size]
    for ch, (count, rmin, rmax) in enumerate([(26, 1.4, 2.4), (110, 0.9, 1.5), (420, 0.6, 1.0)]):
        for _ in range(count):
            cx, cy = rng.uniform(0, size, 2)
            r = rng.uniform(rmin, rmax)
            b = rng.uniform(0.5, 1.0)
            dx = (xx - cx + size / 2) % size - size / 2
            dy = (yy - cy + size / 2) % size - size / 2
            img[..., ch] = np.maximum(img[..., ch], b * np.exp(-(dx * dx + dy * dy) / (r * r)))
    Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8)).save(path, lossless=True, method=6)


def main():
    data, _unused, out = (os.path.abspath(a) for a in sys.argv[1:4])
    os.makedirs(TMP, exist_ok=True)
    os.makedirs(out, exist_ok=True)
    for skin, gun, baker, uva, uvw in SKINS:
        weights = f"{gun}-weights.json"
        split = SPLIT.get(gun, "")
        # first person / 1v1 (authored file)
        uv = f"{TMP}/{gun}-authored-uv2.npz"
        run("repack.py", f"{data}/{gun}-authored.json", uva, "2048", weights, uv, split)
        os.replace(uv.replace(".npz", ".skinuv.bin"), f"{out}/{gun}-authored.skinuv.bin")
        for tier, size in TIERS.items():
            run(baker, f"{data}/{gun}-authored.json", uv, str(size), f"{out}/{skin}-{tier}")
            os.remove(f"{out}/{skin}-{tier}-linear.npz")
        # third person (world rifle)
        uv = f"{TMP}/{gun}-world-uv2.npz"
        run("repack.py", f"{data}/{gun}-world.json", uvw, "512", weights, uv, "", "--pad=3")
        os.replace(uv.replace(".npz", ".skinuv.bin"), f"{out}/{gun}-world.skinuv.bin")
        run(baker, f"{data}/{gun}-world.json", uv, "512", f"{out}/{skin}-world")
        os.remove(f"{out}/{skin}-world-linear.npz")
    stars(f"{out}/stars.webp")


if __name__ == "__main__":
    main()
