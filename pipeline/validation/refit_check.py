"""Leave-one-month-out check of fitting the station tables on the year-round days (FIELD_CASES).

For each month, the tables are fitted on the 12 training days plus the station days of the other
months (as fit_utci_correction.py --field does), and the station days of that month are scored with
them; version 1.0 (training days only) and the raw forecast are scored on the same days.

Usage: python -I refit_check.py <station cache>
"""
from __future__ import annotations

import os
import sys

V = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, V); sys.path.insert(0, os.path.dirname(V))
import numpy as np  # noqa: E402

import fit_utci_correction as fu  # noqa: E402
import synop_check  # noqa: E402
import utci_correction as uc  # noqa: E402
from era5heat_cases import FIELD_CASES, TRAIN_CASES  # noqa: E402


def main(argv):
    cache = argv[1]
    areas = {synop_check.region_of(n): c["area"] for n, c in TRAIN_CASES.items()}
    def reg_of(r):
        return next((g for g in ("indonesia", "mainland-sea", "north-australia")
                     if areas[g][2] <= r["lat"] <= areas[g][0] and areas[g][1] <= r["lon"] <= areas[g][3]), None)
    train = {}
    for c in TRAIN_CASES:
        train.setdefault(synop_check.region_of(c), []).extend(synop_check.score_case(c, cache, "ds461"))
    raw = {c: synop_check.score_case(c, cache, "ds461") for c in FIELD_CASES}
    boxes = {g: v["box"] for g, v in uc.INPUT_TABLES.items()}
    def tables(rows_by_reg):
        return {g: {"box": boxes[g], "table": tuple((b["hour"], b["dT"], b["dTd"], b["dW"]) for b in fu.bin_means(rr))}
                for g, rr in rows_by_reg.items()}
    v10 = tables(train)
    def score(tab, cases):
        uc.INPUT_TABLES = tab
        out = []
        for c in cases:
            out += synop_check.score_case(c, cache, "ds461", correct=True)
        return out
    res = {"raw": [], "v1.0": [], "lomo": []}
    for m in range(1, 13):
        test = [c for c in FIELD_CASES if int(c[5:7]) == m]
        fit = {g: list(v) for g, v in train.items()}
        for c in FIELD_CASES:
            if int(c[5:7]) != m:
                for r in raw[c]:
                    g = reg_of(r)
                    if g: fit[g].append(r)
        res["lomo"] += score(tables(fit), test)
        res["v1.0"] += score(v10, test)
        for c in test: res["raw"] += raw[c]
    def summ(rows, sel=lambda r: True):
        out = []
        for o, mo in (("utci_station", "utci_model"), ("t_obs", "t_adj"), ("wind_obs", "wind_model")):
            d = np.array([r[mo] - r[o] for r in rows if sel(r) and r[o] is not None and r[mo] is not None], float)
            d = d[np.isfinite(d)]
            out.append(f"{d.mean():+.2f}/{np.sqrt((d**2).mean()):.2f}")
        return "UTCI %s  T %s  wind %s" % tuple(out)
    for k, rows in res.items():
        print(f"{k:5s} all        ", summ(rows))
        print(f"{k:5s} afternoon  ", summ(rows, lambda r: 15 <= r["local_hour"] < 19))
        print(f"{k:5s} night      ", summ(rows, lambda r: not 7 <= r["local_hour"] < 19))
        for g in ("indonesia", "mainland-sea", "north-australia"):
            print(f"{k:5s} {g:16s}", summ(rows, lambda r, g=g: reg_of(r) == g))


if __name__ == "__main__":
    main(sys.argv)
