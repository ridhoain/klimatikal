"""publish_cells: turn a run_case folder over grid cells into the static files the climate map's grid view reads.

    python publish_cells.py RUN_DIR REGIONS.geojson OUT_DIR
    python publish_cells.py kecamatan OUT_DIR KECAMATAN.geojson     (adds cover_kec.json and a manifest entry)

Schema `klimatikal-climate-cells/1`. OUT_DIR holds
    manifest.json        sources, definitions, baseline, units, month list, missing months, cell size, cell centres
                         (`lon`, `lat`, three decimals, in cell order), limitations
    cover.json           for each cell, the districts it overlaps: {"cover": [[[code, percent], ...], ...], "outside": [percent, ...]}
    months/YYYY-MM.json  {"month", "total", "usual", "anom", "rank"}: arrays in cell order, null where empty
    series/N.json        cells N*BAND to N*BAND+BAND-1: {"start", "months", "total", "anom", "rank", "clim": {"mean","p10","p90"}}
                         (one list per cell; clim has 12 values, January first)

Each cell keeps its own CHIRPS value; nothing is averaged. A cell id is "lon_lat" of its centre, three decimals.

District overlap is an approximation: a cell is sampled on a SAMPLES x SAMPLES grid of points, each point is given to the
district polygon that contains it, and a district's share is its points over all points, in whole percent. `outside` is the
rest (sea, or land outside the district polygons). Only cells with at least one point inside a district are kept.
"""
from __future__ import annotations

import csv
import hashlib
import json
import math
import sys
from pathlib import Path

import numpy as np

import run_case as rc

SCHEMA = "klimatikal-climate-cells/1"
PUBLISHER = "publish_cells 1"
SAMPLES = 10        # points per cell side for the overlap shares (1 % steps)
BAND = 1024         # cells per series file
CELL = 0.05         # degrees
LIMITATIONS = [
    "CHIRPS v3 is a 0.05 degree (about 5.5 km) satellite and station blend. Each square is one grid cell with its own value; it is not a district value and not a point measurement.",
    "District shares are an approximation from a 10 by 10 sample of points per cell, in whole percent, against 2020-era boundaries.",
    "Ranks compare a month with the same calendar month in 1991 to 2020 (30 values); a rank of 0 or 100 means outside all 30 baseline years, not a return period.",
    "Months with any missing dekad are left empty, never scaled up.",
    "Not validated against rain-gauge stations.",
]


def _num(x, nd=1):
    if x is None or x == "":
        return None
    v = float(x)
    return None if math.isnan(v) else round(v, nd)


def _read(p: Path):
    with p.open() as f:
        return list(csv.DictReader(f))


def _write(p: Path, obj) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, separators=(",", ":"), ensure_ascii=False))


def _sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def cell_centre(cid: str) -> tuple[float, float]:
    lon, lat = cid.split("_")
    return float(lon), float(lat)


def overlaps(centres: list[tuple[float, float]], regions: list[dict], samples: int = SAMPLES):
    """For each cell centre: ({region index: points}, total points). Points are on a samples x samples grid inside the cell."""
    off = (np.arange(samples) + 0.5) / samples * CELL - CELL / 2
    cx = np.array([c[0] for c in centres])[:, None, None]
    cy = np.array([c[1] for c in centres])[:, None, None]
    px = (cx + off[None, None, :] + 0 * off[None, :, None]).reshape(len(centres), -1)
    py = (cy + 0 * off[None, None, :] + off[None, :, None]).reshape(len(centres), -1)
    owner = np.full(px.shape, -1, dtype=np.int32)
    fx, fy, fo = px.ravel(), py.ravel(), owner.ravel()
    for k, reg in enumerate(regions):
        g = reg["geometry"]
        polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        xs = np.concatenate([np.asarray(p[0])[:, 0] for p in polys])
        ys = np.concatenate([np.asarray(p[0])[:, 1] for p in polys])
        cand = np.nonzero((fo < 0) & (fx >= xs.min()) & (fx <= xs.max()) & (fy >= ys.min()) & (fy <= ys.max()))[0]
        if cand.size:
            inside = rc._in_geometry(fx[cand], fy[cand], g)
            fo[cand[inside]] = k
    owner = fo.reshape(px.shape)
    return [{int(k): int((row == k).sum()) for k in np.unique(row) if k >= 0} for row in owner], px.shape[1]


