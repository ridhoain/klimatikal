"""Tests for indicators.py. Every expected number below was worked out by hand (see the comments),
not copied from the code's output. Run from this folder: python -m pytest test_indicators.py"""
import datetime as dt

import numpy as np
import pytest

import indicators as ind

NAN = np.nan


def days(start: str, n: int):
    d0 = np.datetime64(start, "D")
    return d0 + np.arange(n)


def year_series(year: int, fill: float = 0.0):
    """Dates and a constant series for one full calendar year."""
    n = 366 if (year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)) else 365
    return days(f"{year}-01-01", n), np.full(n, fill, dtype=float)


def one_period(series, start="2001-01-01"):
    """Treat a short series as one 'month' with min_valid=0 so only the arithmetic is tested."""
    s = np.asarray(series, dtype=float)
    return s, ind.make_periods(days(start, len(s)), "month")


# ------------------------------------------------------------------ dates and periods

def test_dates_must_be_consecutive_days():
    with pytest.raises(ValueError, match="consecutive"):
        ind.check_daily(np.array(["2001-01-01", "2001-01-03"], dtype="datetime64[D]"))
    with pytest.raises(ValueError, match="consecutive"):          # a duplicate day
        ind.check_daily(np.array(["2001-01-01", "2001-01-01"], dtype="datetime64[D]"))


def test_year_and_month_labels_and_expected_days():
    d = days("2000-12-30", 5)      # 30, 31 Dec 2000, then 1, 2, 3 Jan 2001
    p = ind.make_periods(d, "month")
    assert list(p.labels) == [200012, 200101]
    assert list(p.expected) == [31, 31]
    assert [(s.start, s.stop) for s in p.slices] == [(0, 2), (2, 5)]
    py = ind.make_periods(days("2000-01-01", 366 + 365), "year")
    assert list(py.labels) == [2000, 2001] and list(py.expected) == [366, 365]    # 2000 is a leap year


def test_season_wrapping_new_year_labelled_by_ending_year():
    d = days("2019-10-30", 200)    # 30 Oct 2019 to 16 May 2020
    p = ind.make_periods(d, "season", season=(11, 3))
    assert list(p.labels) == [2020]
    s = p.slices[0]
    assert d[s.start] == np.datetime64("2019-11-01") and d[s.stop - 1] == np.datetime64("2020-03-31")
    # Nov 30 + Dec 31 + Jan 31 + Feb 29 (2020 is a leap year) + Mar 31 = 152
    assert p.expected[0] == 152 and s.stop - s.start == 152


def test_season_inside_one_year():
    d = days("2001-01-01", 365)
    p = ind.make_periods(d, "season", season=(6, 8))      # Jun-Aug = 30+31+31 = 92
    assert list(p.labels) == [2001] and p.expected[0] == 92


def test_season_requires_months():
    with pytest.raises(ValueError, match="season"):
        ind.make_periods(days("2001-01-01", 10), "season")


def test_length_mismatch_and_negative_values_rejected():
    p = ind.make_periods(days("2001-01-01", 31), "month")
    with pytest.raises(ValueError, match="31"):
        ind.rx1day(np.zeros(30), p)
    with pytest.raises(ValueError, match="negative"):
        ind.rx1day(np.full(31, -9999.0), p)


# ------------------------------------------------------------------ wet days and totals

def test_wet_day_frequency_threshold_is_inclusive_and_missing_is_excluded():
    # valid: 0, 0.5, 1.0, 2, 0, 5, 0.99, 3, 0 = 9 days (one NaN dropped)
    # wet (>= 1.0): 1.0, 2, 5, 3 = 4  ->  4 / 9
    pr, p = one_period([0, 0.5, 1.0, 2, 0, NAN, 5, 0.99, 3, 0])
    assert ind.wet_day_frequency(pr, p, min_valid=0)[0] == pytest.approx(4 / 9)


