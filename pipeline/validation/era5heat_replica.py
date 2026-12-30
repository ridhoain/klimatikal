"""Rebuild ERA5-HEAT's radiant temperature from ERA5, and the same without the direct beam (shade).

Follows Di Napoli, Hogan and Pappenberger (2020), doi:10.1007/s00484-020-01900-5, the method behind
ERA5-HEAT: hourly mean fluxes; diffuse = ssrd - fdir; reflected = ssrd - ssr; long-wave up =
strd - str; the direct beam on a plane facing the sun I* = fdir / cos_bar, where cos_bar is the mean
cosine of the solar zenith angle over the sunlit part of the hour (their eq. 12, after Hogan and
Hirahara 2016); f_p from the elevation 90 - acos(cos_bar) (eq. 15, 16); MRT from their eq. 14 with
f_a = 0.5. Shade is eq. 14 without the f_p I* term, which the paper names as an option.

The sun version is checked against the published ERA5-HEAT MRT (it should match closely); if it does,
the shade version is an ERA5-HEAT-style shade reference, built by the same method from the same data.
It is a model value, not a measurement, like ERA5-HEAT itself.

Usage: python era5heat_replica.py <data dir> [case ...]     (as written by fetch_era5heat.py)
"""
from __future__ import annotations

import datetime as dt
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import thermal  # noqa: E402


def _decl_eot(when: dt.datetime) -> tuple[float, float]:
    """Solar declination (rad) and equation of time (minutes), as thermal.cos_zenith computes them."""
    doy = when.timetuple().tm_yday
    g = 2.0 * np.pi / 365.0 * (doy - 1 + (when.hour + when.minute / 60.0 - 12) / 24.0)
    decl = (0.006918 - 0.399912 * np.cos(g) + 0.070257 * np.sin(g)
            - 0.006758 * np.cos(2 * g) + 0.000907 * np.sin(2 * g)
            - 0.002697 * np.cos(3 * g) + 0.00148 * np.sin(3 * g))
    eot = 229.18 * (0.000075 + 0.001868 * np.cos(g) - 0.032077 * np.sin(g)
                    - 0.014615 * np.cos(2 * g) - 0.040849 * np.sin(2 * g))
    return decl, eot


def sunlit_mean_cos(lat_deg, lon_deg, start: dt.datetime, end: dt.datetime) -> np.ndarray:
    """Mean cos(zenith) over the part of [start, end] when the sun is up; 0 if it never is."""
    decl, eot = _decl_eot(start + (end - start) / 2)
    lat = np.deg2rad(np.asarray(lat_deg, dtype=np.float64))
    lon = np.asarray(lon_deg, dtype=np.float64)

    def hour_angle(t):
        utc_h = t.hour + t.minute / 60.0 + t.second / 3600.0
        h = 15.0 * (utc_h + eot / 60.0 + lon / 15.0 - 12.0)
        return np.deg2rad((h + 180.0) % 360.0 - 180.0)
    h1 = hour_angle(start)
    h2 = h1 + np.deg2rad(15.0 * (end - start).total_seconds() / 3600.0)
    h0 = np.arccos(np.clip(-np.tan(decl) * np.tan(lat), -1.0, 1.0))      # sunset hour angle
    best_lo = np.zeros(np.broadcast(h1, h0).shape)
    best_hi = np.zeros_like(best_lo)
    for shift in (0.0, -2 * np.pi):                                       # interval crossing midnight
        lo = np.maximum(h1 + shift, -h0)
        hi = np.minimum(h2 + shift, h0)
        take = (hi - lo) > (best_hi - best_lo)
        best_lo, best_hi = np.where(take, lo, best_lo), np.where(take, hi, best_hi)
    span = best_hi - best_lo
    with np.errstate(invalid="ignore", divide="ignore"):
        c = np.sin(decl) * np.sin(lat) + np.cos(decl) * np.cos(lat) * (np.sin(best_hi) - np.sin(best_lo)) / span
    return np.where(span > 1e-9, np.maximum(c, 0.0), 0.0)


