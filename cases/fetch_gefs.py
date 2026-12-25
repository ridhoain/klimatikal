"""Download NOAA GEFS dekad rain totals for a benchmark: 31 members, summed from 6-hour buckets.

    python fetch_gefs.py --chirps ../../zom-eval/data/chirps_v3_dekad_java_2025-02_2026-10.nc \
        --out ../../runs/bench/2/raw --leads 0,2,5 [--from 2025-03-01] [--plan]

Source: s3://noaa-gefs-pds (NOAA Open Data Dissemination; open to any use, attribution requested, no endorsement
implied), GEFS v12, 00 UTC runs, members gec00 (control) and gep01 to gep30. GEFS stores precipitation only as
6-hour buckets (`APCP:surface:(h-6)-h hour acc fcst` at every multiple of 6 h), and its 0.25 degree files stop at
240 h, so the 0.5 degree `pgrb2ap5` files are used for every lead (lead 5 runs to 360 h). A dekad total is the sum
of the 40 buckets that cover it, per member.

For every dekad from --from on and every issue at the chosen leads (forecast_bench.jobs), the 31 x 40 messages are
read by byte range through their .idx files, cropped to the Indonesia box (fetch_bench.ENS_BOX), summed per
member and saved as float32 mm in <out>/gefs/<issue>_<dekad start>.npy, shape (31, lat, lon), member 0 the
control. The grid goes to <out>/gefs/grid.json. A pair with any message missing is listed in missing.csv and not
saved. The run resumes: pairs already on disk are skipped.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

import forecast_bench as fb
from fetch_bench import ENS_BOX, decode_crop, get

GEFS = "https://noaa-gefs-pds.s3.amazonaws.com"
MEMBERS = ["gec00"] + [f"gep{i:02d}" for i in range(1, 31)]
FIRST = dt.date(2020, 9, 23)          # GEFS v12 in operation
WORKERS = 128                          # S3 is latency-bound from here: about 19 messages a second at 128


def url(init: dt.date, member: str, hour: int) -> str:
    return f"{GEFS}/gefs.{init:%Y%m%d}/00/atmos/pgrb2ap5/{member}.t00z.pgrb2a.0p50.f{hour:03d}"


def bucket_range(idx_text: str, hour: int) -> tuple[int, int]:
    """(offset, length) of the 6-hour APCP bucket ending at `hour` in a GEFS .idx file."""
    want = f":APCP:surface:{hour - 6}-{hour} hour acc fcst:"
    lines = [ln for ln in idx_text.splitlines() if ln.strip()]
    for i, ln in enumerate(lines):
        if want in ln + ":":
            off = int(ln.split(":")[1])
            if i + 1 >= len(lines):
                raise ValueError("APCP is the last record; length unknown")
            return off, int(lines[i + 1].split(":")[1]) - off
    raise ValueError(f"no {want.strip(':')} record")


def fetch_bucket(init: dt.date, member: str, hour: int):
    u = url(init, member, hour)
    idx = get(u + ".idx")
    if idx is None:
        return None
    msg = get(u, bucket_range(idx.decode(), hour))
    return None if msg is None else decode_crop(msg, ENS_BOX)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--chirps", required=True, type=Path)
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--from", dest="start", default="2025-03-01")
    ap.add_argument("--leads", default="0,2,5")
    ap.add_argument("--plan", action="store_true")
    a = ap.parse_args(argv)

    import xarray as xr
    with xr.open_dataset(a.chirps) as ds:
        starts = [dt.date.fromisoformat(str(t)[:10]) for t in ds.time.values]
    starts = [s for s in starts if s >= dt.date.fromisoformat(a.start)]
    keep = {int(x) for x in a.leads.split(",")}
    jl = [j for j in fb.jobs(starts, first_init=FIRST) if j[3] in keep]
    d = a.out / "gefs"
    d.mkdir(parents=True, exist_ok=True)
    missing_path = d / "missing.csv"
    if not missing_path.exists():
        missing_path.write_text("init,start\n")
    known = {(r["init"], r["start"]) for r in csv.DictReader(missing_path.open())}
    todo = [j for j in jl if not (d / f"{j[0]:%Y%m%d}_{j[1]:%Y%m%d}.npy").exists()
            and (j[0].isoformat(), j[1].isoformat()) not in known]
    n_msg = len(todo) * len(MEMBERS) * 40
    print(f"gefs: {len(jl)} pairs, {len(todo)} to fetch, {n_msg} messages", flush=True)
    if a.plan:
        return 0
    grid_path = d / "grid.json"
    grid = json.loads(grid_path.read_text()) if grid_path.exists() else None
    t0 = time.time()
    with ThreadPoolExecutor(WORKERS) as ex:
        for n, (init, s, e, _k) in enumerate(todo, 1):
            hours = range(24 * (s - init).days + 6, 24 * (e - init).days + 1, 6)
            tasks = [(m, h) for m in MEMBERS for h in hours]
            res = list(ex.map(lambda t, init=init: fetch_bucket(init, t[0], t[1]), tasks))
            if any(r is None for r in res):
                with missing_path.open("a") as fh:
                    fh.write(f"{init.isoformat()},{s.isoformat()}\n")
                continue
            lats, lons = res[0][1], res[0][2]
            g = {"lat": lats.tolist(), "lon": lons.tolist()}
            if grid is None:
                grid = g
                grid_path.write_text(json.dumps(g))
            elif g != grid or any(not (np.array_equal(r[1], lats) and np.array_equal(r[2], lons)) for r in res):
                raise SystemExit(f"gefs {init} {s}: grid differs from grid.json")
            nh = len(hours)
            tot = np.stack([np.sum([res[i * nh + j][0] for j in range(nh)], axis=0) for i in range(len(MEMBERS))])
            np.save(d / f"{init:%Y%m%d}_{s:%Y%m%d}.npy", tot.astype(np.float32))
            if n % 5 == 0 or n == len(todo):
                print(f"gefs: {n}/{len(todo)} pairs in {(time.time() - t0) / 60:.1f} min", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
