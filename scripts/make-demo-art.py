"""Generates the sample artwork images used by `npm run seed:works`.
Run: python3 scripts/make-demo-art.py  (needs Pillow + numpy). Output: client/assets/demo-works/*.jpg
Every image is drawn from code, so there are no third-party image rights involved."""
import math, os, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = os.path.join(os.path.dirname(__file__), '..', 'client', 'assets', 'demo-works')
os.makedirs(OUT, exist_ok=True)
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
SERIF = '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf'


def font(size, serif=False):
    try:
        return ImageFont.truetype(SERIF if serif else FONT, size)
    except OSError:
        return ImageFont.load_default()


def grad(w, h, top, bottom, angle=False):
    y = np.linspace(0, 1, h)[:, None]
    x = np.linspace(0, 1, w)[None, :]
    t = (y * 0.75 + x * 0.25) if angle else np.repeat(y, w, 1)
    t = np.clip(t, 0, 1)[..., None]
    a, b = np.array(top, float), np.array(bottom, float)
    return Image.fromarray((a * (1 - t) + b * t).astype('uint8'), 'RGB')


def grain(img, amount=10, seed=0):
    rng = np.random.default_rng(seed)
    arr = np.asarray(img).astype(np.int16)
    arr += rng.integers(-amount, amount + 1, arr.shape[:2])[..., None]
    return Image.fromarray(np.clip(arr, 0, 255).astype('uint8'))


def save(img, name):
    img.convert('RGB').save(os.path.join(OUT, name + '.jpg'), quality=84, optimize=True)


# 1. Digital art: a rainy city at night
def city(name, seed, sky=((18, 14, 48), (230, 92, 120)), w=900, h=1120):
    random.seed(seed)
    img = grad(w, h, *sky)
    d = ImageDraw.Draw(img, 'RGBA')
    for layer, (shade, hmin, hmax) in enumerate([((40, 30, 80), 300, 600), ((25, 20, 55), 420, 760), ((12, 10, 28), 520, 900)]):
        x = -20
        while x < w:
            bw = random.randint(60, 150)
            bh = random.randint(hmin, hmax)
            d.rectangle([x, h - bh, x + bw, h], fill=shade + (255,))
            for wy in range(h - bh + 18, h - 30, 26):
                for wx in range(x + 10, x + bw - 12, 20):
                    if random.random() < 0.35:
                        c = random.choice([(255, 210, 120), (255, 120, 180), (120, 220, 255)])
                        d.rectangle([wx, wy, wx + 8, wy + 12], fill=c + (200 - layer * 40,))
            x += bw + random.randint(2, 18)
    for _ in range(500):
        x, y = random.randint(0, w), random.randint(0, h)
        d.line([x, y, x - 6, y + 28], fill=(200, 210, 255, 50), width=1)
    glow = img.filter(ImageFilter.GaussianBlur(14))
    save(grain(Image.blend(img, glow, 0.3), 8, seed), name)


# 2. Painting: thick impressionist strokes over a landscape
def painting(name, seed, palette, w=900, h=700):
    random.seed(seed)
    base = grad(w, h, palette[0], palette[1])
    d = ImageDraw.Draw(base, 'RGBA')
    hor = int(h * 0.55)
    d.rectangle([0, hor, w, h], fill=palette[2] + (255,))
    d.ellipse([w * 0.62, h * 0.12, w * 0.62 + 120, h * 0.12 + 120], fill=palette[3] + (255,))
    src = base.copy()
    for _ in range(9000):
        x, y = random.randint(0, w - 1), random.randint(0, h - 1)
        r, g, b = src.getpixel((x, y))
        j = random.randint(-28, 28)
        ang = random.uniform(-0.6, 0.6) + (0 if y < hor else math.pi / 2 * 0.2)
        ln = random.randint(8, 26)
        dx, dy = math.cos(ang) * ln, math.sin(ang) * ln
        d.line([x, y, x + dx, y + dy], fill=(max(0, min(255, r + j)), max(0, min(255, g + j)), max(0, min(255, b + j)), 210), width=random.randint(4, 9))
    save(grain(base.filter(ImageFilter.SMOOTH), 6, seed), name)


