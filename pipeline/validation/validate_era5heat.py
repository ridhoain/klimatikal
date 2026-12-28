"""Compare thermal.py UTCI (sun) with ERA5-HEAT, for the cases in era5heat_cases.py.

Usage: python validate_era5heat.py <data dir> [case ...] [--json out.json]
       (<data dir>/<case>/in and /heat as written by fetch_era5heat.py; no case = every case on disk)

The inputs are the ERA5 fields behind ERA5-HEAT, so this tests only the radiant temperature (Tmrt) and
UTCI step of the pipeline, not the IFS forecast. Steps are built as the pipeline builds them: instants
at the step end, radiation as the mean flux over the 3 h before it, the direct beam from the Erbs split.
The reference is the mean of the three hourly ERA5-HEAT values in the window. For each case the same is
also done with ERA5's own direct beam (fdir), which the open IFS data lacks, to separate the Erbs part.

Hours are grouped by daytime (window-mean cos zenith above 0.3) and night (cos zenith 0), by local solar
hour of the window midpoint, by ERA5 total cloud cover over the window (clear below 0.3, cloudy above 0.7,
daytime only) and by land (ERA5 land-sea mask above 0.5) and sea.
"""
from __future__ import annotations

import datetime as dt
import glob
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import thermal  # noqa: E402
from era5heat_cases import ALL_CASES, CASES  # noqa: E402

WINDOW_H = 3
DAY_MU0 = 0.3


def stats(err) -> dict | None:
    """Bias, RMSE, MAE, p95 of |error| and the share within 1 and 2 degrees, NaN ignored."""
    e = np.asarray(err, dtype=np.float64).ravel()
    e = e[np.isfinite(e)]
    if e.size == 0:
        return None
    a = np.abs(e)
    return {"n": int(e.size), "bias": float(e.mean()), "rmse": float(np.sqrt((e ** 2).mean())),
            "mae": float(a.mean()), "p95": float(np.percentile(a, 95)),
            "within1": float((a <= 1).mean()), "within2": float((a <= 2).mean())}


def fmt(name: str, s: dict | None) -> str:
    if s is None:
        return f"  {name:36s} (no data)"
    return (f"  {name:36s} n={s['n']:7d} bias={s['bias']:+.2f} rmse={s['rmse']:.2f} mae={s['mae']:.2f} "
            f"p95={s['p95']:.2f} within1={100 * s['within1']:.0f}% within2={100 * s['within2']:.0f}%")


def local_hour_bins(utc_hours, lon) -> np.ndarray:
    """Local solar hour (0-24) for UTC hour(s) and longitude(s), broadcast together."""
    return (np.asarray(utc_hours, dtype=np.float64) + np.asarray(lon, dtype=np.float64) / 15.0) % 24.0


def k2c(a):
    return a - 273.15 if np.nanmean(a) > 150 else a


def load_case(root: str):
    import xarray as xr

    def cat(pattern, tdim):
        files = sorted(glob.glob(os.path.join(root, pattern)))
        if not files:
            raise SystemExit(f"nothing matches {root}/{pattern}")
        return xr.concat([xr.open_dataset(f) for f in files], dim=tdim).sortby(tdim)
    acc = cat("in/*accum*.nc", "valid_time")
    ins = cat("in/*instant*.nc", "valid_time")
    heat_u = cat("heat/*utci*.nc", "time")
    heat_m = cat("heat/*mrt*.nc", "time")
    times = acc.valid_time.values
    lat, lon = acc.latitude.values, acc.longitude.values
    pick = dict(time=times, lat=lat, lon=lon)
    U = k2c(heat_u.utci.sel(**{k: v for k, v in pick.items()}, method="nearest").values)
    M = k2c(heat_m.mrt.sel(**{k: v for k, v in pick.items()}, method="nearest").values)
    # .sel with method on time could pick a neighbour hour; make sure every hour is really there
    got = heat_u.time.sel(time=times, method="nearest").values
    if not np.array_equal(got.astype("datetime64[h]"), times.astype("datetime64[h]")):
        raise SystemExit(f"{root}: ERA5-HEAT hours do not match the ERA5 hours")
    lsm = ins.lsm.values[0] if "lsm" in ins else None
    return dict(times=times, lat=lat, lon=lon, U=U, M=M,
                A={k: acc[k].values for k in ("ssrd", "ssr", "strd", "str", "fdir", "ssrdc")},
                T=k2c(ins.t2m.values), TD=k2c(ins.d2m.values), U10=ins.u10.values, V10=ins.v10.values,
                tcc=ins.tcc.values, lsm=lsm)


