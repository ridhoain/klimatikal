"""Terrain adjustment of point temperature and UTCI (PROTOTYPE, not wired into the run).

A forecast grid cell has one height, the model orography (about 0.25 degrees across).
A real place can sit hundreds of metres above or below it. This module moves the
forecast air temperature and dewpoint to the height of a finer terrain model with a
fixed lapse rate, and recomputes UTCI from the moved values.

    dz   = terrain_height - model_orography                 (m, + means the place is higher)
    T'   = T  - LAPSE_T  * dz / 1000
    Td'  = Td - LAPSE_TD * dz / 1000, never above T'
    Tmrt'= Tmrt - LAPSE_T * dz / 1000                       (see below)

Definition version: TERRAIN_ADJUST_VERSION. Bump it when any number or rule here changes.

What it does not do, so nobody reads more into it than is there:
  * Wind is not adjusted. Exposure, channelling and the wind profile are not modelled.
  * Radiation is not adjusted. Tmrt is shifted by the same amount as air temperature, which
    keeps the radiant load (Tmrt - T) the model gave for the cell. Longwave scales with local
    temperature, shortwave does not, so this is an approximation, small beside the lapse term.
  * A fixed lapse rate is wrong in inversions, in cold-air pools, at night in valleys and
    near the coast. Treat the result as a first-order height correction, not a microclimate.
  * It says nothing about rainfall. Orographic rain is not a lapse-rate problem.
  * The adjustment is clamped to +-MAX_DZ_M. Beyond that the straight lapse line is not
    credible, and the caller should show the raw value only.
The raw forecast must always be shown beside the adjusted value.
"""

from __future__ import annotations

import datetime as dt

import numpy as np

import thermal

TERRAIN_ADJUST_VERSION = "0.2-prototype"

LAPSE_T = 5.8       # K per km. Was 6.5 (ICAO free-air mean). CHELSA V2.1 1981-2010 over Java, Sumatra and Sulawesi gives 5.1-6.3 (tas 5.4-6.0, tasmax 5.1-5.8); NOAA ISD night fit 5.5-5.8. Not station-validated in the highlands.
LAPSE_TD = 2.0      # K per km. Dewpoint falls more slowly than air at constant mixing ratio.
MAX_DZ_M = 1500.0   # clamp on |terrain - model orography|


def height_difference(terrain_m, model_orography_m) -> np.ndarray:
    """dz in metres, clamped to +-MAX_DZ_M."""
    dz = np.asarray(terrain_m, dtype=np.float64) - np.asarray(model_orography_m, dtype=np.float64)
    return np.clip(dz, -MAX_DZ_M, MAX_DZ_M)


def adjust_t_td(t_c, td_c, dz_m) -> tuple[np.ndarray, np.ndarray]:
    """Air temperature and dewpoint (degC) moved by dz_m metres."""
    dz = np.asarray(dz_m, dtype=np.float64)
    t = np.asarray(t_c, dtype=np.float64) - LAPSE_T * dz / 1000.0
    td = np.asarray(td_c, dtype=np.float64) - LAPSE_TD * dz / 1000.0
    return t, np.minimum(td, t)


def _inputs(fields, flux, start, end, lat, lon, correct_tmrt=False):
    """Everything adjusted_utci and utci_at_shifts share: temperature, dewpoint, wind and the
    two radiant temperatures of the cell, all as float arrays of the cell's shape. With
    correct_tmrt, the sun Tmrt gets utci_correction.tmrt_sun_delta (shade is left as it is)."""
    t, td = np.atleast_1d(fields["2t"]).astype(np.float64), np.atleast_1d(fields["2d"]).astype(np.float64)
    wind = np.hypot(np.atleast_1d(fields["10u"]), np.atleast_1d(fields["10v"]))
    if flux is None:                                     # step 0: no radiation window, Tmrt = air temperature
        tmrt_sun = tmrt_shade = t
    else:
        if lat is None:
            lat, lon = thermal.grid_latlon(*t.shape)
        mu0 = thermal.window_mean_mu0(lat, lon, start, end)
        i0 = thermal.SOLAR_CONSTANT * thermal.earth_sun_factor(start + (end - start) / 2)
        args = (flux["ssrd"], flux["ssr"], flux["strd"], flux["str"], mu0, i0)
        tmrt_sun = thermal.mean_radiant_temperature(*args, sun=True)
        tmrt_shade = thermal.mean_radiant_temperature(*args, sun=False)
        if correct_tmrt:
            import utci_correction
            kt = thermal.clearness_index(flux["ssrd"], mu0, i0)
            tmrt_sun = tmrt_sun + utci_correction.tmrt_sun_delta(mu0, kt, (end - start).total_seconds() / 3600.0)
    return t, td, wind, tmrt_sun, tmrt_shade


