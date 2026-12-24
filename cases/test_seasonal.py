import numpy as np
import pytest

import seasonal as s


def test_category_edges_and_ties():
    edges = np.array([10.0, 20.0])
    assert list(s.category(np.array([5.0, 10.0, 15.0, 20.0, 25.0]), edges)) == [0, 1, 1, 1, 2]
    assert np.isnan(s.category(np.nan, edges))


def test_pooled_edges_hand_checked():
    # 3 years x 2 members = values 1..6; thirds of 1..6 by linear interpolation: 33.3% -> 2.667, 66.7% -> 4.333
    h = np.arange(1, 7, dtype=float).reshape(3, 2)
    e = s.pooled_edges(h)
    assert e[0] == pytest.approx(2.6667, abs=1e-3) and e[1] == pytest.approx(4.3333, abs=1e-3)


def test_probabilities_count_members():
    edges = np.array([10.0, 20.0])
    members = np.array([5, 5, 12, 15, 25, 30, 30, 30, np.nan, 18.0])
    p = s.tercile_probabilities(members, edges)
    # valid members: 5,5 (dry=2) 12,15,18 (mid=3) 25,30,30,30 (wet=4) -> 9 valid
    assert p == pytest.approx([2 / 9, 3 / 9, 4 / 9])
    assert p.sum() == pytest.approx(1.0)


def test_probabilities_all_nan_is_nan():
    p = s.tercile_probabilities(np.full(5, np.nan), np.array([1.0, 2.0]))
    assert np.isnan(p).all()


def test_rps_hand_checked():
    # forecast (0.2, 0.3, 0.5), observed wet (category 2): cumulative f = (0.2, 0.5), o = (0, 0) -> (0.04 + 0.25) / 2
    assert s.rps(np.array([0.2, 0.3, 0.5]), np.array(2)) == pytest.approx(0.145)
    # perfect forecast
    assert s.rps(np.array([0.0, 1.0, 0.0]), np.array(1)) == pytest.approx(0.0)
    # worst: certain dry, observed wet: cumulative f = (1, 1), o = (0, 0) -> 1
    assert s.rps(np.array([1.0, 0.0, 0.0]), np.array(2)) == pytest.approx(1.0)


def test_rpss_zero_for_climatology_and_positive_for_good_forecast():
    obs = np.array([0, 1, 2, 2, 0, 1], dtype=float)
    clim = np.full((3, 6), 1 / 3)
    assert s.rpss(clim, obs) == pytest.approx(0.0, abs=1e-12)
    sharp = np.zeros((3, 6))
    sharp[obs.astype(int), np.arange(6)] = 1.0
    assert s.rpss(sharp, obs) == pytest.approx(1.0)
    wrong = np.zeros((3, 6))
    wrong[(2 - obs).astype(int), np.arange(6)] = 1.0
    assert s.rpss(wrong, obs) < 0


def test_rpss_skips_nan_cases():
    obs = np.array([0.0, np.nan, 2.0])
    p = np.array([[1, 0.3, 0], [0, 0.3, 0], [0, 0.4, 1.0]])
    assert s.rpss(p, obs) == pytest.approx(1.0)


def test_hit_rate_and_tie_break():
    p = np.array([[0.5, 1 / 3, 0.1], [0.3, 1 / 3, 0.2], [0.2, 1 / 3, 0.7]])
    # case 0 top=dry, case 1 three-way tie -> middle, case 2 top=wet
    assert s.hit_rate(p, np.array([0.0, 1.0, 2.0])) == pytest.approx(1.0)
    assert s.hit_rate(p, np.array([1.0, 0.0, 0.0])) == pytest.approx(0.0)


def test_correlation_and_per_cell():
    f = np.array([1.0, 2.0, 3.0, 4.0])
    assert s.correlation(f, 2 * f + 1) == pytest.approx(1.0)
    assert s.correlation(f, -f) == pytest.approx(-1.0)
    assert np.isnan(s.correlation(f, np.ones(4)))
    fc = np.stack([f, f], axis=1)
    ob = np.stack([f, -f], axis=1)
    assert s.per_cell_correlation(fc, ob) == pytest.approx([1.0, -1.0])


