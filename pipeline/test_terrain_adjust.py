"""Tests for terrain_adjust.py. Expectations are physical: a higher place is cooler,
no height difference means no change, the dewpoint never passes the air temperature."""
import datetime as dt

import numpy as np
import pytest

import terrain_adjust as ta
import thermal

UTC = dt.timezone.utc
START, END = dt.datetime(2026, 12, 9, 3, tzinfo=UTC), dt.datetime(2026, 12, 9, 6, tzinfo=UTC)   # 10:00-13:00 WIB, Java


def cell(t=27.0, td=21.0, u=1.5, v=0.5):
    return {k: np.array([[val]]) for k, val in (("2t", t), ("2d", td), ("10u", u), ("10v", v))}


def flux(ssrd=700.0):
    return {"ssrd": np.array([[ssrd]]), "ssr": np.array([[ssrd * 0.85]]),
            "strd": np.array([[420.0]]), "str": np.array([[-70.0]])}


LAT, LON = np.array([[-7.2]]), np.array([[109.9]])      # Dieng side of Central Java


def run(dz, **kw):
    return ta.adjusted_utci(cell(**kw), flux(), START, END, np.array([[dz]]), LAT, LON)


def test_height_difference_is_terrain_minus_model_and_is_clamped():
    assert ta.height_difference(1800.0, 900.0) == 900.0
    assert ta.height_difference(100.0, 400.0) == -300.0
    assert ta.height_difference(4000.0, 0.0) == ta.MAX_DZ_M
    assert ta.height_difference(0.0, 4000.0) == -ta.MAX_DZ_M


def test_no_height_difference_leaves_everything_unchanged():
    r = run(0.0)
    assert r["t_adj"] == pytest.approx(r["t"])
    assert r["utci_sun_adj"] == pytest.approx(r["utci_sun"])
    assert r["utci_shade_adj"] == pytest.approx(r["utci_shade"])


def test_raw_values_match_the_pipeline_function():
    sun, shade = thermal.utci_sun_shade(cell(), flux(), START, END, LAT, LON)
    r = run(500.0)
    assert r["utci_sun"] == pytest.approx(sun)
    assert r["utci_shade"] == pytest.approx(shade)


def test_a_higher_place_is_cooler_by_the_lapse_rate():
    assert run(1000.0)["t_adj"][0, 0] == pytest.approx(27.0 - ta.LAPSE_T)
    assert run(-200.0)["t_adj"][0, 0] == pytest.approx(27.0 + 0.2 * ta.LAPSE_T)


def test_utci_falls_with_height_and_rises_below_the_cell_height():
    base = run(0.0)
    up, down = run(800.0), run(-300.0)
    assert up["utci_shade_adj"] < base["utci_shade"] and up["utci_sun_adj"] < base["utci_sun"]
    assert down["utci_shade_adj"] > base["utci_shade"]


def test_utci_shift_is_of_the_order_of_the_air_temperature_shift():
    r = run(800.0)
    d_t = (r["t_adj"] - r["t"])[0, 0]
    d_u = (r["utci_shade_adj"] - r["utci_shade"])[0, 0]
    assert d_t < 0 and 0.5 * abs(d_t) < abs(d_u) < 2.0 * abs(d_t)


def test_dewpoint_never_exceeds_air_temperature():
    for dz in (-1500.0, -300.0, 0.0, 600.0, 1500.0):
        t, td = ta.adjust_t_td(np.array([27.0]), np.array([26.9]), np.array([dz]))
        assert td[0] <= t[0] + 1e-12


def test_moving_up_raises_relative_humidity():
    # air cools faster than the dewpoint, so it gets closer to saturation
    assert run(800.0)["rh_adj"][0, 0] > thermal.relative_humidity(27.0, 21.0)


def test_step_zero_without_radiation_window_still_works():
    r = ta.adjusted_utci(cell(), None, START, END, np.array([[500.0]]), LAT, LON)
    assert r["utci_sun_adj"][0, 0] < r["utci_sun"][0, 0]
    assert r["utci_sun"][0, 0] == pytest.approx(r["utci_shade"][0, 0])


def test_a_whole_grid_and_a_single_cell_agree():
    f = {k: np.full((3, 4), v[0, 0]) for k, v in cell().items()}
    fx = {k: np.full((3, 4), v[0, 0]) for k, v in flux().items()}
    lat, lon = np.full((3, 4), -7.2), np.full((3, 4), 109.9)
    grid = ta.adjusted_utci(f, fx, START, END, np.full((3, 4), 800.0), lat, lon)
    assert grid["utci_sun_adj"].shape == (3, 4)
    assert np.allclose(grid["utci_sun_adj"], run(800.0)["utci_sun_adj"][0, 0])


def test_shifted_values_match_the_exact_recomputation_and_the_raw_value_is_untouched():
    shifts = ta.utci_at_shifts(cell(), flux(), START, END, lat=LAT, lon=LON)
    assert len(shifts) == 2
    for dz, (sun, shade) in zip(ta.SHIFT_DZ_M, shifts):
        exact = run(dz)
        assert sun == pytest.approx(exact["utci_sun_adj"]) and shade == pytest.approx(exact["utci_shade_adj"])
    assert shifts[0][0] < run(0.0)["utci_sun"] < shifts[1][0]      # higher is cooler, lower is hotter


def test_interpolating_between_the_three_values_stays_close_to_the_exact_answer():
    """What the page does per pixel: piecewise-linear through (-1000, raw, +1000)."""
    (up, _), (down, _) = ta.utci_at_shifts(cell(), flux(), START, END, lat=LAT, lon=LON)
    raw = run(0.0)["utci_sun"]
    for dz in (-800.0, -300.0, 300.0, 700.0):
        x = dz / 1000.0
        approx = raw + (up - raw) * x if x > 0 else raw + (raw - down) * x
        assert approx[0, 0] == pytest.approx(run(dz)["utci_sun_adj"][0, 0], abs=0.5)
