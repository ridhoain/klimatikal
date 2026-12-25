# Own forecast benchmark: feasibility and plan

Status: written 25 December 2026. Benchmark 0 code built the same day (`cases/forecast_bench.py`,
`cases/fetch_bench.py`, `cases/bench_run.py`, `cases/test_forecast_bench.py`); the rest is plan. The benchmark 0 fields are in
`runs/bench/0/raw/` (outside the repository). Benchmark 1 (IFS ENS) run the same day, see "Result of benchmark 1".

## Why this exists

The forecast skill map (`/en/product/`, branch `skill-atlas-page`, draft PR 119) mixes two kinds of evidence:

1. **Published findings.** These are other people's studies, each with its own method, reference and period. They
   cannot be compared with each other, so they are background.
2. **Klimatikal's own grids.** These use one method and one reference for every month and lead. Today there are
   two: SEAS5 seasonal on Java (`own_seas5()`) and AIFS Single ten-day totals on Central Java (`own_aifs()`). Both
   are checked against CHIRPS, not against gauges.

A met agency would pay for the second kind, extended to the models it actually uses: IFS HRES and ENS, AIFS, GFS
and its own models. The benchmark would be run the same way every month and later checked against the agency's
own gauges. This document says which parts are possible now with open data, which are blocked, and how the
results would reach the page.

## Strategy check (`docs/strategy.md`)

- **Priority 2 (forecast side, climatology beside the forecast).** The benchmark tells an analyst how far ahead a
  forecast can be trusted, against the same 1991 to 2020 CHIRPS climatology the rainfall analytics use. It fits,
  in the same way as the ensemble plan and the SEAS5 skill check.
- **Priority 1.** It reuses the CHIRPS v3 climatology and the versioned-definition discipline of
  `cases/indicators.py`. It does not add a new hazard indicator.
- **No combined score.** Each grid is one product, one region, one accumulation and one score. Products are never
  averaged or ranked into one number. The executive summary must name the product behind any verdict it takes from
  these grids (see "Feeding the skill map").
- **Controlled code.** Every number comes from a tested Python module with a version string. The page only copies
  the numbers.
- **Data rules.** Forecasts, satellite-gauge estimates and gauges keep separate labels. Only commercial-use
  sources go on the public page. BMKG data stays out until permission is on file.
- **Not a non-goal.** No model is built, no risk score, nothing about loss. It is verification of other people's
  forecasts.

## What exists today

| Piece | What it does | Limits |
|---|---|---|
| `zom-eval/scripts/build_aifs_dekad_forecasts.py` | Builds AIFS Single 00z `tp` dekad totals. Fetches only the two needed GRIB messages per (run, dekad) by byte range from the ECMWF open-data AWS bucket, interpolates bilinearly to the CHIRPS 0.05° grid and takes area-weighted means over the BMKG seasonal zones (ZOM). | Central Java zones only. The grid cache `zom-eval/data/aifs_grid_cache/` holds only a Central Java crop (6.8 MB). First run used: 25 February 2025. |
| `zom-eval/scripts/score_aifs.py` | MAESS and RMSESS against the dekad-of-year CHIRPS 1991 to 2020 climatology, ACC, bias. Leads 0 to 5 days (from issue to the start of the dekad). Circular moving-block bootstrap: block of 3 dekads, 2000 resamples, the same resample for all zones. Wet (Dec to Mar) and dry (Jun to Sep) split at lead 2. | 60 dekads (1 March 2025 to 21 October 2026, from `zom-eval.json`). Model version changed on 27 August 2025. No unit tests. |
| `cases/seasonal_skill.py` 2.0.0 (on branch `climate-map-preview`, not on this branch) | SEAS5 hindcast RPSS with a bootstrap over years. Also hit rate, correlation and bias, on 1° Java boxes, 1993 to 2016, against CHIRPS and ERA5-Land. | Terciles come from the verified years. Neighbouring boxes are not independent. |
| `cases/publish_skill_atlas.py` (version 7) | `own_seas5()` and `own_aifs()` turn those outputs into month-by-lead grids with `cell_class()`: clear (bootstrap low end above 0), weak (value above 0), none. `own_signal()` and `summary()` let own grids take part in the executive summary as one "K-" study each. | `own_aifs()` labels a Central Java result with `ID-JAW`, because `regions.csv` has no Central Java region. |
| `pipeline/build_run.py`, `pipeline/ens_rain.py` | The live map pipeline reads IFS and ENS from `data.ecmwf.int` and writes PNG layers and point tiles to R2. | Keeps 2 runs (`--keep 2`) and 2 ENS runs (`KEEP_RUNS`). The output is quantised display data, not an archive, so **the map pipeline gives the benchmark nothing reusable**. Its byte-range GRIB reader is the part worth sharing. |
| CHIRPS v3 on disk | `zom-eval/data/chirps_v3_dekad_java_1991_2020.nc` (23 MB) and `chirps_v3_dekad_java_2025-02_2026-10.nc` (1.3 MB), both on the Java window. Partial daily cache in `zom-eval/data/chirps_daily/` (320 MB). | Java only. January 2021 to January 2025 is missing. The CHC host stalled on 23 December 2026. |

## Per-product feasibility

Volumes are for the 00z run only, one `tp` GRIB message per needed time. They are read by byte range from the
global 0.25° file and cropped to a Southeast Asia box (90 to 155°E, 15°S to 25°N, about 260 by 160 cells). A
cropped float32 field is about 170 KB. The download, not the storage, sets the cost.

### IFS HRES (deterministic) — feasible now

