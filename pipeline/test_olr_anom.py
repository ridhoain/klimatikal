import datetime as dt
import json

import numpy as np

import olr_anom as oa
from himawari import Sink

LATS = np.arange(-87.5, 90.0, 5.0)        # a coarse grid keeps the tests quick
LONS = np.arange(-177.5, 180.0, 5.0)


def true_coef():
    coef = np.zeros((2 * oa.HARMONICS + 1, len(LATS), len(LONS)))
    sl = np.sin(np.deg2rad(LATS))[:, None]
    coef[0], coef[1], coef[2], coef[3] = 240.0, -25.0 * sl, 10.0 * sl, 6.0 * sl ** 2
    return coef


def record(days=200, wavenumber=2, period=45.0, amp=22.0, noise=0.0, seed=1, end=dt.date(2026, 11, 20)):
    """Seasonal cycle + an eastward wave on the equator + noise -> (dates, olr)."""
    dates = [end - dt.timedelta(days=days - 1 - i) for i in range(days)]
    t = np.arange(days)[:, None, None]
    lat2, lon2 = LATS[None, :, None], LONS[None, None, :]
    wave = -amp * np.exp(-(lat2 / 12.0) ** 2) * np.cos(np.deg2rad(wavenumber * lon2) - 2 * np.pi * t / period)
    rng = np.random.default_rng(seed)
    olr = oa.climatology_for(dates, true_coef()) + wave + rng.normal(0, noise, (days, len(LATS), len(LONS)))
    return dates, olr


def test_window_mean_cuts_short_at_the_end():
    x = np.arange(10.0).reshape(10, 1, 1)
    m = oa._window_mean(x, 2, 2)[:, 0, 0]
    assert m[5] == 5.0                       # 3..7
    assert m[9] == np.mean([7, 8, 9])        # only the days that exist
    assert m[0] == np.mean([0, 1, 2])


def test_window_mean_ignores_missing_days():
    x = np.ones((10, 1, 1))
    x[4:6] = np.nan
    assert np.allclose(oa._window_mean(x, 2, 2)[:, 0, 0], 1.0)
    x[:] = np.nan
    assert np.isnan(oa._window_mean(x, 2, 2)).all()


def test_too_little_history_is_not_published():
    dates, olr = record(days=150)
    a = oa.anomaly(olr, dates, true_coef())
    assert np.isnan(a[: oa.BASE_DAYS - 1]).all()
    assert np.isfinite(a[oa.BASE_DAYS - 1:]).all()


def test_the_seasonal_cycle_alone_leaves_nothing_once_the_climatology_is_removed():
    dates, olr = record(amp=0.0)
    a = oa.anomaly(olr, dates, true_coef())[oa.BASE_DAYS:]
    assert np.abs(a).max() < 0.01


def test_without_a_climatology_the_seasonal_cycle_leaks():
    """Why a climatology is required: a trailing 120-day mean cannot follow a
    365-day cycle, and in the subtropics the leak is bigger than a weak MJO."""
    dates, olr = record(amp=0.0)
    a = oa.anomaly(olr)[oa.BASE_DAYS:]
    assert np.abs(a).max() > 8.0


def test_recovers_a_planted_mjo_envelope():
    dates, olr = record()
    a = oa.anomaly(olr, dates, true_coef())[-40:]
    eq = np.argmin(np.abs(LATS))
    # a 45-day, 22 W m-2 wave through a 5-day mean and a 120-day mean: nearly all of it survives
    assert 0.85 * 22.0 < np.abs(a[:, eq, :]).max() < 1.05 * 22.0
    assert np.abs(a[:, np.argmin(np.abs(LATS - 60)), :]).max() < 0.05 * 22.0   # and it stays in the tropics


