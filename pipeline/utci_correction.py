"""Correction of the UTCI inputs for the Heat stress layer (replaces afternoon_bias.py).

The validation in docs/utci-validation.md found two errors in the forecast UTCI that partly cancel:

  1. The IFS forecast's 2 m temperature is too cold in the daytime over land (about 1.5 K in the
     afternoon) and its wind too strong at night, against SYNOP stations. That makes UTCI too low.
  2. Our radiant temperature (Tmrt) in the sun is too warm against ERA5-HEAT, because the open data
     has no direct-beam field (the Erbs split estimates it) and the steps are 3 h windows. That
     makes UTCI too high by day.

Correcting only one of them makes the result worse at some hour, so this module corrects both:

  * adjust_inputs(): adds a temperature, dewpoint and wind offset by local solar hour, over land, in
    the three regions the stations cover (one table each, INPUT_TABLES), tapered to zero over
    TAPER_DEG outside them and blended where tapers overlap. The offsets are station means of
    observation minus height-adjusted forecast, interpolated linearly between hours.
  * tmrt_sun_delta(): an offset to the sun Tmrt by the window's mean cos(zenith) and clearness
    index, the mean of ERA5-HEAT minus our Tmrt from ERA5 inputs (TMRT_TABLES). Shade Tmrt is not
    changed: there is no shade reference to fit it against.

The Tmrt tables were fitted on the training days in validation/era5heat_cases.py (TRAIN_CASES), the
station tables (version 1.1) on those and the year-round station days (FIELD_CASES), by
validation/fit_utci_correction.py, and judged on the separate test days (CASES) and month by month
(validation/refit_check.py). Wet-bulb, UV and
the 2 m temperature layer stay raw: only the UTCI calculation uses the corrected inputs.

CAVEATS, which the Methods page must repeat:
  * The stations are SYNOP stations, mostly airports: open, paved sites. Part of the temperature
    offset may be the sites, not the model.
  * Measured only in Indonesia, mainland Southeast Asia and northern Australia, at forecast leads of
    3 to 24 h of the 00 UTC run. Elsewhere the input correction is zero; longer leads get the same
    offsets without having been tested there.
  * ERA5-HEAT is itself a model product. The Tmrt table makes our Tmrt agree with it on average; it
    does not make Tmrt agree with a measurement, and none was available.
  * There is one Tmrt table for 3 h windows (steps to day 6) and one for 6 h windows (later steps),
    both fitted against ERA5-HEAT with ERA5 radiation; the IFS radiation itself is not checked.

Definition version: UTCI_CORRECTION_VERSION. Bump it when any number or rule here changes.
"""

from __future__ import annotations

import datetime as dt

import numpy as np

UTCI_CORRECTION_VERSION = "1.1"

# Per region: the box (lat min, lat max, lon min, lon max) where the table applies in full, and rows of
# local solar hour (UTC + longitude / 15) -> (temperature K, dewpoint K, wind m/s) to add.
# Fitted by validation/fit_utci_correction.py --field on 70 days: the 12 training days and 58 station days
# spread over 2026 (473 stations, 202,250 station-steps). Version 1.0 used the 12 training days only.
INPUT_TABLES: dict[str, dict] = {
    "indonesia": {"box": (-11.0, 8.0, 95.0, 141.0), "table": (
        (1.5, +0.24, +0.45, -0.68),  # n=6199
        (4.5, +0.11, +0.43, -0.75),  # n=6389
        (7.5, +0.29, +0.59, -0.66),  # n=6454
        (10.5, +0.94, +0.86, +0.04),  # n=6384
        (13.5, +1.68, +0.91, +0.20),  # n=6531
        (16.5, +1.57, +0.68, +0.05),  # n=6385
        (19.5, +0.80, +0.52, -0.53),  # n=6497
        (22.5, +0.39, +0.45, -0.66),  # n=6141
    )},
    "mainland-sea": {"box": (5.0, 24.0, 92.0, 110.0), "table": (
        (1.5, +0.51, +0.72, -1.18),  # n=9255
        (4.5, +0.45, +0.76, -1.17),  # n=9503
        (7.5, +0.24, +0.77, -1.20),  # n=12988
        (10.5, +0.16, +0.77, -1.07),  # n=13191
        (13.5, +0.94, +1.05, -0.96),  # n=13113
        (16.5, +1.66, +1.07, -1.06),  # n=12917
        (19.5, +1.31, +0.90, -1.17),  # n=13343
        (22.5, +0.62, +0.72, -1.21),  # n=8870
    )},
    "north-australia": {"box": (-25.0, -10.0, 120.0, 150.0), "table": (
        (1.5, -0.63, +0.17, -0.72),  # n=7069
        (4.5, -0.64, +0.07, -0.73),  # n=7178
        (7.5, -0.00, +0.29, -0.39),  # n=7303
        (10.5, +0.73, +0.49, +0.16),  # n=7312
        (13.5, +0.71, +0.51, +0.31),  # n=7359
        (16.5, +0.47, +0.41, +0.15),  # n=7357
        (19.5, -0.40, +0.35, -0.33),  # n=7319
        (22.5, -0.61, +0.29, -0.62),  # n=7193
    )},
}
TAPER_DEG = 3.0

