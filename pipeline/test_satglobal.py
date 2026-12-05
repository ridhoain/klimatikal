"""Tests for satglobal.py: locating each satellite's files, the merge, tiling and the manifest.

The merge and row maths run on the real module constants, so a small world is
swapped in with monkeypatch to keep arrays tiny; the logic under test is the same.
"""
import datetime as dt

import numpy as np
import pytest

import satglobal as sg
from fakes3 import FakeS3
from test_himawari import full_slot

UTC = dt.timezone.utc
SLOT = dt.datetime(2026, 12, 4, 3, 0, tzinfo=UTC)          # day of year 338


def goes_key(tag, start, prefix_hour=None):
    """A GOES-R full-disk band-13 file whose scan starts at `start`."""
    hour = prefix_hour or start
    return (f"{sg.GOES_PRODUCT}/{hour:%Y}/{hour:%j}/{hour:%H}/"
            f"OR_ABI-L1b-RadF-M6C13_{tag}_s{start:%Y%j%H%M%S}5_e20263380309513_c20263380309584.nc")


def goes_buckets(*keys_by_sat):
    out = {}
    for (bucket, key) in keys_by_sat:
        out.setdefault(bucket, []).append(key)
    return out


# --- finding the files of a slot --------------------------------------------

def test_goes_key_picks_the_scan_that_starts_nearest_the_slot():
    near = SLOT + dt.timedelta(seconds=20)
    farther = SLOT + dt.timedelta(seconds=150)
    s3 = FakeS3(goes_buckets(("noaa-goes18", goes_key("G18", farther)), ("noaa-goes18", goes_key("G18", near))))
    assert sg.goes_key(s3, "goes18", SLOT) == goes_key("G18", near)


def test_goes_key_ignores_scans_more_than_three_minutes_away_and_other_satellites():
    off = SLOT + dt.timedelta(seconds=240)
    s3 = FakeS3(goes_buckets(("noaa-goes18", goes_key("G18", off)), ("noaa-goes18", goes_key("G19", SLOT))))
    assert sg.goes_key(s3, "goes18", SLOT) is None


def test_goes_key_also_looks_in_the_previous_hour_for_a_scan_just_before_the_slot():
    just_before = dt.datetime(2026, 12, 4, 2, 59, 20, tzinfo=UTC)
    s3 = FakeS3(goes_buckets(("noaa-goes19", goes_key("G19", just_before))))
    slot = dt.datetime(2026, 12, 4, 3, 0, tzinfo=UTC)
    assert sg.goes_key(s3, "goes19", slot) == goes_key("G19", just_before)
    assert {p for _, p in s3.listed} >= {f"{sg.GOES_PRODUCT}/2026/338/03/", f"{sg.GOES_PRODUCT}/2026/338/02/"}


def test_sources_for_reports_only_what_has_been_uploaded():
    hw_keys = full_slot(SLOT)
    s3 = FakeS3({"noaa-himawari9": hw_keys, "noaa-goes18": [goes_key("G18", SLOT)]})
    found = sg.sources_for(s3, SLOT)
    assert set(found) == {"himawari9", "goes18"}
    assert found["goes18"] == [goes_key("G18", SLOT)] and len(found["himawari9"]) == 10


def test_a_partial_himawari_slot_is_not_a_source():
    s3 = FakeS3({"noaa-himawari9": full_slot(SLOT, segs=range(1, 6)), "noaa-goes18": [goes_key("G18", SLOT)]})
    assert set(sg.sources_for(s3, SLOT)) == {"goes18"}


# --- when a slot is ready to build ------------------------------------------

FULL = {"himawari9": ["h"], "goes18": ["a"], "goes19": ["b"]}


def minutes_after(n):
    return SLOT + dt.timedelta(minutes=n)


def test_a_slot_with_all_three_satellites_is_ready_at_once():
    assert sg.slot_ready(FULL, SLOT, minutes_after(15)) is True


def test_a_slot_missing_a_satellite_waits_until_it_is_old_enough():
    two = {"himawari9": ["h"], "goes18": ["a"]}
    assert sg.slot_ready(two, SLOT, minutes_after(20)) is False
    assert sg.slot_ready(two, SLOT, minutes_after(sg.PARTIAL_AFTER_MIN + 1)) is True


def test_a_single_goes_satellite_alone_is_never_ready():
    assert sg.slot_ready({"goes18": ["a"]}, SLOT, minutes_after(500)) is False
    assert sg.slot_ready({}, SLOT, minutes_after(500)) is False


def test_himawari_alone_is_ready_once_the_slot_is_old():
    only = {"himawari9": ["h"]}
    assert sg.slot_ready(only, SLOT, minutes_after(20)) is False
    assert sg.slot_ready(only, SLOT, minutes_after(sg.PARTIAL_AFTER_MIN + 1)) is True


# --- the world grid ----------------------------------------------------------

def test_the_grid_spans_the_world_in_a_whole_number_of_pixels_and_about_60_degrees():
    assert sg.W * sg.PX == pytest.approx(2 * np.pi * sg.R)
    assert sg.NORTH == pytest.approx(60.0, abs=0.1) and sg.SOUTH == -sg.NORTH


