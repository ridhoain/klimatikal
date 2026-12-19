"""Fire danger for the Mountain hiking preset: the Fire Weather Index class from the Copernicus
Global Wildfire Information System (GWIS / EFFIS) -> fire/gwis.json on R2.

GWIS publishes the Canadian Fire Weather Index (FWI), computed from ECMWF's 8 km forecast (GEFF), as a
daily web map in six classes (Low, Moderate, High, Very high, Extreme, Very extreme) up to about eight
days ahead. The layer is not queryable, so this reads the map image for Indonesia and decodes each pixel's
colour back to its class (the six colours are the layer's own legend), then takes the class at each
mountain. No account or key is needed. The data are CC BY 4.0 (EU reuse licence).

Why not the Copernicus Early Warning Data Store dataset: its updates stopped on 16 November 2026
while ECMWF migrates it, and it is a reanalysis, not a forecast.

    python fire_gwis.py --dry-run          # writes ./fire-out/fire/gwis.json
    python fire_gwis.py                    # publishes to R2 (R2_* environment variables)

A failed or suspicious read leaves the previous file in place: nothing is published unless at least
one day decodes cleanly, and a day whose colours do not match the legend is skipped.
"""
from __future__ import annotations

import argparse
import datetime as dt
import io
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image

from himawari import Sink, log

WMS = "https://maps.effis.emergency.copernicus.eu/gwis"
LAYER = "ecmwf.fwi"
# West, south, east, north: Indonesia with a small margin; 0.05 degree per pixel, finer than the 8 km (about 0.07 degree) model grid
BBOX = (94.0, -11.5, 142.0, 6.5)
WIDTH, HEIGHT = 960, 360
CLASSES = ["Low", "Moderate", "High", "Very high", "Extreme", "Very extreme"]
# The layer's legend swatches (GetLegendGraphic), in class order
PALETTE = np.array([[156, 255, 192], [205, 226, 78], [230, 172, 0], [217, 112, 16], [173, 6, 14], [58, 0, 21]], dtype=int)
MAX_COLOUR_DISTANCE = 30        # a pixel further than this from every swatch is not a class colour
MAX_BAD_SHARE = 0.02            # more than this share of odd pixels and the day is not trusted
NEAREST_PIXELS = 4             # a summit on a coastal or missing pixel borrows the nearest land pixel within this many
DAYS_BACK, DAYS_AHEAD = 1, 10
ATTRIBUTION = ("Fire Weather Index: Copernicus Emergency Management Service, Global Wildfire Information System (GWIS), "
               "computed from ECMWF forecasts. © European Union, CC BY 4.0")
USER_AGENT = "klimatikal-fire/1.0 (+https://klimatikal.com)"


def map_url(day: dt.date) -> str:
    q = {"SERVICE": "WMS", "VERSION": "1.1.1", "REQUEST": "GetMap", "STYLES": "", "SRS": "EPSG:4326", "FORMAT": "image/png",
         "TRANSPARENT": "true", "LAYERS": LAYER, "BBOX": ",".join(str(v) for v in BBOX), "WIDTH": WIDTH, "HEIGHT": HEIGHT,
         "TIME": day.isoformat()}
    return f"{WMS}?{urllib.parse.urlencode(q)}"