def test_prcptot_counts_only_wet_days():
    # wet days: 1.0 + 2 + 5 + 3 = 11   (0.5 and 0.99 are dry days and do not count)
    pr, p = one_period([0, 0.5, 1.0, 2, 0, NAN, 5, 0.99, 3, 0])
    assert ind.prcptot(pr, p, min_valid=0)[0] == pytest.approx(11.0)


def test_period_total_not_scaled_for_missing_days():
    pr, p = one_period([1, 2, NAN, 4])      # 1 + 2 + 4 = 7, not 7 * 4/3
    assert ind.period_total(pr, p, min_valid=0)[0] == 7.0
    assert ind.n_valid(pr, p)[0] == 3


# ------------------------------------------------------------------ Rx1day, Rx5day

def test_rx1day():
    pr, p = one_period([1, 2, 0, 3, 9.5, NAN, 0.2])
    assert ind.rx1day(pr, p, min_valid=0)[0] == 9.5


def test_rx5day_hand_checked_windows():
    # series 1 2 0 3 4 0 0 6 0 1 ; window sums:
    # 1+2+0+3+4=10  2+0+3+4+0=9  0+3+4+0+0=7  3+4+0+0+6=13  4+0+0+6+0=10  0+0+6+0+1=7   max = 13
    pr, p = one_period([1, 2, 0, 3, 4, 0, 0, 6, 0, 1])
    assert ind.rx5day(pr, p, min_valid=0)[0] == 13.0


def test_rx5day_skips_windows_with_a_missing_day():
    # 9 9 9 NaN 1 1 1 1 1 : windows holding the NaN (indices 0-4 .. 3-7) are skipped; the only
    # complete windows are indices 4-8 = 5 -> and nothing else. So Rx5day = 5, not 9+9+9+1.
    pr, p = one_period([9, 9, 9, NAN, 1, 1, 1, 1, 1])
    assert ind.rx5day(pr, p, min_valid=0)[0] == 5.0


def test_rx5day_needs_five_days():
    pr, p = one_period([1, 2, 3])
    assert np.isnan(ind.rx5day(pr, p, min_valid=0)[0])


def test_rx5day_window_does_not_cross_months():
    # Last 3 days of Jan 2001 = 10 each, first 3 days of Feb = 10 each. A window across the month
    # boundary would be 50; windows inside each month give 30 (Jan: 3 tens + 2 zeros) and 30 (Feb).
    d = days("2001-01-01", 59)       # Jan (31) + Feb (28)
    pr = np.zeros(59)
    pr[28:34] = 10.0
    p = ind.make_periods(d, "month")
    out = ind.rx5day(pr, p, min_valid=0)
    assert list(out) == [30.0, 30.0]


# ------------------------------------------------------------------ spells

def test_cdd_and_cwd_hand_checked():
    # 0 0 2 3 0 0 0 1 1 1 1 0 ; dry (< 1): runs 2, 3, 1 -> CDD 3 ; wet (>= 1): runs 2 (2,3), 4 (1,1,1,1) -> CWD 4
    pr, p = one_period([0, 0, 2, 3, 0, 0, 0, 1, 1, 1, 1, 0])
    assert ind.cdd(pr, p, min_valid=0)[0] == 3
    assert ind.cwd(pr, p, min_valid=0)[0] == 4


def test_missing_day_breaks_a_spell():
    # 0 0 NaN 0 0 0 : if the NaN were treated as dry the run would be 6; as a break it is 3
    pr, p = one_period([0, 0, NAN, 0, 0, 0])
    assert ind.cdd(pr, p, min_valid=0)[0] == 3


def test_spells_do_not_cross_year_boundary():
    # 2001: wet (2 mm) except the last 3 days dry; 2002: first 4 days dry then wet.
    d1, a = year_series(2001, 2.0)
    d2, b = year_series(2002, 2.0)
    a[-3:] = 0.0
    b[:4] = 0.0
    pr = np.concatenate([a, b])
    p = ind.make_periods(np.concatenate([d1, d2]), "year")
    assert list(ind.cdd(pr, p)) == [3, 4]                 # not 7
    assert list(ind.cwd(pr, p)) == [365 - 3, 365 - 4]     # 362 and 361


