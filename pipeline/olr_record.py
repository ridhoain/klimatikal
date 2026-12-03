"""
The OLR record for the MJO and wave monitor, built from ECMWF model OLR instead of an observed product.

Why: the observed record (NOAA OLR Daily CDR) is not reachable at the moment (olr_anom.py explains), and every
other observed product is a regional or short one. ECMWF's model OLR is global, long, and the same model
family as the forecast days the monitor appends (olr_forecast.py), so the seam between record and forecast is
small. It is model OLR, not a measurement, and the page and the manifest must say so.

Three parts, one grid (1 degree, latitudes -90..90 and longitudes -180..179, both ascending):

  history     ERA5 (Copernicus Climate Data Store, hourly `top_net_thermal_radiation`) averaged to days:
              `seed` fills the archive with the last ~year, `climate-files` writes the 10+ years the
              seasonal climatology needs (olr_anom.py --make-climatology reads them).
  live        every day, `update` adds the days since the last archived one from the IFS forecasts: day t
              from the 00Z run of date t at lead 0 (olr_forecast.fetch_day). The open-data server keeps
              about four runs, so a job that misses a day or two heals itself; longer and there is a gap,
              filled by straight-line interpolation when it is short (fill_gaps) and left empty when not.
  archive     one small file per day under olr/record/ plus index.json (the dates), in the same storage as
              everything else. `load` reads the newest days back for olr_anom.py --archive.

Checked against one real day (2026-11-20, the CDS, 2026-11-29): variable `ttr` (J m-2), time variable
`valid_time` in seconds since 1970, 24 hourly stamps, latitude 90 to -90, longitude 0 to 359, values per hour
(76 to 380 W m-2 once divided by 3600, so accumulated over the hour, not since 00 UTC), area-weighted global
mean 241 W m-2, the convective Maritime Continent lower than the eastern Pacific. The reader accepts the old
time names too. Not checked: older years (the climatology files), and ERA5T against final ERA5. A day here is the 24 stamps of a UTC
date, which is the window one hour early; that does not matter for a daily anomaly.
ERA5T, the newest ERA5, is about five days behind and can be revised once the final one is out.

    python3 olr_record.py seed --start 2026-03-01 --end 2026-11-24 --dry-run --dest ../web/data/preset-test
    python3 olr_record.py climate-files --start-year 1995 --end-year 2024 --out-dir era5-olr
    python3 olr_anom.py --input era5-olr/olr-*.nc --make-climatology olr-clim.npz
    python3 olr_record.py update --dry-run --dest ../web/data/preset-test
    python3 olr_anom.py --archive --climatology olr-clim.npz --forecast --dry-run --dest ../web/data/preset-test
"""

from __future__ import annotations

import argparse
import datetime as dt
import io
import json
import sys
import tempfile
from pathlib import Path

import numpy as np

import olr_forecast
from himawari import Sink, log

LATS = np.arange(-90.0, 90.1, 1.0)
LONS = np.arange(-180.0, 180.0, 1.0)
INDEX_KEY = "olr/record/index.json"
CACHE_FILE = "public, max-age=31536000, immutable"
CACHE_INDEX = "public, max-age=300"
MAX_FILL_DAYS = 3


# --------------------------------------------------------------------------
# ERA5 hourly ttr -> daily OLR
# --------------------------------------------------------------------------

def daily_from_hourly(stamps: list[dt.datetime], ttr: np.ndarray):
    """Hourly accumulated ttr (J m-2 per hour, negative) -> (dates, daily mean OLR W m-2). A date needs all
    24 stamps; a date with fewer is dropped."""
    by_day: dict[dt.date, list[int]] = {}
    for i, t in enumerate(stamps):
        by_day.setdefault(t.date(), []).append(i)
    dates = sorted(d for d, idx in by_day.items() if len(idx) == 24)
    out = np.stack([-ttr[by_day[d]].sum(axis=0) / 86400.0 for d in dates]) if dates else np.empty((0,) + ttr.shape[1:])
    return dates, out


def to_archive_grid(field: np.ndarray, lats: np.ndarray, lons: np.ndarray) -> np.ndarray:
    """(..., lat, lon) on any ordering -> the archive grid (lat ascending -90..90, lon -180..179), by
    reordering only. The ERA5 1 degree grid already is this grid, so nothing is interpolated."""
    lats = np.asarray(lats, dtype=np.float64)
    lons = ((np.asarray(lons, dtype=np.float64) + 180.0) % 360.0) - 180.0
    if not (len(lats) == len(LATS) and len(lons) == len(LONS)
            and np.allclose(np.sort(lats), LATS) and np.allclose(np.sort(lons), LONS)):
        raise SystemExit("ERA5 grid is not the 1 degree grid; request it with grid [1, 1]")
    return np.asarray(field)[..., np.argsort(lats), :][..., np.argsort(lons)]


