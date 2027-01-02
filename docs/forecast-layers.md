# Forecast model and meteogram

Back to the [README](../README.md).

# AIFS (second forecast model)

`python pipeline/build_run.py --model aifs` builds ECMWF's machine-learning forecast (AIFS Single, same open-data service and 0.25 degree grid) into `aifs/latest.json` and `aifs/runs/...`, beside the IFS run; `.github/workflows/aifs.yml` runs it 4x a day, separately from the IFS workflow. The map shows an IFS / AIFS switch at the end of the layer bar (`#model=aifs` in the link) and falls back to IFS if `aifs/` is not published.

- Steps are 6-hourly (0 to 144 h), not 3-hourly.
- Layers: wind, 10 m wind speed, temperature, heat index, precipitation, cloud (total, low, mid, high), 850 hPa wind, sea-level pressure. AIFS publishes no net radiation and no 850 hPa humidity, so UTCI, wet-bulb, UV, fronts and lows are not built and presets that need them (Heat stress, Convection fronts) are not offered.
- Precipitation: AIFS `tp` is already in mm (IFS files are in m) and the 6 h total is halved so the layer stays in mm/3h, one colour scale for both models.
- Checked on the 2026-11-29 00z run: global mean precipitation 0.29 mm/3h, no unit error.

# Meteogram

The Meteogram tool (chart icon in the map tools, top right) turns clicks into forecasts: while it is on, a click on the map drops a pin and opens a panel docked to the bottom of the page (the other bottom boxes move up) with one plot of that point's forecast: temperature as a line, rain as bars, cloud as a pale area, pressure as a dashed line, and a strip of wind arrows with speeds above it, for every step of the run, for whichever model (IFS or AIFS) is selected. Hovering the chart reads the values at that time; clicking it moves the time slider; the blue line is the time the map shows. The point is in the link (`#meteo=lat,lon`). The first click on a tile that is not in the browser's cache fetches one file.

The data is written by `pipeline/pointseries.py` as part of every run, under `runs/<run>/pts/`: the globe is cut into 10 x 10 degree tiles, each holding all steps of the six variables (2 m temperature, 10 m u and v, precipitation in mm/3h, total cloud, sea-level pressure) for the 40 x 40 cells inside it, as 16-bit integers delta-coded along the steps and gzipped (served with `Content-Encoding: gzip`; the page also unzips a raw gzip itself, which is what a plain local server sends). The run manifest's `points` block describes the layout, so a run without it simply does not offer the button. It is the nearest 0.25 degree cell, not an interpolation, and it uses the same fields as the map layers (pressure is the terrain-smoothed one).

# Height adjustment of the heat-stress layer (prototype, `?tc=1`)

A forecast cell has one height, the model's own orography. The "Height adj." button (Heat stress, from zoom 5, off by default) moves each pixel's UTCI to the real ground height under it, about 5.8 degC per km for air temperature (CHELSA V2.1 regional fit; not station-validated in the highlands) and 2 degC per km for dewpoint, with the radiant load kept as the model gave it. Definition version in `pipeline/terrain_adjust.py` (`TERRAIN_ADJUST_VERSION`).

How it works, in three parts:

- **Pipeline** (`terrain_adjust.utci_at_shifts`, called from `build_run.py`, REVISION 16): `utci_sun.png` and `utci_shade.png` keep the raw UTCI in R and add, in G and B, the UTCI the cell would have 1000 m higher and 1000 m lower, in the same 8-bit range. An older page ignores G and B. The manifest block of those two layers gains `"terrain": {"dz": [1000, -1000]}`. UTCI is not linear in height (its sensitivity to a temperature shift ranges from about 0.9 to 1.8), which is why the page interpolates between the three values instead of using one factor; against an exact recomputation this is good to about 0.2 degC rms for height differences up to 1200 m.
- **Model orography** (`pipeline/orography.py`): the IFS surface geopotential (step 0) divided by g, as a static 1440 x 721 PNG in the Terrarium encoding, served at `<data>/static/orography-ifs-0p25.png`. Static: rebuild it only if ECMWF changes the model grid. IFS only; AIFS has no UTCI layer. Attribution (CC BY 4.0) is added to the credit line while the adjustment is on.
- **Page** (`map.js`, `FIELD_FS`, `App.buildTerrainView`): the AWS Terrarium tiles for the view are composed into one texture (about one terrain pixel per screen pixel, at most 48 tiles, rebuilt after each move); the shader takes the height difference per pixel (clamped to 1500 m), and moves the value along the raw / +1000 m / -1000 m line. Sea and missing tiles are left unadjusted. The effect fades in between zoom 5 and 6.5.