WIND_MIN = 0.5      # m/s; UTCI's lower wind limit at 10 m

# Sun Tmrt offset (K) per window length (3 h to day 6, 6 h after) on a grid of window-mean cos(zenith)
# (rows) and clearness index (columns),
# bilinear inside, edge values outside. Zero where the sun is below thermal.MU0_MIN. Fitted on all sunlit
# cells of the 12 training days; a bin with fewer than 300 cells takes the nearest filled clearness bin, an
# empty row the nearest filled row.
TMRT_MU0: tuple[float, ...] = (0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95)
TMRT_KT: tuple[float, ...] = (0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95)
TMRT_TABLES: dict[int, tuple[tuple[float, ...], ...]] = {  # window hours -> rows: cos(zenith); columns: clearness
    3: (
        (+0.06, +0.30, +1.12, +1.36, +0.39, +0.39, +0.39, +0.39, +0.39, +0.39),
        (+0.06, +0.23, +0.73, +1.09, +0.10, -1.54, -1.54, -1.54, -1.54, -1.54),
        (-0.04, +0.17, +0.40, +0.53, -0.11, -1.71, -3.00, -3.00, -3.00, -3.00),
        (+0.12, +0.17, +0.34, +0.39, +0.11, -0.78, -1.71, -1.71, -1.71, -1.71),
        (+0.07, +0.08, -0.02, -0.23, -0.49, -0.94, -1.49, -1.49, -1.49, -1.49),
        (-0.13, -0.13, -0.44, -0.84, -1.24, -1.48, -1.58, -1.58, -1.58, -1.58),
        (-0.01, -0.23, -0.76, -1.46, -2.05, -2.16, -1.89, -1.72, -1.72, -1.72),
        (-0.43, -0.43, -1.25, -2.20, -2.83, -2.97, -2.29, -1.86, -1.86, -1.86),
        (-0.57, -0.57, -1.67, -2.86, -3.61, -3.68, -2.78, -2.17, -2.17, -2.17),
        (-0.79, -0.79, -2.02, -3.27, -4.02, -4.25, -3.30, -2.51, -2.51, -2.51),
    ),
    6: (
        (+0.03, +0.23, +0.80, +0.59, -0.74, -0.74, -0.74, -0.74, -0.74, -0.74),
        (+0.01, +0.05, +0.18, -0.24, -1.97, -4.64, -4.64, -4.64, -4.64, -4.64),
        (+0.02, -0.03, -0.27, -1.01, -2.80, -5.44, -7.88, -7.88, -7.88, -7.88),
        (+0.05, -0.13, -0.55, -1.49, -3.16, -5.50, -7.69, -7.69, -7.69, -7.69),
        (-0.24, -0.24, -0.78, -1.83, -3.36, -5.15, -6.87, -7.95, -7.95, -7.95),
        (-0.38, -0.38, -0.96, -2.11, -3.44, -4.65, -5.50, -6.10, -6.10, -6.10),
        (-0.43, -0.43, -1.17, -2.21, -3.38, -4.11, -4.27, -4.56, -4.56, -4.56),
        (-0.62, -0.62, -1.54, -2.59, -3.52, -3.87, -3.57, -3.59, -3.59, -3.59),
        (-0.78, -0.78, -1.76, -2.78, -3.54, -3.90, -3.54, -3.24, -3.24, -3.24),
        (-0.78, -0.78, -1.76, -2.78, -3.54, -3.90, -3.54, -3.24, -3.24, -3.24),
    ),
}


def _periodic_interp(hour, centres, values) -> np.ndarray:
    c = np.asarray(centres, dtype=np.float64)
    v = np.asarray(values, dtype=np.float64)
    xp = np.concatenate([c - 24.0, c, c + 24.0])
    fp = np.concatenate([v, v, v])
    return np.interp(np.asarray(hour, dtype=np.float64) % 24.0, xp, fp)


def input_offsets(local_hour, table) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """(dT, dTd, dWind) from one region's table at local solar hour(s), interpolated, periodic."""
    if not table:
        z = np.zeros_like(np.asarray(local_hour, dtype=np.float64))
        return z, z, z
    h = [r[0] for r in table]
    return tuple(_periodic_interp(local_hour, h, [r[k] for r in table]) for k in (1, 2, 3))