def publish(run: Path, regions_file: Path, out: Path) -> dict:
    run, out = Path(run), Path(out)
    rm = json.loads((run / "manifest.json").read_text())
    qa = json.loads((run / "qa" / "checks.json").read_text())
    fc = json.loads(Path(regions_file).read_text())
    regions = fc["features"]
    names = {f["properties"]["code"]: f["properties"]["name"] for f in regions}

    ids = list(qa["cells_per_location"])
    centres = {i: cell_centre(i) for i in ids}
    ov, total_pts = overlaps([centres[i] for i in ids], regions)
    keep = [(i, o) for i, o in zip(ids, ov) if o]
    keep.sort(key=lambda t: (-centres[t[0]][1], centres[t[0]][0]))          # north to south, west to east
    ids = [i for i, _ in keep]
    pos = {c: n for n, c in enumerate(ids)}
    cover, outside = [], []
    for _, o in keep:
        parts = sorted(((regions[k]["properties"]["code"], round(100 * n / total_pts)) for k, n in o.items()), key=lambda t: (-t[1], t[0]))
        parts = [p for p in parts if p[1] > 0]
        cover.append([[c, p] for c, p in parts])
        outside.append(100 - sum(p for _, p in parts))
    n = len(ids)

    rows = [r for r in _read(run / "data" / "anomalies.csv") if r["location_id"] in pos]
    months = sorted({r["month"] for r in rows})
    mpos = {m: k for k, m in enumerate(months)}
    arr = {k: np.full((len(months), n), np.nan) for k in ("total", "usual", "anom", "rank")}
    for r in rows:
        k, c = mpos[r["month"]], pos[r["location_id"]]
        for key, col in (("total", "total_mm"), ("usual", "baseline_mean_mm"), ("anom", "anomaly_mm"), ("rank", "percentile_rank")):
            v = _num(r[col])
            if v is not None:
                arr[key][k, c] = v
    clim = {k: np.full((n, 12), np.nan) for k in ("mean", "p10", "p90")}
    for r in _read(run / "data" / "climatology.csv"):
        if r["location_id"] in pos:
            for key, col in (("mean", "mean_mm"), ("p10", "p10_mm"), ("p90", "p90_mm")):
                v = _num(r[col])
                if v is not None:
                    clim[key][pos[r["location_id"]], int(r["calendar_month"]) - 1] = v

    def lst(a):
        return [None if (isinstance(x, float) and math.isnan(x)) else x for x in a.tolist()]

    for m in months:
        k = mpos[m]
        _write(out / "months" / f"{m}.json", {"month": m, **{key: lst(arr[key][k]) for key in ("total", "usual", "anom", "rank")}})
    for b in range(math.ceil(n / BAND)):
        lo, hi = b * BAND, min(n, (b + 1) * BAND)
        _write(out / "series" / f"{b}.json", {
            "start": lo, "months": months,
            **{key: [lst(arr[key][:, c]) for c in range(lo, hi)] for key in ("total", "anom", "rank")},
            "clim": {key: [lst(clim[key][c]) for c in range(lo, hi)] for key in ("mean", "p10", "p90")}})
    _write(out / "cover.json", {"cover": cover, "outside": outside})

    first, last = months[0], months[-1]
    span, (y, mo) = [], (int(first[:4]), int(first[5:]))
    while f"{y}-{mo:02d}" <= last:
        span.append(f"{y}-{mo:02d}")
        y, mo = (y + 1, 1) if mo == 12 else (y, mo + 1)
    manifest = {
        "schema": SCHEMA, "publisher": PUBLISHER,
        "run": {"case_id": rm["case_id"], "run_id": rm["run_id"], "run_case_version": rm["run_case_version"],
                "manifest_sha256": _sha(run / "manifest.json"), "git_commit": rm.get("git_commit")},
        "definitions": rm["definitions"],
        "baseline": {"from": 1991, "to": 2020, "years": qa["baseline_years_per_calendar_month"]["min"]},
        "units": {"total": "mm per month", "usual": "mm (baseline mean for the calendar month)", "anom": "mm (month total minus baseline mean)", "rank": "percentile 0 to 100"},
        "inputs": [{"file": Path(i["path"]).name, "sha256": i["sha256"], "dekads": i["dekads"], "source": i["source_attr"]} for i in rm["inputs"]],
        "attribution": {"rainfall": "Climate Hazards Center, CHIRPS v3.0 (UCSB/CHC)", "boundaries": fc.get("properties", {}).get("source")},
        "months": months, "first": first, "latest": last, "missing_months": [m for m in span if m not in mpos],
        "cell_size_deg": CELL, "count": n, "band": BAND, "overlap": {"samples_per_side": SAMPLES, "unit": "percent of the cell"},
        "lon": [round(centres[i][0], 3) for i in ids], "lat": [round(centres[i][1], 3) for i in ids],
        "districts": {c: names[c] for c in sorted({c for cv in cover for c, _ in cv})},
        "limitations": LIMITATIONS,
    }
    _write(out / "manifest.json", manifest)
    return manifest


