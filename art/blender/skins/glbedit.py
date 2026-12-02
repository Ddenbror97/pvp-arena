"""
Editing a skin's GLB in place (legs_finish.py, cloak_clear.py): read it, read an accessor as an
array, write it back with some accessors replaced (each its own buffer view, the buffer laid out
again); everything else (textures, skeletons, other meshes) byte for byte. Blender's space is z
up and the character faces -y; the file's is y up.
"""
import json
import struct

import numpy as np

COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def read_glb(path):
    b = open(path, "rb").read()
    assert b[:4] == b"glTF"
    n = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20:20 + n])
    o = 20 + n
    bl = struct.unpack("<I", b[o:o + 4])[0]
    return j, bytearray(b[o + 8:o + 8 + bl])


def accessor(j, bin_, k):
    a = j["accessors"][k]
    bv = j["bufferViews"][a["bufferView"]]
    dt = COMP[a["componentType"]]
    n = NCOMP[a["type"]]
    assert bv.get("byteStride", n * np.dtype(dt).itemsize) == n * np.dtype(dt).itemsize, \
        "interleaved buffer views are not handled"
    off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    arr = np.frombuffer(bytes(bin_[off:off + a["count"] * n * np.dtype(dt).itemsize]), dt).reshape(a["count"], n)
    return arr.copy()


def write_glb(path, j, bin_, replace):
    """`replace`: accessor index → new array (same component type): each gets its own buffer
    view's bytes; the buffer is laid out again, every view 4-byte aligned."""
    by_view = {j["accessors"][k]["bufferView"]: (k, arr) for k, arr in replace.items()}
    assert len(by_view) == len(replace), "two replaced accessors share a buffer view"
    for v, (k, _) in by_view.items():
        shared = [i for i, a in enumerate(j["accessors"]) if a.get("bufferView") == v and i != k]
        assert not shared, f"buffer view {v} is shared (accessors {k}, {shared})"
    out = bytearray()
    for v, bv in enumerate(j["bufferViews"]):
        if v in by_view:
            k, arr = by_view[v]
            a = j["accessors"][k]
            data = np.ascontiguousarray(arr.astype(COMP[a["componentType"]])).tobytes()
            a["count"] = int(arr.shape[0])
            a.pop("byteOffset", None)  # (its own view now, from its start)
            if "min" in a:
                a["min"] = [float(x) for x in arr.min(0)]
                a["max"] = [float(x) for x in arr.max(0)]
        else:
            off = bv.get("byteOffset", 0)
            data = bytes(bin_[off:off + bv["byteLength"]])
        while len(out) % 4:
            out.append(0)
        bv["byteOffset"] = len(out)
        bv["byteLength"] = len(data)
        out += data
    while len(out) % 4:
        out.append(0)
    j["buffers"][0]["byteLength"] = len(out)
    js = json.dumps(j, separators=(",", ":")).encode()
    js += b" " * ((4 - len(js) % 4) % 4)
    total = 12 + 8 + len(js) + 8 + len(out)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, total))
        f.write(struct.pack("<I4s", len(js), b"JSON") + js)
        f.write(struct.pack("<I4s", len(out), b"BIN\x00") + bytes(out))


def to_blender(P):
    return np.stack([P[:, 0], -P[:, 2], P[:, 1]], 1)


def to_gltf(P):
    return np.stack([P[:, 0], P[:, 2], -P[:, 1]], 1)