- **Archive.** ECMWF open data has an AWS replica bucket, `s3://ecmwf-forecasts` (eu-central-1, anonymous HTTP),
  and it keeps old runs. Listed on 25 December 2026:
  - the first folder is `20230118/`, with `0p4-beta/{oper,enfo,waef,wave}`;
  - `ifs/0p25/{oper,enfo,...}` exists by `20240301/` (0.25° from early 2024; the exact first 0.25° day was not
    pinned down because the bucket started answering `SlowDown`);
  - the newest folder is `20261224/00z/ifs/0p25/`.

  The live `data.ecmwf.int` portal keeps only recent runs. The AWS registry says the replica "may retain older data
  conventions/versions", so it is a mirror, not a promised archive. Download what we need once and keep our crop.
- **Licence.** CC BY 4.0 plus the ECMWF Terms of Use (AWS registry page). Commercial use is allowed with
  attribution, the same line the map already carries.
- **Do not use TIGGE or MARS.** TIGGE is split by centre: ECMWF, NCEP, DWD, ECCC, KMA and UKMO data are
  CC BY 4.0, but BoM, CMA, JMA, Météo-France, IMD, NCMRWF and CPTEC data are CC BY-NC 4.0. TIGGE is also slower and
  coarser. MARS: since 1 October 2025 the real-time catalogue is fully open under CC BY 4.0, but the archive is open
  only for a subset of products. Access through the MARS Web API needs a service agreement and may carry a service
  fee. The AWS replica covers our period without either.
- **Period.** 0.4° from January 2023, 0.25° from early 2024. Mixing the two grids in one score is a method change:
  treat the 0.4° period as a separate grid or leave it out.
- **Volume.** Daily totals to day 10 need 11 cumulative `tp` fields per run, about 0.45 MB each (as measured in
  `build_aifs_dekad_forecasts.py`). That is about 5 MB per run and about 1.8 GB per year. Dekads at leads 0 to 5
  need about 2 messages per (run, dekad): about 0.33 GB for the 60-dekad window.
- **Model cycles.** The IFS cycle changes inside any multi-year window. Record the cycle per run in the manifest
  and split a grid where a change is large, as the AIFS 27 August 2025 note does.

### IFS ENS (ensemble) — feasible, but heavy

- Same bucket and licence. The `enfo/…-ef.grib2` files hold 50 perturbed members (`ensemble-plan.md`, step 1).
  The control member is in a separate file, not yet confirmed.
- **Volume.** About 0.35 MB per member field (`ensemble-plan.md`), so about 17.5 MB per step for 50 members. A full
  `ef` file is 4.4 to 6.5 GB per step (listing of `20261224/00z/ifs/0p25/enfo/`), so reads must use byte ranges
  only. Some sizes:
  - daily totals to day 15 (16 cumulative steps): about 280 MB per run, about 100 GB per year of daily 00z runs;
  - dekads at leads 0, 2 and 5 only, for the 60-dekad window: about 60 × 3 × 2 × 17.5 MB, which is about 6.3 GB.
- **Recommendation.** Score ENS on two runs a week (Monday and Thursday 00z, about 15 GB a year at full daily
  leads) or on the dekad leads only. Thinning by run does not bias the scores, it only widens the bootstrap
  range. Scores: CRPSS against climatology, plus a Brier skill score for at least 10 mm a day and at least 50 mm
  a dekad.
- The bucket throttled us (`SlowDown`) after a few dozen quick requests on 25 December 2026. `ens_rain.py` found
  that `data.ecmwf.int` times out above 8 parallel requests. Plan for 4 workers and retries, and run the backfill
  as a resumable job off GitHub runners.

### AIFS — feasible to extend in both directions

- **Beyond Central Java: yes, cheaply.** The `tp` field fetched is global; only the crop and the zone weights are
  Central Java. Re-fetching the same (run, dekad) messages and cropping to the Southeast Asia box costs about
  0.45 MB per message, about 0.33 GB for the current 60-dekad window. The existing cache cannot be reused because
  it is cropped.
- **Beyond 20 months: forward only, for the operational product.** `aifs-single/` starts on 24 or 25 February 2025
  in the bucket (listed). Earlier folders `aifs/0p25/oper` exist from at least 1 March 2024. They hold the
  pre-operational AIFS, a different product. If scored at all, they must be a separate grid labelled
  experimental, never joined to AIFS Single. Each month adds about 3 dekads. A two-wet-season record arrives in
  about March 2027.
- **AIFS ENS.** `aifs-ens/` is in the bucket at `20261224/00z/`; its start date was not checked. It would be scored
  like IFS ENS.
- The version change of 27 August 2025 stays in the caveats. Read the version from the GRIB keys and split the
  grid where it matters.

### GFS (deterministic) and GEFS (ensemble) — feasible now

- **Archive.** `s3://noaa-gfs-bdp-pds` (us-east-1, anonymous HTTP), first folder `gfs.20210101/` (listed 25 December
  2026). The older `s3://noaa-gfs-pds` is a rolling four-week archive (UCAR RDA page); do not use it for history.
  NOMADS keeps about 10 days, which serves only real-time runs. UCAR RDA ds084.1 holds the 0.25° archive back to
  2015 but stopped updating in early 2025, per its own page; use it only for a longer back-run if needed.
  GEFS is on `s3://noaa-gefs-pds` from `gefs.20170101/`.
- **Licence.** NOAA NODD: data "are open to the public and can be used as desired". Attribution is requested; no
  implied endorsement (AWS registry pages for GFS and GEFS). Commercial use is fine.
- **Volume.** `pgrb2.0p25` files carry a cumulative `APCP … 0-N day acc fcst` message at every 24 h step. At f024 and
  f240 these messages are about 0.4 to 0.8 MB by their `.idx` offsets. The 6 h buckets are about 0.37 MB. Daily
  totals to day 16 need about 17 messages per run, about 10 MB, about 4 GB per year. The 60-dekad window needs
  about 0.6 GB. A full f240 file is 536 MB, so again use byte ranges.