def read_era5_file(path: str, var: str = "ttr"):
    """A CDS NetCDF of hourly ttr -> (dates, olr (days, lat, lon) on the archive grid), one day at a time so
    a year of hours never sits in memory. Layout checked on one real day, see the module docstring."""
    from netCDF4 import Dataset, num2date

    with Dataset(path) as ds:
        if var not in ds.variables:
            raise SystemExit(f"{path}: no variable {var!r} (has {sorted(ds.variables)})")
        tname = "valid_time" if "valid_time" in ds.variables else "time"
        tv = ds.variables[tname]
        times = num2date(tv[:], tv.units, only_use_cftime_datetimes=False, only_use_python_datetimes=True)
        la = ds.variables["latitude" if "latitude" in ds.variables else "lat"][:]
        lo = ds.variables["longitude" if "longitude" in ds.variables else "lon"][:]
        if ds.variables[var].ndim != 3:
            raise SystemExit(f"{path}: expected (time, lat, lon), got {ds.variables[var].shape}")
        by_day: dict[dt.date, list[int]] = {}
        for i, t in enumerate(times):
            by_day.setdefault(t.date(), []).append(i)
        dates, days = [], []
        for d in sorted(by_day):
            idx = by_day[d]
            if len(idx) != 24:
                continue
            block = np.ma.filled(ds.variables[var][idx[0]:idx[-1] + 1].astype(np.float64), np.nan)
            days.append(-block.sum(axis=0) / 86400.0)
            dates.append(d)
    olr = np.stack(days) if days else np.empty((0, len(la), len(lo)))
    return dates, to_archive_grid(olr, la, lo)


def era5_months(client, year: int, months: list[int], workdir: Path):
    """Several months of one year in a single CDS request -> (dates, olr). One big request waits in the
    queue once; twelve small ones wait twelve times (and the CDS refuses a second while one is queued)."""
    target = workdir / (f"era5-ttr-{year}{months[0]:02d}.nc" if len(months) == 1
                        else f"era5-ttr-{year}{months[0]:02d}-{months[-1]:02d}.nc")
    if not target.exists():
        client.retrieve("reanalysis-era5-single-levels", {
            "product_type": ["reanalysis"],
            "variable": ["top_net_thermal_radiation"],
            "year": [f"{year}"], "month": [f"{m:02d}" for m in months],
            "day": [f"{d:02d}" for d in range(1, 32)],
            "time": [f"{h:02d}:00" for h in range(24)],
            "data_format": "netcdf", "download_format": "unarchived",
            "grid": [1, 1],
        }, str(target))
    return read_era5_file(str(target))


def era5_month(client, year: int, month: int, workdir: Path):
    """One month of daily OLR from the CDS -> (dates, olr)."""
    return era5_months(client, year, [month], workdir)


