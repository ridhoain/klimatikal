"""publish_regions: turn a run_case folder over regions into the static files the climate map reads.

    python publish_regions.py RUN_DIR REGIONS.geojson OUT_DIR

Layout of OUT_DIR (schema `klimatikal-climate-regions/1`):
    manifest.json        sources, definitions, baseline, month list, missing months, region index, limitations
    boundaries.json      GeoJSON, properties = {code} only, coordinates rounded to 4 decimals
    months/YYYY-MM.json  {"month", "total", "usual", "anom", "rank"}: arrays in the manifest's region order, null where empty
    regions/CODE.json    {"code", "clim": {"mean","p10","p90"} (12 values, January first), "months", "total", "anom", "rank"}

Only numbers from the run_case CSVs are written, rounded to 0.1 (mm) and 0.1 (rank); nothing is recomputed here.
`verify` reads the published files back and compares every region-month with the CSVs.

Rank is the mid-rank percentile of the month's total among the baseline years of the same calendar month
(`monthly_percentile_rank` 1.0.0): 0 or 100 means outside all baseline years, not a return period.
"""
from __future__ import annotations

import csv
import hashlib
import json
import math
import sys
from pathlib import Path

SCHEMA = "klimatikal-climate-regions/1"
PUBLISHER = "publish_regions 2"
FEW_CELLS = 2   # a region with this many grid cells or fewer is flagged (our threshold; 0.05 degree cells, about 5 km)
LIMITATIONS = [
    "CHIRPS v3 is a 0.05 degree (about 5 km) satellite and station blend; a region value is the mean of the land cells whose centre lies inside the region.",
    "Regions with two cells or fewer are one or two grid cells, not a district mean.",
    "Ranks compare a month with the same calendar month in 1991 to 2020 (30 values); a rank of 0 or 100 means outside all 30 baseline years, not a return period.",
    "Months with any missing dekad are left empty, never scaled up.",
    "Not validated against rain-gauge stations.",
]


def _num(x: str | None, nd: int = 1):
    if x is None or x == "":
        return None
    v = float(x)
    return None if math.isnan(v) else round(v, nd)


def _round_coords(c, nd=4):
    if isinstance(c[0], (int, float)):
        return [round(c[0], nd), round(c[1], nd)]
    return [_round_coords(i, nd) for i in c]


def _sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def _read(p: Path):
    with p.open() as f:
        return list(csv.DictReader(f))


def _write(p: Path, obj) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, separators=(",", ":"), ensure_ascii=False))


