#!/usr/bin/env python3
"""
Observed OLR anomaly for the MJO monitor -> olr/ on R2.

    python3 olr_anom.py --synthetic --dry-run --dest ../web/data     # local test, no data source
    python3 olr_anom.py --input olr-daily_*.nc --dry-run --dest ../web/data
    python3 olr_anom.py --input olr-daily_*.nc                       # publish to R2

What it makes. From a daily outgoing-longwave-radiation record it takes the
anomaly that shows the Madden-Julian Oscillation and other slow convective
envelopes, as a coloured Web Mercator image per day (last OUT_DAYS) plus a
Hovmoeller (time x longitude, averaged over 15S-15N) inside the manifest:

    olr/anom/<YYYYMMDD>-<hash>.webp   one image a day, MapLibre-placeable
    olr/waves/<YYYYMMDD>-<hash>.json  isolines of the MJO, Kelvin, ER and MRG waves for that day (olr_waves.py)
    olr/manifest.json                 days, images, colour table, Hovmoeller, credit

Files first, manifest last, as everywhere else: a crash leaves the previous
manifest, and so the previous set of days, live.

The anomaly is built to be usable on the last day of the record, which a
band-pass filter is not (its ends are unreliable, and "now" is the end). It
follows Wheeler and Hendon (2004), the way the CPC and BoM monitors do:

    a(t)       = OLR(t) - seasonal climatology(day of year)    first 3 harmonics
    anomaly(t) = mean of a over t-2..t+2   (5 days, cut short at the end of the record)
               - mean of a over the 120 days up to and including t

The climatology needs a long record (10+ years) and is made once with
`--make-climatology`, then passed with `--climatology`. Without it the
trailing 120-day mean alone cannot follow a 365-day cycle: it leaves up to
about 25 W m-2 of seasonal change in the "anomaly" (the monsoon onset looks
like an MJO), so real data is refused without a climatology unless
`--no-climatology` is given, and the manifest then says so. The 5-day mean
takes out the fast synoptic and diurnal noise. The last two days use fewer
than five days and are the least certain, so they are rebuilt every run. A
day with less than 120 days of history is not published.
This is a monitor, not a forecast, and it is not a Wheeler-Kiladis wave filter:
Kelvin and Rossby waves are a later phase.

THE INPUT READER IS UNVERIFIED. `read_olr` assumes the usual NOAA OLR layout
(NetCDF, variable `olr`, dims time/lat/lon, W m-2). NCEI's OLR Daily CDR v2.0
could not be reached when this was written (NCEI cloud migration), so it has
only been run on the synthetic record and on files this module wrote itself.
Check it against a real file first; it is the one function to change.

Needs: numpy, pillow, netCDF4 (only to read real files), boto3 (only to publish).
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import sys

import numpy as np

import olr_forecast
import olr_waves
from himawari import Sink, log, mercator, webp_bytes

OUT_DAYS = 60            # days published (the Hovmoeller and the day picker)
SMOOTH_DAYS = 5          # centred running mean
BASE_DAYS = 120          # mean of this many days up to and including the day is subtracted
WAVE_RECORD_DAYS = 200   # days of record the wave filters want (the MJO band reaches 96-day periods)
INPUT_DAYS = max(OUT_DAYS + BASE_DAYS - 1 + 2, WAVE_RECORD_DAYS + 10)    # days of record the build needs

# Waves drawn as isolines of the filtered anomaly (W m-2): one line every this much, solid where convection
# is enhanced (negative), dashed where it is suppressed (positive). Wave amplitudes in OLR are 5 to 15.
WAVE_INTERVAL = {"mjo": 4.0, "kelvin": 4.0, "er": 3.0, "mrg": 3.0}
WAVE_LAT = 30.0          # the filters and the isolines cover this band either side of the equator
WAVE_MAX_LEVEL = 40.0
MIN_LINE_POINTS = 6      # drops specks

# Image: whole longitude ring, 45S to 45N (the MJO lives inside 30), Web Mercator.
WEST, EAST, SOUTH, NORTH = -180.0, 180.0, -45.0, 45.0
# The shading is full strength to this latitude and fades smoothly to nothing at the image edge, so it dissolves
# into the map instead of ending in a hard line at 45 degrees.
FADE_FROM = 30.0
WIDTH = 1440

# Hovmoeller: mean over this band, one value per degree of longitude.
HOV_LAT = (-15.0, 15.0)
# Latitude bands the diagram can be drawn for (the page's band selector). The default is HOV_LAT; the others are written
# to one small file each (`hov-<id>-<hash>.json`, listed in the manifest as `hov_bands`) and fetched when picked.
# Equatorial bands show Kelvin and the MJO best; the off-equatorial ones (5 to 15 degrees) hold the lobes of the
# equatorial Rossby wave, and the mixed Rossby-gravity wave is strongest there, with opposite signs north and south.
HOV_BANDS = {
    "eq5": {"lat": (-5.0, 5.0), "label": "5°S to 5°N"},
    "eq10": {"lat": (-10.0, 10.0), "label": "10°S to 10°N"},
    "eq15": {"lat": (-15.0, 15.0), "label": "15°S to 15°N"},
    "n": {"lat": (5.0, 15.0), "label": "5°N to 15°N"},
    "s": {"lat": (-15.0, -5.0), "label": "15°S to 5°S"},
}
HOV_DEFAULT = "eq15"

# Anomaly in W m-2 -> RGBA. Negative = more cloud than the recent past (enhanced
# convection), blue to deep blue; positive = clearer (suppressed), tan to brown.
# Within +-5 it fades to nothing so the map shows through where nothing is
# going on. The same table goes into the manifest, so the legend is drawn from
# the numbers that coloured the picture.
COLORMAP = [
    (-60.0, (10, 30, 130, 235)), (-40.0, (30, 80, 190, 225)), (-20.0, (70, 160, 225, 205)),
    (-8.0, (170, 220, 240, 150)), (-5.0, (200, 235, 245, 0)),
    (5.0, (245, 232, 205, 0)), (8.0, (240, 215, 160, 150)), (20.0, (215, 160, 80, 205)),
    (40.0, (160, 90, 40, 225)), (60.0, (100, 50, 20, 235)),
]
LEGEND_TICKS = [-60, -40, -20, 0, 20, 40, 60]

CACHE_IMAGE = "public, max-age=31536000, immutable"
CACHE_MANIFEST = "public, max-age=900"
ATTRIBUTION = "OLR: NOAA Climate Data Record, Outgoing Longwave Radiation - Daily (NCEI)"
FORMAT_VERSION = 1


# --------------------------------------------------------------------------
# the anomaly
# --------------------------------------------------------------------------

def _window_mean(x: np.ndarray, before: int, after: int) -> np.ndarray:
    """Mean over days t-before .. t+after, cut short at the ends of the record,
    ignoring NaN. Every day has the same shape out as in. NaN where the window
    holds no valid value."""
    n = x.shape[0]
    valid = np.isfinite(x)
    csum = np.concatenate([np.zeros((1,) + x.shape[1:]), np.cumsum(np.where(valid, x, 0.0), axis=0)])
    ccount = np.concatenate([np.zeros((1,) + x.shape[1:]), np.cumsum(valid, axis=0)])
    t = np.arange(n)
    lo = np.clip(t - before, 0, n)
    hi = np.clip(t + after + 1, 0, n)
    total = csum[hi] - csum[lo]
    count = ccount[hi] - ccount[lo]
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(count > 0, total / np.maximum(count, 1), np.nan)


HARMONICS = 3


def _design(dates, harmonics: int = HARMONICS) -> np.ndarray:
    """(days, 2*harmonics+1): constant, then cos and sin of each annual harmonic."""
    theta = np.array([2.0 * np.pi * (d.timetuple().tm_yday - 1) / 365.25 for d in dates])
    cols = [np.ones_like(theta)]
    for k in range(1, harmonics + 1):
        cols += [np.cos(k * theta), np.sin(k * theta)]
    return np.stack(cols, axis=1)


def climatology_for(dates, coef: np.ndarray) -> np.ndarray:
    """Seasonal cycle on these dates, (days, lat, lon), from coef (2K+1, lat, lon)."""
    x = _design(dates, (coef.shape[0] - 1) // 2)
    return np.tensordot(x, coef, axes=(1, 0))


class ClimatologyFit:
    """Least-squares annual cycle (first HARMONICS harmonics) built a file at a
    time, so 40+ years of 1 degree data never sit in memory at once. A day with
    more than 10% of its pixels missing is skipped; the few other gaps are
    filled with that day's global mean (the fit barely notices)."""

    def __init__(self, harmonics: int = HARMONICS):
        n = 2 * harmonics + 1
        self.harmonics, self.xtx, self.xty, self.days, self.shape = harmonics, np.zeros((n, n)), None, 0, None

    def add(self, dates, data: np.ndarray) -> None:
        x = _design(dates, self.harmonics)
        flat = data.reshape(len(dates), -1).astype(np.float64)
        bad = np.isnan(flat).mean(axis=1) > 0.10
        flat, x = flat[~bad], x[~bad]
        if not len(flat):
            return
        fill = np.nanmean(flat, axis=1, keepdims=True)
        flat = np.where(np.isnan(flat), fill, flat)
        self.xtx += x.T @ x
        self.xty = x.T @ flat if self.xty is None else self.xty + x.T @ flat
        self.days += len(flat)
        self.shape = data.shape[1:]

    def coef(self) -> np.ndarray:
        if self.xty is None:
            raise SystemExit("no usable days to fit a climatology")
        return np.linalg.solve(self.xtx, self.xty).reshape((-1,) + self.shape)


