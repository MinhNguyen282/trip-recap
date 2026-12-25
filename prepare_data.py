# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "numpy"]
# ///
"""Turn the GPX tracks into src/data.json and the trek satellite texture.

usage: uv run prepare_data.py
"""
import json, math, urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image

root = Path(__file__).parent
cache = root / ".tiles"
cache.mkdir(exist_ok=True)
NS = {"g": "http://www.topografix.com/GPX/1/1"}

def km(a, b):
    p, q = math.radians(a[0]), math.radians(b[0])
    h = math.sin((q - p) / 2) ** 2 + math.cos(p) * math.cos(q) * math.sin(math.radians(b[1] - a[1]) / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))

# ---------- tracks ----------
summary = json.loads((root / "tracks/summary.json").read_text())
track, base = [], 0
for seg, f in enumerate(sorted((root / "tracks").glob("*.gpx"))):
    pts = [(float(p.get("lat")), float(p.get("lon")), float(p.find("g:ele", NS).text))
           for p in ET.parse(f).getroot().iterfind(".//g:trkpt", NS)]
    dist = [0.0]
    for a, b in zip(pts, pts[1:]):
        dist.append(dist[-1] + km(a, b))
    scale = summary[seg]["km"] / dist[-1]  # agree with the distance the watch recorded
    for i in [*range(0, len(pts), 4), len(pts) - 1]:
        track.append([round(pts[i][0], 6), round(pts[i][1], 6), round(base + dist[i] * scale, 3), round(pts[i][2]), seg])
    base += summary[seg]["km"]

# ---------- imagery ----------
def tile_xy(lat, lon, z):
    n = 2**z
    return (lon + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n

def fetch(url, name):
    f = cache / name
    if not f.exists():
        req = urllib.request.Request(url, headers={"User-Agent": "trip-recap"})
        f.write_bytes(urllib.request.urlopen(req, timeout=60).read())
    return Image.open(f).convert("RGB")

SAT = "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg"
DEM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"

def mosaic(template, kind, z, north, west, south, east):
    x0, y0 = (int(v) for v in tile_xy(north, west, z))
    x1, y1 = (int(v) for v in tile_xy(south, east, z))
    jobs = [(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]
    with ThreadPoolExecutor(8) as ex:
        tiles = list(ex.map(lambda j: fetch(template.format(z=z, x=j[0], y=j[1]), f"{kind}-{z}-{j[0]}-{j[1]}"), jobs))
    im = Image.new("RGB", ((x1 - x0 + 1) * 256, (y1 - y0 + 1) * 256))
    for (x, y), t in zip(jobs, tiles):
        im.paste(t, ((x - x0) * 256, (y - y0) * 256))
    return im, {"z": z, "x": x0 * 256, "y": y0 * 256, "w": im.width, "h": im.height}

la, lo = [p[0] for p in track], [p[1] for p in track]
box = (max(la) + 0.035, min(lo) - 0.045, min(la) - 0.035, max(lo) + 0.045)
tex, tex_meta = mosaic(SAT, "sat", 14, *box)
(root / "public").mkdir(exist_ok=True)
tex.save(root / "public/trek.jpg", quality=92)
dem, dem_meta = mosaic(DEM, "dem", 12, *box)
a = np.asarray(dem, dtype=float)
height = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
# resample the elevation to exactly the footprint of the satellite texture
scale = 2 ** (dem_meta["z"] - tex_meta["z"])
crop = (tex_meta["x"] * scale - dem_meta["x"], tex_meta["y"] * scale - dem_meta["y"],
        (tex_meta["x"] + tex_meta["w"]) * scale - dem_meta["x"], (tex_meta["y"] + tex_meta["h"]) * scale - dem_meta["y"])
GW = 240
GH = round(GW * tex_meta["h"] / tex_meta["w"])
grid = np.asarray(Image.fromarray(height.astype("float32")).resize((GW, GH), Image.BILINEAR, box=crop))

(root / "src/data.json").write_text(json.dumps({
    "track": track,
    "stats": {"km": round(base, 1), "up": sum(s["up"] for s in summary), "down": sum(s["down"] for s in summary),
              "segKm": [round(s["km"], 1) for s in summary]},
    "tex": tex_meta,
    "dem": {"w": GW, "h": GH, "v": [round(float(v)) for v in grid.ravel()]},
}, separators=(",", ":")))
print("track points", len(track), "distance", round(base, 1), "texture", tex.size)
