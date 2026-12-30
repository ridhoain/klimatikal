"""Where the corrected sun Tmrt falls below the shade Tmrt, score sun UTCI (raw, v1.1, floored at
shade) against ERA5-HEAT and compare our shade Tmrt with ERA5-HEAT's sun Tmrt.

Usage: python sun_shade_check.py <data dir>   (as written by fetch_era5heat.py)
"""
import datetime as dt, os, sys
import numpy as np
V = os.path.dirname(os.path.abspath(__file__)); DATA = sys.argv[1]
sys.path.insert(0, V); sys.path.insert(0, os.path.dirname(V))
import thermal, utci_correction as uc
import validate_era5heat as ve
from era5heat_cases import CASES, ALL_CASES
W = 3
rows = {"test": [], "train": []}
for case in sorted(os.listdir(DATA)):
    if case not in ALL_CASES: continue
    d = ve.load_case(os.path.join(DATA, case))
    date = np.datetime64(ALL_CASES[case]["date"])
    times = [dt.datetime.fromisoformat(str(t.astype("datetime64[s]"))).replace(tzinfo=dt.timezone.utc) for t in d["times"]]
    lat2, lon2 = d["lat"][:, None], d["lon"][None, :]
    land = d["lsm"] > 0.5
    for i, t64 in enumerate(d["times"]):
        if i < W - 1 or t64.astype("datetime64[D]") != date: continue
        sl = slice(i - W + 1, i + 1)
        fl = {k: d["A"][k][sl].sum(0) / (3600.0 * W) for k in ("ssrd", "ssr", "strd", "str")}
        start, end = times[i] - dt.timedelta(hours=W), times[i]
        mu0 = thermal.window_mean_mu0(lat2, lon2, start, end)
        i0 = thermal.SOLAR_CONSTANT * thermal.earth_sun_factor(start + (end - start) / 2)
        args = (fl["ssrd"], fl["ssr"], fl["strd"], fl["str"], mu0, i0)
        sun = thermal.mean_radiant_temperature(*args, sun=True)
        shade = thermal.mean_radiant_temperature(*args, sun=False)
        kt = thermal.clearness_index(fl["ssrd"], mu0, i0)
        corr = sun + uc.tmrt_sun_delta(mu0, kt, W)
        bind = (corr < shade) & np.broadcast_to(mu0 > 0.05, corr.shape)
        if not bind.any(): continue
        floor = np.maximum(corr, shade)
        t, td = d["T"][i], d["TD"][i]
        rh = thermal.relative_humidity(t, td); wind = np.hypot(d["U10"][i], d["V10"][i])
        ref_u = d["U"][sl].mean(0); ref_m = d["M"][sl].mean(0)
        b = bind
        u_c = thermal.utci(t[b], rh[b], wind[b], corr[b]); u_f = thermal.utci(t[b], rh[b], wind[b], floor[b])
        u_r = thermal.utci(t[b], rh[b], wind[b], sun[b])
        rows["test" if case in CASES else "train"].append(np.stack([
            u_r - ref_u[b], u_c - ref_u[b], u_f - ref_u[b],
            sun[b] - ref_m[b], corr[b] - ref_m[b], floor[b] - ref_m[b],
            shade[b] - ref_m[b], land[b].astype(float), np.broadcast_to(kt, corr.shape)[b],
            np.broadcast_to(mu0, corr.shape)[b]], 1))
def show(name, a):
    if not len(a): print(name, "none"); return
    a = np.concatenate(a)
    for lab, m in (("all", np.ones(len(a), bool)), ("land", a[:, 7] > 0.5)):
        x = a[m]
        if not len(x): continue
        def bm(c, x=x): return f"{np.mean(x[:, c]):+.2f}/{np.sqrt(np.mean(x[:, c]**2)):.2f}"
        print(f"{name:5} {lab:4} n={len(x):6}  UTCI raw {bm(0)}  v1.1 {bm(1)}  floored {bm(2)}   "
              f"Tmrt raw {bm(3)}  v1.1 {bm(4)}  floored {bm(5)}  | our shade - ERA5 sun Tmrt: {bm(6)}, "
              f"share shade>ERA5sun {np.mean(x[:,6]>0)*100:.0f}%  kt med {np.median(x[:,8]):.2f} mu0 med {np.median(x[:,9]):.2f}")
print("bias/RMSE vs ERA5-HEAT, cells and steps where corrected sun Tmrt < shade Tmrt")
show("test", rows["test"]); show("train", rows["train"])