- **Model changes.** GFS v16.3.0 took effect on 29 November 2022 (registry note). v17 should be checked against
  NCEP notices for the window. Record them in the manifest.
- **GraphCast-GFS** (`s3://noaa-nws-graphcastgfs-pds`) is a possible extra AI product. Its licence and its period
  have not been checked, so it is not in the first run.

### The agency's own models — blocked

BMKG's operational NWP (for example its WRF runs) is not public. It needs a data agreement with the agency, and
that agreement is the product conversation itself. The pipeline should take any model through one adapter:
GRIB or NetCDF of accumulated rain on a regular grid, with init and lead metadata. An agency's archive then plugs
in without method changes (see "What waits on BMKG").

## Reference data

| Reference | Use | Licence | Notes |
|---|---|---|---|
| CHIRPS v3 dekads and pentads (final) | Main reference for dekad and pentad totals. The climatology is 1991 to 2020, as on the skill map and in the rainfall analytics. | CC BY 4.0 (CHC page; also on the dynamical.org AWS mirror). The doi wording is still to be confirmed against the repository terms, as `docs/strategy.md` already says. | CHIRPS is a pentad and monthly product, and the final version comes out in the third week of the following month. Over land only, so sea cells are dropped. Merged satellite and gauge, so it is not independent of every gauge BMKG shares through GTS. |
| CHIRPS v3 daily (`rnl` or `sat`) | **Not** a daily reference. | CC BY 4.0 | The daily values are a pentad total spread over days using ERA5 (`rnl`) or IMERG Late (`sat`) timing (CHC readme; already noted in `docs/strategy.md`). A daily score against it partly scores ERA5's or IMERG's timing. Use it only to build pentads and dekads where the daily files are what is available. |
| IMERG Final V07 daily (`GPM_3IMERGDF`, 0.1°, from June 2000) | Daily reference (24 h totals), sea included. Second opinion on dekads. | NASA data, catalogued as public access. The GES DISC terms page could not be read; **confirm before publishing**. | About 3.5 to 4 months behind real time (daily files wait on the monthly Final batch). Gauge-adjusted monthly with GPCC. Its daily boundary is UTC, so it matches 00z runs without a shift. Needs an Earthdata login (free). |
| dynamical.org CHIRPS Zarr on AWS | A way around the stalled CHC host for the Indonesia-wide and 2021 to 2025 gaps | CC BY 4.0 (registry) | Holds the final and preliminary series. Check it value for value against our local files before relying on it. |
| BMKG gauges | Point verification and the agency deliverable | Gated | See below. |

All references are aggregated **conservatively onto the forecast grid (0.25°)** before scoring: CHIRPS from 0.05° as
an average of 5 × 5 cells, IMERG from 0.1° by area weights. The existing AIFS work did the reverse (model
interpolated bilinearly to 0.05°). The new method version will move the AIFS numbers slightly. Show the change once,
then retire the old grid.

## The common method (benchmark method 1.0.0)

One module, `cases/forecast_bench.py` (with `test_forecast_bench.py`), shared by every product. Each element below
is a versioned definition, in the same style as `cases/indicators.py`.

- **Accumulations and leads**
  - **Dekad** (calendar dekads 1–10, 11–20, 21–end): lead = whole days from the 00z issue to the dekad start, 0 to
    5, so the whole dekad fits inside a 15-day forecast. This is the existing AIFS definition, kept so the grids
    stay comparable. Reference: CHIRPS.
  - **Pentad** (CHIRPS pentads): lead 0 to 10 days. Reference: CHIRPS. GFS and ENS run long enough; AIFS Single
    and HRES reach 10 days and 15 days.
  - **Day** (00 to 24 UTC): lead 1 to 10 days. Reference: IMERG Final.
  - Totals are always differences of the model's cumulative `tp` or `APCP` at the period ends. No 6 h buckets are
    summed; GFS buckets reset, so use the `0-N day acc` messages.
- **Climatology baseline.** From the same reference as the score, on the same 0.25° grid, for the same period of
  year:
  - CHIRPS 1991 to 2020, dekad of year or pentad of year (as `score_aifs.py` does);
  - IMERG 2001 to 2020, day of year smoothed with a ±15 day window. IMERG has no 1991 start; say so on the page.
- **Region set.** `cases/data/skill-atlas/regions.geojson` (the Indonesian island groups `ID-SUM`, `ID-JAW`,
  `ID-KAL`, `ID-SUL-S` and others, `ID-BNT`, `ID-MLP`; the Natural Earth countries of the summary), plus the Java
  ZOM zones from `zom-eval/data/zom_java.geojson` for the zone view.
  - **Add `ID-JT` (Central Java)** to `regions.csv` and the build, so the AIFS grid stops borrowing `ID-JAW`.
  - Each region gets **two numbers, kept apart**: (a) the score of the region-mean series, which is what exists
    today; (b) the mean of the per-cell scores over the region's land cells. (a) flatters, because averaging
    smooths rain. (b) is closer to what a farmer at a point sees. Only (b) goes into the summary verdict.
- **Scores.** Names from the `METRICS` list in `publish_skill_atlas.py`.
  - Deterministic: MAESS and RMSESS against climatology (main), ACC, bias in mm and in percent. For days only,
    POD, FAR, CSI and frequency bias for at least 1, 10 and 50 mm. Thresholds are fixed numbers, not percentiles,
    and the 50 mm row is shown only where at least 20 events occurred.
  - Ensemble: CRPSS against climatology (the climatology as an ensemble of the 30 baseline values), BSS for the
    same thresholds, and RPSS on terciles of the baseline for pentads and dekads.
  - Never a composite. A score with fewer than 30 verifying periods is flagged `small_n`. It is still classed,
    because the bootstrap range already widens with few periods; a hard cut at 30 would leave every season row of
    benchmark 0 empty (changed when the code was written, 25 December 2026).
