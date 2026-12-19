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

# Afternoon warm correction of the UTCI air temperature (prototype, off by default)

Over Indonesian land the IFS 2 m temperature runs too cold in the afternoon, even after the height adjustment. Against 110 NOAA ISD stations (2025; observation minus height-adjusted model): about +1.5 K at 13 local solar hour on the analysis, +1.8 K on day-1 and day-2 forecasts (steps 30 and 54), +0.5 K at 19 h, about 0 at 01 h and 07 h. The 13 h bias is steady across months (1.4 to 2.0 K), and a fixed offset fitted on the analysis cut the day-1 RMSE from 2.56 to 1.85 K on data it was not fitted on.

`pipeline/afternoon_bias.py` (`AFTERNOON_BIAS_VERSION`) adds a table-interpolated number of kelvin to the air temperature **before UTCI is computed**, when `build_run.py` runs with `--afternoon-bias`. Without the flag nothing changes: the images, the manifest and the guard that skips an already-published run are as before.

- **Where:** land only (weighted by the model's land-sea mask, fetched only with the flag), inside 95-141 E and 11 S - 6 N, tapering to zero over 3 degrees outside. Nowhere else was measured.
- **When:** by local solar hour (UTC + longitude / 15), linearly between four measured points (13.3 h: 1.7 K; 19.3 h: 0.5 K; 1.3 h and 7.3 h: 0).
- **What it touches:** the air temperature in the UTCI calculation only, so the sun and shade UTCI images, their +-1000 m terrain channels, the warning triangles and the meteogram UTCI all follow. Dewpoint, wind, the radiant load (Tmrt), wet-bulb, UV and the 2 m temperature layer stay raw. An afternoon cell near Semarang moves about +1.1 K UTCI in sun for 1.7 K of air temperature.
- **Recorded:** the manifest gains an `afternoon_bias` block (version, table, region); a run built with a different setting is rebuilt rather than skipped.

Caveats the Methods page must repeat: the stations are mostly airports, which read warmer than a vegetated grid cell, so part of the offset may be the stations; it is a temperature bias, not a UTCI bias; the table has four measured points and no fitted curve; one year, 110 stations.

To switch it on, add `--afternoon-bias` to the `python build_run.py` line in `.github/workflows/pipeline.yml` (the IFS build; AIFS has no UTCI); the next run publishes corrected UTCI. Nothing in the page labels it yet, so decide that (a credit line or a button) before switching it on.

# Ensemble rain chance (meteogram strip, definition `ens_rain v1`)

**What it is.** Under the main meteogram chart (IFS only, not Heat stress or AIFS) a strip shows, for each 24 h window of the run to 120 h, how many of the ECMWF ensemble's 50 perturbed members put at least 1, 10 and 50 mm of rain on that cell, and the 10th to 90th percentile of the 24 h total. It is the forecast's own spread of rain amounts, shown so that a single run is not read as certain.

**Source and licence.** ECMWF open data, ENS (`stream=enfo`, perturbed members `type=pf`, parameter `tp`), 0.25 degree, CC BY 4.0, attributed in the credits while the strip is on screen: Adapted from "ECMWF IFS Ensemble Forecast Data" by ECMWF, https://data.ecmwf.int/forecasts/. The control member is not used. The 00z and 12z runs only; the 06z and 18z runs have no ensemble strip.

**Definition.** For window end L (24, 48, ... 120 h): total per member = `tp(L) - tp(L - 24 h)` in mm (accumulated rain differenced, never below 0); chance of T mm = share of the 50 totals at or above T, in whole percent (the threshold is inclusive); percentile = linear interpolation across the 50 totals. One 0.25 degree cell (about 28 km), no smoothing. Code: `pipeline/ens_rain.py`, tests `pipeline/test_ens_rain.py`. Departure from ETCCDI: none of these are ETCCDI indices; the 1, 10 and 50 mm thresholds are ours (ETCCDI R1mm and R10mm count wet days from daily station-style totals, which these are not).

**Stages.** Raw: the `tp` byte ranges of the ENS files (never the whole 4.4 GB-per-step files). Standardised: image-oriented 721 x 1440 grids in mm. Derived: the six fields (chance of 1, 10, 50 mm; 10th, 50th, 90th percentile). Output: point tiles under `ens/runs/<run>/pts/` with `ens/runs/<run>/meta.json` and `ens/latest.json` (written last), built by `.github/workflows/ens.yml` at 08:17 and 20:17 UTC, separate from the IFS run so a failed ensemble build cannot touch it. The page uses the ensemble only when it was computed for the IFS run on screen.

**Limits to state wherever it is shown.**
- Raw ensemble frequencies, not calibrated, not corrected for local bias, so a "40 %" is not a measured 40 % chance of rain; ensembles are often over-confident on small scales.
- A 28 km cell, not a village or a field; local showers and terrain effects are not resolved.
- 50 members give coarse steps (2 % each); the 50 mm chance is noisy when only a few members reach it.
- Not a hazard or loss estimate. It says how likely rain amounts are, not what harm follows.
- Not verified against observations by Klimatikal. No station or CHIRPS reliability check has been run, and no skill score is claimed.
- One run: the next run will change the figures.
- Sample size: windows near 120 h are the least reliable.
