# Presets

Back to the [README](../README.md).

A preset is one information goal as a stack of layers drawn bottom to top, the
`PRESETS` table in `web/map.js`. Each entry is a `fill` (a colour field, its
colours in `RAMPS`), a `contour` (isolines of a layer) or `particles` (the wind
streaks); `main` is the layer the key, hover value and coast colours follow, and
`notes` are the key lines for layers with no colour bar. Picking a plain layer
button clears the preset and the page behaves as before. A preset is offered only
when the run holds every layer it needs, so an older run still loads. The choice
is in the URL as `#preset=<id>`.

| id | question | stack |
|---|---|---|
| `heat` | How hot does it feel outdoors? | UTCI (sun / shade toggle); hatched where wet-bulb is 31 °C or more (Stull; not WBGT); dotted where the estimated UV index is 11 or more (extreme; cloud-adjusted from the forecast radiation, haze and smoke not modelled); cloud haze (less sun); wind |
| `synoptic` | What is the big-picture pattern? | precipitation rate (mm/h, from the 3-hour totals) on a white map (same colours as the Precipitation layer, continuous colour bar), sea-level pressure isobars (blue low, red high) with values on the lines and H / L at the centres, 850 hPa wind |
| `convection` | Where is deep convection more or less active than usual? | a clean white map: shading is the observed OLR anomaly, isolines are the MJO, Kelvin, equatorial Rossby and mixed Rossby-gravity waves (one switch each, plus Shading and Monitor); the MJO monitor's Hovmöller panel and day picker (offered only once `olr/manifest.json` is published); no forecast layers |
| `astro` | Where is the sky good tonight? | total cloud cover (overcast is the strong blue, clear sky fades to black at 0 %); light glow from VIIRS night lights (Light pollution button); OVATION aurora probability (Aurora button); an always-on mask that whites out the part of the map still in daylight (lighter veil for twilight); Day/Night lines with an 18° astronomical-night line and the Moon's rise/set line and phase icon |
| `hike` | How is the weather on the mountains? | the height of the ground as a cartoon-bright colour map in flat bands (green below 200 m up to white above 4,000 m; the sea left plain), with the terrain relief on top and dark wind streaks over it; 72 mountain markers (kegunung.id list) coloured by the worst of five hazards at the time on the slider; a click opens the docked side panel |

**Mountain hiking (`hike`).** **The map** shows two things and nothing else: (1) the height of the ground as colour, a MapLibre `color-relief` layer (`terrain-colour`, added in `ensureTerrain()` under the weather layer) on the same AWS Terrarium terrain source as the hillshade, in flat bands from `TERRAIN_COLOURS` in `map.js` (the key is built from the same table); sea level is left unpainted, so land at exactly 0 m shows as unpainted specks along some coasts; the hillshade (`terrainAlways`) sits on top as relief. (2) The model's 10 m wind as dark streaks with a light edge (`stack` item `ink`, `halo`, `strong`, `length`), drawn by the weather layer between the colour and the hillshade. (3) Volcanic SO2, when `so2/manifest.json` is published: a dark violet shade over the colour and under the streaks, drawn only where the column is 1 DU or more (transparent below), from the CAMS global forecast variable `total_column_volcanic_sulphur_dioxide` (kg m-2 converted to Dobson units, 0.4 degree grid, five days, CC BY) built twice daily by `pipeline/so2_cams.py` and `.github/workflows/so2.yml` (secret `ADS_API_KEY`), one Web Mercator image per 3-hourly step plus `so2/points.json` (the largest column within one cell of each summit). It is a model forecast, not a satellite measurement and not an official alert; the panel has a Volcanic SO2 tile in the hazards grid beside UV, not part of the overall level (Detected from 1 DU, Elevated from 5, High from 20, wording ours) and the legend a row. The CDS-style request keys were not checked against a real ADS download when this was written. No weather fill and no hatching: the earlier UTCI and rain drawing (and the `utci_hike` ramp) was removed on 18 December 2026 at the user's request; feels-like, rain, cloud and UV stay in the panel hazards, and the panel's own height adjustment to the summit does not depend on the map. The place values and the readout follow the wind layer (`main: "wind"`). Lightning potential was tried (a CAPE times convective-rain proxy) and dropped on 18 December 2026. **The mountain panel** runs in this order: header and overall level, volcano status, then a time selector (the days ahead and every 3-hourly step of the chosen day, night included and paler, are buttons that move the map's time slider, so the whole panel and the map follow), then the hazards at that time and the cells around the mountain. The header reads "<level> risk for mountain hiking", then a one-sentence meaning (`LEVEL_MEANING`), the main concern and the lesser ones as coloured chips (`concerns()` in `hiking.js`), and a small note (`LEVEL_NOTE`: a hazard level for a hiker, not a probability and not an official warning, one input to the decision to go). Its header is a real photo when `web/hiking/photos.json` has one (36 of the 72 mountains today; the rest keep the silhouette), with the author and licence behind a small (i). The photos are Wikimedia Commons images (CC0, public domain, CC BY or CC BY-SA) chosen from each mountain's Wikidata main image and kept only where the file name names the mountain; they are linked from `upload.wikimedia.org` (allowed in the CSP), not copied, and a few credit an unknown author. It needs only the run's point tiles (`manifest.points`, the ones the meteogram reads) plus the static model orography; its storm hazard is still inferred from forecast rain, not from the lightning layer. Nothing is requested until the preset is chosen, and then only for the mountains in view. The 72 mountains are `web/hiking/mountains.json` (name, summit coordinates, elevation, province and time zone, taken from kegunung.id on 18 December 2026; **permission and attribution for that list are not confirmed**). The rules are in `web/hiking.js`, plain functions tested with `node --test tests/hiking.test.js`; `map.js` only draws. Each hazard is Low, Moderate, High or Extreme at the nearest forecast step to the slider:

| hazard | rule (ours, not an official warning, unvalidated) |
|---|---|
| Storms and lightning | rain in the 3 h either side: 3 / 8 / 20 mm per 3 h from 11:00 to 21:00 local, 5 / 12 / 30 outside those hours. Rain is the only storm signal the model gives; there is no lightning or CAPE field |
| Cold and wind chill | summit air temperature = model 2 m temperature minus 5.8 °C per km times (summit height minus the model's cell height, at most 3500 m; the lapse rate is `LAPSE_T` of `terrain_adjust.py`), then the Environment Canada / NWS wind chill (10 m wind, 10 °C or below); feels-like at or below 10 / 4 / -2 °C, plus one level when it rains and feels below 15 °C |
| Fog and visibility | Moderate: cloud cover 98 % or more with 1 mm or more of rain in 3 h; High: the same with 5 mm or more. Cloud cover alone is not used because the model's cover is near 100 % most of the time in the wet season; it stands in for fog, the model has no fog or cloud base |
| Heavy rain and trails | the worse of the 3 h rain (5 / 15 / 30 mm) and the last 24 h total (30 / 50 / 100 mm; 50 and 100 are the floors of BMKG's daily "lebat" and "sangat lebat" classes) |
| UV | the run's UV index times (1 + 0.10 per km of summit height): 3 / 6 / 11 |

Overall is the worst hazard, except that UV counts at most as Moderate: at height in the tropics the UV index is 6 or more at almost every sunny midday, which would colour most days High, and UV is the hazard you can fully prepare for. **Thresholds were loosened on 18 December 2026**: the first set rated 72 % of hiking-hour forecasts High and 22 % Extreme (cloud cover was above 90 % about 86 % of the time and counted as fog), which told a hiker nothing. On the same week of IFS data over 36 mountains the new set gives about 13 % Low, 43 % Moderate, 38 % High and 6 % Extreme, higher in the afternoon storm hours. That week is wet-season data and the bars are still ours, not validated against observations. The cold row says "not available" when the orography image cannot be loaded (and under AIFS, whose orography differs); the UV row when the run has no UV index. The panel is a white, docked, full-height column on the right (the map narrows beside it; on a phone it is a sheet): overall level, one tile per hazard, the hours of the local day as a bar chart (the next day once it is past 19:00 local), and the days ahead. **Markers** are a single cone, the shape of an Indonesian summit. **Around the mountain:** a mountain is not a point and its flanks differ (windward wetter, lee drier), but the grid is 0.25° (about 28 km) and cannot see slopes. On selection the panel therefore also loads the eight cells around the summit's own cell (`sidePoints`, `sides` in `hiking.js`) and draws them as a compass: each wedge is coloured by the worst of storms, fog and rain in that cell, with its rain in mm per 3 h. The windward side is outlined, taken from the 10 m wind at the summit's cell (a rule of thumb, shown only above 10 km/h). It describes the weather around the mountain, not on its slopes; the marker colour stays the summit cell's. **Volcano status:** 27 of the mountains carry a `volcano` name (our list of well-known PVMBG-monitored volcanoes, not checked against PVMBG's register). The panel shows PVMBG's alert level (1 Normal, 2 Waspada, 3 Siaga, 4 Awas) from `web/hiking/volcano-status.json`, entered by hand from the official source with `python3 ops/volcano_status.py slamet 2` (`--list`, `--date`, `--clear`; the file is `status: { "<id>": { "level": 2, "updated": "YYYY-MM-DD" } }`, and a test rejects a bad entry), with its date and a warning once it is over 3 days old; the file is empty today, so the panel shows no level and links to MAGMA Indonesia. Waspada raises the marker to at least Moderate, Siaga and Awas to Extreme. **MAGMA's `robots.txt` disallows automated access, so nothing may scrape it:** the status needs PVMBG's permission or a person typing it in. A collapsible "How the levels are set" in the panel lists each hazard's four bands, from the `BANDS` table in `hiking.js` (keep it in step with the rules above). `#mt=<id>` opens a mountain. Limits stated in the panel: 0.25° grid (about 28 km), 10 m wind understates a ridge, not a go or no-go, trail status and permits come from the park authority and kegunung.id.

**Stargazing (`astro`).** It needs only the `cloud` layer from the run; the two overlays are separate files and a button appears only when its file loads. The preset forces the Day/Night lines on while it is selected (`astro: true`), adding the violet 18° line, the Moon line (ticks on the side where the Moon is down) and a 16-phase Moon icon at the sub-lunar point; the Moon is computed in the browser (`moonAt`, Meeus' abbreviated series, about half a degree, no pipeline data). Each overlay has a colour legend, and hovering the aurora opens a pop-up with its chance and where to look, and hovering a day/night, twilight or Moon line explains it in a sentence. Hover reads "Astronomical night · sun −58° · Moon down, 11% lit", plus aurora % and the light-glow class where those are on.

- *Aurora*: `pipeline/aurora.py` reads NOAA SWPC's OVATION grid and Kp every 15 minutes (`.github/workflows/aurora.yml`) and writes `aurora/ovation.png` (360 x 181, value 0 to 100 in R) and `aurora/aurora.json` (JSON last). OVATION is a nowcast for about the next hour, so the page shows it only within 3 hours of its `forecast_time` (`ASTRO.auroraWindowH`); outside that the button is dimmed. Tests: `python -m pytest pipeline/test_aurora.py`.
- *Light pollution*: `pipeline/darksky.py` turns an annual night-lights GeoTIFF into `darksky/lights.png` (0.1°, value in R) and `darksky/darksky.json` (`units` says how to decode it). The default source (`--kind harmonized`) is the Li et al. harmonized DMSP + VIIRS series, 1992 to 2024, CC BY 4.0, no login, about 30 MB a year from <https://doi.org/10.6084/m9.figshare.9828827> (`Harmonized_DN_NTL_<year>_simVIIRS.tif`). It is a 0 to 63 index on the old DMSP scale, not radiance, with city cores saturated at 63, and covers 75 N to 65 S; the page therefore names classes (Dark, Faint glow, Moderate, Bright, Very bright, City centre) and quotes no number. `--kind vnl` still reads the EOG VNL v2.2 radiance composite (log scale, `units: "nw"`, never run on a real file). It is static: rerun when a new year is published, then upload `darksky/`.

        python pipeline/darksky.py --src Harmonized_DN_NTL_2024_simVIIRS.tif --year 2024 --dest ../web/data

  Run on the 2024 file it takes 6 s and 1.3 GB and writes a 0.56 MB image. The glow is spread with a 0.25° Gaussian, so this is a **light-pollution proxy, not sky brightness or a Bortle class**: it understates the glow of a big city far away. `--synthetic` makes a made-up field for testing (flagged `"synthetic": true`; never publish it). A Falchi-style propagation model would be the upgrade.
- Both overlays are drawn under the weather layer as MapLibre image sources (a PNG data URL from a canvas, projected to Web Mercator), so cloud veils them. A canvas source lost the transparency, hence the data URL.
- Tests: `python -m pytest pipeline/test_darksky.py` (block reduction, spread, both encodings, the harmonized reader on a synthetic raster).

The heat preset reads `utci_sun` / `utci_shade`, computed in `pipeline/thermal.py` (ERA5-HEAT-style mean radiant temperature from the accumulated `ssrd`, `ssr`, `strd`, `str`, then pythermalcomfort's UTCI). Checked against ERA5-HEAT for one day (see [`utci-validation.md`](utci-validation.md)): daytime UTCI in sun is about +0.8 °C warm, RMSE 1.4 °C; shade mode has no reference. Step 0 has no radiation window and carries no sun term. `wetbulb` and `uvi` come from the same module. UV is clear-sky UVI (12.5 mu0^2.42 (O3/300)^-1.23, ozone fixed at 255 DU) times the ratio of forecast to Haurwitz clear-sky radiation; `UVI_SCALE` and `CLOUD_K` in `thermal.py` are the tuning knobs, and it has not yet been compared with BMKG or satellite UV. A run without the UTCI layers falls back to the older `heatlegacy` preset (NWS heat index).

Two pipeline consequences. `heatindex` is derived in `encoding.py` from the 2 m
temperature and dewpoint (`2d`), so the map and the hover value read the same
bytes; it is the shade, light-wind NWS index, and full sun adds several degrees.
`msl` is 16-bit, because isobars drawn from 8-bit pressure come out as thick
bands in the tropics (a dozen distinct levels over 20 x 30 degrees). The
synoptic preset also uses 850 hPa wind (`wind850`); the pressure-level wind is a second request per step
(`levtype=pl`). The contour numbers and the H / L markers are not drawn by the
shader: the page traces the same pressure field on the CPU (`traceContours`,
`findExtrema` in `web/map.js`) and gives MapLibre lines and points to label.
An H / L is the biggest or smallest value within 4 degrees and at least 1.5 hPa
off the surrounding ring; over high ground sea-level pressure is a reduction to
a surface below the terrain, so centres there are not physical.

The Day/Night button (time bar, next to Local / UTC; `#night=1`) shows where it is day and night, as
lines only so no weather colour is tinted: a solid terminator with ticks on the
dark side, dashed civil (6°) and nautical (12°) twilight lines, and a sun at the
point where it is overhead. It is computed in the browser from the date of the
time being shown (no pipeline data), follows the time slider, and adds
"Day / Twilight / Night · sun elevation" to the hover box.

Mean sea level pressure over high ground (Tibet, the Andes, Greenland,
Antarctica) is the surface pressure reduced through kilometres of rock, which
turns terrain roughness into pressure noise. The pipeline therefore blends `msl`
into a heavily smoothed copy (2.5 degrees) where the surface pressure is below
930 hPa, fully below 830 hPa, using `sp` of the first step so it does not
flicker (`smooth_over_terrain` in `encoding.py`, revision 7). Lowlands are
untouched. The browser also blurs the isobar field by 3 grid cells (`ISO_BLUR`).

Wind streaks in Synoptic overview are coloured by the sea-level pressure under their head (`tint` on the particles item), with the isobar colours, so a streak shows which isobar it is on; they are one pixel wide inside a light edge so the colour holds on dark and light cloud. Isobars themselves are plain coloured lines.

A preset with `lightBase` (Synoptic overview) switches the map to white: black coast with a soft shadow, dark place names with white outlines, dark wind streaks, and darker isobar colours so they read on white. Other presets keep the dark map.

The wind icon at the end of the layer bar turns the wind streaks on or off for any layer (`#wind=0` when off).

The contour shader interpolates pressure by hand on exact texel centres and takes the line width from the change per grid cell; the hardware filter's 8-bit weights broke flat-field isobars into dashes when zoomed in.

Fronts (Synoptic overview, `fronts: true`): `pipeline/fronts.py` finds them in the 850 hPa wet-bulb temperature (thermal front parameter, Hewson 1998), one GeoJSON per step at `runs/<run>/fronts/fNNN.json` (`fronts: true` in the manifest). The wind across the front decides cold (triangles) or warm (semicircles); a slow front close to a deep low is drawn occluded (both symbols, alternating), which is an approximation. Each line is stored with the side the front moves towards on its left, so the map's line-placed symbols point the right way. Thresholds (2 K per 100 km, about 700 km long, poleward of 10 degrees) are at the top of `fronts.py`. Runs built before revision 8 have none and just show no fronts. The same file carries two kinds of plain black line, with no symbols: the monsoon trough (long faint dashes; where the smoothed 850 hPa westerlies turn to easterlies with latitude, within 20 degrees of the equator) and pressure troughs (short dashes; the axis of strongest upward curvature of the smoothed sea-level pressure, 15 to 70 degrees latitude, off high ground). The front icon beside the cyclone button turns them on or off (`#fronts=0`), and hovering a line explains that kind of front. The symbols are sized to match the thin isobars.

Lows (Synoptic overview, `lows: true`): `pipeline/lows.py` takes the minima of the smoothed sea-level pressure (reusing `find_lows` from `fronts.py`, 25 to 85 degrees latitude), refines each centre on the 0.25 degree grid and joins them from step to step by nearest neighbour (at most 110 km/h plus 150 km of slack, one missed step allowed). A track that never gets to 1000 hPa or lasts under 3 steps is dropped. One file per run, `runs/<run>/lows.json` (`lows: true` in the manifest, revision 11): `{tracks: [{id, min_hpa, min_step, pts: [[step, lon, lat, hpa], ...]}]}`, deepest first. The Lows button (off by default, `#lows=1`) draws a dot with the central pressure at the current step, the path so far solid and the forecast path dashed; clicking a dot gives its deepest pressure and time. The lows carry no names. `web/named-storms.json` is kept by hand (no scraping: the names are copied from the Met Office, Met Éireann and KNMI announcements, which also carry the season's list of 21 names): when a storm is named, add `{"name": "Chloe", "by": "Met Office", "time": "2026-11-25T06:00:00Z", "lon": -12.5, "lat": 55.0}` to `storms`, the centre's position at that time from their warning. The page gives the name to the track that passes closest to that point (within 110 km/h of travel since then plus 300 km) and shows "Storm Chloe" with the pressure; no rebuild is needed, only a push of that file. Until a storm is named, `storms` is empty and every low is unnamed.

Presets are listed in the order given by their `order` (Synoptic overview first).

A preset can also carry `hazard`: warning triangles where its field reaches a
named level of the ramp's `marks` (Heat stress: Danger, 41 °C; purple triangle
from Extreme danger, 54 °C). The browser bins the visible cells into blocks of
about 44 screen pixels, joins hot blocks that are close, and draws one triangle
per joined area with its peak value, so areas merge as you zoom out and split as
you zoom in. The legend marks, the hover danger text and the triangles all come
from the same `marks`. Heat index is reached only through the Heat stress
preset (it has no layer button of its own).

The legend is one column. A preset's plain-language reading (`explain`) stays
hidden until the "i" on the legend is pressed (remembered per browser), a
preset's colour keys for layers without a bar (`keys`) get a
box of their own, and a ramp with `marks` (the heat index) draws its named
thresholds across the bar.

These are REVISIONs 4 to 6, so already-published runs rebuild once.

    cd pipeline && python3 build_run.py --dry-run --steps 0,3,6,9,12 --dest ../web/data/preset-test
    # then open http://localhost:8000/?data=./data/preset-test#preset=heat

The volcano section also links to the Smithsonian Global Volcanism Program's current-eruptions page (a plain link, added 18 December 2026). Its `robots.txt` disallows Claude and other AI crawlers and reserves AI-use rights, so nothing is fetched from it; the same holds for VolcanoDiscovery and MAGMA Indonesia.
