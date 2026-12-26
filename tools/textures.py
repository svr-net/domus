"""Pictures for the interior renders, drawn by this script: patchwork tiles and two wall murals.

They stand in for the tiles and wallpapers in the owner's design and are not copies of them.
Needs numpy and Pillow. Each function returns a Pillow image.
"""
import math, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter


def noise(w, h, cell, seed, octaves=4):
    """Smooth noise from 0 to 1."""
    rng = np.random.default_rng(seed)
    out, total = np.zeros((h, w)), 0
    for i in range(octaves):
        c = max(2, cell / 2 ** i)
        small = rng.random((int(h / c) + 3, int(w / c) + 3)).astype('float32')
        out += np.asarray(Image.fromarray(small).resize((w, h), Image.BICUBIC)) / 2 ** i
        total += 1 / 2 ** i
    out /= total
    return np.clip((out - out.min()) / (out.max() - out.min()), 0, 1)


def patchwork(across=7, up=15, px=150, seed=3):
    """Worn cement tiles, 20 cm each, no two rows alike."""
    rng = random.Random(seed)
    cream = (0.80, 0.75, 0.66)
    inks = [(0.13, 0.22, 0.36), (0.24, 0.37, 0.52), (0.45, 0.56, 0.66), (0.55, 0.33, 0.14), (0.66, 0.46, 0.22), (0.16, 0.16, 0.19), (0.42, 0.36, 0.30)]
    g = (np.arange(px) + 0.5) / px * 2 - 1
    x, y = np.meshgrid(g, g)
    ax, ay, r, t = abs(x), abs(y), np.hypot(x, y), np.arctan2(y, x)
    corner = np.hypot(1 - ax, 1 - ay)

    def motif():
        k = rng.randrange(8)
        n = rng.choice((4, 8))
        if k == 0:  # rosette
            return np.sin(9 * r + 1.6 * np.cos(n * t)) + 0.9 * (corner < 0.45) * np.sign(np.sin(14 * corner))
        if k == 1:  # star in a ring
            return np.where(r < 0.55 + 0.22 * np.cos(n * t), np.sin(16 * r), np.sin(10 * corner))
        if k == 2:  # diamonds
            return np.sin(11 * (ax + ay)) * np.where(ax + ay < 1, 1, -1)
        if k == 3:  # zigzag
            return np.sin(13 * (y + 0.28 * abs((x * 3) % 2 - 1)))
        if k == 4:  # scrolls
            return np.sin(12 * corner + 2.2 * np.sin(3 * t)) - 0.7 * (r < 0.3)
        if k == 5:  # lattice
            return np.cos(9 * x) * np.cos(9 * y) + 0.5 * np.cos(4 * t) * (r < 0.8)
        if k == 6:  # petals
            return np.cos(n * t) - 2.2 * abs(r - 0.5) + (r < 0.16) * 2
        return np.sin(8 * ax + 5 * np.cos(4 * ay)) + np.sin(8 * ay + 5 * np.cos(4 * ax)) * 0.8
    W, H = across * px, up * px
    out = np.zeros((H, W, 3))
    for i in range(up):
        for j in range(across):
            m = motif()
            a, b = rng.sample(inks, 2)
            base = np.array(cream) * rng.uniform(0.84, 1.08)
            tile = np.where((m > 0.15)[..., None], np.array(a), base)
            tile = np.where((m > 0.85)[..., None], np.array(b), tile)
            out[i * px:(i + 1) * px, j * px:(j + 1) * px] = tile
    # Wear: the pattern fades in patches, and blue or ochre clouds run across the tiles
    worn = np.clip((noise(W, H, 170, seed, 5) - 0.42) * 3.2, 0, 0.8)[..., None]
    cloud = noise(W, H, 330, seed + 1, 3)[..., None]
    out = out * (1 - worn) + np.array((0.70, 0.64, 0.55)) * worn
    tint = np.where(cloud > 0.5, np.array((0.36, 0.45, 0.55)), np.array((0.62, 0.47, 0.32)))
    out = out * 0.86 + tint * 0.14
    out *= 0.88 + 0.2 * noise(W, H, 9, seed + 2, 2)[..., None]
    out[::px, :] *= 0.8
    out[:, ::px] *= 0.8
    return Image.fromarray((np.clip(out, 0, 1) * 255).astype('uint8')).filter(ImageFilter.GaussianBlur(0.8))