Limits, which the page does not hide from the reader:

- Wind and sun are not adjusted; a fixed lapse rate is wrong in inversions and cold-air pools.
- The warning triangles and the feels-like readings in their popup follow the adjusted values while the adjustment is drawing: `updateHazard` samples the composed terrain pixels (about 6 screen pixels apart, blocks of the true screen size) with `App.tcValue`, a CPU copy of the shader's formula that differs from it only in the filter of the layer image (bilinear, not cubic). The popup then says which model and ground heights were used. Sea and missing tiles stay raw, as on the map.
- The thin lines at the class edges (32, 38 and 46 degC; the `lines` of the Heat stress fill item) are drawn by the same shader after the adjustment, so they sit on the adjusted values, each in the colour that ends the class below it (yellow at 32, orange at 38, red at 46, read from the ramp). Their width comes from how fast the value changes over one screen pixel (two extra evaluations for pixels within 1.5 degC of an edge), so they stay about 0.9 screen pixels wide at any zoom. They cost nothing for pixels away from an edge.
- Not adjusted, and the popup says so: wet-bulb, the UV index and its hatching, and the meteogram.
- It has not been validated against station observations. Treat it as a first-order height correction.
- Layer images for UTCI are about three times larger (in a test with smooth synthetic fields: 100 KB to 290 KB each).

# Correction of the UTCI inputs (utci_correction.py, version 1.2, on by default)

**Why.** The validation in `docs/utci-validation.md` found two errors that partly cancel:
- The IFS forecast's 2 m temperature is too cold by day over land (about 1.5 K in the
  afternoon), and its wind is too strong at night. Both make UTCI too low.
- Our sun Tmrt is too warm against ERA5-HEAT (the open data has no direct beam, so the
  Erbs split estimates it, over 3 h or 6 h windows). That makes UTCI too high by day.

Correcting one without the other made some hours worse, so `pipeline/utci_correction.py`
(`UTCI_CORRECTION_VERSION`) corrects both before UTCI is computed. It is on for IFS and
off with `--no-utci-correction`. AIFS has no UTCI.

- **Inputs:** temperature, dewpoint and 10 m wind offsets by local solar hour (UTC +
  longitude / 15). There is one table per region with stations (Indonesia, mainland
  Southeast Asia, northern Australia). Each applies over land, weighted by the model's
  land-sea mask (fetched once at step 0), and is tapered to zero over 3 degrees outside
  its box. Dewpoint never exceeds temperature, and wind keeps its direction.
- **Sun Tmrt:** an offset by the window's mean cos(zenith) and clearness index, applied
  everywhere. There is a 3 h table and a 6 h table.
- **Shade Tmrt (version 1.2, 30 December 2026):** the same kind of offset, fitted against
  an ERA5-HEAT-style shade Tmrt (the ERA5-HEAT method without the direct beam, rebuilt in
  `validation/era5heat_replica.py`). Our shade was about +3.8 K too warm by day (+0.86
  degrees C in UTCI) because the Erbs split gives too much diffuse light; on the test days
  the table brings that to -0.10 K (-0.02 degrees C). Shade is then capped at sun as a guard.
- **What follows it:** the sun and shade UTCI images, their +-1000 m terrain channels,
  the warning triangles, the heat stress areas and the meteogram UTCI. Wet-bulb, UV and
  the 2 m temperature layer stay raw.
- **Recorded:** the manifest gains a `utci_correction` block. A run built with a
  different setting is rebuilt rather than skipped. The Heat stress explanation and the
  heat panel say "corrected" only when the block is there.
- **Fitted and tested:** version 1.0 was fitted on 12 training days (460 stations)
  and tested on six separate days. Version 1.1 (28 December 2026) refits the station
  tables on 70 days spread over 2026 (473 stations). A leave-one-month-out check
  gives a small gain over 1.0 (UTCI -0.47 against -0.52 degrees C), and so do the
  test days. Version 1.0's results on the test days: Against stations, the UTCI difference from the forecast's inputs went
  from -1.26 to -0.43 degrees C (afternoon -1.77 to -0.72, night -1.07 to -0.29).
  Against ERA5-HEAT, the daytime UTCI bias went from +0.78 to +0.29 (land +1.41 to
  +0.88). Details and the remaining land bias are in `docs/utci-validation.md`,
  sections 3 and 4. Section 4 also tests a correction that varies across the map;
  it was not adopted.