def verify(run: Path, out: Path) -> int:
    """Read the published files back and compare every kept cell-month with the run's CSV rows. Returns how many were compared."""
    man = json.loads((Path(out) / "manifest.json").read_text())
    pos = {f"{x:.3f}_{y:.3f}": i for i, (x, y) in enumerate(zip(man["lon"], man["lat"]))}
    cache, n = {}, 0
    for r in _read(Path(run) / "data" / "anomalies.csv"):
        if r["location_id"] not in pos:
            continue
        got = cache.get(r["month"]) or cache.setdefault(r["month"], json.loads((Path(out) / "months" / f"{r['month']}.json").read_text()))
        i = pos[r["location_id"]]
        for key, col in (("total", "total_mm"), ("usual", "baseline_mean_mm"), ("anom", "anomaly_mm"), ("rank", "percentile_rank")):
            want = _num(r[col])
            if got[key][i] != want:
                raise AssertionError(f"{r['location_id']} {r['month']} {key}: published {got[key][i]}, csv {want}")
        n += 1
    return n


def _centroid(geom: dict) -> tuple[float, float]:
    """Area centroid of the largest part of a (Multi)Polygon's outer ring, for placing a search result. Rounded to 4 decimals."""
    polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    best = None
    for p in polys:
        r = np.asarray(p[0], dtype=float)
        x, y = r[:, 0], r[:, 1]
        cr = x[:-1] * y[1:] - x[1:] * y[:-1]
        a = cr.sum() / 2.0
        if best is None or abs(a) > abs(best[0]):
            best = (a, r, cr)
    a, r, cr = best
    if abs(a) < 1e-15:
        return round(float(r[:, 0].mean()), 4), round(float(r[:, 1].mean()), 4)
    x, y = r[:, 0], r[:, 1]
    return round(float(((x[:-1] + x[1:]) * cr).sum() / (6 * a)), 4), round(float(((y[:-1] + y[1:]) * cr).sum() / (6 * a)), 4)


def publish_kecamatan(out: Path, kec_file: Path) -> dict:
    """Add cover_kec.json beside cover.json: the kecamatan each published cell overlaps, same sampling as the districts.

    {"schema", "samples_per_side", "source", "names": {code: [name, district code, centroid lon, centroid lat]}, "cover": [[[code, percent], ...] per cell], "outside": [percent per cell]}
    Cells are in the order of manifest.json (lon, lat). A kecamatan share under 1 % is dropped, as for districts."""
    out = Path(out)
    man = json.loads((out / "manifest.json").read_text())
    fc = json.loads(Path(kec_file).read_text())
    kecs = fc["features"]
    centres = list(zip(man["lon"], man["lat"]))
    ov, total_pts = overlaps(centres, kecs)
    cover, outside, used = [], [], set()
    for o in ov:
        parts = sorted(((kecs[k]["properties"]["code"], round(100 * n / total_pts)) for k, n in o.items()), key=lambda t: (-t[1], t[0]))
        parts = [p for p in parts if p[1] > 0]
        cover.append([[c, p] for c, p in parts])
        outside.append(100 - sum(p for _, p in parts))
        used.update(c for c, _ in parts)
    names = {f["properties"]["code"]: [f["properties"]["name"], f["properties"]["district"], *_centroid(f["geometry"])] for f in kecs if f["properties"]["code"] in used}
    obj = {"schema": "klimatikal-climate-kec/1", "samples_per_side": SAMPLES, "source": fc.get("properties", {}).get("source"),
           "names": names, "cover": cover, "outside": outside}
    _write(out / "cover_kec.json", obj)
    man["kecamatan"] = {"file": "cover_kec.json", "source": obj["source"], "count": len(names), "boundaries_in_file": len(kecs)}
    _write(out / "manifest.json", man)
    return obj


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "kecamatan":
        o = publish_kecamatan(Path(sys.argv[2]), Path(sys.argv[3]))
        print(f"{len(o['cover'])} cells, {len(o['names'])} kecamatan used")
        raise SystemExit(0)
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    m = publish(Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]))
    print(f"{m['count']} cells, {len(m['months'])} months, latest {m['latest']}, {verify(Path(sys.argv[1]), Path(sys.argv[3]))} cell-months verified")
