"""Download the forecast rain fields a benchmark needs, by byte range, and keep a Southeast Asia crop.

    python fetch_bench.py --product ifs  --chirps ../../zom-eval/data/chirps_v3_dekad_java_2025-02_2026-10.nc \
        --out ../../runs/bench/0/raw [--from 2025-03-01] [--plan]

Products (00 UTC runs only; all open data, commercial use allowed with attribution):
  ifs   ECMWF IFS HRES, gs://ecmwf-open-data (s3://ecmwf-forecasts fallback) ifs/0p25/oper, `tp` in m             CC BY 4.0 + ECMWF Terms of Use
  aifs  ECMWF AIFS Single, same copies, aifs-single/0p25/oper, `tp` in mm  CC BY 4.0 + ECMWF Terms of Use
  gfs   NOAA GFS, s3://noaa-gfs-bdp-pds pgrb2.0p25, APCP `0-N day acc`, mm         NOAA NODD (attribution requested)
  ens   ECMWF IFS ENS, ifs/0p25/enfo `ef` files, `tp` for the 50 members (and the control while the files
        had it, until about 19 May 2026), m                                             CC BY 4.0 + ECMWF Terms

ENS is about 53 MB a step (51 messages of about 1 MB, each its own byte range), so it is cropped to the smaller
ENS_BOX (Indonesia) and saved as (members, lat, lon) float32, member 0 the control when present; use --leads to fetch only some leads.

For every dekad in the CHIRPS file from --from on, every issue at lead 0 to 5 days (forecast_bench.jobs), the two
accumulated fields at the dekad ends are fetched: only the one GRIB message, read through the index file. Each
field is cropped to 15S-25N, 90E-155E and saved as float32 mm in <out>/<product>/<yyyymmdd>_<hhh>.npy; the grid
is saved once in <out>/<product>/grid.json and every later field must match it. Missing objects are listed in
<out>/<product>/missing.csv. The run resumes: files already on disk are skipped.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import sys
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import numpy as np

import forecast_bench as fb

BOX = (-15.0, 25.0, 90.0, 155.0)          # lat0, lat1, lon0, lon1
ENS_BOX = (-11.0, 6.0, 95.0, 141.0)       # Indonesia: 51 members x the full box would not fit the disk
# ECMWF open data has two copies with the same files and licence. Google's answers fast; Amazon's throttled us
# with 503 SlowDown on every request on 25 December 2026, so Amazon is only the fallback for files Google lacks.
EC_MIRRORS = ("https://storage.googleapis.com/ecmwf-open-data", "https://ecmwf-forecasts.s3.eu-central-1.amazonaws.com")
GFS = "https://noaa-gfs-bdp-pds.s3.amazonaws.com"
PRODUCTS = {
    "ifs": {"first": dt.date(2024, 2, 1), "workers": 3,
            "url": lambda d, h: f"/{d:%Y%m%d}/00z/ifs/0p25/oper/{d:%Y%m%d}000000-{h}h-oper-fc"},
    "aifs": {"first": dt.date(2025, 2, 25), "workers": 3,
             "url": lambda d, h: f"/{d:%Y%m%d}/00z/aifs-single/0p25/oper/{d:%Y%m%d}000000-{h}h-oper-fc"},
    "gfs": {"first": dt.date(2021, 3, 23), "workers": 4,
            "url": lambda d, h: f"{GFS}/gfs.{d:%Y%m%d}/00/atmos/gfs.t00z.pgrb2.0p25.f{h:03d}"},
    # first open-data 0.25 degree ENS folder seen: 2025-02-24 (2024-02-01 is absent); earlier issues are "missing"
    "ens": {"first": dt.date(2024, 2, 1), "workers": 2, "inner": 6,
            "url": lambda d, h: f"/{d:%Y%m%d}/00z/ifs/0p25/enfo/{d:%Y%m%d}000000-{h}h-enfo-ef"},
}
UA = {"User-Agent": "klimatikal-bench/1.0 (forecast verification; low request rate)"}
_lock = threading.Lock()


def get(url: str, rng: tuple[int, int] | None = None, tries: int = 12) -> bytes | None:
    """GET with backoff for throttling (S3 SlowDown is a 503); None for a missing object."""
    h = dict(UA)
    if rng:
        h["Range"] = f"bytes={rng[0]}-{rng[0] + rng[1] - 1}"
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=120) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                return None
            if e.code not in (429, 500, 502, 503, 504):
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            pass
        time.sleep(min(60, 2 * 2 ** k))
    raise OSError(f"giving up after {tries} tries: {url}")


def decode_crop(msg: bytes, box: tuple = BOX):
    """One GRIB message -> (mm array lat-ascending, lats, lons) cropped to box."""
    import eccodes
    h = eccodes.codes_new_from_message(msg)
    try:
        ni, nj = eccodes.codes_get(h, "Ni"), eccodes.codes_get(h, "Nj")
        if eccodes.codes_get(h, "iScansNegatively") != 0:
            raise ValueError("unexpected scanning mode")
        la1 = eccodes.codes_get(h, "latitudeOfFirstGridPointInDegrees")
        la2 = eccodes.codes_get(h, "latitudeOfLastGridPointInDegrees")
        lo1 = eccodes.codes_get(h, "longitudeOfFirstGridPointInDegrees")
        dx = eccodes.codes_get(h, "iDirectionIncrementInDegrees")
        units = eccodes.codes_get(h, "units")
        v = eccodes.codes_get_values(h).reshape(nj, ni)
    finally:
        eccodes.codes_release(h)
    lats = np.linspace(la1, la2, nj)
    lons = (lo1 + dx * np.arange(ni) + 180.0) % 360.0 - 180.0
    iy = np.where((lats >= box[0] - 1e-6) & (lats <= box[1] + 1e-6))[0]
    ix = np.where((lons >= box[2] - 1e-6) & (lons <= box[3] + 1e-6))[0]
    ix = ix[np.argsort(lons[ix])]
    iy = iy[np.argsort(lats[iy])]
    out = fb.to_mm(v[np.ix_(iy, ix)], units).astype(np.float32)
    return out, np.round(lats[iy], 4), np.round(lons[ix], 4)


def fetch_ens(base: str):
    """All tp messages of one ENS step -> ((50 or 51, lat, lon) mm, lats, lons), bytes read."""
    for mirror in EC_MIRRORS:
        idx = get(mirror + base + ".index")
        if idx is not None:
            break
    if idx is None:
        return None
    try:
        rngs = fb.ecmwf_ens_tp_ranges(idx.decode())
    except ValueError as e:                 # an incomplete ensemble is listed as missing, never scored short
        print(f"ens {base}: {e}", flush=True)
        return None
    with ThreadPoolExecutor(PRODUCTS["ens"]["inner"]) as ex:
        msgs = list(ex.map(lambda r: get(mirror + base + ".grib2", (r[1], r[2])), rngs))
    if any(m is None for m in msgs):
        return None
    dec = [decode_crop(m, ENS_BOX) for m in msgs]
    if any(not (np.array_equal(d[1], dec[0][1]) and np.array_equal(d[2], dec[0][2])) for d in dec):
        raise ValueError(f"{base}: members on different grids")
    return (np.stack([d[0] for d in dec]), dec[0][1], dec[0][2]), sum(r[2] for r in rngs)


def fetch_one(product: str, init: dt.date, hour: int):
    base = PRODUCTS[product]["url"](init, hour)
    if product == "ens":
        return fetch_ens(base)
    if product == "gfs":
        idx = get(base + ".idx")
        if idx is None:
            return None
        rng = fb.gfs_apcp_range(idx.decode(), hour)
        msg = get(base, rng)
    else:
        for mirror in EC_MIRRORS:
            idx = get(mirror + base + ".index")
            if idx is not None:
                break
        if idx is None:
            return None
        rng = fb.ecmwf_tp_range(idx.decode())
        msg = get(mirror + base + ".grib2", rng)
    if msg is None:
        return None
    return decode_crop(msg), rng[1]


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--product", required=True, choices=sorted(PRODUCTS))
    ap.add_argument("--chirps", required=True, type=Path, help="CHIRPS dekad file whose dekads are verified")
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--from", dest="start", default="2025-03-01")
    ap.add_argument("--leads", default="", help="comma-separated leads in days to fetch (default: all)")
    ap.add_argument("--plan", action="store_true", help="count the fields and stop")
    a = ap.parse_args(argv)

    import xarray as xr
    with xr.open_dataset(a.chirps) as ds:
        starts = [dt.date.fromisoformat(str(t)[:10]) for t in ds.time.values]
    starts = [s for s in starts if s >= dt.date.fromisoformat(a.start)]
    p = PRODUCTS[a.product]
    jl = fb.jobs(starts, first_init=p["first"])
    if a.leads:
        keep = {int(x) for x in a.leads.split(",")}
        jl = [j for j in jl if j[3] in keep]
    need = fb.needed_steps(jl)
    d = a.out / a.product
    d.mkdir(parents=True, exist_ok=True)
    todo = [(i, h) for i, h in need if not (d / f"{i:%Y%m%d}_{h:03d}.npy").exists()]
    missing_path = d / "missing.csv"
    known_missing = set()
    if missing_path.exists():
        known_missing = {(r["init"], int(r["hour"])) for r in csv.DictReader(missing_path.open())}
    todo = [(i, h) for i, h in todo if (i.isoformat(), h) not in known_missing]
    print(f"{a.product}: {len(starts)} dekads {starts[0]} to {starts[-1]}, {len(need)} fields, {len(todo)} to fetch",
          flush=True)
    if a.plan:
        return 0
    grid_path = d / "grid.json"
    grid = json.loads(grid_path.read_text()) if grid_path.exists() else None
    if not missing_path.exists():
        missing_path.write_text("init,hour\n")
    done = nbytes = 0
    t0 = time.time()
    with ThreadPoolExecutor(p["workers"]) as ex:
        futs = {ex.submit(fetch_one, a.product, i, h): (i, h) for i, h in todo}
        for f in as_completed(futs):
            i, h = futs[f]
            res = f.result()
            with _lock:
                if res is None:
                    with missing_path.open("a") as fh:
                        fh.write(f"{i.isoformat()},{h}\n")
                else:
                    (arr, lats, lons), n = res
                    g = {"lat": lats.tolist(), "lon": lons.tolist()}
                    if grid is None:
                        grid = g
                        grid_path.write_text(json.dumps(g))
                    elif g != grid:
                        raise SystemExit(f"{a.product} {i} {h}: grid differs from grid.json")
                    np.save(d / f"{i:%Y%m%d}_{h:03d}.npy", arr)
                    nbytes += n
                done += 1
                if done % (5 if a.product == "ens" else 25) == 0 or done == len(todo):
                    el = time.time() - t0
                    print(f"{a.product}: {done}/{len(todo)} in {el / 60:.1f} min, {nbytes / 1e6:.0f} MB read", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
