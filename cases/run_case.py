"""run_case: one config file in, one reproducible rainfall case-study folder out.

    python run_case.py cases/central-java-lending.yml --root /path/to/repo --out runs

Version 0.1 scope (see docs/run-case-sketch.md for the full design):
  * data: CHIRPS v3 dekad NetCDF files (source: chirps-v3-dekad), one or several, joined in time
  * locations: points (nearest land cell) and polygons (mean of land cells whose centre is inside)
  * outputs: monthly totals, climatology (mean, p10, p90), anomalies (mm, %), percentile rank,
             a GeoJSON of the latest month, a manifest with checksums, QA flags, a generated methods note
  * not in 0.1: daily indicators (Rx1day, Rx5day, CDD, CWD, wet-day frequency, R95p), figures, a forecast.
    Asking for them in the config is an error, not a silent skip.

All arithmetic is in indicators.py (numpy). Nothing here estimates exposure or loss.
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import hashlib
import json
import math
import platform
import re
import subprocess
import sys
from pathlib import Path

import numpy as np
import xarray as xr
import yaml

import indicators as ind

RUN_CASE_VERSION = "0.2.0"
SUPPORTED = ("monthly_total", "climatology", "anomaly", "percentile_rank")
DAILY_ONLY = ("wet_day_frequency", "prcptot", "rx1day", "rx5day", "r95p", "cdd", "cwd")
DEFINITION_OF = {"monthly_total": "monthly_total_from_dekads", "climatology": "monthly_climatology",
                 "anomaly": "monthly_anomaly", "percentile_rank": "monthly_percentile_rank"}
CITATION = ("Climate Hazards Center InfraRed Precipitation with Station data, version 3 (CHIRPS3), "
            "data repository, https://doi.org/10.15780/G2JQ0P (2025)")


class CaseError(ValueError):
    """A problem with the config or the data that the person running the case can fix."""


# ---------------------------------------------------------------- config

def _need(cond: bool, msg: str) -> None:
    if not cond:
        raise CaseError(msg)


def load_config(path: Path) -> dict:
    raw = yaml.safe_load(Path(path).read_text())
    _need(isinstance(raw, dict), "config must be a YAML mapping")
    case = raw.get("case") or {}
    _need(re.fullmatch(r"[a-z0-9][a-z0-9._-]*", str(case.get("id", ""))), "case.id is required: lowercase letters, digits, - . _")
    _need(str(case.get("title", "")).strip() != "", "case.title is required")
    per = raw.get("period") or {}
    base = per.get("baseline")
    _need(isinstance(base, list) and len(base) == 2 and base[0] <= base[1], "period.baseline must be [first_year, last_year]")
    ana = per.get("analysis")
    _need(ana is None or (isinstance(ana, list) and len(ana) == 2 and ana[0] <= ana[1]), "period.analysis must be [first_year, last_year]")
    data = raw.get("data") or {}
    _need(data.get("source") == "chirps-v3-dekad", "data.source must be 'chirps-v3-dekad' (the only source in version 0.1)")
    _need(isinstance(data.get("files"), list) and data["files"], "data.files must list at least one NetCDF file")
    inds = raw.get("indicators")
    _need(isinstance(inds, list) and inds, "indicators must be a non-empty list")
    daily = [i for i in inds if i in DAILY_ONLY]
    _need(not daily, f"{daily} need a daily record; run_case 0.1 reads dekad files only. Remove them or wait for the daily source.")
    unknown = [i for i in inds if i not in SUPPORTED]
    _need(not unknown, f"unknown indicators {unknown}; supported: {list(SUPPORTED)}")
    locs = raw.get("locations")
    _need(isinstance(locs, list) and locs, "locations must be a non-empty list")
    par = {"min_baseline_years": 20, "max_move_km": 15.0}
    par.update(raw.get("parameters") or {})
    raw["parameters"] = par
    return raw


# ---------------------------------------------------------------- data

def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for blk in iter(lambda: f.read(1 << 20), b""):
            h.update(blk)
    return h.hexdigest()


def load_dekads(files: list[Path]):
    """Join dekad files in time. Returns values (T, lat, lon) float64, dates, lat, lon, input records."""
    parts, records = [], []
    for f in files:
        _need(f.exists(), f"data file not found: {f}")
        ds = xr.open_dataset(f)
        ren = {"lat": "latitude", "lon": "longitude"}
        ds = ds.rename({k: v for k, v in ren.items() if k in ds.dims})
        _need("precip" in ds, f"{f.name}: no variable 'precip'")
        da = ds["precip"].transpose("time", "latitude", "longitude")
        parts.append((da.time.values.astype("datetime64[D]")[0], da, f))
        records.append({"path": str(f), "sha256": _sha256(f), "bytes": f.stat().st_size,
                        "source_attr": str(ds.attrs.get("source", "")), "units": str(da.attrs.get("units", "")),
                        "dekads": int(da.sizes["time"])})
    parts.sort(key=lambda p: p[0])
    lat, lon = parts[0][1].latitude.values, parts[0][1].longitude.values
    for _, da, f in parts[1:]:
        _need(da.latitude.shape == lat.shape and da.longitude.shape == lon.shape
              and np.allclose(da.latitude.values, lat) and np.allclose(da.longitude.values, lon),
              f"{f.name}: grid differs from {parts[0][2].name}")
    units = {r["units"] for r in records}
    _need(units == {"mm/dekad"}, f"expected units mm/dekad in every file, found {sorted(units)}")
    vals = np.concatenate([p[1].values for p in parts]).astype("float64")
    dates = np.concatenate([p[1].time.values for p in parts]).astype("datetime64[D]")
    vals[vals < 0] = np.nan                                   # fill values, if any, become missing
    return vals, dates, lat, lon, records


# ---------------------------------------------------------------- locations

def _in_ring(px: np.ndarray, py: np.ndarray, ring: np.ndarray) -> np.ndarray:
    """Even-odd ray casting for points (px, py) against one ring (N x 2 of lon, lat)."""
    x, y = ring[:, 0], ring[:, 1]
    x2, y2 = np.roll(x, -1), np.roll(y, -1)
    inside = np.zeros(px.shape, dtype=bool)
    for k in range(len(x)):
        if y[k] == y2[k]:
            continue
        cond = (y[k] > py) != (y2[k] > py)
        xint = x[k] + (py - y[k]) * (x2[k] - x[k]) / (y2[k] - y[k])
        inside ^= cond & (px < xint)
    return inside


def _in_geometry(px: np.ndarray, py: np.ndarray, geom: dict) -> np.ndarray:
    polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    _need(geom["type"] in ("Polygon", "MultiPolygon"), f"unsupported geometry {geom['type']}")
    out = np.zeros(px.shape, dtype=bool)
    for poly in polys:
        inside = _in_ring(px, py, np.asarray(poly[0], dtype="float64"))
        for hole in poly[1:]:
            inside &= ~_in_ring(px, py, np.asarray(hole, dtype="float64"))
        out |= inside
    return out


def _km(dlat, dlon, lat0):
    return np.hypot(dlat * 111.0, dlon * 111.0 * math.cos(math.radians(lat0)))


def _nearest_land(lat, lon, land, plat, plon, max_km):
    """(i, j, km) of the nearest land cell to a point, or None if none within max_km."""
    LAT, LON = np.meshgrid(lat, lon, indexing="ij")
    d = np.where(land, _km(LAT - plat, LON - plon, plat), np.inf)
    i, j = np.unravel_index(int(np.argmin(d)), d.shape)
    return (int(i), int(j), float(d[i, j])) if d[i, j] <= max_km else None


def resolve_locations(cfg: dict, root: Path, lat, lon, land) -> list[dict]:
    """Expand the config into locations, each with the grid cells that represent it and any flags."""
    out, seen = [], set()
    LAT, LON = np.meshgrid(lat, lon, indexing="ij")
    half = max(abs(np.diff(lat)).max(), abs(np.diff(lon)).max()) / 2
    max_km = float(cfg["parameters"]["max_move_km"])

    def add(loc):
        _need(loc["id"] not in seen, f"duplicate location id {loc['id']!r}")
        seen.add(loc["id"]); out.append(loc)

    def from_cells(cells, flags, centre):
        if cells:
            return cells, flags
        near = _nearest_land(lat, lon, land, centre[1], centre[0], max_km)
        if near is None:
            return [], flags + [f"no land cell within {max_km:g} km"]
        return [(near[0], near[1])], flags + [f"no land cell centre inside; used the nearest land cell ({near[2]:.1f} km away)"]

    for spec in cfg["locations"]:
        kind = spec.get("type")
        if kind == "point":
            _need(all(k in spec for k in ("id", "lon", "lat")), "a point location needs id, lon, lat")
            plon, plat = float(spec["lon"]), float(spec["lat"])
            _need(lon.min() - half <= plon <= lon.max() + half and lat.min() - half <= plat <= lat.max() + half,
                  f"{spec['id']}: point ({plon}, {plat}) is outside the data grid")
            i, j = int(np.argmin(abs(lat - plat))), int(np.argmin(abs(lon - plon)))
            flags = []
            if land[i, j]:
                cells = [(i, j)]
            else:
                near = _nearest_land(lat, lon, land, plat, plon, max_km)
                cells = [(near[0], near[1])] if near else []
                flags.append(f"nearest cell has no data (sea); used the nearest land cell {near[2]:.1f} km away" if near
                             else f"no land cell within {max_km:g} km")
            add({"id": str(spec["id"]), "name": str(spec.get("name", spec["id"])), "kind": "point", "cells": cells,
                 "flags": flags, "geometry": {"type": "Point", "coordinates": [plon, plat]}})
        elif kind == "polygons":
            f = root / spec["file"]
            _need(f.exists(), f"polygon file not found: {f}")
            fc = json.loads(f.read_text())
            idf = spec.get("id_field")
            _need(idf, "a polygons location needs id_field")
            only = [str(x) for x in spec["only"]] if spec.get("only") else None
            if only:
                have = {str(ft["properties"][idf]) for ft in fc["features"]}
                _need(not set(only) - have, f"{f.name}: no feature with {idf} in {sorted(set(only) - have)}")
            for k, feat in enumerate(fc["features"]):
                if only and str(feat["properties"][idf]) not in only:
                    continue
                geom = feat["geometry"]
                ring0 = np.concatenate([np.asarray(r[0]) for r in (geom["coordinates"] if geom["type"] == "MultiPolygon"
                                                                   else [geom["coordinates"]])])
                box = (LON >= ring0[:, 0].min()) & (LON <= ring0[:, 0].max()) & (LAT >= ring0[:, 1].min()) & (LAT <= ring0[:, 1].max())
                ii, jj = np.nonzero(box & land)
                inside = _in_geometry(LON[ii, jj], LAT[ii, jj], geom) if ii.size else np.zeros(0, bool)
                cells = [(int(a), int(b)) for a, b in zip(ii[inside], jj[inside])]
                centre = (float(ring0[:, 0].mean()), float(ring0[:, 1].mean()))
                cells, flags = from_cells(cells, [], centre)
                pid = f"{spec.get('id_prefix', '')}{feat['properties'][idf]}".strip()
                _need(pid != "" and feat["properties"][idf] is not None, f"{f.name} feature {k}: empty {idf}")
                add({"id": pid, "name": str(feat["properties"].get(spec.get("name_field", idf), pid)), "kind": "polygon",
                     "cells": cells, "flags": flags, "geometry": geom})
        elif kind == "cells":
            # Every land cell of the data grid as its own location: the value is the cell's own value, no averaging.
            # The id is the cell centre, "lon_lat" with three decimals, so it does not depend on the grid window.
            ii, jj = np.nonzero(land)
            for a, b in zip(ii, jj):
                x, y = float(lon[b]), float(lat[a])
                cid = f"{x:.3f}_{y:.3f}"
                sq = [[x - half, y - half], [x + half, y - half], [x + half, y + half], [x - half, y + half], [x - half, y - half]]
                add({"id": cid, "name": cid, "kind": "cell", "cells": [(int(a), int(b))], "flags": [],
                     "geometry": {"type": "Polygon", "coordinates": [sq]}})
        else:
            raise CaseError(f"location type must be 'point', 'polygons' or 'cells', got {kind!r}")
    return out


# ---------------------------------------------------------------- computation

def compute(cfg: dict, vals, dates, locs):
    labels, tot = ind.monthly_from_dekads(vals, dates)                       # (months, lat, lon)
    series = np.full((len(labels), len(locs)), np.nan)
    for k, loc in enumerate(locs):
        if loc["cells"]:
            ii, jj = zip(*loc["cells"])
            series[:, k] = tot[:, list(ii), list(jj)].mean(axis=1)           # NaN in any cell -> NaN month
    base = tuple(cfg["period"]["baseline"])
    miny = int(cfg["parameters"]["min_baseline_years"])
    clim = ind.monthly_climatology(series, labels, base)
    an = ind.monthly_anomaly(series, labels, clim["mean"])
    rk = ind.monthly_percentile_rank(series, labels, base, min_years=miny)
    return labels, series, clim, an, rk


def missing_months(labels) -> list[int]:
    have = set(int(x) for x in labels)
    y, m = int(labels[0]) // 100, int(labels[0]) % 100
    out = []
    while y * 100 + m <= int(labels[-1]):
        if y * 100 + m not in have:
            out.append(y * 100 + m)
        m += 1
        if m == 13:
            y, m = y + 1, 1
    return out


# ---------------------------------------------------------------- writing

def _f(x) -> str:
    return "" if x is None or (isinstance(x, float) and math.isnan(x)) or (isinstance(x, np.floating) and np.isnan(x)) else f"{float(x):.3f}"


def _month(lb: int) -> str:
    return f"{lb // 100}-{lb % 100:02d}"


def _write_csv(path: Path, header: list[str], rows) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", newline="") as fh:
        w = csv.writer(fh, lineterminator="\n")
        w.writerow(header)
        w.writerows(rows)


def write_outputs(run: Path, cfg: dict, locs, labels, series, clim, an, rk, qa: dict, inputs: list[dict]) -> None:
    a0, a1 = cfg["period"].get("analysis") or [0, 9999]
    keep = [k for k, lb in enumerate(labels) if a0 <= lb // 100 <= a1]
    inds = cfg["indicators"]
    if "monthly_total" in inds:
        _write_csv(run / "data/monthly_totals.csv", ["location_id", "month", "total_mm"],
                   [(l["id"], _month(labels[k]), _f(series[k, c])) for c, l in enumerate(locs) for k in keep])
    if "climatology" in inds:
        _write_csv(run / "data/climatology.csv", ["location_id", "calendar_month", "mean_mm", "p10_mm", "p90_mm", "baseline_years"],
                   [(l["id"], m + 1, _f(clim["mean"][m, c]), _f(clim["p10"][m, c]), _f(clim["p90"][m, c]), int(clim["n_years"][m, c]))
                    for c, l in enumerate(locs) for m in range(12)])
    if "anomaly" in inds or "percentile_rank" in inds:
        mo = np.asarray(labels) % 100
        rows = []
        for c, l in enumerate(locs):
            for k in keep:
                rows.append((l["id"], _month(labels[k]), _f(series[k, c]), _f(clim["mean"][mo[k] - 1, c]),
                             _f(an["mm"][k, c]) if "anomaly" in inds else "", _f(an["pct"][k, c]) if "anomaly" in inds else "",
                             _f(rk[k, c]) if "percentile_rank" in inds else ""))
        _write_csv(run / "data/anomalies.csv", ["location_id", "month", "total_mm", "baseline_mean_mm", "anomaly_mm", "anomaly_pct",
                                                 "percentile_rank"], rows)
    last = keep[-1] if keep else len(labels) - 1
    feats = []
    for c, l in enumerate(locs):
        props = {"id": l["id"], "name": l["name"], "kind": l["kind"], "cells": len(l["cells"]), "flags": l["flags"],
                 "latest_month": _month(labels[last]), "total_mm": _round(series[last, c]),
                 "anomaly_mm": _round(an["mm"][last, c]), "anomaly_pct": _round(an["pct"][last, c]),
                 "percentile_rank": _round(rk[last, c])}
        feats.append({"type": "Feature", "properties": props, "geometry": l["geometry"]})
    (run / "geo").mkdir(parents=True, exist_ok=True)
    (run / "geo/locations.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": feats}, sort_keys=True))
    (run / "qa").mkdir(parents=True, exist_ok=True)
    (run / "qa/checks.json").write_text(json.dumps(qa, indent=2, sort_keys=True))
    (run / "methods").mkdir(parents=True, exist_ok=True)
    (run / "methods/methods.md").write_text(methods_note(cfg, locs, labels, qa, inputs))


def _round(x):
    return None if x is None or np.isnan(x) else round(float(x), 3)


def methods_note(cfg, locs, labels, qa, inputs) -> str:
    inds = cfg["indicators"]
    base = cfg["period"]["baseline"]
    L = [f"# Methods and data: {cfg['case']['title']}", "",
         "Status: DRAFT generated by run_case " + RUN_CASE_VERSION + "; not reviewed by an analyst. Nothing in it is a forecast, "
         "a risk score or a loss estimate.", "", "## Sources", ""]
    for r in inputs:
        L.append(f"- `{Path(r['path']).name}` ({r['dekads']} dekads, {r['units']}), sha256 `{r['sha256'][:12]}`: {r['source_attr']}")
    L += ["", f"Data are observation-based estimates (CHIRPS3, blended satellite and station rainfall), not forecasts or projections. "
          f"Cite as: {CITATION}.", "",
          "## Period and baseline", "",
          f"- Data months: {_month(int(labels[0]))} to {_month(int(labels[-1]))}.",
          f"- Baseline for climatology, anomalies and percentile rank: {base[0]} to {base[1]}; "
          f"at least {cfg['parameters']['min_baseline_years']} baseline years are needed for a percentile rank.", "",
          "## Locations", "", f"{len(locs)} locations ({sum(l['kind'] == 'point' for l in locs)} points, "
          f"{sum(l['kind'] == 'polygon' for l in locs)} polygons, {sum(l['kind'] == 'cell' for l in locs)} grid cells). A cell is one 0.05 degree grid cell with its own value, not averaged. A point uses the nearest land grid cell; a polygon uses the mean of "
          "the land cells whose centre lies inside it (0.05 degree cells, about 5 km). The whole polygon is used: if it reaches beyond the "
          "area of interest (for example a zone that extends into a neighbouring province), the mean includes that part too; run_case 0.1 "
          "cannot clip to an administrative boundary. Locations that needed a fallback are listed in qa/checks.json.", "",
          "## Indicators and definitions", ""]
    for name in inds:
        d = ind.DEFINITIONS[DEFINITION_OF[name]]
        L += [f"- **{DEFINITION_OF[name]}** v{d['version']} ({d['unit']}): {d['text']} Departures: {d['departures']}"]
    L += ["", "## Limitations", "",
          "- CHIRPS3 is a satellite-and-station estimate at about 5 km, not a gauge measurement. A grid cell can differ from a gauge nearby; this run was not validated against Indonesian stations.",
          "- This is a rainfall hazard description (amount against its own history). It says nothing about exposure, vulnerability or loss.",
          "- Anomalies and ranks compare each month with the same calendar month in the baseline years. With a 30-year baseline a rank has steps of about 3 points, and a rank of 0 or 100 means outside all baseline years; it is not a return period.",
          "- Percentage anomalies are unstable where the baseline mean is small (dry months). Use millimetres or the percentile rank there.",
          "- A month is used only if all three dekads are present; incomplete months are left empty, never scaled up."]
    if qa["missing_months"]:
        L.append(f"- Months absent from the data between the first and last month: {len(qa['missing_months'])} "
                 f"({_month(qa['missing_months'][0])} to {_month(qa['missing_months'][-1])}). Anomalies are empty for them.")
    L += ["", "## To do before this leaves the building", "",
          "- Confirm the licence and attribution wording against the CHIRPS3 repository's own terms.",
          "- Have an analyst read the numbers for the main locations and the wording above.",
          "- Compare with station data for the study area if the claim depends on local values.", ""]
    return "\n".join(L)


def _git_commit(root: Path):
    try:
        out = subprocess.run(["git", "-C", str(root), "rev-parse", "HEAD"], capture_output=True, text=True, timeout=10)
        return out.stdout.strip() if out.returncode == 0 else None
    except (OSError, subprocess.SubprocessError):
        return None


def run_case(config_path, out_dir, root=".", run_id: str | None = None) -> Path:
    config_path, out_dir, root = Path(config_path), Path(out_dir), Path(root)
    cfg = load_config(config_path)
    files = [root / f for f in cfg["data"]["files"]]
    vals, dates, lat, lon, inputs = load_dekads(files)
    land = ~np.isnan(vals).all(axis=0)
    _need(land.any(), "the data files contain no land cells")
    locs = resolve_locations(cfg, root, lat, lon, land)
    try:
        labels, series, clim, an, rk = compute(cfg, vals, dates, locs)
    except ValueError as e:
        raise CaseError(f"data problem: {e}") from e
    b0, b1 = cfg["period"]["baseline"]
    _need(any(b0 <= int(lb) // 100 <= b1 for lb in labels), f"no data inside the baseline {b0}-{b1}")
    run_id = run_id or dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%MZ")
    run = out_dir / cfg["case"]["id"] / run_id
    _need(not run.exists(), f"{run} already exists; refusing to overwrite")
    n_series_nan = {l["id"]: int(np.isnan(series[:, c]).sum()) for c, l in enumerate(locs)}
    qa = {"missing_months": missing_months(labels), "months_with_data": int(len(labels)),
          "baseline_years_per_calendar_month": {"min": int(clim["n_years"].min()), "max": int(clim["n_years"].max())},
          "locations_with_flags": {l["id"]: l["flags"] for l in locs if l["flags"]},
          "locations_without_any_cell": [l["id"] for l in locs if not l["cells"]],
          "empty_months_per_location": {k: v for k, v in n_series_nan.items() if v},
          "cells_per_location": {l["id"]: len(l["cells"]) for l in locs}}
    write_outputs(run, cfg, locs, labels, series, clim, an, rk, qa, inputs)
    (run / "config.yml").write_bytes(config_path.read_bytes())
    outputs = {str(p.relative_to(run)): _sha256(p) for p in sorted(run.rglob("*")) if p.is_file()}
    here = Path(__file__).resolve().parent
    manifest = {"run_case_version": RUN_CASE_VERSION, "run_id": run_id, "created_utc": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                "case_id": cfg["case"]["id"], "config_sha256": _sha256(config_path), "git_commit": _git_commit(root),
                "code_sha256": {n: _sha256(here / n) for n in ("indicators.py", "run_case.py")},
                "python": sys.version.split()[0], "platform": platform.platform(), "numpy": np.__version__, "xarray": xr.__version__,
                "inputs": inputs, "definitions": {DEFINITION_OF[n]: ind.DEFINITIONS[DEFINITION_OF[n]]["version"] for n in cfg["indicators"]},
                "outputs": outputs}
    (run / "manifest.json").write_text(json.dumps(manifest, indent=2, sort_keys=True))
    return run


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("config")
    ap.add_argument("--out", default="runs")
    ap.add_argument("--root", default=".", help="folder that the paths in the config are relative to")
    ap.add_argument("--run-id", default=None)
    a = ap.parse_args(argv)
    try:
        print(run_case(a.config, a.out, a.root, a.run_id))
    except CaseError as e:
        print(f"run_case: {e}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