# 3. Illustration: flat layered hills and a big sun
def hills(name, seed, cols, w=900, h=900):
    random.seed(seed)
    img = grad(w, h, cols[0], cols[1])
    d = ImageDraw.Draw(img)
    d.ellipse([w * 0.3, h * 0.18, w * 0.7, h * 0.58], fill=cols[2])
    for i, c in enumerate(cols[3:]):
        base = h * (0.55 + i * 0.11)
        pts = [(0, h)]
        for x in range(0, w + 30, 30):
            pts.append((x, base + math.sin(x / (90 + i * 30) + seed + i) * (40 - i * 5)))
        pts.append((w, h))
        d.polygon(pts, fill=c)
    save(img, name)


# 4. Photography: long-exposure seascape with grain
def seascape(name, seed, w=1100, h=760):
    random.seed(seed)
    img = grad(w, h, (36, 52, 84), (238, 170, 120))
    d = ImageDraw.Draw(img, 'RGBA')
    hor = int(h * 0.58)
    sea = grad(w, h - hor, (70, 84, 110), (18, 24, 38))
    img.paste(sea, (0, hor))
    d.ellipse([w * 0.45, hor - 40, w * 0.45 + 80, hor + 40], fill=(255, 220, 170, 230))
    for y in range(hor, h, 3):
        a = int(80 * (1 - (y - hor) / (h - hor)))
        d.line([w * 0.45 - (y - hor) * 0.4, y, w * 0.45 + 80 + (y - hor) * 0.4, y], fill=(255, 200, 150, a))
    d.rectangle([w * 0.08, hor - 70, w * 0.1, hor + 6], fill=(12, 14, 20, 255))
    img = img.filter(ImageFilter.GaussianBlur(1.2))
    save(grain(img, 14, seed), name)


def bokeh(name, seed, w=900, h=1100):
    random.seed(seed)
    img = grad(w, h, (10, 8, 20), (40, 18, 40))
    layer = Image.new('RGBA', (w, h))
    d = ImageDraw.Draw(layer)
    for _ in range(70):
        r = random.randint(20, 90)
        x, y = random.randint(-40, w), random.randint(0, h)
        c = random.choice([(255, 170, 60), (255, 90, 120), (90, 200, 255), (255, 230, 160)])
        d.ellipse([x - r, y - r, x + r, y + r], fill=c + (random.randint(40, 120),))
    img.paste(layer.filter(ImageFilter.GaussianBlur(6)), (0, 0), layer.filter(ImageFilter.GaussianBlur(6)))
    save(grain(img, 12, seed), name)


# 5. 3D: shaded spheres on a floor
def spheres(name, seed, bg=(232, 226, 218), w=1000, h=800):
    random.seed(seed)
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    img = np.zeros((h, w, 3))
    img[:] = bg
    img *= (0.75 + 0.25 * (yy / h))[..., None]
    balls = [(w * 0.32, h * 0.58, 150, (236, 90, 70)), (w * 0.62, h * 0.64, 110, (60, 110, 230)), (w * 0.8, h * 0.5, 70, (250, 200, 60)), (w * 0.5, h * 0.42, 60, (90, 200, 150))]
    light = np.array([-0.5, -0.7, 0.5])
    light /= np.linalg.norm(light)
    for cx, cy, r, col in sorted(balls, key=lambda b: b[1]):
        sh = ((xx - cx - r * 0.3) / (r * 1.1)) ** 2 + ((yy - cy - r * 0.95) / (r * 0.25)) ** 2 < 1
        img[sh] *= 0.72
    for cx, cy, r, col in sorted(balls, key=lambda b: b[1]):
        dx, dy = (xx - cx) / r, (yy - cy) / r
        m = dx * dx + dy * dy < 1
        dz = np.sqrt(np.clip(1 - dx * dx - dy * dy, 0, 1))
        n = np.stack([dx, dy, dz], -1)
        diff = np.clip((n @ light), 0, 1)
        spec = np.clip(n @ (light + np.array([0, 0, 1])) / np.linalg.norm(light + np.array([0, 0, 1])), 0, 1) ** 40
        shade = np.array(col)[None, None, :] * (0.25 + 0.8 * diff[..., None]) + 255 * spec[..., None] * 0.8
        img[m] = shade[m]
    save(grain(Image.fromarray(np.clip(img, 0, 255).astype('uint8')), 5, seed), name)