def _box_weight(lat, lon, box) -> np.ndarray:
    la0, la1, lo0, lo1 = box
    wy = np.clip(np.minimum(lat - la0, la1 - lat) / TAPER_DEG + 1.0, 0.0, 1.0)
    wx = np.clip(np.minimum(lon - lo0, lo1 - lon) / TAPER_DEG + 1.0, 0.0, 1.0)
    return wy * wx


def regional_offsets(lat, lon, local_hour) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """(dT, dTd, dWind) at each point: each region's table weighted by its box (1 inside, falling to 0
    over TAPER_DEG outside), divided by the summed weight where boxes overlap, 0 far from all of them."""
    lat = np.asarray(lat, dtype=np.float64)
    lon = (np.asarray(lon, dtype=np.float64) + 180.0) % 360.0 - 180.0
    shape = np.broadcast(lat, lon, local_hour).shape
    acc = [np.zeros(shape) for _ in range(3)]
    wsum = np.zeros(shape)
    for reg in INPUT_TABLES.values():
        w = _box_weight(lat, lon, reg["box"])
        for a, d in zip(acc, input_offsets(local_hour, reg["table"])):
            a += w * d
        wsum += w
    norm = np.maximum(wsum, 1.0)
    return tuple(a / norm for a in acc)


def adjust_inputs(fields: dict, valid: dt.datetime, lat, lon, lsm) -> dict:
    """A copy of `fields` (2t, 2d in degC; 10u, 10v in m/s) with the station offsets added over
    land in the measured regions. Dewpoint never exceeds temperature; wind keeps its direction and
    never falls below WIND_MIN through the correction."""
    lat, lon = np.broadcast_arrays(np.asarray(lat, dtype=np.float64), np.asarray(lon, dtype=np.float64))
    local = (valid.hour + valid.minute / 60.0 + lon / 15.0) % 24.0
    weight = np.clip(np.asarray(lsm, dtype=np.float64), 0.0, 1.0)
    d_t, d_td, d_w = regional_offsets(lat, lon, local)
    out = dict(fields)
    t = np.asarray(fields["2t"], dtype=np.float64) + weight * d_t
    out["2t"] = t
    out["2d"] = np.minimum(np.asarray(fields["2d"], dtype=np.float64) + weight * d_td, t)
    u, v = np.asarray(fields["10u"], dtype=np.float64), np.asarray(fields["10v"], dtype=np.float64)
    speed = np.hypot(u, v)
    target = np.maximum(speed + weight * d_w, np.minimum(speed, WIND_MIN))
    scale = np.where(speed > 1e-6, target / np.maximum(speed, 1e-6), 1.0)
    out["10u"], out["10v"] = u * scale, v * scale
    return out


def tmrt_sun_delta(mean_mu0, kt, window_h: float = 3.0) -> np.ndarray:
    """Kelvin to add to the sun Tmrt for the window's mean cos(zenith) and clearness index. The table
    for the window length nearest window_h is used (3 h steps to day 6, then 6 h)."""
    from thermal import MU0_MIN
    mu0 = np.asarray(mean_mu0, dtype=np.float64)
    if not TMRT_TABLES:
        return np.zeros(np.broadcast(mu0, kt).shape)
    tab = np.asarray(TMRT_TABLES[min(TMRT_TABLES, key=lambda w: abs(w - window_h))], dtype=np.float64)
    xm, xk = np.asarray(TMRT_MU0), np.asarray(TMRT_KT)
    m = np.clip(mu0, xm[0], xm[-1])
    k = np.clip(np.asarray(kt, dtype=np.float64), xk[0], xk[-1])
    i = np.clip(np.searchsorted(xm, m) - 1, 0, len(xm) - 2)
    j = np.clip(np.searchsorted(xk, k) - 1, 0, len(xk) - 2)
    fm = (m - xm[i]) / (xm[i + 1] - xm[i])
    fk = (k - xk[j]) / (xk[j + 1] - xk[j])
    val = ((1 - fm) * (1 - fk) * tab[i, j] + fm * (1 - fk) * tab[i + 1, j]
           + (1 - fm) * fk * tab[i, j + 1] + fm * fk * tab[i + 1, j + 1])
    return np.where(mu0 >= MU0_MIN, val, 0.0)


def manifest_entry() -> dict:
    """What the run manifest records, so a reader knows which correction a run carries."""
    return {"version": UTCI_CORRECTION_VERSION, "module": "utci_correction.py",
            "inputs": "2t, 2d, 10 m wind by local hour over land (stations)",
            "tmrt": "sun Tmrt by cos(zenith) and clearness (ERA5-HEAT)"}
