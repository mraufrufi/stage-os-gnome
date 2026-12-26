#!/usr/bin/env python3
"""Makes the welcome and what's-new card's pictures (extension/welcome/*.jpg) from the test shell's screenshots.

Each picture is 1360 × 600 (the card shows it at 680 × 300): a crop of one screenshot, or two side by side, or two
stacked, fitted on the card's dark ground. The screenshots come from the screen tests (.nested/shots/<name>.png):
run the tests that make them first. A new version's slides (extension/lib/welcome.js NEWS) add their pictures here.

    python3 tools/welcome/pictures.py            # every picture
    python3 tools/welcome/pictures.py new-1.2.30-drives.jpg
"""
import sys
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent.parent
SHOTS = ROOT / '.nested' / 'shots'
OUT = ROOT / 'extension' / 'welcome'
W, H, GROUND, GAP = 1360, 600, (16, 16, 22), 28

# name: ('crop', shot, box) | ('pair'|'stack', (shot, box), (shot, box)); box = (x0, y0, x1, y1) in the screenshot
PICTURES = {
    'welcome-home.jpg': ('crop', 'demo-home-01-home', (0, 100, 1920, 947)),
    'welcome-bar.jpg': ('crop', 'demo-home-01-home', (300, 860, 1620, 1080)),
    'welcome-world.jpg': ('crop', 'e2e-world', (0, 100, 1920, 947)),
    'welcome-now.jpg': ('crop', 'now-redesign-dark', (560, 140, 1366, 700)),
    'welcome-mantiq.jpg': ('crop', 'mantiq-install-key', (470, 60, 1530, 730)),
    'welcome-gnome.jpg': ('pair', ('demo-home-01-home', (0, 0, 1920, 1080)), ('gnome-off', (0, 0, 1920, 1080))),
    'new-1.2.30-drives.jpg': ('crop', 'apps-drives-dark', (700, 740, 1560, 1080)),
    'new-1.2.30-languages.jpg': ('stack', ('languages-de-world', (440, 620, 1480, 750)), ('languages-ur-world', (440, 630, 1480, 790))),
    'new-1.2.30-windows.jpg': ('pair', ('bar-previews', (0, 380, 330, 1000)), ('bar-app-menu', (0, 500, 290, 640))),
    'new-1.2.30-mantiq.jpg': ('crop', 'mantiq-update-next', (470, 70, 1530, 420)),
}


def shot(name, box):
    return Image.open(SHOTS / f'{name}.png').convert('RGB').crop(box)


def fit(im, w, h):
    s = min(w / im.width, h / im.height)
    return im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS)


def make(spec):
    canvas = Image.new('RGB', (W, H), GROUND)
    kind = spec[0]
    if kind == 'crop':
        im = fit(shot(spec[1], spec[2]), W, H)
        canvas.paste(im, ((W - im.width) // 2, (H - im.height) // 2))
    elif kind == 'pair':
        a, b = (fit(shot(*p), (W - 3 * GAP) // 2, H - 2 * GAP) for p in spec[1:])
        x = (W - a.width - b.width - GAP) // 2
        canvas.paste(a, (x, (H - a.height) // 2))
        canvas.paste(b, (x + a.width + GAP, (H - b.height) // 2))
    elif kind == 'stack':
        a, b = (fit(shot(*p), W - 2 * GAP, (H - 3 * GAP) // 2) for p in spec[1:])
        y = (H - a.height - b.height - GAP) // 2
        canvas.paste(a, ((W - a.width) // 2, y))
        canvas.paste(b, ((W - b.width) // 2, y + a.height + GAP))
    return canvas


def main(names):
    OUT.mkdir(parents=True, exist_ok=True)
    for name in names or PICTURES:
        make(PICTURES[name]).save(OUT / name, quality=86, optimize=True, progressive=True)
        print(f'{name}: {(OUT / name).stat().st_size // 1024} KB')


if __name__ == '__main__':
    main(sys.argv[1:])
