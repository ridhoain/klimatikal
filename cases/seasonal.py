"""Seasonal outlook maths for the climate map: tercile probabilities from an ensemble and how well they verified.

Controlled analytical code (strategy rule: no free-form arithmetic). Every function is plain numpy and is tested with
hand-checked values in test_seasonal.py. Versions are listed in DEFINITIONS and travel with any published output.

Terms
- Category: dry, near normal or wet, the lower, middle and upper third of the reference climate.
- Reference climate: the hindcast ensemble of the same model, same start month and lead time, pooled over all members and
  hindcast years. Forecast categories are therefore "relative to the model's own climate", which removes the model's
  mean bias but not its other errors.
- Observed category: the same thresholds applied to the observed value, but from the OBSERVED years of the hindcast
  period, so the observation is judged against the observed climate (see observed_category).
"""

from __future__ import annotations

import warnings

import numpy as np

DEFINITIONS = {
    "tercile_edges": "1.0.0",
    "tercile_probabilities": "1.0.0",
    "rps_rpss": "1.0.0",
    "ensemble_mean_correlation": "1.0.0",
}

CATEGORIES = ("dry", "near_normal", "wet")


def tercile_edges(samples) -> np.ndarray:
    """33.3rd and 66.7th percentiles over the first axis of `samples` (shape years x ... or pooled). Returns (2, ...)."""
    a = np.asarray(samples, dtype=float)
    return np.nanpercentile(a, [100.0 / 3.0, 200.0 / 3.0], axis=0)


def pooled_edges(hindcast) -> np.ndarray:
    """Edges from hindcast of shape (years, members, ...): years and members are pooled."""
    h = np.asarray(hindcast, dtype=float)
    return tercile_edges(h.reshape((h.shape[0] * h.shape[1],) + h.shape[2:]))


def category(values, edges) -> np.ndarray:
    """0 dry (below the lower edge), 1 near normal, 2 wet (above the upper edge); NaN stays NaN.

    A value equal to an edge goes to the middle category. Edges have shape (2, ...) matching `values`."""
    v = np.asarray(values, dtype=float)
    lo, hi = edges[0], edges[1]
    out = np.where(v < lo, 0.0, np.where(v > hi, 2.0, 1.0))
    return np.where(np.isnan(v) | np.isnan(lo) | np.isnan(hi), np.nan, out)


def tercile_probabilities(members, edges) -> np.ndarray:
    """Share of ensemble members in each category. `members` has the member axis first; returns (3, ...).

    Plain member counting, no calibration or smoothing: with 51 members a probability changes in steps of about 2 %."""
    m = np.asarray(members, dtype=float)
    cat = category(m, edges)
    n = np.sum(~np.isnan(cat), axis=0)
    with np.errstate(invalid="ignore", divide="ignore"):
        p = np.stack([np.sum(cat == k, axis=0) / n for k in range(3)])
    return np.where(n > 0, p, np.nan)


def observed_category(obs, obs_edges) -> np.ndarray:
    """Category of an observed value against edges taken from observed years only."""
    return category(obs, obs_edges)


def rps(probs, obs_cat) -> np.ndarray:
    """Ranked probability score for three ordered categories (0 is perfect, 1 is worst).

    probs: (3, ...), obs_cat: (...) holding 0, 1 or 2. Defined as the sum over the first two cumulative
    categories of the squared difference between cumulative forecast and cumulative observation, divided by 2."""
    p = np.asarray(probs, dtype=float)
    o = np.stack([(np.asarray(obs_cat) == k).astype(float) for k in range(3)])
    cf, co = np.cumsum(p, axis=0)[:2], np.cumsum(o, axis=0)[:2]
    out = np.sum((cf - co) ** 2, axis=0) / 2.0
    return np.where(np.isnan(obs_cat) | np.isnan(p).any(axis=0), np.nan, out)