Caveats the Methods page must repeat:
- The stations are SYNOP stations, mostly airports, so part of the temperature offset
  may be the sites.
- It was measured only in the three regions, at leads of 3 to 24 h of the 00 UTC run.
- ERA5-HEAT, the Tmrt reference, is a model product. No station measures Tmrt.
- An unexplained daytime warm remainder of about +0.65 to +0.9 degrees C over land
  remains against ERA5-HEAT.

# Ensemble rain chance (meteogram strip, definition `ens_rain v3`)

**What it is.** Under the main meteogram chart (IFS only, not Heat stress or AIFS) a strip shows, for each 24 h window of the run to 120 h, how many of the ECMWF ensemble's 50 perturbed members put at least 1, 10 and 50 mm of rain on that cell, and the 10th to 90th percentile of the 24 h total. It is the forecast's own spread of rain amounts, shown so that a single run is not read as certain.

**Source and licence.** ECMWF open data, ENS (`stream=enfo`, perturbed members `type=pf`, parameter `tp`), 0.25 degree, CC BY 4.0, attributed in the credits while the strip is on screen: Adapted from "ECMWF IFS Ensemble Forecast Data" by ECMWF, https://data.ecmwf.int/forecasts/. The control member is not used. The 00z and 12z runs only; the 06z and 18z runs have no ensemble strip.

**Definition.** For window end L (24, 48, ... 120 h): total per member = `tp(L) - tp(L - 24 h)` in mm (accumulated rain differenced, never below 0); chance of T mm = share of the 50 totals at or above T, in whole percent (the threshold is inclusive); percentile = linear interpolation across the 50 totals. One 0.25 degree cell (about 28 km), no smoothing. Code: `pipeline/ens_rain.py`, tests `pipeline/test_ens_rain.py`. Departure from ETCCDI: none of these are ETCCDI indices; the 1, 10 and 50 mm thresholds are ours (ETCCDI R1mm and R10mm count wet days from daily station-style totals, which these are not).

**Stages.** Raw: the `tp` byte ranges of the ENS files (never the whole 4.4 GB-per-step files). Standardised: image-oriented 721 x 1440 grids in mm. Derived: the ten fields (chance of 1, 10, 50 mm; minimum, 10th, 25th, 50th, 75th, 90th percentile and maximum; v2 added the minimum, quartiles and maximum). Output: point tiles under `ens/runs/<run>/pts/` with `ens/runs/<run>/meta.json` and `ens/latest.json` (written last), built by `.github/workflows/ens.yml` at 08:17 and 20:17 UTC, separate from the IFS run so a failed ensemble build cannot touch it. The meteogram strip uses the ensemble only when it was computed for the IFS run on screen. The rain system panel draws one box per window from an ensemble run within 18 hours of the map's run and names that run; beside the boxes it marks the map run's own 3 h rain summed over the same window, only when that run covers all of it.

**Limits to state wherever it is shown.**
- Outside the calibration below, raw ensemble frequencies: a "40 %" is not a measured 40 % chance of rain.

**Calibration (v3, table `pipeline/ens_qm_table.json`, id `qm-1`).** For 12 S to 8 N, 92 to 142 E and the windows ending 24 and 48 h, every member's 24 h total is quantile mapped (one rising function for the whole area, so member order is kept) before the chances and percentiles are taken. Fitted on 00 UTC runs of June, August and October 2026 against the IMERG Late V07 satellite estimate (not gauge truth); judged on July, September and November 2026: CRPS 2.58 to 2.40 mm, 10 mm Brier skill 26.7 to 27.7 %, 1 mm 8 to 36 %, share of observations below the 10th percentile 34 to 8 %. Limits: the 50 mm chance is no better and slightly worse (Brier skill 2 to -3 %); 14.9 % of observations fall above the 90th percentile; on December 2026, not fitted, mean rain came out 29 % above observed; nothing beyond 48 h, outside the area or in January to May is calibrated or tested; one fit, no rolling refit yet. The map, the rain systems and the single forecast stay raw.
- A 28 km cell, not a village or a field; local showers and terrain effects are not resolved.
- 50 members give coarse steps (2 % each); the 50 mm chance is noisy when only a few members reach it.
- Not a hazard or loss estimate. It says how likely rain amounts are, not what harm follows.
- Not verified against observations by Klimatikal. No station or CHIRPS reliability check has been run, and no skill score is claimed.
- One run: the next run will change the figures.
- Sample size: windows near 120 h are the least reliable.