# 6. Graphic design: Swiss-style poster
def poster(name, seed, title, sub, cols, w=800, h=1120):
    random.seed(seed)
    img = Image.new('RGB', (w, h), cols[0])
    d = ImageDraw.Draw(img)
    d.ellipse([w * 0.15, h * 0.1, w * 1.05, h * 0.75], fill=cols[1])
    d.rectangle([0, h * 0.42, w * 0.55, h * 0.5], fill=cols[2])
    d.ellipse([w * 0.05, h * 0.5, w * 0.4, h * 0.75], fill=cols[2])
    y = h * 0.76
    for line in title.split('\n'):
        d.text((48, y), line, font=font(86), fill=cols[3])
        y += 92
    d.text((52, h - 70), sub, font=font(22), fill=cols[3])
    save(img, name)


# 7. UI/UX: phone screens
def phones(name, seed, accent, w=1100, h=820):
    img = grad(w, h, (238, 236, 244), (214, 210, 228), True)
    d = ImageDraw.Draw(img, 'RGBA')
    for i, (x, y) in enumerate([(130, 120), (420, 70), (710, 120)]):
        d.rounded_rectangle([x + 10, y + 16, x + 270, y + 600], 40, fill=(0, 0, 0, 40))
        d.rounded_rectangle([x, y, x + 260, y + 580], 40, fill=(255, 255, 255))
        d.rounded_rectangle([x + 95, y + 12, x + 165, y + 30], 10, fill=(20, 20, 24))
        d.text((x + 24, y + 54), ['Discover', 'Mix', 'Profile'][i], font=font(24), fill=(20, 20, 26))
        if i == 0:
            for r in range(3):
                d.rounded_rectangle([x + 20, y + 100 + r * 150, x + 240, y + 230 + r * 150], 20, fill=accent[r % len(accent)])
        elif i == 1:
            d.rounded_rectangle([x + 20, y + 100, x + 240, y + 320], 26, fill=accent[0])
            for b in range(22):
                bh = 20 + abs(math.sin(b * 0.7)) * 90
                d.rounded_rectangle([x + 26 + b * 9.5, y + 440 - bh / 2, x + 31 + b * 9.5, y + 440 + bh / 2], 3, fill=accent[1])
            d.ellipse([x + 100, y + 500, x + 160, y + 560], fill=(20, 20, 26))
        else:
            d.ellipse([x + 80, y + 100, x + 180, y + 200], fill=accent[2])
            for r in range(4):
                d.rounded_rectangle([x + 20, y + 230 + r * 80, x + 240, y + 290 + r * 80], 16, fill=(242, 240, 246))
    save(img, name)


# 8. Music: album cover with a waveform
def album(name, seed, title, cols, w=900, h=900):
    img = grad(w, h, cols[0], cols[1], True)
    d = ImageDraw.Draw(img, 'RGBA')
    for i in range(14):
        r = 60 + i * 34
        d.ellipse([w / 2 - r, h / 2 - r, w / 2 + r, h / 2 + r], outline=cols[2] + (150 - i * 9,), width=3)
    d.ellipse([w / 2 - 50, h / 2 - 50, w / 2 + 50, h / 2 + 50], fill=cols[2] + (255,))
    d.text((52, h - 110), title, font=font(54), fill=(255, 255, 255))
    save(grain(img, 6, seed), name)


# 9. Writing: book cover
def book(name, seed, title, author, cols, w=760, h=1140):
    img = Image.new('RGB', (w, h), cols[0])
    d = ImageDraw.Draw(img)
    random.seed(seed)
    for i in range(18):
        y = 140 + i * 30
        d.line([60, y, w - 60, y + math.sin(i) * 40], fill=cols[1], width=3)
    d.rectangle([60, h * 0.6, w - 60, h * 0.6 + 4], fill=cols[2])
    y = h * 0.64
    for line in title.split('\n'):
        d.text((60, y), line, font=font(70, True), fill=cols[2])
        y += 80
    d.text((62, h - 100), author.upper(), font=font(24), fill=cols[2])
    save(img, name)


