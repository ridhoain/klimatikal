# Satellite layer (Himawari-9 infrared)

Back to the [README](../README.md).

`pipeline/himawari.py` builds the newest complete 10-minute full-disk scan of
band 13 (10.4 µm) from the public NOAA copy of JMA's Himawari-9 data
(`s3://noaa-himawari9`, anonymous), reprojects it to Web Mercator over
80–165°E, 25°S–25°N, and publishes `sat/ir/<time>.webp` plus `sat/manifest.json`
(manifest last) to the same R2 bucket as the forecast. `.github/workflows/satellite.yml`
runs it every 10 minutes. Its dependencies (satpy) are in
`requirements-himawari.txt`, separate from the forecast job's. The colour table
travels in the manifest, so the legend is drawn from the numbers that coloured
the image. Credit: Himawari-9 (JMA), via NOAA Open Data.

    python3 himawari.py --dry-run --dest ../web/data    # local test, no R2

# Global mosaic (Himawari-9 + GOES-West + GOES-East)

`pipeline/satglobal.py` merges band 13 from Himawari-9, GOES-18 and GOES-19
(all public NOAA buckets) into one Web Mercator mosaic, 60°S–60°N, cut into four
longitude tiles, and publishes `sat/ir_g/…webp` plus `sat/global.json`
(`.github/workflows/satellite-global.yml`, every 10 minutes, dependencies in
`requirements-satglobal.txt`). Each pixel comes from the satellite looking most
nearly straight down on it. Roughly 0°E–65°E (Africa, Europe, the western Indian
Ocean) has no coverage until Meteosat is added (EUMETSAT account and licence
check needed). The site reads `sat/global.json` first and falls back to
`sat/manifest.json`, so `satellite.yml` can be retired once the mosaic is proven.

    python3 satglobal.py --dry-run --dest ../web/data  # local test, no R2
