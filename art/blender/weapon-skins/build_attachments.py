"""Weapon skins on battle royale attachments (owner, 2026-12-02): rebuild the attachment skin files.

  for each attachment (node in public/fps/br/models/attachments.glb):
    node art/blender/weapon-skins/run.mjs dump public/fps/br/models/attachments.glb \\
      /tmp/wsa/data/att-<id>.json --root=<node> --scale=2
  python3 art/blender/weapon-skins/build_attachments.py /tmp/wsa/data public/fps/models/weapon-skins

Per attachment: one UV sidecar (att-<id>.skinuv.bin); per skin whose gun takes it (items.ts
`fits`; the M4's Silencer is its own suppressor, painted with the gun): textures at 1024
(first person, standard and balanced) and 512 (low tier and other players' guns).
"""
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TMP = "/tmp/wsa/build"

ATTACHMENTS = {
    # id: meshes the skin leaves alone (the lenses of the 4x and the 6x are their own meshes)
    "silencer": "",
    "scope-4x": "Scope_1_Material_0",
    "scope-6x": "Scope_3001_Material_0",
    "scope-15x": "",
}
# skin texture stem, look (bake_attachment.py), the attachments its gun takes
SKINS = [
    ("ak47-rainbow-overdrive", "rainbow", ("silencer", "scope-4x", "scope-6x", "scope-15x")),
    ("m4a1-galaxy-rift", "galaxy", ("scope-4x", "scope-6x", "scope-15x")),
    ("awp-crimson-cosmos", "cosmos", ("silencer", "scope-4x", "scope-6x", "scope-15x")),
    ("deagle-scarlet-nebula", "scarlet", ("silencer",)),
    ("spas12-cosmic-marble", "marble", ("silencer",)),
    ("mp5-crystal-chrome", "crystal", ("silencer", "scope-4x", "scope-6x")),
    ("hunting-astral-gilt", "astral", ("silencer", "scope-4x", "scope-6x", "scope-15x")),
]
SIZES = {"high": 1024, "low": 512}


def run(*args):
    subprocess.run([sys.executable, *args], check=True, cwd=HERE)


ONLY: set = set()


def main():
    global ONLY
    data, out = (os.path.abspath(a) for a in sys.argv[1:3])
    ONLY = set(sys.argv[3].split(",")) if len(sys.argv) > 3 else set()
    os.makedirs(TMP, exist_ok=True)
    for att, skip in ATTACHMENTS.items():
        uv = f"{TMP}/att-{att}-uv2.npz"
        run("repack.py", f"{data}/att-{att}.json", "uv0", "1024", "-", uv, "", "--pad=4",
            *([f"--skip={skip}"] if skip else []))
        os.replace(uv.replace(".npz", ".skinuv.bin"), f"{out}/att-{att}.skinuv.bin")
        for stem, look, atts in SKINS:
            if att not in atts or (ONLY and look not in ONLY):
                continue
            for tier, size in SIZES.items():
                prefix = f"{out}/{stem}-att-{att}-{tier}"
                run("bake_attachment.py", look, att, f"{data}/att-{att}.json", uv, str(size), prefix)
                os.remove(f"{prefix}-linear.npz")


if __name__ == "__main__":
    main()