def replica_tmrt(ssrd, ssr, strd, str_, fdir, cos_bar, sun: bool) -> np.ndarray:
    """MRT in degC by Di Napoli et al. (2020) eq. 14; `sun` False leaves out the direct beam."""
    ssrd = np.maximum(ssrd, 0.0)
    fdir = np.clip(fdir, 0.0, ssrd)
    diffuse = ssrd - fdir
    reflected = np.maximum(ssrd - ssr, 0.0)
    lw = 0.5 * np.maximum(strd, 0.0) + 0.5 * np.maximum(strd - str_, 0.0)
    sw = 0.5 * diffuse + 0.5 * reflected
    if sun:
        up = cos_bar > 0.0
        istar = np.where(up, fdir / np.where(up, cos_bar, 1.0), 0.0)
        gamma = 90.0 - np.rad2deg(np.arccos(np.clip(cos_bar, 0.0, 1.0)))
        sw = sw + np.where(up, thermal.projected_area_factor(gamma), 0.0) * istar
    absorbed = lw + (thermal.ALPHA_IRR / thermal.EPS_P) * sw
    return np.power(absorbed / thermal.SIGMA, 0.25) - 273.15


def hourly(d: dict, i: int, times: list, lat2, lon2) -> dict:
    """Hourly replica sun and shade MRT for the hour ending at times[i]."""
    f = {k: d["A"][k][i] / 3600.0 for k in ("ssrd", "ssr", "strd", "str", "fdir")}
    cb = sunlit_mean_cos(lat2, lon2, times[i] - dt.timedelta(hours=1), times[i])
    args = (f["ssrd"], f["ssr"], f["strd"], f["str"], f["fdir"], cb)
    return {"sun": replica_tmrt(*args, sun=True), "shade": replica_tmrt(*args, sun=False), "cos": cb}


def main(argv):
    import validate_era5heat as ve
    from era5heat_cases import ALL_CASES
    root = argv[0]
    cases = argv[1:] or sorted(c for c in os.listdir(root) if c in ALL_CASES)
    errs = {"day": [], "night": [], "day_land": []}
    for case in cases:
        d = ve.load_case(os.path.join(root, case))
        date = np.datetime64(ALL_CASES[case]["date"])
        times = [dt.datetime.fromisoformat(str(t.astype("datetime64[s]"))).replace(tzinfo=dt.timezone.utc)
                 for t in d["times"]]
        lat2, lon2 = d["lat"][:, None], d["lon"][None, :]
        land = d["lsm"] > 0.5
        e_c = []
        for i, t in enumerate(d["times"]):
            if t.astype("datetime64[D]") != date:
                continue
            r = hourly(d, i, times, lat2, lon2)
            e = r["sun"] - d["M"][i]
            day = np.broadcast_to(r["cos"] > 0.3, e.shape)
            night = np.broadcast_to(r["cos"] <= 0.0, e.shape)
            errs["day"].append(e[day]); errs["night"].append(e[night]); errs["day_land"].append(e[day & land])
            e_c.append(e[day])
        e_c = np.concatenate(e_c)
        print(f"{case:26} daytime sun MRT replica - ERA5-HEAT: bias {np.nanmean(e_c):+.3f} K, "
              f"RMSE {np.sqrt(np.nanmean(e_c**2)):.3f}, p99 |err| {np.nanpercentile(abs(e_c), 99):.2f}")
    for k, v in errs.items():
        v = np.concatenate(v)
        print(f"ALL {k:9} n={v.size:8} bias {np.nanmean(v):+.3f} K  RMSE {np.sqrt(np.nanmean(v**2)):.3f}  "
              f"within 0.5 K {np.nanmean(abs(v) < 0.5) * 100:.1f}%")


if __name__ == "__main__":
    main(sys.argv[1:])
