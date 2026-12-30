"""Tests for thermal.py: solar geometry, humidity, radiant temperature, wet bulb, UV index.

The expectations are physical (the sun is overhead at the equator at local noon on
an equinox; a person in the shade at air temperature has Tmrt = air temperature)
rather than copies of the formulas.
"""
import datetime as dt

import numpy as np
import pytest

import thermal

UTC = dt.timezone.utc
SIGMA = thermal.SIGMA


def at(y, mo, d, h, mi=0):
    return dt.datetime(y, mo, d, h, mi, tzinfo=UTC)


# --- solar geometry ----------------------------------------------------------

def test_sun_is_overhead_at_the_equator_at_noon_on_the_equinox():
    assert thermal.cos_zenith(np.array(0.0), np.array(0.0), at(2026, 3, 20, 12)) == pytest.approx(1.0, abs=0.03)


def test_longitude_shifts_local_noon_by_four_minutes_per_degree():
    noon_greenwich = thermal.cos_zenith(np.array(0.0), np.array(0.0), at(2026, 3, 20, 12))
    noon_at_90e = thermal.cos_zenith(np.array(0.0), np.array(90.0), at(2026, 3, 20, 6))
    assert noon_at_90e == pytest.approx(noon_greenwich, abs=0.01)


def test_night_has_a_negative_cosine_and_the_far_side_of_the_earth_is_dark():
    assert thermal.cos_zenith(np.array(0.0), np.array(0.0), at(2026, 3, 20, 0)) < -0.9
    assert thermal.cos_zenith(np.array(0.0), np.array(180.0), at(2026, 3, 20, 12)) < -0.9


def test_polar_night_and_midnight_sun():
    assert thermal.cos_zenith(np.array(80.0), np.array(0.0), at(2026, 12, 21, 12)) < 0
    assert thermal.cos_zenith(np.array(80.0), np.array(0.0), at(2026, 6, 21, 0)) > 0


def test_naive_datetimes_are_read_as_utc():
    naive = dt.datetime(2026, 3, 20, 12)
    assert thermal.cos_zenith(np.array(10.0), np.array(20.0), naive) == \
        thermal.cos_zenith(np.array(10.0), np.array(20.0), naive.replace(tzinfo=UTC))


def test_earth_sun_factor_is_largest_in_january_and_smallest_in_july():
    jan, jul = thermal.earth_sun_factor(at(2026, 1, 3, 12)), thermal.earth_sun_factor(at(2026, 7, 4, 12))
    assert jan == pytest.approx(1.033, abs=0.002) and jul == pytest.approx(0.967, abs=0.002)


def test_window_mean_mu0_is_zero_at_night_and_never_negative():
    lat, lon = np.array([0.0]), np.array([0.0])
    assert thermal.window_mean_mu0(lat, lon, at(2026, 3, 20, 0), at(2026, 3, 20, 3))[0] == 0.0
    day = thermal.window_mean_mu0(lat, lon, at(2026, 3, 20, 9), at(2026, 3, 20, 15))[0]
    assert 0.5 < day <= 1.0


def test_grid_orientation_matches_the_image_grid():
    lat, lon = thermal.grid_latlon(721, 1440)
    assert lat.shape == (721, 1) and lon.shape == (1, 1440)
    assert lat[0, 0] == 90.0 and lat[-1, 0] == -90.0
    assert lon[0, 0] == -180.0 and lon[0, -1] == pytest.approx(180.0 - 0.25)


# --- humidity ----------------------------------------------------------------

def test_relative_humidity_is_100_when_dewpoint_equals_temperature():
    assert thermal.relative_humidity(20.0, 20.0) == pytest.approx(100.0)


def test_a_dewpoint_above_the_temperature_is_capped_at_saturation():
    assert thermal.relative_humidity(10.0, 15.0) == pytest.approx(100.0)


