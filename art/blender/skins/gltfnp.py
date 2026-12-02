"""Minimal glTF 2.0 reader (numpy): primitives with skin data in bind space, the skin's bind
skeleton from its inverse bind matrices, material base colour textures. Y-up glTF to Blender
Z-up (x, -z, y)."""
import json, os, re
import numpy as np

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
ZUP = np.eye(3)  # set per source


class Gltf:
    def __init__(self, path):
        self.dir = os.path.dirname(path)
        self.g = json.load(open(path))
        self.bufs = [open(os.path.join(self.dir, b["uri"]), "rb").read() for b in self.g["buffers"]]

    def acc(self, i):
        a = self.g["accessors"][i]
        bv = self.g["bufferViews"][a["bufferView"]]
        dt = np.dtype(CT[a["componentType"]])
        n = NC[a["type"]]
        off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
        stride = bv.get("byteStride", 0) or dt.itemsize * n
        buf = self.bufs[bv["buffer"]]
        cnt = a["count"]
        raw = np.frombuffer(buf, np.uint8, count=stride * (cnt - 1) + dt.itemsize * n, offset=off)
        out = np.lib.stride_tricks.as_strided(raw, shape=(cnt, dt.itemsize * n), strides=(stride, 1)).copy()
        arr = out.view(dt).reshape(cnt, n)
        if a.get("normalized"):
            arr = arr.astype(np.float64) / np.iinfo(dt).max
        return arr.astype(np.float64) if dt == np.float32 else arr

    def joint_names(self, skin=0):
        s = self.g["skins"][skin]
        return [re.sub(r"_\d+$", "", self.g["nodes"][j].get("name", f"j{j}")) for j in s["joints"]]

    def bind_skeleton(self, skin=0):
        """name -> 4x4 bind matrix (Blender Z-up)."""
        s = self.g["skins"][skin]
        ibm = self.acc(s["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)  # column-major
        out = {}
        Z4 = np.eye(4); Z4[:3, :3] = ZUP
        for name, m in zip(self.joint_names(skin), ibm):
            out[name] = Z4 @ np.linalg.inv(m)
        return out

    def image_of(self, mat_index, key="baseColorTexture"):
        m = self.g["materials"][mat_index]
        pbr = m.get("pbrMetallicRoughness", {})
        t = pbr.get(key) if key in pbr else m.get(key)
        if not t:
            return None
        img = self.g["images"][self.g["textures"][t["index"]]["source"]]
        return os.path.join(self.dir, img["uri"])

    def primitives(self):
        for mi, m in enumerate(self.g["meshes"]):
            for p in m["primitives"]:
                at = p["attributes"]
                d = {"mesh": mi, "name": m.get("name"), "material": p.get("material"),
                     "matname": self.g["materials"][p["material"]]["name"] if "material" in p else None}
                d["P"] = self.acc(at["POSITION"]) @ ZUP.T
                if "NORMAL" in at:
                    d["N"] = self.acc(at["NORMAL"]) @ ZUP.T
                if "TEXCOORD_0" in at:
                    d["UV"] = self.acc(at["TEXCOORD_0"])
                if "JOINTS_0" in at:
                    d["J"] = self.acc(at["JOINTS_0"]).astype(int)
                    d["W"] = self.acc(at["WEIGHTS_0"]).astype(float)
                d["I"] = self.acc(p["indices"]).astype(int).reshape(-1, 3) if "indices" in p else np.arange(len(d["P"])).reshape(-1, 3)
                yield d
