# Climate map: how it is built

Status: preview, not linked from the site, `noindex`. Paths are from the repository root (`klimatikal/`) unless a
command says otherwise. Back to the [README](../README.md). Plans and status live outside this repo in
`docs/climate-map-plan.md`, `docs/seasonal-outlook-plan.md` and `docs/strategy.md`.

## What it is

`web/climate/` is a static page (MapLibre, no server, no inline scripts: the CSP forbids them). It shows how wet a month
was against the same calendar month of 1991 to 2020, for every CHIRPS v3 grid cell over Java (default) or for the 119
kabupaten and kota (switch). Everything on the page is **observed rainfall**. It is not a forecast, not a risk score and
not validated against stations. The banner says the seasonal forecast (ECMWF SEAS5) is coming; no forecast is drawn yet.

The page reads only static files, by default from `/data/climate/java-rain/v1/` (override with `?data=/path/`). That
folder is `web/data/climate/`, which is **gitignored**: the data is built locally and published separately. Merging the
page without publishing the data deploys a page with nothing on it.

## Data flow

```
CHIRPS v3 dekad NetCDF (CHC/UCSB)          boundaries (hand-downloaded, not in the repo)
        │                                   geoBoundaries ADM2 + OCHA COD-AB adm2/adm3
        ▼                                            │
 cases/run_case.py  ◄── cases/configs/*.yml          ▼
  (indicators.py)                     build_regions.py → cases/data/java-kabupaten.geojson (119, in repo)
        │                              build_kecamatan.py → zom-eval/data/java-kecamatan.geojson (2,150, not in repo)
        ▼
 runs/<case>/<timestamp>/   CSV + GeoJSON + manifest + QA flags + methods note
        │
        ├─ publish_regions.py ─► web/data/climate/java-rain/v1/        (districts)
        └─ publish_cells.py   ─► web/data/climate/java-rain/v1/cells/  (grid cells)
                 ├─ publish_cells.py kecamatan … ─► cells/cover_kec.json
                 └─ clip_cells.py …              ─► cells/shape.json
                                  │
                                  ▼
                        web/climate/ (index.html, climate.js, climate.css)
```

All arithmetic is in `cases/indicators.py` (numpy, versioned definitions, ETCCDI departures listed). The page and the
publishers only move numbers; `publish_*` read their output back and compare it with the CSVs (`verify`).

## Stages

| Stage | Script | In | Out |
|---|---|---|---|
| Boundaries, districts | `cases/build_regions.py` | geoBoundaries ADM2 GeoJSON, OCHA `idn_admin_boundaries.xlsx` | `cases/data/java-kabupaten.geojson` (119 features; stops if any name fails to match one to one) |
| Boundaries, kecamatan | `cases/build_kecamatan.py` | OCHA `idn_admin3.geojson`, the 119 districts | `zom-eval/data/java-kecamatan.geojson` (2,150) |
| Case run | `cases/run_case.py` | a config in `cases/configs/` | `runs/<id>/<UTC timestamp>/` |
| Publish districts | `cases/publish_regions.py` | run folder, district GeoJSON | manifest, boundaries, `months/`, `regions/` |
| Publish cells | `cases/publish_cells.py` | run folder, district GeoJSON | manifest, `cover.json`, `months/`, `series/` |
| Kecamatan per cell | `cases/publish_cells.py kecamatan` | published cells folder, kecamatan GeoJSON | `cover_kec.json` |
| Coast clip | `cases/clip_cells.py` | published cells folder, OCHA adm2 layer | `shape.json` |

Schemas: `klimatikal-climate-regions/1`, `klimatikal-climate-cells/1`, `klimatikal-climate-kec/1`,
`klimatikal-climate-shape/1`. Each publisher stamps its own version in the manifest (`publish_regions 2`,
`publish_cells 1`, `clip_cells 1`, `build_kecamatan 1`) together with the run id, so a file can be traced to its run.

## Rebuild, step by step

Run from the folder that holds both `klimatikal/` and `zom-eval/` (the configs name `zom-eval/data/...` files relative
to it). The Python environment is `.venv-chirps` (numpy, xarray, netCDF4, pyyaml, pytest, ruff); the dev container in
`.devcontainer/` has the same.

```bash
# 1. grid cells
.venv-chirps/bin/python klimatikal/cases/run_case.py klimatikal/cases/configs/java-grid.yml --root . --out runs
.venv-chirps/bin/python klimatikal/cases/publish_cells.py runs/java-grid/<run> klimatikal/cases/data/java-kabupaten.geojson klimatikal/web/data/climate/java-rain/v1/cells
.venv-chirps/bin/python klimatikal/cases/publish_cells.py kecamatan klimatikal/web/data/climate/java-rain/v1/cells zom-eval/data/java-kecamatan.geojson
.venv-chirps/bin/python klimatikal/cases/clip_cells.py klimatikal/web/data/climate/java-rain/v1/cells zom-eval/data/ocha-idn-adm/x/idn_admin2.geojson ID31,ID32,ID33,ID34,ID35,ID36

# 2. districts
.venv-chirps/bin/python klimatikal/cases/run_case.py klimatikal/cases/configs/java-kabupaten.yml --root . --out runs
.venv-chirps/bin/python klimatikal/cases/publish_regions.py runs/java-kabupaten/<run> klimatikal/cases/data/java-kabupaten.geojson klimatikal/web/data/climate/java-rain/v1
```

