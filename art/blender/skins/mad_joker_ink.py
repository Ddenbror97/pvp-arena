"""
Mad Joker's tattoos (original designs, black-and-grey): flat ink sheets in each arm's own
cylinder (x: once round the arm, the seam on its inside, the outside at the sheet's middle;
y: down the arm, shoulder cap at the top, wrist at the bottom). mad_joker_tex wraps them onto
the skin by each texel's place round and along the arm.

  left  full sleeve: a laughing jester mask on the shoulder, a fan of cards and two dice on the
        upper arm, a web on the elbow, a grinning skull in a jester's cap and "HA HA HA" down the
        forearm, smoke and stars filling the gaps
  right the ace of spades and stars on the upper arm, "Last Laugh" in script down the inner
        forearm
  neck  a small diamond under the right jaw

Ink is a density (0 skin .. 1 solid black); the shading is grey wash (lower density).
    python mad_joker_ink.py <out_dir>     (writes the sheets as PNG to look at)
"""
import math, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1024, 2048  # round the arm x down the arm (the arm is ~2.2x as long as it is round)
SCRIPT = "/usr/share/fonts/truetype/freefont/FreeSerifBoldItalic.ttf"
BLOCK = "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf"


def noise(shape, scale, seed):
    """Smooth value noise in 0..1 (several octaves)."""
    rng = np.random.default_rng(seed)
    out = np.zeros(shape, np.float32)
    amp, tot = 1.0, 0.0
    for o in range(4):
        s = max(2, int(scale * 2 ** o))
        g = rng.random((s + 1, s + 1)).astype(np.float32)
        im = Image.fromarray((g * 255).astype(np.uint8)).resize((shape[1], shape[0]), Image.BICUBIC)
        out += amp * np.asarray(im, np.float32) / 255
        tot += amp
        amp *= 0.5
    return out / tot


def smoke(seed, density=0.42):
    """Wispy grey wash: ridged noise bands, wrapping round the arm (x periodic)."""
    n = noise((H, W * 2), 6, seed)
    n = 0.5 * (n[:, :W] + n[:, W:][:, ::-1])  # periodic enough round the seam
    ridge = 1 - np.abs(2 * n - 1)
    ridge = np.clip((ridge - 0.55) / 0.45, 0, 1) ** 1.6
    return ridge * density


def layer():
    return Image.new("L", (W, H), 0)


def draw_star(d, cx, cy, r, fill=255, outline=None, width=3):
    pts = []
    for k in range(10):
        a = -math.pi / 2 + k * math.pi / 5
        rr = r if k % 2 == 0 else r * 0.42
        pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    d.polygon(pts, fill=fill, outline=outline, width=width)


def suit(d, kind, cx, cy, s, fill=255):
    if kind == "spade":
        d.ellipse((cx - s * 0.55, cy - s * 0.15, cx - s * 0.02, cy + s * 0.38), fill=fill)
        d.ellipse((cx + s * 0.02, cy - s * 0.15, cx + s * 0.55, cy + s * 0.38), fill=fill)
        d.polygon([(cx, cy - s * 0.62), (cx - s * 0.53, cy + 0.12 * s), (cx + s * 0.53, cy + 0.12 * s)], fill=fill)
        d.polygon([(cx, cy + s * 0.1), (cx - s * 0.2, cy + s * 0.62), (cx + s * 0.2, cy + s * 0.62)], fill=fill)
    elif kind == "heart":
        d.ellipse((cx - s * 0.55, cy - s * 0.5, cx + s * 0.02, cy + s * 0.05), fill=fill)
        d.ellipse((cx - s * 0.02, cy - s * 0.5, cx + s * 0.55, cy + s * 0.05), fill=fill)
        d.polygon([(cx - s * 0.53, cy - s * 0.15), (cx + s * 0.53, cy - s * 0.15), (cx, cy + s * 0.6)], fill=fill)
    elif kind == "diamond":
        d.polygon([(cx, cy - s * 0.6), (cx + s * 0.42, cy), (cx, cy + s * 0.6), (cx - s * 0.42, cy)], fill=fill)
    elif kind == "club":
        for ox, oy in ((0, -0.3), (-0.3, 0.05), (0.3, 0.05)):
            d.ellipse((cx + (ox - 0.25) * s, cy + (oy - 0.25) * s, cx + (ox + 0.25) * s, cy + (oy + 0.25) * s), fill=fill)
        d.polygon([(cx, cy), (cx - s * 0.18, cy + s * 0.6), (cx + s * 0.18, cy + s * 0.6)], fill=fill)


