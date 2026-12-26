"""Tests for build_places.py: the vector tile decoder on a hand-made tile, and the
Natural Earth to OpenStreetMap twin rule the search box shares (App.searchPlaces)."""
import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import build_places as bp  # noqa: E402


# --- a minimal protobuf writer, enough to build one tile --------------------
def varint(n):
    out = bytearray()
    while True:
        b = n & 0x7F; n >>= 7
        if n: out.append(b | 0x80)
        else: out.append(b); return bytes(out)

def key(f, w): return varint((f << 3) | w)
def ld(f, b): return key(f, 2) + varint(len(b)) + b
def vi(f, n): return key(f, 0) + varint(n)
def zz(n): return (n << 1) ^ (n >> 31)
def packed(f, nums): return ld(f, b"".join(varint(n) for n in nums))

def tile(layer, points, extent=4096):
    """points: list of (props dict of str, px, py)."""
    keys, vals, feats = [], [], b""
    for props, px, py in points:
        tags = []
        for k, v in props.items():
            if k not in keys: keys.append(k)
            if v not in vals: vals.append(v)
            tags += [keys.index(k), vals.index(v)]
        feats += ld(2, packed(2, tags) + vi(3, 1) + packed(4, [(1 & 7) | (1 << 3), zz(px), zz(py)]))
    body = vi(15, 2) + ld(1, layer.encode()) + feats
    body += b"".join(ld(3, k.encode()) for k in keys)
    body += b"".join(ld(4, ld(1, v.encode())) for v in vals)
    body += vi(5, extent)
    return ld(3, body)


def test_decoder_reads_point_name_class_and_position():
    data = tile("place", [({"name": "Demak", "class": "city"}, 2048, 2048),
                          ({"name": "Buffer copy", "class": "town"}, -10, 100)])   # outside the tile: skipped
    data = tile("water", [({"name": "Sea", "class": "ocean"}, 1, 1)]) + data      # another layer: ignored
    z, x, y = 9, 412, 265
    got = list(bp.place_points(data, z, x, y))
    assert len(got) == 1
    props, lng, lat = got[0]
    assert props == {"name": "Demak", "class": "city"}
    n = 2 ** z
    assert math.isclose(lng, (x + 0.5) / n * 360 - 180, abs_tol=1e-9)
    want_lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + 0.5) / n))))
    assert math.isclose(lat, want_lat, abs_tol=1e-9)


def test_tile_range_covers_bbox():
    z = 9
    tiles = set(bp.tile_range([110.3, -7.1, 111.1, -6.5], z))
    t = lambda lng, lat: (int((lng + 180) / 360 * 2 ** z),
                          int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 2 ** z))
    for corner in [(110.3, -7.1), (111.1, -7.1), (110.3, -6.5), (111.1, -6.5)]:
        assert t(*corner) in tiles
    assert len(tiles) == 3 * 2


OSM = [["Pekalongan", 109.676, -6.891, 3, 5], ["Semarang", 110.423, -6.990, 3, 2],
       ["Pati", 111.040, -6.753, 3, 7], ["Batang", 109.73, -6.91, 2, 20]]

def test_twin_same_name_within_reach():
    assert bp.twin("Semarang", 110.40, -6.97, OSM)[0] == "Semarang"
    assert bp.twin("Semarang", 111.0, -6.97, OSM) is None            # too far

def test_twin_near_spelling_only_for_close_cities():
    assert bp.twin("Pakalongan", 109.67, -6.88, OSM)[0] == "Pekalongan"
    assert bp.twin("Pakalongan", 109.90, -6.88, OSM) is None         # 0.2 degrees off: not the same city
    assert bp.twin("Batan", 109.73, -6.91, OSM) is None              # near spelling, but a town, not a city

def test_harmonize_labels_moves_and_renames(tmp_path):
    p = tmp_path / "labels-cities.json"
    feats = [{"type": "Feature", "properties": {"n": "Pakalongan", "mz": 6, "pop": 1, "cap": 0},
              "geometry": {"type": "Point", "coordinates": [109.67, -6.88]}},
             {"type": "Feature", "properties": {"n": "Florida", "mz": 7, "pop": 1, "cap": 0},
              "geometry": {"type": "Point", "coordinates": [-56.215, -34.099]}}]
    p.write_text(json.dumps({"type": "FeatureCollection", "features": feats}))
    bp.harmonize_labels(str(p), OSM, [92, -12, 142, 8])
    out = json.loads(p.read_text())["features"]
    assert out[0]["properties"]["n"] == "Pekalongan"
    assert out[0]["geometry"]["coordinates"] == [109.676, -6.891]
    assert out[1] == feats[1]                                         # outside the index area: untouched

def test_norm_folds_accents_and_case():
    assert bp.norm("Médan") == "medan"
    assert bp.edit_distance("pakalongan", "pekalongan") == 1
