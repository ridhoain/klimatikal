"""Tests for build_labels.py. It is a script (it reads sys.argv and does its work at import),
so it is run as one, on tiny GeoJSON inputs shaped like the Natural Earth files."""
import json
import subprocess
import sys
from pathlib import Path

import pytest

pytest.importorskip("shapely")

SCRIPT = Path(__file__).parent / "build_labels.py"


def feat(props, geom):
    return {"type": "Feature", "properties": props, "geometry": geom}


def point(x, y):
    return {"type": "Point", "coordinates": [x, y]}


def square(x0, y0, x1, y1):
    return {"type": "Polygon", "coordinates": [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]]}


@pytest.fixture
def labels(tmp_path):
    src, out = tmp_path / "src", tmp_path / "out"
    src.mkdir()
    out.mkdir()
    inputs = {
        "ne_10m_populated_places_simple": [
            feat({"name": "Semarang", "nameascii": "Semarang", "min_zoom": 4, "pop_max": 1600000, "adm0cap": 0},
                 point(110.4, -7.0)),
            feat({"name": "กรุงเทพ", "nameascii": "Bangkok", "min_zoom": 2,
                  "pop_max": 9000000, "adm0cap": 1}, point(100.5, 13.75)),          # Thai name: falls back to ASCII
            feat({"name": "ทดลอง", "nameascii": "ทดลอง",
                  "min_zoom": 3, "pop_max": 1, "adm0cap": 0}, point(0, 0)),         # no drawable name at all
            feat({"name": "Tinyville", "nameascii": "Tinyville", "min_zoom": 9, "pop_max": 50, "adm0cap": 0},
                 point(1, 1)),                                                       # only shown past zoom 8
            feat({"name": "Nozoom", "nameascii": "Nozoom", "min_zoom": None, "pop_max": 50, "adm0cap": 0},
                 point(2, 2)),
        ],
        "ne_10m_admin_0_countries": [
            feat({"NAME_EN": "Indonesia", "LABEL_X": 118.0, "LABEL_Y": -2.0, "MIN_LABEL": 3, "MAX_LABEL": 7,
                  "LABELRANK": 1}, square(95, -11, 141, 6)),
            feat({"NAME_EN": "Squareland", "NAME": "Squareland", "LABEL_X": None, "MIN_LABEL": None,
                  "MAX_LABEL": None, "LABELRANK": None}, square(10, 20, 20, 30)),
        ],
        "ne_10m_geography_marine_polys": [
            feat({"name": "Java Sea", "name_en": "Java Sea", "name_id": "Laut Jawa", "featurecla": "sea",
                  "min_label": 5, "max_label": 9}, square(105, -7, 115, -3)),
            feat({"name": None, "name_en": None, "name_id": None, "featurecla": "generic",
                  "min_label": 1, "max_label": 2}, square(0, 0, 1, 1)),                 # unnamed: dropped
        ],
        "ne_10m_lakes": [
            feat({"name": "Danau Toba", "name_en": "Lake Toba", "name_abb": None, "name_id": "Danau Toba",
                  "min_label": 6}, square(98.5, 2.5, 99.0, 3.0)),
            feat({"name": "Puddle", "name_en": None, "name_abb": None, "name_id": None, "min_label": 9},
                 square(0, 0, 1, 1)),                                                   # too small to label
        ],
    }
    for name, features in inputs.items():
        (src / f"{name}.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": features}))
    subprocess.run([sys.executable, str(SCRIPT), str(src), str(out)], check=True, capture_output=True)

    def load(name):
        return json.loads((out / f"labels-{name}.json").read_text())["features"]

    return load


def by_name(features):
    return {f["properties"]["n"]: f for f in features}


def test_cities_keep_drawable_names_and_fall_back_to_ascii(labels):
    cities = by_name(labels("cities"))
    assert set(cities) == {"Semarang", "Bangkok"}
    assert cities["Bangkok"]["properties"]["cap"] == 1 and cities["Semarang"]["properties"]["cap"] == 0
    assert cities["Semarang"]["properties"] == {"n": "Semarang", "mz": 4, "pop": 1600000, "cap": 0}


def test_coordinates_are_rounded_to_three_decimals(labels):
    assert by_name(labels("cities"))["Semarang"]["geometry"]["coordinates"] == [110.4, -7.0]


def test_countries_use_natural_earths_label_point_when_there_is_one(labels):
    c = by_name(labels("countries"))
    assert c["Indonesia"]["geometry"]["coordinates"] == [118.0, -2.0]
    assert c["Indonesia"]["properties"] == {"n": "Indonesia", "mz": 3, "mx": 7, "r": 1}


def test_a_country_without_a_label_point_gets_one_inside_its_polygon_and_defaults(labels):
    sq = by_name(labels("countries"))["Squareland"]
    x, y = sq["geometry"]["coordinates"]
    assert 10 < x < 20 and 20 < y < 30
    assert sq["properties"] == {"n": "Squareland", "mz": 2, "mx": 8, "r": 5}


def test_water_has_named_seas_and_labelled_lakes_only(labels):
    water = by_name(labels("water"))
    assert set(water) == {"Java Sea", "Danau Toba"}               # unnamed polygon and tiny lake dropped
    assert water["Java Sea"]["properties"] == {"n": "Java Sea", "id": "Laut Jawa", "k": "sea", "mz": 5, "mx": 9}
    assert water["Danau Toba"]["properties"]["k"] == "lake"       # the proper noun, not "Lake Toba"
    x, y = water["Java Sea"]["geometry"]["coordinates"]
    assert 105 < x < 115 and -7 < y < -3