def run_case(case: str, root: str, tmrt_delta=None) -> dict:
    """Per-cell errors for every step of the case day. `tmrt_delta(mu0, kt)`, if given, is added to the
    sun Tmrt (utci_correction.tmrt_sun_delta) before UTCI is computed."""
    d = load_case(root)
    date = np.datetime64(ALL_CASES[case]["date"])
    times = [dt.datetime.fromisoformat(str(t.astype("datetime64[s]"))).replace(tzinfo=dt.timezone.utc) for t in d["times"]]
    lat2, lon2 = d["lat"][:, None], d["lon"][None, :]
    steps = [i for i, t in enumerate(d["times"]) if i >= WINDOW_H - 1 and t.astype("datetime64[D]") == date]
    out = {k: [] for k in ("err", "err_fdir", "err_tmrt", "mu0", "kt", "lhour", "tcc", "land", "ref")}
    for i in steps:
        sl = slice(i - WINDOW_H + 1, i + 1)
        flux = {k: d["A"][k][sl].sum(0) / (3600.0 * WINDOW_H) for k in ("ssrd", "ssr", "strd", "str", "fdir")}
        start, end = times[i] - dt.timedelta(hours=WINDOW_H), times[i]
        t, td = d["T"][i], d["TD"][i]
        rh = thermal.relative_humidity(t, td)
        wind = np.hypot(d["U10"][i], d["V10"][i])
        mu0 = thermal.window_mean_mu0(lat2, lon2, start, end)
        i0 = thermal.SOLAR_CONSTANT * thermal.earth_sun_factor(start + (end - start) / 2)
        args = (flux["ssrd"], flux["ssr"], flux["strd"], flux["str"], mu0, i0)
        tm = thermal.mean_radiant_temperature(*args, sun=True)
        kt = thermal.clearness_index(flux["ssrd"], mu0, i0)
        if tmrt_delta is not None:
            tm = tm + tmrt_delta(mu0, kt, WINDOW_H)
        tm_f = thermal.mean_radiant_temperature(*args, sun=True, direct_horizontal=flux["fdir"])
        ref_u = d["U"][sl].mean(0)
        ref_m = d["M"][sl].mean(0)
        out["err"].append(thermal.utci(t, rh, wind, tm) - ref_u)
        out["err_fdir"].append(thermal.utci(t, rh, wind, tm_f) - ref_u)
        out["err_tmrt"].append(tm - ref_m)
        out["ref"].append(ref_u)
        out["mu0"].append(np.broadcast_to(mu0, t.shape))
        out["kt"].append(np.broadcast_to(kt, t.shape))
        mid_h = (end - dt.timedelta(hours=WINDOW_H / 2))
        out["lhour"].append(np.broadcast_to(local_hour_bins(mid_h.hour + mid_h.minute / 60, lon2), t.shape))
        out["tcc"].append(d["tcc"][sl].mean(0))
        land = d["lsm"] > 0.5 if d["lsm"] is not None else np.ones(t.shape, bool)
        out["land"].append(land)
    return {k: np.stack(v) for k, v in out.items()}


def tables(r: dict) -> dict:
    day = r["mu0"] > DAY_MU0
    night = r["mu0"] <= 0.0
    res = {
        "all": stats(r["err"]),
        "day": stats(r["err"][day]),
        "night": stats(r["err"][night]),
        "day_fdir": stats(r["err_fdir"][day]),
        "day_tmrt": stats(r["err_tmrt"][day]),
        "day_clear": stats(r["err"][day & (r["tcc"] < 0.3)]),
        "day_partly": stats(r["err"][day & (r["tcc"] >= 0.3) & (r["tcc"] <= 0.7)]),
        "day_cloudy": stats(r["err"][day & (r["tcc"] > 0.7)]),
        "day_land": stats(r["err"][day & r["land"]]),
        "day_sea": stats(r["err"][day & ~r["land"]]),
        "day_land_fdir": stats(r["err_fdir"][day & r["land"]]),
        "day_land_tmrt": stats(r["err_tmrt"][day & r["land"]]),
        "day_clear_land": stats(r["err"][day & (r["tcc"] < 0.3) & r["land"]]),
        "day_mean_ref_utci": float(np.nanmean(r["ref"][day])) if day.any() else None,
        "day_share_clear": float((r["tcc"][day] < 0.3).mean()) if day.any() else None,
        "by_local_hour": {},
        "by_local_hour_land": {},
    }
    for h0 in range(0, 24, 3):
        m = (r["lhour"] >= h0) & (r["lhour"] < h0 + 3)
        res["by_local_hour"][f"{h0:02d}-{h0 + 3:02d}"] = stats(r["err"][m])
        res["by_local_hour_land"][f"{h0:02d}-{h0 + 3:02d}"] = stats(r["err"][m & r["land"]])
    return res


def main(argv):
    data = argv[1]
    names = [a for a in argv[2:] if not a.startswith("--") and not a.endswith(".json")]
    cases = names or [c for c in CASES if os.path.isdir(os.path.join(data, c, "heat"))]
    results, pooled = {}, None
    delta = None
    if "--corrected" in argv:
        import utci_correction
        delta = utci_correction.tmrt_sun_delta
    for c in cases:
        r = run_case(c, os.path.join(data, c), delta)
        results[c] = tables(r)
        flat = {k: v.ravel() for k, v in r.items()}
        pooled = flat if pooled is None else {k: np.concatenate([pooled[k], flat[k]]) for k in flat}
    results["pooled"] = tables(pooled)
    for c, t in results.items():
        print(f"\n== {c}" + (f" (mean daytime ERA5-HEAT UTCI {t['day_mean_ref_utci']:.1f} degC, "
                               f"clear share {100 * t['day_share_clear']:.0f}%)" if t["day_mean_ref_utci"] is not None else ""))
        for k in ("all", "day", "night", "day_fdir", "day_tmrt", "day_clear", "day_partly", "day_cloudy",
                  "day_land", "day_sea", "day_land_fdir", "day_land_tmrt", "day_clear_land"):
            print(fmt(k, t[k]))
        for h, s in t["by_local_hour"].items():
            print(fmt(f"local {h} h", s))
        for h, s in t["by_local_hour_land"].items():
            print(fmt(f"land, local {h} h", s))
    if "--json" in argv:
        with open(argv[argv.index("--json") + 1], "w") as f:
            json.dump(results, f, indent=1)


if __name__ == "__main__":
    main(sys.argv)