def rpss(probs, obs_cat) -> float:
    """1 minus the mean RPS of the forecast over the mean RPS of always forecasting 1/3, 1/3, 1/3 (climatology).

    Above 0: better than climatology; 0: no better; below 0: worse. Computed over all cases given (years, and cells if
    several), skipping NaN. With about 24 hindcast years this is noisy: report it with the sample size."""
    p = np.asarray(probs, dtype=float)
    o = np.asarray(obs_cat, dtype=float)
    f = rps(p, o)
    ref = rps(np.full_like(p, 1.0 / 3.0), o)
    ok = ~np.isnan(f) & ~np.isnan(ref)
    if not ok.any():
        return float("nan")
    return float(1.0 - f[ok].mean() / ref[ok].mean())


def hit_rate(probs, obs_cat) -> float:
    """Share of cases where the most probable category was the observed one (1/3 expected by chance).

    Ties go to the category nearest the middle. Cases where the top category is under 40 % are still counted."""
    p = np.asarray(probs, dtype=float)
    o = np.asarray(obs_cat, dtype=float)
    order = np.array([1, 0, 2])                                  # tie-break order: middle first
    top = order[np.argmax(p[order], axis=0)]
    ok = ~np.isnan(o) & ~np.isnan(p).any(axis=0)
    return float(np.mean(top[ok] == o[ok])) if ok.any() else float("nan")


def correlation(forecast, observed) -> float:
    """Pearson correlation over the first axis (years), averaged is NOT done here: pass 1-D series or use per_cell."""
    f, o = np.asarray(forecast, dtype=float), np.asarray(observed, dtype=float)
    ok = ~np.isnan(f) & ~np.isnan(o)
    if ok.sum() < 3 or np.nanstd(f[ok]) == 0 or np.nanstd(o[ok]) == 0:
        return float("nan")
    return float(np.corrcoef(f[ok], o[ok])[0, 1])


def per_cell_correlation(forecast, observed) -> np.ndarray:
    """Correlation over axis 0 (years) for every cell. forecast, observed: (years, ...)."""
    f, o = np.asarray(forecast, dtype=float), np.asarray(observed, dtype=float)
    shape = f.shape[1:]
    out = np.full(int(np.prod(shape)) if shape else 1, np.nan)
    ff, oo = f.reshape(f.shape[0], -1), o.reshape(o.shape[0], -1)
    for i in range(ff.shape[1]):
        out[i] = correlation(ff[:, i], oo[:, i])
    return out.reshape(shape) if shape else out[0]


def box_mean(field, lat, lon, tlat, tlon, half: float = 0.5, min_frac: float = 0.5) -> np.ndarray:
    """Mean of a fine grid (last two axes lat, lon) inside +-half degrees of each target point; NaN cells ignored.

    A target box needs at least `min_frac` of its fine cells to hold data, otherwise NaN (coast and sea boxes).
    Returns shape (..., len(tlat), len(tlon))."""
    f = np.asarray(field, dtype=float)
    lat, lon = np.asarray(lat), np.asarray(lon)
    out = np.full(f.shape[:-2] + (len(tlat), len(tlon)), np.nan)
    for i, y in enumerate(tlat):
        ry = (lat >= y - half) & (lat < y + half)
        for j, x in enumerate(tlon):
            rx = (lon >= x - half) & (lon < x + half)
            if not ry.any() or not rx.any():
                continue
            box = f[..., ry, :][..., rx]
            n_ok = np.sum(~np.isnan(box), axis=(-2, -1))
            tot = box.shape[-2] * box.shape[-1]
            with np.errstate(invalid="ignore"), warnings.catch_warnings():
                warnings.simplefilter("ignore", RuntimeWarning)          # all-NaN box: NaN is the intended answer
                m = np.nanmean(box.reshape(box.shape[:-2] + (-1,)), axis=-1)
            out[..., i, j] = np.where(n_ok >= min_frac * tot, m, np.nan)
    return out