def card(img, cx, cy, w, h, angle, kind, label):
    """A playing card: outlined, its corner index and a big suit, grey-washed inside."""
    c = Image.new("L", (int(w) + 40, int(h) + 40), 0)
    d = ImageDraw.Draw(c)
    x0, y0 = 20, 20
    d.rounded_rectangle((x0, y0, x0 + w, y0 + h), radius=w * 0.08, fill=70, outline=255, width=7)
    d.rounded_rectangle((x0 + 14, y0 + 14, x0 + w - 14, y0 + h - 14), radius=w * 0.06, outline=200, width=2)
    suit(d, kind, x0 + w / 2, y0 + h / 2, w * 0.55)
    f = ImageFont.truetype(BLOCK, int(w * 0.2))
    d.text((x0 + w * 0.1, y0 + h * 0.04), label, font=f, fill=255)
    suit(d, kind, x0 + w * 0.16, y0 + h * 0.27, w * 0.14)
    d.text((x0 + w * 0.9, y0 + h * 0.96), label, font=f, fill=255, anchor="rs")
    c = c.rotate(angle, resample=Image.BICUBIC, expand=True)
    img.paste(c, (int(cx - c.width / 2), int(cy - c.height / 2)), c.point(lambda v: 255 if v > 8 else 0))


def die(d, cx, cy, s, pips):
    d.rounded_rectangle((cx - s, cy - s, cx + s, cy + s), radius=s * 0.25, fill=40, outline=255, width=6)
    # the top face, for depth
    d.polygon([(cx - s, cy - s), (cx - s * 0.55, cy - s * 1.45), (cx + s * 1.45, cy - s * 1.45), (cx + s, cy - s)], fill=120, outline=255)
    d.polygon([(cx + s, cy - s), (cx + s * 1.45, cy - s * 1.45), (cx + s * 1.45, cy + s * 0.55), (cx + s, cy + s)], fill=200, outline=255)
    spots = {1: [(0, 0)], 2: [(-1, -1), (1, 1)], 3: [(-1, -1), (0, 0), (1, 1)], 4: [(-1, -1), (1, -1), (-1, 1), (1, 1)],
             5: [(-1, -1), (1, -1), (0, 0), (-1, 1), (1, 1)], 6: [(-1, -1), (1, -1), (-1, 0), (1, 0), (-1, 1), (1, 1)]}[pips]
    for px, py in spots:
        x, y = cx + px * s * 0.5, cy + py * s * 0.5
        d.ellipse((x - s * 0.15, y - s * 0.15, x + s * 0.15, y + s * 0.15), fill=255)


def jester_mask(img, cx, cy, s):
    """A laughing theatre mask, original: a long face, diamond eye holes with lashes of ink,
    raised brows, a wide crescent grin with a row of teeth, two bells on a split cap."""
    d = ImageDraw.Draw(img)
    # cap: three points with bells
    for k, ang in enumerate((-55, 0, 55)):
        a = math.radians(ang - 90)
        tip = (cx + math.cos(a) * s * 1.35, cy - s * 0.35 + math.sin(a) * s * 1.15)
        d.polygon([(cx - s * 0.62 + k * s * 0.42, cy - s * 0.55), (cx - s * 0.2 + k * s * 0.42, cy - s * 0.55), tip],
                  fill=[150, 60, 150][k], outline=255, width=6)
        d.ellipse((tip[0] - s * 0.11, tip[1] - s * 0.11, tip[0] + s * 0.11, tip[1] + s * 0.11), fill=255)
    d.ellipse((cx - s * 0.78, cy - s * 0.62, cx + s * 0.78, cy + s * 0.95), fill=25, outline=255, width=8)
    for sx in (-1, 1):
        ex = cx + sx * s * 0.32
        d.polygon([(ex, cy - s * 0.2), (ex + s * 0.17, cy), (ex, cy + s * 0.12), (ex - s * 0.17, cy)], fill=255)
        d.arc((ex - s * 0.3, cy - s * 0.48, ex + s * 0.3, cy - s * 0.08), 200, 340, fill=255, width=7)
        d.line([(ex, cy + s * 0.12), (ex + sx * s * 0.04, cy + s * 0.32)], fill=255, width=5)  # a tear
    d.chord((cx - s * 0.55, cy + s * 0.05, cx + s * 0.55, cy + s * 0.78), 10, 170, fill=255)
    d.chord((cx - s * 0.47, cy + s * 0.1, cx + s * 0.47, cy + s * 0.62), 10, 170, fill=0)
    for k in range(-4, 5):
        x = cx + k * s * 0.095
        d.rectangle((x - s * 0.035, cy + s * 0.37, x + s * 0.035, cy + s * 0.5 - abs(k) * s * 0.02), fill=200)
    d.ellipse((cx - s * 0.1, cy + s * 0.08, cx + s * 0.1, cy + s * 0.26), fill=255)