def chunks(start: dt.date, end: dt.date, max_months: int = 6):
    """[(year, [months])]: the months from start to end, split at year boundaries and every max_months."""
    out: dict[tuple[int, int], list[int]] = {}
    for y, m in month_range(start, end):
        out.setdefault((y, (m - 1) // max_months), []).append(m)
    return [(y, ms) for (y, _), ms in out.items()]


def month_range(start: dt.date, end: dt.date):
    y, m = start.year, start.month
    while (y, m) <= (end.year, end.month):
        yield y, m
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)


def write_year_file(path: str, dates: list[dt.date], olr: np.ndarray) -> None:
    """The layout olr_anom.read_file reads: variable `olr` (time, lat, lon), `days since 1970-01-01`."""
    from netCDF4 import Dataset

    with Dataset(path, "w") as ds:
        ds.createDimension("time", len(dates))
        ds.createDimension("lat", len(LATS))
        ds.createDimension("lon", len(LONS))
        t = ds.createVariable("time", "f8", ("time",)); t.units = "days since 1970-01-01"
        t[:] = [(d - dt.date(1970, 1, 1)).days for d in dates]
        ds.createVariable("lat", "f4", ("lat",))[:] = LATS
        ds.createVariable("lon", "f4", ("lon",))[:] = LONS
        v = ds.createVariable("olr", "f4", ("time", "lat", "lon"), zlib=True, fill_value=np.float32(np.nan))
        v[:] = olr.astype(np.float32)


# --------------------------------------------------------------------------
# the archive
# --------------------------------------------------------------------------

def read_index(sink: Sink) -> list[dt.date]:
    idx = sink.read_json(INDEX_KEY)
    return sorted(dt.date.fromisoformat(d) for d in idx["dates"]) if idx else []


def write_index(sink: Sink, dates) -> None:
    body = json.dumps({"grid": {"lat": [-90, 90, 1], "lon": [-180, 179, 1]}, "unit": "W m-2",
                       "dates": [d.isoformat() for d in sorted(set(dates))]}, separators=(",", ":")).encode()
    sink.put(INDEX_KEY, body, "application/json", CACHE_INDEX)


def put_day(sink: Sink, day: dt.date, field: np.ndarray) -> None:
    buf = io.BytesIO()
    np.savez_compressed(buf, olr=np.asarray(field, dtype=np.float16))   # 0.1 W m-2 steps near 250: far below the signal
    sink.put(f"olr/record/{day:%Y%m%d}.npz", buf.getvalue(), "application/octet-stream", CACHE_FILE)


def get_day(sink: Sink, day: dt.date):
    raw = sink.read_bytes(f"olr/record/{day:%Y%m%d}.npz")
    if raw is None:
        return None
    return np.load(io.BytesIO(raw))["olr"].astype(np.float64)


def fill_gaps(dates: list[dt.date], olr: np.ndarray, max_days: int = MAX_FILL_DAYS):
    """A consecutive-day record from what the archive has: days it lacks are interpolated in time when the
    hole is at most `max_days` long, and left NaN otherwise. -> (all dates, olr, list of filled dates)."""
    first, last = dates[0], dates[-1]
    full = [first + dt.timedelta(days=i) for i in range((last - first).days + 1)]
    have = {d: i for i, d in enumerate(dates)}
    out = np.full((len(full),) + olr.shape[1:], np.nan)
    for j, d in enumerate(full):
        if d in have:
            out[j] = olr[have[d]]
    filled = []
    j = 0
    while j < len(full):
        if full[j] in have:
            j += 1
            continue
        k = j
        while k < len(full) and full[k] not in have:
            k += 1
        if k - j <= max_days and j > 0 and k < len(full):
            for m in range(j, k):
                w = (m - j + 1) / (k - j + 1)
                out[m] = (1 - w) * out[j - 1] + w * out[k]
                filled.append(full[m])
        j = k
    return full, out, filled


def load(sink: Sink, days: int):
    """The newest `days` of the archive -> (dates, lats, lons, olr) in the shape olr_anom.build wants, short
    holes filled. Stops at the first long hole going back: a record with a hole in it is not a record."""
    have = read_index(sink)
    if not have:
        raise SystemExit("the OLR archive is empty: run `olr_record.py seed` first")
    want = have[-days:]
    fields = []
    for d in want:
        f = get_day(sink, d)
        if f is None:
            raise SystemExit(f"archive index lists {d} but olr/record/{d:%Y%m%d}.npz is missing")
        fields.append(f)
    full, olr, filled = fill_gaps(want, np.stack(fields))
    if filled:
        log(f"interpolated {len(filled)} missing day(s): {', '.join(d.isoformat() for d in filled)}")
    ok = np.isfinite(olr).reshape(len(full), -1).any(axis=1)
    if not ok.all():                     # a hole too long to fill: keep only the newest unbroken stretch
        start = max(i for i in range(len(full)) if not ok[i]) + 1
        log(f"archive has a hole of more than {MAX_FILL_DAYS} days before {full[start]}; using the days after it")
        full, olr = full[start:], olr[start:]
    return full, LATS.copy(), LONS.copy(), olr


# --------------------------------------------------------------------------
# filling it
# --------------------------------------------------------------------------

def seed(sink: Sink, client, start: dt.date, end: dt.date, workdir: Path) -> int:
    """Fill the archive from ERA5, in a few large requests sent one after the other (up to six months of one
    year each). `client` is a CDS client or a function returning one. The archive is written as each request
    arrives, so an interrupted run keeps what it has; downloads stay in `workdir` and are not requested twice."""
    have = set(read_index(sink))
    added = 0
    cds = client() if callable(client) else client
    for y, months in chunks(start, end):
        dates, olr = era5_months(cds, y, months, workdir)
        for d, f in zip(dates, olr):
            if start <= d <= end and d not in have:
                put_day(sink, d, f)
                have.add(d)
                added += 1
        write_index(sink, have)
        log(f"ERA5 {y} months {months[0]}-{months[-1]}: archive now {len(have)} days")
    return added


def push(sink: Sink, src: Path) -> int:
    """Copy an archive made elsewhere (a --dry-run seed in `src`, holding olr/record/) into `sink`, skipping
    what is already there, the index last so a half-finished copy is never read as complete."""
    files = sorted((src / "olr" / "record").glob("*.npz"))
    if not files:
        raise SystemExit(f"no olr/record/*.npz under {src}")
    sent = 0
    for f in files:
        key = f"olr/record/{f.name}"
        if not sink.exists(key):
            sink.put(key, f.read_bytes(), "application/octet-stream", CACHE_FILE)
            sent += 1
    index = src / INDEX_KEY if (src / INDEX_KEY).exists() else None
    if index is not None:
        sink.put(INDEX_KEY, index.read_bytes(), "application/json", CACHE_INDEX)
    return sent


def update(sink: Sink, ifs_client, today: dt.date, workdir: Path, fetch=None) -> list[dt.date]:
    """Add the days from the one after the newest archived day to yesterday, from the IFS 00Z runs of those
    days at lead 0. `fetch(day) -> field on the archive grid` is replaceable for tests."""
    have = read_index(sink)
    if not have:
        raise SystemExit("the OLR archive is empty: run `olr_record.py seed` first")
    run = olr_forecast.newest_run(ifs_client) if fetch is None else today
    oldest_kept = run - dt.timedelta(days=3)
    added = []
    d = have[-1] + dt.timedelta(days=1)
    while d <= today - dt.timedelta(days=1):
        if d < oldest_kept and fetch is None:
            log(f"{d}: the open-data server no longer has that run; leaving a hole")
            d += dt.timedelta(days=1)
            continue
        if fetch is not None:
            field = fetch(d)
        else:
            raw, la, lo = olr_forecast.fetch_day(ifs_client, d, 0, workdir)
            field = olr_forecast.regrid(raw, la, lo, LATS, LONS)
        put_day(sink, d, field)
        added.append(d)
        d += dt.timedelta(days=1)
    if added:
        write_index(sink, have + added)
        log(f"archive: added {added[0]} to {added[-1]}")
    else:
        log("archive is up to date")
    return added


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("seed", "update", "push"):
        p = sub.add_parser(name)
        p.add_argument("--dry-run", action="store_true", help="write to --dest instead of R2")
        p.add_argument("--dest", default="./out")
        if name == "push":
            p.add_argument("--src", required=True, help="folder holding olr/record/ from a --dry-run seed")
        if name == "seed":
            p.add_argument("--start", type=dt.date.fromisoformat, required=True)
            p.add_argument("--end", type=dt.date.fromisoformat, required=True)
            p.add_argument("--workdir", default=None, help="keep the downloaded files here (default: a temporary folder)")
    p = sub.add_parser("climate-files", help="years of ERA5 daily OLR as NetCDF, for olr_anom.py --make-climatology")
    p.add_argument("--start-year", type=int, required=True)
    p.add_argument("--end-year", type=int, required=True)
    p.add_argument("--out-dir", default="era5-olr")
    p.add_argument("--workdir", default=None, help="where the downloads go (default: a temporary folder)")
    args = ap.parse_args()

    with tempfile.TemporaryDirectory() as work:
        if args.cmd == "climate-files":
            import cdsapi

            client = cdsapi.Client()
            out = Path(args.out_dir)
            out.mkdir(parents=True, exist_ok=True)
            for year in range(args.start_year, args.end_year + 1):
                target = out / f"olr-{year}.nc"
                if target.exists():
                    continue
                # one CDS request per year (twelve would each wait in the queue)
                dates, parts = [], []
                for y, months in chunks(dt.date(year, 1, 1), dt.date(year, 12, 31), max_months=12):
                    d, o = era5_months(client, y, months, Path(args.workdir or work))
                    dates += d
                    parts.append(o)
                    for f in Path(args.workdir or work).glob(f"era5-ttr-{y}*.nc"):
                        f.unlink()                      # the year is in `target` now; keep the disk small
                write_year_file(str(target), dates, np.concatenate(parts))
                log(f"{target}: {len(dates)} days")
            return
        sink = Sink(args.dest, args.dry_run)
        if args.cmd == "push":
            log(f"pushed {push(sink, Path(args.src))} new day files")
        elif args.cmd == "seed":
            import cdsapi

            log(f"seeded {seed(sink, cdsapi.Client, args.start, args.end, Path(args.workdir or work))} days")
        else:
            update(sink, olr_forecast.open_client(), dt.datetime.now(dt.timezone.utc).date(), Path(work))


if __name__ == "__main__":
    sys.exit(main())