# 10. Film: letterboxed still with a figure against the sun
def still(name, seed, cols, w=1200, h=680):
    img = grad(w, h, cols[0], cols[1])
    d = ImageDraw.Draw(img, 'RGBA')
    d.ellipse([w * 0.58, h * 0.3, w * 0.58 + 170, h * 0.3 + 170], fill=cols[2] + (255,))
    pts = [(0, h * 0.72)] + [(x, h * 0.72 - math.sin(x / 140 + seed) * 18) for x in range(0, w + 40, 40)] + [(w, h), (0, h)]
    d.polygon(pts, fill=(14, 12, 18, 255))
    fx, fy = w * 0.36, h * 0.72
    d.ellipse([fx - 12, fy - 128, fx + 12, fy - 102], fill=(14, 12, 18))
    d.polygon([(fx - 20, fy - 100), (fx + 20, fy - 100), (fx + 28, fy - 20), (fx - 28, fy - 20)], fill=(14, 12, 18))
    d.rectangle([fx - 16, fy - 22, fx - 4, fy], fill=(14, 12, 18))
    d.rectangle([fx + 4, fy - 22, fx + 16, fy], fill=(14, 12, 18))
    d.rectangle([0, 0, w, 70], fill=(0, 0, 0))
    d.rectangle([0, h - 70, w, h], fill=(0, 0, 0))
    save(grain(img, 9, seed), name)


# 11. Animation: a strip of key poses (bouncing ball)
def anim(name, seed, w=1200, h=700):
    img = Image.new('RGB', (w, h), (250, 244, 232))
    d = ImageDraw.Draw(img)
    for i in range(6):
        x = 40 + i * 190
        d.rounded_rectangle([x, 120, x + 170, 580], 14, outline=(40, 40, 48), width=3, fill=(255, 252, 245))
        t = i / 5
        by = 180 + abs(math.cos(t * math.pi * 1.5)) * 300
        squash = 1.4 if by > 450 else 1
        d.ellipse([x + 85 - 30 * squash, by - 30 / squash, x + 85 + 30 * squash, by + 30 / squash], fill=(238, 84, 70))
        d.line([x + 15, 540, x + 155, 540], fill=(40, 40, 48), width=2)
        d.text((x + 10, 590), f'{i + 1:02d}', font=font(22), fill=(40, 40, 48))
    d.text((40, 40), 'BOUNCE / KEY POSES', font=font(34), fill=(40, 40, 48))
    save(img, name)


city('neon-lagos', 1)
city('blue-hour', 7, ((10, 24, 60), (90, 160, 220)), 900, 900)
painting('harmattan-fields', 2, [(240, 196, 120), (232, 150, 90), (150, 110, 60), (255, 236, 190)])
painting('river-at-dawn', 3, [(150, 180, 220), (250, 210, 200), (60, 100, 120), (255, 250, 230)], 900, 1100)
painting('green-market', 13, [(120, 170, 150), (230, 220, 160), (70, 110, 60), (250, 200, 80)])
hills('soft-hills', 4, [(255, 214, 170), (255, 150, 130), (255, 244, 220), (230, 110, 110), (170, 70, 100), (90, 40, 80)])
hills('night-garden', 14, [(20, 30, 70), (70, 60, 140), (240, 230, 200), (60, 90, 120), (30, 60, 80), (15, 30, 45)], 900, 1100)
seascape('bar-beach-long-exposure', 5)
bokeh('after-hours', 6)
spheres('still-life-spheres', 8)
spheres('primary-objects', 18, (40, 42, 52))
poster('jazz-poster', 9, 'LAGOS\nJAZZ 26', 'FREEDOM PARK  ·  12–14 MARCH', [(245, 238, 225), (230, 70, 50), (24, 24, 30), (24, 24, 30)])
poster('type-festival', 19, 'TYPE\nMATTERS', 'A WEEKEND OF LETTERS  ·  ABUJA', [(30, 60, 200), (255, 200, 40), (250, 245, 235), (250, 245, 235)])
phones('budget-app', 10, [(120, 90, 240), (255, 140, 110), (80, 200, 170)])
album('album-tides', 11, 'TIDES', [(30, 20, 70), (230, 80, 140), (255, 220, 120)])
book('book-cover', 12, 'The Long\nRains', 'A novel', [(26, 36, 44), (60, 80, 92), (238, 214, 170)])
still('film-still', 15, [(240, 120, 70), (60, 20, 60), (255, 220, 160)])
anim('bounce-keys', 16)
print('wrote', len(os.listdir(OUT)), 'images to', os.path.abspath(OUT))
