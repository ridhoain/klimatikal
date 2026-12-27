import datetime as dt

import numpy as np

import chi_wind as cw
from himawari import Sink

LATS, LONS = cw.LATS, cw.LONS


def known_chi(amp=3.0e6):
    """A smooth chi like an MJO's (zonal wavenumber 1, tropical lobes) and the wind it makes, built from
    the exact gradient so the test does not depend on the solver's own differences."""
    phi = np.deg2rad(LATS)[:, None]
    lam = np.deg2rad(LONS)[None, :]
    chi = amp * np.cos(phi) ** 2 * np.cos(lam - 1.0) * np.sin(phi + 0.1)
    dchi_dphi = amp * np.cos(lam - 1.0) * (-2 * np.cos(phi) * np.sin(phi) * np.sin(phi + 0.1) + np.cos(phi) ** 2 * np.cos(phi + 0.1))
    dchi_dlam = -amp * np.cos(phi) ** 2 * np.sin(lam - 1.0) * np.sin(phi + 0.1)
    with np.errstate(divide="ignore", invalid="ignore"):
        u = dchi_dlam / (cw.A * np.cos(phi))
    u[0], u[-1] = 0.0, 0.0
    return chi, u, dchi_dphi / cw.A


def test_the_legendre_functions_are_orthonormal_on_the_grid():
    tables, w = cw._legendre(tuple(np.round(LATS, 6)), 20)
    for m in (0, 1, 5):
        gram = (tables[m] * w) @ tables[m].T
        assert np.allclose(gram, np.eye(gram.shape[0]), atol=2e-3), m


def test_chi_is_recovered_from_the_wind_it_made():
    chi, u, v = known_chi()
    got = cw.velocity_potential(u, v)
    m = np.abs(LATS) <= 40
    a = (chi - chi.mean())[m] / cw.UNIT
    b = (got - got.mean())[m]
    assert np.corrcoef(a.ravel(), b.ravel())[0, 1] > 0.9999
    assert 0.99 < b.std() / a.std() < 1.01


def test_the_sign_is_that_divergent_air_has_the_smaller_chi():
    # air spreading out from lon 0 on the equator: u > 0 east of it, u < 0 west of it
    phi = np.deg2rad(LATS)[:, None]
    lam = np.deg2rad(LONS)[None, :]
    u = 5.0 * np.sin(lam) * np.cos(phi) ** 2 + 0 * phi
    chi = cw.velocity_potential(u, np.zeros_like(u))
    eq = int(np.argmin(np.abs(LATS)))
    assert chi[eq, 180] < chi[eq, 0]            # the outflow centre (lon 0, index 180) is the minimum


def test_the_divergent_wind_of_chi_is_its_gradient_and_fades_out_of_the_tropics():
    chi, u, v = known_chi()
    uu, vv = cw.divergent_wind(chi / cw.UNIT, LATS, LONS)
    eq = np.abs(LATS) <= 15
    assert np.allclose(uu[eq][:, 5:-5], u[eq][:, 5:-5], atol=0.05) and np.allclose(vv[eq], v[eq], atol=0.05)
    assert np.all(uu[np.abs(LATS) >= 30] == 0) and np.all(vv[np.abs(LATS) >= 30] == 0)
    mid = int(np.argmin(np.abs(LATS - 25)))
    assert np.abs(uu[mid]).max() < np.abs(u[mid]).max()


def test_the_wind_picture_is_north_up_and_round_trips_within_a_step():
    u = np.zeros((len(LATS), len(LONS)))
    v = np.zeros_like(u)
    u[LATS == 10.0, :] = 3.0                         # a westerly band at 10N
    v[:, 100] = -2.0
    uu, vv = cw.decode_wind_png(cw.wind_png(u, v))
    step = 2 * cw.WIND_RANGE / 255
    assert np.abs(uu - u).max() <= step and np.abs(vv - v).max() <= step
    from PIL import Image
    import io
    img = np.asarray(Image.open(io.BytesIO(cw.wind_png(u, v))).convert("RGBA"))
    assert img.shape == (len(LATS), len(LONS), 4) and img[..., 3].min() == 255
    assert img[90 - 10, 5, 0] == round((3.0 / cw.WIND_RANGE + 1) / 2 * 255) and img[0, 5, 0] == 128      # 10N is row 80 from the north; zero is 128


def test_the_archive_round_trips_and_a_short_hole_is_filled():
    sink = Sink("/nonexistent", True) if False else None
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        sink = Sink(d, True)
        days = [dt.date(2026, 3, 1) + dt.timedelta(days=i) for i in range(10)]
        for i, day in enumerate(days):
            if i in (4, 5):
                continue
            cw.put_day(sink, day, np.full((len(LATS), len(LONS)), float(i)))
        cw.write_index(sink, [x for i, x in enumerate(days) if i not in (4, 5)])
        got = cw.load(sink, 10)
        assert got is not None
        dates, chi = got
        assert dates == days and np.allclose(chi[:, 0, 0], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], atol=0.01)
        assert cw.load(Sink(tempfile.mkdtemp(), True), 5) is None


def test_update_adds_the_missing_days_up_to_yesterday():
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        sink = Sink(d, True)
        cw.put_day(sink, dt.date(2026, 6, 1), np.zeros((len(LATS), len(LONS))))
        cw.write_index(sink, [dt.date(2026, 6, 1)])
        added = cw.update(sink, None, dt.date(2026, 6, 5), None, fetch=lambda day: np.full((len(LATS), len(LONS)), float(day.day)))
        assert added == [dt.date(2026, 6, d) for d in (2, 3, 4)]
        assert cw.read_index(sink)[-1] == dt.date(2026, 6, 4)


