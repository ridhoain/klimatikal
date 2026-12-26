"""Build the place index the map's search box uses (web/geo/places-osm.json).

The weather map writes place names with the main layer's value from zoom 5.5,
and those names come from the `place` layer of the OpenFreeMap vector tiles
(OpenStreetMap, ODbL). The search box used to look only at the Natural Earth
list (web/geo/labels-cities.json), so it missed towns the map showed (Kudus,
Jepara) and sent you to a point a little off the label. This script reads the
same tiles once, over a region, and writes every city, town and village in them
with the name and position the map draws, so search and map agree.

    python3 pipeline/build_places.py web/geo/places-osm.json [--zoom 9] [--bbox 92,-12,142,8] \
        [--labels web/geo/labels-cities.json] [--no-fetch]

Zoom 9 is the map's deepest zoom, so every place in the index can appear on
screen. --labels also moves and renames the Natural Earth city labels (drawn
below zoom 5.5) that have an OpenStreetMap twin, by the rule the search box uses
(App.searchPlaces): the same name within 0.3 degrees, or a city whose name is
at most two letters different within 0.1 degrees ("Pakalongan" -> Pekalongan).
Re-run it with --no-fetch after pipeline/build_labels.py rewrites that file.

Run once, commit the output; the site never calls the tile server for search.
No dependencies: the tiles are decoded here (only point features of one layer).
The name rule matches App.osmPlaces in web/map.js: name:latin, then name_en, then
name, and only names the bundled Latin glyphs can draw.
"""
import argparse, gzip, json, math, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

TILEJSON = "https://tiles.openfreemap.org/planet"
CLASSES = {"city": 3, "town": 2, "village": 1}   # hamlets are left out, as on the map's value labels
UA = {"User-Agent": "klimatikal-build-places/1.0"}


# --- protobuf, just enough for Mapbox Vector Tiles --------------------------
def varint(b, i):
    r = s = 0
    while True:
        c = b[i]; i += 1
        r |= (c & 0x7F) << s
        if c < 0x80: return r, i
        s += 7

def fields(b):
    """Yield (field number, wire type, value) for one message; bytes for length-delimited."""
    i, n = 0, len(b)
    while i < n:
        key, i = varint(b, i)
        f, w = key >> 3, key & 7
        if w == 0: v, i = varint(b, i)
        elif w == 2:
            ln, i = varint(b, i); v = b[i:i + ln]; i += ln
        elif w == 1: v = b[i:i + 8]; i += 8
        elif w == 5: v = b[i:i + 4]; i += 4
        else: raise ValueError(f"wire type {w}")
        yield f, w, v

def value(b):
    import struct
    for f, _w, v in fields(b):
        if f == 1: return v.decode("utf-8")
        if f == 2: return struct.unpack("<f", v)[0]
        if f == 3: return struct.unpack("<d", v)[0]
        if f in (4, 5): return v
        if f == 6: return (v >> 1) ^ -(v & 1)
        if f == 7: return bool(v)
    return None

def zz(n): return (n >> 1) ^ -(n & 1)

def packed(b):
    out, i = [], 0
    while i < len(b):
        v, i = varint(b, i); out.append(v)
    return out

def place_points(data, z, x, y, layer_name="place"):
    """The point features of one layer as (properties, lng, lat)."""
    for f, _w, layer in fields(data):
        if f != 3: continue
        name, extent, keys, vals, feats = None, 4096, [], [], []
        for lf, _lw, lv in fields(layer):
            if lf == 1: name = lv.decode()
            elif lf == 2: feats.append(lv)
            elif lf == 3: keys.append(lv.decode())
            elif lf == 4: vals.append(value(lv))
            elif lf == 5: extent = lv
        if name != layer_name: continue
        for feat in feats:
            tags, gtype, geom = [], 0, []
            for ff, _fw, fv in fields(feat):
                if ff == 2: tags = packed(fv)
                elif ff == 3: gtype = fv
                elif ff == 4: geom = packed(fv)
            if gtype != 1 or len(geom) < 3: continue        # points only; one point (MoveTo, count 1)
            px, py = zz(geom[1]), zz(geom[2])
            if not (0 <= px < extent and 0 <= py < extent): continue   # buffer copies: kept by the tile that owns them
            props = {keys[tags[k]]: vals[tags[k + 1]] for k in range(0, len(tags), 2)}
            n = 2 ** z
            lng = (x + px / extent) / n * 360 - 180
            lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + py / extent) / n))))
            yield props, lng, lat


def latin(*names):
    for n in names:
        if n and all(ord(c) < 0x250 for c in n): return n
    return None

