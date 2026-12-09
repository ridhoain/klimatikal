import datetime as dt

import numpy as np
import pytest

import afternoon_bias as ab


def test_the_table_is_reproduced_at_its_own_hours():
    for hour, k in ab.BIAS_TABLE_K:
        assert ab.bias_at_local_hour(hour) == pytest.approx(k)


def test_it_is_periodic_and_peaks_in_the_afternoon():
    assert ab.bias_at_local_hour(13.3 + 24) == pytest.approx(ab.bias_at_local_hour(13.3))
    hours = np.arange(0, 24, 0.25)
    b = ab.bias_at_local_hour(hours)
    assert 12.0 < hours[np.argmax(b)] < 14.5
    assert b.max() == pytest.approx(1.7, abs=0.05)
    assert ab.bias_at_local_hour(4.0) == pytest.approx(0.0)       # night: nothing added


def test_correction_follows_local_solar_time_not_utc():
    t = dt.datetime(2026, 1, 1, 6, tzinfo=dt.timezone.utc)         # 06 UTC
    west = ab.correction_k(t, -2.0, 105.0, 1.0)                    # solar 13.0 h
    east = ab.correction_k(t, -2.0, 135.0, 1.0)                    # solar 15.0 h
    assert west > 1.5 and east < west


def test_sea_and_places_outside_the_station_region_get_nothing():
    t = dt.datetime(2026, 1, 1, 6, tzinfo=dt.timezone.utc)
    assert ab.correction_k(t, -2.0, 110.0, 0.0) == 0.0             # open sea
    assert ab.correction_k(t, 52.0, 10.0, 1.0) == 0.0              # Europe
    assert ab.correction_k(t, -2.0, 110.0, 0.5) == pytest.approx(0.5 * ab.correction_k(t, -2.0, 110.0, 1.0))
    # the edge falls away smoothly
    inside, taper, outside = (ab.correction_k(t, -2.0, lon, 1.0) for lon in (94.0, 93.0, 80.0))
    assert outside == 0.0 and taper < inside <= 1.7


def test_apply_changes_only_the_air_temperature():
    f = {"2t": np.full((2, 3), 30.0), "2d": np.full((2, 3), 22.0), "lsm": np.ones((2, 3)), "10u": np.ones((2, 3))}
    lat, lon = np.full((2, 1), -6.0), np.full((1, 3), 110.0)
    out = ab.apply(f, dt.datetime(2026, 1, 1, 6, tzinfo=dt.timezone.utc), lat, lon)
    assert (out["2t"] > 31.0).all() and (f["2t"] == 30.0).all()      # a copy
    assert out["2d"] is f["2d"] and out["10u"] is f["10u"]


def test_manifest_entry_names_the_version_and_the_table():
    m = ab.manifest_entry()
    assert m["version"] == ab.AFTERNOON_BIAS_VERSION and m["table_k"][2] == [13.3, 1.7]
