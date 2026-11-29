import numpy as np

import olr_waves as w

LATS = np.arange(-27.5, 30, 5.0)            # symmetric about the equator
LONS = np.arange(0, 360, 5.0)
SYM = np.exp(-(LATS / 10) ** 2)
ER_ENV = np.exp(-((np.abs(LATS) - 8) / 6) ** 2)          # two lobes, symmetric
ANTI = (LATS / 8) * np.exp(-(LATS / 8) ** 2)             # antisymmetric


def wave(s, period, amp, env, days, east=True):
    t = np.arange(days)[:, None, None]
    lon = np.deg2rad(LONS)[None, None, :]
    return amp * env[None, :, None] * np.cos(s * lon - (2 * np.pi * t / period) * (1 if east else -1))


def planted(days=320):
    return {
        "mjo": wave(2, 45, 12, SYM, days),
        "kelvin": wave(3, 12, 10, SYM, days),
        "er": wave(4, 24, 8, ER_ENV, days, east=False),
        "mrg": wave(4, 5, 8, ANTI, days, east=False),
    }


def corr(a, b):
    return float(np.corrcoef(a.ravel(), b.ravel())[0, 1])


def test_planted_waves_sit_inside_their_own_bands():
    """The planted (wavenumber, period) of each wave is inside its mask and outside the others'."""
    nt, nl = 200, 72
    spots = {"mjo": (2, 45.0), "kelvin": (3, 12.0), "er": (-4, 24.0), "mrg": (-4, 5.0)}
    f = -np.fft.fftfreq(nt)
    s = np.fft.fftfreq(nl, d=1.0 / nl)
    for name, (k, period) in spots.items():
        i = int(np.argmin(np.abs(f - 1.0 / period)))
        j = int(np.argmin(np.abs(s - k)))
        hit = [n for n in w.BANDS if w.band_mask(n, nt, nl)[i, j]]
        assert hit == [name], (name, hit)


def test_masks_are_conjugate_symmetric_so_the_output_is_real():
    for name in w.BANDS:
        m = w.band_mask(name, 150, 72)
        flipped = np.roll(np.flip(m, axis=(0, 1)), (1, 1), axis=(0, 1))
        assert (m == flipped).all(), name


def test_dispersion_curves_have_the_right_signs_and_order():
    s = np.array([1, 3, 8])
    assert (w.curve_frequency("kelvin", s, 90) > w.curve_frequency("kelvin", s, 8)).all()
    assert (w.curve_frequency("er", -s, 90) > w.curve_frequency("er", -s, 8)).all()
    assert (w.curve_frequency("mrg", -s, 90) > w.curve_frequency("mrg", -s, 8)).all()
    assert (w.curve_frequency("er", -s, 25) > 0).all() and (w.curve_frequency("mrg", -s, 25) > 0).all()
    # a Kelvin wave at wavenumber 3, 12 days is about 13 m/s, inside the 8 to 90 m depth range
    assert w.curve_frequency("kelvin", np.array([3]), 8)[0] < 1 / 12 < w.curve_frequency("kelvin", np.array([3]), 90)[0]


def test_each_planted_wave_is_recovered_in_the_middle_of_the_record():
    truth = planted()
    total = sum(truth.values()) + np.random.default_rng(1).normal(0, 3, truth["mjo"].shape)
    n = 200
    out = w.filter_waves(total[:n], LATS)
    mid = slice(40, n - 40)
    for name, field in truth.items():
        assert corr(out[name][mid], field[:n][mid]) > 0.9, name
        assert 0.85 < out[name][mid].std() / field[:n][mid].std() < 1.15, name


def test_waves_do_not_leak_into_each_other():
    for src, field in planted().items():
        out = w.filter_waves(field[:200], LATS)
        own = out[src][40:160].std()
        for other in out:
            if other != src:
                assert out[other][40:160].std() < 0.1 * own, (src, other)


def test_symmetry_is_respected():
    out = w.filter_waves(sum(planted(200).values()), LATS)
    mirror = lambda a: a[:, ::-1]
    assert np.allclose(out["kelvin"], mirror(out["kelvin"]), atol=1e-8)       # symmetric
    assert np.allclose(out["er"], mirror(out["er"]), atol=1e-8)
    assert np.allclose(out["mrg"], -mirror(out["mrg"]), atol=1e-8)            # antisymmetric


def test_a_wave_is_rejected_by_a_filter_of_the_wrong_symmetry():
    antisym_kelvin = wave(3, 12, 10, ANTI, 200)          # right wavenumber and period, wrong symmetry
    assert w.filter_waves(antisym_kelvin, LATS, ["kelvin"])["kelvin"][40:160].std() < 1e-6


def test_eastward_and_westward_are_told_apart():
    east = wave(4, 24, 8, ER_ENV, 200, east=True)        # the ER wave's wavenumber and period, but eastward
    assert w.filter_waves(east, LATS, ["er"])["er"][40:160].std() < 0.05 * 8


def test_missing_values_are_treated_as_no_anomaly_not_as_a_crash():
    field = planted(200)["kelvin"].copy()
    field[50] = np.nan
    assert np.isfinite(w.filter_waves(field, LATS, ["kelvin"])["kelvin"]).all()


def test_asymmetric_latitudes_are_refused():
    try:
        w.filter_waves(np.zeros((50, 5, 72)), np.array([-20.0, -10.0, 0.0, 10.0, 30.0]), ["kelvin"])
    except ValueError as err:
        assert "symmetric" in str(err)
    else:
        raise AssertionError("expected ValueError")


def test_the_end_of_an_unextended_record_is_unreliable_and_a_forecast_extension_fixes_most_of_it():
    truth = planted()
    rng = np.random.default_rng(1)
    total = sum(truth.values()) + rng.normal(0, 3, truth["mjo"].shape)
    n = 200
    reference = w.filter_waves(total, LATS)                       # the end of the record is 120 days further on
    sd = {k: reference[k][40:n - 40].std() for k in reference}

    def rel(out, k, d):
        return float(np.sqrt(np.mean((out[k][d] - reference[k][d]) ** 2)) / sd[k])

    plain = w.filter_waves(total[:n], LATS)
    ext = total[n:n + 15] + np.random.default_rng(5).normal(0, 4, (15,) + total.shape[1:])   # a noisy 15-day forecast
    extended = w.filter_waves(total[:n], LATS, extension=ext)
    for k in w.BANDS:
        assert rel(plain, k, n - 1) > 0.6, k                          # the newest day alone is mostly wrong
        assert rel(extended, k, n - 1) < 0.45, k                      # with a forecast it is usable
        assert rel(extended, k, n - 1) < 0.6 * rel(plain, k, n - 1), k
        assert rel(plain, k, n - w.PROVISIONAL_DAYS[k] - 8) < 0.3, k  # a few days behind the provisional zone it is fine
    assert w.MIN_EXTENSION_DAYS <= 15
