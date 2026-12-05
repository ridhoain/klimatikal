# Tropical systems (JTWC)

Back to the [README](../README.md).

`pipeline/jtwc.py` reads the Joint Typhoon Warning Center's public text products
(the ABPW10 and ABIO10 outlooks, formation alerts, and tropical cyclone
warnings) and publishes one small file, `tropical/tropical.json`, every 30
minutes (`.github/workflows/tropical.yml`; only `boto3` is needed). The page
draws invests as rings coloured by development chance and warned cyclones as
discs coloured by intensity, with past track (solid) and JTWC forecast track
(dashed); a click opens the details. The Storms button in the layer bar (or
`#storms=0`) hides it.

JTWC publishes no past track, so each run adds the newest position to the
previous file's. If JTWC is unreachable the job exits without touching the
last good file. Parser tests use saved real text in `pipeline/fixtures/jtwc/`:
`python3 -m pytest pipeline/test_jtwc.py`. JTWC products are US Government
works; the credit line names JTWC while the layer is on.

# Atlantic and eastern Pacific (NHC), with post-tropical cyclones

`pipeline/nhc.py` (same workflow, own step, so one source failing does not stop the other) reads the National Hurricane Center's `CurrentStorms.json` and, for each storm, the forecast positions from its linked forecast/advisory bulletin. It publishes `tropical/nhc.json` in the same shape as `tropical.json`, with `"src": "NHC"`; the page loads both files and merges them, so either can be missing. Storms of class `PTC` (post-tropical cyclone or remnants, the stage where a hurricane becomes an extratropical low and NHC is still issuing advisories) are flagged `"pt": true`, and their forecast points `"xt": true`; their pop-up says so and points to the Lows layer for the model's own track. `CurrentStorms.json` is empty when nothing is active (as when this was written), so the tests use a real archived bulletin (Post-Tropical Cyclone Lee, 2023-09-17) with the JSON wrapper rebuilt from NHC's documented format: `python3 -m pytest pipeline/test_nhc.py`. NHC products are US Government works; NOAA/NWS names and logos are not to be used without permission, so the credit line names the National Hurricane Center only as the data source. Not yet checked against a live active storm; the JSON field names follow NHC's 2019 reference (`latitude_numeric`, `movementSpeed` in mph) and the reader also accepts the camelCase variants.
