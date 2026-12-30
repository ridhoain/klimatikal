"""Score our shade Tmrt and UTCI against the ERA5-HEAT-style shade reference (era5heat_replica.py).

Windows are built as the pipeline builds them (3 h, Erbs split, window-mean cos zenith); the reference
is the mean of the three hourly replica values in the window. UTCI uses the same air temperature,
humidity and wind for both, so only the radiant part differs.

It also fits the shade Tmrt offset tables of utci_correction.py (SHADE_TABLES): the mean reference
minus our shade Tmrt in bins of window-mean cos(zenith) and clearness, on the training days, for 3 h and
6 h windows, with the same binning and gap filling as the sun table (fit_utci_correction.tmrt_table).

Usage: python shade_check.py <data dir> [--fit]
"""
from __future__ import annotations

import datetime as dt
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import era5heat_replica as er  # noqa: E402
import thermal  # noqa: E402
import utci_correction as uc  # noqa: E402
import validate_era5heat as ve  # noqa: E402
from era5heat_cases import ALL_CASES, CASES  # noqa: E402

COLS = ("shade", "shade_fdir", "shade_cap", "sun_corr", "ref_shade", "ref_sun", "heat_sun",
        "u_shade", "u_cap", "u_ref", "mu0", "kt", "land", "test")


def collect(root: str, W: int = 3, cases=None, correct_shade: bool = False) -> dict:
    """Sunlit cells (window-mean cos zenith above 0.05) of every step of each case day."""
    out = {k: [] for k in COLS}
    for case in sorted(c for c in os.listdir(root) if c in (cases or ALL_CASES)):
        d = ve.load_case(os.path.join(root, case))
        date = np.datetime64(ALL_CASES[case]["date"])
        times = [dt.datetime.fromisoformat(str(t.astype("datetime64[s]"))).replace(tzinfo=dt.timezone.utc)
                 for t in d["times"]]
        lat2, lon2 = d["lat"][:, None], d["lon"][None, :]
        hours = {}
        for i, t in enumerate(d["times"]):
            if i < W - 1 or t.astype("datetime64[D]") != date:
                continue
            for j in range(i - W + 1, i + 1):
                if j not in hours:
                    hours[j] = er.hourly(d, j, times, lat2, lon2)
            sl = slice(i - W + 1, i + 1)
            fl = {k: d["A"][k][sl].sum(0) / (3600.0 * W) for k in ("ssrd", "ssr", "strd", "str", "fdir")}
            start, end = times[i] - dt.timedelta(hours=W), times[i]
            mu0 = thermal.window_mean_mu0(lat2, lon2, start, end)
            day = np.broadcast_to(mu0 > 0.05, d["T"][i].shape)
            i0 = thermal.SOLAR_CONSTANT * thermal.earth_sun_factor(start + (end - start) / 2)
            args = (fl["ssrd"], fl["ssr"], fl["strd"], fl["str"], mu0, i0)
            sun = thermal.mean_radiant_temperature(*args, sun=True)
            shade = thermal.mean_radiant_temperature(*args, sun=False)
            shade_f = thermal.mean_radiant_temperature(*args, sun=False, direct_horizontal=fl["fdir"])
            kt = np.broadcast_to(thermal.clearness_index(fl["ssrd"], mu0, i0), shade.shape)
            corr = sun + uc.tmrt_sun_delta(mu0, kt, W)
            if correct_shade:
                shade = shade + uc.tmrt_shade_delta(mu0, kt, W)
            cap = np.minimum(shade, corr)
            ref_sh = np.mean([hours[j]["shade"] for j in range(i - W + 1, i + 1)], 0)
            ref_su = np.mean([hours[j]["sun"] for j in range(i - W + 1, i + 1)], 0)
            t, td = d["T"][i][day], d["TD"][i][day]
            rh = thermal.relative_humidity(t, td)
            wind = np.hypot(d["U10"][i], d["V10"][i])[day]
            vals = {"shade": shade[day], "shade_fdir": shade_f[day], "shade_cap": cap[day],
                    "sun_corr": corr[day], "ref_shade": ref_sh[day], "ref_sun": ref_su[day],
                    "heat_sun": d["M"][sl].mean(0)[day],
                    "u_shade": thermal.utci(t, rh, wind, shade[day]), "u_cap": thermal.utci(t, rh, wind, cap[day]),
                    "u_ref": thermal.utci(t, rh, wind, ref_sh[day]),
                    "mu0": np.broadcast_to(mu0, day.shape)[day], "kt": kt[day],
                    "land": (d["lsm"] > 0.5)[day].astype(float), "test": np.full(day.sum(), case in CASES, float)}
            for k, v in vals.items():
                out[k].append(np.asarray(v, dtype=np.float64).ravel())
    return {k: np.concatenate(v) for k, v in out.items()}


def bm(e) -> str:
    return f"{np.nanmean(e):+.2f}/{np.sqrt(np.nanmean(e ** 2)):.2f}"


def report(r: dict) -> None:
    r = {k: v[r["mu0"] > 0.3] for k, v in r.items()}            # daytime, as in validate_era5heat
    bind = r["sun_corr"] < r["shade"]
    for name, sel in (("daytime, all", np.ones_like(bind)), ("daytime, land", r["land"] > 0.5),
                      ("clear (kt>0.6)", r["kt"] > 0.6), ("cloudy (kt<0.4)", r["kt"] < 0.4),
                      ("where the cap binds", bind), ("cap binds, land", bind & (r["land"] > 0.5))):
        for part, m in (("test", sel & (r["test"] > 0)), ("train", sel & (r["test"] == 0))):
            if not m.any():
                continue
            g = {k: v[m] for k, v in r.items()}
            print(f"{name:20} {part:5} n={m.sum():7}  shade Tmrt raw {bm(g['shade'] - g['ref_shade'])}  "
                  f"capped {bm(g['shade_cap'] - g['ref_shade'])}  with ERA5 beam {bm(g['shade_fdir'] - g['ref_shade'])}  "
                  f"| shade UTCI raw {bm(g['u_shade'] - g['u_ref'])} capped {bm(g['u_cap'] - g['u_ref'])}  "
                  f"| ref sun - ERA5-HEAT {bm(g['ref_sun'] - g['heat_sun'])}  sun-shade gap ref {np.mean(g['ref_sun'] - g['ref_shade']):.2f} "
                  f"ours {np.mean(g['sun_corr'] - g['shade_cap']):.2f}")


def fit(root: str) -> None:
    from era5heat_cases import TRAIN_CASES
    from fit_utci_correction import tmrt_table
    for window in (3, 6):
        r = collect(root, window, TRAIN_CASES)
        cm, ck, tab, n = tmrt_table(r["mu0"], r["kt"], r["shade"] - r["ref_shade"])
        print(f"    {window}: (  # n per row: " + ", ".join(str(int(x)) for x in n.sum(1)))
        for row in tab:
            print("        (" + ", ".join(f"{v:+.2f}" for v in row) + "),")
        print("    ),")


if __name__ == "__main__":
    if "--fit" in sys.argv:
        fit(sys.argv[1])
    else:
        print("== uncorrected shade, 3 h windows =="); report(collect(sys.argv[1], 3))
        if uc.SHADE_TABLES:
            for w in (3, 6):
                print(f"== shade with SHADE_TABLES, {w} h windows ==")
                report(collect(sys.argv[1], w, correct_shade=True))
