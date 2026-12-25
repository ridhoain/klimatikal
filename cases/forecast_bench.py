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

Method 1.1.0 adds ensemble scores (benchmark 1); everything above is unchanged:
  reference  the climatological ensemble: the 30 baseline values (1991-2020) of the same dekad of year and cell
  CRPSS      1 - CRPS(fc) / CRPS(clim ensemble); CRPS is the fair (ensemble-size adjusted) CRPS of Ferro (2014)
             for ensembles; a single forecast is a one-member ensemble, whose CRPS is its absolute error
  BSS_<t>mm  1 - BS(fc) / BS(clim ensemble) for the event "dekad total at least t mm", probabilities as member
             fractions, t = 50 and 100
  RPSS       1 - RPS(fc) / RPS(clim ensemble) on three categories split at the 1/3 and 2/3 quantiles of the
             climatological ensemble; the climatology's own probabilities come from the same split, so ties at
             0 mm in dry dekads do not give the forecast free skill
  spread     sqrt(mean ensemble variance, fair) / RMSE(ensemble mean); 1 means the spread matches the error
  areas      region_mean: scores of the region-mean series (members, observation and climatology each averaged
             first); cell_mean for these scores is pooled over cells: 1 - sum(w * S_fc) / sum(w * S_clim), because
             a per-cell Brier score is undefined where neither forecast nor climatology ever has the event
  range      the same bootstrap, applied to the per-period sums, with the same resample as the other scores
"""

from __future__ import annotations

import datetime as dt
import json
import zlib

import numpy as np

METHOD_VERSION = "1.1.0"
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


def ecmwf_ens_tp_ranges(index_text: str, perturbed: int = 50) -> list:
    """[(number, offset, length)] of the `tp` messages in an ECMWF open-data ENS .index, sorted by member: the
    control (type cf, number 0) first when the file has it, then the perturbed members 1 to `perturbed`. From
    about 19 May 2026 the open-data `ef` files carry the perturbed members only."""
    hits = [json.loads(line) for line in index_text.splitlines() if line.strip().startswith("{")]
    hits = [h for h in hits if h.get("param") == "tp"]
    out = sorted((0 if h.get("type") == "cf" else int(h["number"]), int(h["_offset"]), int(h["_length"]))
                 for h in hits)
    nums = [o[0] for o in out]
    if nums not in (list(range(perturbed + 1)), list(range(1, perturbed + 1))):
        raise ValueError(f"expected tp for members 1 to {perturbed} (and maybe 0), found {nums}")
    return out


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


# ---------------------------------------------------------------- ensemble scores (method 1.1.0)

THRESHOLDS = (50.0, 100.0)
PROB_SCORES = ("CRPSS",) + tuple(f"BSS_{int(t)}mm" for t in THRESHOLDS) + ("RPSS",)


def crps_ens(ens, ob):
    """Fair CRPS per element. ens (m, ...) with members first, ob (...). For m = 1 it is |x - y|.
    CRPS_fair = mean_i |x_i - y| - sum_{i<j} |x_i - x_j| / (m (m - 1)), with the pair sum from sorted members."""
    x = np.asarray(ens, dtype=float)
    y = np.asarray(ob, dtype=float)
    m = x.shape[0]
    first = np.abs(x - y).mean(0)
    if m == 1:
        return first
    xs = np.sort(x, axis=0)
    k = (2 * np.arange(1, m + 1) - m - 1).reshape((m,) + (1,) * (x.ndim - 1))
    return first - (xs * k).sum(0) / (m * (m - 1))


def _rps(x, ob, q1, q2):
    p1, p2 = (x < q1).mean(0), (x < q2).mean(0)
    o1, o2 = (ob < q1).astype(float), (ob < q2).astype(float)
    return ((p1 - o1) ** 2 + (p2 - o2) ** 2) / 2.0


def prob_terms(ens, ob, clim_ens) -> dict:
    """Per-element terms of the ensemble scores: {score: (term_fc, term_clim)}. ens (m, ...), ob (...),
    clim_ens (30, ...). Skill = 1 - sum(term_fc) / sum(term_clim) over whatever is pooled."""
    x, y, c = (np.asarray(a, dtype=float) for a in (ens, ob, clim_ens))
    out = {"CRPSS": (crps_ens(x, y), crps_ens(c, y))}
    for t in THRESHOLDS:
        o = (y >= t).astype(float)
        out[f"BSS_{int(t)}mm"] = (((x >= t).mean(0) - o) ** 2, ((c >= t).mean(0) - o) ** 2)
    q1, q2 = np.quantile(c, [1 / 3, 2 / 3], axis=0)
    out["RPSS"] = (_rps(x, y, q1, q2), _rps(c, y, q1, q2))
    return out


def ratio_skill_with_range(sf, sc, key: str, n_boot: int = N_BOOT) -> tuple:
    """1 - sum(sf) / sum(sc) over periods, with the moving-block range of the shared resample. sf, sc (n,)."""
    sf, sc = np.asarray(sf, dtype=float), np.asarray(sc, dtype=float)
    ix = block_indices(len(sf), key, n_boot)
    with np.errstate(invalid="ignore", divide="ignore"):
        est = 1.0 - sf.sum() / sc.sum()
        b = 1.0 - sf[ix].sum(1) / sc[ix].sum(1)
    return float(est), float(np.nanpercentile(b, 2.5)), float(np.nanpercentile(b, 97.5))


def spread_terms(ens, ob):
    """(fair ensemble variance, squared error of the ensemble mean) per element; ens (m, ...), m > 1."""
    x, y = np.asarray(ens, dtype=float), np.asarray(ob, dtype=float)
    m = x.shape[0]
    return x.var(0, ddof=1) * (m + 1) / m, (x.mean(0) - y) ** 2


def spread_with_range(var_t, se_t, key: str, n_boot: int = N_BOOT) -> tuple:
    """sqrt(sum var / sum se) over periods with the shared resample range."""
    v, e = np.asarray(var_t, dtype=float), np.asarray(se_t, dtype=float)
    ix = block_indices(len(v), key, n_boot)
    b = np.sqrt(v[ix].sum(1) / e[ix].sum(1))
    return float(np.sqrt(v.sum() / e.sum())), float(np.nanpercentile(b, 2.5)), float(np.nanpercentile(b, 97.5))
