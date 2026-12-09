"""Afternoon warm correction of the air temperature that feeds UTCI (PROTOTYPE, off by default).

Over Indonesian land the ECMWF IFS 2 m temperature is too cold in the afternoon, after the
height adjustment too. Measured against 110 NOAA ISD stations (95-141 E, 11 S - 6 N), 2025,
observation minus the height-adjusted model (5.8 K/km):

    local solar hour   bias      note
    about 01           +0.07 K   analysis only
    about 07           -0.02 K   analysis only
    about 13           +1.54 K   analysis; +1.79 K day 1, +1.78 K day 2 (steps 30, 54)
    about 19           +0.53 K   analysis only

The 13 h bias is steady across months (1.4 to 2.0 K), holds on forecast steps, and a fixed offset
fitted on the analysis cut the day-1 RMSE from 2.56 to 1.85 K on data it was not fitted on.

CAVEATS, which the Methods page must repeat:
  * The stations are mostly airports: open, paved sites that read warmer than a vegetated grid
    cell. Part of the offset may be the stations, not the model. Not separable with this data.
  * It is a temperature bias, not a UTCI bias. Only the air temperature is raised; the radiant load
    (Tmrt), wind and humidity (dewpoint) stay as the model gave them, so UTCI moves by less than 1 K
    per K. Wet-bulb, UV and the 2 m temperature layer are left raw.
  * The table has four measured points; between them it is interpolated linearly. The 13 h and 19 h
    values are sample means, not a fitted curve.
  * Land only (weighted by the model's land-sea mask) and only inside the station region, tapered
    to zero over 3 degrees. Nowhere else has been measured.

Definition version: AFTERNOON_BIAS_VERSION. Bump it when any number or rule here changes.
"""

from __future__ import annotations

import datetime as dt

import numpy as np

AFTERNOON_BIAS_VERSION = "0.1-prototype"

# (local solar hour, K to add). Hours are UTC + longitude / 15. Measured at the four analysis
# times 00, 06, 12, 18 UTC for a station mean longitude near 110 E (UTC + 7.3 h). The 13 h value is
# the mean of the analysis (1.54), day 1 (1.79) and day 2 (1.78) biases, rounded.
BIAS_TABLE_K = ((1.3, 0.0), (7.3, 0.0), (13.3, 1.7), (19.3, 0.5))

# Region the stations cover; the correction is full inside and falls to zero over TAPER_DEG outside.
LON_RANGE = (95.0, 141.0)
LAT_RANGE = (-11.0, 6.0)
TAPER_DEG = 3.0


def bias_at_local_hour(hour) -> np.ndarray:
    """Interpolated bias (K) at local solar hour(s), periodic over 24 h."""
    hours = np.array([h for h, _ in BIAS_TABLE_K] + [BIAS_TABLE_K[0][0] + 24.0])
    values = np.array([v for _, v in BIAS_TABLE_K] + [BIAS_TABLE_K[0][1]])
    h = np.asarray(hour, dtype=np.float64) % 24.0
    h = np.where(h < hours[0], h + 24.0, h)
    return np.interp(h, hours, values)


def _taper(x, lo, hi) -> np.ndarray:
    return np.clip(np.minimum(x - lo, hi - x) / TAPER_DEG + 1.0, 0.0, 1.0)


def region_weight(lat, lon) -> np.ndarray:
    """1 inside the station region, 0 beyond TAPER_DEG outside it (lat, lon broadcast together)."""
    lon = (np.asarray(lon, dtype=np.float64) + 180.0) % 360.0 - 180.0
    return _taper(lon, *LON_RANGE) * _taper(np.asarray(lat, dtype=np.float64), *LAT_RANGE)


def correction_k(valid: dt.datetime, lat, lon, lsm) -> np.ndarray:
    """Kelvin to add to the 2 m temperature at each grid cell for the valid time (UTC)."""
    lat, lon = np.broadcast_arrays(np.asarray(lat, dtype=np.float64), np.asarray(lon, dtype=np.float64))
    utc_hour = valid.hour + valid.minute / 60.0
    local = utc_hour + lon / 15.0
    land = np.clip(np.asarray(lsm, dtype=np.float64), 0.0, 1.0)
    return bias_at_local_hour(local) * region_weight(lat, lon) * land


def apply(fields: dict[str, np.ndarray], valid: dt.datetime, lat, lon) -> dict[str, np.ndarray]:
    """A copy of `fields` with 2t raised, for the UTCI calculation only. Dewpoint is kept, so the air
    is drier in relative terms; Tmrt follows from the radiation fluxes and is not touched."""
    out = dict(fields)
    out["2t"] = fields["2t"] + correction_k(valid, lat, lon, fields["lsm"])
    return out


def manifest_entry() -> dict:
    """What the run manifest records when the correction is on (and what already_published compares)."""
    return {"version": AFTERNOON_BIAS_VERSION, "table_k": [list(r) for r in BIAS_TABLE_K],
            "lon_range": list(LON_RANGE), "lat_range": list(LAT_RANGE), "taper_deg": TAPER_DEG}
