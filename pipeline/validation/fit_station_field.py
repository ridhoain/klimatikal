"""Fit and cross-validate the station correction field for utci_correction.py.

The regional tables give one offset per region and local-hour bin. The field adds, at every point,
a smoothed residual from the stations near it:

    residual(x, h) = sum_s w_s(x) r_s(h) / (sum_s w_s(x) + W0)
    w_s(x)         = exp(-d(x, s)^2 / (2 L^2)) * n_s / (n_s + N0)

where r_s(h) is station s's mean error (observation minus height-adjusted forecast) in bin h minus
its region's table, and n_s the number of its reports in that bin. Far from stations the sum of
weights is small, W0 dominates and the residual goes to zero: the regional table is left as it is.

The smoothing length L and W0 are chosen by cross-validation over held-out stations: stations are
grouped in 2 x 2 degree blocks, the blocks dealt into five folds, and each fold predicted from the
other four (tables and residuals refitted without it). Scored on the RMSE of the remaining error
for temperature, dewpoint and wind, against the regional tables alone and against no correction.

Usage: python -I fit_station_field.py <station cache> --json field.json [--write residuals.json]
"""
from __future__ import annotations

import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import synop_check  # noqa: E402
from era5heat_cases import FIELD_CASES, TRAIN_CASES  # noqa: E402

REGION_BOXES = {"indonesia": (-11.0, 8.0, 95.0, 141.0), "mainland-sea": (5.0, 24.0, 92.0, 110.0),
                "north-australia": (-25.0, -10.0, 120.0, 150.0)}
BIN_EDGES = np.arange(0.0, 24.1, 3.0)
VARS = (("t_obs", "t_adj"), ("td_obs", "td_adj"), ("wind_obs", "wind_model"))
N0 = 10.0
EARTH_KM = 6371.0
L_GRID = (75.0, 150.0, 250.0, 400.0)
W0_GRID = (0.25, 0.5, 1.0, 2.0)
MIN_N_TABLE = 30


def region_of_point(lat: float, lon: float) -> str | None:
    """The first region box containing the point (boxes overlap only on their shared edge)."""
    for name, (la0, la1, lo0, lo1) in REGION_BOXES.items():
        if la0 <= lat <= la1 and lo0 <= lon <= lo1:
            return name
    return None


def to_arrays(rows: list[dict]) -> dict:
    """Rows -> arrays: station id, lat, lon, region, hour bin and the three errors (NaN where missing)."""
    keep = [r for r in rows if region_of_point(r["lat"], r["lon"])]
    err = np.full((len(keep), 3), np.nan)
    for i, r in enumerate(keep):
        for k, (o, m) in enumerate(VARS):
            if r[o] is not None and r[m] is not None:
                err[i, k] = r[o] - r[m]
    return {"sid": np.array([r["station"] for r in keep]), "lat": np.array([r["lat"] for r in keep]),
            "lon": np.array([r["lon"] for r in keep]),
            "region": np.array([region_of_point(r["lat"], r["lon"]) for r in keep]),
            "bin": np.clip(np.digitize([r["local_hour"] for r in keep], BIN_EDGES) - 1, 0, 7), "err": err}


def regional_tables(a: dict, sel: np.ndarray) -> dict[str, np.ndarray]:
    """region -> (8 bins x 3 vars) mean error over the selected rows (0 where thin)."""
    out = {}
    for reg in REGION_BOXES:
        t = np.zeros((8, 3))
        for b in range(8):
            m = sel & (a["region"] == reg) & (a["bin"] == b)
            for k in range(3):
                v = a["err"][m, k]
                v = v[np.isfinite(v)]
                t[b, k] = v.mean() if v.size >= MIN_N_TABLE else 0.0
        out[reg] = t
    return out


def station_residuals(a: dict, sel: np.ndarray, tables: dict) -> list[dict]:
    """Per station: position, n per bin and mean residual (error minus its region's table) per bin and var."""
    out = []
    for sid in np.unique(a["sid"][sel]):
        m = sel & (a["sid"] == sid)
        i0 = np.where(m)[0][0]
        reg = a["region"][i0]
        n = np.zeros((8, 3))
        r = np.zeros((8, 3))
        for b in range(8):
            mb = m & (a["bin"] == b)
            for k in range(3):
                v = a["err"][mb, k]
                v = v[np.isfinite(v)]
                n[b, k] = v.size
                r[b, k] = (v.mean() - tables[reg][b, k]) if v.size else 0.0
        out.append({"id": str(sid), "lat": float(a["lat"][i0]), "lon": float(a["lon"][i0]), "n": n, "r": r})
    return out


