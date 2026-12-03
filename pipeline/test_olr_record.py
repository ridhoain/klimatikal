import datetime as dt

import numpy as np

import olr_anom as oa
import olr_record as rec
from himawari import Sink

D0 = dt.date(2026, 3, 1)


def test_daily_olr_is_minus_the_hourly_accumulations_summed_over_24_stamps():
    stamps = [dt.datetime(2026, 3, 1) + dt.timedelta(hours=h) for h in range(48)]
    ttr = np.full((48, 2, 3), -240.0 * 3600.0)                        # 240 W m-2 up, as J m-2 per hour
    dates, olr = rec.daily_from_hourly(stamps, ttr)
    assert dates == [dt.date(2026, 3, 1), dt.date(2026, 3, 2)] and np.allclose(olr, 240.0)
    dates, _ = rec.daily_from_hourly(stamps[:40], ttr[:40])             # a day without all 24 stamps is dropped
    assert dates == [dt.date(2026, 3, 1)]


def era5_layout_file(path, ndays=2):
    """A file shaped like the CDS NetCDF (as far as I know it): valid_time in seconds, latitude north first,
    longitude 0..359, ttr hourly. A cell's value encodes where it is, to check the reordering."""
    from netCDF4 import Dataset

    lat = np.arange(90.0, -90.1, -1.0)
    lon = np.arange(0.0, 360.0, 1.0)
    with Dataset(path, "w") as ds:
        ds.createDimension("valid_time", 24 * ndays)
        ds.createDimension("latitude", len(lat))
        ds.createDimension("longitude", len(lon))
        t = ds.createVariable("valid_time", "i8", ("valid_time",)); t.units = "seconds since 1970-01-01"
        t[:] = (dt.datetime(2026, 3, 1) - dt.datetime(1970, 1, 1)).total_seconds() + 3600 * np.arange(24 * ndays)
        ds.createVariable("latitude", "f4", ("latitude",))[:] = lat
        ds.createVariable("longitude", "f4", ("longitude",))[:] = lon
        v = ds.createVariable("ttr", "f4", ("valid_time", "latitude", "longitude"))
        olr = 200.0 + lat[:, None] * 0.5 + 0.1 * ((lon[None, :] + 180) % 360 - 180)
        v[:] = (-olr * 3600.0)[None].repeat(24 * ndays, axis=0)
    return lat, lon


def test_reads_an_era5_style_file_onto_the_archive_grid(tmp_path):
    era5_layout_file(tmp_path / "e.nc")
    dates, olr = rec.read_era5_file(str(tmp_path / "e.nc"))
    assert dates == [D0, D0 + dt.timedelta(days=1)] and olr.shape == (2, 181, 360)
    # (lat -90, lon -180) is the first cell: 200 - 45 - 18
    assert np.isclose(olr[0, 0, 0], 200.0 - 45.0 - 18.0, atol=0.01)
    assert np.isclose(olr[0, 90, 180], 200.0, atol=0.01)              # (0, 0)


def test_a_grid_that_is_not_one_degree_is_refused():
    try:
        rec.to_archive_grid(np.zeros((10, 20)), np.linspace(-90, 90, 10), np.linspace(0, 340, 20))
    except SystemExit as e:
        assert "1 degree" in str(e)
    else:
        raise AssertionError("expected SystemExit")


def test_year_files_are_what_the_climatology_reader_reads(tmp_path):
    dates = [D0 + dt.timedelta(days=i) for i in range(3)]
    olr = np.random.default_rng(0).normal(240, 5, (3, 181, 360))
    rec.write_year_file(str(tmp_path / "olr-2026.nc"), dates, olr)
    d2, la, lo, data = oa.read_file(str(tmp_path / "olr-2026.nc"))
    assert d2 == dates and la[0] == -90 and lo[0] == -180 and np.allclose(data, olr, atol=1e-3)


def test_short_holes_are_interpolated_and_long_ones_are_not():
    dates = [D0 + dt.timedelta(days=i) for i in (0, 1, 4, 5, 12)]
    olr = np.array([0.0, 1.0, 4.0, 5.0, 12.0])[:, None, None] * np.ones((1, 2, 2))
    full, out, filled = rec.fill_gaps(dates, olr)
    assert [d.day - 1 for d in filled] == [2, 3]                       # the 2-day hole
    assert np.allclose(out[2, 0, 0], 2.0) and np.allclose(out[3, 0, 0], 3.0)
    assert np.isnan(out[7:12]).all()                                   # the 6-day hole stays empty


def put_fields(sink, n, end, field):
    days = [end - dt.timedelta(days=n - 1 - i) for i in range(n)]
    for i, d in enumerate(days):
        rec.put_day(sink, d, field(i))
    rec.write_index(sink, days)
    return days