# ------------------------------------------------------------------ R95p

def test_r95p_hand_checked_threshold_and_sum():
    # Baseline year 2001: wet days 1, 2, ..., 100 mm on the first 100 days, dry after.
    # 95th percentile, linear interpolation: position (100-1)*0.95 = 94.05 (0-based) -> between the
    # 95th value (95) and the 96th (96): 95 + 0.05 = 95.05.
    db, base = year_series(2001)
    base[:100] = np.arange(1, 101)
    # Analysis year 2002: days of 50, 96, 120 mm and one of exactly 95.05 (not strictly above).
    da, ana = year_series(2002)
    ana[10], ana[20], ana[30] = 50.0, 96.0, 120.0
    ana[40] = 95.05
    dates = np.concatenate([db, da])
    pr = np.concatenate([base, ana])
    thr = ind.wet_day_percentile(pr, dates, base=(2001, 2001), q=95)
    assert thr == pytest.approx(95.05)
    p = ind.make_periods(dates, "year")
    out = ind.r95p(pr, p, thr)
    assert out[1] == pytest.approx(96.0 + 120.0)           # 50 and 95.05 are not above 95.05 (floating point: 95.05 <= thr)
    # baseline year itself: wet days above 95.05 are 96, 97, 98, 99, 100 = 490
    assert out[0] == pytest.approx(96 + 97 + 98 + 99 + 100)


def test_r95p_nan_when_baseline_has_too_few_wet_days():
    db, base = year_series(2001)
    base[:10] = 5.0                                         # only 10 wet days
    thr = ind.wet_day_percentile(base, db, base=(2001, 2001), min_wet_days=30)
    assert np.isnan(thr)
    p = ind.make_periods(db, "year")
    assert np.isnan(ind.r95p(base, p, thr)[0])


def test_percentile_baseline_must_overlap_data():
    d, a = year_series(2001)
    with pytest.raises(ValueError, match="baseline"):
        ind.wet_day_percentile(a, d, base=(1991, 2020 - 30))


# ------------------------------------------------------------------ valid-day rule

def test_period_below_valid_fraction_is_nan_not_filled():
    d, a = year_series(2001, 1.0)
    a[:100] = NAN                                           # 265 / 365 = 72.6 % valid
    p = ind.make_periods(d, "year")
    assert np.isnan(ind.rx1day(a, p, min_valid=0.9)[0])
    assert np.isnan(ind.cdd(a, p, min_valid=0.9)[0])
    assert ind.rx1day(a, p, min_valid=0.7)[0] == 1.0        # allowed when the threshold is lowered
    assert ind.n_valid(a, p)[0] == 265


def test_short_series_cannot_pass_as_a_full_period():
    # 20 days of data in a 31-day month is 64.5 %, so NaN at 0.9 even though no day is NaN
    pr = np.ones(20)
    p = ind.make_periods(days("2001-01-01", 20), "month")
    assert np.isnan(ind.rx1day(pr, p, min_valid=0.9)[0])


# ------------------------------------------------------------------ grids

def test_trailing_axes_are_independent_and_ocean_cells_stay_nan():
    d, a = year_series(2001, 0.0)
    pr = np.stack([a, a, a], axis=1)                        # three cells
    pr[10, 0] = 30.0                                        # cell 0: one 30 mm day
    pr[:, 1] = 2.0                                          # cell 1: wet all year
    pr[:, 2] = NAN                                          # cell 2: ocean
    p = ind.make_periods(d, "year")
    assert list(ind.rx1day(pr, p)[0, :2]) == [30.0, 2.0]
    assert np.isnan(ind.rx1day(pr, p)[0, 2]) and np.isnan(ind.cdd(pr, p)[0, 2])
    # cell 0 is dry on days 0-9 (10 days), wet on day 10, dry on days 11-364 (354 days): longest dry run 354
    assert list(ind.cdd(pr, p)[0, :2]) == [354, 0]
    assert list(ind.cwd(pr, p)[0, :2]) == [1, 365]
    assert ind.rx5day(pr, p)[0, 0] == 30.0 and ind.rx5day(pr, p)[0, 1] == 10.0


