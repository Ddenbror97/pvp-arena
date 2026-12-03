"""
Textures and output for build_skin.py: one atlas per skin (colour, normal, metal/rough), every
part's UVs moved into its cell and its pixels recoloured into the skin's palette; then the parts
merged into one outfit mesh per rig, checks rendered and the GLB exported.

Atlas cells (u0, v0, u1, v1; Blender UVs, v up). The garments' own UVs fill their cell.
"""
import bpy, bmesh, json, math, os, sys
import numpy as np
from PIL import Image, ImageFilter

import skinlib as S

HERE = S.HERE
CELLS = {
    "shirt": (0.0, 0.5, 0.5, 1.0),
    "trousers": (0.5, 0.5, 1.0, 1.0),
    "vest": (0.0, 0.0, 0.5, 0.5),
    "boots": (0.5, 0.25, 0.75, 0.5),
    "headwear": (0.75, 0.25, 1.0, 0.5),
    "kept-police": (0.5, 0.0, 0.75, 0.25),
    "kept-terrorist": (0.75, 0.0, 1.0, 0.25),
}
SIZE = {"color": 2048, "normal": 1024, "mr": 512}


def hexrgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], float) / 255


def load_rgb(path, size=None):
    im = Image.open(path).convert("RGB")
    if size:
        im = im.resize((size, size), Image.LANCZOS)
    return np.asarray(im).astype(np.float32) / 255


def lum(a):
    return a[..., 0] * 0.2126 + a[..., 1] * 0.7152 + a[..., 2] * 0.0722


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def recolor(src, palette, classify=None, contrast=1.0, floor=0.55, ceil=1.6, mask=None):
    """Keep the source's light/dark detail, replace its colour. `classify` gives each texel a
    0..1 weight for palette[1] over palette[0] (e.g. the Gorka's blue-grey panels)."""
    L = lum(src)
    valid = L > 0.02 if mask is None else mask
    w = classify(src) if classify else np.zeros(L.shape, np.float32)
    out = np.zeros_like(src)
    for k, col in enumerate(palette[:2] if classify else palette[:1]):
        sel = (w >= 0.5) if k else (w < 0.5)
        sel &= valid
        m = L[sel].mean() if sel.any() else 0.25
        d = np.clip((L / max(m, 1e-3)) ** contrast, floor, ceil)
        layer = np.asarray(col)[None, None, :] * d[..., None]
        wk = w if k else (1 - w)
        out += layer * wk[..., None]
    return np.clip(out, 0, 1)


def gorka_panels(src):
    """Blue-grey reinforcement panels (blue >= the red/green mean) vs the olive fabric."""
    r, g, b = src[..., 0], src[..., 1], src[..., 2]
    return smoothstep(-0.01, 0.025, b - (r + g) / 2)