def anomaly(olr: np.ndarray, dates=None, coef: np.ndarray | None = None,
            smooth: int = SMOOTH_DAYS, base: int = BASE_DAYS) -> np.ndarray:
    """OLR anomaly per day, see the module docstring. `olr` is (days, lat, lon),
    consecutive daily values, NaN for missing; `coef` is the seasonal climatology
    (needs `dates`). The first base-1 days have too little history and come out NaN."""
    if coef is not None:
        olr = olr - climatology_for(dates, coef)
    half = smooth // 2
    fast = _window_mean(olr, half, half)
    slow = _window_mean(olr, base - 1, 0)
    out = fast - slow
    out[: base - 1] = np.nan
    return out


# --------------------------------------------------------------------------
# reading a record
# --------------------------------------------------------------------------

def read_file(path: str, var: str = "olr"):
    """One NetCDF file -> (dates, lats, lons, data (days, lat, lon)), lats ascending,
    lons ascending in -180..180. UNVERIFIED against NCEI's v2.0 files."""
    from netCDF4 import Dataset, num2date

    with Dataset(path) as ds:
        if var not in ds.variables:
            raise SystemExit(f"{path}: no variable {var!r} (has {sorted(ds.variables)})")
        la = np.asarray(ds.variables["lat" if "lat" in ds.variables else "latitude"][:], dtype=np.float64)
        lo = np.asarray(ds.variables["lon" if "lon" in ds.variables else "longitude"][:], dtype=np.float64)
        tv = ds.variables["time"]
        times = num2date(tv[:], tv.units, only_use_cftime_datetimes=False, only_use_python_datetimes=True)
        data = np.ma.filled(ds.variables[var][:].astype(np.float64), np.nan)
        if data.ndim != 3 or data.shape[1:] != (len(la), len(lo)):
            raise SystemExit(f"{path}: expected (time, lat, lon), got {data.shape}")
    order_la = np.argsort(la)
    wrapped = (lo + 180.0) % 360.0 - 180.0
    order_lo = np.argsort(wrapped)
    dates = [dt.date(t.year, t.month, t.day) for t in times]
    return dates, la[order_la], wrapped[order_lo], data[:, order_la][:, :, order_lo]


