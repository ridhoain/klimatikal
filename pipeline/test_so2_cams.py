"""so2_cams.py: units, the transparent-below-threshold rule, the run choice, and a whole build on a synthetic file."""
import datetime as dt
import json

import numpy as np
import pytest

import so2_cams as so2


def test_dobson_units():
    # 1 DU of SO2 is 2.858e-5 kg m-2
    assert so2.KG_M2_PER_DU * 1.0 == pytest.approx(2.858e-5)


def test_only_high_values_are_drawn():
    du = np.array([[0.0, 0.5, 0.99], [1.0, 5.0, 40.0]])
    img = so2.colourise(du)
    assert (img[0, :, 3] == 0).all()           # below 1 DU: fully transparent
    assert img[1, 0, 3] > 0 and img[1, 2, 3] > img[1, 0, 3]   # deeper and more opaque as the column grows
    assert so2.colourise(np.array([[np.nan]]))[0, 0, 3] == 0


def test_runs_are_tried_newest_first_and_only_when_ready():
    now = dt.datetime(2026, 12, 18, 11, 0, tzinfo=dt.timezone.utc)
    runs = so2.forecast_run(now)
    assert runs[0] == dt.datetime(2026, 12, 18, 0, tzinfo=dt.timezone.utc)      # 00z is ready after 10:00
    assert dt.datetime(2026, 12, 18, 12, tzinfo=dt.timezone.utc) not in runs    # 12z not yet
    late = so2.forecast_run(dt.datetime(2026, 12, 18, 23, 0, tzinfo=dt.timezone.utc))
    assert late[0] == dt.datetime(2026, 12, 18, 12, tzinfo=dt.timezone.utc)


def test_window_max_looks_one_cell_around_and_is_nan_outside():
    lat = np.arange(-13, 12.01, 0.4)
    lon = np.arange(93, 143.01, 0.4)
    du = np.zeros((len(lat), len(lon)))
    iy, ix = int(np.argmin(abs(lat + 8.1))), int(np.argmin(abs(lon - 112.92)))
    du[iy + 1, ix - 1] = 7.0                      # a neighbouring cell
    assert so2.window_max(du, lat, lon, -8.1, 112.92) == 7.0
    assert np.isnan(so2.window_max(du, lat, lon, 40.0, 112.92))


class Sink:
    def __init__(self):
        self.files = {}

    def put(self, key, body, content_type, cache_control):
        self.files[key] = body


def test_build_writes_images_points_and_manifest():
    lat = np.arange(-13, 12.01, 0.4)
    lon = np.arange(93, 143.01, 0.4)
    run = dt.datetime(2026, 12, 18, tzinfo=dt.timezone.utc)
    times = [run + dt.timedelta(hours=3 * i) for i in range(3)]
    Y, X = np.meshgrid(lat, lon, indexing="ij")
    du = np.stack([30 * np.exp(-(((X - 112.92) / 0.8) ** 2 + ((Y + 8.1) / 0.6) ** 2))] * 3)
    sink = Sink()
    mountains = [{"id": "semeru", "lat": -8.1081, "lon": 112.9222}, {"id": "far", "lat": 5.0, "lon": 100.0}]
    manifest = so2.build(times, lat, lon, du, run, mountains, sink)
    assert len(manifest["steps"]) == 3 and "so2/2026-12-18T00Z/f003.webp" in sink.files
    pts = json.loads(sink.files["so2/points.json"])["points"]
    assert pts["semeru"][0] > 20 and pts["far"][0] < 1
    assert json.loads(sink.files["so2/manifest.json"])["unit"] == "DU"


def test_read_netcdf_with_two_dimensional_valid_time(tmp_path):
    """The real CAMS file has valid_time as (forecast_reference_time, step) and the data as (time, step, lat, lon): the first
    run died on it ('MaskedArray' object has no attribute 'year'), because each row of times was an array."""
    from netCDF4 import Dataset

    lat = np.arange(12, -13.01, -0.4)
    lon = np.arange(93, 143.01, 0.4)
    path = tmp_path / "so2.nc"
    base = dt.datetime(2026, 12, 18, tzinfo=dt.timezone.utc).timestamp()
    with Dataset(path, "w") as nc:
        nc.createDimension("forecast_reference_time", 1)
        nc.createDimension("forecast_period", 3)
        nc.createDimension("latitude", len(lat))
        nc.createDimension("longitude", len(lon))
        t = nc.createVariable("valid_time", "i8", ("forecast_reference_time", "forecast_period"), fill_value=-1)
        t.units = "seconds since 1970-01-01"
        t[:] = [[base + 3 * 3600 * i for i in range(3)]]
        nc.createVariable("latitude", "f4", ("latitude",))[:] = lat
        nc.createVariable("longitude", "f4", ("longitude",))[:] = lon
        v = nc.createVariable("tcvso2", "f4", ("forecast_reference_time", "forecast_period", "latitude", "longitude"),
                              fill_value=-9999.0)
        v[:] = np.full((1, 3, len(lat), len(lon)), 2 * so2.KG_M2_PER_DU)
    run = dt.datetime(2026, 12, 18, tzinfo=dt.timezone.utc)
    times, la, lo, du = so2.read_netcdf(path, run)
    assert times[1] == run + dt.timedelta(hours=3) and la[0] < la[-1]
    assert du.shape == (3, len(lat), len(lon)) and abs(np.nanmax(du) - 2.0) < 1e-3
