"""ERA5 inputs for a validation case from Google's public ARCO-ERA5 copy, instead of the CDS queue.

ARCO-ERA5 (gs://gcp-public-data-arco-era5, Copernicus licence, same data as the CDS, ERA5T for the
latest months) stores one global hour per chunk, so a case is 48 hours x 12 variables of about 3 MB.
Writes `in/arco_<date>_accum.nc` and `in/arco_<date>_instant.nc` with the CDS short names and
layout that `validate_era5heat.load_case` reads. Accumulations are per hour ending at the valid time,
as on the CDS (checked against a CDS download of 2026-01-20: identical to float precision).

Usage: python -I fetch_arco.py <case|all> <data dir>
Needs numcodecs (Blosc) besides numpy and xarray.
"""
from __future__ import annotations

import datetime as dt
import os
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from era5heat_cases import ALL_CASES, CASES, TRAIN_CASES  # noqa: E402

STORE = "https://storage.googleapis.com/gcp-public-data-arco-era5/ar/full_37-1h-0p25deg-chunk-1.zarr-v3"
T0 = dt.datetime(1900, 1, 1)  # the array starts in 1900 (empty until 1940)
NLAT, NLON = 721, 1440
TIME_CHUNK = 67706
ACCUM = {"ssrd": "surface_solar_radiation_downwards", "ssr": "surface_net_solar_radiation",
         "strd": "surface_thermal_radiation_downwards", "str": "surface_net_thermal_radiation",
         "fdir": "total_sky_direct_solar_radiation_at_surface",
         "ssrdc": "surface_solar_radiation_downward_clear_sky"}
INSTANT = {"t2m": "2m_temperature", "d2m": "2m_dewpoint_temperature", "u10": "10m_u_component_of_wind",
           "v10": "10m_v_component_of_wind", "tcc": "total_cloud_cover", "lsm": "land_sea_mask"}


def _get(url: str, tries: int = 4) -> bytes:
    for k in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=120) as r:
                return r.read()
        except OSError:
            if k == tries - 1:
                raise
    raise RuntimeError("unreachable")


def _decode(raw: bytes, dtype: str, shape) -> np.ndarray:
    from numcodecs import Blosc
    return np.frombuffer(Blosc().decode(raw), dtype=dtype).reshape(shape)


def hour_index(t: dt.datetime) -> int:
    return int((t - T0).total_seconds() // 3600)


def check_time_axis(i: int, t: dt.datetime) -> None:
    """The store's own time axis must say hour i is t (guards the index arithmetic)."""
    c = i // TIME_CHUNK
    hours = _decode(_get(f"{STORE}/time/{c}"), "<i8", (-1,))
    got = dt.datetime(1900, 1, 1) + dt.timedelta(hours=int(hours[i - c * TIME_CHUNK]))
    if got != t:
        raise SystemExit(f"ARCO time axis: index {i} is {got}, expected {t}")


def crop_index(area):
    n, w, s, e = area
    lat = 90.0 - 0.25 * np.arange(NLAT)
    lon = 0.25 * np.arange(NLON)
    jy = np.where((lat <= n + 1e-6) & (lat >= s - 1e-6))[0]
    jx = np.where((lon >= w - 1e-6) & (lon <= e + 1e-6))[0]
    return lat[jy], lon[jx], slice(jy[0], jy[-1] + 1), slice(jx[0], jx[-1] + 1)


def fetch(case: str, out: str) -> None:
    import xarray as xr
    c = ALL_CASES[case]
    day = dt.datetime.fromisoformat(c["date"])
    times = [day - dt.timedelta(days=1) + dt.timedelta(hours=h) for h in range(48)]
    dest = os.path.join(out, case, "in")
    os.makedirs(dest, exist_ok=True)
    tag = c["date"]
    paths = {k: os.path.join(dest, f"arco_{tag}_{k}.nc") for k in ("accum", "instant")}
    if all(os.path.exists(p) for p in paths.values()):
        print(case, "ARCO inputs already there")
        return
    check_time_axis(hour_index(times[0]), times[0])
    check_time_axis(hour_index(times[-1]), times[-1])
    lat, lon, sy, sx = crop_index(c["area"])

    def one(job):
        name, t = job
        a = _decode(_get(f"{STORE}/{name}/{hour_index(t)}.0.0"), "<f4", (NLAT, NLON))
        return a[sy, sx].copy()

    for kind, table in (("accum", ACCUM), ("instant", INSTANT)):
        data = {}
        for short, name in table.items():
            with ThreadPoolExecutor(8) as ex:
                data[short] = np.stack(list(ex.map(one, [(name, t) for t in times])))
        coords = {"valid_time": np.array(times, dtype="datetime64[ns]"), "latitude": lat, "longitude": lon}
        ds = xr.Dataset({k: (("valid_time", "latitude", "longitude"), v) for k, v in data.items()}, coords=coords,
                        attrs={"source": "ARCO-ERA5 " + STORE, "licence": "Copernicus licence (ERA5)"})
        tmp = paths[kind] + ".part"
        ds.to_netcdf(tmp)
        os.replace(tmp, paths[kind])
    print(case, "ARCO inputs ok")


if __name__ == "__main__":
    which, out = sys.argv[1], sys.argv[2]
    for name in ({"all": list(CASES), "train": list(TRAIN_CASES)}.get(which, [which])):
        fetch(name, out)