def read_olr(paths: list[str], var: str = "olr"):
    """Daily OLR from one or more NetCDF files -> (dates, lats, lons, olr).

    dates: list of datetime.date, consecutive, a day with no data is NaN;
    olr (days, lat, lon) in W m-2. Holds everything in memory: give it the
    last year or so, not the whole record (make_climatology streams).
    """
    by_date: dict[dt.date, np.ndarray] = {}
    lats = lons = None
    for path in sorted(paths):
        file_dates, la, lo, data = read_file(path, var)
        if lats is None:
            lats, lons = la, lo
        elif not (np.allclose(la, lats) and np.allclose(lo, lons)):
            raise SystemExit(f"{path}: grid differs from the first file")
        for d, field in zip(file_dates, data):
            by_date[d] = field
    if not by_date:
        raise SystemExit("no OLR days read")
    first, last = min(by_date), max(by_date)
    dates = [first + dt.timedelta(days=i) for i in range((last - first).days + 1)]
    blank = np.full((len(lats), len(lons)), np.nan)
    return dates, lats, lons, np.stack([by_date.get(d, blank) for d in dates])


def synthetic_record(days: int = 200, end: dt.date | None = None):
    """A made-up record on a 1 degree grid, for development and tests ->
    (dates, lats, lons, olr, climatology coef): a seasonal cycle (two harmonics,
    returned as coef), a 45-day wavenumber-2 eastward envelope on the equator
    (the 'MJO'), fast noise. Shaped like the real thing, not real."""
    end = end or dt.date.today() - dt.timedelta(days=2)
    dates = [end - dt.timedelta(days=days - 1 - i) for i in range(days)]
    lats = np.arange(-89.5, 90.0, 1.0)
    lons = np.arange(-179.5, 180.0, 1.0)
    coef = np.zeros((2 * HARMONICS + 1, len(lats), len(lons)))
    sl = np.sin(np.deg2rad(lats))[:, None]
    coef[0] = 240.0
    coef[1] = -25.0 * sl            # cos, annual: summer hemisphere clearer... a made-up cycle
    coef[2] = 10.0 * sl             # sin, annual
    coef[3] = 6.0 * sl ** 2         # cos, semi-annual
    lon2, lat2 = lons[None, None, :], lats[None, :, None]
    t = np.arange(days)[:, None, None]
    rng = np.random.default_rng(7)
    lon_r = np.deg2rad(lon2)
    mjo = -22.0 * np.exp(-(lat2 / 12.0) ** 2) * np.cos(2 * lon_r - 2 * np.pi * t / 45.0)
    # the other waves, each with its own symmetry about the equator and direction (see olr_waves.py)
    kelvin = -9.0 * np.exp(-(lat2 / 10.0) ** 2) * np.cos(3 * lon_r - 2 * np.pi * t / 12.0)
    er = -7.0 * np.exp(-((np.abs(lat2) - 8.0) / 6.0) ** 2) * np.cos(4 * lon_r + 2 * np.pi * t / 24.0)
    mrg = -7.0 * (lat2 / 8.0) * np.exp(-(lat2 / 8.0) ** 2) * np.cos(4 * lon_r + 2 * np.pi * t / 5.0)
    noise = rng.normal(0.0, 6.0, size=(days, len(lats), len(lons)))
    return dates, lats, lons, climatology_for(dates, coef) + mjo + kelvin + er + mrg + noise, coef


# --------------------------------------------------------------------------
# pictures and the Hovmoeller
# --------------------------------------------------------------------------

