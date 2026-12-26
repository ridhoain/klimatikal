"""Download ECMWF SEAS5 monthly rainfall (Copernicus C3S, dataset seasonal-monthly-single-levels, system 51) for Java.

Needs a CDS account whose licence for this dataset has been accepted on the CDS website (the API refuses otherwise)
and credentials in ~/.cdsapirc. Nothing here is run by tests; request building is tested offline.

  hindcast : start months 1993-2016 (24 years, 25 members), the reference climate and the verification set
  forecast : the latest start month (51 members)
Files go to --out as NetCDF, one per start month, never overwritten.
"""

from __future__ import annotations

import argparse
from pathlib import Path

DATASET = "seasonal-monthly-single-levels"
SYSTEM = "51"                           # SEAS5 as published by C3S
AREA = [-4.0, 104.0, -10.0, 117.0]      # north, west, south, east: a little wider than Java
HINDCAST_YEARS = list(range(1993, 2017))
LEADS = ["1", "2", "3", "4", "5", "6"]
# rain, evaporation (for the rain-minus-evaporation water-balance proxy; SEAS5 has no soil moisture) and sunlight at the surface
VARIABLES = ["total_precipitation", "evaporation", "surface_solar_radiation_downwards"]


def build_request(years: list[int], months: list[int] | int, area=AREA, variables=None) -> dict:
    months = [months] if isinstance(months, int) else months
    return {
        "originating_centre": "ecmwf",
        "system": SYSTEM,
        "variable": list(variables or VARIABLES),
        "product_type": ["monthly_mean"],
        "year": [str(y) for y in years],
        "month": [f"{m:02d}" for m in months],
        "leadtime_month": LEADS,
        "area": list(area),
        "data_format": "netcdf",
    }


def target(out: Path, kind: str, months: list[int] | int, years: list[int]) -> Path:
    months = [months] if isinstance(months, int) else months
    tag = f"m{months[0]:02d}" if len(months) == 1 else f"m{months[0]:02d}-{months[-1]:02d}"
    return out / f"seas5_{kind}_3var_{tag}_{years[0]}-{years[-1]}.nc"


def fetch(out: Path, kind: str, months: list[int] | int, years: list[int], client=None) -> Path:
    out.mkdir(parents=True, exist_ok=True)
    path = target(out, kind, months, years)
    if path.exists():
        return path
    if client is None:
        import cdsapi
        client = cdsapi.Client()
    client.retrieve(DATASET, build_request(years, months), str(path) + ".part")
    Path(str(path) + ".part").rename(path)
    return path


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", required=True)
    ap.add_argument("--months", default="1-12", help="hindcast start months in ONE request, e.g. 12 or 1-12 (the CDS queues one request per dataset)")
    ap.add_argument("--forecast", help="YYYY-MM of one forecast start to fetch (a second request, after the hindcast)")
    ap.add_argument("--skip-hindcast", action="store_true")
    a = ap.parse_args(argv)
    out = Path(a.out)
    lo, _, hi = a.months.partition("-")
    months = list(range(int(lo), int(hi or lo) + 1))
    if not a.skip_hindcast:
        print("hindcast", months, fetch(out, "hindcast", months, HINDCAST_YEARS), flush=True)
    if a.forecast:
        y, m = (int(x) for x in a.forecast.split("-"))
        print("forecast", a.forecast, fetch(out, "forecast", m, [y]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