def skull_jester(img, cx, cy, s):
    d = ImageDraw.Draw(img)
    for k, ang in enumerate((-40, 40)):
        a = math.radians(ang - 90)
        tip = (cx + math.cos(a) * s * 1.3 + (-1 if k == 0 else 1) * s * 0.3, cy - s * 0.5 + math.sin(a) * s * 0.9)
        d.polygon([(cx - s * 0.7 + k * s * 0.7, cy - s * 0.45), (cx + k * s * 0.7, cy - s * 0.45), tip],
                  fill=[160, 60][k], outline=255, width=6)
        d.ellipse((tip[0] - s * 0.1, tip[1] - s * 0.1, tip[0] + s * 0.1, tip[1] + s * 0.1), fill=255)
    d.rounded_rectangle((cx - s * 0.75, cy - s * 0.5, cx + s * 0.75, cy - s * 0.32), radius=s * 0.08, fill=255)
    d.ellipse((cx - s * 0.62, cy - s * 0.4, cx + s * 0.62, cy + s * 0.55), fill=215, outline=255, width=6)
    d.rounded_rectangle((cx - s * 0.36, cy + s * 0.3, cx + s * 0.36, cy + s * 0.85), radius=s * 0.12, fill=215, outline=255, width=6)
    for sx in (-1, 1):
        d.ellipse((cx + sx * s * 0.27 - s * 0.19, cy - s * 0.05, cx + sx * s * 0.27 + s * 0.19, cy + s * 0.3), fill=255)
        d.ellipse((cx + sx * s * 0.27 - s * 0.05, cy + s * 0.08, cx + sx * s * 0.27 + s * 0.05, cy + s * 0.17), fill=120)
    d.polygon([(cx, cy + s * 0.3), (cx - s * 0.08, cy + s * 0.45), (cx + s * 0.08, cy + s * 0.45)], fill=255)
    for k in range(-3, 4):
        x = cx + k * s * 0.1
        d.line([(x, cy + s * 0.55), (x, cy + s * 0.8)], fill=255, width=4)
    d.arc((cx - s * 0.42, cy + s * 0.35, cx + s * 0.42, cy + s * 0.75), 15, 165, fill=255, width=6)


def web(d, cx, cy, r):
    for k in range(9):
        a = k * math.tau / 9 + 0.2
        d.line([(cx, cy), (cx + r * math.cos(a), cy + r * math.sin(a))], fill=255, width=4)
    for ring in (0.3, 0.55, 0.8, 1.0):
        pts = []
        for k in range(10):
            a = k * math.tau / 9 + 0.2
            rr = r * ring * (0.92 if k % 2 else 1.0)
            pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
        d.line(pts, fill=255, width=4)


def vertical_text(img, text, font, x, y0, size, fill=255, step=1.0, rotate=90):
    f = ImageFont.truetype(font, size)
    l, t, r, b = f.getbbox(text)
    t_img = Image.new("L", (r - l + 20, b - t + 20), 0)
    ImageDraw.Draw(t_img).text((10 - l, 10 - t), text, font=f, fill=fill)
    t_img = t_img.rotate(rotate, expand=True, resample=Image.BICUBIC)
    img.paste(t_img, (int(x - t_img.width / 2), int(y0)), t_img)


def finish(lines, wash, seed, halo=0.0):
    """Lines (0..255) and grey wash (0..1) into one ink density with a slightly spread edge and
    healed, uneven ink; `halo` clears the wash in a soft ring round each design (black-and-grey
    work keeps skin-tone light round its pieces so they read against the dark fill)."""
    a = np.asarray(lines.filter(ImageFilter.GaussianBlur(1.1)), np.float32) / 255
    blot = 0.88 + 0.12 * noise((H, W), 40, seed)
    if halo:
        ring = np.asarray(lines.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(14)), np.float32) / 255
        wash = wash * (1 - halo * np.clip(ring * 1.6, 0, 1))
    ink = np.maximum(a * blot, wash)
    return np.clip(ink, 0, 1)


