#!/usr/bin/env python3
"""
Rain probability from the ECMWF ensemble (ENS), definition `ens_rain v1`.

Source: ECMWF open data, ENS (stream enfo), 0.25 degree, CC BY 4.0. The `ef` files hold the 50 perturbed
members (type pf); the control member is not used. Total precipitation `tp` is accumulated from the start of
the run, in metres (the same as the IFS files read by build_run.py).

For each lead time L in WINDOW_ENDS (24, 48, ... hours) and every grid cell, over the 24 h ending at L:

    total(member)  = tp(L) - tp(L - 24), in mm, never below 0
    prob[T]        = share of the 50 members with total >= T mm, in whole percent, T in THRESHOLDS_MM
    pct[Q]         = the Q-th percentile of the 50 totals, in mm, Q in PERCENTILES (linear interpolation)

These are raw ensemble frequencies for one 0.25 degree cell (about 28 km): no smoothing, no calibration,
no bias correction. They are not forecast confidence and not a village-scale chance of rain.

Only the `tp` byte ranges are downloaded (the index file gives each message's offset and length), about
0.35 MB per member and step; a whole `ef` file is 4.4 GB per step and is never fetched.

    python3 ens_rain.py --run 2026-12-19T00Z --dry-run --dest ../web/data/preset-test   # downloads about 700 MB
    python3 ens_rain.py --run 2026-12-19T00Z                                           # publish to R2

Published under ens/ on R2, beside the IFS run and separate from it, so a failed ENS build can never touch the
IFS manifest:
  ens/runs/<run>/pts/<ty>-<tx>.bin   point tiles in the meteogram format (pointseries.py), the axis being the
                                     window ends, not forecast steps; variables in ENS_VARS order
  ens/runs/<run>/meta.json           definition, windows, thresholds, tile layout, attribution, caveat
  ens/latest.json                    written last; the page uses it only when its run matches the IFS run
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import pathlib
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np

from pointseries import PointSeries

DEFINITION = "ens_rain v3"               # v3: quantile mapping of the members inside CALIBRATION's area and windows
BASE = "https://data.ecmwf.int/forecasts"
WINDOW_HOURS = 24
WINDOW_ENDS = [24, 48, 72, 96, 120]
THRESHOLDS_MM = (1.0, 10.0, 50.0)
PERCENTILES = (0, 10, 25, 50, 75, 90, 100)      # 0 and 100 are the driest and wettest member
MEMBERS = 50
ATTRIBUTION = ('Adapted from "ECMWF IFS Ensemble Forecast Data" by ECMWF, '
               "licensed under CC BY 4.0, available at https://data.ecmwf.int/forecasts/")
CAVEAT = "Shares of 50 ensemble members for one 0.25 degree cell (about 28 km); not a village-scale chance of rain."
# Quantile mapping of each member's 24 h total onto satellite rain, tested offline on July, September and November
# 2026 (docs/ens-qm-test in the records repository). Applied only where it was tested; elsewhere the members are raw.
CALIBRATION = json.loads((pathlib.Path(__file__).parent / "ens_qm_table.json").read_text())
CAVEAT_CALIBRATED = (" In the calibration area and windows (see \"calibration\"), members are quantile mapped onto a "
                     "satellite rain estimate, not gauges; elsewhere they are raw.")
ATTRIBUTION_CALIBRATED = (" Calibrated with GPM IMERG Late V07 (Huffman et al., NASA GES DISC, "
                          "doi 10.5067/GPM/IMERG/3B-HH-L/07).")
READY_AFTER_H = 7.5       # 00z and 12z files appear about 7 h 40 after the nominal time (measured 19 December 2026)
KEEP_RUNS = 3
CACHE_RUN_FILES = "public, max-age=31536000, immutable"
CACHE_LATEST = "public, max-age=60"

# tile variable -> (field in a window result, offset, scale, unit); raw = (value - offset) * scale in 0..32767.
# Percent is stored whole; millimetres in tenths (to 3276 mm).
ENS_VARS = {
    "p1":  ("prob_1",  0.0, 1.0,  "%"),
    "p10": ("prob_10", 0.0, 1.0,  "%"),
    "p50": ("prob_50", 0.0, 1.0,  "%"),
    "q10": ("pct_10",  0.0, 10.0, "mm"),
    "q50": ("pct_50",  0.0, 10.0, "mm"),
    "q90": ("pct_90",  0.0, 10.0, "mm"),
    "q0":  ("pct_0",   0.0, 10.0, "mm"),
    "q25": ("pct_25",  0.0, 10.0, "mm"),
    "q75": ("pct_75",  0.0, 10.0, "mm"),
    "q100": ("pct_100", 0.0, 10.0, "mm"),
}


# --------------------------------------------------------------------------
# the numbers (pure numpy; this is what the tests pin down)
# --------------------------------------------------------------------------

def window_totals(tp_end: np.ndarray, tp_start: np.ndarray | None) -> np.ndarray:
    """24 h totals in mm per member, from accumulated tp in metres at the window's end and start.
    tp_start None means the start of the run (nothing accumulated yet). Float rounding can leave a tiny
    negative difference; it is clipped to 0."""
    total = tp_end.astype(np.float32) * 1000.0
    if tp_start is not None:
        total = total - tp_start.astype(np.float32) * 1000.0
    return np.maximum(total, 0.0)


def calibrate(totals_mm: np.ndarray, end: int, table=CALIBRATION) -> np.ndarray:
    """Quantile map every member's total inside the table's area, for the window ends it was tested on. The grids
    are image oriented on the whole globe (row 0 is 90 N, column 0 is 180 W). The same rising function for all
    members keeps their order."""
    if end not in table["ends"]:
        return totals_mm
    res = 360.0 / totals_mm.shape[2]
    (south, north), (west, east) = table["lat"], table["lon"]
    rows = slice(round((90 - north) / res), round((90 - south) / res) + 1)
    cols = slice(round((west + 180) / res), round((east + 180) / res) + 1)
    out = totals_mm.copy()
    out[:, rows, cols] = np.interp(totals_mm[:, rows, cols], table["raw_mm"], table["mapped_mm"])
    return out


def probabilities(totals_mm: np.ndarray, thresholds=THRESHOLDS_MM) -> np.ndarray:
    """Whole-percent share of members at or above each threshold: shape (len(thresholds), rows, cols), uint8."""
    n = totals_mm.shape[0]
    out = np.empty((len(thresholds),) + totals_mm.shape[1:], dtype=np.uint8)
    for i, t in enumerate(thresholds):
        out[i] = np.rint(100.0 * np.count_nonzero(totals_mm >= t, axis=0) / n).astype(np.uint8)
    return out


def percentiles(totals_mm: np.ndarray, qs=PERCENTILES) -> np.ndarray:
    """Member percentiles in mm: shape (len(qs), rows, cols), float32."""
    return np.percentile(totals_mm, qs, axis=0).astype(np.float32)


def rain_windows(fetch_tp, ends=WINDOW_ENDS) -> dict[int, dict[str, np.ndarray]]:
    """Run the definition. fetch_tp(step) returns accumulated tp in metres as (members, rows, cols).
    Only the end of each window and its start are held at once, so memory stays at two steps.
    Returns {end_hour: {"prob": (3, rows, cols) uint8, "pct": (len(PERCENTILES), rows, cols) float32}}."""
    out: dict[int, dict[str, np.ndarray]] = {}
    previous = None                      # tp at the start of the next window
    prev_step = 0
    for end in sorted(ends):
        start = end - WINDOW_HOURS
        if start != prev_step:           # windows are not contiguous (a gap in `ends`): fetch the start
            previous = fetch_tp(start) if start > 0 else None
        current = fetch_tp(end)
        totals = calibrate(window_totals(current, previous), end)
        out[end] = {"prob": probabilities(totals), "pct": percentiles(totals)}
        previous, prev_step = current, end
    return out


# --------------------------------------------------------------------------
# tiles and publication
# --------------------------------------------------------------------------

def build_series(result: dict[int, dict[str, np.ndarray]]) -> tuple[PointSeries, list[int]]:
    """Window results -> point tiles, one tile step per window, in order of window end."""
    ends = sorted(result)
    series = PointSeries(len(ends), variables=ENS_VARS)
    for i, end in enumerate(ends):
        r = result[end]
        fields = {f"prob_{int(t)}": r["prob"][k] for k, t in enumerate(THRESHOLDS_MM)}
        fields.update({f"pct_{q}": r["pct"][k] for k, q in enumerate(PERCENTILES)})
        series.add_step(i, fields)
    return series, ends


def meta_json(run_id: str, series: PointSeries, ends: list[int]) -> dict:
    return {
        "definition": DEFINITION, "run": run_id, "members": MEMBERS, "window_hours": WINDOW_HOURS,
        "ends": ends, "thresholds_mm": list(THRESHOLDS_MM), "percentiles": list(PERCENTILES),
        "points": series.meta(ends), "attribution": ATTRIBUTION + ATTRIBUTION_CALIBRATED, "licence": "CC BY 4.0",
        "caveat": CAVEAT + CAVEAT_CALIBRATED,
        "calibration": {k: CALIBRATION[k] for k in ("id", "reference", "fitted", "ends", "lat", "lon")},
    }


def publish(sink, run_id: str, result: dict[int, dict[str, np.ndarray]]) -> int:
    """Upload the tiles and meta.json, then latest.json last. `sink` is build_run.Sink with prefix "ens/".
    Returns the tile bytes written."""
    series, ends = build_series(result)
    written = series.write(sink, run_id, ends, CACHE_RUN_FILES)
    sink.put(f"runs/{run_id}/meta.json", json.dumps(meta_json(run_id, series, ends), indent=2).encode(),
             "application/json", CACHE_RUN_FILES)
    sink.put("latest.json", json.dumps({"run": run_id, "meta": f"runs/{run_id}/meta.json"}).encode(),
             "application/json", CACHE_LATEST)
    return written


# --------------------------------------------------------------------------
# download (byte ranges from the open-data server) and decode
# --------------------------------------------------------------------------

def run_url(run_id: str, step: int, suffix: str) -> str:
    """URL of the ENS file for a run id like 2026-12-19T00Z; suffix is 'index' or 'grib2'."""
    day, hour = run_id[:10].replace("-", ""), run_id[11:13]
    return f"{BASE}/{day}/{hour}z/ifs/0p25/enfo/{day}{hour}0000-{step}h-enfo-ef.{suffix}"


def select_tp_ranges(index_lines: list[str]) -> list[tuple[int, int]]:
    """(offset, length) of every perturbed-member tp message, ordered by member number."""
    rows = [json.loads(line) for line in index_lines if line.strip()]
    tp = sorted((r for r in rows if r.get("param") == "tp" and r.get("type") == "pf"), key=lambda r: int(r["number"]))
    if len(tp) != MEMBERS:
        raise ValueError(f"expected {MEMBERS} perturbed members of tp, the index lists {len(tp)}")
    return [(int(r["_offset"]), int(r["_length"])) for r in tp]


def http_get(url: str, byte_range: tuple[int, int] | None = None, tries: int = 7, timeout: int = 120) -> bytes:
    """GET with retries and a growing pause (5, 10, 20, 40, then 60 s; about 3 minutes over 7 tries).

    data.ecmwf.int times out now and then, and since 27 December 2026 the dispatcher starts this
    job minutes after a run is published, when the server is busiest: on the first such run five
    retries within 15 s all met "Remote end closed connection".
    """
    headers = {"User-Agent": "klimatikal-pipeline"}
    if byte_range:
        headers["Range"] = f"bytes={byte_range[0]}-{byte_range[0] + byte_range[1] - 1}"
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=timeout) as res:
                body = res.read()
            if byte_range and len(body) != byte_range[1]:
                raise OSError(f"short read: {len(body)} of {byte_range[1]} bytes")
            return body
        except OSError:
            if attempt == tries - 1:
                raise
            time.sleep(retry_pause(attempt))
    raise AssertionError("unreachable")


def retry_pause(attempt: int) -> float:
    """Seconds to wait after failed attempt number `attempt` (0-based)."""
    return min(60.0, 5.0 * 2 ** attempt)


def decode_tp(message: bytes) -> np.ndarray:
    """One GRIB message -> accumulated tp (metres) in image orientation (row 0 is 90 N, column 0 is 180 W)."""
    import eccodes

    from encoding import NLAT, NLON, reproject

    handle = eccodes.codes_new_from_message(message)
    try:
        values = eccodes.codes_get_array(handle, "values")
        lats = eccodes.codes_get_array(handle, "latitudes")
        lons = eccodes.codes_get_array(handle, "longitudes")
    finally:
        eccodes.codes_release(handle)
    grid = values.reshape(NLAT, NLON)
    lat = lats.reshape(NLAT, NLON)[:, 0]
    lon = lons.reshape(NLAT, NLON)[0, :]
    lon = np.where(lon > 180.0, lon - 360.0, lon)      # reproject wants -180..180
    return reproject(grid.astype(np.float64), lats=lat, lons=lon).astype(np.float32)


def make_fetcher(run_id: str, workers: int = 4):
    """fetch_tp(step) for rain_windows: all 50 members' tp at one step, as (50, 721, 1440) float32."""
    def fetch_tp(step: int) -> np.ndarray:
        index = http_get(run_url(run_id, step, "index")).decode().splitlines()
        grib = run_url(run_id, step, "grib2")
        with ThreadPoolExecutor(workers) as pool:
            return np.stack(list(pool.map(lambda rng: decode_tp(http_get(grib, rng)), select_tp_ranges(index))))
    return fetch_tp