- **Uncertainty.** A circular moving-block bootstrap over verifying periods, 2000 resamples, as `score_aifs.py`
  does:
  - blocks of 3 for dekads, 6 for pentads, 10 for days, chosen to cover about a month of autocorrelation;
  - **one resample shared by all products and regions** in a run, so the ranges are paired.

  The 95 % range feeds the existing `cell_class()` unchanged: clear, weak, none, or na.
- **Rows.** Calendar month of the period start (12 rows) when every month has at least 30 periods. Otherwise use
  seasons: all, DJF (Dec to Feb, wet), MAM, JJA (Jun to Aug, dry), SON. With about two years of dekads that means
  seasons, not months. State the season definitions on the page; the existing AIFS grid used Dec to Mar and Jun to
  Sep, and this changes to three-month seasons.
- **Common window.** A product-comparison view uses only the (init, period) pairs that every compared product
  has. Each product's own grid uses its full record. Both are labelled.
- **Manifest.** Per run: method version, product, model cycle or version per init, reference and its version, grid,
  region file SHA-256, bootstrap seed, counts, code commit. Licences and attribution lines travel in the manifest,
  as in `build_run.py`.
- **Layout.** Following `docs/run-case-sketch.md` (one folder up, outside the repository; raw, standardised, derived, customer output):
  - `runs/bench/<method>/raw/` holds the cropped GRIB fields, kept so a method change never needs a re-download;
  - `std/` holds the period totals on 0.25° as NetCDF, per product;
  - `scores.csv` and `manifest.json` are the output.

## First run, possible now with open data

**"Java benchmark 0": IFS HRES, AIFS Single and GFS, dekad totals, leads 0 to 5, 1 March 2025 to 21 October 2026,
against CHIRPS v3.**

Why this one:
- the reference is already on disk (both Java dekad files);
- the window is the one AIFS already has;
- all three archives are open, commercial-use and anonymous;
- the download is about 1.8 GB: about 630 fields per product, read at about 1.1 MB (HRES), 0.9 MB (AIFS) and
  0.85 MB (GFS) per field. The first estimate of 1.3 GB used 0.45 MB per ECMWF field, which is too small;
- it answers the agency's first question: on Java, does the AI model, the physics model or the American model beat
  climatology further ahead, by season?

Steps:

1. Write `forecast_bench.py` with tests on synthetic fields (known MAESS, known bootstrap behaviour, the
   common-window logic, the cumulative-difference reader for both ECMWF `tp` and GFS `APCP`).
2. Write a fetcher (`fetch_bench.py`) that takes the bucket and path pattern per product, reads byte ranges from
   the index or `.idx`, crops to the Southeast Asia box, writes `raw/`, and resumes. Use 4 workers with backoff for
   `SlowDown`.
3. Add `ID-JT` to the regions. Score on Java regions (`ID-JAW`, `ID-JT`, the other Java provinces as they enter the
   region file) and on the Java ZOM zones.
4. Re-score AIFS under method 1.0.0 and compare it with `zom-eval.json`. Any difference beyond the change of grid
   direction is a bug to find before going on.
5. Publish three grids (one per product) to the skill map preview, behind the existing preview banner.

Known weaknesses to print beside it:
- about 60 dekads, so about 15 per season;
- CHIRPS is not checked against stations here;
- model versions change inside the window;
- the 2025 to 2026 CHIRPS file may be preliminary (unknown, as `docs/strategy.md` notes).

**Result of benchmark 0 (run 25 December 2026).** Code: `cases/forecast_bench.py` (method 1.0.0, 12 tests),
`cases/fetch_bench.py`, `cases/bench_run.py`; ruff clean. Data: 636 IFS, 632 AIFS and 636 GFS fields (2 AIFS fields
of 25 February 2025 exist in neither copy), 1.7 GB read, 312 MB kept in `runs/bench/0/raw/`. Output in
`runs/bench/0/`: `scores.csv` (3,480 rows), `manifest.json`, `aifs_check.csv`. 249 land cells of 0.25°, 60
dekads, 346 (dekad, lead) pairs common to all three products.

- **AIFS check passed.** Re-scored under method 1.0.0 on the Central Java zones, MAESS is within 0.004 of the
  published `zom-eval.json` at every lead and ACC within 0.011. The bias is about 1.1 mm less dry, as expected from
  averaging CHIRPS onto the model grid instead of interpolating the model onto CHIRPS.
- **Java, per-cell MAESS, all months, common window** (95 % range; `*` = range above 0):

  | lead | IFS HRES | AIFS Single | GFS |
  |---|---|---|---|
  | 0 | +0.03 (−0.10 to +0.15) | +0.17 (+0.05 to +0.28)* | −0.06 (−0.25 to +0.10) |
  | 2 | +0.03 (−0.09 to +0.13) | +0.15 (+0.01 to +0.26)* | −0.08 (−0.28 to +0.08) |
  | 5 | −0.04 (−0.18 to +0.08) | +0.14 (+0.01 to +0.27)* | −0.20 (−0.43 to −0.01) |

  - The anomaly correlation is above 0 for all three at every lead: 0.44 to 0.60 at lead 0 and 0.30 to 0.54 at
    lead 5, with AIFS highest.
  - IFS HRES is 18 to 27 % drier than CHIRPS, and the whole range is below 0. AIFS and GFS show no clear bias.
  - Region-mean scores are much higher (AIFS +0.41 at lead 0, IFS and GFS about +0.2), because averaging smooths
    the rain.
