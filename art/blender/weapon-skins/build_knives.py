"""Knife skins (2026-12-02): rebuild the Karambit skin files.

  node art/blender/weapon-skins/run.mjs dump karambit /tmp/ws/data/karambit.json
  (the original textures: extracted from public/fps/models/karambit.glb into <tex dir>)
  python3 art/blender/weapon-skins/build_knives.py /tmp/ws/data <tex dir> public/fps/models/weapon-skins [looks]

One atlas for the knife (first person and other players use the same model): karambit.skinuv.bin;
per skin the four tiers (high 2048, medium 1024, low 512, world 512).
"""
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TMP = "/tmp/ws/build"
SKINS = [
    ("karambit-purple-haze", "haze"),
    ("karambit-galaxy-emerald", "galaxy"),
    ("karambit-emerald-dream", "emerald"),
]
TIERS = {"high": 2048, "medium": 1024, "low": 512, "world": 512}


def run(*args):
    subprocess.run([sys.executable, *args], check=True, cwd=HERE)


def main():
    data, tex, out = (os.path.abspath(a) for a in sys.argv[1:4])
    only = set(sys.argv[4].split(",")) if len(sys.argv) > 4 else None
    os.makedirs(TMP, exist_ok=True)
    uv = f"{TMP}/karambit-uv2.npz"
    run("repack.py", f"{data}/karambit.json", "uv0", "2048", "-", uv, "", "--pad=8")
    os.replace(uv.replace(".npz", ".skinuv.bin"), f"{out}/karambit.skinuv.bin")
    for stem, look in SKINS:
        if only and look not in only:
            continue
        for tier, size in TIERS.items():
            run("bake_knife.py", look, f"{data}/karambit.json", uv, str(size), f"{out}/{stem}-{tier}", tex)


if __name__ == "__main__":
    main()
