"""Daily and dekad rain totals at SYNOP stations from NCEP GDAS surface dumps (NCAR GDEX ds461.0).

    python station_rain.py build <raw dir> <out dir>                 # daily.csv, dekads.csv, manifest.json
    python station_rain.py compare <out dir> <chirps dekad .nc>      # chirps_compare.csv, summary to stdout

Input: the CSV lines written by obs/ds461_extract (one per SYNOP subset; see obs/fetch_ds461.sh), with the
precipitation totals TP01, TP03, TP06, TP12 and TP24 (mm over the past 1, 3, 6, 12 and 24 h) and the SYNOP
indicator iR (INPC). The NCEP decoder already writes an explicit 0.0 for the regional period when iR = 3 (no
rain, group omitted), so a missing total means not reported, never zero.

Method 1.0.0:
  day        00 UTC to 00 UTC (07 to 07 WIB), BMKG's observing day; labelled by the date it starts on.
  daily      the day is split into eight 3 h steps; every reported 3, 6, 12 or 24 h total ending on a step is an
             interval. The total is the sum over an exact cover of the day by non-overlapping intervals,
             choosing the cover with the most pieces (shortest periods). No cover means missing; the total is
             never filled, interpolated or taken from a neighbour. TP01 is not used.
  trace      NCEP writes a trace (under 0.1 mm) as -0.1; it is counted as 0.0 mm.
  duplicates the dumps carry repeated copies of a report; per station and time, the copy with the most totals is
             kept and copies whose totals disagree are counted (`conflicts`).
  check      a 24 h total reported at the end of the day is kept as `tp24`; `flag` is `tp24_mismatch` when it
             differs from the sum by more than max(1 mm, 10 %). If the 24 h total is the only cover, it is used.
  dekad      calendar dekads (1-10, 11-20, 21-end), as CHIRPS v3; a total only when every day is complete.
  CHIRPS     the CHIRPS v3 cell (0.05 degrees) holding the station; CHIRPS days are calendar days, so the
             7 h offset of the observing day is ignored at dekad scale.

Data terms: ds461.0 is CC BY 4.0 (NCAR GDEX); the reports remain the property of BMKG (WMO Resolution 40 and
the Unified Data Policy). Station values are for internal checks only: publish statistics, never the values.
"""
from __future__ import annotations

import csv
import datetime as dt
import glob
import json
import os
import sys
from collections import defaultdict

METHOD = "1.0.0"
PERIODS = {"tp03": 1, "tp06": 2, "tp12": 4, "tp24": 8}       # length in 3 h steps
FIELDS = ["msgtype", "wmob", "wmos", "lat", "lon", "year", "month", "day", "hour", "minute", "inpc",
          "tp01", "tp03", "tp06", "tp12", "tp24", "tmdb"]
STATIONS = {"96749": "Soekarno-Hatta", "96805": "Cilacap", "96839": "Semarang Ahmad Yani",
            "96933": "Surabaya Perak", "96935": "Surabaya Juanda"}


def _f(s: str) -> float | None:
    """A total in mm; a trace (NCEP -0.1) is 0.0, empty is None."""
    if s in ("", None):
        return None
    v = float(s)
    return 0.0 if -0.15 < v < 0 else v


def read_raw(paths) -> tuple[dict, dict, dict]:
    """Reports keyed by (station, UTC datetime) -> {tpxx: value}, station positions, and conflict counts."""
    reports: dict[tuple[str, dt.datetime], dict] = {}
    where: dict[str, tuple[float, float]] = {}
    conflicts: dict[str, int] = defaultdict(int)
    for p in paths:
        with open(p, newline="") as fh:
            for row in csv.reader(fh):
                if len(row) != len(FIELDS):
                    continue
                r = dict(zip(FIELDS, row))
                if r["minute"] not in ("0", "") or "" in (r["year"], r["hour"], r["wmos"]):
                    continue
                st = f"{int(r['wmob']):02d}{int(r['wmos']):03d}"
                t = dt.datetime(int(r["year"]), int(r["month"]), int(r["day"]), int(r["hour"]))
                tps = {k: _f(r[k]) for k in PERIODS if _f(r[k]) is not None}
                where[st] = (float(r["lat"]), float(r["lon"]))
                old = reports.get((st, t))
                if old is not None:
                    if any(k in old and abs(old[k] - v) > 0.05 for k, v in tps.items()):
                        conflicts[st] += 1
                    if len(old) >= len(tps):
                        continue
                reports[(st, t)] = tps
    return reports, where, dict(conflicts)


def daily_total(reports: dict, station: str, day: dt.date) -> dict:
    """Rain for the observing day starting 00 UTC on `day` (see the module notes)."""
    t0 = dt.datetime(day.year, day.month, day.day)
    ends = defaultdict(list)                  # end step -> [(start step, value, period)]
    for k in range(1, 9):
        rep = reports.get((station, t0 + dt.timedelta(hours=3 * k)))
        if not rep:
            continue
        for name, n in PERIODS.items():
            if name in rep and k - n >= 0:
                ends[k].append((k - n, rep[name], name))
    best: list[tuple[int, float, list[str]] | None] = [None] * 9   # (pieces, total, periods) to reach step
    best[0] = (0, 0.0, [])
    for k in range(1, 9):
        for start, v, name in ends[k]:
            b = best[start]
            if b is None:
                continue
            cand = (b[0] + 1, b[1] + v, b[2] + [name])
            if best[k] is None or cand[0] > best[k][0]:
                best[k] = cand
    end_rep = reports.get((station, t0 + dt.timedelta(days=1)), {})
    tp24 = end_rep.get("tp24")
    out = {"station": station, "date": day.isoformat(), "rain_mm": None, "cover": "", "tp24": tp24, "flag": ""}
    if best[8] is None:
        out["flag"] = "incomplete"
        return out
    pieces, total, names = best[8]
    out["rain_mm"] = round(total, 1)
    out["cover"] = "+".join(sorted({f"{names.count(n)}x{n[2:]}h" for n in names}))
    if tp24 is not None and names != ["tp24"] and abs(tp24 - total) > max(1.0, 0.1 * max(tp24, total)):
        out["flag"] = "tp24_mismatch"
    return out