def test_the_envelope_is_still_there_through_noise():
    dates, clean = record()
    _, noisy = record(noise=8.0)
    tropics = np.abs(LATS) <= 20.0              # where the envelope lives; outside it there is only noise
    want = oa.anomaly(clean, dates, true_coef())[-40:][:, tropics]
    got = oa.anomaly(noisy, dates, true_coef())[-40:][:, tropics]
    assert np.corrcoef(want.ravel(), got.ravel())[0, 1] > 0.9


def test_fast_signal_is_removed():
    dates, olr = record(wavenumber=2, period=3.0, amp=30.0)
    a = oa.anomaly(olr, dates, true_coef())[-30:]
    assert np.abs(a[:, np.argmin(np.abs(LATS)), :]).max() < 12.0        # a 3-day period is mostly smoothed away


def test_the_envelope_moves_east_in_the_hovmoeller_at_the_planted_speed():
    dates, olr = record()
    hov = oa.hovmoeller(oa.anomaly(olr, dates, true_coef())[-30:], LATS, LONS)
    assert hov.shape == (30, 360)
    lon = np.deg2rad(np.arange(-179.5, 180.0, 1.0))
    # phase of the wavenumber-2 component; the wave is -A cos(2 lon - w t), so its
    # most convective longitude is lon_min = -phase(-d) / 2 and it grows with t when eastward
    d = (hov * np.exp(-2j * lon)).sum(axis=1)
    lon_min = -np.unwrap(np.angle(-d)) / 2.0
    speed = np.degrees(np.polyfit(np.arange(30), lon_min, 1)[0])
    assert 3.4 < speed < 4.6              # 360 / 2 / 45 = 4 degrees a day, eastward


def test_hovmoeller_survives_missing_rows():
    dates, olr = record()
    anom = oa.anomaly(olr, dates, true_coef())[-10:]
    anom[3] = np.nan
    hov = oa.hovmoeller(anom, LATS, LONS)
    assert np.isnan(hov[3]).all() and np.isfinite(hov[2]).all()


def test_climatology_fit_recovers_the_cycle_streaming_over_years():
    fit = oa.ClimatologyFit()
    start = dt.date(2000, 1, 1)
    for year in range(4):                 # one file a year, as the NCEI record is laid out
        first = dt.date(start.year + year, 1, 1)
        dates = [first + dt.timedelta(days=i) for i in range((dt.date(first.year + 1, 1, 1) - first).days)]
        fit.add(dates, oa.climatology_for(dates, true_coef()))
    assert np.allclose(fit.coef(), true_coef(), atol=0.05)


def test_climatology_fit_skips_mostly_empty_days_and_fills_stray_gaps():
    fit = oa.ClimatologyFit()
    dates = [dt.date(2001, 1, 1) + dt.timedelta(days=i) for i in range(730)]
    data = oa.climatology_for(dates, true_coef())
    data[10] = np.nan                                   # a lost day
    data[20, 2, 2] = np.nan                             # a stray missing pixel
    fit.add(dates, data)
    assert fit.days == 729
    assert np.isfinite(fit.coef()).all()


def test_reader_orders_the_grid_and_masks_fill_values(tmp_path):
    """The reader's assumptions, written down as a test: (time, lat, lon), lon 0..360, lat either way."""
    from netCDF4 import Dataset

    path = tmp_path / "olr.nc"
    lat = np.array([5.0, 0.0, -5.0])                    # north first
    lon = np.array([0.0, 90.0, 180.0, 270.0])           # 0..360
    with Dataset(path, "w") as ds:
        ds.createDimension("time", 2)
        ds.createDimension("lat", 3)
        ds.createDimension("lon", 4)
        t = ds.createVariable("time", "f8", ("time",)); t.units = "days since 2026-11-01"
        t[:] = [0, 1]
        ds.createVariable("lat", "f4", ("lat",))[:] = lat
        ds.createVariable("lon", "f4", ("lon",))[:] = lon
        v = ds.createVariable("olr", "f4", ("time", "lat", "lon"), fill_value=-999.0)
        grid = np.arange(12.0).reshape(3, 4)
        v[0] = grid
        masked = np.ma.masked_array(grid + 100, mask=np.zeros((3, 4), bool))
        masked[0, 0] = np.ma.masked
        v[1] = masked
    dates, la, lo, data = oa.read_file(str(path))
    assert dates == [dt.date(2026, 11, 1), dt.date(2026, 11, 2)]
    assert list(la) == [-5.0, 0.0, 5.0] and list(lo) == [-180.0, -90.0, 0.0, 90.0]
    assert data[0, 0, 2] == 8.0                         # (lat -5, lon 0): third row of the file, first column
    assert data[0, 2, 0] == 2.0                         # (lat 5, lon -180) was the file's 180 column
    assert np.isnan(data[1, 2, 2])                      # the masked (lat 5, lon 0) cell
    days, *_ = oa.read_olr([str(path)])
    assert len(days) == 2