def test_relative_humidity_reference_value():
    # 30 C air with a 20 C dewpoint is about 55 % (psychrometric charts).
    assert thermal.relative_humidity(30.0, 20.0) == pytest.approx(55.0, abs=1.5)


def test_relative_humidity_falls_as_the_air_dries_and_stays_in_range():
    td = np.linspace(-30, 25, 30)
    rh = thermal.relative_humidity(np.full_like(td, 25.0), td)
    assert (np.diff(rh) > 0).all() and rh.min() >= 0 and rh.max() <= 100


# --- radiation ---------------------------------------------------------------

def test_erbs_diffuse_fraction_limits():
    kt = np.array([0.0, 0.1, 0.5, 0.9, 1.0, -1.0, 2.0])
    f = thermal.erbs_diffuse_fraction(kt)
    assert f[0] == 1.0                                  # no clearness: all diffuse
    assert f[3] == pytest.approx(0.165) and f[4] == pytest.approx(0.165)
    assert f[5] == 1.0 and f[6] == pytest.approx(0.165)  # clipped into 0..1
    assert (f >= 0).all() and (f <= 1).all()


def test_erbs_diffuse_fraction_is_continuous_at_its_breakpoints():
    for edge in (0.22, 0.80):
        lo, hi = thermal.erbs_diffuse_fraction(np.array([edge - 1e-6, edge + 1e-6]))
        assert lo == pytest.approx(hi, abs=0.01)


def test_projected_area_factor_is_largest_for_a_low_sun():
    low, high = thermal.projected_area_factor(np.array([0.0, 90.0]))
    assert low == pytest.approx(0.308) and 0 < high < low


def test_haurwitz_and_clear_sky_uvi_vanish_when_the_sun_is_down():
    assert thermal.haurwitz_ghi(np.array([-0.5, 0.0])).tolist() == [0.0, 0.0]
    assert thermal.clear_sky_uvi(np.array([-0.5, 0.0, thermal.MU0_MIN / 2])).tolist() == [0.0, 0.0, 0.0]


def test_clear_sky_values_at_the_zenith():
    assert thermal.haurwitz_ghi(np.array(1.0)) == pytest.approx(1098.0 * np.exp(-0.059))
    # UVI 12.5 * (ozone / 300) ** -1.23 at mu0 = 1
    assert thermal.clear_sky_uvi(np.array(1.0), ozone_du=300.0) == pytest.approx(12.5)
    assert thermal.clear_sky_uvi(np.array(1.0), ozone_du=250.0) > 12.5     # less ozone, more UV


def test_cloud_factor_from_cloud_cover():
    f = thermal.cloud_factor_from_tcc(np.array([0.0, 100.0, 150.0, -10.0]))
    assert f[0] == 1.0 and f[1] == pytest.approx(0.25) and f[2] == f[1] and f[3] == 1.0


# --- mean radiant temperature ------------------------------------------------

def test_in_the_dark_at_equilibrium_tmrt_is_the_air_temperature():
    ta = 20.0
    lw = SIGMA * (ta + 273.15) ** 4
    zeros = np.zeros(1)
    tmrt = thermal.mean_radiant_temperature(zeros, zeros, np.full(1, lw), zeros, zeros,
                                            i0=thermal.SOLAR_CONSTANT, sun=True)
    assert tmrt[0] == pytest.approx(ta, abs=0.01)


def test_sun_raises_tmrt_above_the_shade_value():
    lw = np.full(1, SIGMA * (30.0 + 273.15) ** 4)
    args = (np.full(1, 800.0), np.full(1, 120.0), lw, np.zeros(1), np.full(1, 0.9), thermal.SOLAR_CONSTANT)
    sun = thermal.mean_radiant_temperature(*args, sun=True)[0]
    shade = thermal.mean_radiant_temperature(*args, sun=False)[0]
    assert sun > shade + 5
    assert shade > 30.0 - 5                      # shade still sees the sky's diffuse light