def test_row_lat_runs_north_to_south_and_is_symmetric():
    lat = sg.row_lat()
    assert lat.shape == (sg.H,) and (np.diff(lat) < 0).all()
    assert lat[0] == pytest.approx(-lat[-1]) and abs(lat[0]) < sg.NORTH


def test_window_columns_are_centred_on_the_sub_point_and_may_run_past_the_edges():
    c0, c1 = sg.window_columns(0.0)
    assert (c0 + c1) / 2 == pytest.approx(sg.W / 2, abs=2)
    assert c1 - c0 == pytest.approx(2 * sg.MAX_WINDOW / 360 * sg.W, abs=2)
    h0, h1 = sg.window_columns(sg.SATS["himawari9"]["sub"])
    g0, g1 = sg.window_columns(sg.SATS["goes18"]["sub"])
    assert h1 > sg.W and g0 < 0                       # unwrapped: the caller takes columns modulo W


def test_tiles_cover_the_world_and_overlap_by_the_seam_margin():
    ranges = sg.tile_ranges()
    assert len(ranges) == sg.TILES and ranges[0][0] == 0 and ranges[-1][1] == sg.W
    for (_, a1), (b0, _) in zip(ranges, ranges[1:]):
        assert a1 - b0 == 2 * sg.OVERLAP_PX


def test_tile_bounds_follow_the_columns():
    assert sg.tile_bounds(0, sg.W) == {"west": -180.0, "south": sg.SOUTH, "east": 180.0, "north": sg.NORTH}
    half = sg.tile_bounds(0, sg.W // 2)
    assert half["east"] == pytest.approx(0.0, abs=0.05)


# --- merging satellites ------------------------------------------------------

@pytest.fixture
def small_world(monkeypatch):
    """A 1 degree grid, 100 rows, so merge() runs on tiny arrays."""
    w, h = 360, 100
    px = 2 * np.pi * sg.R / w
    monkeypatch.setattr(sg, "W", w)
    monkeypatch.setattr(sg, "H", h)
    monkeypatch.setattr(sg, "PX", px)
    monkeypatch.setattr(sg, "YMAX", h / 2 * px)
    return w, h


def window(name, value, w=360, h=100):
    c0, c1 = sg.window_columns(sg.SATS[name]["sub"])
    return np.full((h, c1 - c0), value, dtype="float32"), c0


def lon_col(lon):
    return int((lon + 180) % 360)


def test_each_pixel_comes_from_the_satellite_with_the_smaller_angle(small_world):
    out = sg.merge({"himawari9": window("himawari9", 250.0), "goes18": window("goes18", 280.0)})
    mid = out.shape[0] // 2
    assert out[mid, lon_col(140.7)] == 250.0                 # under Himawari
    assert out[mid, lon_col(-137.2)] == 280.0                # under GOES-18
    assert out[mid, lon_col(178)] == 250.0                   # 37 deg from Himawari, 45 from GOES-18
    assert out[mid, lon_col(-178)] == 280.0                  # 41 deg from GOES-18, 41 from Himawari: the nearer wins


def test_pixels_beyond_the_maximum_angle_stay_empty(small_world):
    out = sg.merge({"himawari9": window("himawari9", 250.0)})
    mid = out.shape[0] // 2
    assert np.isnan(out[mid, lon_col(140.7 + 90)])           # 90 degrees round the globe: behind the limb
    assert out[mid, lon_col(140.7 + 70)] == 250.0            # still inside MAX_ANGLE


def test_a_missing_value_from_one_satellite_is_filled_by_another(small_world):
    h, h0 = window("himawari9", 250.0)
    g, g0 = window("goes18", 280.0)
    col = lon_col(178) - (h0 % 360)
    h[:, col % h.shape[1]] = np.nan                          # Himawari has a hole at 178E
    out = sg.merge({"himawari9": (h, h0), "goes18": (g, g0)})
    assert out[out.shape[0] // 2, lon_col(178)] == 280.0


def test_an_empty_input_gives_an_all_nan_canvas(small_world):
    out = sg.merge({})
    assert out.shape == (100, 360) and np.isnan(out).all()


# --- manifest ----------------------------------------------------------------

def test_manifest_describes_tiled_frames():
    frames = [{"t": "2026-12-04T03:00Z", "tiles": [{"image": "a.webp", "bounds": {}}]}]
    m = sg.manifest_for(frames)
    assert m["frames"] == frames and m["attribution"] == sg.ATTRIBUTION
    assert m["bounds"] == {"west": -180.0, "south": sg.SOUTH, "east": 180.0, "north": sg.NORTH}
    assert m["product"] == "global-geo-b13-ir" and m["projection"] == "web-mercator"


def test_write_manifest_goes_to_the_global_file_with_a_short_cache(tmp_path):
    seen = {}

    class Sink:
        def put(self, key, body, content_type, cache_control):
            seen.update(key=key, content_type=content_type, cache=cache_control)

    sg.write_manifest(Sink(), [])
    assert seen == {"key": "sat/global.json", "content_type": "application/json", "cache": sg.CACHE_MANIFEST}