Preview locally by serving `klimatikal/web/` and opening `/climate/?data=/data/climate/java-rain/v1/`.

Tests: `cd klimatikal && ../.venv-chirps/bin/python -m pytest -q cases` (106 at the time of writing) and
`../.venv-chirps/bin/python -m ruff check cases`.

## Inputs and licences

| Input | Source | Licence / note |
|---|---|---|
| Rainfall | CHIRPS v3.0 dekad files, Climate Hazards Center, UC Santa Barbara; two files: 1991 to 2020 and Feb 2025 to Oct 2026 | CC BY 4.0 per the CHC pages, to confirm against the repository terms. **January 2021 to January 2025 dekads are not downloaded** (the CHC host did not answer on 23 December 2026), so those months show "no data" |
| District shapes | geoBoundaries gbOpen IDN ADM2 (BPS, WFP, OCHA ROAP), 2020 vintage | CC BY 3.0 IGO; attribution wording to confirm |
| Province and BPS code | OCHA COD-AB Indonesia, adm2 sheet | CC BY-IGO |
| Kecamatan shapes and land outline | OCHA COD-AB Indonesia adm3 and adm2 layers (HDX) | CC BY-IGO |
| Place names | Natural Earth cities, already bundled for the weather map (`web/geo/labels-cities.json`) | public domain |
| Map style and fonts | MapLibre, bundled Open Sans Semibold glyphs, `${origin}/geo/fonts/` | as the weather map |

## Method notes and limits (also shown on the page)

- Monthly total comes from dekads; a month with any missing dekad is left empty, never scaled up.
- Anomaly is the month minus the 1991 to 2020 mean of the same calendar month.
- "Wetter than N %" is `monthly_percentile_rank` (mid-rank among the baseline years of that calendar month). It needs at
  least 20 baseline years. 0 or 100 means outside all 30 baseline years; it is **not a return period**. Percentage
  anomalies are not shown because they blow up in dry months with small baselines.
- Grid cells keep their own CHIRPS value. District shares for a cell are an approximation from a 10 by 10 sample of
  points per cell, whole percent; kecamatan shares likewise. 524 of the 2,150 kecamatan are smaller than one cell.
- A district value is the mean of the cells whose centre falls inside it; 17 districts have two cells or fewer and are
  flagged. Edge cells are clipped to the land outline for display only; the value belongs to the whole cell.
- CHIRPS is a satellite and station blend. Not validated against rain-gauge stations. It is observed rainfall, kept
  apart from any forecast.
- Hazard is not exposure is not loss: nothing here estimates exposure or loss, and there is no composite score.

## The page

`web/climate/index.html`, `climate.css`, `climate.js` (one IIFE). Behaviour worth knowing:

- State lives in the URL hash: `m` month, `v=district`, `r` district code, `c` cell id (`lon_lat`, three decimals), `g=1` grid
  on, `l=0` place names off.
- Cells are one GeoJSON source coloured with feature state (`cls` 0 to 4 from the rank: at most 10, 25, between, at least 75,
  at least 90); districts the same way. Colours, dry to wet: `#8c510a #d8b365 #e6e6e6 #7fb6e0 #0a4a9e`, no data `#3b4256`.
- A fixed readout box (top right, bottom left with the side panel open) shows rain, usual, difference, "wetter than",
  pointer coordinates and district.
- Search runs over 119 districts, 2,149 kecamatan and the Natural Earth cities on Java; no third-party call.
- Downloads follow the view: this month for all cells or districts as CSV or GeoJSON, and a selected region's full series as
  CSV. Every file carries source, baseline and the rank definition.
- Language: Indonesian if the browser language is Indonesian, else English; there is no switch. The Indonesian text is a draft.

## Seasonal outlook (code only, nothing on the page)

Plan in `docs/seasonal-outlook-plan.md` (outside this repo). Direction: the Agriculture preset becomes a set of forecast
layers from ECMWF SEAS5 (Copernicus C3S, system 51): rainfall, a rain-minus-evaporation water-balance proxy, and solar
radiation. SEAS5 has **no soil moisture**, so the proxy must always be labelled as a proxy.

| Piece | File | State |
|---|---|---|
| Download hindcast (1993 to 2016, 25 members, 1°, leads 1 to 6) and forecast (51 members) | `cases/fetch_seas5.py` | written; one request per dataset can be queued at the CDS; needs `~/.cdsapirc` and the dataset licence accepted by the account owner |
| Reference for radiation and evaporation checks | `cases/fetch_era5land.py` | 1993 to 2016 file downloaded; used only for verification, never shown |
| Tercile edges, probabilities, RPS, RPSS, hit rate, correlation, box means | `cases/seasonal.py` | tested |
| Skill table per start month and lead | `cases/seasonal_skill.py` | December-only rainfall version run; **not yet generalised** to the three variables and all months |

First result (rainfall, December starts, 16 land boxes, 24 years): only lead 1 beats "one third each" (RPSS 0.11, range
−0.06 to 0.28); leads 2 to 6 are about zero. So no outlook layer goes on the page before its hindcast skill is reported.
Units to remember: SEAS5 rain arrives as a rate in m/s (converted with the real month length); evaporation is negative
downwards by ECMWF convention, so rain minus evaporation is rain plus the stored value; ERA5-Land `ssrd` is J/m² per day.

## Not done

Methods and Data page, a published Methods note, daily indicators (Extreme rain needs daily CHIRPS), scheduled
publishing, hosting of the data folder, Safari and real-phone checks, a review of the Indonesian text.