def candidate_runs(now: dt.datetime, count: int = 2) -> list[str]:
    """Run ids of the newest 00z and 12z runs whose files should be out by `now`, newest first."""
    out = []
    day = now.astimezone(dt.timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    for back in range(0, 4 * 2):
        cycle = day - dt.timedelta(hours=12 * back) + dt.timedelta(hours=12)
        if cycle + dt.timedelta(hours=READY_AFTER_H) <= now:
            out.append(cycle.strftime("%Y-%m-%dT%HZ"))
        if len(out) == count:
            break
    return out


def is_ready(run_id: str, last_step: int) -> bool:
    """True when the index of the run's last needed step can be read (the files of a run appear together)."""
    try:
        http_get(run_url(run_id, last_step, "index"), tries=2, timeout=30)
        return True
    except OSError:
        return False


def pick_run(now: dt.datetime, last_step: int, ready=is_ready) -> str | None:
    return next((r for r in candidate_runs(now) if ready(r, last_step)), None)


def prune(sink, keep: int = KEEP_RUNS) -> None:
    for name in sink.list_run_prefixes()[:-keep]:
        sink.delete_run(name)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--run", help="run id, e.g. 2026-12-19T00Z (00z or 12z); default: the newest run that is out")
    ap.add_argument("--ends", default=",".join(map(str, WINDOW_ENDS)), help="comma-separated window end hours")
    ap.add_argument("--dry-run", action="store_true", help="write to --dest instead of R2")
    ap.add_argument("--dest", default="ens-out", help="local directory for --dry-run")
    ap.add_argument("--force", action="store_true", help="rebuild even if this run is already published")
    args = ap.parse_args()
    from build_run import Sink          # R2 settings come from the same environment variables as the IFS build

    ends = [int(x) for x in args.ends.split(",")]
    run = args.run or pick_run(dt.datetime.now(dt.timezone.utc), max(ends))
    if not run:
        print("no ENS run is out yet; nothing to do")
        return
    sink = Sink(args.dest, args.dry_run, prefix="ens/")
    published = sink.read_json("latest.json")
    if published and published.get("run") == run and not args.force:
        print(f"{run} is already published; nothing to do")
        return
    started = time.perf_counter()
    result = rain_windows(make_fetcher(run), ends)
    written = publish(sink, run, result)
    prune(sink)
    print(f"published {run} ({DEFINITION}): {len(result)} windows, {written / 1024 / 1024:.1f} MB of tiles, "
          f"{(time.perf_counter() - started) / 60:.1f} min")


if __name__ == "__main__":
    main()