def tile_range(bbox, z):
    w, s, e, n = bbox
    t = lambda lng, lat: (int((lng + 180) / 360 * 2 ** z),
                          int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 2 ** z))
    x0, y0 = t(w, n); x1, y1 = t(e, s)
    return [(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]

def fetch(url):
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                b = r.read()
                return gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b
        except urllib.error.HTTPError as e:
            if e.code == 404: return b""
            time.sleep(2 * (attempt + 1))
        except (OSError, TimeoutError):
            time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"failed: {url}")


def norm(s):
    import unicodedata
    return "".join(c for c in unicodedata.normalize("NFD", s) if not unicodedata.combining(c)).lower()

def edit_distance(a, b):
    if abs(len(a) - len(b)) > 2: return 3
    prev = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        cur = [i]
        for j in range(1, len(b) + 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] != b[j - 1])))
        prev = cur
    return prev[-1]

def twin(name, lng, lat, places):
    """The OpenStreetMap place a Natural Earth city stands for, or None (same rule as App.searchPlaces)."""
    k = norm(name)
    near = lambda deg: [r for r in places if abs(r[1] - lng) <= deg and abs(r[2] - lat) <= deg]
    for r in near(0.3):
        if norm(r[0]) == k: return r
    for r in near(0.1):
        if r[3] == 3 and edit_distance(norm(r[0]), k) <= 2: return r
    return None

def harmonize_labels(path, places, bbox):
    fc = json.load(open(path, encoding="utf-8"))
    moved = renamed = 0
    for f in fc["features"]:
        lng, lat = f["geometry"]["coordinates"]
        if not (bbox[0] <= lng <= bbox[2] and bbox[1] <= lat <= bbox[3]): continue
        r = twin(f["properties"]["n"], lng, lat, places)
        if not r: continue
        if r[0] != f["properties"]["n"]:
            print(f"  rename {f['properties']['n']} -> {r[0]}", file=sys.stderr); renamed += 1
            f["properties"]["n"] = r[0]
        if [round(r[1], 3), round(r[2], 3)] != [lng, lat]: moved += 1
        f["geometry"]["coordinates"] = [round(r[1], 3), round(r[2], 3)]
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(fc, fh, ensure_ascii=False, separators=(",", ":"))
    print(f"{path}: {moved} labels moved to their OpenStreetMap point, {renamed} renamed", file=sys.stderr)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--zoom", type=int, default=9)
    ap.add_argument("--bbox", default="92,-12,142,8", help="west,south,east,north")
    ap.add_argument("--labels", help="Natural Earth city label file to move onto OpenStreetMap twins")
    ap.add_argument("--no-fetch", action="store_true", help="reuse the existing index (only --labels)")
    a = ap.parse_args()
    bbox = [float(v) for v in a.bbox.split(",")]
    if a.no_fetch:
        doc = json.load(open(a.out, encoding="utf-8"))
        if a.labels: harmonize_labels(a.labels, doc["places"], doc["bbox"])
        return
    tj = json.load(urllib.request.urlopen(urllib.request.Request(TILEJSON, headers=UA), timeout=60))
    tmpl = tj["tiles"][0]
    tiles = tile_range(bbox, a.zoom)
    print(f"{len(tiles)} tiles at zoom {a.zoom} from {tmpl}", file=sys.stderr)

    def one(xy):
        x, y = xy
        return xy, fetch(tmpl.format(z=a.zoom, x=x, y=y))

    seen = {}
    with ThreadPoolExecutor(4) as pool:
        for (x, y), data in pool.map(one, tiles):
            if not data: continue
            for p, lng, lat in place_points(data, a.zoom, x, y):
                cls = p.get("class")
                if cls not in CLASSES: continue
                name = latin(p.get("name:latin"), p.get("name_en"), p.get("name"))
                if not name: continue
                if not (bbox[0] <= lng <= bbox[2] and bbox[1] <= lat <= bbox[3]): continue
                key = (name, round(lng, 3), round(lat, 3))
                seen[key] = [name, round(lng, 4), round(lat, 4), CLASSES[cls], int(p.get("rank") or 99)]
    rows = sorted(seen.values(), key=lambda r: (-r[3], r[4], r[0]))
    doc = {"source": "OpenStreetMap contributors (ODbL), via OpenFreeMap tiles " + tmpl.split("/")[-4],
           "zoom": a.zoom, "bbox": bbox,
           "fields": ["name", "lng", "lat", "class (3 city, 2 town, 1 village)", "rank"],
           "places": rows}
    with open(a.out, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(rows)} places -> {a.out}", file=sys.stderr)
    if a.labels: harmonize_labels(a.labels, rows, bbox)


if __name__ == "__main__":
    main()