def test_colour_map_is_clear_at_zero_and_blue_for_convection():
    img = oa.colourise(np.array([[0.0, -40.0, 40.0, np.nan]]))
    assert img[0, 0, 3] == 0                                    # nothing going on: the map shows through
    assert img[0, 1, 2] > img[0, 1, 0] and img[0, 1, 3] > 200   # enhanced convection: blue
    assert img[0, 2, 0] > img[0, 2, 2] and img[0, 2, 3] > 200   # suppressed: brown
    assert img[0, 3, 3] == 0                                    # no data


def test_image_grid_is_mercator_and_symmetric():
    lat, lon = oa.image_grid()
    assert abs(lat[0] + lat[-1]) < 1e-6 and lat[0] < oa.NORTH and lat[-1] > oa.SOUTH
    gaps = -np.diff(lat)
    assert gaps[0] < gaps[len(gaps) // 2]                       # Mercator rows cover fewer degrees of latitude towards the poles
    assert len(lon) == oa.WIDTH


def test_interp_ring_is_periodic_and_exact_on_nodes():
    lats = np.arange(-89.5, 90.0, 1.0)
    lons = np.arange(-179.5, 180.0, 1.0)
    f = np.add.outer(lats, 0 * lons) + 0.01 * lons[None, :]
    got = oa._interp_ring(f, lats, lons, np.array([10.5]), np.array([179.5, -179.5, 0.5]))
    assert np.allclose(got[0], [10.5 + 1.795, 10.5 - 1.795, 10.5 + 0.005])
    wrap = oa._interp_ring(f, lats, lons, np.array([10.5]), np.array([180.0]))[0, 0]
    assert abs(wrap - 10.5) < 1.9                               # between the last and first column it wraps, not extrapolates


def test_build_writes_files_and_a_serialisable_manifest(tmp_path):
    dates, lats, lons, olr, coef = oa.synthetic_record(days=200, end=dt.date(2026, 11, 20))
    sink = Sink(str(tmp_path), True)
    m = oa.build(dates, lats, lons, olr, sink, out_days=10, coef=coef)
    assert len(m["days"]) == 10 and m["days"][-1]["date"] == "2026-11-20"
    for d in m["days"]:
        assert (tmp_path / "olr" / d["image"]).stat().st_size > 1000
    assert len(m["hovmoeller"]["values"]) == 10 and len(m["hovmoeller"]["values"][0]) == 360
    assert m["colormap"][0][0] == -60.0 and m["ticks"][0] == -60 and m["climatology"] is True
    json.dumps(m)                                               # no NaN leaks into the JSON
    again = oa.build(dates, lats, lons, olr, sink, out_days=10, coef=coef)
    assert [d["image"] for d in again["days"]] == [d["image"] for d in m["days"]]


def test_the_manifest_says_when_there_was_no_climatology(tmp_path):
    dates, lats, lons, olr, _ = oa.synthetic_record(days=200, end=dt.date(2026, 11, 20))
    m = oa.build(dates, lats, lons, olr, Sink(str(tmp_path), True), out_days=3, coef=None)
    assert m["climatology"] is False and "NO seasonal climatology" in m["method"]


def test_a_record_that_is_too_short_stops_with_a_reason(tmp_path):
    dates, lats, lons, olr, coef = oa.synthetic_record(days=60)
    try:
        oa.build(dates, lats, lons, olr, Sink(str(tmp_path), True), coef=coef)
    except SystemExit as err:
        assert "history" in str(err)
    else:
        raise AssertionError("expected SystemExit")


def test_build_publishes_wave_isolines_with_signs_and_provisional_days(tmp_path):
    dates, lats, lons, olr, coef = oa.synthetic_record(days=200, end=dt.date(2026, 11, 20))
    sink = Sink(str(tmp_path), True)
    m = oa.build(dates, lats, lons, olr, sink, out_days=5, coef=coef)
    assert m["waves"]["order"] == ["mjo", "kelvin", "er", "mrg"] and m["waves"]["extended"] is False
    json.dumps(m)
    day = json.loads((tmp_path / "olr" / m["days"][0]["waves"]).read_text())
    mjo = day["waves"]["mjo"]["lines"]
    assert mjo and {l["v"] < 0 for l in mjo} == {True, False}      # the planted MJO has both a wet and a dry side
    assert all(len(l["c"]) >= oa.MIN_LINE_POINTS and abs(l["v"]) % 4 == 0 for l in mjo)


def test_a_record_shorter_than_the_wave_filters_need_still_publishes_the_anomaly(tmp_path):
    dates, lats, lons, olr, coef = oa.synthetic_record(days=150, end=dt.date(2026, 11, 20))
    m = oa.build(dates, lats, lons, olr, Sink(str(tmp_path), True), out_days=3, coef=coef)
    assert m["waves"] is None and "waves" not in m["days"][0]


def test_wave_hovmoeller_shapes_and_the_antisymmetric_wave_uses_the_north_only():
    lats = np.arange(-30.0, 31.0, 5.0)
    lons = np.arange(0.0, 360.0, 5.0)
    f = np.zeros((4, len(lats), len(lons)))
    f[:, lats > 0, :] = 3.0
    f[:, lats < 0, :] = -3.0                      # antisymmetric about the equator
    out = oa.wave_hovmoeller({"mrg": f, "kelvin": f}, lats, lons, {"mrg": "anti", "kelvin": "sym"})
    assert out["mrg"].shape == (4, 180) and out["kelvin"].shape == (4, 180)
    assert (out["mrg"] > 2.0).all() and (out["mrg"] < 3.0).all()   # the northern half (the equator row is 0): not the zero a symmetric band gives
    assert abs(out["kelvin"]).max() < 1.0


def test_wave_hovmoeller_for_a_band_north_of_the_equator_keeps_the_antisymmetric_wave_as_it_is():
    lats = np.arange(-30.0, 31.0, 5.0)
    lons = np.arange(0.0, 360.0, 5.0)
    f = np.zeros((2, len(lats), len(lons)))
    f[:, lats > 0, :] = 3.0
    f[:, lats < 0, :] = -3.0
    north = oa.wave_hovmoeller({"mrg": f}, lats, lons, {"mrg": "anti"}, (5.0, 15.0))["mrg"]
    south = oa.wave_hovmoeller({"mrg": f}, lats, lons, {"mrg": "anti"}, (-15.0, -5.0))["mrg"]
    assert np.allclose(north, 3.0) and np.allclose(south, -3.0)     # opposite signs, neither cancelled nor dropped


def test_build_publishes_a_file_for_each_extra_band_and_lists_all_of_them(tmp_path):
    dates, lats, lons, olr, coef = oa.synthetic_record(days=260, end=dt.date(2026, 11, 20))
    sink = Sink(str(tmp_path), True)
    m = oa.build(dates, lats, lons, olr, sink, out_days=10, coef=coef)
    ids = [b["id"] for b in m["hov_bands"]]
    assert ids == list(oa.HOV_BANDS) and m["hov_default"] in ids
    for b in m["hov_bands"]:
        assert ("file" in b) == (b["id"] != m["hov_default"])
        if "file" in b:
            d = json.loads((tmp_path / "olr" / b["file"]).read_text())
            assert d["lat_band"] == b["lat_band"] and len(d["values"]) == 10 and len(d["values"][0]) == 360
            if m["waves"]:
                assert set(d["waves"]["values"]) == set(m["waves"]["order"])
    assert tuple(m["hovmoeller"]["lat_band"]) == oa.HOV_BANDS[m["hov_default"]]["lat"]


def test_the_waves_only_image_is_published_for_each_day_and_fades_out_at_30_degrees(tmp_path):
    dates, lats, lons, olr, coef = oa.synthetic_record(days=260, end=dt.date(2026, 11, 20))
    sink = Sink(str(tmp_path), True)
    m = oa.build(dates, lats, lons, olr, sink, out_days=5, coef=coef)
    for d in m["days"]:
        assert (tmp_path / "olr" / d["wimage"]).stat().st_size > 500
    f = oa.wave_edge_fade(np.array([0.0, 15.0, 22.5, 30.0, 40.0, -22.5]))
    assert f[0] == f[1] == 1.0 and abs(f[2] - 0.5) < 1e-9 and f[3] == f[4] == 0.0 and f[5] == f[2]


def test_edge_fade_is_full_inside_30_and_dies_smoothly_at_the_image_edge():
    f = oa.edge_fade(np.array([0.0, 20.0, 30.0, 37.5, 44.9, 45.0, -37.5, -45.0]))
    assert f[0] == f[1] == f[2] == 1.0
    assert 0.0 < f[3] < 1.0 and abs(f[3] - 0.5) < 1e-9          # halfway: smoothstep gives one half
    assert f[4] < 0.01 and f[5] == 0.0 and f[7] == 0.0
    assert f[6] == f[3]                                          # same in the south
    assert np.all(np.diff(oa.edge_fade(np.linspace(30, 45, 50))) <= 0)   # never rises poleward


def _synthetic_chi(dates):
    import chi_wind as cw

    t = np.arange(len(dates))[:, None, None]
    lam = np.deg2rad(cw.LONS)[None, None, :]
    return 2.0 * np.cos(2 * lam - 2 * np.pi * t / 45.0) * np.exp(-(cw.LATS[None, :, None] / 15.0) ** 2)


def test_build_adds_a_divergent_wind_picture_to_each_day_when_a_chi_record_is_given(tmp_path):
    dates, lats, lons, olr, coef = oa.synthetic_record(260)
    chi = _synthetic_chi(dates)
    sink = Sink(str(tmp_path), True)
    manifest = oa.build(dates, lats, lons, olr, sink, 60, coef, None, (dates, chi, None))
    with_chi = [d for d in manifest["days"] if "chi" in d]
    assert len(with_chi) == len(manifest["days"]) == 60
    assert manifest["chi"]["unit"] == "m s-1" and manifest["chi"]["level_hpa"] == 200
    assert (tmp_path / "olr" / with_chi[0]["chi"]).exists()


def test_the_olr_monitor_still_publishes_when_the_chi_record_is_unusable(tmp_path):
    dates, lats, lons, olr, coef = oa.synthetic_record(260)
    sink = Sink(str(tmp_path), True)
    bad = (dates, np.full((len(dates), 3, 3), np.nan), None)               # not the archive grid
    manifest = oa.build(dates, lats, lons, olr, sink, 60, coef, None, bad)
    assert manifest["chi"] is None and len(manifest["days"]) == 60 and not any("chi" in d for d in manifest["days"])
    assert oa.build(dates, lats, lons, olr, sink, 60, coef)["chi"] is None   # and without any chi at all