def field_at(lat, lon, stations: list[dict], length_km: float, w0: float) -> np.ndarray:
    """(points x 8 bins x 3 vars) smoothed residual at the given points."""
    lat = np.radians(np.asarray(lat, dtype=np.float64))[:, None]
    lon = np.radians(np.asarray(lon, dtype=np.float64))[:, None]
    slat = np.radians(np.array([s["lat"] for s in stations]))[None, :]
    slon = np.radians(np.array([s["lon"] for s in stations]))[None, :]
    c = np.clip(np.sin(lat) * np.sin(slat) + np.cos(lat) * np.cos(slat) * np.cos(lon - slon), -1.0, 1.0)
    d = EARTH_KM * np.arccos(c)
    g = np.exp(-0.5 * (d / length_km) ** 2)                               # points x stations
    n = np.stack([s["n"] for s in stations])                               # stations x 8 x 3
    r = np.stack([s["r"] for s in stations])
    w = g[:, :, None, None] * (n / (n + N0))[None]                         # points x stations x 8 x 3
    return (w * r[None]).sum(1) / (w.sum(1) + w0)


def blocks_to_folds(a: dict, folds: int = 5, seed: int = 0) -> np.ndarray:
    """Fold number per row: stations grouped in 2-degree blocks, blocks shuffled and dealt round."""
    block = np.floor(a["lat"] / 2.0).astype(int) * 1000 + np.floor(a["lon"] / 2.0).astype(int)
    ub = np.unique(block)
    rng = np.random.default_rng(seed)
    order = rng.permutation(ub.size)
    fold_of = {b: i % folds for i, b in zip(range(ub.size), ub[order])}
    return np.array([fold_of[b] for b in block])


def rmse(x) -> float:
    x = x[np.isfinite(x)]
    return float(np.sqrt((x ** 2).mean())), float(x.mean()), int(x.size)


def cross_validate(a: dict) -> dict:
    fold = blocks_to_folds(a)
    pred_reg = np.full_like(a["err"], np.nan)
    pred = {(L, w0): np.full_like(a["err"], np.nan) for L in L_GRID for w0 in W0_GRID}
    for f in range(5):
        train, test = fold != f, fold == f
        tables = regional_tables(a, train)
        st = station_residuals(a, train, tables)
        idx = np.where(test)[0]
        base = np.stack([tables[a["region"][i]][a["bin"][i]] for i in idx])
        pred_reg[idx] = base
        # unique held-out stations, then expand to rows
        ids, first = np.unique(a["sid"][idx], return_index=True)
        pos = {s: j for j, s in enumerate(ids)}
        rows_to_st = np.array([pos[s] for s in a["sid"][idx]])
        for L in L_GRID:
            for w0 in W0_GRID:
                fld = field_at(a["lat"][idx][first], a["lon"][idx][first], st, L, w0)
                pred[(L, w0)][idx] = base + fld[rows_to_st, a["bin"][idx]]
    out = {"none": [rmse(a["err"][:, k]) for k in range(3)],
           "regional": [rmse(a["err"][:, k] - pred_reg[:, k]) for k in range(3)], "field": {}}
    for key, p in pred.items():
        out["field"][f"L={key[0]:.0f} W0={key[1]}"] = [rmse(a["err"][:, k] - p[:, k]) for k in range(3)]
    return out


def main(argv):
    cache = argv[1]
    rows = []
    for case in (*TRAIN_CASES, *FIELD_CASES):
        if os.path.exists(os.path.join(cache, "ifs", f"{case[:10].replace('-', '')}_{synop_check.region_of(case)}.npz")):
            rows += synop_check.score_case(case, cache, "ds461")
    a = to_arrays(rows)
    print(f"rows {len(a['sid'])}, stations {np.unique(a['sid']).size}")
    cv = cross_validate(a)
    names = ("T", "Td", "wind")
    fmt = lambda res: "  ".join(f"{n} rmse {r[0]:.3f} bias {r[1]:+.2f}" for n, r in zip(names, res))  # noqa: E731
    print("no correction      ", fmt(cv["none"]))
    print("regional tables    ", fmt(cv["regional"]))
    for k, v in cv["field"].items():
        print(f"field {k:16s}", fmt(v))
    if "--json" in argv:
        with open(argv[argv.index("--json") + 1], "w") as fh:
            json.dump(cv, fh, indent=1)
    if "--write" in argv:
        L, w0 = (float(x) for x in argv[argv.index("--write") + 2:argv.index("--write") + 4])
        sel = np.ones(len(a["sid"]), bool)
        tables = regional_tables(a, sel)
        st = station_residuals(a, sel, tables)
        doc = {"length_km": L, "w0": w0, "n0": N0, "bins": [float(h) for h in (BIN_EDGES[:-1] + 1.5)],
               "tables": {reg: np.round(t, 2).tolist() for reg, t in tables.items()},
               "boxes": REGION_BOXES,
               "stations": [{"id": s["id"], "lat": round(s["lat"], 3), "lon": round(s["lon"], 3),
                             "n": s["n"].astype(int).tolist(),
                             "r": np.round(s["r"], 2).tolist()} for s in st]}
        with open(argv[argv.index("--write") + 1], "w") as fh:
            json.dump(doc, fh, separators=(",", ":"))
        print("wrote", len(st), "stations")


if __name__ == "__main__":
    main(sys.argv)
