"""Tests for utci_correction.py: interpolation, region and land weighting, wind and dewpoint rules."""
import datetime as dt

import numpy as np

import utci_correction as uc


def test_input_offsets_are_periodic_and_interpolated():
    table = ((1.5, 0.0, 0.0, 0.0), (13.5, 2.0, 1.0, -1.0))
    d_t, d_td, d_w = uc.input_offsets(np.array([1.5, 7.5, 13.5, 19.5, 25.5]), table)
    assert np.allclose(d_t, [0.0, 1.0, 2.0, 1.0, 0.0])
    assert np.allclose(d_td, [0.0, 0.5, 1.0, 0.5, 0.0])
    assert np.allclose(d_w, [0.0, -0.5, -1.0, -0.5, 0.0])


def test_regional_offsets_taper_and_blend(monkeypatch):
    flat = lambda v: tuple((h, v, 0.0, 0.0) for h in (1.5, 13.5))  # noqa: E731
    monkeypatch.setattr(uc, "INPUT_TABLES", {"a": {"box": (-10.0, 5.0, 100.0, 120.0), "table": flat(2.0)},
                                            "b": {"box": (-10.0, 5.0, 120.0, 140.0), "table": flat(4.0)}})
    lon = np.array([110.0, 120.0, 130.0, 141.5, 150.0])
    d_t, _, _ = uc.regional_offsets(np.zeros(5), lon, np.full(5, 12.0))
    # inside a; on the shared edge both weigh 1 and are averaged; inside b; half taper; far away
    assert np.allclose(d_t, [2.0, 3.0, 4.0, 2.0, 0.0])


def test_adjust_inputs_land_only_and_rules(monkeypatch):
    monkeypatch.setattr(uc, "INPUT_TABLES", {"all": {"box": (-90.0, 90.0, -180.0, 180.0),
                                                     "table": tuple((h, 2.0, 3.0, -2.0) for h in (1.5, 13.5))}})
    fields = {"2t": np.array([30.0, 30.0, 30.0]), "2d": np.array([28.0, 28.0, 28.0]),
              "10u": np.array([3.0, 0.3, 3.0]), "10v": np.array([4.0, 0.0, 4.0])}
    out = uc.adjust_inputs(fields, dt.datetime(2026, 1, 1, 6), np.zeros(3), np.full(3, 105.0),
                           np.array([1.0, 1.0, 0.0]))
    assert np.allclose(out["2t"], [32.0, 32.0, 30.0])            # sea cell untouched
    assert np.allclose(out["2d"], [31.0, 31.0, 28.0])            # +3 but never above T
    speed = np.hypot(out["10u"], out["10v"])
    assert np.allclose(speed, [3.0, 0.3, 5.0])                    # 5 - 2; a calm cell is not pushed below itself
    assert np.allclose(out["10u"][0] / out["10v"][0], 0.75)        # direction kept
    assert fields["2t"][0] == 30.0                                 # input not modified


def test_empty_tables_change_nothing(monkeypatch):
    monkeypatch.setattr(uc, "INPUT_TABLES", {})
    monkeypatch.setattr(uc, "TMRT_TABLES", {})
    monkeypatch.setattr(uc, "SHADE_TABLES", {})
    fields = {"2t": np.array([30.0]), "2d": np.array([25.0]), "10u": np.array([1.0]), "10v": np.array([1.0])}
    out = uc.adjust_inputs(fields, dt.datetime(2026, 1, 1, 6), np.zeros(1), np.full(1, 105.0), np.ones(1))
    assert all(np.allclose(out[k], fields[k]) for k in fields)
    assert np.allclose(uc.tmrt_sun_delta(np.array([0.5]), np.array([0.5])), 0.0)
    assert np.allclose(uc.tmrt_shade_delta(np.array([0.5]), np.array([0.5])), 0.0)


def test_tmrt_delta_bilinear_and_zero_at_night(monkeypatch):
    monkeypatch.setattr(uc, "TMRT_MU0", (0.25, 0.75))
    monkeypatch.setattr(uc, "TMRT_KT", (0.25, 0.75))
    monkeypatch.setattr(uc, "TMRT_TABLES", {3: ((0.0, -2.0), (-2.0, -4.0)), 6: ((0.0, -4.0), (-4.0, -8.0))})
    mu0, kt = np.array([0.5, 0.75, 0.9, 0.01]), np.array([0.5, 0.75, 0.2, 0.5])
    assert np.allclose(uc.tmrt_sun_delta(mu0, kt), [-2.0, -4.0, -2.0, 0.0])   # centre, corner, clamped edge, night
    assert np.allclose(uc.tmrt_sun_delta(mu0, kt, 6.0), [-4.0, -8.0, -4.0, 0.0])  # the 6 h table
    assert np.allclose(uc.tmrt_sun_delta(mu0, kt, 4.0), uc.tmrt_sun_delta(mu0, kt, 3.0))  # nearest window
    monkeypatch.setattr(uc, "SHADE_TABLES", {3: ((0.0, -1.0), (-1.0, -2.0))})
    assert np.allclose(uc.tmrt_shade_delta(mu0, kt), [-1.0, -2.0, -1.0, 0.0])    # same lookup, own table


def test_shipped_tables_are_well_formed():
    for reg in uc.INPUT_TABLES.values():
        la0, la1, lo0, lo1 = reg["box"]
        assert la0 < la1 and lo0 < lo1
        hours = [r[0] for r in reg["table"]]
        assert hours == sorted(hours) and all(0 <= h < 24 for h in hours)
        assert all(abs(v) < 5 for r in reg["table"] for v in r[1:])
    assert set(uc.TMRT_TABLES) <= {3, 6} and set(uc.SHADE_TABLES) <= {3, 6}
    for tab in (*uc.TMRT_TABLES.values(), *uc.SHADE_TABLES.values()):
        assert len(tab) == len(uc.TMRT_MU0)
        assert all(len(row) == len(uc.TMRT_KT) for row in tab)
        assert all(abs(v) < 15 for row in tab for v in row)


def test_shade_offset_is_never_positive_and_manifest_names_it():
    # our shade Tmrt is too warm (too much diffuse light from the Erbs split), so the table only lowers it
    assert all(v <= 0 for tab in uc.SHADE_TABLES.values() for row in tab for v in row)
    assert "tmrt_shade" in uc.manifest_entry() and uc.manifest_entry()["version"] == uc.UTCI_CORRECTION_VERSION