def _interp_ring(field: np.ndarray, lats: np.ndarray, lons: np.ndarray,
                 out_lat: np.ndarray, out_lon: np.ndarray) -> np.ndarray:
    """Bilinear (lat, lon) -> (out_lat rows, out_lon columns), periodic in longitude."""
    fy = np.interp(out_lat, lats, np.arange(len(lats)))
    step = lons[1] - lons[0]
    fx = ((out_lon - lons[0]) / step) % len(lons)
    y0 = np.clip(np.floor(fy).astype(int), 0, len(lats) - 2)
    wy = (fy - y0)[:, None]
    x0 = np.floor(fx).astype(int) % len(lons)
    x1 = (x0 + 1) % len(lons)
    wx = (fx - np.floor(fx))[None, :]
    a, b = field[y0][:, x0], field[y0][:, x1]
    c, d = field[y0 + 1][:, x0], field[y0 + 1][:, x1]
    top = a * (1 - wx) + b * wx
    bottom = c * (1 - wx) + d * wx
    return top * (1 - wy) + bottom * wy


def image_grid() -> tuple[np.ndarray, np.ndarray]:
    """(latitude per row, longitude per column) of the Web Mercator image."""
    x0, y0 = mercator(WEST, SOUTH)
    x1, y1 = mercator(EAST, NORTH)
    height = int(round(WIDTH * (y1 - y0) / (x1 - x0)))
    ys = y1 - (np.arange(height) + 0.5) * (y1 - y0) / height
    lat = np.degrees(2 * np.arctan(np.exp(ys / 6378137.0)) - np.pi / 2)
    lon = WEST + (np.arange(WIDTH) + 0.5) * (EAST - WEST) / WIDTH
    return lat, lon