- **How to read it.** A per-cell MAE score rewards smooth forecasts. AIFS fields are smoother than IFS or GFS, so
  part of its MAESS lead may come from smoothness rather than better placement of rain. Probabilistic scores
  (ENS, next run) and ACC are less sensitive to this.
- **Sample.** The window holds one wet season only. DJF has 9 dekads, and there is no DJF row at lead 5. Season
  rows are all flagged `small_n`. Read season differences as unresolved.
- **On the skill map preview (25 December 2026, not committed).** `own_bench()` in `publish_skill_atlas.py`
  (publisher version 8, `--bench runs/bench/0`, 3 new tests on a made-up run folder) adds three grids, `bench-ifs`,
  `bench-aifs` and `bench-gfs`, on `ID-JAW`. Each grid is the per-cell MAESS for the shared window, with rows for
  all months, DJF, MAM, JJA and SON and columns for leads 0 to 5 days. Each cell also carries ACC and bias in mm.
  Region-mean scores and the own window are not shown. `ID-JT` was not added: the grids are on Java as a whole.
  The benchmark counts as one study (`K-bench`), which raises Java short-range to the "strong" evidence grade.
- **Rule change, the same day (publisher version 9, from the user's choice).** The old printed rule called a
  Klimatikal grid negative when no cell had its whole range above 0. Under it, IFS and GFS were negative, and Java
  short-range dropped from "useful" to "limited". The rule now separates "not shown" from "worse":
  - cells get a fifth class, `worse` (whole range below 0, orange on the page);
  - a grid is negative only when every row at the first lead is `worse` and no cell anywhere is `clear`;
  - otherwise it is limited, like a finding that calls a forecast similar to climatology or mixed.

  IFS and GFS are now limited: their DJF rows are worse, but "all months" is not shown either way. Java short-range
  is "useful" again. The page's rule text and colour key say the same. A few SEAS5 cells (1 for rain, 2 for rain
  minus evaporation) also turn orange.

## Result of benchmark 1 (IFS ENS, 25 December 2026)

Code: `forecast_bench.py` method 1.1.0 (ensemble scores, 17 tests), `fetch_bench.py --product ens --leads 0,2,5`,
`bench1_run.py`. Output in `runs/bench/1/` (`scores.csv`, `manifest.json`, `control_check.csv`); fields in
`runs/bench/1/raw/ens/` (682 MB, Indonesia crop only, because the disk had 8.7 GB free). Not committed, not on
the skill map.

- **Data.** 276 ENS steps (leads 0, 2 and 5 for the 60 dekads), about 14.6 GB read from the Google copy in about
  1.5 hours at about 2.8 MB/s; more parallel requests did not help. Each step is 51 `tp` messages of about 1 MB, not
  the 0.35 MB the plan assumed, so the plan's 6.3 GB estimate was low by more than double. None missing.
- **The control member left the open-data files around 19 May 2026.** From then on the `ef` files hold the 50
  perturbed members only, and no other file in the folder has the control. ENS is therefore scored as the 50
  perturbed members for the whole window. Where the control exists (124 dekad and lead pairs), it is identical to
  IFS HRES (largest difference 0.0 mm): HRES and the ENS control are the same forecast in this data.
- **Scores.** CRPSS, BSS at 50 and 100 mm a dekad and RPSS against the climatological ensemble (the 30 baseline
  values), plus the spread-to-error ratio. Single forecasts are scored as one-member ensembles, the usual
  convention, which is harsh on them by design; their CRPS is their absolute error. Products share the benchmark 0
  dekads and resample (60, 60 and 47 dekads at leads 0, 2 and 5).

Java, cell_mean (pooled over cells), all months, 95 % range; * = whole range above 0, v = whole range below 0:

| Score, lead | IFS ENS | ENS mean | IFS HRES | AIFS Single | GFS |
|---|---|---|---|---|---|
| CRPSS, 0 days | −0.01 (−0.12 to +0.08) | −0.27 v | −0.34 v | −0.15 v | −0.45 v |
| CRPSS, 5 days | −0.06 (−0.14 to +0.02) | −0.32 v | −0.44 v | −0.19 v | −0.63 v |
| BSS ≥ 50 mm, 0 days | +0.08 (−0.10 to +0.25) | −0.14 | −0.31 v | +0.06 | −0.31 |
| RPSS, 0 days | +0.06 (−0.09 to +0.21) | −0.22 v | −0.27 v | −0.01 | −0.23 |
| MAESS, 0 days | (n/a) | +0.09 (−0.01 to +0.19) | +0.03 | +0.17 * | −0.06 |
| ACC, 0 days | (n/a) | +0.50 * | +0.47 * | +0.60 * | +0.44 * |

- **Per cell, no product beats the climatological ensemble on CRPSS.** ENS comes closest and is the only one
  whose range reaches 0. The single forecasts are clearly worse than climatology once their missing spread counts.
- **ENS is under-dispersive.** The spread is about half the error of the ensemble mean (ratio 0.49 to 0.51 per
  cell, range 0.38 to 0.66), so its probabilities are too sharp.
- **Smoothness explains part of AIFS's MAESS lead, not all of it.** Averaging the 50 ENS members raises the IFS
  family's per-cell MAESS from +0.03 (HRES) to +0.09, but AIFS stays higher (+0.17, range above 0) and has the
  highest ACC (0.60 against 0.50).
- **Seasons.** ENS CRPSS is clearly below 0 in DJF (−0.19 at lead 0, 9 dekads) and best in SON (+0.18, range
  −0.03 to +0.28). All season rows are small samples.
- **Region mean.** On Java's average rain, ENS RPSS is +0.25 at lead 0 (range −0.02 to +0.52) and AIFS RPSS +0.40
  (range above 0); CRPSS ranges include 0 for ENS and AIFS.