def _utci_pair(t, td, wind, tmrt_sun, tmrt_shade, dz):
    """UTCI in sun and shade with the cell moved by dz metres (scalar or array)."""
    t_adj, td_adj = adjust_t_td(t, td, np.broadcast_to(np.atleast_1d(dz), t.shape))
    shift = t_adj - t
    rh = thermal.relative_humidity(t_adj, td_adj)
    return (thermal.utci(t_adj, rh, wind, tmrt_sun + shift),
            thermal.utci(t_adj, rh, wind, tmrt_shade + shift), t_adj, rh)


def adjusted_utci(
    fields: dict[str, np.ndarray], flux: dict[str, np.ndarray] | None,
    start: dt.datetime, end: dt.datetime, dz_m,
    lat: np.ndarray | None = None, lon: np.ndarray | None = None, correct_tmrt: bool = False,
) -> dict[str, np.ndarray]:
    """Raw and terrain-adjusted values for one step.

    Same inputs as thermal.utci_sun_shade, plus dz_m (from height_difference). Returns
    t, t_adj, utci_sun, utci_shade, utci_sun_adj, utci_shade_adj, rh_adj. Arrays keep the
    shape of fields["2t"], so the same call serves a whole grid or a single cell.
    """
    t, td, wind, tmrt_sun, tmrt_shade = _inputs(fields, flux, start, end, lat, lon, correct_tmrt)
    raw_sun, raw_shade, _, _ = _utci_pair(t, td, wind, tmrt_sun, tmrt_shade, 0.0)
    sun, shade, t_adj, rh_adj = _utci_pair(t, td, wind, tmrt_sun, tmrt_shade, dz_m)
    return {"t": t, "t_adj": t_adj, "rh_adj": rh_adj, "utci_sun": raw_sun, "utci_shade": raw_shade,
            "utci_sun_adj": sun, "utci_shade_adj": shade}


# The page cannot run the UTCI polynomial per pixel, so the pipeline publishes, for every cell, the
# value the cell would have if it stood 1000 m higher and 1000 m lower, and the page interpolates
# between the three by each pixel's own height difference (see web/map.js). Sampled over tropical
# conditions this is good to about 0.2 degC rms against the exact recomputation for |dz| up to 1200 m
# (a single UTCI-per-degree factor is not: the sensitivity ranges from about 0.9 to 1.8).
SHIFT_DZ_M = (1000.0, -1000.0)


def utci_at_shifts(
    fields: dict[str, np.ndarray], flux: dict[str, np.ndarray] | None,
    start: dt.datetime, end: dt.datetime, shifts=SHIFT_DZ_M,
    lat: np.ndarray | None = None, lon: np.ndarray | None = None, correct_tmrt: bool = False,
) -> list[tuple[np.ndarray, np.ndarray]]:
    """[(utci_sun, utci_shade)] for each height shift in `shifts`, the cell moved that many metres
    up (positive). Shares the radiation work between shifts."""
    t, td, wind, tmrt_sun, tmrt_shade = _inputs(fields, flux, start, end, lat, lon, correct_tmrt)
    out = []
    for dz in shifts:
        sun, shade, _, _ = _utci_pair(t, td, wind, tmrt_sun, tmrt_shade, dz)
        out.append((sun, shade))
    return out
