"""Tests for the UTCI validation helpers in validation/ (SYNOP decoding, error statistics, grouping)."""
import os
import sys

import numpy as np
import pytest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "validation"))
import synop_check  # noqa: E402
import validate_era5heat  # noqa: E402
from era5heat_cases import CASES  # noqa: E402


def test_synop_temperature_dewpoint_wind_in_knots():
    # Jakarta-style report: iw=4 (knots, measured), 10 kt from 190, T 23.3, Td 22.0
    r = synop_check.parse_synop("AAXX 20004 96749 01558 71910 10233 20220 30095 40107 51015 60344 333 20228=")
    assert r["station"] == "96749" and r["day"] == 20 and r["hour"] == 0
    assert r["t"] == pytest.approx(23.3) and r["td"] == pytest.approx(22.0)
    assert r["wind"] == pytest.approx(10 * 0.514444)
    assert 90 < r["rh"] < 95


def test_synop_negative_metres_per_second_and_rh_group():
    # iw=1 (m/s); T -1.5; humidity reported as 29UUU (RH 64 %)
    r = synop_check.parse_synop("AAXX 05121 94999 32997 80504 11015 29064 39985=")
    assert r["t"] == pytest.approx(-1.5) and r["td"] is None
    assert r["rh"] == 64.0 and r["wind"] == 4.0


def test_synop_missing_and_section_three_ignored():
    # temperature missing (1////); a '1' group after 333 must not be read as air temperature
    r = synop_check.parse_synop("AAXX 20034 96749 21560 73004 1//// 20234 333 10300=")
    assert r["t"] is None and r["td"] == pytest.approx(23.4)


def test_synop_wind_over_99_units_and_unknown_unit():
    r = synop_check.parse_synop("AAXX 20001 96001 11560 70099 00105 10300 20250=")
    assert r["wind"] == 105.0 and r["t"] == pytest.approx(30.0)
    r = synop_check.parse_synop("AAXX 2000/ 96001 11560 70010 10300=")
    assert r["wind"] is None


def test_synop_nil_and_non_synop():
    assert synop_check.parse_synop("AAXX 20004 96749 NIL=") is None
    assert synop_check.parse_synop("METAR WIII 200000Z 19010KT") is None


def test_bilinear_on_north_to_south_axis():
    lat = np.array([1.0, 0.0]); lon = np.array([10.0, 11.0])
    f = np.array([[1.0, 2.0], [3.0, 4.0]])          # row 0 is 1 N
    assert synop_check.bilinear(lat, lon, f, np.array([0.5]), np.array([10.5]))[0] == pytest.approx(2.5)
    assert synop_check.bilinear(lat, lon, f, np.array([1.0]), np.array([10.0]))[0] == pytest.approx(1.0)


def test_stats_ignores_nan_and_counts_shares():
    s = validate_era5heat.stats([1.0, -1.0, 3.0, np.nan])
    assert s["n"] == 3 and s["bias"] == pytest.approx(1.0)
    assert s["rmse"] == pytest.approx(np.sqrt(11 / 3))
    assert s["within1"] == pytest.approx(2 / 3) and s["within2"] == pytest.approx(2 / 3)
    assert validate_era5heat.stats([np.nan]) is None


def test_local_hour_wraps():
    assert validate_era5heat.local_hour_bins(20.0, 120.0) == pytest.approx(4.0)
    assert validate_era5heat.local_hour_bins(6.0, 105.0) == pytest.approx(13.0)


def test_cases_are_well_formed():
    for case, spec in CASES.items():
        n, w, s, e = spec["area"]
        assert n > s and e > w and case.startswith(spec["date"])
        assert synop_check.region_of(case) in synop_check.BLOCKS


DEBUFR_SAMPLE = """MESSAGE TYPE NC000001

004001  YEAR                        2026  YEAR                          YEAR
004004  HOUR                           3  HOUR                          HOUR
004005  MINU                           0  MINUTES                       MINUTES
001198  RPID                       96315  ( 8)CCITT IA5                 REPORT IDENTIFIER
005002  CLAT                        4.93  DEGREES                       LATITUDE (COARSE ACCURACY)
006002  CLON                      114.93  DEGREES                       LONGITUDE (COARSE ACCURACY)
007001  SELV                          15  METERS                        HEIGHT OF STATION
011002  WSPD                         3.1  METERS/SECOND                 WIND SPEED
012101  TMDB                      301.45  DEGREES KELVIN                TEMPERATURE/DRY BULB TEMPERATURE
012103  TMDP                     MISSING  DEGREES KELVIN                DEW POINT TEMPERATURE
020010  TOCC                          88  %                             CLOUD COVER (TOTAL)
012101  TMDB                      290.00  DEGREES KELVIN                (a replicated value, ignored)

 >>> END OF SUBSET <<<

MESSAGE TYPE NC000007

012101  TMDB                      239.15  DEGREES KELVIN                TEMPERATURE

 >>> END OF SUBSET <<<
"""


def test_parse_debufr_keeps_synop_first_values():
    rows = list(synop_check.parse_debufr(DEBUFR_SAMPLE.splitlines()))
    assert len(rows) == 1                                   # the METAR message type is skipped
    r = rows[0]
    assert r["station"] == "96315" and r["hour"] == 3 and r["minute"] == 0
    assert r["t"] == pytest.approx(28.3) and r["td"] is None
    assert r["wind"] == pytest.approx(3.1) and r["tocc"] == 88 and r["height"] == 15


def test_quality_control():
    ok = {"t": 30.0, "td": 24.0, "rh": 70.0, "wind": 3.0}
    assert synop_check.quality_control(ok, 29.0) == (ok, None)
    assert synop_check.quality_control({**ok, "t": 60.0}, 30.0) == (None, "t_range")
    assert synop_check.quality_control(ok, 15.0) == (None, "t_gross")
    o, why = synop_check.quality_control({**ok, "td": 31.0}, 30.0)
    assert why == "td" and o["td"] is None and o["rh"] is None and o["t"] == 30.0
    o, why = synop_check.quality_control({**ok, "wind": 45.0}, 30.0)
    assert why == "wind" and o["wind"] is None


def test_arco_hour_index_and_crop():
    import datetime as dt

    import fetch_arco
    # the ARCO array starts at 1900-01-01 00 UTC (empty until 1940)
    assert fetch_arco.hour_index(dt.datetime(1900, 1, 1, 5)) == 5
    assert fetch_arco.hour_index(dt.datetime(2026, 1, 19)) == 1104936
    lat, lon, sy, sx = fetch_arco.crop_index((8, 95, -11, 141))
    assert lat[0] == 8.0 and lat[-1] == -11.0 and len(lat) == 77
    assert lon[0] == 95.0 and lon[-1] == 141.0 and len(lon) == 185
    assert (sy.start, sx.start) == (328, 380)
