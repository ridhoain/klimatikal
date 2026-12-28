"""Fit the tables in utci_correction.py from the training days (era5heat_cases.TRAIN_CASES).

  * INPUT_TABLE from stations: mean observation minus height-adjusted IFS forecast of temperature,
    dewpoint and 10 m wind, in 3 h bins of local solar hour, all training stations (land).
  * TMRT_TABLE from ERA5-HEAT: mean ERA5-HEAT Tmrt minus our sun Tmrt from the same ERA5 inputs,
    in bins of window-mean cos(zenith) and clearness index, all sunlit cells.

Prints the tables as Python to paste into utci_correction.py, with sample sizes and a per-region
breakdown of the station offsets, and writes them as JSON.

With --field the station tables also use the 58 station days of era5heat_cases.FIELD_CASES (one
case over the whole station box), each station assigned to the first training area that contains it,
in the order indonesia, mainland-sea, north-australia; stations outside all three are left out. The
Tmrt tables always come from the 12 training days (ERA5-HEAT was fetched for those only).

Usage: python -I fit_utci_correction.py <station cache> <era5heat data> [--field] --json fit.json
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
import validate_era5heat  # noqa: E402
from era5heat_cases import FIELD_CASES, TRAIN_CASES  # noqa: E402

HOUR_BINS = np.arange(0.0, 24.1, 3.0)
EDGES_MU0 = np.round(np.arange(0.0, 1.01, 0.1), 2)
EDGES_KT = np.round(np.arange(0.0, 1.01, 0.1), 2)
MIN_N_STATION = 30
MIN_N_CELL = 300


def _mean_diff(sel: list[dict], obs: str, mod: str) -> tuple[float, int]:
    v = [r[obs] - r[mod] for r in sel if r[obs] is not None and r[mod] is not None]
    return (float(np.mean(v)) if len(v) >= MIN_N_STATION else 0.0), len(v)


def bin_means(rows: list[dict]) -> list[dict]:
    """Per 3 h local-hour bin: centre, n and mean obs - model for T, Td and wind (0 where thin)."""
    out = []
    for lo, hi in zip(HOUR_BINS[:-1], HOUR_BINS[1:]):
        sel = [r for r in rows if lo <= r["local_hour"] < hi]
        dt_, n = _mean_diff(sel, "t_obs", "t_adj")
        dtd, _ = _mean_diff(sel, "td_obs", "td_adj")
        dw, _ = _mean_diff(sel, "wind_obs", "wind_model")
        out.append({"hour": float((lo + hi) / 2), "n": n, "dT": dt_, "dTd": dtd, "dW": dw})
    return out


def tmrt_table(mu0, kt, err) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Mean -err (ERA5-HEAT minus ours) at bin centres of cos(zenith) x clearness; NaN where thin,
    then each gap filled from the nearest filled clearness bin in its row, and a row with no filled
    bin copied from the nearest row that has one (a 6 h window seldom averages a sun near the zenith)."""
    cm = (EDGES_MU0[:-1] + EDGES_MU0[1:]) / 2
    ck = (EDGES_KT[:-1] + EDGES_KT[1:]) / 2
    ok = np.isfinite(err) & (mu0 > 0.05)
    im = np.clip(np.digitize(mu0[ok], EDGES_MU0) - 1, 0, len(cm) - 1)
    ik = np.clip(np.digitize(np.clip(kt[ok], 0, 0.9999), EDGES_KT) - 1, 0, len(ck) - 1)
    s = np.zeros((len(cm), len(ck)))
    n = np.zeros_like(s)
    np.add.at(s, (im, ik), -err[ok])
    np.add.at(n, (im, ik), 1)
    tab = np.where(n >= MIN_N_CELL, s / np.maximum(n, 1), np.nan)
    filled = []
    for i in range(len(cm)):
        good = np.where(np.isfinite(tab[i]))[0]
        if good.size:
            filled.append(i)
            for j in range(len(ck)):
                if not np.isfinite(tab[i, j]):
                    tab[i, j] = tab[i, good[np.argmin(np.abs(good - j))]]
    for i in range(len(cm)):
        if i not in filled:
            tab[i] = tab[min(filled, key=lambda r: abs(r - i))] if filled else 0.0
    return cm, ck, tab, n


def main(argv):
    cache, data = argv[1], argv[2]
    rows, by_region = [], {}
    for case in TRAIN_CASES:
        r = synop_check.score_case(case, cache, "ds461")
        rows += r
        by_region.setdefault(synop_check.region_of(case), []).extend(r)
    if "--field" in argv:
        areas = {synop_check.region_of(n): c["area"] for n, c in TRAIN_CASES.items()}
        for case in FIELD_CASES:
            if not os.path.exists(os.path.join(cache, "ifs", f"{case[:10].replace('-', '')}_maritime.npz")):
                continue
            for r in synop_check.score_case(case, cache, "ds461"):
                reg = next((g for g in ("indonesia", "mainland-sea", "north-australia")
                            if areas[g][2] <= r["lat"] <= areas[g][0] and areas[g][1] <= r["lon"] <= areas[g][3]),
                           None)
                if reg is not None:
                    rows.append(r)
                    by_region[reg].append(r)
    print(f"stations: {len({r['station'] for r in rows})}, station-steps: {len(rows)}")
    tables = {}
    print("INPUT_TABLES = {  # per region: box, then local hour, dT, dTd, dWind; n per bin in the comment")
    for reg, rr in by_region.items():
        area = next(c["area"] for name, c in TRAIN_CASES.items() if name.endswith(reg))
        box = (float(area[2]), float(area[0]), float(area[1]), float(area[3]))     # N,W,S,E -> lat0,lat1,lon0,lon1
        tables[reg] = {"box": box, "table": bin_means(rr)}
        print(f'    "{reg}": {{"box": {box}, "table": (  # {len({r["station"] for r in rr})} stations')
        for b in tables[reg]["table"]:
            print(f"        ({b['hour']:.1f}, {b['dT']:+.2f}, {b['dTd']:+.2f}, {b['dW']:+.2f}),  # n={b['n']}")
        print("    )},")
    print("}")

    tmrt = {}
    for window in (3, 6):                      # the IFS steps are 3 h apart to day 6, then 6 h
        validate_era5heat.WINDOW_H = window
        mu0s, kts, errs = [], [], []
        for case in TRAIN_CASES:
            root = os.path.join(data, case)
            if not os.path.isdir(os.path.join(root, "heat")):
                print("no ERA5-HEAT for", case)
                continue
            r = validate_era5heat.run_case(case, root)
            mu0s.append(r["mu0"].ravel()); kts.append(r["kt"].ravel()); errs.append(r["err_tmrt"].ravel())
        cm, ck, tab, n = tmrt_table(np.concatenate(mu0s), np.concatenate(kts), np.concatenate(errs))
        tmrt[window] = {"table": tab.tolist(), "n": n.tolist()}
        print(f"TMRT_TABLES[{window}] = (  # rows: cos(zenith) {tuple(round(float(x), 2) for x in cm)}; "
              f"columns: clearness {tuple(round(float(x), 2) for x in ck)}")
        for row, nn in zip(tab, n):
            print("    (" + ", ".join(f"{v:+.2f}" for v in row) + "),  # n=" + ",".join(str(int(x)) for x in nn))
        print(")")
    if "--json" in argv:
        with open(argv[argv.index("--json") + 1], "w") as fh:
            json.dump({"inputs": tables, "tmrt_mu0": cm.tolist(), "tmrt_kt": ck.tolist(), "tmrt": tmrt}, fh, indent=1)


if __name__ == "__main__":
    main(sys.argv)
