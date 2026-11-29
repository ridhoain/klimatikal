import json
import datetime as dt

import numpy as np

import olr_anom as oa
import olr_forecast as of
from himawari import Sink


def test_olr_is_minus_the_daily_accumulation_of_ttr():
    day = -240.0 * 86400.0                                  # 240 W m-2 upward for a day
    assert np.allclose(of.olr_from_ttr(np.array([2 * day]), np.array([day])), 240.0)
    assert np.allclose(of.olr_from_ttr(np.array([day]), None), 240.0)     # lead 0: the run starts at zero


def test_plan_uses_the_run_of_the_day_when_kept_and_the_newest_run_after():
    run = dt.date(2026, 11, 28)
    days = [dt.date(2026, 11, 26) + dt.timedelta(days=i) for i in range(17)]     # 26 Nov .. 12 Dec
    got = {t: (r, lead) for t, r, lead in of.plan(days, run)}
    assert got[dt.date(2026, 11, 26)] == (dt.date(2026, 11, 26), 0)
    assert got[dt.date(2026, 11, 28)] == (run, 0)
    assert got[dt.date(2026, 12, 12)] == (run, 14)          # step 360, the last the server has
    try:
        of.plan([dt.date(2026, 12, 13)], run)
    except ValueError:
        pass
    else:
        raise AssertionError("day 15 is past the run's last step")


def test_plan_refuses_a_day_older_than_the_oldest_kept_run():
    try:
        of.plan([dt.date(2026, 11, 20)], dt.date(2026, 11, 28))
    except ValueError:
        pass
    else:
        raise AssertionError("expected ValueError")


def test_regrid_averages_a_quarter_degree_field_onto_a_one_degree_grid():
    src_lats = np.arange(90, -90.1, -0.25)
    src_lons = np.arange(-180, 180, 0.25)
    field = np.add.outer(2.0 * np.sin(np.deg2rad(src_lats)), 0 * src_lons) + 0.0 * src_lons[None, :]
    lats = np.arange(-89.5, 90, 1.0)
    lons = np.arange(-179.5, 180, 1.0)
    got = of.regrid(field, src_lats, src_lons, lats, lons)
    assert got.shape == (180, 360)
    assert np.allclose(got[:, 7], 2.0 * np.sin(np.deg2rad(lats)), atol=0.02)


def test_regrid_keeps_a_wave_across_the_dateline():
    src_lats = np.arange(90, -90.1, -0.25)
    src_lons = np.arange(-180, 180, 0.25)
    field = np.add.outer(0 * src_lats, np.cos(np.deg2rad(src_lons)))
    lons = np.arange(-179.5, 180, 1.0)
    got = of.regrid(field, src_lats, src_lons, np.array([0.5]), lons)[0]
    assert np.allclose(got, np.cos(np.deg2rad(lons)), atol=0.01)


def test_bias_is_the_zonal_mean_offset_and_survives_missing_data():
    lats = np.arange(-29.5, 30, 1.0)
    obs = np.full((3, len(lats), 40), 230.0)
    fc = obs - 4.0 * np.cos(np.deg2rad(lats))[None, :, None]       # the model is low, most in the tropics
    fc[1, 3, :] = np.nan
    b = of.bias_by_latitude(obs, fc, lats=lats)
    assert np.allclose(b[len(lats) // 2], 4.0, atol=0.2) and np.isfinite(b).all()


def synthetic_with_forecast(n_ext=15):
    dates, lats, lons, olr, coef = oa.synthetic_record(days=215, end=dt.date(2026, 11, 20))
    ext_dates, ext = dates[-n_ext:], olr[-n_ext:]
    return dates[:-n_ext], lats, lons, olr[:-n_ext], coef, (ext_dates, ext)


def test_build_marks_the_waves_firm_when_a_long_enough_forecast_extends_the_record(tmp_path):
    dates, lats, lons, olr, coef, ext = synthetic_with_forecast(15)
    m = oa.build(dates, lats, lons, olr, Sink(str(tmp_path), True), out_days=3, coef=coef, extension=ext)
    assert m["waves"]["extended"] is True
    assert set(m["waves"]["provisional_days"].values()) == {2}


def test_build_ignores_a_forecast_that_is_too_short(tmp_path):
    dates, lats, lons, olr, coef, ext = synthetic_with_forecast(15)
    short = (ext[0][:7], ext[1][:7])
    m = oa.build(dates, lats, lons, olr, Sink(str(tmp_path), True), out_days=3, coef=coef, extension=short)
    assert m["waves"]["extended"] is False and m["waves"]["provisional_days"]["mjo"] == 20


def test_the_forecast_makes_the_newest_wave_day_closer_to_the_long_record_answer(tmp_path):
    """The reason for all this: same record, with and without 15 forecast days."""
    import olr_waves

    dates, lats, lons, olr, coef, ext = synthetic_with_forecast(15)
    full = np.concatenate([olr, ext[1]])
    all_dates = dates + ext[0]
    _, ref = oa.wave_fields(np.concatenate([full, full[-1:] * 0 + full[-1:]]) if False else full, all_dates, lats, coef)
    _, plain = oa.wave_fields(olr, dates, lats, coef)
    _, extended = oa.wave_fields(olr, dates, lats, coef, extension=ext)
    n = len(dates)
    for k in ("mjo", "kelvin", "er"):
        truth = ref[k][n - 1]
        err = lambda x: np.sqrt(np.mean((x[n - 1] - truth) ** 2)) / np.sqrt(np.mean(truth ** 2))
        assert err(extended[k]) < 0.5 * err(plain[k]), k


def test_build_publishes_the_forecast_days_marked_and_in_the_hovmoeller(tmp_path):
    dates, lats, lons, olr, coef, ext = synthetic_with_forecast(15)
    sink = Sink(str(tmp_path), True)
    m = oa.build(dates, lats, lons, olr, sink, out_days=5, coef=coef, extension=ext)
    assert len(m["days"]) == 5 + 15 and m["forecast_days"] == 15
    assert [d.get("forecast", False) for d in m["days"]] == [False] * 5 + [True] * 15
    assert m["days"][5]["date"] == (dates[-1] + dt.timedelta(days=1)).isoformat()
    assert len(m["hovmoeller"]["values"]) == 20
    for d in m["days"]:
        assert (tmp_path / "olr" / d["image"]).exists() and (tmp_path / "olr" / d["waves"]).exists()
    assert "forecast" in m["method"]
    json.dumps(m)
