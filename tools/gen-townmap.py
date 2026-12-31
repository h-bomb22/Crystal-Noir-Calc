"""Draws site/images/map/johto.png and kanto.png from a pokecrystal checkout:
the Pokegear town map exactly as Pokemon Crystal draws it (tile ids from
gfx/pokegear/johto.bin and kanto.bin, tiles from town_map.png and pokegear.png,
one palette per tile id from town_map_palette_map.asm). Needs Pillow.

Usage: python tools/gen-townmap.py [path-to-pokecrystal]
"""
import os
import re
import sys

from PIL import Image

here = os.path.dirname(os.path.abspath(__file__))
src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, "..", "..", "pokecrystal")
gear = os.path.join(src, "gfx", "pokegear")
out = os.path.join(here, "..", "site", "images", "map")


def tiles(name):
    """The 8x8 tiles of a 2bpp picture, each a list of 64 colour numbers 0-3."""
    im = Image.open(os.path.join(gear, name)).convert("L")
    got = []
    for ty in range(im.height // 8):
        for tx in range(im.width // 8):
            got.append([3 - im.getpixel((tx * 8 + x, ty * 8 + y)) // 85 for y in range(8) for x in range(8)])
    return got


sheet = tiles("town_map.png")
sheet += [[0] * 64] * (0x30 - len(sheet))
sheet += tiles("pokegear.png")

names = ["BORDER", "EARTH", "MOUNTAIN", "CITY", "POI", "POI_MTN"]
pal_of = []
with open(os.path.join(gear, "town_map_palette_map.asm")) as f:
    for line in f:
        m = re.match(r"\s*townmappals\s+(.*)", line)
        if m:
            pal_of += [names.index(x.strip()) for x in m.group(1).split(",")]

pals = []
with open(os.path.join(gear, "pokegear.pal")) as f:
    rgb = [tuple(int(v) * 255 // 31 for v in m.groups()) for m in re.finditer(r"RGB\s+(\d+),\s*(\d+),\s*(\d+)", f.read())]
for i in range(0, len(rgb) - 3, 4):
    pals.append(rgb[i:i + 4])

for region in ("johto", "kanto"):
    with open(os.path.join(gear, region + ".bin"), "rb") as f:
        ids = f.read()[:20 * 18]
    im = Image.new("RGB", (160, 144))
    for i, t in enumerate(ids):
        pal = pals[pal_of[t] if t < len(pal_of) else 0]
        tile = sheet[t] if t < len(sheet) else [0] * 64
        for p, c in enumerate(tile):
            im.putpixel(((i % 20) * 8 + p % 8, (i // 20) * 8 + p // 8), pal[c])
    im.save(os.path.join(out, region + ".png"))
    print("wrote", region + ".png")