def fetch_map(day: dt.date) -> bytes | None:
    req = urllib.request.Request(map_url(day), headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.read()
    except (OSError, ValueError) as err:   # a network or server failure for one day is not fatal (URLError and timeouts are OSErrors)
        log(f"{day}: {err}")
        return None


def decode(png: bytes) -> np.ndarray | None:
    """Class index (0 to 5) per pixel, -1 where the map is transparent (sea, or no data).
    None when the image is not a PNG or too many pixels are not a class colour."""
    try:
        im = np.array(Image.open(io.BytesIO(png)).convert("RGBA"))
    except (OSError, ValueError):   # not an image at all (an HTML error page)
        return None
    if im.shape[:2] != (HEIGHT, WIDTH):
        return None
    solid = im[..., 3] >= 128
    out = np.full((HEIGHT, WIDTH), -1, dtype=np.int8)
    if not solid.any():
        return out
    rgb = im[solid][:, :3].astype(int)
    dist = ((rgb[:, None, :] - PALETTE[None, :, :]) ** 2).sum(axis=2)
    cls = dist.argmin(axis=1)
    bad = dist.min(axis=1) > MAX_COLOUR_DISTANCE ** 2
    if bad.mean() > MAX_BAD_SHARE:
        return None
    cls = np.where(bad, -1, cls)
    out[solid] = cls
    return out


def class_at(grid: np.ndarray, lat: float, lon: float) -> int:
    """The class at a point: its own pixel, else the nearest land pixel within NEAREST_PIXELS, else -1."""
    x = int((lon - BBOX[0]) / (BBOX[2] - BBOX[0]) * WIDTH)
    y = int((BBOX[3] - lat) / (BBOX[3] - BBOX[1]) * HEIGHT)
    if not (0 <= x < WIDTH and 0 <= y < HEIGHT):
        return -1
    if grid[y, x] >= 0:
        return int(grid[y, x])
    best, bd = -1, None
    for dy in range(-NEAREST_PIXELS, NEAREST_PIXELS + 1):
        for dx in range(-NEAREST_PIXELS, NEAREST_PIXELS + 1):
            yy, xx = y + dy, x + dx
            if 0 <= yy < HEIGHT and 0 <= xx < WIDTH and grid[yy, xx] >= 0:
                d = dx * dx + dy * dy
                if bd is None or d < bd:
                    best, bd = int(grid[yy, xx]), d
    return best


def build(days: list[dt.date], grids: list[np.ndarray], mountains: list[dict], now: dt.datetime) -> dict:
    points = {m["id"]: [class_at(g, m["lat"], m["lon"]) for g in grids] for m in mountains}
    return {"updated": now.strftime("%Y-%m-%dT%H:%MZ"), "source": "GWIS Fire Weather Index (ECMWF 8 km forecast)",
            "classes": CLASSES, "dates": [d.isoformat() for d in days], "points": points, "attribution": ATTRIBUTION,
            "note": "Daily class of the Fire Weather Index at each summit's model cell, from the GWIS map; -1 where there is no land value."}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dry-run", action="store_true", help="write under --dest instead of R2")
    ap.add_argument("--dest", default="fire-out")
    ap.add_argument("--mountains", default=str(Path(__file__).resolve().parent.parent / "web/hiking/mountains.json"))
    args = ap.parse_args()

    mountains = json.loads(Path(args.mountains).read_text())["mountains"]
    now = dt.datetime.now(dt.timezone.utc)
    today = now.date()
    days, grids = [], []
    for k in range(-DAYS_BACK, DAYS_AHEAD + 1):
        day = today + dt.timedelta(days=k)
        png = fetch_map(day)
        grid = decode(png) if png else None
        if grid is None:
            log(f"{day}: not a usable map")
            if k > 0:
                break            # the forecast ends here
            continue
        if not (grid >= 0).any():
            log(f"{day}: no land values")
            if k > 0:
                break
            continue
        days.append(day)
        grids.append(grid)
        log(f"{day}: classes {np.bincount(grid[grid >= 0], minlength=6).tolist()}")
        time.sleep(1)
    if not grids:
        log("no day could be read: leaving the published file as it is")
        return 1
    doc = build(days, grids, mountains, now)
    Sink(args.dest, args.dry_run).put("fire/gwis.json", json.dumps(doc, separators=(",", ":")).encode(), "application/json", "public, max-age=900")
    log(f"published {len(days)} days for {len(mountains)} mountains")
    return 0


if __name__ == "__main__":
    sys.exit(main())
