"""Tests for fire_gwis.py: decoding the GWIS map colours back to classes, taking the class at a point,
and refusing a map whose colours are not the legend's. The download itself is not covered."""
import datetime as dt
import io

import numpy as np
from PIL import Image

import fire_gwis as fg


def png(fill, size=(fg.WIDTH, fg.HEIGHT)):
    """fill: function (img array) that paints into an RGBA array; the rest is transparent."""
    a = np.zeros((size[1], size[0], 4), dtype=np.uint8)
    fill(a)
    buf = io.BytesIO()
    Image.fromarray(a, "RGBA").save(buf, "PNG")
    return buf.getvalue()


def paint(a, y, x, cls, h=6, w=6):
    a[y:y + h, x:x + w, :3] = fg.PALETTE[cls]
    a[y:y + h, x:x + w, 3] = 255


def test_each_legend_colour_decodes_to_its_class():
    def fill(a):
        for c in range(6):
            paint(a, 10, 10 + c * 10, c)
    g = fg.decode(png(fill))
    assert [int(g[12, 12 + c * 10]) for c in range(6)] == [0, 1, 2, 3, 4, 5]
    assert g[200, 500] == -1                       # transparent: sea


def test_a_map_whose_colours_are_not_the_legends_is_refused():
    def fill(a):
        a[:, :, :3] = (10, 40, 250)
        a[:, :, 3] = 255
    assert fg.decode(png(fill)) is None


def test_a_wrong_size_or_a_non_image_is_refused():
    assert fg.decode(png(lambda a: None, size=(100, 100))) is None
    assert fg.decode(b"<html>error</html>") is None


def test_a_slightly_off_colour_still_decodes():
    def fill(a):
        a[10:16, 10:16, :3] = fg.PALETTE[2] + 8
        a[10:16, 10:16, 3] = 255
    assert fg.decode(png(fill))[12, 12] == 2


def test_class_at_reads_the_pixel_under_the_point():
    g = np.full((fg.HEIGHT, fg.WIDTH), -1, dtype=np.int8)
    lat, lon = -7.54, 110.45                       # Merapi
    x = int((lon - fg.BBOX[0]) / (fg.BBOX[2] - fg.BBOX[0]) * fg.WIDTH)
    y = int((fg.BBOX[3] - lat) / (fg.BBOX[3] - fg.BBOX[1]) * fg.HEIGHT)
    g[y, x] = 3
    assert fg.class_at(g, lat, lon) == 3


def test_a_coastal_summit_borrows_the_nearest_land_pixel_within_reach_and_no_further():
    g = np.full((fg.HEIGHT, fg.WIDTH), -1, dtype=np.int8)
    lat, lon = -8.0, 115.0
    x = int((lon - fg.BBOX[0]) / (fg.BBOX[2] - fg.BBOX[0]) * fg.WIDTH)
    y = int((fg.BBOX[3] - lat) / (fg.BBOX[3] - fg.BBOX[1]) * fg.HEIGHT)
    g[y, x + 3] = 1
    assert fg.class_at(g, lat, lon) == 1
    g[:] = -1
    g[y, x + fg.NEAREST_PIXELS + 2] = 1
    assert fg.class_at(g, lat, lon) == -1
    assert fg.class_at(g, 40.0, 10.0) == -1        # outside the map


def test_the_published_file_lists_dates_and_a_class_per_mountain_per_day():
    days = [dt.date(2026, 12, 19), dt.date(2026, 12, 20)]
    g1 = np.full((fg.HEIGHT, fg.WIDTH), 0, dtype=np.int8)
    g2 = np.full((fg.HEIGHT, fg.WIDTH), 2, dtype=np.int8)
    doc = fg.build(days, [g1, g2], [{"id": "m", "lat": -7.5, "lon": 110.4}], dt.datetime(2026, 12, 19, 5, 0, tzinfo=dt.timezone.utc))
    assert doc["dates"] == ["2026-12-19", "2026-12-20"]
    assert doc["points"]["m"] == [0, 2]
    assert doc["classes"][0] == "Low" and len(doc["classes"]) == 6
    assert "CC BY 4.0" in doc["attribution"]
