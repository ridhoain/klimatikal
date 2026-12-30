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
    index, the mean of ERA5-HEAT minus our Tmrt from ERA5 inputs (TMRT_TABLES).
  * tmrt_shade_delta() (version 1.2): the same for the shade Tmrt (SHADE_TABLES), against an
    ERA5-HEAT-style shade Tmrt rebuilt by the ERA5-HEAT method without the direct beam
    (validation/era5heat_replica.py, whose sun version matches ERA5-HEAT with no bias).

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
    does not make Tmrt agree with a measurement, and none was available. The shade reference is a
    rebuild of the same method, not a published product.
  * There is one Tmrt table for 3 h windows (steps to day 6) and one for 6 h windows (later steps),
    both fitted against ERA5-HEAT with ERA5 radiation; the IFS radiation itself is not checked.

Definition version: UTCI_CORRECTION_VERSION. Bump it when any number or rule here changes.
"""

from __future__ import annotations

import datetime as dt

import numpy as np

UTCI_CORRECTION_VERSION = "1.2"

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


def _table_delta(tables, mean_mu0, kt, window_h: float) -> np.ndarray:
    """Bilinear lookup in the table for the window length nearest window_h; 0 below thermal.MU0_MIN."""
    from thermal import MU0_MIN
    mu0 = np.asarray(mean_mu0, dtype=np.float64)
    tab = np.asarray(tables[min(tables, key=lambda w: abs(w - window_h))], dtype=np.float64)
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


def tmrt_sun_delta(mean_mu0, kt, window_h: float = 3.0) -> np.ndarray:
    """Kelvin to add to the sun Tmrt for the window's mean cos(zenith) and clearness index. The table
    for the window length nearest window_h is used (3 h steps to day 6, then 6 h)."""
    if not TMRT_TABLES:
        return np.zeros(np.broadcast(np.asarray(mean_mu0), kt).shape)
    return _table_delta(TMRT_TABLES, mean_mu0, kt, window_h)


# Shade Tmrt offset (K), on the same grid and rules as TMRT_TABLES: the mean ERA5-HEAT-style shade Tmrt
# (validation/era5heat_replica.py: Di Napoli et al. 2020 eq. 14 without the direct beam, from ERA5's own
# direct beam, hourly) minus ours, fitted on all sunlit cells of the 12 training days by
# validation/shade_check.py --fit. Our shade is too warm because the Erbs split gives too much diffuse
# light; with ERA5's direct beam the difference is +0.03 K. The shade Tmrt is then capped at the corrected
# sun Tmrt (thermal.utci_sun_shade).
SHADE_TABLES: dict[int, tuple[tuple[float, ...], ...]] = {  # window hours -> rows: cos(zenith); columns: clearness
    3: (  # n per row: 137998, 199329, 158549, 137878, 133774, 146025, 165830, 208515, 305167, 249316
        (-0.02, -0.15, -0.53, -1.01, -1.42, -1.42, -1.42, -1.42, -1.42, -1.42),
        (-0.04, -0.22, -0.74, -1.55, -2.10, -2.39, -2.39, -2.39, -2.39, -2.39),
        (-0.04, -0.34, -1.08, -2.14, -3.01, -2.95, -2.64, -2.64, -2.64, -2.64),
        (-0.08, -0.44, -1.38, -2.67, -3.71, -3.58, -2.81, -2.81, -2.81, -2.81),
        (-0.06, -0.47, -1.62, -3.09, -4.37, -4.28, -3.09, -3.09, -3.09, -3.09),
        (-0.67, -0.67, -2.00, -3.62, -4.94, -4.89, -3.38, -2.19, -2.19, -2.19),
        (-0.15, -0.71, -2.27, -3.96, -5.30, -5.44, -3.73, -2.43, -2.43, -2.43),
        (-0.83, -0.83, -2.56, -4.44, -5.66, -5.81, -3.96, -2.52, -2.52, -2.52),
        (-0.89, -0.89, -2.74, -4.72, -5.83, -5.93, -4.14, -2.66, -2.66, -2.66),
        (-0.99, -0.99, -2.72, -4.52, -5.50, -5.74, -4.13, -2.66, -2.66, -2.66),
    ),
    6: (  # n per row: 207070, 293249, 237136, 213465, 207881, 209696, 216665, 317270, 288661, 0
        (-0.03, -0.20, -0.68, -1.23, -1.72, -1.72, -1.72, -1.72, -1.72, -1.72),
        (-0.05, -0.29, -0.92, -1.83, -2.45, -2.87, -2.87, -2.87, -2.87, -2.87),
        (-0.07, -0.41, -1.27, -2.44, -3.40, -3.40, -3.17, -3.17, -3.17, -3.17),
        (-0.10, -0.54, -1.60, -2.90, -3.98, -3.95, -3.18, -3.18, -3.18, -3.18),
        (-0.63, -0.63, -1.87, -3.27, -4.37, -4.35, -3.11, -2.21, -2.21, -2.21),
        (-0.74, -0.74, -2.15, -3.64, -4.62, -4.60, -3.04, -1.91, -1.91, -1.91),
        (-0.88, -0.88, -2.38, -3.98, -4.81, -4.77, -3.09, -1.71, -1.71, -1.71),
        (-1.01, -1.01, -2.71, -4.39, -5.22, -4.99, -3.25, -1.78, -1.78, -1.78),
        (-1.05, -1.05, -2.69, -4.24, -4.98, -4.85, -3.26, -1.78, -1.78, -1.78),
        (-1.05, -1.05, -2.69, -4.24, -4.98, -4.85, -3.26, -1.78, -1.78, -1.78),
    ),
}


def tmrt_shade_delta(mean_mu0, kt, window_h: float = 3.0) -> np.ndarray:
    """Kelvin to add to the shade Tmrt, as tmrt_sun_delta does for the sun Tmrt (SHADE_TABLES)."""
    if not SHADE_TABLES:
        return np.zeros(np.broadcast(np.asarray(mean_mu0), kt).shape)
    return _table_delta(SHADE_TABLES, mean_mu0, kt, window_h)


def manifest_entry() -> dict:
    """What the run manifest records, so a reader knows which correction a run carries."""
    return {"version": UTCI_CORRECTION_VERSION, "module": "utci_correction.py",
            "inputs": "2t, 2d, 10 m wind by local hour over land (stations)",
            "tmrt": "sun Tmrt by cos(zenith) and clearness (ERA5-HEAT)",
            "tmrt_shade": "shade Tmrt by cos(zenith) and clearness (ERA5-HEAT method without the direct beam)"}