def mix(a, b, k):
    return tuple(int(p + (q - p) * k) for p, q in zip(a, b))


def sky(w, h, top, low):
    k = np.linspace(0, 1, h)[:, None, None]
    img = np.broadcast_to(np.array(top) * (1 - k) + np.array(low) * k, (h, w, 3))
    return Image.fromarray((img * (0.97 + 0.05 * noise(w, h, 6, 1, 2)[..., None])).clip(0, 255).astype('uint8'))


def ridge(img, y, rise, colour, seed):
    w, h = img.size
    n = noise(w, 2, w / 5, seed, 5)[0]
    pts = [(x, int(y - rise * n[x])) for x in range(0, w, 3)]
    ImageDraw.Draw(img).polygon([(0, h), *pts, (w, pts[-1][1]), (w, h)], fill=colour)


def frond(d, x, y, angle, length, droop, colour, rib, rng, leaflets=26, wide=0.30):
    """One palm leaf: a curved rib with a row of narrow leaflets on each side."""
    pts, a = [(x, y)], angle
    for _ in range(leaflets):
        a += droop / leaflets
        pts.append((pts[-1][0] + math.cos(a) * length / leaflets, pts[-1][1] + math.sin(a) * length / leaflets))
    for i in range(2, leaflets + 1):
        k = i / leaflets
        l = length * wide * math.sin(math.pi * min(1, k * 0.86 + 0.12)) ** 0.8
        px, py = pts[i]
        along = math.atan2(py - pts[i - 1][1], px - pts[i - 1][0])
        for s in (-1, 1):
            b = along + s * (1.05 - 0.55 * k) + rng.uniform(-0.06, 0.06)
            tip = (px + math.cos(b) * l, py + math.sin(b) * l + l * 0.22)
            t = max(1.5, length * 0.011)
            nx, ny = -math.sin(b) * t, math.cos(b) * t
            mid = (px + math.cos(b) * l * 0.45, py + math.sin(b) * l * 0.45)
            d.polygon([(px, py), (mid[0] + nx, mid[1] + ny), tip, (mid[0] - nx, mid[1] - ny)], fill=mix(colour, rib, rng.uniform(0, 0.35)))
            d.line([(px, py), tip], fill=rib, width=1)
    d.line(pts, fill=rib, width=max(2, int(length * 0.008)))


def jungle(w=2000, h=1800, seed=5):
    """Palms and hills in faded green, darker towards the front."""
    rng = random.Random(seed)
    cream, deep = (238, 231, 208), (62, 86, 74)
    img = sky(w, h, (240, 230, 206), (224, 224, 200))
    for i in range(4):
        ridge(img, h * (0.50 + 0.07 * i), h * 0.20, mix(cream, deep, 0.07 + 0.05 * i), seed + i)
    img = img.filter(ImageFilter.GaussianBlur(5))
    for layer in range(5):
        k = 0.13 + layer * 0.15
        colour, rib = mix(cream, deep, k), mix(cream, deep, min(1, k + 0.22))
        d = ImageDraw.Draw(img)
        for _ in range(9 - layer):
            side = rng.random()
            x = w * (rng.uniform(-0.05, 0.38) if side < 0.6 else rng.uniform(0.72, 1.05)) if layer else w * rng.random()
            tall = layer < 4 and rng.random() < 0.55
            base = h * (0.72 + 0.075 * layer + rng.uniform(-0.03, 0.03))
            size = h * (0.13 + 0.045 * layer)
            top = base
            if tall:  # palm with a trunk
                top = h * rng.uniform(0.12, 0.45)
                lean = rng.uniform(-0.12, 0.12) * h
                t = 5 + layer * 5
                d.polygon([(x - t, h), (x + t, h), (x + lean + t * 0.6, top), (x + lean - t * 0.6, top)], fill=colour)
                for y in range(int(top), h, 16):
                    q = x + lean * (h - y) / (h - top)
                    d.line([(q - t * 0.8, y), (q + t * 0.8, y + 6)], fill=rib, width=2)
                x += lean
            for i in range(11 if tall else 8):
                a = -math.pi / 2 + (i - (5 if tall else 3.5)) * (0.52 if tall else 0.36) + rng.uniform(-0.1, 0.1)
                turn = (1 if math.cos(a) > 0 else -1) * (rng.uniform(0.9, 1.5) if tall else rng.uniform(0.3, 0.8))
                frond(d, x, top, a, size * rng.uniform(0.85, 1.25), turn, colour, rib, rng)
        if layer < 4:
            img = img.filter(ImageFilter.GaussianBlur(2.2 - layer * 0.5))
    return img


