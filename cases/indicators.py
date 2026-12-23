"""Rainfall indicators for run_case: pure numpy, no I/O, no network.

Every function takes daily precipitation `pr` (mm/day) with time on axis 0 and any number of
trailing axes (a single point, a list of locations, or a lat/lon grid), plus a `Periods` object
that says which days belong to which year, month or season. NaN means missing.

Rules (docs/strategy.md, data and method rules):
  * Missing days are never filled. A period with a valid-day fraction below `min_valid` gives NaN.
    Sums over a period with some missing days (within `min_valid`) are NOT scaled up, so they
    under-count; read `n_valid` next to them.
  * A missing day breaks a dry or wet spell (spells count only observed days).
  * Definitions follow ETCCDI where stated; departures are listed in DEFINITIONS[...]["departures"]
    and must be copied into the case study's methods note.
  * Each definition has a version. Change a definition, bump its version.
"""
from __future__ import annotations

import calendar
import datetime as dt
import warnings
from dataclasses import dataclass

import numpy as np

# Wet day and its threshold: ETCCDI uses RR >= 1 mm.
WET_DAY_MM = 1.0
MIN_VALID = 0.9

DEFINITIONS = {
    "monthly_total": {
        "version": "1.0.0", "unit": "mm",
        "text": "Sum of daily precipitation in a calendar month.",
        "departures": "Not scaled for missing days; NaN if valid days are below the minimum fraction.",
    },
    "monthly_total_from_dekads": {
        "version": "1.0.0", "unit": "mm",
        "text": "Monthly total as the sum of the three CHIRPS dekads of the month (days 1-10, 11-20, 21-end).",
        "departures": "NaN if any of the three dekads is missing; months with fewer than three dekads present are NaN, never scaled up. CHIRPS3 dekad sums equal the sum of its daily values (checked for 1991, max difference 0.0001 mm).",
    },
    "monthly_climatology": {
        "version": "1.0.0", "unit": "mm",
        "text": "Mean, 10th and 90th percentile of the monthly totals of one calendar month over the baseline years.",
        "departures": "Percentiles use linear interpolation between order statistics (numpy default, Hyndman-Fan type 7).",
    },
    "monthly_anomaly": {
        "version": "1.0.0", "unit": "mm and %",
        "text": "Monthly total minus the baseline mean for that calendar month, and as a percentage of that mean.",
        "departures": "Percentage is NaN where the baseline mean is below 1 mm.",
    },
    "monthly_percentile_rank": {
        "version": "1.0.0", "unit": "percent (0 to 100)",
        "text": "Where a month's total falls among the baseline totals of the same calendar month: 100 * (number of baseline years below + half the number equal) / baseline years.",
        "departures": "Mid-rank for ties (matters for dry months with zero totals). NaN when fewer than min_years (default 20) baseline years are valid. A year inside the baseline is ranked against a sample that includes itself.",
    },
    "wet_day_frequency": {
        "version": "1.0.0", "unit": "fraction of valid days",
        "text": "Share of valid days in the period with precipitation >= the wet-day threshold (1 mm).",
        "departures": "Not an ETCCDI index by this name; it is the count of wet days divided by valid days.",
    },
    "prcptot": {
        "version": "1.0.0", "unit": "mm",
        "text": "ETCCDI PRCPTOT: total precipitation on wet days (>= 1 mm) in the period.",
        "departures": "Not scaled for missing days.",
    },
    "rx1day": {
        "version": "1.0.0", "unit": "mm",
        "text": "ETCCDI Rx1day: highest daily precipitation in the period.",
        "departures": "Daily CHIRPS is the pentad total spread over days with ERA5 or IMERG timing, so the day on which the maximum falls is not observed.",
    },
    "rx5day": {
        "version": "1.0.0", "unit": "mm",
        "text": "ETCCDI Rx5day: highest sum of precipitation over 5 consecutive days in the period.",
        "departures": "Windows lie wholly inside the period (no window spans two years, months or seasons); a window with a missing day is skipped.",
    },
    "r95p": {
        "version": "1.0.0", "unit": "mm",
        "text": "ETCCDI R95p: precipitation on wet days above the 95th percentile of baseline wet-day precipitation, summed over the period.",
        "departures": "Percentile is taken once over all baseline wet days (linear interpolation), without the ETCCDI bootstrap for years inside the baseline; NaN if the baseline has fewer wet days than min_wet_days.",
    },
    "cdd": {
        "version": "1.0.0", "unit": "days",
        "text": "ETCCDI CDD: longest run of consecutive days with precipitation below the wet-day threshold (1 mm) in the period.",
        "departures": "A missing day ends a run. Runs do not cross period boundaries. Daily CHIRPS timing makes run lengths a method result as much as a weather result.",
    },
    "cwd": {
        "version": "1.0.0", "unit": "days",
        "text": "ETCCDI CWD: longest run of consecutive days with precipitation at or above the wet-day threshold (1 mm) in the period.",
        "departures": "A missing day ends a run. Runs do not cross period boundaries. CHC notes that disaggregation can create artificial wet runs.",
    },
}