- **Central Java (ID-JT).** ENS CRPSS per cell is +0.05, +0.03 and +0.04 at leads 0, 2 and 5, all ranges
  including 0; AIFS −0.16 to −0.21.
- The BSS at 100 mm rests on 23 region-mean events and 4,460 cell events at lead 0; read it with care. One wet
  season only; CHIRPS not checked against stations.

GEFS (plan item 1) is not in this run; see benchmark 2.

**On the skill map preview (25 December 2026).** `own_bench_ens()` in `publish_skill_atlas.py` (version 10,
`--bench-ens runs/bench/1`, 3 tests on a made-up folder) adds one grid, `bench-ens`: ENS CRPSS per cell (pooled),
season by lead 0, 2 and 5 days. A tap on a cell also shows BSS at 50 mm, RPSS and the spread ratio. Only ENS gets a
grid: the single forecasts' CRPSS (one-member ensembles) is left off the map, because that convention is harsh on
them by design and their MAESS grids from benchmark 0 already stand there. The grid counts as limited in the
summary (no cell clearly above 0, December to February worse) and as part of the same benchmark study (`K-bench`),
so Java short-range stays "useful" with "strong" evidence. The skill map's `skill.css` and `skill.js` are not on
the stamp tool's list, so their `?v=` numbers were raised by hand (12 and 16).

**Next runs, open data only, in order:**

1. **IFS ENS and GEFS**: done (benchmarks 1 and 2). The smoothing, bias and size test is done (see above). Still
   open: a bias correction trained on an earlier period only, once a longer record is fetched.
2. **Indonesia-wide dekads.** Fetch CHIRPS v3 dekads for the Indonesia window (dynamical.org mirror or Earth
   Engine, once checked against our files) and the 1991 to 2020 baseline for that window. Score all `ID-*` regions.
3. **Daily scores against IMERG Final**, Southeast Asia box, after the licence check. The scored window ends about
   four months before the run date.
4. **Monthly re-run.** The same code is scheduled after the CHIRPS final for the month appears (third week).
   Results stay out of the site until a person has looked at them.
5. **Longer record.** IFS 0.25° back to early 2024 and GFS back to 2021, as separate grids. Fill the CHIRPS
   2021 to 2025 gap first.

## Result of benchmark 2 (GEFS, 25 December 2026)

Code: `fetch_gefs.py` (new), `bench1_run.py --gefs --benchmark 2` (also scores the GEFS mean), 2 new tests in
`test_forecast_bench.py` (19 pass). Output in `runs/bench/2/` (`scores.csv`, `manifest.json`); fields in
`runs/bench/2/raw/gefs/` (65 MB). Not committed, not on the skill map.

- **Data.** NOAA GEFS v12 on AWS (`noaa-gefs-pds`, NODD, commercial use allowed), 00 UTC, control plus 30
  perturbed members, 168 (dekad, lead) pairs at leads 0, 2 and 5, none missing. Rain is only in 6 h `APCP`
  buckets, so a dekad is 40 buckets per member, about 200,000 small requests. The 0.25 degree files stop at
  240 h, so the 0.5 degree `pgrb2ap5` files are used and averaged onto the 0.25 degree cells (4 cells each); GEFS is
  therefore smoother than the other products. About 410 minutes, most of it lost while the Mac slept; awake, about
  one pair a minute.
- **Same window as benchmark 1**: 167 common pairs (AIFS is missing one), shared resample, so the columns compare.

Java, cell_mean (pooled over cells), all months, lead 0, 95 % range; * = whole range above 0, v = whole range
below 0:

| Score | GEFS | IFS ENS | GEFS mean | ENS mean | AIFS Single |
|---|---|---|---|---|---|
| CRPSS | +0.12 (−0.02 to +0.24) | −0.01 (−0.12 to +0.08) | −0.20 v | −0.27 v | −0.15 v |
| CRPSS, lead 5 | +0.04 (−0.07 to +0.14) | −0.06 (−0.14 to +0.02) | −0.29 v | −0.32 v | −0.19 v |
| BSS ≥ 50 mm | +0.25 * | +0.08 | −0.05 | −0.14 | +0.06 |
| RPSS | +0.19 * | +0.06 | −0.13 | −0.22 v | −0.01 |
| MAESS | (n/a) | (n/a) | +0.12 (−0.03 to +0.24) | +0.09 | +0.17 * |
| ACC | (n/a) | (n/a) | +0.56 * | +0.50 * | +0.60 * |
| Bias of the mean | −2 % | | −2 % | −21 % v | −2 % |
| Spread ratio | 0.65 | 0.49 | | | |

- **GEFS is the first product to come out ahead of the climatological ensemble per cell** on BSS at 50 mm and
  RPSS (ranges above 0); its CRPSS range just reaches below 0 (−0.02). At every lead and on every probability
  score it is above IFS ENS.
- **Why, in part:** the GEFS mean has almost no bias against CHIRPS (−2 %), while the IFS family is about 21 %
  drier; GEFS spread is larger (ratio 0.65 against 0.49), though still under-dispersive; and its 0.5 degree fields
  are smoother, which a per-cell score against CHIRPS rewards (the same effect seen with AIFS). These are not
  separated here: scoring ENS after the same 0.5 degree averaging, and both after a bias correction from a
  training period, would show how much is the model.
- **Seasons.** Both are worse than climatology in DJF (GEFS −0.17, ENS −0.19 at lead 0); GEFS is best in SON
  (+0.24, range +0.10 to +0.33). All season rows are small samples.
