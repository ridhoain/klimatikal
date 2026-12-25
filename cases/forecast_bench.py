"""Klimatikal own forecast benchmark: one method for every forecast product (plan: docs/own-benchmark-plan.md).

This module holds the method. `fetch_bench.py` downloads forecast fields and `bench_run.py` runs a benchmark.
Everything here is pure numpy and is tested in test_forecast_bench.py.

Method 1.0.0, dekad accumulation (benchmark 0):
  period     calendar dekads (days 1-10, 11-20, 21-end of month), the CHIRPS v3 dekads
  lead       whole days from the 00 UTC issue to the first day of the dekad, 0 to 5; the whole dekad must end
             within 15 days of the issue
  forecast   cum(end) - cum(start), where cum is the model's rain accumulated from the issue time (cum(0) = 0);
             6 h buckets are never summed
  grid       the 0.25 degree model grid; the reference is averaged onto it conservatively (overlap-area weights);
             a cell counts if at least half its area holds reference data (land, for CHIRPS)
  baseline   reference climatology for the same dekad of year, 1991-2020, on the same grid
  scores     MAESS = 1 - MAE(fc)/MAE(clim), RMSESS = 1 - RMSE(fc)/RMSE(clim), ACC = corr(fc - clim, obs - clim),
             bias (mm and percent of the observed mean); never combined across scores or products
  areas      region_mean: score of the area-weighted region-mean series; cell_mean: area-weighted mean of the
             per-cell scores. The two are kept apart.
  range      circular moving-block bootstrap over periods, block 3, 2000 resamples, 2.5th and 97.5th percentiles;
             the resample depends only on (seed, row, lead, n), so products on the same periods share it
  rows       all, DJF, MAM, JJA, SON by the month the dekad starts in; rows under 30 periods carry flag small_n
"""

from __future__ import annotations

import datetime as dt
import json
import zlib

import numpy as np

METHOD_VERSION = "1.0.0"
MAX_LEAD_DAYS = 5
MAX_DAYS = 15
BLOCK = 3
N_BOOT = 2000
SEED = 42
MIN_N_FLAG = 30
MIN_REF_FRAC = 0.5
SEASONS = {"all": tuple(range(1, 13)), "DJF": (12, 1, 2), "MAM": (3, 4, 5), "JJA": (6, 7, 8), "SON": (9, 10, 11)}
SCORES = ("MAESS", "RMSESS", "ACC", "bias", "bias_pct")


# ---------------------------------------------------------------- periods and jobs

def dekad_end(start: dt.date) -> dt.date:
    """First day after the dekad that starts on `start` (day 1, 11 or 21)."""
    if start.day not in (1, 11, 21):
        raise ValueError(f"{start} is not a dekad start")
    if start.day < 21:
        return start + dt.timedelta(days=10)
    return dt.date(start.year + (start.month == 12), start.month % 12 + 1, 1)


def dekad_of_year(start: dt.date) -> int:
    """1 to 36."""
    return (start.month - 1) * 3 + (start.day - 1) // 10 + 1


def jobs(dekad_starts, first_init: dt.date | None = None, last_init: dt.date | None = None,
         max_lead: int = MAX_LEAD_DAYS, max_days: int = MAX_DAYS):
    """(init, start, end, lead) for every 00 UTC issue that sees the whole dekad within max_days."""
    out = []
    for s in dekad_starts:
        e = dekad_end(s)
        for k in range(max_lead + 1):
            init = s - dt.timedelta(days=k)
            if (e - init).days > max_days:
                break
            if first_init and init < first_init:
                continue
            if last_init and init > last_init:
                continue
            out.append((init, s, e, k))
    return out


def needed_steps(job_list) -> list:
    """Sorted unique (init, hour) fields to download; hour 0 is never needed (cum(0) = 0)."""
    need = set()
    for init, s, e, _k in job_list:
        for d in ((s - init).days, (e - init).days):
            if d > 0:
                need.add((init, 24 * d))
    return sorted(need)


# ---------------------------------------------------------------- GRIB index parsing

def ecmwf_tp_range(index_text: str) -> tuple[int, int]:
    """(offset, length) of the single `tp` message in an ECMWF open-data .index (JSON lines)."""
    hits = [json.loads(line) for line in index_text.splitlines() if line.strip().startswith("{")]
    hits = [h for h in hits if h.get("param") == "tp"]
    if len(hits) != 1:
        raise ValueError(f"expected one tp message, found {len(hits)}")
    return int(hits[0]["_offset"]), int(hits[0]["_length"])


def gfs_apcp_range(idx_text: str, hour: int) -> tuple[int, int]:
    """(offset, length) of the APCP message accumulated from the issue (`0-N day acc fcst`, N = hour/24) in a
    GFS .idx file. The length runs to the next record's offset."""
    if hour % 24:
        raise ValueError("GFS whole-day accumulations exist only at multiples of 24 h")
    want = f":APCP:surface:0-{hour // 24} day acc fcst:"
    lines = [ln for ln in idx_text.splitlines() if ln.strip()]
    for i, ln in enumerate(lines):
        if want in ln + ":":
            off = int(ln.split(":")[1])
            if i + 1 >= len(lines):
                raise ValueError("APCP is the last record; length unknown")
            return off, int(lines[i + 1].split(":")[1]) - off
    raise ValueError(f"no {want.strip(':')} record")


def to_mm(values, units: str):
    """GRIB precipitation to mm: ECMWF IFS `tp` is in m, AIFS and GFS in kg m-2 (= mm)."""
    u = units.replace("**", "").replace("^", "").strip()
    if u == "m":
        return np.asarray(values, dtype=float) * 1000.0
    if u in ("kg m-2", "kg m2", "kg m-2 s0", "mm"):
        return np.asarray(values, dtype=float)
    raise ValueError(f"unknown precipitation units {units!r}")