def test_box_mean_and_coverage():
    lat = np.arange(0.025, 2.0, 0.05)
    lon = np.arange(0.025, 2.0, 0.05)
    field = np.ones((lat.size, lon.size))
    field[:, lon > 1.0] = 3.0                                    # east half is 3
    field[(lat < 0.5)[:, None] & (lon > 1.0)[None, :]] = np.nan  # box at (0, 1.5) is empty
    out = s.box_mean(field, lat, lon, [0.0, 1.0], [0.0, 1.0, 2.0], half=0.5)
    # boxes cover [-0.5, 0.5) etc. Box centred (1.0, 1.0): lat 0.5-1.5, lon 0.5-1.5 -> half ones, half threes = 2
    assert out[1, 1] == pytest.approx(2.0)
    assert out[1, 0] == pytest.approx(1.0)
    assert np.isnan(out[0, 2])                                   # the box at lat 0, lon 2.0 has no fine cells: NaN


def test_box_mean_keeps_leading_axes():
    lat = np.arange(0.025, 1.0, 0.05)
    lon = np.arange(0.025, 1.0, 0.05)
    f = np.stack([np.full((lat.size, lon.size), 1.0), np.full((lat.size, lon.size), 5.0)])
    out = s.box_mean(f, lat, lon, [0.5], [0.5])
    assert out.shape == (2, 1, 1) and out[:, 0, 0] == pytest.approx([1.0, 5.0])


def test_fetch_request_is_what_the_methods_note_says(tmp_path):
    import fetch_seas5 as f
    r = f.build_request(f.HINDCAST_YEARS, 12)
    assert r["system"] == "51" and r["originating_centre"] == "ecmwf"
    assert r["year"][0] == "1993" and r["year"][-1] == "2016" and len(r["year"]) == 24
    assert r["month"] == ["12"] and r["leadtime_month"] == ["1", "2", "3", "4", "5", "6"]
    assert r["variable"] == ["total_precipitation", "evaporation", "surface_solar_radiation_downwards"]
    assert f.build_request(f.HINDCAST_YEARS, [1, 2, 3])["month"] == ["01", "02", "03"]

    class Fake:
        calls = []
        def retrieve(self, ds, req, path):
            Fake.calls.append((ds, path))
            open(path, "w").write("x")
    p = f.fetch(tmp_path, "hindcast", 12, f.HINDCAST_YEARS, client=Fake())
    assert p.name == "seas5_hindcast_3var_m12_1993-2016.nc" and p.exists() and not (tmp_path / (p.name + ".part")).exists()
    f.fetch(tmp_path, "hindcast", 12, f.HINDCAST_YEARS, client=Fake())
    assert len(Fake.calls) == 1                                   # existing files are not fetched again


def test_month_labels_and_units():
    import seasonal_skill as k
    assert k.month_label(202612, 1) == 202612 and k.month_label(202612, 2) == 202701 and k.month_label(199311, 6) == 199404
    # 1e-7 m/s for a 31 day month = 1e-7 * 1000 * 86400 * 31 = 267.84 mm
    assert k.rate_to_mm_month(1e-7, 199312) == pytest.approx(267.84)
    assert k.rate_to_mm_month(1e-7, 199602) == pytest.approx(1e-7 * 1000 * 86400 * 29)      # leap year


def test_verify_one_skilful_and_unskilful_ensembles():
    import seasonal_skill as k
    rng = np.random.default_rng(1)
    years, ny, nx = 24, 2, 2
    truth = rng.normal(100, 30, (years, ny, nx))
    good = truth[None] + rng.normal(0, 5, (25, years, ny, nx))
    r = k.verify_one(good, truth, n_boot=50)
    assert r["rpss"] > 0.5 and r["corr_mean"] > 0.9 and r["hit_rate"] > 0.7 and r["rpss_lo"] <= r["rpss"] <= r["rpss_hi"]
    noise = rng.normal(100, 30, (25, years, ny, nx))
    r0 = k.verify_one(noise, truth, n_boot=50)
    assert abs(r0["corr_mean"]) < 0.5 and r0["rpss"] < 0.2
    assert r["boxes"] == 4 and r["years"] == 24


def test_verify_one_ignores_sea_boxes():
    import seasonal_skill as k
    rng = np.random.default_rng(2)
    truth = rng.normal(100, 30, (24, 1, 2))
    truth[:, 0, 1] = np.nan
    hind = truth[None] + rng.normal(0, 5, (25, 24, 1, 2))
    hind[:, :, 0, 1] = 50.0
    assert k.verify_one(hind, truth, n_boot=20)["boxes"] == 1
