"""Run benchmark 0: IFS HRES, AIFS Single and GFS dekad rainfall on Java against CHIRPS v3 (method in forecast_bench).

    python bench_run.py --raw ../../runs/bench/0/raw \
        --truth ../../zom-eval/data/chirps_v3_dekad_java_2025-02_2026-10.nc \
        --clim ../../zom-eval/data/chirps_v3_dekad_java_1991_2020.nc \
        --adm1 ../../zom-eval/data/ocha-idn-adm/x/idn_admin1.geojson \
        --zom ../../zom-eval/data/zom_central_java.geojson --zom-eval ../web/analysis/zom-central-java-aifs/zom-eval.json \
        --out ../../runs/bench/0

Writes <out>/scores.csv (long format, one row per product, region, area kind, window, season, lead and score),
<out>/manifest.json and <out>/aifs_check.csv (AIFS under this method against the published zom-eval numbers).

Regions: ID-JAW (Java, from cases/data/skill-atlas/regions.geojson) and ID-JT (Central Java province, OCHA COD-AB
admin 1, CC BY-IGO). Windows: `own` = every dekad and lead the product has; `common` = only the (issue, dekad) pairs
all three products have, so the products are compared on the same periods with the same bootstrap resample.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import hashlib
import json
import subprocess
import sys
from pathlib import Path

import numpy as np

import forecast_bench as fb

HERE = Path(__file__).resolve().parent
PRODUCTS = {
    "ifs": {"label": "ECMWF IFS HRES (00 UTC, 0.25 degree open data)", "first": dt.date(2024, 2, 1),
            "licence": "CC BY 4.0 and ECMWF Terms of Use; Copyright ECMWF"},
    "aifs": {"label": "ECMWF AIFS Single (00 UTC, 0.25 degree open data)", "first": dt.date(2025, 2, 25),
             "licence": "CC BY 4.0 and ECMWF Terms of Use; Copyright ECMWF"},
    "gfs": {"label": "NOAA NCEP GFS (00 UTC, 0.25 degree, AWS NODD)", "first": dt.date(2021, 3, 23),
            "licence": "NOAA open data (NODD); attribution requested, no endorsement implied"},
}
# Target grid: the 0.25 degree model cells that lie wholly inside the CHIRPS Java window.
TLAT = np.round(np.arange(-9.25, -5.75 + 1e-9, 0.25), 4)
TLON = np.round(np.arange(105.25, 115.75 + 1e-9, 0.25), 4)
SUB = 10                      # sub-points per 0.25 degree cell side for region weights


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def load_chirps(path: Path):
    import xarray as xr
    with xr.open_dataset(path) as ds:
        lat, lon = ds.latitude.values.astype(float), ds.longitude.values.astype(float)
        p = ds.precip.values.astype(float)
        t = [dt.date.fromisoformat(str(x)[:10]) for x in ds.time.values]
    if lat[0] > lat[-1]:
        lat, p = lat[::-1], p[:, ::-1]
    return t, p, lat, lon


def region_weights(geom, valid):
    """Fraction of each target cell inside geom (SUB x SUB points), zero where the reference has no data."""
    from shapely import contains_xy
    off = (np.arange(SUB) + 0.5) / SUB * 0.25 - 0.125
    sy = (TLAT[:, None] + off).ravel()
    sx = (TLON[:, None] + off).ravel()
    X, Y = np.meshgrid(sx, sy)
    inside = contains_xy(geom, X, Y).reshape(len(TLAT), SUB, len(TLON), SUB).mean((1, 3))
    return inside * valid


def read_geom(path: Path, key: str, value: str):
    from shapely.geometry import shape
    from shapely.ops import unary_union
    g = json.loads(path.read_text("utf-8"))
    hits = [shape(f["geometry"]) for f in g["features"] if str(f["properties"].get(key)) == value]
    if not hits:
        raise SystemExit(f"{path}: no feature with {key} = {value}")
    return unary_union(hits)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for a in ("raw", "truth", "clim", "adm1", "zom", "zom-eval", "out"):
        ap.add_argument("--" + a, required=True, type=Path)
    ap.add_argument("--from", dest="start", default="2025-03-01")
    ap.add_argument("--n-boot", type=int, default=fb.N_BOOT)
    a = ap.parse_args(argv)

    # reference and climatology on the target grid
    t_obs, p_obs, lat, lon = load_chirps(a.truth)
    obs, frac = fb.conservative(p_obs, lat, lon, TLAT, TLON)
    valid = (frac[0] >= fb.MIN_REF_FRAC).astype(float)
    t_cl, p_cl, lat_c, lon_c = load_chirps(a.clim)
    if not (np.allclose(lat, lat_c) and np.allclose(lon, lon_c)):
        raise SystemExit("truth and climatology grids differ")
    cl_all, _ = fb.conservative(p_cl, lat_c, lon_c, TLAT, TLON)
    doy = np.array([fb.dekad_of_year(t) for t in t_cl])
    years = {t.year for t in t_cl}
    if years != set(range(1991, 2021)):
        raise SystemExit("climatology file is not 1991-2020")
    clim = np.stack([cl_all[doy == k].mean(0) for k in range(1, 37)])        # (36, lat, lon)
    obs_by = {t: obs[i] for i, t in enumerate(t_obs)}

    # regions
    regions = {
        "ID-JAW": read_geom(HERE / "data/skill-atlas/regions.geojson", "region_id", "ID-JAW"),
        "ID-JT": read_geom(a.adm1, "adm1_name", "Jawa Tengah"),
    }
    W = {r: region_weights(g, valid) for r, g in regions.items()}
    cells = valid > 0
    Wc = {r: w[cells] for r, w in W.items()}

    # forecasts
    starts = [t for t in t_obs if t >= dt.date.fromisoformat(a.start)]
    fc = {}
    for prod, meta in PRODUCTS.items():
        d = a.raw / prod
        grid = json.loads((d / "grid.json").read_text())
        glat, glon = np.array(grid["lat"]), np.array(grid["lon"])
        iy = [int(np.argmin(np.abs(glat - x))) for x in TLAT]
        ix = [int(np.argmin(np.abs(glon - x))) for x in TLON]
        if not (np.allclose(glat[iy], TLAT) and np.allclose(glon[ix], TLON)):
            raise SystemExit(f"{prod}: model grid does not contain the target cells")

        def field(init, hour, d=d, iy=iy, ix=ix):
            if hour == 0:
                return 0.0
            f = d / f"{init:%Y%m%d}_{hour:03d}.npy"
            return np.load(f)[np.ix_(iy, ix)].astype(float) if f.exists() else None

        fc[prod] = {}
        for init, s, e, k in fb.jobs(starts, first_init=meta["first"]):
            f1, f0 = field(init, 24 * (e - init).days), field(init, 24 * (s - init).days)
            if f1 is None or f0 is None:
                continue
            tot = f1 - f0
            if np.nanmin(tot) < -0.5:
                raise SystemExit(f"{prod} {init} {s}: negative dekad total {np.nanmin(tot):.2f} mm")
            fc[prod][(s, k)] = np.maximum(tot, 0.0)
    common = set.intersection(*(set(v) for v in fc.values()))

    rows = []
    for window in ("own", "common"):
        for prod in PRODUCTS:
            keys = sorted(fc[prod]) if window == "own" else sorted(common)
            for row, months in fb.SEASONS.items():
                for k in range(fb.MAX_LEAD_DAYS + 1):
                    ks = [x for x in keys if x[1] == k and x[0].month in months]
                    n = len(ks)
                    if n < 8:
                        continue
                    F = np.stack([fc[prod][x][cells] for x in ks])
                    O = np.stack([obs_by[x[0]][cells] for x in ks])
                    C = np.stack([clim[fb.dekad_of_year(x[0]) - 1][cells] for x in ks])
                    # the resample key holds the window, row and lead, so products on one window share it
                    key = f"{window}|{row}|{k}" if window == "common" else f"{window}|{prod}|{row}|{k}"
                    for rid in regions:
                        for kind in ("region_mean", "cell_mean"):
                            res = fb.score_with_range(F, O, C, Wc[rid], kind, key, a.n_boot)
                            for sc, (v, lo, hi) in res.items():
                                rows.append({"product": prod, "region_id": rid, "area_kind": kind, "window": window,
                                             "accumulation": "dekad", "row_kind": "season", "row_key": row,
                                             "lead": k, "lead_unit": "day", "score": sc, "value": round(v, 4),
                                             "lo": round(lo, 4), "hi": round(hi, 4), "n": n,
                                             "flag": "small_n" if n < fb.MIN_N_FLAG else ""})
            print(f"{window} {prod}: {len(keys)} (dekad, lead) pairs", flush=True)
    a.out.mkdir(parents=True, exist_ok=True)
    with (a.out / "scores.csv").open("w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)

    # AIFS check: the published zom-eval pooled numbers (mean over main ZOM zones of per-zone scores, all months)
    ze = json.loads(a.zom_eval.read_text("utf-8"))
    zones = [str(z["id"]) if isinstance(z, dict) else str(z) for z in ze["main_zones"]]
    zw = {z: region_weights(read_geom(a.zom, "no_zom", z), valid)[cells] for z in zones}
    check = []
    for k in range(fb.MAX_LEAD_DAYS + 1):
        ks = sorted(x for x in fc["aifs"] if x[1] == k)
        F = np.stack([fc["aifs"][x][cells] for x in ks])
        O = np.stack([obs_by[x[0]][cells] for x in ks])
        C = np.stack([clim[fb.dekad_of_year(x[0]) - 1][cells] for x in ks])
        per = [fb.area_scores(F, O, C, zw[z], "region_mean") for z in zones if zw[z].sum() > 0]
        i = ze["skill"]["lead"].index(k)
        for sc in ("MAESS", "ACC", "bias"):
            check.append({"lead": k, "score": sc, "n_new": len(ks), "n_published": ze["skill"]["n_dekads"][i],
                          "zones_with_cells": len(per), "new": round(float(np.mean([p[sc] for p in per])), 3),
                          "published": round(float(ze["skill"][sc][i][0]), 3)})
    with (a.out / "aifs_check.csv").open("w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=list(check[0]))
        w.writeheader()
        w.writerows(check)

    try:
        commit = subprocess.run(["git", "-C", str(HERE), "rev-parse", "--short", "HEAD"], capture_output=True,
                                text=True).stdout.strip()
    except OSError:
        commit = ""
    manifest = {
        "benchmark": "0", "method_version": fb.METHOD_VERSION, "generated": dt.date.today().isoformat(),
        "code_commit": commit, "accumulation": "dekad", "leads_days": list(range(fb.MAX_LEAD_DAYS + 1)),
        "period": [starts[0].isoformat(), starts[-1].isoformat()], "n_dekads": len(starts),
        "grid": {"step": 0.25, "lat": [float(TLAT[0]), float(TLAT[-1])], "lon": [float(TLON[0]), float(TLON[-1])],
                 "cells_with_reference": int(cells.sum())},
        "reference": {"name": "CHIRPS v3 dekads", "licence": "CC BY 4.0", "file": a.truth.name,
                      "sha256": sha(a.truth), "status": "final or preliminary not recorded in the file"},
        "climatology": {"name": "CHIRPS v3 dekads 1991-2020, mean by dekad of year", "file": a.clim.name,
                        "sha256": sha(a.clim)},
        "regions": {"ID-JAW": {"source": "cases/data/skill-atlas/regions.geojson",
                               "sha256": sha(HERE / "data/skill-atlas/regions.geojson"),
                               "cells": int((W["ID-JAW"] > 0).sum())},
                    "ID-JT": {"source": "OCHA COD-AB Indonesia admin 1 (CC BY-IGO), Jawa Tengah",
                              "sha256": sha(a.adm1), "cells": int((W["ID-JT"] > 0).sum())}},
        "products": {p: dict(m, first=m["first"].isoformat(), pairs=len(fc[p])) for p, m in PRODUCTS.items()},
        "common_pairs": len(common),
        "bootstrap": {"kind": "circular moving block", "block": fb.BLOCK, "n": a.n_boot, "seed": fb.SEED},
        "caveats": [
            "About 60 dekads, about 15 per season: wide ranges, seasons flagged small_n.",
            "CHIRPS is not checked against stations here; scores say agreement with CHIRPS, not accuracy.",
            "Model versions change inside the window (AIFS Single on 27 August 2025; IFS and GFS changes not split).",
            "Whether the 2025-2026 CHIRPS dekads are final or preliminary is not recorded.",
        ],
    }
    (a.out / "manifest.json").write_text(json.dumps(manifest, indent=1))
    print(json.dumps({"rows": len(rows), "common_pairs": len(common), "cells": int(cells.sum())}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