- **Region mean (Java's average rain).** GEFS CRPSS +0.37 (range +0.19 to +0.49) and RPSS +0.50 (+0.30 to +0.68),
  against ENS +0.10 and +0.25 and AIFS +0.19 and +0.40.
- **Central Java (ID-JT), per cell.** GEFS CRPSS +0.19 (range +0.05 to +0.31), ENS +0.05, AIFS −0.16.
- Deterministic GFS stays the weakest single forecast; the GFS ensemble is the strongest probabilistic one.
  One wet season only; CHIRPS not checked against stations; model versions not split.

### Why GEFS leads: smoothing, bias and size separated (25 December 2026)

`bench1_run.py --variants` (2 more tests, 21 pass) adds products to the same 167 common pairs and resample:
`ens_05` (ENS averaged onto the GEFS 0.5 degree grid and back), `ens_bc`, `ens_05_bc` and `gefs_bc` (each member
times one factor per cell and lead, CHIRPS total over model-mean total from the other dekads, the dekad and its
neighbours left out, capped 0.25 to 4), and `ens31` (31 of the 50 members). Output in `runs/bench/2v/`.

Java, cell_mean, all months, 95 % range:

| Product | CRPSS lead 0 | CRPSS lead 2 | CRPSS lead 5 | BSS ≥ 50 mm, lead 0 | RPSS, lead 0 | Spread ratio, lead 0 |
|---|---|---|---|---|---|---|
| GEFS | +0.12 (−0.02 to +0.24) | +0.07 | +0.04 | +0.25 * | +0.19 * | 0.65 |
| IFS ENS | −0.01 (−0.12 to +0.08) | −0.02 | −0.06 | +0.08 | +0.06 | 0.49 |
| ENS, 31 members | −0.01 | −0.02 | −0.06 | +0.08 | +0.06 | 0.51 |
| ENS at 0.5 degree | +0.01 | −0.01 | −0.05 | +0.16 | +0.07 | 0.40 |
| ENS, bias-corrected | +0.08 (−0.03 to +0.18) | +0.10 | +0.04 | +0.24 * | +0.15 | 0.72 |
| ENS at 0.5 degree, bias-corrected | +0.12 * (+0.02 to +0.21) | +0.13 * | +0.08 | +0.30 * | +0.15 | 0.62 |
| GEFS, bias-corrected | +0.17 * (+0.04 to +0.29) | +0.13 * | +0.08 | +0.28 * | +0.24 * | 0.77 |

- **Ensemble size explains none of it.** 31 ENS members score as 50 do (the fair CRPS adjusts; Brier and RPSS
  barely move).
- **Bias explains most of it.** Correcting ENS's dryness (−21 % to about 0 %) lifts its CRPSS by 0.09 at lead 0
  and its BSS at 50 mm from +0.08 to +0.24. Part of this works through spread: scaling wetter members up widens
  the ensemble (spread ratio 0.49 to 0.72).
- **Smoothing adds a little.** The 0.5 degree averaging alone gives ENS +0.02 CRPSS and doubles its BSS at 50 mm,
  while narrowing its spread (0.40).
- **With both matched, ENS equals raw GEFS** (+0.12 at lead 0) and equals corrected GEFS at leads 2 and 5 (+0.13
  and +0.08). Corrected GEFS stays ahead at lead 0 (+0.17 against +0.12, ranges overlapping) and on RPSS (+0.24
  against +0.15); ENS is ahead on BSS at 50 mm. So the GEFS lead in benchmark 2 is mostly its smaller dry bias
  against CHIRPS, a little smoothing, and at most a small model difference at the first lead.
- **December to February.** Bias correction brings both close to climatology (ENS at 0.5 degree −0.02, GEFS
  −0.07 at lead 0) from about −0.18.
- **Limits.** The correction is fitted inside the same 60-dekad window (cross-validated by leaving dekads out),
  not from an earlier period, so it flatters a real-time correction somewhat. The bias is against CHIRPS, which
  is itself unchecked against stations here; "bias-corrected" means "matched to CHIRPS". One wet season.
- **For an agency:** a raw IFS ENS rain probability over Java should not be read without a bias correction
  against a local reference; once corrected, IFS ENS and GEFS are about equally useful at dekad scale.

## What waits on BMKG permission

- **Gauge verification.** Daily station rainfall, about 120 to 180 synoptic and climate stations, more if the
  manual network is shared. Method: forecast cell value against station value, with the CHIRPS-cell value against
  station value shown beside it. The caveat about the size of the gauge's footprint against the cell must be on the
  page.

  This is the deliverable the agency trusts. It also tells how good CHIRPS itself is as the reference in each
  region, which today's grids cannot say.
- **BMKG's own model archives** (WRF or other operational runs). They go through the same adapter and the same
  grids. Results for the agency's own model belong to the agency until it agrees to publish.
- **Radar QPE** for short-range verification. The radar pipeline is already built but unscheduled for the same
  reason (`docs/strategy.md`).
- Nothing in the first or next runs depends on these. The station-matching code can be written and tested on
  synthetic stations before permission arrives, but no BMKG value is fetched, stored or published until then.

## Feeding the skill map (`publish_skill_atlas.py`)

- **New reader `own_bench(path)`**, beside `own_seas5()` and `own_aifs()`. It reads `scores.csv` (long format:
  `product, product_version, region_id, area_kind {region_mean, cell_mean}, accumulation, row_kind, row_key, lead,
  lead_unit, score, value, lo, hi, n, flag`) and `manifest.json`.
  - It emits one grid per (product, region, accumulation, main score), with `id` = `bench-<product>-<region>-<acc>`.
  - It sets `rows` and `cols` as now (rows are months or seasons; cols are lead in days) and `cells` classed with
    `cell_class()`. The secondary scores go in `more`.
  - `var_std` is `rain_10day`, `rain_day` or a new `rain_5day`, added to `VAR_STD`. `groups` is `["short"]`.
  - It refuses a file whose method version, region SHA-256 or reference does not match the manifest.
  - Add `bench_sha256` to `inputs`, and a `--bench` flag beside `--seas5` and `--aifs`.
- **`own_aifs()` retires** once the AIFS grid from the benchmark agrees with it (first run, step 4). Keep it for one
  version so the page can show the change.
- **Summary rules.** These need one change and one check:
  - `summary()` builds the study key as `"K-" + id.split("-")[0]`. All benchmark grids become one study, `K-bench`.
    That is right: one method, one author. It means the evidence grade does not rise with the number of products.
  - **A region's verdict from own grids must name the product.** The `best` line already carries `product`. Add
    the rule, printed on the page: "own grids are never pooled across products; the verdict says which product
    beats climatology". With several products, a region is useful if at least one named product is useful, and the
    line names it. Showing a product-by-product row is better still.
  - Only `cell_mean` grids enter the summary. `region_mean` grids appear in the drill-down only.
  - `obs` in the evidence grade is true only when `reference` starts with "CHIRPS". IMERG grids are satellite
    references and should stay false, which the current rule already does. Add a test for it.
- **Tests.** Extend `test_publish_skill_atlas.py` with a made-up `scores.csv` covering:
  - three products and one region, with one product clear at the first lead;
  - a mismatched manifest, which must be refused;
  - a `region_mean` grid kept out of the summary;
  - the product named in `best`.

## Risks and open questions

- **Archive permanence.** The ECMWF AWS replica is not promised as an archive. Keep our crops in `raw/` (about
  2 GB a year for HRES, AIFS and GFS daily; ENS is the large item).
- **Throttling.** On 25 December 2026 the Amazon copy of ECMWF open data answered 503 `SlowDown` to every
  request after a few minutes. Google Cloud's copy (`gs://ecmwf-open-data`, same files, same licence) answered at
  once and is now the first source in `fetch_bench.py`, with Amazon as the fallback. Google lacks the first AIFS
  Single days (25 and 26 February 2025). Backfills must still be
  slow and resumable. GitHub's 90-minute runner limit rules out ENS backfill there.
- **Independence of the reference.** CHIRPS and IMERG both use gauges, so neither is fully independent of BMKG's
  network. Neither is the truth either. The page says "agreement with CHIRPS", not "accuracy".
- **Sample size.** With 20 months of dekads, most month rows will have no class. Seasons are the honest unit until
  2027.
- **Licence checks still open.**
  - IMERG terms on GES DISC (could not read the page);
  - the CHIRPS doi wording;
  - GraphCast-GFS terms;
  - the attribution line for NOAA ("no implied endorsement" also applies to our wording on the page).

## Sources read (25 December 2026)

- Repository:
  - `zom-eval/scripts/score_aifs.py`, `build_aifs_dekad_forecasts.py`;
  - `cases/seasonal_skill.py` (branch `climate-map-preview`);
  - `cases/publish_skill_atlas.py`, `cases/data/skill-atlas/regions.csv`;
  - `pipeline/build_run.py`, `pipeline/ens_rain.py`;
  - `docs/ensemble-plan.md` (one folder up, outside the repository), `docs/strategy.md`;
  - `web/analysis/zom-central-java-aifs/zom-eval.json`.
- Bucket listings (anonymous S3 `list-type=2`):
  - `ecmwf-forecasts` (folders 2023-01-18 to 2026-12-24, `ifs/0p25`, `aifs/`, `aifs-single/`, `aifs-ens/`;
    sizes of `enfo` files);
  - `noaa-gfs-bdp-pds` (from `gfs.20210101/`; the `.idx` of `gfs.20261224` f024 and f240; f240 content length);
  - `noaa-gefs-pds` (from `gefs.20170101/`).
- Licence and access pages:
  - AWS Registry: [ECMWF forecasts](https://registry.opendata.aws/ecmwf-forecasts/) (CC BY 4.0 plus ECMWF Terms of
    Use; the replica may keep old conventions); [NOAA GFS](https://registry.opendata.aws/noaa-gfs-bdp-pds/) and
    [NOAA GEFS](https://registry.opendata.aws/noaa-gefs/) (NODD terms); [dynamical.org
    CHIRPS](https://registry.opendata.aws/dynamical-ucsb-chc-chirps/) (CC BY 4.0).
  - ECMWF: [TIGGE licence rev. 2](https://ewds.climate.copernicus.eu/licences/tigge-licence) (split between CC BY
    and CC BY-NC by provider); [Open data roadmap](https://www.ecmwf.int/node/29013) and [fully open data in
    2025](https://www.ecmwf.int/node/29328) (real-time catalogue CC BY 4.0 from 1 October 2025; archive open only
    for a subset; Web API service agreement).
  - UCAR RDA [ds084.1](https://rda.ucar.edu/datasets/ds084-1) (GFS archive; `noaa-gfs-pds` is a four-week rolling
    archive).
  - CHIRPS: [CHC CHIRPS v3 page](https://chc.ucsb.edu/node/497) (CC BY 4.0; preliminary 2 days after the pentad,
    final in the third week of the next month; daily values from pentads using ERA5 or IMERG Late timing).
  - IMERG: [data.gov record for GPM_3IMERGDF V07](https://catalog.data.gov/dataset/gpm-imerg-final-precipitation-l3-1-day-0-1-degree-x-0-1-degree-v07-gpm-3imergdf-at-ges-dis-f1669)
    (public access; Final about 3.5 months behind). The GES DISC terms themselves were not read.
- Some facts come from search-result summaries, not from a full reading of the page: the ECMWF archive subset and
  service fees, the TIGGE provider split, the CHIRPS latencies and the IMERG latency. Check them against the pages
  before quoting them publicly.
