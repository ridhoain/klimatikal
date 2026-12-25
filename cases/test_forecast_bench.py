"""Tests for forecast_bench.py (method of the own forecast benchmark), with hand-made numbers."""

import datetime as dt

import numpy as np
import pytest

import forecast_bench as fb

D = dt.date


def test_dekad_end_and_doy():
    assert fb.dekad_end(D(2025, 3, 1)) == D(2025, 3, 11)
    assert fb.dekad_end(D(2025, 3, 11)) == D(2025, 3, 21)
    assert fb.dekad_end(D(2025, 2, 21)) == D(2025, 3, 1)      # 8-day February dekad
    assert fb.dekad_end(D(2025, 12, 21)) == D(2026, 1, 1)
    assert fb.dekad_of_year(D(2025, 1, 1)) == 1 and fb.dekad_of_year(D(2025, 12, 21)) == 36
    with pytest.raises(ValueError):
        fb.dekad_end(D(2025, 3, 5))


def test_jobs_respect_lead_and_15_days():
    j = fb.jobs([D(2025, 3, 21)])                              # 11-day dekad: lead + 11 <= 15
    assert [k for *_, k in j] == [0, 1, 2, 3, 4]
    j = fb.jobs([D(2025, 3, 1)])                               # 10 days: leads 0 to 5
    assert [k for *_, k in j] == [0, 1, 2, 3, 4, 5]
    j = fb.jobs([D(2025, 3, 1)], first_init=D(2025, 2, 26))
    assert [k for *_, k in j] == [0, 1, 2, 3]


def test_needed_steps_skip_hour_zero():
    j = fb.jobs([D(2025, 3, 1)], max_lead=1)
    assert fb.needed_steps(j) == [(D(2025, 2, 28), 24), (D(2025, 2, 28), 264), (D(2025, 3, 1), 240)]


def test_index_parsing():
    ec = ('{"param": "2t", "_offset": 0, "_length": 10}\n'
          '{"param": "tp", "_offset": 10, "_length": 99}\n')
    assert fb.ecmwf_tp_range(ec) == (10, 99)
    with pytest.raises(ValueError):
        fb.ecmwf_tp_range('{"param": "2t", "_offset": 0, "_length": 10}\n')
    idx = ("596:100:d=2025030100:APCP:surface:42-48 hour acc fcst:\n"
           "597:150:d=2025030100:APCP:surface:0-2 day acc fcst:\n"
           "598:190:d=2025030100:ACPCP:surface:42-48 hour acc fcst:\n")
    assert fb.gfs_apcp_range(idx, 48) == (150, 40)
    with pytest.raises(ValueError):
        fb.gfs_apcp_range(idx, 24)
    with pytest.raises(ValueError):
        fb.gfs_apcp_range(idx, 30)


def test_units():
    assert fb.to_mm([0.012], "m")[0] == pytest.approx(12.0)
    assert fb.to_mm([12.0], "kg m**-2")[0] == 12.0
    assert fb.to_mm([12.0], "kg m-2")[0] == 12.0
    with pytest.raises(ValueError):
        fb.to_mm([1.0], "W m-2")


def test_conservative_unaligned_cells():
    # fine 0.05 cells over [0, 0.5); coarse 0.25 cells centred on 0.125 and 0.375 -> aligned case first
    lat = np.arange(0.025, 0.5, 0.05)
    lon = np.arange(0.025, 0.5, 0.05)
    f = np.add.outer(np.zeros(10), np.arange(10.0))            # value = column index
    m, frac = fb.conservative(f, lat, lon, np.array([0.125, 0.375]), np.array([0.125, 0.375]))
    assert np.allclose(m, [[2, 7], [2, 7]]) and np.allclose(frac, 1)
    # unaligned: coarse centred on 0.25 spans [0.125, 0.375): columns 2 (half), 3..6, 7 (half)
    m, _ = fb.conservative(f, lat, lon, np.array([0.25]), np.array([0.25]))
    assert m[0, 0] == pytest.approx((0.5 * 2 + 3 + 4 + 5 + 6 + 0.5 * 7) / 5)
    # no-data handling: right half missing -> mean of the rest, and dropped under min_frac
    g = f.copy()
    g[:, 5:] = np.nan
    m, frac = fb.conservative(g, lat, lon, np.array([0.25]), np.array([0.125, 0.375]))
    assert m[0, 0] == pytest.approx(2.0) and np.isnan(m[0, 1]) and frac[0, 1] == 0


def test_scores_known_values():
    ob = np.array([10.0, 20.0, 30.0, 40.0])
    cl = np.array([25.0, 25.0, 25.0, 25.0])
    s = fb.scores(ob, ob, cl)                                  # perfect forecast
    assert s["MAESS"] == 1 and s["RMSESS"] == 1 and s["ACC"] == pytest.approx(1) and s["bias"] == 0
    s = fb.scores(cl, ob, cl)                                  # climatology itself
    assert s["MAESS"] == 0 and s["RMSESS"] == 0 and np.isnan(s["ACC"])
    fc = ob + 5.0
    s = fb.scores(fc, ob, cl)
    assert s["MAESS"] == pytest.approx(1 - 5 / 10) and s["bias"] == 5 and s["bias_pct"] == pytest.approx(20)
    two = fb.scores(np.c_[ob, fc], np.c_[ob, ob], np.c_[cl, cl])     # per-cell
    assert two["MAESS"].tolist() == pytest.approx([1.0, 0.5])