def test_measured_direct_beam_is_used_when_given_and_clipped_to_global():
    lw = np.full(1, SIGMA * (25.0 + 273.15) ** 4)
    # A low sun (mean cos zenith 0.3, about 17 degrees up): a standing person faces the beam,
    # so the same radiation counted as direct warms more than counted as diffuse. (At a high
    # sun it is the other way round, which is why this test does not use one.)
    common = (np.full(1, 300.0), np.full(1, 45.0), lw, np.zeros(1), np.full(1, 0.3), thermal.SOLAR_CONSTANT)
    none = thermal.mean_radiant_temperature(*common, sun=True, direct_horizontal=np.zeros(1))[0]
    some = thermal.mean_radiant_temperature(*common, sun=True, direct_horizontal=np.full(1, 200.0))[0]
    estimate = thermal.mean_radiant_temperature(*common, sun=True)[0]
    assert some > none
    assert some != pytest.approx(estimate, abs=0.01)    # a measured beam replaces the Erbs estimate

    over = thermal.mean_radiant_temperature(*common, sun=True, direct_horizontal=np.full(1, 9999.0))[0]
    capped = thermal.mean_radiant_temperature(*common, sun=True, direct_horizontal=np.full(1, 300.0))[0]
    assert over == pytest.approx(capped)         # cannot exceed global horizontal radiation


# --- wet bulb ----------------------------------------------------------------

def test_wet_bulb_matches_stulls_published_example():
    # Stull (2011): 20 C and 50 % RH give a wet-bulb temperature of 13.7 C.
    assert thermal.wet_bulb(20.0, 50.0) == pytest.approx(13.7, abs=0.3)


def test_wet_bulb_never_exceeds_the_air_temperature_and_rises_with_humidity():
    rh = np.linspace(5, 99, 20)
    wb = thermal.wet_bulb(np.full_like(rh, 30.0), rh)
    assert (wb <= 30.0 + 0.5).all() and (np.diff(wb) > 0).all()
    assert thermal.wet_bulb(30.0, 99.0) == pytest.approx(30.0, abs=1.0)


def test_wet_bulb_clips_humidity_into_the_fitted_range():
    assert thermal.wet_bulb(25.0, 150.0) == thermal.wet_bulb(25.0, 99.0)
    assert thermal.wet_bulb(25.0, -5.0) == thermal.wet_bulb(25.0, 5.0)


# --- UV index and UTCI on a small grid ---------------------------------------

NLAT, NLON = 19, 36
NOON = at(2026, 3, 20, 12)


def small_fields(tcc):
    shape = (NLAT, NLON)
    return {"tcc": np.full(shape, tcc), "2t": np.full(shape, 28.0), "2d": np.full(shape, 20.0),
            "10u": np.full(shape, 2.0), "10v": np.full(shape, 1.0)}


