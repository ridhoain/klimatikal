"""Fetch ERA5 inputs and the ERA5-HEAT UTCI for one validation case (small netCDFs).

Needs a CDS account (~/.cdsapirc) with the ERA5 and ERA5-HEAT (derived-utci-historical) licences
accepted on the CDS website.

Usage: python fetch_era5heat.py <case id> <out dir> [era5|heat|era5,heat]   (case ids in era5heat_cases.py; "all" for the test days, "train" for the training days)

Writes <out dir>/<case>/in/*.nc (ERA5 single levels) and <out dir>/<case>/heat/*.nc (ERA5-HEAT),
unpacking the zip the CDS returns when a request holds several kinds of field. The day before is
included so the first steps of the day have a full 3 h window. ERA5 and ERA5-HEAT are separate CDS
queues, so running `era5` and `heat` as two processes halves the wait.
"""
from __future__ import annotations

import datetime as dt
import os
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from era5heat_cases import ALL_CASES, CASES, TRAIN_CASES  # noqa: E402

ERA5_VARS = [
    "2m_temperature", "2m_dewpoint_temperature", "10m_u_component_of_wind", "10m_v_component_of_wind",
    "surface_solar_radiation_downwards", "surface_net_solar_radiation",
    "surface_thermal_radiation_downwards", "surface_net_thermal_radiation",
    "total_sky_direct_solar_radiation_at_surface",
    # Only to sort hours into clear and cloudy, and land and sea; not used by the UTCI calculation.
    "total_cloud_cover", "surface_solar_radiation_downward_clear_sky", "land_sea_mask",
]


def request_for(date: str) -> dict:
    """One CDS selection for the day and the day before (all hours; only 21-23 UTC of the day before is used).
    The CDS queues few requests per user and dataset, so one request per case is much faster than two."""
    d = dt.date.fromisoformat(date)
    prev = d - dt.timedelta(days=1)
    if prev.month != d.month:
        raise ValueError(f"{date}: choose a day that is not the first of a month")
    return dict(year=f"{d.year}", month=f"{d.month:02d}", day=[f"{prev.day:02d}", f"{d.day:02d}"],
                time=[f"{h:02d}:00" for h in range(24)])


def have(folder: str, tag: str) -> bool:
    return os.path.isdir(folder) and any(tag in f for f in os.listdir(folder))


def unpack(path: str, dest: str) -> None:
    os.makedirs(dest, exist_ok=True)
    if zipfile.is_zipfile(path):
        with zipfile.ZipFile(path) as z:
            for name in z.namelist():
                base = os.path.basename(name)
                if not base.endswith(".nc"):
                    continue
                stem = os.path.splitext(os.path.basename(path))[0]
                with z.open(name) as src, open(os.path.join(dest, f"{stem}__{base}"), "wb") as out:
                    out.write(src.read())
        os.remove(path)
    else:
        os.replace(path, os.path.join(dest, os.path.basename(path)))


def fetch(case: str, out: str, parts=("era5", "heat")) -> None:
    import cdsapi
    spec = ALL_CASES[case]
    root = os.path.join(out, case)
    os.makedirs(root, exist_ok=True)
    c = cdsapi.Client(quiet=True)
    area = list(spec["area"])
    sel, tag = request_for(spec["date"]), spec["date"]
    if "era5" in parts and not have(os.path.join(root, "in"), tag):
        tmp = os.path.join(root, f"era5_{tag}.download")
        c.retrieve("reanalysis-era5-single-levels", dict(
            product_type="reanalysis", data_format="netcdf", download_format="unarchived", area=area,
            grid=[0.25, 0.25], variable=ERA5_VARS, **sel), tmp)
        unpack(tmp, os.path.join(root, "in"))
        print(case, "inputs ok", flush=True)
    if "heat" in parts and not have(os.path.join(root, "heat"), tag):
        for product in ("consolidated_dataset", "intermediate_dataset"):
            tmp = os.path.join(root, f"heat_{tag}_{product}.download")
            try:
                c.retrieve("derived-utci-historical", dict(
                    variable=["universal_thermal_climate_index", "mean_radiant_temperature"], version="1_1",
                    product_type=product, data_format="netcdf", download_format="unarchived", area=area, **sel), tmp)
            except Exception as e:  # noqa: BLE001 - a failed request moves on to the next product
                print(case, "heat failed", product, str(e)[:300], flush=True)
                continue
            unpack(tmp, os.path.join(root, "heat"))
            with open(os.path.join(root, "heat", f"product_{tag}.txt"), "w") as f:
                f.write(product + "\n")
            print(case, "heat ok", product, flush=True)
            break


if __name__ == "__main__":
    which, out = sys.argv[1], sys.argv[2]
    parts = tuple(sys.argv[3].split(",")) if len(sys.argv) > 3 else ("era5", "heat")
    for case in ({"all": list(CASES), "train": list(TRAIN_CASES)}.get(which, [which])):
        fetch(case, out, parts)
