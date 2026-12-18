"""Tropical cyclone positions from NOAA IBTrACS -> olr/cyclones.json  (scheduled by .github/workflows/ibtracs.yml).

Marks storms on the OLR monitor's diagram for the whole 60-day window; the JTWC and NHC feeds
(jtwc.py, nhc.py) keep only the last few days of a track.

Source: IBTrACS v04r01, the "last 3 years" CSV from NCEI (public; two header rows: names, then units).
Columns used: SID, NAME, ISO_TIME (UTC), NATURE, TRACK_TYPE, LAT, LON (mostly -180..180, some Pacific values above 180), WMO_WIND, USA_WIND (kt).
Recent days are provisional (the file says so in TRACK_TYPE) and may be revised.

LICENCE: open access under the WMO data policy; the licence question was settled by Ainur (17 December 2026):
we use it with attribution. The attribution is credited in the monitor's cyclone key and in the page's data
credits. Citation: Knapp et al. 2010, doi:10.1175/2009BAMS2755.1; Gahtan et al. 2024, doi:10.25921/82ty-9e16.

Written (olr/cyclones.json):
  {"updated", "attribution", "source", "events": [{"d": "2026-12-12", "name", "sid", "lat", "lon", "kt",
                                                    "provisional": bool}]}
one event per storm per UTC day (the position nearest 12 UTC), only while the storm has at least
tropical-storm strength (34 kt), and only for days inside the window.

    python ibtracs.py --dry-run --dest ../web/data/preset-test
    python ibtracs.py --dry-run --dest ./out --input ibtracs.csv      # a saved file instead of the download
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import sys
import urllib.request
from datetime import datetime, timedelta, timezone

from jtwc import Sink

URL = ("https://www.ncei.noaa.gov/data/international-best-track-archive-for-climate-stewardship-ibtracs/"
       "v04r01/access/csv/ibtracs.last3years.list.v04r01.csv")
KEY = "olr/cyclones.json"
UA = "klimatikal-tropical/1.0 (+https://klimatikal.com)"
WINDOW_DAYS = 90            # a little more than the monitor's 60 observed days plus its forecast
MIN_KT = 34                 # tropical-storm strength
ATTRIBUTION = ("Tropical cyclone tracks: NOAA IBTrACS v04r01 (Knapp et al. 2010; Gahtan et al. 2024), "
               "recent days provisional")


def num(v: str) -> float | None:
    v = (v or "").strip()
    try:
        return float(v)
    except ValueError:
        return None


def parse(text: str, today: datetime, window_days: int = WINDOW_DAYS) -> list[dict]:
    """One event per storm and day from the IBTrACS CSV text (units row skipped)."""
    reader = csv.DictReader(io.StringIO(text))
    cutoff = (today - timedelta(days=window_days)).strftime("%Y-%m-%d")
    best: dict[tuple[str, str], tuple[float, dict]] = {}
    for row in reader:
        t = (row.get("ISO_TIME") or "").strip()
        if not t or row.get("SID", "").strip() == "":
            continue                                       # the units row has no time
        day = t[:10]
        if day < cutoff or day > today.strftime("%Y-%m-%d"):
            continue
        track = (row.get("TRACK_TYPE") or "").strip()
        if track.startswith("spur"):                       # side branches of a track
            continue
        lat, lon = num(row.get("LAT")), num(row.get("LON"))
        kt = num(row.get("WMO_WIND"))
        if kt is None:
            kt = num(row.get("USA_WIND"))
        if lat is None or lon is None or kt is None or kt < MIN_KT:
            continue
        hour = int(t[11:13] or 0)
        gap = abs(hour - 12)
        key = (row["SID"].strip(), day)
        name = (row.get("NAME") or "").strip()
        ev = {"d": day, "name": "" if name == "NOT_NAMED" else name, "sid": key[0], "lat": round(lat, 1),
              "lon": round(lon, 1), "kt": int(kt), "provisional": track.upper().startswith("PROV")}
        if key not in best or gap < best[key][0]:
            best[key] = (gap, ev)
    return sorted((e for _, e in best.values()), key=lambda e: (e["d"], e["sid"]))


def build(text: str, today: datetime) -> dict:
    return {"updated": today.strftime("%Y-%m-%dT%H:%MZ"), "attribution": ATTRIBUTION, "source": URL,
            "events": parse(text, today)}


def fetch(tries: int = 3) -> str:
    """The download is slow (about 12 MB, minutes from NCEI), so each attempt gets a long socket timeout."""
    last: Exception | None = None
    for n in range(tries):
        try:
            req = urllib.request.Request(URL, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=180) as r:
                return r.read().decode("utf-8", "replace")
        except Exception as err:  # noqa: BLE001 - retried, then reported
            last = err
            print(f"download attempt {n + 1} failed: {err}", file=sys.stderr)
    raise RuntimeError(f"could not download IBTrACS: {last}")


def check(text: str) -> None:
    """A truncated or wrong file must not replace the last good output."""
    head = text[:2000]
    if not head.startswith("SID,") or "ISO_TIME" not in head or text.count("\n") < 1000:
        raise ValueError("the IBTrACS file is not the expected CSV (header missing or far too short)")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dry-run", action="store_true", help="write to --dest instead of R2")
    ap.add_argument("--dest", default="./out")
    ap.add_argument("--input", help="a saved copy of the CSV instead of downloading it")
    args = ap.parse_args()
    try:
        text = open(args.input, encoding="utf-8").read() if args.input else fetch()
        check(text)
        out = build(text, datetime.now(timezone.utc))
    except Exception as err:  # noqa: BLE001 - keep the last good file rather than publish a bad one
        print(f"IBTrACS read failed, keeping the previous file: {err}", file=sys.stderr)
        return 1
    Sink(args.dest, args.dry_run).write(KEY, json.dumps(out, separators=(",", ":")).encode())
    print(f"{len(out['events'])} storm-days written to {KEY}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
