#!/usr/bin/env python3
"""
Volcanic sulphur dioxide over Indonesia, for the Mountain hiking preset.

Source: CAMS global atmospheric composition forecasts (Copernicus Atmosphere Data Store, CC BY licence),
variable `total_column_volcanic_sulphur_dioxide` (kg m-2, the SO2 column that the model attributes to volcanic
emissions; available from 12 November 2024). It is a model forecast on a 0.4 degree grid (about 40 km),
not a satellite measurement and not an official volcano alert. A column is the SO2 in the whole air column
above the point, here converted to Dobson units (DU).

What it writes (under so2/ on R2, or --dest with --dry-run):
  manifest.json          run, steps (valid time, image, maximum DU), image bounds, thresholds, attribution
  <run>/fNNN.webp        one Web Mercator image per forecast step: transparent below the first threshold
                         (LOW_DU), a dark violet that deepens with the column above it
  points.json            for every mountain in web/hiking/mountains.json, the largest column (DU) within
                         one grid cell of the summit at every step (a plume drifts, a point is too strict)

    python3 so2_cams.py --dry-run --dest ../web/data/preset-test      # needs ADS_API_KEY in the environment
    python3 so2_cams.py                                               # publish to R2

Needs the environment variable ADS_API_KEY (a Copernicus ADS personal token) and, to publish, the R2
variables. The CAMS licence must have been accepted once on the dataset page.

Not yet checked against a real download: the request keys for this dataset are written in the style of the
CDS requests this project already makes (olr_record.py); `request_variants` tries two shapes and the log says
which one worked.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import sys
import tempfile
from pathlib import Path

import numpy as np

from himawari import Sink, log, mercator, webp_bytes

DATASET = "cams-global-atmospheric-composition-forecasts"
ADS_URL = "https://ads.atmosphere.copernicus.eu/api"
VARIABLE = "total_column_volcanic_sulphur_dioxide"

# North, West, South, East: Indonesia with a margin for plumes that drift away.
AREA = [12.0, 93.0, -13.0, 143.0]
LEAD_HOURS = list(range(0, 121, 3))   # the forecast runs five days; hourly single-level, 3-hourly here

# 1 DU = 2.6867e20 molecules m-2 x 64.066 g mol-1 / 6.02214e23 = 2.858e-5 kg m-2
KG_M2_PER_DU = 2.858e-5
LOW_DU = 1.0      # below this the image is transparent: only the high concentrations are drawn
# (DU, RGBA): dark violet, deeper and more opaque as the column grows
STOPS = [
    (1.0, (118, 52, 168, 90)),
    (2.0, (104, 36, 156, 150)),
    (5.0, (84, 22, 138, 205)),
    (10.0, (60, 12, 112, 235)),
    (20.0, (32, 4, 76, 250)),
]
# What the panel says for a column (DU): lower edge, word
LEVELS = [(1.0, "Detected"), (5.0, "Elevated"), (20.0, "High")]

WIDTH = 900
ATTRIBUTION = (
    "Generated using Copernicus Atmosphere Monitoring Service information: CAMS global atmospheric "
    "composition forecasts (ECMWF), CC BY"
)


def forecast_run(now: dt.datetime) -> list[dt.datetime]:
    """Cycles to try, newest first. 00z is guaranteed by 10:00 UTC and 12z by 22:00 UTC."""
    out = []
    day = now.replace(hour=0, minute=0, second=0, microsecond=0)
    for back in range(0, 3):
        d = day - dt.timedelta(days=back)
        for h in (12, 0):
            t = d + dt.timedelta(hours=h)
            if t + dt.timedelta(hours=10) <= now:   # either run is complete 10 hours after its base time
                out.append(t)
    return out


def request_variants(run: dt.datetime) -> list[dict]:
    base = {
        "variable": [VARIABLE],
        "date": [run.strftime("%Y-%m-%d")],
        "time": [run.strftime("%H:00")],
        "leadtime_hour": [str(h) for h in LEAD_HOURS],
        "type": ["forecast"],
        "area": AREA,
    }
    return [
        {**base, "data_format": "netcdf", "download_format": "unarchived"},   # the style olr_record.py uses
        {**base, "format": "netcdf"},                                          # the older ADS keys
    ]


def download(client, run: dt.datetime, target: Path) -> None:
    last = None
    for n, req in enumerate(request_variants(run)):
        try:
            client.retrieve(DATASET, req, str(target))
            log(f"downloaded with request shape {n + 1}")
            return
        except Exception as err:   # noqa: BLE001 - the API raises plain exceptions for every refusal
            last = err
            log(f"request shape {n + 1} refused: {str(err)[:300]}")
    raise RuntimeError(f"CAMS download failed for {run:%Y-%m-%dT%HZ}: {last}")


def read_netcdf(path: Path, run: dt.datetime):
    """-> (times: list[datetime], lat ascending, lon ascending, du: (steps, lat, lon))."""
    from netCDF4 import Dataset, num2date

    with Dataset(str(path)) as nc:
        names = list(nc.variables)
        var = next((n for n in names if n in ("tcvso2", "tc_vso2", "tc_VSO2", "total_column_volcanic_sulphur_dioxide")), None)
        if var is None:   # the short name is not documented here: take the one data variable with 3 dimensions
            var = next(n for n in names if len(nc.variables[n].dimensions) >= 3 and n not in ("latitude", "longitude"))
            log(f"variable name not recognised, using '{var}'")
        log("NetCDF file: " + ", ".join(f"{n}{tuple(nc.variables[n].dimensions)}" for n in names))
        tname = next(n for n in ("valid_time", "time") if n in names)
        lat = np.asarray(nc.variables["latitude"][:], dtype=float)
        lon = np.asarray(nc.variables["longitude"][:], dtype=float)
        data = np.ma.filled(nc.variables[var][:], np.nan).astype(float)
        tv = nc.variables[tname]
        raw = np.ma.filled(np.ma.asarray(tv[:]), np.nan).astype(float).ravel()   # a masked array has no .year: plain numbers first
        stamps = num2date(raw.tolist(), tv.units, only_use_cftime_datetimes=False, only_use_python_datetimes=True)
        times = [dt.datetime(t.year, t.month, t.day, t.hour, tzinfo=dt.timezone.utc) for t in stamps]
    if data.ndim == 4:   # (time, step, lat, lon) in some files: flatten the first two
        data = data.reshape(-1, data.shape[-2], data.shape[-1])
        times = times if len(times) == data.shape[0] else [run + dt.timedelta(hours=h) for h in LEAD_HOURS[:data.shape[0]]]
    if lat[0] > lat[-1]:
        lat, data = lat[::-1], data[:, ::-1, :]
    lon = np.where(lon > 180, lon - 360, lon)
    order = np.argsort(lon)
    lon, data = lon[order], data[:, :, order]
    du = data / KG_M2_PER_DU
    return times, lat, lon, np.clip(du, 0, None)


def colourise(du: np.ndarray) -> np.ndarray:
    """(rows, cols) DU -> (rows, cols, 4) uint8; transparent below LOW_DU and for NaN."""
    xs = [s[0] for s in STOPS]
    out = np.zeros(du.shape + (4,), dtype=np.uint8)
    ok = np.isfinite(du) & (du >= LOW_DU)
    v = np.where(ok, du, LOW_DU)
    for c in range(4):
        ch = np.interp(v, xs, [s[1][c] for s in STOPS])
        out[..., c] = np.where(ok, ch, 0).astype(np.uint8)
    return out


def image_grid() -> tuple[np.ndarray, np.ndarray, list]:
    north, west, south, east = AREA
    x0, y0 = mercator(west, south)
    x1, y1 = mercator(east, north)
    height = int(round(WIDTH * (y1 - y0) / (x1 - x0)))
    ys = y1 - (np.arange(height) + 0.5) * (y1 - y0) / height
    lat = np.degrees(2 * np.arctan(np.exp(ys / 6378137.0)) - np.pi / 2)
    lon = west + (np.arange(WIDTH) + 0.5) * (east - west) / WIDTH
    # MapLibre image-source corners: top-left, top-right, bottom-right, bottom-left (lon, lat)
    return lat, lon, [[west, north], [east, north], [east, south], [west, south]]


def bilinear(field: np.ndarray, lat: np.ndarray, lon: np.ndarray, qlat: np.ndarray, qlon: np.ndarray) -> np.ndarray:
    fy = np.interp(qlat, lat, np.arange(len(lat)))
    fx = np.interp(qlon, lon, np.arange(len(lon)))
    y0 = np.clip(np.floor(fy).astype(int), 0, len(lat) - 2)
    x0 = np.clip(np.floor(fx).astype(int), 0, len(lon) - 2)
    wy, wx = (fy - y0)[:, None], (fx - x0)[None, :]
    a = field[np.ix_(y0, x0)]
    b = field[np.ix_(y0, x0 + 1)]
    c = field[np.ix_(y0 + 1, x0)]
    d = field[np.ix_(y0 + 1, x0 + 1)]
    return (a * (1 - wx) + b * wx) * (1 - wy) + (c * (1 - wx) + d * wx) * wy


def window_max(du: np.ndarray, lat: np.ndarray, lon: np.ndarray, plat: float, plon: float) -> float:
    """The largest column within one grid cell of the point (3 x 3 cells), or NaN outside the area."""
    if not (lat[0] <= plat <= lat[-1] and lon[0] <= plon <= lon[-1]):
        return float("nan")
    iy = int(np.argmin(np.abs(lat - plat)))
    ix = int(np.argmin(np.abs(lon - plon)))
    block = du[max(iy - 1, 0):iy + 2, max(ix - 1, 0):ix + 2]
    return float(np.nanmax(block)) if np.isfinite(block).any() else float("nan")


def build(times, lat, lon, du, run: dt.datetime, mountains: list[dict], sink: Sink) -> dict:
    qlat, qlon, corners = image_grid()
    prefix = run.strftime("%Y-%m-%dT%HZ")
    steps = []
    points = {m["id"]: [] for m in mountains}
    for i, t in enumerate(times):
        field = du[i]
        img = colourise(bilinear(np.nan_to_num(field, nan=0.0), lat, lon, qlat, qlon))
        key = f"{prefix}/f{int((t - run).total_seconds() // 3600):03d}.webp"
        sink.put(f"so2/{key}", webp_bytes(img), "image/webp", "public, max-age=31536000, immutable")
        steps.append({"valid": t.strftime("%Y-%m-%dT%H:%MZ"), "image": key, "maxDu": round(float(np.nanmax(field)), 2)})
        for m in mountains:
            points[m["id"]].append(round(window_max(field, lat, lon, m["lat"], m["lon"]), 2))
    sink.put("so2/points.json", json.dumps({"run": prefix, "valid": [s["valid"] for s in steps], "points": points},
                                           separators=(",", ":")).encode(), "application/json", "public, max-age=300")
    manifest = {
        "run": prefix, "source": "CAMS global atmospheric composition forecasts, total column volcanic SO2",
        "unit": "DU", "lowDu": LOW_DU, "stops": [[v, list(c)] for v, c in STOPS], "levels": [[v, w] for v, w in LEVELS],
        "projection": "web-mercator", "coordinates": corners, "steps": steps, "attribution": ATTRIBUTION,
        "note": "Model forecast on a 0.4 degree grid, not a satellite measurement and not an official alert.",
    }
    sink.put("so2/manifest.json", json.dumps(manifest, separators=(",", ":")).encode(), "application/json",
             "public, max-age=300")
    return manifest


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dry-run", action="store_true", help="write under --dest instead of R2")
    ap.add_argument("--dest", default="so2-out")
    ap.add_argument("--run", default=None, help="a named run, e.g. 2026-12-18T00Z (default: the newest ready)")
    ap.add_argument("--input", default=None, help="a NetCDF file already downloaded (skips the download)")
    ap.add_argument("--mountains", default=str(Path(__file__).resolve().parent.parent / "web/hiking/mountains.json"))
    args = ap.parse_args()

    mountains = json.loads(Path(args.mountains).read_text())["mountains"]
    now = dt.datetime.now(dt.timezone.utc)
    runs = ([dt.datetime.strptime(args.run, "%Y-%m-%dT%HZ").replace(tzinfo=dt.timezone.utc)] if args.run
            else forecast_run(now))
    sink = Sink(args.dest, args.dry_run)

    with tempfile.TemporaryDirectory() as work:
        target = Path(args.input) if args.input else Path(work) / "so2.nc"
        run = runs[0]
        if not args.input:
            key = os.environ.get("ADS_API_KEY")
            if not key:
                log("ADS_API_KEY is not set")
                return 2
            import cdsapi

            client = cdsapi.Client(url=ADS_URL, key=key)
            for cand in runs[:3]:
                try:
                    download(client, cand, target)
                    run = cand
                    break
                except RuntimeError as err:
                    log(str(err))
            else:
                return 1
        times, lat, lon, du = read_netcdf(target, run)
        log(f"{len(times)} steps from {run:%Y-%m-%dT%HZ}; grid {len(lat)}x{len(lon)}; max {np.nanmax(du):.2f} DU")
        manifest = build(times, lat, lon, du, run, mountains, sink)
        log(f"published {len(manifest['steps'])} steps")
    return 0


if __name__ == "__main__":
    sys.exit(main())