def test_uv_index_is_zero_at_night_and_highest_under_the_sun():
    lat, lon = thermal.grid_latlon(NLAT, NLON)
    uvi = thermal.uv_index(small_fields(0.0), None, NOON - dt.timedelta(hours=3), NOON, lat, lon)
    assert uvi.shape == (NLAT, NLON) and uvi.min() == 0.0                       # night side
    equator_row = NLAT // 2
    assert uvi[equator_row].argmax() in (NLON // 2 - 1, NLON // 2, NLON // 2 + 1)   # sun near lon 0
    assert uvi.max() > 10


def test_cloud_cuts_the_uv_index_but_never_to_zero_in_daylight():
    lat, lon = thermal.grid_latlon(NLAT, NLON)
    args = (None, NOON - dt.timedelta(hours=3), NOON, lat, lon)
    clear = thermal.uv_index(small_fields(0.0), *args)
    overcast = thermal.uv_index(small_fields(100.0), *args)
    lit = clear > 1
    assert (overcast[lit] < clear[lit]).all() and (overcast[lit] > 0).all()


def test_forecast_radiation_over_clear_sky_scales_the_uv_index():
    lat, lon = thermal.grid_latlon(NLAT, NLON)
    start = NOON - dt.timedelta(hours=3)
    ghi_clear = thermal.window_mean_haurwitz(lat, lon, start, NOON)
    clear = thermal.uv_index(small_fields(0.0), {"ssrd": ghi_clear}, start, NOON, lat, lon)
    half = thermal.uv_index(small_fields(0.0), {"ssrd": 0.5 * ghi_clear}, start, NOON, lat, lon)
    lit = clear > 1
    assert (half[lit] == pytest.approx(0.5 * clear[lit], rel=0.05))


def test_utci_in_the_sun_is_warmer_than_in_the_shade_and_step_zero_has_no_sun_term():
    pytest.importorskip("pythermalcomfort")
    shape = (NLAT, NLON)
    fields = small_fields(10.0)
    lw = np.full(shape, SIGMA * (28.0 + 273.15) ** 4)
    flux = {"ssrd": np.full(shape, 700.0), "ssr": np.full(shape, 100.0), "strd": lw, "str": np.zeros(shape)}
    start, end = at(2026, 3, 20, 9), at(2026, 3, 20, 12)

    sun, shade = thermal.utci_sun_shade(fields, flux, start, end)
    assert sun.shape == shade.shape == shape
    assert (sun >= shade - 1e-9).all() and (sun.max() - shade.max()) > 2

    sun0, shade0 = thermal.utci_sun_shade(fields, None, start, end)
    assert np.allclose(sun0, shade0)


def test_corrected_shade_utci_never_rises_above_sun(monkeypatch):
    """Under cloud with a high sun the negative sun Tmrt offset can exceed the direct-beam gain;
    the shade value is then capped at the corrected sun value, and the sun value is left alone."""
    pytest.importorskip("pythermalcomfort")
    import utci_correction
    shape = (NLAT, NLON)
    fields = small_fields(10.0)
    lw = np.full(shape, SIGMA * (28.0 + 273.15) ** 4)
    flux = {"ssrd": np.full(shape, 350.0), "ssr": np.full(shape, 50.0), "strd": lw, "str": np.zeros(shape)}
    start, end = at(2026, 3, 20, 10), at(2026, 3, 20, 13)

    # with the real tables
    sun, shade = thermal.utci_sun_shade(fields, flux, start, end, correct_tmrt=True)
    assert (sun >= shade - 1e-9).all()

    # an offset far larger than the beam: shade drops to the sun value, sun is not raised
    _, shade_raw = thermal.utci_sun_shade(fields, flux, start, end)
    monkeypatch.setattr(utci_correction, "tmrt_sun_delta", lambda mu0, kt, window_h=3.0: np.full(np.shape(mu0), -200.0))
    sun, shade = thermal.utci_sun_shade(fields, flux, start, end, correct_tmrt=True)
    assert np.allclose(sun, shade)
    assert (shade < shade_raw - 1).all()


def test_shade_correction_lowers_shade_and_keeps_it_under_sun():
    pytest.importorskip("pythermalcomfort")
    shape = (NLAT, NLON)
    fields = small_fields(10.0)
    lw = np.full(shape, SIGMA * (28.0 + 273.15) ** 4)
    flux = {"ssrd": np.full(shape, 500.0), "ssr": np.full(shape, 80.0), "strd": lw, "str": np.zeros(shape)}
    start, end = at(2026, 3, 20, 10), at(2026, 3, 20, 13)
    _, shade_raw = thermal.utci_sun_shade(fields, flux, start, end)
    sun, shade = thermal.utci_sun_shade(fields, flux, start, end, correct_tmrt=True)
    assert (shade <= shade_raw + 1e-9).all() and (shade < shade_raw - 0.1).any()
    assert (sun >= shade - 1e-9).all()
