"""Records each lava palette as a seamless looping video for client/assets/lava.

Cards play these instead of drawing the lava live (see client/js/lava.js), because the live
version's gooey SVG filter is redrawn on the processor every frame and heats Macs up.

Run the app locally (port 3999), then:
    python3 tools/lava/record.py [palette ...]
Needs playwright (with Chromium) and ffmpeg.
"""
import asyncio, os, shutil, subprocess, sys, tempfile
from playwright.async_api import async_playwright

ALL = ['indigo', 'crimson', 'sunset', 'teal', 'plum', 'rose', 'ember', 'forest', 'aurora', 'lagoon']
LOOP, FPS = 36, 24  # record.html sets every blob's timing to repeat exactly every 36 seconds
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'client', 'assets', 'lava')
SERVER = os.environ.get('ATELIER_URL', 'http://localhost:3999')


async def record(name):
    tmp = tempfile.mkdtemp()
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width': 640, 'height': 400})
        page = open(os.path.join(HERE, 'record.html')).read()
        await pg.route('**/_lava-record.html*', lambda r: r.fulfill(body=page, content_type='text/html'))
        await pg.goto(f'{SERVER}/_lava-record.html?g={name}')
        await pg.wait_for_load_state('networkidle')
        el = await pg.query_selector('#c')
        for f in range(LOOP * FPS):
            await pg.evaluate(f'seek({f * 1000 / FPS})')
            await el.screenshot(path=f'{tmp}/{f:04d}.jpg', type='jpeg', quality=94)
        await b.close()
    os.makedirs(OUT, exist_ok=True)
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-framerate', str(FPS), '-i', f'{tmp}/%04d.jpg', '-c:v', 'libx264', '-preset', 'veryfast',
                    '-crf', '30', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', os.path.join(OUT, f'{name}.mp4')], check=True)
    shutil.copy(f'{tmp}/0000.jpg', os.path.join(OUT, f'{name}.jpg'))  # shown until the video starts, and for reduced motion
    shutil.rmtree(tmp)
    print('recorded', name, flush=True)


async def main():
    for n in sys.argv[1:] or ALL:
        await record(n)

asyncio.run(main())
