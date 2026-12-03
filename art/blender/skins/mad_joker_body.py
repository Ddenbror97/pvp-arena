"""
Mad Joker's body (mad_joker.py): Jungle Jim's CC4 fighter (`sources/fighter`, CC BY), read in his
bind pose with his own skin weights, exactly as Sakura Rogue's Anna (sakura_body: the same CC4
skeleton, so the same landmarks, bone maps and fit to the game's unchanged rigs).

Two differences from Anna's file: the fighter's materials are spec-gloss (the colour map is the
extension's `diffuseTexture`), and his eyes are `Eye_Left` / `Eye_Right`. His clothes (elbow
pads, western boots, gloves, shorts) and hair cards are not read: only skin, eyes and nails.
"""
import numpy as np

import sakura_body as SB
from gltfnp import Gltf

PARTS = {
    "Std_Skin_Head": "head", "Std_Skin_Body": "body", "Std_Skin_Arm": "arm", "Std_Skin_Leg": "leg",
    "Eye_Left": "eye", "Eye_Right": "eye", "Std_Nails": "nails",
}


def image_of(G, mat_index, key):
    m = G.g["materials"][mat_index]
    sg = m.get("extensions", {}).get("KHR_materials_pbrSpecularGlossiness", {})
    if key == "baseColorTexture":
        t = sg.get("diffuseTexture") or m.get("pbrMetallicRoughness", {}).get("baseColorTexture")
    else:
        t = m.get(key)
    if not t:
        return None
    img = G.g["images"][G.g["textures"][t["index"]]["source"]]
    import os
    return os.path.join(G.dir, img["uri"])


def load(path):
    """(bind skeleton {name: 4x4, metres}, parts) as sakura_body.load."""
    G = Gltf(path)
    B = {n: m.copy() for n, m in G.bind_skeleton().items()}
    for m in B.values():
        m[:3, 3] *= SB.CM
    names = G.joint_names()
    parts = []
    for d in G.primitives():
        part = PARTS.get(d["matname"])
        if not part:
            continue
        d["part"] = part
        d["P"] = d["P"] * SB.CM
        d["image"] = image_of(G, d["material"], "baseColorTexture")
        d["normal_image"] = image_of(G, d["material"], "normalTexture")
        d["names"] = names
        parts.append(d)
    return B, parts


def joints(B):
    return {n: m[:3, 3] for n, m in B.items()}


def head_frame(B, parts):
    """Head centre (between the ears, at the eyes' height a little back), the eyes, and the
    head's top and chin, in his bind space."""
    J = joints(B)
    eL, eR = J["CC_Base_L_Eye"], J["CC_Base_R_Eye"]
    head = np.concatenate([p["P"] for p in parts if p["part"] == "head"])
    front = head[head[:, 1] < -0.05]
    chin_z = front[(np.abs(front[:, 0]) < 0.01)][:, 2].min()
    eyes = (eL + eR) / 2
    centre = np.array([0.0, eyes[1] + 0.07, eyes[2] - 0.005])
    return {"centre": centre, "eyeL": eL, "eyeR": eR, "eyes": eyes, "top": head[:, 2].max(),
            "chin": chin_z, "neck_low": J["CC_Base_NeckTwist01"]}