def left_sleeve(seed=11):
    img = layer()
    d = ImageDraw.Draw(img)
    mid = W / 2  # the outside of the arm
    jester_mask(img, mid, 300, 165)
    card(img, mid - 150, 760, 190, 270, 18, "heart", "K")
    card(img, mid + 10, 730, 190, 270, 2, "spade", "A")
    card(img, mid + 170, 770, 190, 270, -16, "diamond", "Q")
    die(d, mid - 250, 1010, 48, 6)
    die(d, mid + 260, 1000, 44, 3)
    web(d, mid, 1150, 150)  # the elbow
    skull_jester(img, mid - 30, 1440, 150)
    vertical_text(img, "HA HA HA", BLOCK, mid + 250, 1260, 92)
    for k, (x, y, r) in enumerate([(mid - 300, 520, 34), (mid + 300, 470, 28), (mid - 330, 1300, 30), (mid + 330, 1690, 26),
                                   (mid - 220, 1780, 22), (mid + 150, 1820, 30), (mid - 120, 120, 26), (mid + 360, 230, 22),
                                   (90, 900, 26), (W - 90, 1500, 24), (140, 1600, 28)]):
        draw_star(d, x, y, r)
    # The inner arm (the sheet's edges): bold smoke bands keep the sleeve continuous.
    # (Owner's reference: a dense dark sleeve: a grey fill everywhere, smoke bands darker.)
    wash = np.clip(0.36 + 0.25 * noise((H, W), 5, seed + 7) + smoke(seed, 0.5), 0, 0.82)
    rows = np.linspace(0, 1, H)[:, None]
    fade = np.clip((rows - 0.015) / 0.03, 0, 1) * np.clip((0.985 - rows) / 0.03, 0, 1)
    ink = finish(img, wash * fade, seed, halo=0.55)
    # A clean edge at the wrist (the cuff covers it) and a ragged one under the collarbone.
    top = 0.04 + 0.025 * noise((1, W), 6, seed + 2)
    ink *= np.clip((rows - top) / 0.02, 0, 1)
    return ink


def right_arm(seed=23):
    img = layer()
    d = ImageDraw.Draw(img)
    mid = W / 2
    card(img, mid + 40, 420, 230, 330, -12, "spade", "A")
    for x, y, r in [(mid - 200, 260, 42), (mid - 260, 520, 30), (mid + 260, 230, 30), (mid - 140, 700, 24), (mid + 230, 680, 34)]:
        draw_star(d, x, y, r)
    # The forearm's inside faces the body when the arm hangs: the sheet's edges (x ~ 0 / W);
    # the script runs down it a little toward the front (thumb side).
    vertical_text(img, "Last Laugh", SCRIPT, W * 0.12, 1180, 120, rotate=-90)
    vertical_text(img, "Last Laugh", SCRIPT, W * 1.12, 1180, 120, rotate=-90)  # (wraps the seam)
    rows = np.linspace(0, 1, H)[:, None]
    wash = np.clip(0.22 + 0.2 * noise((H, W), 5, seed + 7) + smoke(seed, 0.4), 0, 0.7)
    wash = wash * np.clip((0.48 - rows) / 0.08, 0, 1) * np.clip((rows - 0.06) / 0.04, 0, 1)
    return finish(img, wash, seed, halo=0.5)


def neck_mark(size=256, seed=5):
    img = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(img)
    s = size / 2
    d.polygon([(s, s * 0.25), (s * 1.45, s), (s, s * 1.75), (s * 0.55, s)], outline=255, width=int(size * 0.035))
    d.polygon([(s, s * 0.6), (s * 1.2, s), (s, s * 1.4), (s * 0.8, s)], fill=150)
    a = np.asarray(img.filter(ImageFilter.GaussianBlur(1.0)), np.float32) / 255
    return a


def sheets():
    return {"left": left_sleeve(), "right": right_arm(), "neck": neck_mark()}


if __name__ == "__main__":
    out = sys.argv[-1] if len(sys.argv) > 1 else "build/ink"
    os.makedirs(out, exist_ok=True)
    for k, v in sheets().items():
        Image.fromarray(((1 - v) * 255).astype(np.uint8)).save(os.path.join(out, f"ink-{k}.png"))
    print("written", out)