# ------------------------------------------------------------------ monthly climatology and anomaly

def _three_januaries():
    # Jan 2001 = 1 mm/day, 2002 = 2 mm/day, 2003 = 3 mm/day; every other month dry.
    parts, dates = [], []
    for y, v in ((2001, 1.0), (2002, 2.0), (2003, 3.0)):
        d, a = year_series(y)
        a[:31] = v
        dates.append(d); parts.append(a)
    return np.concatenate(dates), np.concatenate(parts)


def test_monthly_totals_climatology_and_anomaly_hand_checked():
    dates, pr = _three_januaries()
    p = ind.make_periods(dates, "month")
    tot = ind.period_total(pr, p)
    jan = {int(lb): tot[i] for i, lb in enumerate(p.labels)}
    assert (jan[200101], jan[200201], jan[200301]) == (31.0, 62.0, 93.0)
    clim = ind.monthly_climatology(tot, p.labels, base=(2001, 2003))
    # January: mean (31+62+93)/3 = 62 ; p10 = 31 + 0.2*(62-31) = 37.2 ; p90 = 62 + 0.8*(93-62) = 86.8
    assert clim["mean"][0] == pytest.approx(62.0)
    assert clim["p10"][0] == pytest.approx(37.2)
    assert clim["p90"][0] == pytest.approx(86.8)
    assert clim["n_years"][0] == 3 and clim["mean"][1] == 0.0
    an = ind.monthly_anomaly(tot, p.labels, clim["mean"])
    i = list(p.labels).index(200301)
    assert an["mm"][i] == pytest.approx(31.0)               # 93 - 62
    assert an["pct"][i] == pytest.approx(50.0)              # 93 / 62 - 1 = 0.5
    j = list(p.labels).index(200302)
    assert an["mm"][j] == 0.0 and np.isnan(an["pct"][j])    # February mean is 0, so no percentage


def test_climatology_uses_only_baseline_years():
    dates, pr = _three_januaries()
    p = ind.make_periods(dates, "month")
    tot = ind.period_total(pr, p)
    clim = ind.monthly_climatology(tot, p.labels, base=(2001, 2002))
    assert clim["mean"][0] == pytest.approx(46.5) and clim["n_years"][0] == 2     # (31+62)/2


# ------------------------------------------------------------------ dekads to months

def _dekad_dates(*months):
    """First days of the three dekads of each (year, month) given."""
    return np.array([f"{y}-{m:02d}-{dd:02d}" for y, m in months for dd in (1, 11, 21)], dtype="datetime64[D]")


def test_monthly_from_dekads_hand_checked():
    # Jan 2001: 10 + 20 + 30 = 60 ; Feb 2001: 5 + 5 + 5 = 15
    labels, tot = ind.monthly_from_dekads([10, 20, 30, 5, 5, 5], _dekad_dates((2001, 1), (2001, 2)))
    assert list(labels) == [200101, 200102] and list(tot) == [60.0, 15.0]


def test_dekad_total_equals_daily_total():
    # January with 1 mm on days 1-10, 2 mm on days 11-20, 3 mm on days 21-31 (11 days):
    # dekads 10, 20, 33 -> 63 ; the daily route gives 10*1 + 10*2 + 11*3 = 63
    daily = np.concatenate([np.full(10, 1.0), np.full(10, 2.0), np.full(11, 3.0)])
    p = ind.make_periods(days("2001-01-01", 31), "month")
    assert ind.period_total(daily, p)[0] == 63.0
    _, tot = ind.monthly_from_dekads([10, 20, 33], _dekad_dates((2001, 1)))
    assert tot[0] == 63.0


