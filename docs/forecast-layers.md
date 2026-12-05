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