# ---------------------------------------------------------------- grids

def overlap_weights(fine_edges, coarse_edges) -> np.ndarray:
    """(n_coarse, n_fine) overlap length of every fine cell with every coarse cell; edges ascending."""
    f0, f1 = fine_edges[:-1], fine_edges[1:]
    c0, c1 = coarse_edges[:-1, None], coarse_edges[1:, None]
    return np.clip(np.minimum(c1, f1) - np.maximum(c0, f0), 0.0, None)


def edges(centres, step: float | None = None) -> np.ndarray:
    """Cell edges of a regular, ascending set of centres (step needed when there is only one centre)."""
    c = np.asarray(centres, dtype=float)
    h = (step if step is not None else c[1] - c[0]) / 2.0
    return np.concatenate([c - h, [c[-1] + h]])


def conservative(field, lat, lon, tlat, tlon, min_frac: float = MIN_REF_FRAC, tstep: float = 0.25):
    """Average a fine field (..., lat, lon) onto coarse centres (tlat, tlon), all ascending, by overlap area
    (target cells tstep wide, lengths in degrees; latitude-area change inside a cell is ignored). NaN marks no data. A coarse cell with less
    than min_frac of its area covered by data is NaN. Returns (mean, covered fraction)."""
    wy = overlap_weights(edges(lat), edges(tlat, tstep))
    wx = overlap_weights(edges(lon), edges(tlon, tstep))
    x = np.asarray(field, dtype=float)
    ok = ~np.isnan(x)
    num = wy @ np.where(ok, x, 0.0) @ wx.T
    cov = wy @ ok.astype(float) @ wx.T
    area = np.outer(wy.sum(1), wx.sum(1))
    frac = cov / area
    with np.errstate(invalid="ignore", divide="ignore"):
        mean = num / cov
    return np.where(frac >= min_frac, mean, np.nan), frac


# ---------------------------------------------------------------- scores

def scores(fc, ob, cl, axis: int = 0) -> dict:
    """Scores along `axis` (periods). Inputs (n,) or (n, cells), or with leading resample axes; the periods axis
    is removed from the result."""
    fc, ob, cl = (np.asarray(a, dtype=float) for a in (fc, ob, cl))
    err, cerr = fc - ob, cl - ob
    fa, oa = fc - cl, ob - cl
    fa_c, oa_c = fa - fa.mean(axis, keepdims=True), oa - oa.mean(axis, keepdims=True)
    den = np.sqrt((fa_c ** 2).sum(axis) * (oa_c ** 2).sum(axis))
    with np.errstate(invalid="ignore", divide="ignore"):
        acc = np.where(den > 0, (fa_c * oa_c).sum(axis) / np.where(den > 0, den, 1.0), np.nan)
        maess = 1.0 - np.abs(err).mean(axis) / np.abs(cerr).mean(axis)
        rmsess = 1.0 - np.sqrt((err ** 2).mean(axis)) / np.sqrt((cerr ** 2).mean(axis))
        bias_pct = 100.0 * err.mean(axis) / ob.mean(axis)
    return {"MAESS": maess, "RMSESS": rmsess, "ACC": acc, "bias": err.mean(axis), "bias_pct": bias_pct}


def block_indices(n: int, key: str, n_boot: int = N_BOOT, block: int = BLOCK, seed: int = SEED) -> np.ndarray:
    """(n_boot, n) circular moving-block resamples. The same (key, n) always gives the same indices, so every
    product scored on the same periods gets the same resample."""
    rng = np.random.default_rng([seed, zlib.crc32(key.encode()), n])
    nb = int(np.ceil(n / block))
    st = rng.integers(0, n, (n_boot, nb))
    return ((st[:, :, None] + np.arange(block)) % n).reshape(n_boot, -1)[:, :n]


def area_scores(fc, ob, cl, w, kind: str, axis: int = 0) -> dict:
    """fc, ob, cl (..., n, cells) with periods on `axis`; w (cells,) area weights. region_mean or cell_mean
    (see module docstring)."""
    w = np.asarray(w, dtype=float)
    w = w / w.sum()
    if kind == "region_mean":
        return scores(fc @ w, ob @ w, cl @ w, axis)
    if kind == "cell_mean":
        out = {}
        for k, v in scores(fc, ob, cl, axis).items():
            ok = ~np.isnan(v)
            with np.errstate(invalid="ignore", divide="ignore"):
                out[k] = (np.where(ok, v, 0.0) * w).sum(-1) / (ok * w).sum(-1)
        return out
    raise ValueError(kind)


def score_with_range(fc, ob, cl, w, kind: str, key: str, n_boot: int = N_BOOT, chunk: int = 250) -> dict:
    """{score: (value, lo, hi)} with the moving-block bootstrap range. fc, ob, cl (n, cells)."""
    fc, ob, cl = (np.asarray(a, dtype=float) for a in (fc, ob, cl))
    est = area_scores(fc, ob, cl, w, kind)
    ix = block_indices(len(fc), key, n_boot)
    parts = [area_scores(fc[i], ob[i], cl[i], w, kind, axis=1) for i in np.array_split(ix, max(1, n_boot // chunk))]
    out = {}
    for k in SCORES:
        b = np.concatenate([np.atleast_1d(p[k]) for p in parts])
        out[k] = (float(est[k]), float(np.nanpercentile(b, 2.5)), float(np.nanpercentile(b, 97.5)))
    return out


def season_of(start: dt.date) -> str:
    return next(k for k, m in SEASONS.items() if k != "all" and start.month in m)