def test_missing_or_incomplete_dekads_give_nan_not_a_scaled_total():
    # March has a NaN dekad, April has only two dekads present, May is complete (3 + 3 + 3 = 9)
    dates = np.concatenate([_dekad_dates((2001, 3)), _dekad_dates((2001, 4))[:2], _dekad_dates((2001, 5))])
    labels, tot = ind.monthly_from_dekads([4, np.nan, 4, 6, 6, 3, 3, 3], dates)
    assert list(labels) == [200103, 200104, 200105]
    assert np.isnan(tot[0]) and np.isnan(tot[1]) and tot[2] == 9.0


def test_gap_between_months_is_allowed_so_two_files_can_be_joined():
    dates = np.concatenate([_dekad_dates((2020, 12)), _dekad_dates((2025, 2))])
    labels, tot = ind.monthly_from_dekads([1, 1, 1, 2, 2, 2], dates)
    assert list(labels) == [202012, 202502] and list(tot) == [3.0, 6.0]


def test_dekad_dates_are_validated():
    ok = _dekad_dates((2001, 1))
    with pytest.raises(ValueError, match="1st, 11th or 21st"):
        ind.monthly_from_dekads([1, 1, 1], np.array(["2001-01-01", "2001-01-05", "2001-01-21"], dtype="datetime64[D]"))
    with pytest.raises(ValueError, match="strictly increasing"):
        ind.monthly_from_dekads([1, 1, 1], ok[[0, 0, 2]])
    with pytest.raises(ValueError, match="strictly increasing"):
        ind.monthly_from_dekads([1, 1, 1], ok[[1, 0, 2]])
    with pytest.raises(ValueError, match="same length"):
        ind.monthly_from_dekads([1, 1], ok)
    with pytest.raises(ValueError, match="negative"):
        ind.monthly_from_dekads([1, -9999, 1], ok)


def test_dekad_months_feed_climatology_and_anomaly():
    # Three Januaries as dekads: 31 = 10+10+11, 62 = 20+20+22, 93 = 30+30+33 (same numbers as the daily test)
    months = [(2001, 1), (2002, 1), (2003, 1)]
    labels, tot = ind.monthly_from_dekads([10, 10, 11, 20, 20, 22, 30, 30, 33], _dekad_dates(*months))
    assert list(tot) == [31.0, 62.0, 93.0]
    clim = ind.monthly_climatology(tot, labels, base=(2001, 2003))
    assert clim["mean"][0] == pytest.approx(62.0) and clim["p10"][0] == pytest.approx(37.2)   # same hand values as above
    an = ind.monthly_anomaly(tot, labels, clim["mean"])
    assert an["mm"][2] == pytest.approx(31.0) and an["pct"][2] == pytest.approx(50.0)


def _jan_labels(*years):
    return np.array([y * 100 + 1 for y in years])


def test_percentile_rank_hand_checked():
    # Baseline Januaries 31, 62, 93 (3 years). Rank = 100 * (below + half of equal) / 3:
    #   93 -> (2 + 0.5)/3 = 83.33 ; 62 -> (1 + 0.5)/3 = 50 ; 31 -> (0 + 0.5)/3 = 16.67
    #   100 (above all) -> 3/3 = 100 ; 0 (below all) -> 0
    labels = _jan_labels(2001, 2002, 2003, 2004, 2005)
    tot = np.array([31.0, 62.0, 93.0, 100.0, 0.0])
    r = ind.monthly_percentile_rank(tot, labels, base=(2001, 2003), min_years=3)
    assert r == pytest.approx([100 / 6, 50.0, 250 / 3, 100.0, 0.0])