def planted_mjo(days=240, lat_amp=15.0, speed_deg=5.0, period=45.0):
    t = np.arange(days)[:, None, None]
    lam = np.deg2rad(LONS)[None, None, :]
    return 2.0 * np.cos(2 * lam - 2 * np.pi * t / period) * np.exp(-(LATS[None, :, None] / lat_amp) ** 2)


def test_the_mjo_band_keeps_a_planted_eastward_45_day_wave_and_drops_slow_drift():
    chi = planted_mjo() + 0.02 * np.arange(240)[:, None, None]          # plus a slow trend
    dates = [dt.date(2026, 1, 1) + dt.timedelta(days=i) for i in range(240)]
    out = cw.mjo_chi(dates, chi, None, keep_extension=False)
    band = np.abs(LATS) <= 30
    truth = planted_mjo()[:, band, :]
    mid = slice(60, 180)
    assert np.corrcoef(out[mid].ravel(), truth[mid].ravel())[0, 1] > 0.98


def test_build_winds_writes_one_picture_per_wanted_day_and_the_wind_blows_out_of_the_minimum():
    import tempfile
    chi = planted_mjo()
    dates = [dt.date(2026, 1, 1) + dt.timedelta(days=i) for i in range(240)]
    want = [dates[200], dates[220], dates[239], dt.date(2027, 1, 1)]       # the last one is outside the record
    with tempfile.TemporaryDirectory() as d:
        sink = Sink(d, True)
        files, block = cw.build_winds(dates, chi, sink, want)
        assert sorted(files) == [dates[i].isoformat() for i in (200, 220, 239)]
        assert block["unit"] == "m s-1" and 0.1 < block["typical_ms"] < 6 and block["forecast_days"] == 0
        again, _ = cw.build_winds(dates, chi, sink, want)
        assert again == files                                           # named by content: a rebuild changes nothing
        u, v = cw.decode_wind_png(sink.read_bytes("olr/" + files[dates[239].isoformat()]))
        eq = int(np.argmin(np.abs(LATS)))
        mjo = cw.mjo_chi(dates, chi)[239]
        chi_eq = mjo[int(np.where(LATS[np.abs(LATS) <= 30] == 0)[0][0])]
        lo_min = int(np.argmin(chi_eq))                                  # the chi minimum is the outflow centre
        assert u[eq, (lo_min + 20) % 360] > 0 > u[eq, (lo_min - 20) % 360]


def test_a_record_too_short_for_the_filter_publishes_nothing():
    import tempfile
    dates = [dt.date(2026, 1, 1) + dt.timedelta(days=i) for i in range(100)]
    with tempfile.TemporaryDirectory() as d:
        assert cw.build_winds(dates, planted_mjo(100), Sink(d, True), dates[-5:]) == ({}, None)


def test_forecast_days_extend_the_wind_pictures_and_a_short_forecast_is_ignored():
    import tempfile
    chi = planted_mjo(255)
    dates = [dt.date(2026, 1, 1) + dt.timedelta(days=i) for i in range(240)]
    fdates = [dates[-1] + dt.timedelta(days=i + 1) for i in range(15)]
    with tempfile.TemporaryDirectory() as d:
        sink = Sink(d, True)
        files, block = cw.build_winds(dates, chi[:240], sink, fdates[:3], extension=(fdates, chi[240:]))
        assert sorted(files) == [x.isoformat() for x in fdates[:3]] and block["forecast_days"] == 15
        short, _ = cw.build_winds(dates, chi[:240], sink, fdates[:3], extension=(fdates[:5], chi[240:245]))
        assert short == {}                                               # five forecast days do not help: not used


def test_update_leaves_a_hole_when_the_server_no_longer_has_a_run():
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        sink = Sink(d, True)
        cw.put_day(sink, dt.date(2026, 6, 1), np.zeros((len(LATS), len(LONS))))
        cw.write_index(sink, [dt.date(2026, 6, 1)])

        def fetch(day):
            if day.day == 3:
                raise OSError("404")
            return np.full((len(LATS), len(LONS)), float(day.day))

        added = cw.update(sink, None, dt.date(2026, 6, 5), None, fetch=fetch)
        assert added == [dt.date(2026, 6, 2), dt.date(2026, 6, 4)]


def test_extension_skips_an_overlap_day_whose_run_is_gone(monkeypatch, tmp_path):
    run = dt.date(2026, 12, 26)
    monkeypatch.setattr(cw.olr_forecast, "newest_run", lambda client: run)
    gone = dt.date(2026, 12, 23)

    def fake_fetch(client, r, lead, workdir):
        if r + dt.timedelta(days=lead) == gone:
            raise RuntimeError("404 Not Found")
        return np.full((len(LATS), len(LONS)), 1.0)

    monkeypatch.setattr(cw, "fetch_day", fake_fetch)
    tail = [dt.date(2026, 12, 23), dt.date(2026, 12, 24), dt.date(2026, 12, 25)]
    observed = np.full((3, len(LATS), len(LONS)), 3.0)
    want, ext, bias = cw.extension(None, dt.date(2026, 12, 25), tmp_path, observed, tail, days=2)
    assert len(want) == 2 and ext.shape[0] == 2
    assert bias is not None and np.allclose(bias, 2.0)          # observed 3 minus forecast 1, from the two days left