def edge_fade(lat: np.ndarray) -> np.ndarray:
    """Opacity factor per latitude: 1 up to FADE_FROM, a smoothstep down to 0 at the image edge."""
    t = np.clip((NORTH - np.abs(lat)) / (NORTH - FADE_FROM), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


# The "waves only" shading: the four filtered waves added together, drawn with the anomaly's colours. The filters end
# at WAVE_LAT, so it is full strength to WAVE_SHADE_FROM and fades smoothly to nothing at WAVE_LAT (as the isolines do).
WAVE_SHADE_FROM = 15.0


def wave_edge_fade(lat: np.ndarray) -> np.ndarray:
    t = np.clip((WAVE_LAT - np.abs(lat)) / (WAVE_LAT - WAVE_SHADE_FROM), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def colourise(anom: np.ndarray) -> np.ndarray:
    """(rows, cols) anomaly -> (rows, cols, 4) uint8. NaN is fully transparent."""
    xs = [v for v, _ in COLORMAP]
    rgba = np.zeros(anom.shape + (4,), dtype=np.uint8)
    safe = np.nan_to_num(anom, nan=0.0)
    for k in range(4):
        rgba[..., k] = np.round(np.interp(safe, xs, [c[k] for _, c in COLORMAP])).astype(np.uint8)
    rgba[~np.isfinite(anom)] = 0
    return rgba


def hovmoeller(anom: np.ndarray, lats: np.ndarray, lons: np.ndarray, lat_band=None) -> np.ndarray:
    """(days, 360) mean anomaly over `lat_band` (default HOV_LAT), area-weighted, on a 1 degree ring."""
    lo, hi = lat_band or HOV_LAT
    band = (lats >= lo) & (lats <= hi)
    w = np.cos(np.deg2rad(lats[band]))[None, :, None]
    sub = anom[:, band, :]
    ok = np.isfinite(sub)
    mean = np.where(ok, sub, 0.0) * w
    with np.errstate(invalid="ignore", divide="ignore"):
        zonal = mean.sum(axis=1) / np.where(ok, w, 0.0).sum(axis=1)
    out_lon = np.arange(-179.5, 180.0, 1.0)
    rows = []
    for row in zonal:
        good = np.isfinite(row)
        if not good.any():
            rows.append(np.full(len(out_lon), np.nan))
            continue
        ext_lon = np.concatenate([lons[good] - 360.0, lons[good], lons[good] + 360.0])
        ext_val = np.tile(row[good], 3)
        rows.append(np.interp(out_lon, ext_lon, ext_val))
    return np.array(rows)


# --------------------------------------------------------------------------
# wave isolines
# --------------------------------------------------------------------------

WAVE_HOV_DLON = 2    # degrees per column of the waves' Hovmoeller (the waves are zonal wavenumber 14 or lower)
# Contour spacing on the waves' Hovmoeller, W m-2: about 1.5 standard deviations of each band-mean wave in the
# Oct to Dec 2026 test record (4.1, 6.4, 4.8, 2.4). Coarser than the map's, whose lines are not band means.
WAVE_HOV_INTERVAL = {"mjo": 6.0, "kelvin": 10.0, "er": 7.0, "mrg": 4.0}


def wave_hovmoeller(fields: dict, lats: np.ndarray, lons: np.ndarray, symmetry: dict, lat_band=None) -> dict:
    """Each wave's Hovmoeller: {name: (days, 360 / WAVE_HOV_DLON) mean over `lat_band` (default HOV_LAT)}. A wave
    filtered from the part of the field that is antisymmetric about the equator (MRG) averages to zero over a band
    that straddles the equator, so there it is averaged over the northern half only; a band wholly north or south
    of the equator is averaged as it is (the south has the opposite sign)."""
    lo, hi = lat_band or HOV_LAT
    out = {}
    k = int(round(WAVE_HOV_DLON))
    for nm, f in fields.items():
        if symmetry.get(nm) == "anti" and lo < 0 < hi:
            f = f.copy()
            f[:, lats < 0, :] = np.nan
        h = hovmoeller(f, lats, lons, (lo, hi))
        out[nm] = h.reshape(h.shape[0], h.shape[1] // k, k).mean(axis=2)
    return out


def contour_lines(field: np.ndarray, lats: np.ndarray, lons: np.ndarray, interval: float) -> list[dict]:
    """Isolines of a (lat, lon) field every `interval`, as [{"v": level, "c": [[lon, lat], ...]}, ...],
    coordinates to 0.1 degree. The ring of longitudes is closed first so a line crosses the dateline
    without a seam; a line may therefore run a little past 180."""
    from contourpy import contour_generator

    pad = 3
    x = np.concatenate([lons[-pad:] - 360.0, lons, lons[:pad] + 360.0])
    z = np.concatenate([field[:, -pad:], field, field[:, :pad]], axis=1)
    gen = contour_generator(x=x, y=lats, z=np.ma.masked_invalid(z))
    n = int(WAVE_MAX_LEVEL // interval)
    out = []
    for k in range(-n, n + 1):
        if k == 0:
            continue
        level = k * interval
        for line in gen.lines(level):
            if len(line) >= MIN_LINE_POINTS:
                out.append({"v": level, "c": np.round(line, 1).tolist()})
    return out


def wave_fields(olr: np.ndarray, dates, lats: np.ndarray, coef: np.ndarray | None,
                extension: tuple | None = None, keep_extension: bool = False):
    """Filtered wave fields for every day of the record -> (lats in the band, {name: (days, lat, lon)}).
    The filters work on the anomaly from the seasonal cycle (or from the record's own mean when there is
    no climatology: the bands lie well inside 96 days, so slow drift is not a worry here)."""
    band = np.abs(lats) <= WAVE_LAT
    sub = lats[band]
    if not np.allclose(sub, -sub[::-1]):
        raise SystemExit("the wave filters need latitudes symmetric about the equator within +-30")
    a = olr[:, band, :] - (climatology_for(dates, coef)[:, band, :] if coef is not None else 0.0)
    ext = None
    if extension is not None:
        # extension = (dates, OLR on the same grid, already bias-corrected): the days after the record,
        # from a forecast (olr_forecast.py). Same anomaly step as the record.
        ext_dates, ext_olr = extension
        ext = ext_olr[:, band, :] - (climatology_for(ext_dates, coef)[:, band, :] if coef is not None else 0.0)
    return sub, olr_waves.filter_waves(a, sub, extension=ext, keep_extension=keep_extension)


# --------------------------------------------------------------------------
# the run
# --------------------------------------------------------------------------

def build(dates, lats, lons, olr, sink: Sink, out_days: int = OUT_DAYS, coef: np.ndarray | None = None,
          extension: tuple | None = None, chi: tuple | None = None) -> dict:
    """`chi`, when given, is (dates, 200 hPa velocity potential record, forecast extension or None): the MJO's
    divergent wind is then published as one small picture per day (chi_wind.py). Optional, and never allowed to
    stop the OLR monitor from publishing."""
    # A forecast shorter than olr_waves.MIN_EXTENSION_DAYS does not fix the end of the record: ignore it.
    if extension is not None and extension[1].shape[0] < olr_waves.MIN_EXTENSION_DAYS:
        log(f"forecast extension is {extension[1].shape[0]} days, too short to help; not used")
        extension = None
    extended = extension is not None
    n_obs = len(dates)
    # With a forecast the anomaly and the waves are computed over record + forecast, and the forecast days are
    # published too (marked "forecast"): the maps for the days ahead.
    if extended:
        all_dates = list(dates) + list(extension[0])
        all_olr = np.concatenate([olr, extension[1]], axis=0)
    else:
        all_dates, all_olr = list(dates), olr
    anom = anomaly(all_olr, all_dates, coef)
    # The newest observed day with data, then out_days back from it that have an anomaly, then the forecast days.
    have = [i for i in range(n_obs) if np.isfinite(anom[i]).any()]
    if not have:
        raise SystemExit(f"no day has {BASE_DAYS} days of history behind it; need a longer record")
    keep = have[-out_days:] + list(range(n_obs, len(all_dates)))
    sel_dates = [all_dates[i] for i in keep]
    sel = anom[keep]
    # Waves need a long record; with less, the monitor still publishes the anomaly alone.
    waves = None
    if len(dates) >= WAVE_RECORD_DAYS:
        wlats, waves = wave_fields(olr, dates, lats, coef, extension, keep_extension=True)
    else:
        log(f"record is {len(dates)} days; {WAVE_RECORD_DAYS} are needed for the wave filters, publishing the anomaly only")

    lat_row, lon_col = image_grid()
    days = []
    for n_day, (d, field) in enumerate(zip(sel_dates, sel)):
        rgba = colourise(_interp_ring(field, lats, lons, lat_row, lon_col))
        rgba[..., 3] = np.round(rgba[..., 3] * edge_fade(lat_row)[:, None]).astype(np.uint8)
        body = webp_bytes(rgba)
        name = f"anom/{d:%Y%m%d}-{hashlib.sha256(body).hexdigest()[:8]}.webp"
        if not sink.exists(f"olr/{name}"):
            sink.put(f"olr/{name}", body, "image/webp", CACHE_IMAGE)
        entry = {"date": d.isoformat(), "image": name}
        if keep[n_day] >= n_obs:
            entry["forecast"] = True
        if waves is not None:
            wsum = sum(waves[nm][keep[n_day]] for nm in waves)
            wrgba = colourise(_interp_ring(wsum, wlats, lons, lat_row, lon_col))
            wrgba[..., 3] = np.round(wrgba[..., 3] * wave_edge_fade(lat_row)[:, None]).astype(np.uint8)
            wimg = webp_bytes(wrgba)
            winame = f"animw/{d:%Y%m%d}-{hashlib.sha256(wimg).hexdigest()[:8]}.webp"
            if not sink.exists(f"olr/{winame}"):
                sink.put(f"olr/{winame}", wimg, "image/webp", CACHE_IMAGE)
            entry["wimage"] = winame
            lines = {nm: {"interval": WAVE_INTERVAL[nm],
                          "lines": contour_lines(waves[nm][keep[n_day]], wlats, lons, WAVE_INTERVAL[nm])}
                     for nm in waves}
            wbody = json.dumps({"date": d.isoformat(), "waves": lines}, separators=(",", ":")).encode()
            wname = f"waves/{d:%Y%m%d}-{hashlib.sha256(wbody).hexdigest()[:8]}.json"
            if not sink.exists(f"olr/{wname}"):
                sink.put(f"olr/{wname}", wbody, "application/json", CACHE_IMAGE)
            entry["waves"] = wname
        days.append(entry)
    chi_block = None
    if chi is not None:
        try:
            import chi_wind

            chi_files, chi_block = chi_wind.build_winds(chi[0], chi[1], sink, [dt.date.fromisoformat(e["date"]) for e in days], chi[2])
            for e in days:
                if e["date"] in chi_files:
                    e["chi"] = chi_files[e["date"]]
            log(f"chi wind: {len(chi_files)} of {len(days)} days")
        except Exception as exc:  # noqa: BLE001 - a bad chi day or a missing library must not stop the OLR monitor
            log(f"chi wind skipped: {type(exc).__name__}: {exc}")
            chi_block = None
    n_fc = sum(1 for d in days if d.get("forecast"))
    log(f"{len(days)} day images, {days[0]['date']} to {days[-1]['date']}" + (f" ({n_fc} of them forecast)" if n_fc else ""))

    hov = hovmoeller(sel, lats, lons)
    waves_hov = None
    if waves is not None:
        wh = wave_hovmoeller({nm: waves[nm][keep] for nm in waves}, wlats, lons,
                             {nm: olr_waves.BANDS[nm]["symmetry"] for nm in waves})
        body = json.dumps({"lon0": -180.0 + WAVE_HOV_DLON / 2, "dlon": WAVE_HOV_DLON, "lat_band": list(HOV_LAT),
                           "interval": {nm: WAVE_HOV_INTERVAL[nm] for nm in waves},
                           "north_only": [nm for nm in waves if olr_waves.BANDS[nm]["symmetry"] == "anti"],
                           "values": {nm: [[None if not np.isfinite(v) else round(float(v), 1) for v in row] for row in rows]
                                      for nm, rows in wh.items()}}, separators=(",", ":")).encode()
        waves_hov = f"waves-hov-{hashlib.sha256(body).hexdigest()[:8]}.json"
        if not sink.exists(f"olr/{waves_hov}"):
            sink.put(f"olr/{waves_hov}", body, "application/json", CACHE_IMAGE)
    hov_bands = []
    for bid, bd in HOV_BANDS.items():
        entry_b = {"id": bid, "label": bd["label"], "lat_band": list(bd["lat"])}
        if bid != HOV_DEFAULT:                              # the default band is the manifest's own diagram
            hb = hovmoeller(sel, lats, lons, bd["lat"])
            payload = {"lat_band": list(bd["lat"]), "values": [[None if not np.isfinite(v) else int(round(float(v))) for v in row] for row in hb]}
            if waves is not None:
                whb = wave_hovmoeller({nm: waves[nm][keep] for nm in waves}, wlats, lons,
                                      {nm: olr_waves.BANDS[nm]["symmetry"] for nm in waves}, bd["lat"])
                payload["waves"] = {"values": {nm: [[None if not np.isfinite(v) else round(float(v), 1) for v in row] for row in rows]
                                               for nm, rows in whb.items()}}
            bbody = json.dumps(payload, separators=(",", ":")).encode()
            bname = f"hov-{bid}-{hashlib.sha256(bbody).hexdigest()[:8]}.json"
            if not sink.exists(f"olr/{bname}"):
                sink.put(f"olr/{bname}", bbody, "application/json", CACHE_IMAGE)
            entry_b["file"] = bname
        hov_bands.append(entry_b)
    base = f"{SMOOTH_DAYS}-day mean of the OLR anomaly from the seasonal cycle, minus its mean over the {BASE_DAYS} days up to the day"
    if coef is None:
        base = f"{SMOOTH_DAYS}-day mean minus the {BASE_DAYS} days up to the day, NO seasonal climatology: seasonal change leaks into the anomaly"
    method = base + ("; the days marked forecast are from the ECMWF IFS forecast, bias-corrected to the observed record, "
                     "and get less reliable the further ahead" if extended else "; the last 2 days are provisional")
    return {
        "format_version": FORMAT_VERSION,
        "generated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "unit": "W m-2",
        "method": method,
        "climatology": coef is not None,
        "forecast_days": n_fc,
        "chi": chi_block,
        "waves": None if waves is None else {
            "order": list(waves),
            "labels": {k: olr_waves.BANDS[k]["label"] for k in waves},
            "interval": WAVE_INTERVAL,
            "band_lat": WAVE_LAT,
            "extended": extended,
            "hovmoeller": waves_hov,
            "forecast_days": n_fc,
            "provisional_days": ({k: olr_waves.PROVISIONAL_DAYS_EXTENDED for k in waves} if extended
                                 else {k: olr_waves.PROVISIONAL_DAYS[k] for k in waves}),
            "bands": {k: {"wavenumber": list(olr_waves.BANDS[k]["s"]), "period_days": list(olr_waves.BANDS[k]["period"]),
                          "symmetry": olr_waves.BANDS[k]["symmetry"]} for k in waves},
        },
        "attribution": ATTRIBUTION,
        "projection": "web-mercator",
        "bounds": {"west": WEST, "east": EAST, "south": SOUTH, "north": NORTH},
        "days": days,
        "colormap": [[v, list(c)] for v, c in COLORMAP],
        "ticks": LEGEND_TICKS,
        "hov_bands": hov_bands,
        "hov_default": HOV_DEFAULT,
        "hovmoeller": {
            "lat_band": list(HOV_LAT),
            "lon0": -179.5, "dlon": 1.0,
            # one row per day, west to east, whole W m-2 (null where there is no data)
            "values": [[None if not np.isfinite(v) else int(round(float(v))) for v in row] for row in hov],
        },
    }


def make_climatology(paths: list[str], var: str, out: str, min_years: float = 10.0) -> None:
    fit = ClimatologyFit()
    lats = lons = None
    for path in sorted(paths):
        dates, la, lo, data = read_file(path, var)
        fit.add(dates, data)
        lats, lons = la, lo
        log(f"{path}: {len(dates)} days")
    if fit.days < min_years * 365:
        raise SystemExit(f"{fit.days} usable days is {fit.days / 365.25:.1f} years; a seasonal cycle needs {min_years:g}+")
    np.savez_compressed(out, coef=fit.coef().astype(np.float32), lats=lats, lons=lons,
                        days=fit.days, harmonics=HARMONICS)
    log(f"climatology from {fit.days} days written to {out}")


def load_climatology(path: str, lats: np.ndarray, lons: np.ndarray) -> np.ndarray:
    z = np.load(path)
    if not (np.allclose(z["lats"], lats) and np.allclose(z["lons"], lons)):
        raise SystemExit(f"{path}: climatology grid differs from the data's")
    return z["coef"].astype(np.float64)


def load_chi(sink: Sink, need: int, olr_dates, forecast: bool):
    """The 200 hPa velocity potential record and, with --forecast, its IFS extension -> (dates, chi, extension or
    None), or None when there is no chi archive yet or anything about it fails. The OLR monitor does not depend on it."""
    try:
        import chi_wind

        got = chi_wind.load(sink, need)
        if got is None:
            log("no chi archive: publishing the OLR monitor without the divergent wind")
            return None
        c_dates, c_chi = got
        log(f"chi: {len(c_dates)} days, {c_dates[0]} to {c_dates[-1]}")
        ext = None
        if forecast:
            import tempfile
            from pathlib import Path

            with tempfile.TemporaryDirectory() as work:
                f_dates, f_chi, bias = chi_wind.extension(olr_forecast.open_client(), c_dates[-1], Path(work),
                                                          observed_tail=c_chi[-olr_forecast.OVERLAP_DAYS:],
                                                          tail_dates=c_dates[-olr_forecast.OVERLAP_DAYS:])
            log(f"chi forecast extension: {len(f_dates)} days from {f_dates[0]}")
            ext = (f_dates, f_chi)
        return c_dates, c_chi, ext
    except SystemExit as exc:
        log(f"chi skipped: {exc}")
    except Exception as exc:  # noqa: BLE001 - the chi wind is optional: any failure leaves the OLR monitor unchanged
        log(f"chi skipped: {type(exc).__name__}: {exc}")
    return None


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--input", nargs="+", help="daily OLR NetCDF file(s), see read_file (unverified)")
    src.add_argument("--synthetic", action="store_true", help="made-up record, for development")
    src.add_argument("--archive", action="store_true",
                     help="the record kept in storage by olr_record.py (ERA5 history + daily IFS OLR), read from --dest or R2")
    ap.add_argument("--make-climatology", metavar="OUT.npz",
                    help="fit the seasonal cycle from --input (many years, one file per year is fine) and stop")
    ap.add_argument("--climatology", metavar="CLIM.npz", help="seasonal cycle made by --make-climatology")
    ap.add_argument("--no-climatology", action="store_true",
                    help="build without one anyway (seasonal change then leaks into the anomaly)")
    ap.add_argument("--var", default="olr", help="NetCDF variable name")
    ap.add_argument("--dry-run", action="store_true", help="write to --dest instead of R2")
    ap.add_argument("--dest", default="./out", help="output directory for --dry-run")
    ap.add_argument("--out-days", type=int, default=OUT_DAYS)
    ap.add_argument("--forecast", action="store_true",
                    help="extend the record with the IFS forecast OLR (olr_forecast.py) so the newest wave maps are firm; "
                         "needs ecmwf-opendata and cfgrib. With --synthetic: a made-up forecast, for testing")
    args = ap.parse_args()

    if args.make_climatology:
        if not args.input:
            raise SystemExit("--make-climatology needs --input")
        return make_climatology(args.input, args.var, args.make_climatology)

    need = max(args.out_days + BASE_DAYS + 5, WAVE_RECORD_DAYS + 10)
    extension = None
    if args.synthetic:
        extra = olr_forecast.EXTENSION_DAYS if args.forecast else 0
        dates, lats, lons, olr, coef = synthetic_record(need + extra)
        log("synthetic record: this is not weather")
        if extra:    # the last days stand in for a forecast: noisier, damped waves, and a constant offset
            rng = np.random.default_rng(7)
            fdates, fol = dates[-extra:], olr[-extra:]
            clim = climatology_for(fdates, coef)
            extension = (fdates, clim + 0.7 * (fol - clim) + 3.0 + rng.normal(0, 3.0, fol.shape))
            dates, olr = dates[:-extra], olr[:-extra]
    else:
        if args.archive:
            import olr_record

            dates, lats, lons, olr = olr_record.load(Sink(args.dest, args.dry_run), need)
            source = "archive (ERA5 history, IFS since)"
        else:
            dates, lats, lons, olr = read_olr(args.input, args.var)
            source = "files"
        log(f"read {len(dates)} days from the {source}, {dates[0]} to {dates[-1]}")
        coef = None
        if args.climatology:
            coef = load_climatology(args.climatology, lats, lons)
        elif not args.no_climatology:
            raise SystemExit("no seasonal climatology: make one with --make-climatology, "
                             "or pass --no-climatology to accept seasonal leakage")
    dates, olr = dates[-need:], olr[-need:]
    if args.forecast and extension is None:
        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as work:
            f_dates, f_olr, bias = olr_forecast.extension(
                olr_forecast.open_client(), dates[-1], lats, lons, Path(work),
                observed_tail=olr[-olr_forecast.OVERLAP_DAYS:], tail_dates=dates[-olr_forecast.OVERLAP_DAYS:])
        log(f"forecast extension: {len(f_dates)} days from {f_dates[0]}, "
            f"bias correction {'none (no overlapping run)' if bias is None else f'{bias.min():+.1f} to {bias.max():+.1f} W m-2'}")
        extension = (f_dates, f_olr)

    sink = Sink(args.dest, args.dry_run)
    chi = None
    if args.archive:
        chi = load_chi(sink, need, dates, args.forecast)
    manifest = build(dates, lats, lons, olr, sink, args.out_days, coef, extension, chi)
    if args.archive:
        manifest["attribution"] = ("OLR from ECMWF model data: ERA5 (Copernicus Climate Change Service, Hersbach et al. 2020) "
                                   "and IFS open data (CC BY 4.0); model output, not a satellite measurement")
        manifest["model_olr"] = True
    elif extension is not None and not args.synthetic and manifest["waves"] and manifest["waves"]["extended"]:
        manifest["attribution"] += " · Wave maps use ECMWF IFS open-data forecasts for the days ahead (CC BY 4.0)"
    if args.synthetic:
        manifest["attribution"] = "Synthetic data for development, not observations"
        manifest["synthetic"] = True
    previous = sink.read_json("olr/manifest.json")
    sink.put("olr/manifest.json", json.dumps(manifest, separators=(",", ":")).encode(),
             "application/json", CACHE_MANIFEST)
    if previous:                                         # drop pictures that left the window
        live = {d["image"] for d in manifest["days"]} | {d[k] for d in manifest["days"] for k in ("waves", "wimage", "chi") if k in d}
        for d in previous.get("days", []):
            for key in (d["image"], d.get("waves"), d.get("wimage"), d.get("chi")):
                if key and key not in live:
                    sink.delete(f"olr/{key}")
    log("done")


if __name__ == "__main__":
    sys.exit(main())
