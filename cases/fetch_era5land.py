"""Download ERA5-Land monthly means for Java (Copernicus C3S, dataset reanalysis-era5-land-monthly-means).

Used ONLY as the reference for checking the SEAS5 hindcast (1993 to 2016) for solar radiation and evaporation; the climate map does
not show it. ERA5-Land is a model reanalysis on a 0.1 degree grid, land only, so a skill score against it measures agreement with
the reanalysis, not with measurements. Variables: surface solar radiation downwards and total evaporation. Files go to --out, never
overwritten, one request at a time:  era5land_YYYY-YYYY.nc

    python fetch_era5land.py --out ../../zom-eval/data/era5land --first 1993 --last 2016
"""
from __future__ import annotations

import argparse
from pathlib import Path

DATASET = "reanalysis-era5-land-monthly-means"
VARIABLES = ["surface_solar_radiation_downwards", "total_evaporation"]
AREA = [-5.0, 104.0, -10.0, 117.0]       # north, west, south, east: covers the Java window with a margin
FIRST_YEAR = 1993


def chunks(first: int, last_year: int, size: int = 5):
    y = first
    while y <= last_year:
        yield list(range(y, min(y + size, last_year + 1)))
        y += size


def build_request(years: list[int], last: tuple[int, int] | None = None) -> dict:
    """`last` (year, month) trims the final months that are not published yet."""
    months = [f"{m:02d}" for m in range(1, 13)]
    if last and years[-1] == last[0]:
        months = months[:last[1]] if years == [last[0]] else months
    return {"product_type": ["monthly_averaged_reanalysis"], "variable": VARIABLES, "year": [str(y) for y in years], "month": months,
            "time": ["00:00"], "area": list(AREA), "data_format": "netcdf", "download_format": "unarchived"}


def fetch(out: Path, years: list[int], client=None) -> Path:
    out.mkdir(parents=True, exist_ok=True)
    path = out / f"era5land_{years[0]}-{years[-1]}.nc"
    if path.exists():
        return path
    if client is None:
        import cdsapi
        client = cdsapi.Client()
    client.retrieve(DATASET, build_request(years), str(path) + ".part")
    Path(str(path) + ".part").rename(path)
    return path


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", required=True)
    ap.add_argument("--first", type=int, default=FIRST_YEAR)
    ap.add_argument("--last", type=int, required=True, help="last year")
    a = ap.parse_args(argv)
    for ys in chunks(a.first, a.last, size=24):
        print(ys[0], ys[-1], fetch(Path(a.out), ys), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