# ---------------------------------------------------------------- periods

def check_daily(dates) -> np.ndarray:
    """Return dates as datetime64[D]; raise if they are not strictly consecutive days."""
    d = np.asarray(dates).astype("datetime64[D]")
    if d.ndim != 1 or d.size == 0:
        raise ValueError("dates must be a non-empty 1-D array")
    step = np.diff(d).astype("int64")
    if not np.all(step == 1):
        bad = int(np.argmax(step != 1))
        raise ValueError(f"dates are not consecutive days (first break after {d[bad]})")
    return d


@dataclass(frozen=True)
class Periods:
    """Which days belong to which period.

    labels   sorted unique period labels: year (2020), month (202003) or season (the year in which
             the season ends, so Nov 2019 to Mar 2020 is 2020).
    slices   one slice of the time axis per label (a period is a run of consecutive days).
    expected calendar days in each period (not the days present), so a short series cannot look complete.
    """
    kind: str
    labels: np.ndarray
    slices: tuple
    expected: np.ndarray
    ntime: int


def _season_days(label: int, m0: int, m1: int) -> int:
    y0 = label - 1 if m0 > m1 else label
    start = dt.date(y0, m0, 1)
    end = dt.date(label, m1, calendar.monthrange(label, m1)[1])
    return (end - start).days + 1