def wear(rgb, amount, seed, dust=None):
    """Subtle fabric wear: low-frequency mottling, lighter where dust settles."""
    rng = np.random.default_rng(seed)
    h, w = rgb.shape[:2]
    n = rng.random((max(h // 64, 4), max(w // 64, 4))).astype(np.float32)
    n = np.asarray(Image.fromarray((n * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)) / 255.0
    out = rgb * (1 + (n[..., None] - 0.5) * amount)
    if dust is not None:
        out = out * (1 - dust[3]) + hexrgb(dust[:3] if isinstance(dust[:3], str) else dust[0]) * dust[3]
    return np.clip(out, 0, 1)


class Atlas:
    def __init__(self, skin, cfg):
        self.skin, self.cfg = skin, cfg
        n = SIZE["color"]
        self.color = np.zeros((n, n, 3), np.float32) + 0.2
        self.normal = np.zeros((SIZE["normal"], SIZE["normal"], 3), np.float32) + [0.5, 0.5, 1.0]
        self.mr = np.zeros((SIZE["mr"], SIZE["mr"], 3), np.float32) + [0, 0.88, 0]
        self.done = set()
        self.baked = {}  # premium parts' maps by cell (shared by both rigs)
        CELLS.update({k: tuple(v) for k, v in cfg.get("cells", {}).items()})

    def rect(self, cell, size):
        u0, v0, u1, v1 = CELLS[cell] if isinstance(cell, str) else cell
        x0, x1 = int(round(u0 * size)), int(round(u1 * size))
        y0, y1 = int(round((1 - v1) * size)), int(round((1 - v0) * size))
        return x0, y0, x1, y1

    def paste(self, cell, color=None, normal=None, rough=None, metal=None):
        for key, img in (("color", color), ("normal", normal)):
            if img is None:
                continue
            arr = getattr(self, key)
            x0, y0, x1, y1 = self.rect(cell, arr.shape[0])
            arr[y0:y1, x0:x1] = resize(img, (x1 - x0, y1 - y0))
        x0, y0, x1, y1 = self.rect(cell, self.mr.shape[0])
        if rough is not None:
            self.mr[y0:y1, x0:x1, 1] = resize(np.atleast_3d(rough)[..., 0], (x1 - x0, y1 - y0)) if np.ndim(rough) else rough
        if metal is not None:
            self.mr[y0:y1, x0:x1, 2] = resize(np.atleast_3d(metal)[..., 0], (x1 - x0, y1 - y0)) if np.ndim(metal) else metal

    def material(self):
        mat = bpy.data.materials.new(f"skin-{self.skin}")
        mat.use_nodes = True
        nt = mat.node_tree
        bsdf = nt.nodes["Principled BSDF"]
        out_dir = os.path.join(HERE, "build", self.skin)
        os.makedirs(out_dir, exist_ok=True)
        imgs = {}
        for key in ("color", "normal", "mr"):
            arr = getattr(self, key)
            p = os.path.join(out_dir, f"{key}.png")
            Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8)).save(p)
            im = bpy.data.images.load(p)
            im.name = f"{self.skin}-{key}"
            if key != "color":
                im.colorspace_settings.name = "Non-Color"
            imgs[key] = im
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = imgs["color"]
        nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = imgs["normal"]
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = 1.0
        nt.links.new(t.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = imgs["mr"]
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(t.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
        return mat

    def used_mask(self, size):
        m = np.zeros((size, size), bool)
        for cell in self.done:
            x0, y0, x1, y1 = self.rect(cell, size)
            m[y0:y1, x0:x1] = True
        return m


def resize(img, wh):
    w, h = wh
    if img.ndim == 2:
        im = Image.fromarray(img.astype(np.float32), mode="F").resize((w, h), Image.BILINEAR)
        return np.asarray(im)
    im = Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).resize((w, h), Image.LANCZOS)
    return np.asarray(im).astype(np.float32) / 255


# -----------------------------------------------------------------------------------------


def src(*p):
    return os.path.join(HERE, "sources", *p)


def set_uv(o, fn):
    uv = o.data.uv_layers.active.data
    a = np.empty(len(uv) * 2)
    uv.foreach_get("uv", a)
    a = fn(a.reshape(-1, 2))
    uv.foreach_set("uv", a.ravel())


def to_cell(cell, crop=(0, 0, 1, 1)):
    u0, v0, u1, v1 = CELLS[cell] if isinstance(cell, str) else cell
    cu0, cv0, cu1, cv1 = crop

    def f(a):
        t = (a - [cu0, cv0]) / [cu1 - cu0, cv1 - cv0]
        t = np.clip(t, 0.002, 0.998)
        return np.array([u0, v0]) + t * [u1 - u0, v1 - v0]

    return f


def gloss_to_rough(path, size):
    im = Image.open(path)
    a = np.asarray(im.convert("LA").resize((size, size))).astype(np.float32) / 255
    return 1 - a[..., 1] * 0.6


def paint_garments(atlas):
    c = atlas.cfg
    if c.get("neon"):  # Neon Maverick paints its own (stylized.py)
        import stylized
        return stylized.paint_garments(atlas, sys.modules[__name__])
    pal = lambda k: [hexrgb(x) for x in c[k]]
    n = 1024
    for cell, tex, key, seed in (("shirt", "Material_17", "shirt", 1), ("trousers", "Material_16", "trousers", 2)):
        src_c = load_rgb(src("gorka", "textures", f"{tex}_diffuse.png"), n)
        ao = load_rgb(src("gorka", "textures", f"{tex}_occlusion.png"), n)[..., 0]
        lo_, hi_ = c.get("detail_range", [0.55, 1.6])
        col = recolor(src_c, pal(key), gorka_panels, contrast=c.get("contrast", 1.0), floor=lo_, ceil=hi_)
        col *= (0.55 + 0.45 * ao)[..., None]
        col = wear(col, c.get("wear", 0.08), seed)
        if c.get("dust"):
            col = dusty(col, c["dust"], seed, low=(key == "trousers"))
        nor = load_rgb(src("gorka", "textures", f"{tex}_normal.png"), 512)
        atlas.paste(cell, color=col, normal=soften_normal(nor, c.get("normal_strength", 0.8)),
                    rough=np.full((64, 64), c["rough"]["fabric"], np.float32))
        atlas.done.add(cell)
    # Vest: the source is near black with grey webbing; its flag patch is painted over.
    v = load_rgb(src("vest", "textures", "Material_001_baseColor.jpeg"), n)
    v = paint_over(v, FLAG, FLAG_FILL)
    v = paint_over(v, ID_TAPE, ID_FILL)
    col = recolor(v, pal("vest")[:1], None, contrast=1.0, floor=0.5, ceil=1.9)
    col = wear(col, c.get("wear", 0.08), 3)
    if c.get("dust"):
        col = dusty(col, c["dust"], 3)
    # Cordura, with the brightest texels (buckles, clips, magazine bodies) a little glossier.
    rough = np.where(lum(resize(v, (64, 64))) > 0.5, c["rough"]["hardware"], c["rough"]["vest"]).astype(np.float32)
    atlas.paste("vest", color=col, normal=height_normal(v, 512, 2.0), rough=rough)
    atlas.done.add("vest")
    # Boots: the scanned leather; its grey scan seams are pulled to the boot's own mean.
    b = np.asarray(Image.open(src("boot", "textures", "wire_008110135_diffuse.png")).convert("RGB").resize((n, n))).astype(np.float32) / 255
    col = recolor(b, pal("boots"), None, contrast=0.8, floor=0.65, ceil=1.35)
    if c.get("dust"):
        col = dusty(col, c["dust"], 4, low=True)
    nb = load_rgb(src("boot", "textures", "wire_008110135_normal.jpeg"), 512)
    atlas.paste("boots", color=col, normal=soften_normal(nb, 0.9), rough=c["rough"]["boots"])
    atlas.done.add("boots")


# The vest's colour map (fractions of its width/height, top-left origin): the chest flag and
# the pale ID tape beside it, each filled from a plain patch of the same panel next to it.
FLAG = (0.693, 0.312, 0.758, 0.400)
FLAG_FILL = (0.700, 0.405, 0.765, 0.493)
ID_TAPE = (0.627, 0.286, 0.676, 0.324)
ID_FILL = (0.627, 0.330, 0.676, 0.368)


def paint_over(v, rect, fill):
    h, w = v.shape[:2]
    x0, y0, x1, y1 = int(rect[0] * w), int(rect[1] * h), int(rect[2] * w), int(rect[3] * h)
    a0, b0, a1, b1 = int(fill[0] * w), int(fill[1] * h), int(fill[2] * w), int(fill[3] * h)
    out = v.copy()
    out[y0:y1, x0:x1] = resize(v[b0:b1, a0:a1], (x1 - x0, y1 - y0))
    return out


def soften_normal(n, k):
    v = n * 2 - 1
    v[..., :2] *= k
    v /= np.linalg.norm(v, axis=-1, keepdims=True) + 1e-6
    return v * 0.5 + 0.5


def height_normal(rgb, size, strength):
    """A gentle normal map from the colour's luminance (the vest ships without one)."""
    L = lum(resize(rgb, (size, size)))
    L = np.asarray(Image.fromarray((L * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))).astype(np.float32) / 255
    dx = np.gradient(L, axis=1) * strength
    dy = np.gradient(L, axis=0) * strength
    nz = np.ones_like(L)
    v = np.dstack([-dx, dy, nz])
    v /= np.linalg.norm(v, axis=-1, keepdims=True)
    return v * 0.5 + 0.5


def dusty(col, dust, seed, low=False):
    """Fine dust: a sandy film, heavier in low-frequency patches (and toward the bottom)."""
    rng = np.random.default_rng(seed + 100)
    h, w = col.shape[:2]
    n = rng.random((16, 16)).astype(np.float32)
    n = np.asarray(Image.fromarray((n * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)) / 255.0
    k = dust["amount"] * smoothstep(0.35, 0.9, n)
    if low:
        k = k * (0.6 + 0.8 * np.linspace(0, 1, h)[:, None])
    return np.clip(col * (1 - k[..., None]) + hexrgb(dust["color"]) * k[..., None], 0, 1)


# -----------------------------------------------------------------------------------------


def place_parts(atlas, role, parts, body):
    if "shirt" not in atlas.done:
        paint_garments(atlas)
    for o in parts["shirt"]:
        set_uv(o, to_cell("shirt"))
    for o in parts["trousers"]:
        set_uv(o, to_cell("trousers"))
    for o in parts["boots"]:
        set_uv(o, to_cell("boots"))
    for o in parts["vest"]:
        if o.name.endswith("patches"):
            set_uv(o, to_cell(PATCH_CELL))
            if "patch" not in atlas.done:
                paint_patch(atlas)
        else:
            set_uv(o, to_cell("vest"))
    for o in parts["headwear"]:
        if "balaclava" in o.name or "gaiter" in o.name or o.name.endswith("-neck"):
            set_uv(o, to_cell("headwear"))
            if "headwear" not in atlas.done:
                paint_knit(atlas)
        elif "shemagh" in o.name:
            set_uv(o, lambda a: to_cell("headwear")(np.mod(a, 1.0) * 0.999))
            if "headwear" not in atlas.done:
                paint_shemagh(atlas)
    for o in parts["kept"]:
        paint_kept(atlas, role, o, body)
    for o, cell in parts.get("premium", []) + parts.get("premium_vest", []):
        set_uv(o, to_cell(cell))
        if cell not in atlas.done:
            m = atlas.baked[cell]
            rough = m.get("rough")
            atlas.paste(cell, color=m["color"], normal=m.get("normal"),
                        rough=rough[..., 0] if rough is not None else None,
                        metal=m["metal"][..., 0] if "metal" in m else 0.0)
            atlas.done.add(cell)


PATCH_CELL = (0.5 + 0.25 * 0.0, 0.25 * 0.78, 0.5 + 0.25 * 1.0, 0.25 * 1.0)


def paint_patch(atlas):
    from PIL import ImageDraw, ImageFont
    p = os.path.join(HERE, "police-patch.png")
    if not os.path.exists(p):
        W, H = 640, 140
        im = Image.new("RGB", (W, H), (22, 24, 27))
        d = ImageDraw.Draw(im)
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 104)
        tw = d.textlength("POLICE", font=font)
        d.text(((W - tw) / 2, 12), "POLICE", fill=(214, 216, 210), font=font)
        d.rectangle((4, 4, W - 5, H - 5), outline=(120, 124, 128), width=4)
        im.save(p)
    img = np.asarray(Image.open(p).convert("RGB")).astype(np.float32) / 255
    atlas.paste(PATCH_CELL, color=img, rough=0.7)
    atlas.done.add("patch")


def paint_knit(atlas):
    """Rib-knit balaclava: the pack's knit fabric detail (its mask's colour map, luminance only)
    tiled, with vertical ribs in the normal map."""
    c = atlas.cfg
    pack = src("pack", "textures", "add.001_baseColor.png")
    if os.path.exists(pack) and not c.get("knit_procedural"):
        a = load_rgb(pack, 1024)[400:656, 40:296]
    else:  # a knit's grain without the pack: fine noise
        rng = np.random.default_rng(5)
        n = rng.random((64, 64)).astype(np.float32)
        a = np.dstack([resize(n, (256, 256))] * 3) * 0.5 + 0.25
    L = lum(a)
    L = L / max(L.mean(), 1e-3)
    tile = np.tile(L, (2, 2))
    N = 512
    x = np.arange(N, dtype=np.float32)
    rib = 0.5 + 0.5 * np.sin(x * 2 * np.pi / 6.0)
    detail = np.clip(0.75 * tile[:N, :N] + 0.25, 0.6, 1.4) * (0.9 + 0.2 * rib)[None, :]
    col = hexrgb(c["balaclava_color"])[None, None, :] * detail[..., None]
    col = wear(col, 0.08, 11)
    h = np.tile(rib[None, :], (N, 1))
    atlas.paste("headwear", color=np.clip(col, 0, 1), normal=height_normal(np.dstack([h, h, h]), 256, 3.0), rough=0.95)
    atlas.done.add("headwear")


def paint_shemagh(atlas):
    """Shemagh weave: the sand cloth with the classic double-line check in brown."""
    c = atlas.cfg["shemagh_colors"]
    N = 512
    y, x = np.mgrid[0:N, 0:N].astype(np.float32)
    base = hexrgb(c[0])
    line = hexrgb(c[1])
    period = N / 8
    def lines(t):
        f = np.mod(t, period) / period
        return ((np.abs(f - 0.12) < 0.035) | (np.abs(f - 0.24) < 0.02)).astype(np.float32)
    k = np.clip(lines(x) + lines(y), 0, 1)
    dots = ((np.mod(x, period / 2) < 6) & (np.mod(y, period / 2) < 6)).astype(np.float32) * 0.5
    k = np.clip(k + dots, 0, 1)
    weave = 0.92 + 0.08 * np.sin(x * 1.7) * np.sin(y * 1.7)
    col = (base * (1 - k[..., None]) + line * k[..., None]) * weave[..., None]
    col = wear(col, 0.12, 9)
    atlas.paste("headwear", color=col, normal=height_normal(col, 256, 1.5), rough=0.95)
    atlas.done.add("headwear")


def base_images(o):
    out = {}
    for slot in o.material_slots:
        for n in slot.material.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image:
                k = n.image.name.lower()
                kind = "normal" if "normal" in k else "mr" if k.endswith("_mr") or "metal" in k else "color"
                out.setdefault(kind, n.image)
    return out


def image_array(img):
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    return np.flipud(a.reshape(h, w, 4)[..., :3])  # top row first


def paint_kept(atlas, role, o, body):
    """Copy the kept body triangles' texels (hands; the Terrorist's masked head) from the base
    character's maps into this rig's cell, recoloured, and move their UVs there."""
    imgs = base_images(body)
    color = image_array(imgs["color"])
    normal = image_array(imgs["normal"]) if "normal" in imgs else None
    uv = o.data.uv_layers.active.data
    a = np.empty(len(uv) * 2)
    uv.foreach_get("uv", a)
    a = a.reshape(-1, 2)
    lo, hi = a.min(0), a.max(0)
    pad = 2 / color.shape[0]
    lo, hi = np.clip(lo - pad, 0, 1), np.clip(hi + pad, 0, 1)
    H, W = color.shape[:2]
    x0, x1 = int(lo[0] * W), int(np.ceil(hi[0] * W))
    y0, y1 = int((1 - hi[1]) * H), int(np.ceil((1 - lo[1]) * H))
    crop = color[y0:y1, x0:x1]
    c = atlas.cfg
    # Gloves (and a balaclava): the dark, unsaturated texels take the skin's colour; skin
    # (eye openings) keeps its own.
    hsv = np.asarray(Image.fromarray((crop * 255).astype(np.uint8)).convert("HSV")).astype(np.float32) / 255
    dark = (hsv[..., 1] < 0.35) & (hsv[..., 2] < 0.55)
    tint = hexrgb(c["gloves"] if role == "police" else c.get("terrorist_kept", c["gloves"]))
    L = lum(crop)
    m = L[dark].mean() if dark.any() else 0.2
    rec = tint * np.clip(L / m, 0.5, 1.8)[..., None]
    out = np.where(dark[..., None], rec, crop)
    cell = f"kept-{role}"
    u0, v0, u1, v1 = CELLS[cell]
    if role == "police":  # the POLICE patch lives in the top strip of this cell
        v1 = v0 + (v1 - v0) * 0.75
    sub = (u0, v0, u1, v1)
    atlas.paste(sub, color=out,
                normal=(normal[int(y0 * normal.shape[0] / H):int(y1 * normal.shape[0] / H),
                               int(x0 * normal.shape[1] / W):int(x1 * normal.shape[1] / W)]
                        if normal is not None else None),
                rough=c["rough"]["gloves"])
    atlas.done.add(cell)
    set_uv(o, to_cell(sub, (lo[0], lo[1], hi[0], hi[1])))


# -----------------------------------------------------------------------------------------


def merge_parts(role, rig, parts, mat):
    """Join the parts into one mesh, the vest (and its patches) last in the index buffer."""
    order = ["kept", "shirt", "trousers", "boots", "headwear", "premium", "vest", "premium_vest"]
    marker = bpy.data.materials.get("vest-marker") or bpy.data.materials.new("vest-marker")
    objs = []
    for k in order:
        for o in (parts.get(k, []) if not k.startswith("premium") else [x[0] for x in parts.get(k, [])]):
            for m in list(o.modifiers):
                o.modifiers.remove(m)
            o.data.materials.clear()
            o.data.materials.append(mat)
            o.data.materials.append(marker)  # slot 1 marks the vest while sorting
            idx = 1 if k in ("vest", "premium_vest") else 0
            for p in o.data.polygons:
                p.material_index = idx
            # One UV layer, named alike, so the join keeps them together.
            while len(o.data.uv_layers) > 1:
                o.data.uv_layers.remove(o.data.uv_layers[1])
            o.data.uv_layers[0].name = "UVMap"
            objs.append(o)
    if os.environ.get("SKIN_TRIS"):  # the triangle budget by part
        tri = lambda o: sum(len(p.vertices) - 2 for p in o.data.polygons)
        print(f"[{role}] triangles:", ", ".join(f"{o.name.split('-', 1)[-1]} {tri(o)}" for o in sorted(objs, key=tri, reverse=True)))
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    out = bpy.context.view_layer.objects.active
    out.name = f"{role}-outfit"
    out.data.name = f"{role}-outfit"
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.quads_convert_to_tris()
    bpy.ops.mesh.sort_elements(type="MATERIAL", elements={"FACE"})
    bpy.ops.object.mode_set(mode="OBJECT")
    first_vest = next((p.index for p in out.data.polygons if p.material_index == 1), len(out.data.polygons))
    out["vestStart"] = first_vest * 3
    out["triangles"] = len(out.data.polygons)
    for p in out.data.polygons:
        p.material_index = 0
    out.data.materials.pop(index=1)
    # Normals: smooth by angle (fabric), so shading follows the folds.
    for p in out.data.polygons:
        p.use_smooth = True
    out.parent = rig
    out.matrix_parent_inverse = rig.matrix_world.inverted()
    out.modifiers.new("Armature", "ARMATURE").object = rig
    return out


def describe(outfit, rig, body, head):
    from skinlib import check_weights
    bad = check_weights(outfit, set(rig.data.bones.keys()))
    return {
        "triangles": len(outfit.data.polygons),
        "vertices": len(outfit.data.vertices),
        "vestStart": outfit["vestStart"],
        "weights": bad,
        "base_triangles": sum(len(p.vertices) - 2 for p in body.data.polygons)
        + (sum(len(p.vertices) - 2 for p in head.data.polygons) if head else 0),
    }


# ---- checks ------------------------------------------------------------------------------

POSES = {
    "rest": {},
    # The arms forward to a rifle, knees bent (the gait's ready stance).
    "aim": [("LeftArm", (0, 0, 1), 80), ("RightArm", (0, 0, 1), -80), ("LeftArm", (1, 0, 0), 8),
            ("RightArm", (1, 0, 0), 8), ("LeftForeArm", (0, 0, 1), 55), ("RightForeArm", (0, 0, 1), -30),
            ("LeftUpLeg", (1, 0, 0), -25), ("LeftLeg", (1, 0, 0), 40), ("RightUpLeg", (1, 0, 0), -10),
            ("RightLeg", (1, 0, 0), 15)],
    # A deep crouch: thighs up, shins back, the back bent forward.
    "crouch": [("LeftUpLeg", (1, 0, 0), -100), ("RightUpLeg", (1, 0, 0), -95), ("LeftLeg", (1, 0, 0), 125),
               ("RightLeg", (1, 0, 0), 120), ("Spine1", (1, 0, 0), -20), ("LeftArm", (0, 0, 1), 70),
               ("RightArm", (0, 0, 1), -70), ("LeftForeArm", (0, 0, 1), 70), ("RightForeArm", (0, 0, 1), -70)],
    # Arms up over the head (ladders, rappel, the parachute's toggles).
    "arms-up": [("LeftArm", (0, 1, 0), -80), ("RightArm", (0, 1, 0), 80), ("LeftForeArm", (0, 1, 0), -20),
                ("RightForeArm", (0, 1, 0), 20)],
    # Motorbike: sat, knees high and wide, hands forward on the bars.
    "bike": [("LeftUpLeg", (1, 0, 0), -80), ("RightUpLeg", (1, 0, 0), -80), ("LeftUpLeg", (0, 1, 0), 18),
             ("RightUpLeg", (0, 1, 0), -18), ("LeftLeg", (1, 0, 0), 90), ("RightLeg", (1, 0, 0), 90),
             ("Spine", (1, 0, 0), -25), ("LeftArm", (0, 0, 1), 75), ("RightArm", (0, 0, 1), -75),
             ("LeftForeArm", (0, 0, 1), 20), ("RightForeArm", (0, 0, 1), -20)],
    # Prone, aiming: lying flat (the body turned about x), elbows down, head up.
    "prone": [("Hips", (1, 0, 0), -88), ("Neck", (1, 0, 0), 55), ("LeftArm", (0, 0, 1), 70),
              ("RightArm", (0, 0, 1), -70), ("LeftArm", (1, 0, 0), 75), ("RightArm", (1, 0, 0), 75),
              ("LeftForeArm", (0, 0, 1), 80), ("RightForeArm", (0, 0, 1), -60)],
}


def apply_pose(rig, name):
    S.pose(rig, {})
    spec = POSES[name]
    arm_down = {"LeftArm": (0, 1, 0), "RightArm": (0, 1, 0)}
    # The Police rig stands in a T: bring its arms to the Terrorist's A first so every pose
    # starts from the same place.
    J = S.bone_heads(rig)
    for side, sgn in (("Left", 1), ("Right", -1)):
        a, b = J[side + "Arm"], J[side + "ForeArm"]
        ang = math.degrees(math.atan2(a[2] - b[2], abs(b[0] - a[0])))
        if name != "rest" and ang < 30:
            S.world_rotate(rig, side + "Arm", (0, 1, 0), sgn * (50 - ang))
    for bone, axis, deg in spec if isinstance(spec, list) else []:
        if bone in rig.pose.bones:
            S.world_rotate(rig, bone, axis, deg)


def checks(out_dir, skin, built):
    os.makedirs(out_dir, exist_ok=True)
    for role, (rig, base, outfit, body, head_mesh, others) in built.items():
        hide = [body] + [o for o in others if o is not head_mesh]
        everything = [o for o in bpy.data.objects if o.type == "MESH"]
        for o in everything:
            o.hide_render = True
        outfit.hide_render = False
        if head_mesh:
            head_mesh.hide_render = False
        # Head the rig at the world origin for the camera; the other rig is hidden.
        files = []
        for pose in ("rest", "aim", "crouch", "arms-up", "bike", "prone"):
            apply_pose(rig, pose)
            views = (("front", 0), ("back", 180), ("left", 90), ("diag", 35)) if pose == "rest" else (("diag", 35), ("side", 270))
            centre = (0, 0, 0.9) if pose != "prone" else (0, -0.4, 0.4)
            f = S.render_views(os.path.join(out_dir, f"{skin}-{role}-{pose}"), views=views, centre=centre,
                               scale=2.1, size=420, engine="CYCLES", samples=10)
            files += f
        S.pose(rig, {})
        S.montage(files, os.path.join(out_dir, f"{skin}-{role}.png"), cols=6)
        # Before/after: the base character beside the skin.
        for o in everything:
            o.hide_render = True
        for o in [body] + others:
            o.hide_render = False
        files = S.render_views(os.path.join(out_dir, f"base-{role}"), views=(("front", 0),), scale=2.1, size=420,
                               engine="CYCLES", samples=10)
        for o in everything:
            o.hide_render = True
        outfit.hide_render = False
        if head_mesh:
            head_mesh.hide_render = False
        for o in everything:
            o.hide_render = o not in (outfit, head_mesh)
        for o in [o for o in bpy.data.objects if o.type == "MESH"]:
            o.hide_render = True
    print("checks written to", out_dir)


def export(out, report, skin, cfg, attributes=False):
    """`attributes`: also write the meshes' custom attributes named with a leading "_" (mad_joker.py's
    "_lod" for skin_lods.mjs, which removes it again)."""
    bpy.ops.object.select_all(action="DESELECT")
    keep = []
    for o in bpy.data.objects:
        if o.type in ("ARMATURE",) or o.name.endswith("-outfit"):
            keep.append(o)
    for o in list(bpy.data.objects):
        if o not in keep:
            bpy.data.objects.remove(o)
    for o in keep:
        o.select_set(True)
        o.hide_render = False
    bpy.context.scene["skin"] = json.dumps({"id": skin, "rigs": report})
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_yup=True, export_skins=True,
                              export_animations=False, export_image_format="WEBP",
                              export_image_quality=88, export_materials="EXPORT", export_extras=True,
                              use_selection=True, export_def_bones=False, export_tangents=False,
                              export_attributes=attributes)
    print("EXPORTED", out)
    print("REPORT", json.dumps(report))
