"""Makes the installed app's icons from the Spring logo (client/assets/logo-art/spring.webp).

Android draws the app's splash screen from these too (the icon on the manifest's dark background).
    python3 tools/logo-art/app_icons.py
"""
import os
from PIL import Image

HERE = os.path.dirname(__file__)
SRC = os.path.join(HERE, '..', '..', 'client', 'assets', 'logo-art', 'spring.webp')
OUT = os.path.join(HERE, '..', '..', 'client', 'assets', 'app')
BG = (11, 11, 13, 255)  # the manifest's background_color, #0b0b0d
UNIT = 2.0  # spring.webp is drawn at 2 px per logo unit, with 40 units of room around the mark
MARK_W, MARK_H, PAD = 326, 307, 40


def icon(size, mark_share, name):
    """mark_share: how much of the icon's width the three bars take up (the petals spill a little past them)."""
    art = Image.open(SRC).convert('RGBA')
    k = size * mark_share / (MARK_W * UNIT)  # scale so the bars are the right width
    art = art.resize((round(art.width * k), round(art.height * k)), Image.LANCZOS)
    canvas = Image.new('RGBA', (size, size), BG)
    # centre the bars themselves (not the padded picture), nudged up a touch as the old icon was
    bx = (size - MARK_W * UNIT * k) / 2 - PAD * UNIT * k
    by = (size - MARK_H * UNIT * k) / 2 - PAD * UNIT * k - size * 0.01
    canvas.alpha_composite(art, (round(bx), round(by)))
    canvas.convert('RGB').save(os.path.join(OUT, name), optimize=False)
    print('made', name)


icon(512, 0.52, 'icon-512.png')
icon(192, 0.52, 'icon-192.png')
icon(180, 0.56, 'apple-touch-icon.png')  # iPhone/iPad home screen
icon(512, 0.42, 'icon-maskable-512.png')  # Android crops this to a circle/squircle: keep the mark inside the safe zone