def make_periods(dates, kind: str = "year", season: tuple[int, int] | None = None) -> Periods:
    """Group consecutive daily `dates` into years, months or a season.

    kind="season" needs season=(first_month, last_month); the season may wrap the new year.
    Days outside the season are left out. Incomplete periods at either end are kept (they will
    fail the valid-day test unless min_valid is lowered).
    """
    d = check_daily(dates)
    y = d.astype("datetime64[Y]").astype(int) + 1970
    m = d.astype("datetime64[M]").astype(int) % 12 + 1
    if kind == "year":
        lab = y
    elif kind == "month":
        lab = y * 100 + m
    elif kind == "season":
        if season is None:
            raise ValueError("season=(first_month, last_month) is required for kind='season'")
        m0, m1 = season
        inside = (m >= m0) & (m <= m1) if m0 <= m1 else (m >= m0) | (m <= m1)
        lab = np.where(inside, np.where((m0 > m1) & (m >= m0), y + 1, y), 0)
    else:
        raise ValueError(f"unknown period kind {kind!r}")
    labels, slices, expected = [], [], []
    for lb in np.unique(lab):
        if lb == 0:
            continue
        idx = np.nonzero(lab == lb)[0]
        if not np.all(np.diff(idx) == 1):
            raise ValueError(f"period {lb} is not a run of consecutive days")
        labels.append(int(lb))
        slices.append(slice(int(idx[0]), int(idx[-1]) + 1))
        if kind == "year":
            expected.append(366 if calendar.isleap(int(lb)) else 365)
        elif kind == "month":
            expected.append(calendar.monthrange(int(lb) // 100, int(lb) % 100)[1])
        else:
            expected.append(_season_days(int(lb), season[0], season[1]))
    return Periods(kind, np.array(labels), tuple(slices), np.array(expected), d.size)


def _check(pr, periods: Periods) -> np.ndarray:
    pr = np.asarray(pr, dtype="float64")
    if pr.shape[0] != periods.ntime:
        raise ValueError(f"pr has {pr.shape[0]} days but the periods were built for {periods.ntime}")
    if np.any(pr[~np.isnan(pr)] < 0):
        raise ValueError("negative precipitation; mask fill values to NaN first")
    return pr


def n_valid(pr, periods: Periods) -> np.ndarray:
    """Number of non-missing days per period (shape: periods x trailing axes)."""
    pr = _check(pr, periods)
    return np.stack([(~np.isnan(pr[s])).sum(axis=0) for s in periods.slices]).astype("int64")


def _enough(pr, periods: Periods, min_valid: float) -> np.ndarray:
    """Boolean per period and cell: valid days / expected days >= min_valid."""
    nv = n_valid(pr, periods)
    exp = periods.expected.reshape((-1,) + (1,) * (nv.ndim - 1))
    return nv / exp >= min_valid


def _apply(vals: np.ndarray, ok: np.ndarray) -> np.ndarray:
    return np.where(ok, vals, np.nan)


# ---------------------------------------------------------------- totals, wet days

def period_total(pr, periods: Periods, min_valid: float = MIN_VALID) -> np.ndarray:
    """Sum of valid daily values per period (monthly_total when periods are months)."""
    pr = _check(pr, periods)
    vals = np.stack([np.nansum(pr[s], axis=0) for s in periods.slices])
    return _apply(vals, _enough(pr, periods, min_valid))


def wet_day_frequency(pr, periods: Periods, wet_mm: float = WET_DAY_MM, min_valid: float = MIN_VALID) -> np.ndarray:
    pr = _check(pr, periods)
    out = []
    for s in periods.slices:
        valid = ~np.isnan(pr[s])
        wet = valid & (np.nan_to_num(pr[s], nan=0.0) >= wet_mm)
        with np.errstate(invalid="ignore", divide="ignore"):
            out.append(wet.sum(axis=0) / valid.sum(axis=0))
    return _apply(np.stack(out), _enough(pr, periods, min_valid))


def prcptot(pr, periods: Periods, wet_mm: float = WET_DAY_MM, min_valid: float = MIN_VALID) -> np.ndarray:
    pr = _check(pr, periods)
    wetonly = np.where(pr >= wet_mm, pr, 0.0)
    wetonly = np.where(np.isnan(pr), np.nan, wetonly)
    vals = np.stack([np.nansum(wetonly[s], axis=0) for s in periods.slices])
    return _apply(vals, _enough(pr, periods, min_valid))


# ---------------------------------------------------------------- extremes

def rx1day(pr, periods: Periods, min_valid: float = MIN_VALID) -> np.ndarray:
    pr = _check(pr, periods)
    vals = np.stack([np.fmax.reduce(pr[s], axis=0) for s in periods.slices])   # fmax ignores NaN
    return _apply(vals, _enough(pr, periods, min_valid))


def rx5day(pr, periods: Periods, min_valid: float = MIN_VALID) -> np.ndarray:
    pr = _check(pr, periods)
    out = []
    for s in periods.slices:
        seg = pr[s]
        if seg.shape[0] < 5:
            out.append(np.full(seg.shape[1:], np.nan))
            continue
        win = np.lib.stride_tricks.sliding_window_view(seg, 5, axis=0)   # (T-4, ..., 5)
        sums = win.sum(axis=-1)                                            # NaN if any day missing
        out.append(np.fmax.reduce(sums, axis=0))
    return _apply(np.stack(out), _enough(pr, periods, min_valid))


def wet_day_percentile(pr, dates, base: tuple[int, int], q: float = 95.0, wet_mm: float = WET_DAY_MM,
                       min_wet_days: int = 30) -> np.ndarray:
    """q-th percentile of wet-day precipitation over the baseline years (inclusive).

    Returns one value per trailing cell; NaN where the baseline has fewer than min_wet_days wet days.
    """
    pr = np.asarray(pr, dtype="float64")
    d = check_daily(dates)
    if pr.shape[0] != d.size:
        raise ValueError("pr and dates differ in length")
    y = d.astype("datetime64[Y]").astype(int) + 1970
    inbase = (y >= base[0]) & (y <= base[1])
    if not inbase.any():
        raise ValueError(f"no days inside baseline {base}")
    seg = pr[inbase]
    wetvals = np.where(seg >= wet_mm, seg, np.nan)            # NaN also stays NaN
    n = (~np.isnan(wetvals)).sum(axis=0)
    with warnings.catch_warnings():                           # cells with no wet day at all (ocean) give NaN
        warnings.simplefilter("ignore", RuntimeWarning)
        thr = np.nanpercentile(wetvals, q, axis=0)
    return np.where(n >= min_wet_days, thr, np.nan)


def r95p(pr, periods: Periods, threshold, wet_mm: float = WET_DAY_MM, min_valid: float = MIN_VALID) -> np.ndarray:
    """Sum of precipitation on wet days strictly above `threshold` (from wet_day_percentile)."""
    pr = _check(pr, periods)
    thr = np.asarray(threshold, dtype="float64")
    with np.errstate(invalid="ignore"):
        over = (pr >= wet_mm) & (pr > thr)
    vals = np.stack([np.where(over[s], pr[s], 0.0).sum(axis=0) for s in periods.slices])
    ok = _enough(pr, periods, min_valid) & ~np.isnan(thr)
    return _apply(vals, ok)


# ---------------------------------------------------------------- spells

def _longest_run(cond: np.ndarray, valid: np.ndarray) -> np.ndarray:
    cur = np.zeros(cond.shape[1:], dtype="int64")
    best = np.zeros_like(cur)
    for t in range(cond.shape[0]):
        cur = np.where(cond[t] & valid[t], cur + 1, 0)
        best = np.maximum(best, cur)
    return best


def cdd(pr, periods: Periods, wet_mm: float = WET_DAY_MM, min_valid: float = MIN_VALID) -> np.ndarray:
    pr = _check(pr, periods)
    valid = ~np.isnan(pr)
    dry = np.nan_to_num(pr, nan=np.inf) < wet_mm
    vals = np.stack([_longest_run(dry[s], valid[s]) for s in periods.slices]).astype("float64")
    return _apply(vals, _enough(pr, periods, min_valid))


def cwd(pr, periods: Periods, wet_mm: float = WET_DAY_MM, min_valid: float = MIN_VALID) -> np.ndarray:
    pr = _check(pr, periods)
    valid = ~np.isnan(pr)
    wet = np.nan_to_num(pr, nan=-1.0) >= wet_mm
    vals = np.stack([_longest_run(wet[s], valid[s]) for s in periods.slices]).astype("float64")
    return _apply(vals, _enough(pr, periods, min_valid))


# ---------------------------------------------------------------- dekads to months

def monthly_from_dekads(values, dates) -> tuple[np.ndarray, np.ndarray]:
    """Monthly totals from CHIRPS dekads (mm per dekad), for the climatology and anomaly functions below.

    `dates` is the first day of each dekad (day 1, 11 or 21), strictly increasing; gaps between months are
    allowed (so two files can be joined). Returns (labels, totals): labels are yyyymm for every month that
    appears, totals have shape (months, ...) and are NaN unless all three dekads of the month are present and
    valid. A partial month is never scaled up.
    """
    v = np.asarray(values, dtype="float64")
    d = np.asarray(dates).astype("datetime64[D]")
    if d.ndim != 1 or d.size == 0 or v.shape[0] != d.size:
        raise ValueError("dates must be 1-D and the same length as the first axis of values")
    day = (d - d.astype("datetime64[M]").astype("datetime64[D]")).astype(int) + 1
    if not np.isin(day, (1, 11, 21)).all():
        raise ValueError("dekad dates must be the 1st, 11th or 21st of a month")
    if np.any(np.diff(d).astype(int) <= 0):
        raise ValueError("dekad dates must be strictly increasing (no duplicates, no reordering)")
    if np.any(v[~np.isnan(v)] < 0):
        raise ValueError("negative precipitation; mask fill values to NaN first")
    lab = (d.astype("datetime64[Y]").astype(int) + 1970) * 100 + d.astype("datetime64[M]").astype(int) % 12 + 1
    labels = np.unique(lab)
    totals = []
    for lb in labels:
        idx = np.nonzero(lab == lb)[0]
        totals.append(v[idx].sum(axis=0) if idx.size == 3 else np.full(v.shape[1:], np.nan))   # NaN propagates
    return labels, np.stack(totals)


# ---------------------------------------------------------------- climatology and anomaly

def monthly_climatology(totals, labels, base: tuple[int, int]) -> dict:
    """Mean, p10 and p90 of monthly totals for each calendar month over the baseline years.

    `totals` is period_total(...) for month periods, `labels` the matching month labels (yyyymm).
    Returns arrays shaped (12, ...) under "mean", "p10", "p90", plus "n_years" (12, ...).
    """
    totals = np.asarray(totals, dtype="float64")
    labels = np.asarray(labels)
    yr, mo = labels // 100, labels % 100
    res = {k: [] for k in ("mean", "p10", "p90", "n_years")}
    for m in range(1, 13):
        sel = (mo == m) & (yr >= base[0]) & (yr <= base[1])
        if not sel.any():
            shape = totals.shape[1:]
            for k in ("mean", "p10", "p90"):
                res[k].append(np.full(shape, np.nan))
            res["n_years"].append(np.zeros(shape, dtype="int64"))
            continue
        v = totals[sel]
        n = (~np.isnan(v)).sum(axis=0)
        with warnings.catch_warnings():                       # all-NaN cells (ocean) give NaN, not a warning
            warnings.simplefilter("ignore", RuntimeWarning)
            res["mean"].append(np.nanmean(v, axis=0))
            res["p10"].append(np.nanpercentile(v, 10, axis=0))
            res["p90"].append(np.nanpercentile(v, 90, axis=0))
        res["n_years"].append(n)
    return {k: np.stack(v) for k, v in res.items()}


def monthly_percentile_rank(totals, labels, base: tuple[int, int], min_years: int = 20) -> np.ndarray:
    """Percentile rank (0 to 100) of each month's total within the baseline totals of its calendar month.

    Use it beside (or instead of) the percentage anomaly in dry months, where a small baseline makes the
    percentage explode. Ties count half (mid-rank). NaN where the total is NaN or fewer than `min_years`
    baseline years are valid for that cell. Same shapes as `totals`.
    """
    totals = np.asarray(totals, dtype="float64")
    labels = np.asarray(labels)
    yr, mo = labels // 100, labels % 100
    out = np.full(totals.shape, np.nan)
    for m in range(1, 13):
        tgt = np.nonzero(mo == m)[0]
        sel = (mo == m) & (yr >= base[0]) & (yr <= base[1])
        if tgt.size == 0 or not sel.any():
            continue
        ref = totals[sel][None]                                   # (1, years, ...)
        x = totals[tgt][:, None]                                  # (targets, 1, ...)
        n = (~np.isnan(ref)).sum(axis=1)                          # valid baseline years per cell
        with np.errstate(invalid="ignore"):
            below = (ref < x).sum(axis=1)
            equal = (ref == x).sum(axis=1)
        rank = 100.0 * (below + 0.5 * equal) / np.maximum(n, 1)
        out[tgt] = np.where((n >= min_years) & ~np.isnan(totals[tgt]), rank, np.nan)
    return out


def monthly_anomaly(totals, labels, clim_mean, min_clim_mm: float = 1.0) -> dict:
    """Anomaly of each month's total against the baseline mean of its calendar month.

    Returns "mm" (total - mean) and "pct" (100 * (total / mean - 1), NaN where mean < min_clim_mm).
    """
    totals = np.asarray(totals, dtype="float64")
    mo = np.asarray(labels) % 100
    base = np.asarray(clim_mean, dtype="float64")[mo - 1]
    mm = totals - base
    with np.errstate(invalid="ignore", divide="ignore"):
        pct = np.where(base >= min_clim_mm, 100.0 * (totals / base - 1.0), np.nan)
    return {"mm": mm, "pct": pct}