def forest(w=2300, h=1500, seed=11):
    """Woodland in sepia, with pale trees behind darker ones."""
    rng = random.Random(seed)
    cream, deep = (226, 214, 196), (92, 78, 66)
    img = sky(w, h, (230, 219, 202), (214, 201, 182))

    def tree(d, x, y, angle, length, width, k, leaf):
        x1, y1 = x + math.cos(angle) * length, y + math.sin(angle) * length
        d.line([(x, y), (x1, y1)], fill=mix(cream, deep, min(1, k + 0.12)), width=max(1, int(width)))
        if length < h * 0.055:
            for _ in range(26):
                r = abs(rng.gauss(0, 1)) * h * 0.034
                a, s = rng.uniform(0, 6.28), rng.uniform(2.5, 6.5) * leaf
                p, q = x1 + math.cos(a) * r, y1 + math.sin(a) * r
                d.ellipse([p - s, q - s * 0.6, p + s, q + s * 0.6], fill=mix(cream, deep, k * rng.uniform(0.45, 1.15)))
            return
        if length < h * 0.13:
            for _ in range(9):
                p, q = x1 + rng.gauss(0, 1) * h * 0.03, y1 + rng.gauss(0, 1) * h * 0.03
                d.ellipse([p - 4, q - 2.5, p + 4, q + 2.5], fill=mix(cream, deep, k * rng.uniform(0.45, 1.1)))
        for _ in range(3 if length < h * 0.16 else 4):
            tree(d, x1, y1, angle + rng.uniform(-0.75, 0.75), length * rng.uniform(0.58, 0.76), width * 0.62, k, leaf)
    for layer, (count, k, size) in enumerate(((9, 0.22, 0.24), (7, 0.38, 0.28), (5, 0.62, 0.31))):
        d = ImageDraw.Draw(img)
        ground = h * (0.86 + 0.05 * layer)
        for i in range(count):
            x = w * (i + 0.5 + rng.uniform(-0.3, 0.3)) / count
            tree(d, x, ground, -math.pi / 2 + rng.uniform(-0.08, 0.08), h * size * rng.uniform(0.9, 1.15), 10 + 9 * layer, k, 0.8 + layer * 0.25)
        for _ in range(1500):  # undergrowth
            x, y = w * rng.random(), ground + abs(rng.gauss(0, 1)) * h * 0.06 - h * 0.03
            s = rng.uniform(3, 9)
            d.line([(x, y), (x + rng.uniform(-s, s) * 1.6, y - s * 2.6)], fill=mix(cream, deep, k * rng.uniform(0.4, 1)), width=2)
        if layer < 2:
            img = img.filter(ImageFilter.GaussianBlur(1.8 - layer))
    return img


def view(w=900, h=520):
    """Mountains above cloud, for the television."""
    img = sky(w, h, (96, 128, 158), (214, 222, 228))
    for i in range(4):
        ridge(img, h * (0.62 + 0.13 * i), h * (0.42 - 0.05 * i), mix((190, 204, 216), (38, 54, 70), 0.15 + 0.27 * i), 30 + i)
    return img