def test_percentile_rank_ties_count_half_in_dry_months():
    # Baseline 0, 0, 0, 10: a dry-month total of 0 is below none and equals three -> 1.5/4 = 37.5 ;
    # 10 is above three and equals one -> 3.5/4 = 87.5
    labels = _jan_labels(2001, 2002, 2003, 2004, 2005, 2006)
    tot = np.array([0.0, 0.0, 0.0, 10.0, 0.0, 10.0])
    r = ind.monthly_percentile_rank(tot, labels, base=(2001, 2004), min_years=4)
    assert r[4] == pytest.approx(37.5) and r[5] == pytest.approx(87.5)


def test_percentile_rank_needs_enough_baseline_years_and_valid_totals():
    labels = _jan_labels(2001, 2002, 2003, 2004)
    tot = np.array([31.0, 62.0, 93.0, np.nan])
    assert np.isnan(ind.monthly_percentile_rank(tot, labels, base=(2001, 2003))).all()          # default min_years=20 > 3
    r = ind.monthly_percentile_rank(tot, labels, base=(2001, 2003), min_years=3)
    assert np.isnan(r[3]) and not np.isnan(r[:3]).any()                                          # NaN total stays NaN


def test_percentile_rank_only_looks_at_the_same_calendar_month_and_the_baseline_years():
    # Jan 2001/2002 = 10, 20 ; Feb 2001/2002 = 500, 900 ; baseline 2001-2002, min_years 2
    labels = np.array([200101, 200102, 200201, 200202])
    tot = np.array([10.0, 500.0, 20.0, 900.0])
    r = ind.monthly_percentile_rank(tot, labels, base=(2001, 2002), min_years=2)
    assert r == pytest.approx([25.0, 25.0, 75.0, 75.0])         # each is 0.5 or 1.5 out of 2 within its own month
    assert np.isnan(ind.monthly_percentile_rank(tot, labels, base=(1991, 1992), min_years=1)).all()   # no baseline data


def test_percentile_rank_on_a_grid():
    labels = _jan_labels(2001, 2002, 2003)
    tot = np.array([[1.0, 5.0, np.nan], [2.0, 5.0, np.nan], [3.0, 5.0, np.nan]])        # cell 1 is constant, cell 2 ocean
    r = ind.monthly_percentile_rank(tot, labels, base=(2001, 2003), min_years=3)
    assert r[:, 0] == pytest.approx([100 / 6, 50.0, 250 / 3])
    assert r[:, 1] == pytest.approx([50.0, 50.0, 50.0])         # all equal: 1.5 / 3
    assert np.isnan(r[:, 2]).all()


def test_dekads_on_a_grid_keep_cells_independent():
    v = np.array([[1.0, 2.0, NAN], [1.0, 2.0, NAN], [1.0, 2.0, NAN]])     # (3 dekads, 3 cells); cell 2 is ocean
    _, tot = ind.monthly_from_dekads(v, _dekad_dates((2001, 1)))
    assert tot.shape == (1, 3) and tot[0, 0] == 3.0 and tot[0, 1] == 6.0 and np.isnan(tot[0, 2])


def test_every_indicator_has_a_versioned_definition():
    for name in ("monthly_total", "monthly_total_from_dekads", "monthly_climatology", "monthly_anomaly", "monthly_percentile_rank", "wet_day_frequency", "prcptot",
                 "rx1day", "rx5day", "r95p", "cdd", "cwd"):
        d = ind.DEFINITIONS[name]
        assert d["version"].count(".") == 2 and d["text"] and d["unit"] and d["departures"]


def test_same_input_gives_same_output():
    dates, pr = _three_januaries()
    p = ind.make_periods(dates, "year")
    assert np.array_equal(ind.rx5day(pr, p), ind.rx5day(pr.copy(), p), equal_nan=True)
    assert isinstance(dt.date(2001, 1, 1), dt.date)          # keeps the dt import honest for the lint
