"""
The game's poses for the skin pipeline (game-poses.json, made by
scripts/fps/skin-preview/poses.mjs from the game's own characters and update loop): an outfit's
vertices as the game draws them in any of its poses, without a browser.

  posed(P, joints, weights, names, rig, pose) -> (Q, A)

P: the outfit's vertices as in its file (glTF space, y up); joints/weights: its JOINTS_0 and
WEIGHTS_0; names: its skin's joint names. Q: the vertices posed, in the character's own space
(feet at the origin); A: per vertex the 3×3 that takes a move made in the file to the move it makes
posed (so a move wanted in a pose is A⁻¹ of it in the file).
"""
import json
import os
import re

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
_cache = {}


def library():
    if "lib" not in _cache:
        _cache["lib"] = json.load(open(os.path.join(HERE, "game-poses.json")))["poses"]
    return _cache["lib"]


def poses(rig):
    return list(library()[rig])


def sanitized(name):
    """A bone's name as three.js's loader gives it (PropertyBinding.sanitizeNodeName)."""
    return re.sub(r"[\[\]\.:\/]", "", re.sub(r"\s", "_", name))


def posed(P, joints, weights, names, rig, pose):
    bones = library()[rig][pose]
    used = np.zeros(len(names), bool)
    used[np.unique(joints[weights > 0])] = True
    M = np.zeros((len(names), 4, 4))
    for k, n in enumerate(names):
        m = bones.get(n, bones.get(sanitized(n)))
        if m is None:
            if used[k]:
                raise KeyError(f"{n}: not in game-poses.json ({rig})")
            continue
        M[k] = np.array(m, dtype=np.float64).reshape(4, 4).T  # (three's column-major)
    E = np.einsum("vk,vkij->vij", weights.astype(np.float64), M[joints.astype(np.int64)])
    Q = np.einsum("vij,vj->vi", E[:, :3, :3], P) + E[:, :3, 3]
    return Q, E[:, :3, :3]