def test_region_vs_cell_mean_differ():
    rng = np.random.default_rng(0)
    ob = rng.gamma(2, 30, (40, 2))
    cl = np.full_like(ob, 60.0)
    fc = ob[:, ::-1]                                           # each cell gets the other cell's rain
    w = np.array([1.0, 1.0])
    reg = fb.area_scores(fc, ob, cl, w, "region_mean")
    cel = fb.area_scores(fc, ob, cl, w, "cell_mean")
    assert reg["MAESS"] == pytest.approx(1.0)                  # the region mean is exact
    assert cel["MAESS"] < 0.5


def test_block_bootstrap_shared_and_circular():
    a = fb.block_indices(10, "all|2", n_boot=50)
    b = fb.block_indices(10, "all|2", n_boot=50)
    c = fb.block_indices(10, "all|3", n_boot=50)
    assert a.shape == (50, 10) and (a == b).all() and not (a == c).all()
    d = np.diff(a.reshape(50, -1)[:, :3], axis=1) % 10       # first block runs consecutively (mod n)
    assert (d == 1).all()


def test_score_with_range_contains_estimate():
    rng = np.random.default_rng(1)
    ob = rng.gamma(2, 30, (45, 3))
    cl = np.full_like(ob, 60.0)
    fc = 0.7 * ob + 0.3 * cl + rng.normal(0, 5, ob.shape)
    r = fb.score_with_range(fc, ob, cl, np.ones(3), "cell_mean", "all|0", n_boot=300)
    v, lo, hi = r["MAESS"]
    assert lo <= v <= hi and lo > 0


def test_season_of():
    assert fb.season_of(D(2025, 12, 21)) == "DJF" and fb.season_of(D(2025, 7, 1)) == "JJA"


def test_vectorised_bootstrap_equals_loop():
    rng = np.random.default_rng(3)
    ob = rng.gamma(2, 30, (50, 20))
    cl = np.full_like(ob, 60.0)
    fc = 0.6 * ob + 0.4 * cl + rng.normal(0, 8, ob.shape)
    w = rng.random(20)
    ix = fb.block_indices(50, "k", 40)
    for kind in ("region_mean", "cell_mean"):
        vec = fb.area_scores(fc[ix], ob[ix], cl[ix], w, kind, axis=1)
        loop = [fb.area_scores(fc[i], ob[i], cl[i], w, kind) for i in ix]
        for k in fb.SCORES:
            assert np.allclose(vec[k], [float(x[k]) for x in loop]), (kind, k)


def test_ecmwf_ens_tp_ranges_orders_members():
    lines = ['{"param": "tp", "type": "pf", "number": "2", "_offset": 30, "_length": 5}',
             '{"param": "2t", "type": "pf", "number": "1", "_offset": 0, "_length": 9}',
             '{"param": "tp", "type": "cf", "number": "0", "_offset": 50, "_length": 7}',
             '{"param": "tp", "type": "pf", "number": "1", "_offset": 10, "_length": 6}']
    assert fb.ecmwf_ens_tp_ranges("\n".join(lines), perturbed=2) == [(0, 50, 7), (1, 10, 6), (2, 30, 5)]
    no_cf = [ln for ln in lines if '"cf"' not in ln]                 # the files from May 2026 on
    assert fb.ecmwf_ens_tp_ranges("\n".join(no_cf), perturbed=2) == [(1, 10, 6), (2, 30, 5)]
    with pytest.raises(ValueError, match="members 1 to 3"):
        fb.ecmwf_ens_tp_ranges("\n".join(lines), perturbed=3)


def test_crps_ens_matches_definition():
    rng = np.random.default_rng(1)
    x, y = rng.gamma(2.0, 10.0, (7, 4)), rng.gamma(2.0, 10.0, 4)
    m = x.shape[0]
    pair = np.abs(x[:, None] - x[None]).sum((0, 1)) / 2           # sum over i<j
    want = np.abs(x - y).mean(0) - pair / (m * (m - 1))
    assert np.allclose(fb.crps_ens(x, y), want)
    assert np.allclose(fb.crps_ens(x[:1], y), np.abs(x[0] - y))     # one member: absolute error
    assert np.allclose(fb.crps_ens(np.full((5, 4), 3.0), np.full(4, 3.0)), 0.0)


def test_prob_terms_perfect_and_climatological():
    rng = np.random.default_rng(2)
    clim = rng.gamma(2.0, 30.0, (30, 6))
    ob = rng.gamma(2.0, 30.0, 6)
    t = fb.prob_terms(np.repeat(ob[None], 3, 0), ob, clim)          # a perfect, sharp forecast
    for k in fb.PROB_SCORES:
        f, c = t[k]
        assert np.allclose(f, 0.0) and 1 - f.sum() / c.sum() > 0.99 or c.sum() == 0
    t = fb.prob_terms(clim, ob, clim)                               # climatology itself: skill 0
    for k in fb.PROB_SCORES:
        f, c = t[k]
        assert np.allclose(f, c)