def dekad_start(d: dt.date) -> dt.date:
    return d.replace(day=1 if d.day <= 10 else 11 if d.day <= 20 else 21)


def dekads(days: list[dict]) -> list[dict]:
    """Dekad totals per station; complete only when every day of the dekad has a total."""
    groups: dict[tuple[str, dt.date], list[dict]] = defaultdict(list)
    for r in days:
        d = dt.date.fromisoformat(r["date"])
        groups[(r["station"], dekad_start(d))].append(r)
    out = []
    for (st, s), rows in sorted(groups.items()):
        nxt = (s.replace(day=28) + dt.timedelta(days=4)).replace(day=1) if s.day == 21 else s + dt.timedelta(days=10)
        n_days = (nxt - s).days
        ok = [r for r in rows if r["rain_mm"] is not None]
        complete = len(ok) == n_days and len(rows) == n_days
        out.append({"station": st, "dekad": s.isoformat(), "days": n_days, "days_complete": len(ok),
                    "rain_mm": round(sum(r["rain_mm"] for r in ok), 1) if complete else None,
                    "mismatch_days": sum(r["flag"] == "tp24_mismatch" for r in rows)})
    return out


def _write(path, rows):
    with open(path, "w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)


def build(raw_dir: str, out_dir: str, stations=STATIONS) -> None:
    paths = sorted(glob.glob(os.path.join(raw_dir, "*.csv")))
    reports, where, conflicts = read_raw(paths)
    dates = [dt.datetime.strptime(os.path.basename(p)[:8], "%Y%m%d").date() for p in paths]
    first, last = min(dates), max(dates) - dt.timedelta(days=1)     # the last file only closes the day before
    days = []
    for st in stations:
        d = first
        while d <= last:
            days.append(daily_total(reports, st, d))
            d += dt.timedelta(days=1)
    os.makedirs(out_dir, exist_ok=True)
    _write(os.path.join(out_dir, "daily.csv"), days)
    dk = dekads(days)
    _write(os.path.join(out_dir, "dekads.csv"), dk)
    summary = {st: {"name": stations[st], "lat": where.get(st, (None, None))[0], "lon": where.get(st, (None, None))[1],
                    "days": sum(r["station"] == st for r in days),
                    "days_complete": sum(r["station"] == st and r["rain_mm"] is not None for r in days),
                    "tp24_mismatch": sum(r["station"] == st and r["flag"] == "tp24_mismatch" for r in days),
                    "dekads_complete": sum(r["station"] == st and r["rain_mm"] is not None for r in dk),
                    "dekads": sum(r["station"] == st for r in dk),
                    "conflicting_copies": conflicts.get(st, 0)} for st in stations}
    manifest = {"method": METHOD, "source": "NCAR GDEX ds461.0 (NCEP GDAS adpsfc dumps), CC BY 4.0",
                "first_day": first.isoformat(), "last_day": last.isoformat(), "raw_files": len(paths),
                "stations": summary, "note": "Internal: station values are BMKG reports; publish statistics only."}
    with open(os.path.join(out_dir, "manifest.json"), "w") as fh:
        json.dump(manifest, fh, indent=1)
    for st, s in summary.items():
        print(st, s)


def compare(out_dir: str, chirps_path: str) -> list[dict]:
    """Station dekads against the CHIRPS v3 cell holding the station."""
    import numpy as np
    import xarray as xr
    with open(os.path.join(out_dir, "manifest.json")) as fh:
        man = json.load(fh)
    ds = xr.open_dataset(chirps_path)
    pr = ds["precip"]
    times = {np.datetime64(t, "D").astype(object): i for i, t in enumerate(ds["time"].values)}
    with open(os.path.join(out_dir, "dekads.csv"), newline="") as fh:
        dk = [r for r in csv.DictReader(fh) if r["rain_mm"]]
    rows = []
    for r in dk:
        s = man["stations"][r["station"]]
        d = dt.date.fromisoformat(r["dekad"])
        if d not in times:
            continue
        c = float(pr.isel(time=times[d]).sel(latitude=s["lat"], longitude=s["lon"], method="nearest"))
        rows.append({"station": r["station"], "dekad": r["dekad"], "station_mm": float(r["rain_mm"]),
                     "chirps_mm": round(c, 1)})
    _write(os.path.join(out_dir, "chirps_compare.csv"), rows)
    print("station  n  mean_obs  mean_chirps  bias%  corr  MAE")
    for st in man["stations"]:
        x = np.array([r["station_mm"] for r in rows if r["station"] == st])
        y = np.array([r["chirps_mm"] for r in rows if r["station"] == st])
        if len(x) < 3:
            print(st, len(x), "too few")
            continue
        bias = 100 * (y.mean() - x.mean()) / x.mean() if x.mean() else float("nan")
        print(st, len(x), round(x.mean(), 1), round(y.mean(), 1), round(bias), round(float(np.corrcoef(x, y)[0, 1]), 2),
              round(float(np.abs(y - x).mean()), 1))
    return rows


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "build":
        build(sys.argv[2], sys.argv[3])
    elif len(sys.argv) == 4 and sys.argv[1] == "compare":
        compare(sys.argv[2], sys.argv[3])
    else:
        sys.exit(__doc__)
