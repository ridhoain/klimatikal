"""Run benchmark 1: IFS ENS beside IFS HRES, AIFS Single and GFS, dekad rainfall on Java against CHIRPS v3.

    python bench1_run.py --raw0 ../../runs/bench/0/raw --raw1 ../../runs/bench/1/raw \
        --truth ../../zom-eval/data/chirps_v3_dekad_java_2025-02_2026-10.nc \
        --clim ../../zom-eval/data/chirps_v3_dekad_java_1991_2020.nc \
        --adm1 ../../zom-eval/data/ocha-idn-adm/x/idn_admin1.geojson --out ../../runs/bench/1

Method 1.1.0 (forecast_bench). Leads 0, 2 and 5 days only. Products:
  ens       ECMWF IFS ENS, the 50 perturbed members (fetch_bench.py --product ens): ensemble scores and spread.
            The open-data files dropped the control member around 19 May 2026, so the control is left out for
            the whole window to keep one ensemble throughout; it is only compared with HRES where it exists
  ens_mean  the mean of those 50 members, scored as a single forecast
  ifs, aifs, gfs  the benchmark 0 fields, scored again on the same dekads; as one-member ensembles in the
            ensemble scores (their CRPS is their absolute error), so all products share one CRPSS scale

Writes <out>/scores.csv (the benchmark 0 columns plus `events` for Brier rows), <out>/manifest.json and
<out>/control_check.csv (ENS control member against HRES, every issue and dekad). Windows: `own` (every pair a
product has) and `common` (pairs all five have), with the benchmark 0 resample keys, so the common rows share one
resample with each other and with benchmark 0 wherever the number of periods is the same.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import subprocess
import sys
from pathlib import Path

import numpy as np

import forecast_bench as fb
from bench_run import HERE, PRODUCTS as DET, TLAT, TLON, load_chirps, read_geom, region_weights, sha

LEADS = (0, 2, 5)
ENS = {"label": "ECMWF IFS ENS (00 UTC, 50 perturbed members, 0.25 degree open data)",
       "first": dt.date(2024, 2, 1), "licence": "CC BY 4.0 and ECMWF Terms of Use; Copyright ECMWF"}


def loader(d: Path):
    grid = json.loads((d / "grid.json").read_text())
    glat, glon = np.array(grid["lat"]), np.array(grid["lon"])
    iy = [int(np.argmin(np.abs(glat - x))) for x in TLAT]
    ix = [int(np.argmin(np.abs(glon - x))) for x in TLON]
    if not (np.allclose(glat[iy], TLAT) and np.allclose(glon[ix], TLON)):
        raise SystemExit(f"{d}: model grid does not contain the target cells")

    def field(init, hour):
        if hour == 0:
            return 0.0
        f = d / f"{init:%Y%m%d}_{hour:03d}.npy"
        if not f.exists():
            return None
        a = np.load(f)
        return a[..., iy, :][..., ix].astype(float)
    return field


def totals(field, starts, first, name):
    out = {}
    for init, s, e, k in fb.jobs(starts, first_init=first):
        if k not in LEADS:
            continue
        f1, f0 = field(init, 24 * (e - init).days), field(init, 24 * (s - init).days)
        if f1 is None or f0 is None:
            continue
        tot = f1 - f0
        if np.nanmin(tot) < -0.5:
            raise SystemExit(f"{name} {init} {s}: negative dekad total {np.nanmin(tot):.2f} mm")
        out[(s, k)] = np.maximum(tot, 0.0)
    return out


def row(prod, rid, kind, window, rk, k, sc, v, lo, hi, n, events=""):
    return {"product": prod, "region_id": rid, "area_kind": kind, "window": window, "accumulation": "dekad",
            "row_kind": "season", "row_key": rk, "lead": k, "lead_unit": "day", "score": sc, "value": round(v, 4),
            "lo": round(lo, 4), "hi": round(hi, 4), "n": n, "events": events,
            "flag": "small_n" if n < fb.MIN_N_FLAG else ""}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for a in ("raw0", "raw1", "truth", "clim", "adm1", "out"):
        ap.add_argument("--" + a, required=True, type=Path)
    ap.add_argument("--from", dest="start", default="2025-03-01")
    ap.add_argument("--n-boot", type=int, default=fb.N_BOOT)
    a = ap.parse_args(argv)

    t_obs, p_obs, lat, lon = load_chirps(a.truth)
    obs, frac = fb.conservative(p_obs, lat, lon, TLAT, TLON)
    valid = (frac[0] >= fb.MIN_REF_FRAC).astype(float)
    t_cl, p_cl, lat_c, lon_c = load_chirps(a.clim)
    if not (np.allclose(lat, lat_c) and np.allclose(lon, lon_c)):
        raise SystemExit("truth and climatology grids differ")
    if {t.year for t in t_cl} != set(range(1991, 2021)):
        raise SystemExit("climatology file is not 1991-2020")
    cl_all, _ = fb.conservative(p_cl, lat_c, lon_c, TLAT, TLON)
    doy = np.array([fb.dekad_of_year(t) for t in t_cl])
    cells = valid > 0
    cl_ens = {k: cl_all[doy == k][:, cells] for k in range(1, 37)}          # (30, cells) per dekad of year
    if any(v.shape[0] != 30 for v in cl_ens.values()):
        raise SystemExit("climatology does not have 30 values for every dekad of year")
    clim = {k: v.mean(0) for k, v in cl_ens.items()}
    obs_by = {t: obs[i][cells] for i, t in enumerate(t_obs)}

    regions = {"ID-JAW": read_geom(HERE / "data/skill-atlas/regions.geojson", "region_id", "ID-JAW"),
               "ID-JT": read_geom(a.adm1, "adm1_name", "Jawa Tengah")}
    W = {r: region_weights(g, valid) for r, g in regions.items()}
    Wc = {r: w[cells] / w[cells].sum() for r, w in W.items()}

    starts = [t for t in t_obs if t >= dt.date.fromisoformat(a.start)]
    fc = {}
    for prod, meta in DET.items():
        tot = totals(loader(a.raw0 / prod), starts, meta["first"], prod)
        fc[prod] = {key: v[cells] for key, v in tot.items()}
    ens_tot = totals(loader(a.raw1 / "ens"), starts, ENS["first"], "ens")
    if {v.shape[0] for v in ens_tot.values()} - {50, 51}:
        raise SystemExit("ENS fields must hold 50 members, or the control and 50 members")
    control = {key: v[0, cells] for key, v in ens_tot.items() if v.shape[0] == 51}
    fc["ens"] = {key: v[-50:, cells] for key, v in ens_tot.items()}         # (50, cells): perturbed only
    fc["ens_mean"] = {key: v.mean(0) for key, v in fc["ens"].items()}

    # the ENS control against HRES, pair by pair
    check = []
    for key in sorted(set(control) & set(fc["ifs"])):
        d = np.abs(control[key] - fc["ifs"][key])
        check.append({"dekad": key[0].isoformat(), "lead": key[1], "max_abs_diff_mm": round(float(d.max()), 3),
                      "mean_abs_diff_mm": round(float(d.mean()), 3)})
    common = set.intersection(*(set(v) for v in fc.values()))

    rows = []
    for window in ("own", "common"):
        for prod in ("ens", "ens_mean", "ifs", "aifs", "gfs"):
            keys = sorted(fc[prod]) if window == "own" else sorted(common)
            for rk, months in fb.SEASONS.items():
                for k in LEADS:
                    ks = [x for x in keys if x[1] == k and x[0].month in months]
                    n = len(ks)
                    if n < 8:
                        continue
                    key = f"{window}|{rk}|{k}" if window == "common" else f"{window}|{prod}|{rk}|{k}"
                    O = np.stack([obs_by[x[0]] for x in ks])                          # (n, cells)
                    CE = np.stack([cl_ens[fb.dekad_of_year(x[0])] for x in ks], 1)    # (30, n, cells)
                    if prod == "ens":
                        E = np.stack([fc[prod][x] for x in ks], 1)                    # (50, n, cells)
                    else:
                        F = np.stack([fc[prod][x] for x in ks])
                        E = F[None]
                        C = np.stack([clim[fb.dekad_of_year(x[0])] for x in ks])
                    for rid in regions:
                        w = Wc[rid]
                        for kind in ("region_mean", "cell_mean"):
                            if prod != "ens":
                                for sc, (v, lo, hi) in fb.score_with_range(F, O, C, w, kind, key, a.n_boot).items():
                                    rows.append(row(prod, rid, kind, window, rk, k, sc, v, lo, hi, n))
                            if kind == "region_mean":
                                terms = fb.prob_terms(E @ w, O @ w, CE @ w)
                                ev_obs = O @ w
                                sp = fb.spread_terms(E @ w, O @ w) if prod == "ens" else None
                            else:
                                terms = {s: (tf @ w, tc @ w) for s, (tf, tc) in fb.prob_terms(E, O, CE).items()}
                                ev_obs = O
                                sp = tuple(t @ w for t in fb.spread_terms(E, O)) if prod == "ens" else None
                            for sc, (tf, tc) in terms.items():
                                v, lo, hi = fb.ratio_skill_with_range(tf, tc, key, a.n_boot)
                                ev = ""
                                if sc.startswith("BSS_"):
                                    ev = int((ev_obs >= float(sc[4:-2])).sum())
                                rows.append(row(prod, rid, kind, window, rk, k, sc, v, lo, hi, n, ev))
                            if sp is not None:
                                v, lo, hi = fb.spread_with_range(sp[0], sp[1], key, a.n_boot)
                                rows.append(row(prod, rid, kind, window, rk, k, "spread_ratio", v, lo, hi, n))
            print(f"{window} {prod}: {len(keys)} (dekad, lead) pairs", flush=True)
    a.out.mkdir(parents=True, exist_ok=True)
    with (a.out / "scores.csv").open("w", newline="") as fh:
        wr = csv.DictWriter(fh, fieldnames=list(rows[0]))
        wr.writeheader()
        wr.writerows(rows)
    with (a.out / "control_check.csv").open("w", newline="") as fh:
        wr = csv.DictWriter(fh, fieldnames=list(check[0]))
        wr.writeheader()
        wr.writerows(check)

    try:
        commit = subprocess.run(["git", "-C", str(HERE), "rev-parse", "--short", "HEAD"], capture_output=True,
                                text=True).stdout.strip()
    except OSError:
        commit = ""
    missing = a.raw1 / "ens" / "missing.csv"
    manifest = {
        "benchmark": "1", "method_version": fb.METHOD_VERSION, "generated": dt.date.today().isoformat(),
        "code_commit": commit, "accumulation": "dekad", "leads_days": list(LEADS),
        "period": [starts[0].isoformat(), starts[-1].isoformat()], "n_dekads": len(starts),
        "grid": {"step": 0.25, "lat": [float(TLAT[0]), float(TLAT[-1])], "lon": [float(TLON[0]), float(TLON[-1])],
                 "cells_with_reference": int(cells.sum())},
        "reference": {"name": "CHIRPS v3 dekads", "licence": "CC BY 4.0", "file": a.truth.name,
                      "sha256": sha(a.truth), "status": "final or preliminary not recorded in the file"},
        "climatology": {"name": "CHIRPS v3 dekads 1991-2020: mean (single-forecast scores) and the 30 values as a "
                                "climatological ensemble (ensemble scores)", "file": a.clim.name, "sha256": sha(a.clim)},
        "regions": {"ID-JAW": {"source": "cases/data/skill-atlas/regions.geojson",
                               "sha256": sha(HERE / "data/skill-atlas/regions.geojson"),
                               "cells": int((W["ID-JAW"] > 0).sum())},
                    "ID-JT": {"source": "OCHA COD-AB Indonesia admin 1 (CC BY-IGO), Jawa Tengah",
                              "sha256": sha(a.adm1), "cells": int((W["ID-JT"] > 0).sum())}},
        "products": dict({p: dict(m, first=m["first"].isoformat(), pairs=len(fc[p])) for p, m in DET.items()},
                         ens=dict(ENS, first=ENS["first"].isoformat(), pairs=len(fc["ens"]), members=50,
                                  pairs_with_control=len(control),
                                  missing_fields=max(0, len(missing.read_text().splitlines()) - 1)
                                  if missing.exists() else 0),
                         ens_mean={"label": "Mean of the 50 ENS members", "pairs": len(fc["ens_mean"])}),
        "common_pairs": len(common),
        "control_vs_hres": {"pairs": len(check), "max_abs_diff_mm": max(c["max_abs_diff_mm"] for c in check)},
        "thresholds_mm": list(fb.THRESHOLDS),
        "bootstrap": {"kind": "circular moving block", "block": fb.BLOCK, "n": a.n_boot, "seed": fb.SEED},
        "caveats": [
            "About 60 dekads, one wet season: wide ranges, seasons flagged small_n.",
            "CHIRPS is not checked against stations here; scores say agreement with CHIRPS, not accuracy.",
            "Single forecasts are scored as one-member ensembles in CRPSS, BSS and RPSS; that is the standard "
            "convention and it is harsh on them by design.",
            "Model versions change inside the window and are not split.",
            "Brier scores at 100 mm rest on few events in the dry season; see the events column.",
            "ENS is the 50 perturbed members; the control left the open-data files around 19 May 2026.",
        ],
    }
    (a.out / "manifest.json").write_text(json.dumps(manifest, indent=1))
    print(json.dumps({"rows": len(rows), "common_pairs": len(common), "cells": int(cells.sum()),
                      "control_vs_hres_max_mm": manifest["control_vs_hres"]["max_abs_diff_mm"]}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