def test_rpss_ties_at_zero_give_no_free_skill():
    clim = np.zeros((30, 3))                                        # a dry dekad: every baseline year 0 mm
    ob = np.zeros(3)
    f, c = fb.prob_terms(np.zeros((5, 3)), ob, clim)["RPSS"]
    assert np.allclose(f, 0.0) and np.allclose(c, 0.0)


def test_ratio_skill_and_spread_share_the_resample():
    rng = np.random.default_rng(3)
    sf, sc = rng.random(40), rng.random(40) + 0.5
    v, lo, hi = fb.ratio_skill_with_range(sf, sc, "common|all|0", 500)
    assert np.isclose(v, 1 - sf.sum() / sc.sum()) and lo <= v <= hi
    ix = fb.block_indices(40, "common|all|0", 500)
    b = 1 - sf[ix].sum(1) / sc[ix].sum(1)
    assert np.isclose(lo, np.percentile(b, 2.5))
    s, lo, hi = fb.spread_with_range(sc, sc, "k", 200)
    assert np.isclose(s, 1.0) and np.isclose(lo, 1.0) and np.isclose(hi, 1.0)


def test_gefs_bucket_range_takes_the_six_hour_bucket():
    import fetch_gefs
    idx = "\n".join(["68:100:d=2025030100:PRATE:surface:18-24 hour ave fcst:ENS=+5",
                     "69:250:d=2025030100:APCP:surface:18-24 hour acc fcst:ENS=+5",
                     "70:400:d=2025030100:CSNOW:surface:18-24 hour ave fcst:ENS=+5"])
    assert fetch_gefs.bucket_range(idx, 24) == (250, 150)
    with pytest.raises(ValueError, match="12-18 hour acc"):
        fetch_gefs.bucket_range(idx, 18)


def test_conservative_from_a_coarser_grid_averages_the_four_cells():
    lat, lon = np.array([-9.5, -9.0]), np.array([105.0, 105.5])            # 0.5 degree centres
    x = np.array([[[1.0, 2.0], [3.0, 4.0]], [[10.0, 20.0], [30.0, 40.0]]])  # two members
    mean, frac = fb.conservative(x, lat, lon, np.array([-9.25]), np.array([105.25]), min_frac=0.999)
    assert np.allclose(mean[:, 0, 0], [2.5, 25.0]) and np.allclose(frac, 1.0)


def test_smooth_05_keeps_a_constant_field_and_spreads_a_spike():
    import bench1_run as br
    lat = np.round(np.arange(-11, 6 + 1e-9, 0.25), 4)
    lon = np.round(np.arange(95, 141 + 1e-9, 0.25), 4)
    glat = np.round(np.arange(-11, 6 + 1e-9, 0.5), 4)
    glon = np.round(np.arange(95, 141 + 1e-9, 0.5), 4)
    flat = np.full((2, lat.size, lon.size), 7.0)
    assert np.allclose(br.smooth_05(flat, lat, lon, glat, glon), 7.0)
    spike = np.zeros((lat.size, lon.size))
    iy, ix = int(np.argmin(np.abs(lat + 7.0))), int(np.argmin(np.abs(lon - 110.0)))
    spike[iy, ix] = 64.0
    out = br.smooth_05(spike, lat, lon, glat, glon)
    ty, tx = int(np.argmin(np.abs(br.TLAT + 7.0))), int(np.argmin(np.abs(br.TLON - 110.0)))
    assert 0 < out[ty, tx] < 64.0 and np.isclose(out.sum() * 0.25 ** 2, 64.0 * 0.25 ** 2)


def test_bias_correction_leaves_out_the_dekad_and_its_neighbours():
    import bench1_run as br
    days = [D(2025, 3, 1), D(2025, 3, 11), D(2025, 3, 21), D(2025, 4, 1), D(2025, 4, 11)]
    obs = {t: np.array([10.0, 0.0]) for t in days}
    obs[days[0]] = np.array([1000.0, 0.0])           # must not enter its own factor
    fc = {(t, 0): np.array([[5.0, 3.0], [5.0, 3.0]]) for t in days}
    out = br.bias_corrected(fc, obs)
    # dekad 0: trained on days 2-4 only (day 1 is a neighbour): 30 / 15 = 2; cell 2 has 0 rain -> capped at 0.25
    assert np.allclose(out[(days[0], 0)], [[10.0, 0.75], [10.0, 0.75]])
    # dekad 2: trained on days 0 and 4: (1000 + 10) / 10 -> capped at 4
    assert np.allclose(out[(days[2], 0)][:, 0], 20.0)
    single = br.bias_corrected({k: v[0] for k, v in fc.items()}, obs)
    assert np.allclose(single[(days[0], 0)], [10.0, 0.75])