def publish(run: Path, regions_file: Path, out: Path) -> dict:
    run, out = Path(run), Path(out)
    rm = json.loads((run / "manifest.json").read_text())
    qa = json.loads((run / "qa" / "checks.json").read_text())
    fc = json.loads(Path(regions_file).read_text())
    meta = {f["properties"]["code"]: f["properties"] for f in fc["features"]}

    totals = _read(run / "data" / "anomalies.csv")
    clim = _read(run / "data" / "climatology.csv")
    codes = [c for c in sorted(meta) if c in qa["cells_per_location"]]
    if set(codes) != set(qa["cells_per_location"]):
        raise SystemExit("the run and the regions file do not hold the same regions")
    pos = {c: i for i, c in enumerate(codes)}
    months = sorted({r["month"] for r in totals})
    mpos = {m: i for i, m in enumerate(months)}

    # per-month arrays aligned with `codes`
    grid = {m: {k: [None] * len(codes) for k in ("total", "usual", "anom", "rank")} for m in months}
    for r in totals:
        g, i = grid[r["month"]], pos[r["location_id"]]
        g["total"][i] = _num(r["total_mm"])
        g["usual"][i] = _num(r["baseline_mean_mm"])
        g["anom"][i] = _num(r["anomaly_mm"])
        g["rank"][i] = _num(r["percentile_rank"])
    for m in months:
        _write(out / "months" / f"{m}.json", {"month": m, **grid[m]})

    # per-region series and climatology
    cl = {c: {"mean": [None] * 12, "p10": [None] * 12, "p90": [None] * 12} for c in codes}
    for r in clim:
        k = int(r["calendar_month"]) - 1
        for key, col in (("mean", "mean_mm"), ("p10", "p10_mm"), ("p90", "p90_mm")):
            cl[r["location_id"]][key][k] = _num(r[col])
    for c in codes:
        i = pos[c]
        _write(out / "regions" / f"{c}.json", {
            "code": c, "clim": cl[c], "months": months,
            "total": [grid[m]["total"][i] for m in months], "anom": [grid[m]["anom"][i] for m in months], "rank": [grid[m]["rank"][i] for m in months]})

    # boundaries: code only, rounded
    _write(out / "boundaries.json", {"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"code": f["properties"]["code"]},
         "geometry": {"type": f["geometry"]["type"], "coordinates": _round_coords(f["geometry"]["coordinates"])}}
        for f in fc["features"] if f["properties"]["code"] in pos]})

    first, last = months[0], months[-1]
    span = []
    y, mo = int(first[:4]), int(first[5:])
    while f"{y}-{mo:02d}" <= last:
        span.append(f"{y}-{mo:02d}")
        mo += 1
        if mo == 13:
            y, mo = y + 1, 1
    flags = qa.get("locations_with_flags", {})
    manifest = {
        "schema": SCHEMA, "publisher": PUBLISHER,
        "run": {"case_id": rm["case_id"], "run_id": rm["run_id"], "run_case_version": rm["run_case_version"],
                "manifest_sha256": _sha(run / "manifest.json"), "git_commit": rm.get("git_commit")},
        "definitions": rm["definitions"],
        "baseline": {"from": 1991, "to": 2020, "years": qa["baseline_years_per_calendar_month"]["min"]},
        "units": {"total": "mm per month", "usual": "mm (baseline mean for the calendar month)", "anom": "mm (month total minus baseline mean)", "rank": "percentile 0 to 100"},
        "inputs": [{"file": Path(i["path"]).name, "sha256": i["sha256"], "dekads": i["dekads"], "source": i["source_attr"]} for i in rm["inputs"]],
        "attribution": {"rainfall": "Climate Hazards Center, CHIRPS v3.0 (UCSB/CHC)", "boundaries": fc.get("properties", {}).get("source")},
        "months": months, "first": first, "latest": last,
        "missing_months": [m for m in span if m not in mpos],
        "few_cells_threshold": FEW_CELLS,
        "regions": [{"code": c, "name": meta[c]["name"], "province": meta[c]["province"], "kind": meta[c]["kind"],
                     "cells": qa["cells_per_location"][c], "few_cells": qa["cells_per_location"][c] <= FEW_CELLS,
                     "flags": flags.get(c, [])} for c in codes],
        "limitations": LIMITATIONS,
    }
    _write(out / "manifest.json", manifest)
    return manifest


def verify(run: Path, out: Path) -> int:
    """Read the published files back and compare every region-month with the run's CSV rows. Returns the number compared."""
    man = json.loads((Path(out) / "manifest.json").read_text())
    pos = {r["code"]: i for i, r in enumerate(man["regions"])}
    n = 0
    for r in _read(Path(run) / "data" / "anomalies.csv"):
        got = json.loads((Path(out) / "months" / f"{r['month']}.json").read_text())
        i = pos[r["location_id"]]
        for key, col in (("total", "total_mm"), ("usual", "baseline_mean_mm"), ("anom", "anomaly_mm"), ("rank", "percentile_rank")):
            want = _num(r[col])
            if got[key][i] != want:
                raise AssertionError(f"{r['location_id']} {r['month']} {key}: published {got[key][i]}, csv {want}")
        n += 1
    return n


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    m = publish(Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]))
    print(f"{len(m['regions'])} regions, {len(m['months'])} months, latest {m['latest']}, {verify(Path(sys.argv[1]), Path(sys.argv[3]))} region-months verified")