def test_archive_round_trip_and_update_adds_only_the_missing_days(tmp_path):
    sink = Sink(str(tmp_path), True)
    days = put_fields(sink, 5, dt.date(2026, 11, 20), lambda i: np.full((181, 360), 240.0 + i))
    assert rec.read_index(sink) == days
    added = rec.update(sink, None, dt.date(2026, 11, 24), tmp_path,
                       fetch=lambda d: np.full((181, 360), 250.0))
    assert added == [dt.date(2026, 11, 21), dt.date(2026, 11, 22), dt.date(2026, 11, 23)]
    assert rec.update(sink, None, dt.date(2026, 11, 24), tmp_path, fetch=lambda d: None) == []   # nothing more to do
    got_dates, lats, lons, olr = rec.load(sink, 100)
    assert got_dates[-1] == dt.date(2026, 11, 23) and olr.shape == (8, 181, 360)
    assert abs(olr[0, 0, 0] - 240.0) < 0.2 and abs(olr[-1, 0, 0] - 250.0) < 0.2
    assert lats[0] == -90 and lons[0] == -180


def test_a_long_hole_in_the_archive_cuts_the_record_to_the_days_after_it(tmp_path):
    sink = Sink(str(tmp_path), True)
    days = [dt.date(2026, 11, 1) + dt.timedelta(days=i) for i in (0, 1, 2, 10, 11, 12)]
    for d in days:
        rec.put_day(sink, d, np.full((181, 360), 240.0))
    rec.write_index(sink, days)
    got, *_ = rec.load(sink, 100)
    assert got[0] == dt.date(2026, 11, 11) and got[-1] == dt.date(2026, 11, 13)


def test_the_archive_feeds_the_monitor_end_to_end(tmp_path):
    """A planted eastward envelope kept as an archive, read back and built: waves and images come out."""
    sink = Sink(str(tmp_path), True)
    lat2 = rec.LATS[:, None]
    lon = np.deg2rad(rec.LONS)[None, :]
    end = dt.date(2026, 11, 20)
    put_fields(sink, 230, end, lambda i: 240.0 - 22 * np.exp(-(lat2 / 12.0) ** 2) * np.cos(2 * lon - 2 * np.pi * i / 45.0))
    dates, lats, lons, olr = rec.load(sink, 230)
    m = oa.build(dates, lats, lons, olr, sink, out_days=3, coef=None)
    assert m["days"][-1]["date"] == end.isoformat() and m["waves"] is not None
    day = sink.read_json("olr/" + m["days"][0]["waves"])
    assert day["waves"]["mjo"]["lines"]


def test_seed_sends_few_large_requests_and_stores_each_day_once(tmp_path, monkeypatch):
    calls = []

    def fake_months(client, y, ms, workdir):
        calls.append((y, ms))
        days = []
        for m in ms:
            n = 28 if m == 2 else 30
            days += [dt.date(y, m, 1) + dt.timedelta(days=i) for i in range(n)]
        return days, np.full((len(days), 181, 360), 240.0)

    monkeypatch.setattr(rec, "era5_months", fake_months)
    sink = Sink(str(tmp_path), True)
    n = rec.seed(sink, lambda: object(), dt.date(2026, 1, 20), dt.date(2026, 3, 5), tmp_path)
    got = rec.read_index(sink)
    assert calls == [(2026, [1, 2, 3])]
    assert n == len(got) == 11 + 28 + 5 and got[0] == dt.date(2026, 1, 20) and got[-1] == dt.date(2026, 3, 5)
    assert rec.seed(sink, lambda: object(), dt.date(2026, 1, 20), dt.date(2026, 3, 5), tmp_path) == 0


def test_chunks_split_at_year_and_six_months():
    assert rec.chunks(dt.date(2025, 12, 5), dt.date(2026, 11, 20)) == [(2025, [12]), (2026, [1, 2, 3, 4, 5, 6]), (2026, [7, 8, 9, 10, 11])]


def test_push_copies_new_day_files_and_the_index_last(tmp_path):
    src, dst = tmp_path / "src", tmp_path / "dst"
    a, b = Sink(str(src), True), Sink(str(dst), True)
    for d in range(1, 4):
        rec.put_day(a, dt.date(2026, 1, d), np.full((181, 360), 240.0))
    rec.write_index(a, [dt.date(2026, 1, d) for d in range(1, 4)])
    assert rec.push(b, src) == 3
    assert rec.read_index(b) == [dt.date(2026, 1, d) for d in range(1, 4)]
    assert rec.push(b, src) == 0
