# Tiling the wind picture (plan)

Why: every layer (`encoding.py`) is one 1440 x 721 image per step, global, even
though the map almost always shows one region (Indonesia/SE Asia, or a single
mountain). Windy loads faster partly because it does not ship the whole world
for a regional view. Ainur asked to tile the wind data instead of one big
picture (28 December 2026); this plan scopes a first step.

## Current architecture (why this is not a one-line change)

`map.js#textureFor` loads one global image per layer per step and uploads it
as a single `gl.REPEAT` texture (`web/map/gl.js`). REPEAT is load-bearing:
the shader maps lon/lat to UV across the whole -180..180 / -90..90 grid, so
panning, the 3D globe, and `worldShifts()` (repeated world copies when zoomed
out) all fall out of hardware texture wrap for free, with no refetch. Tiling
by viewport breaks that trick unless the replacement still hands the shader
one continuous texture.

Precedent already in the repo: `pipeline/pointseries.py` tiles this same
global grid for the meteogram's point lookups (`TILE_DEG = 10`,
`TILE_CELLS = 40` at 0.25 degree, 19 x 36 tiles), fetched one at a time per
point click. That is a different consumption pattern (one tile, a time
series) from what the map's shading and particle layer need (a continuous
field over whatever is on screen), but the grid itself is reusable.

## V1 scope

- **Layers:** `wind` and `windspeed` only (what was asked; also the two
  biggest payloads — see `encoding.py` REVISION 19 notes, about 0.8 MB each
  per step before this change). Other layers (temp, precip, cloud, msl) stay
  as one global image for now; revisit after measuring the real saving.
- **Grid:** reuse `pointseries.py`'s `TILE_DEG=10`, `TILE_CELLS=40` constants
  so there is one tiling scheme in the codebase, not two. (Worth measuring
  whether 10 degrees is the right tile size once real byte counts are in;
  not decided yet.)
- **Pipeline (`pipeline/wind_tiles.py`, this step):** slice the existing
  `wind` and `windspeed` RGBA arrays (before PNG/WebP encoding) into the same
  tile grid and publish each tile as its own WebP file under
  `runs/<run>/tiles/<layer>/<step>/<ty>-<tx>.webp`, **alongside** the
  existing full-image files, which stay published unchanged. The manifest
  gains a `"tiles"` block per tiled layer (`tile_deg`, `tile_cells`, grid
  size) so an old page (cached, or a data customer) keeps working exactly as
  before, and nothing is removed until the browser side is live and checked.
- **Browser (not built yet, next step):** on load, find which tiles
  intersect the current view bounds plus a margin, fetch only those, and
  mosaic them (canvas `drawImage`) into one offscreen canvas sized to their
  combined bounds — then hand that canvas to the existing `texture()` call
  exactly as today. Same shader, same decode, same `REPEAT`; only the extent
  is a sub-region instead of the whole globe, so the shader's lon/lat-to-UV
  mapping needs to take the mosaic's actual bounds instead of a fixed
  -180..180 / -90..90. Re-fetch and rebuild the mosaic on pan/zoom past the
  loaded extent (debounced). Fall back to the full tile set (today's bytes,
  cached per tile) once the view already spans most of the globe (far
  zoom-out, globe spin), so that case does not regress.

## Open, not decided

- Whether 10 degree tiles are the right size (tune once real payloads are
  measured against a few representative viewports: Java at the default zoom,
  a single mountain, the whole-Indonesia view).
- Prefetch margin and how eagerly to refetch while panning.
- Whether `REPEAT` wrap for world copies is kept by fetching the same tiles
  again at a shifted UV offset, or handled another way; current code gets
  this for free from one global texture, so this needs real testing on the
  globe view, not just the flat map.
- This step does not add a coarse-to-fine (low-res-first) pyramid; it only
  reduces the area fetched, not the resolution. A true multi-resolution
  pyramid, closer to what mature tile-based map products use, is a separate,
  larger step and not in this v1.
- Which other layers (temp, precip, cloud, msl) should follow once this is
  proven; not decided.

## What was built (browser side)

Decided against reparametrising the shared `dataUV()` GLSL function (used by
every layer, the particle shader and the cursor readout): too much blast
radius for a v1. Instead `map.js` still hands the shader one texture sized
like the global picture (so `dataUV()`, `REPEAT`, the globe mesh and
`worldShifts()` need no change at all), but for `wind` and `windspeed` that
texture is now built from only the tiles the view needs, mosaicked onto an
offscreen canvas (`App.tiledMosaic`), instead of fetched as one file. The
pure tile geometry (which rectangle a view needs, which tiles that is, a
tile's address, a mosaic's starting colour) lives in `web/map/tiles.js`,
unit-tested in `tests/tiles.test.js` (12 tests) without any DOM or map
object, the same way `web/map/quality.js` is tested. `App.sourceFor()` is the
one place that chooses the tiled path or the old single-picture path, used
by both the GPU texture loader (`textureFor`) and the hover/place-value
reader (`probeSurface`), so both read the same tiles. `App.refreshTiledCoverage()`,
called on `moveend`, drops a cached texture whose mosaic no longer covers the
view, so panning fetches only the newly-needed tiles (already-fetched ones
are cached in `App.tileImages` and cost nothing to redraw).

Falls back to the exact old single-picture fetch, unchanged, for: any other
layer, an older run with no `"tiles"` manifest block, the 3D globe (no flat
lon/lat rectangle to tile), more than one world copy on screen, or a view
wide enough to need almost every tile anyway (`desiredTileRect` returns null
in all of these). `fetchFirstFrame`'s warm-up fetch is skipped for a tiled
layer, since the map (and so the view) does not exist yet at that point to
pick tiles for; it no longer fetches the old global picture either, since
`textureFor` will not use it.

## Checked

Built a throwaway local fixture (`pipeline/encoding.py` + `wind_tiles.py`
against a synthetic wind field, not committed) and served `web/` on
127.0.0.1 in the browser pane:

- Default Java-ish view, flat map (`#globe=0`): only the tile rectangle the
  view needs is fetched (confirmed in the network log: rows 6-12, columns
  26-33, not all 19 x 36), for both `wind` and `windspeed`, both the shown
  step and the one step prefetched ahead for playback. Map drew, particles
  moved, no console errors, no "field picture failed" report.
- Panning east (Papua New Guinea into view): only the two newly-needed
  columns were fetched over the network; the already-covered tiles were not
  refetched, and the picture stayed continuous (no seam, no blank patch) at
  the old mosaic's edge.
- Hover readout: the value shown (8.8 m/s at one point) matched the pipeline's
  own `encode`/`decode` round trip for that pixel to the decimal shown,
  confirming the mosaic the shader and the CPU readout both use holds the
  same bytes a reconstructed global picture would.
- Globe view (no `#globe=0`): the fallback engaged (all 19 x 36 tiles
  fetched, as the single global picture always implied in bytes); map drew,
  particles moved, no errors.

Not checked: a real forecast run (the fixture is synthetic; no pipeline run
has actually produced `tiles/` on data.klimatikal.com yet), a real phone or
Safari, the antimeridian case (a view currently split across 180°E/W), nor
whether the byte savings on the regional view are as large in practice as
the tile count suggests (that needs real file sizes from a real run).

## Open, still

The items above ("Open, not decided") stand, plus: whether panning should
union newly-needed tiles with the still-needed old ones instead of treating
any change as a full miss (current code re-decides the whole rectangle and
drops the cached texture on any change, which is simple and correct but
redraws more than strictly needed); and the real byte count from a live run,
to check 10 degree tiles are the right size.

## Extending to other layers (28 December 2026)

Asked the same day: extend tiling to the other 14 layers (temp, precip,
cloud, msl, utci_sun, utci_shade, wetbulb, uvi, heatindex, ptype, lcc, mcc,
hcc, wind850). The pipeline (`write_tiles`/`tiles_meta`) and browser
(`sourceFor`/`tiledMosaic`) code is generic, so this is close to a one-line
change (widen `TILED_LAYERS` in `wind_tiles.py` and in `map.js`) — but a live
run publishes 49 steps, so every layer added means another 49 x 684 = 33,516
tile files per run on top of the roughly 67,000 wind and windspeed already
add (16 layers in all would be about 536,000 tile files a run, 8 times
today's count). Decided to hold off: wait for a real run to publish wind and
windspeed tiles and measure the actual byte savings and the pipeline's extra
upload time and R2 write cost from that first rollout, before multiplying
file counts further. Not done, not scoped further yet.

## The serial uploads blocked every run after merging (28 December 2026)

`write_tiles` uploaded each of the 19 x 36 = 684 tiles for a layer's step
one at a time (one `sink.put`, one `boto3.put_object`, per tile) — 1,368
serial network round trips per step for the two tiled layers, 67,032 for a
full 49-step run. Before PR 173 a full run finished in 55 to 87 minutes;
measuring a run after the merge found it still on the 8th of 49 steps after
80 minutes (about 11.4 min/step against roughly 1 to 1.8 min/step before).
`pipeline.yml`'s `build` job has `timeout-minutes: 90`, so every run after
the merge (four in a row, confirmed by their build-step timestamps: 89m39s,
89m40s, 89m41s, 89m45s) was killed by that timeout mid-download of a later
step, not by a concurrency cancellation or an R2 error. No run published
`tiles/` until this was fixed.

Fixed the same day: `write_tiles` now uploads a step's 684 tiles through a
16-worker `concurrent.futures.ThreadPoolExecutor` (`UPLOAD_WORKERS` in
`wind_tiles.py`) instead of one at a time; boto3 clients are documented safe
for concurrent calls, so every tile shares the one client `Sink` already
holds. `test_wind_tiles.py`'s upload tests no longer assume a fixed call
order (uploads can finish in any order now) and two new tests check that
uploads actually overlap and that `max_workers` is respected.

## Confirmed on a real run, and a dispatcher/schedule race noticed (29 December 2026)

The thread-pool fix (PR 176, squash commit `10aed9e`, merged 01:05 UTC) was
confirmed on a real production run the same day: it finished in 80m03s,
under the 90-minute limit, and that run's manifest carried a `"tiles"`
block for both `wind` and `windspeed` for the first time. A sampled tile
near Java was 1,234 bytes (`wind`) and 1,540 bytes (`windspeed`) against
548,666 and 843,500 bytes for the same step's global picture, about 0.2 to
0.3 percent each - the expected saving, though not a full measurement of a
real browser session's total fetch.

Checking which run actually carried the fix surfaced a separate, open item:
the run that did it was not a dispatcher `workflow_dispatch` at all. It was
GitHub's own native `schedule` (cron) event, which started at 02:38 UTC,
hours after the fix merged and off any of the dispatcher's 00:45/07:45/
12:45/19:45 slots for this workflow. The dispatcher's own 07:45 UTC slot
did fire on time, but by then another native `schedule` run on the same
commit had already been running since 07:41 UTC, so the dispatched run just
queued behind it under `concurrency: {group: forecast, cancel-in-progress:
false}` and never did anything the earlier run had not already covered.

So `pipeline.yml`'s own `schedule:` cron trigger is still live alongside the
dispatcher that was built to work around GitHub's cron delay for this exact
workflow (see the dispatcher timing work elsewhere in this project's
status table), and the two can race: whichever lands first runs, the other
just queues (no duplicate run, thanks to the concurrency group, but the
dispatcher's intended precision is then moot for that slot). Not decided:
whether to drop `pipeline.yml`'s own `schedule:` trigger now that the
dispatcher covers it, so there is one clock instead of two unpredictable
ones competing for the same job. Not changed, not investigated further.

## A second cause of the same timeout: download retries (29 December 2026)

Two more runs on the same fixed commit (`10aed9e`) were cancelled at the
90-minute timeout later the same day: the 07:41 UTC native-schedule run
(90m17s) and the dispatcher's 07:45 UTC run, which queued behind it and was
then itself cancelled at 90m14s (see the dispatcher/schedule race above for
why both ran on the same commit). This was not the serial-upload bug again.

The successful 02:38 UTC run's own end-of-run timing line put upload at 67%
of the 78.8-minute total and download at only 12%, so a normal run already
has about 10 minutes of slack left in the 90-minute budget. `open_client()`
(`pipeline/build_run.py`) opens its `ecmwf.opendata.Client` with no retry
tuning, so on a connection error, timeout or 5xx with no server
`Retry-After` header, the library (`multiurl.robust`) waits a flat 120
seconds before every retry. In the cancelled 07:41 run's log, six of the
first ~12 steps took 230 to 520 seconds instead of the usual 80 to 130,
consistent with one to four of those 120 s waits — enough on its own to use
up the run's entire slack, even though nothing was actually broken.

Fixed the same day (PR 183): `open_client()` now passes
`retry_after=(10, 90, 2)`, so a retry starts at 10 s and doubles up to a 90
s cap instead of a flat 120 s every time; a server-supplied `Retry-After`
header still overrides this unchanged (`use_server_retry_after` stays
`True`). A test pins both values. Checked: `test_build_run.py`'s 18 tests
and `ruff` pass in a scratch venv matching `constraints.txt`'s
`ecmwf-opendata==0.3.35` and `multiurl==0.3.10`; the backoff schedule was
verified by reading `multiurl`'s `robust()` source, not by provoking a real
retriable response. Not checked: a real run with this change, or whether
download retries are ever the dominant cost on a run with much heavier
retries than seen so far (upload still dominates every normal run; this
only shortens the penalty when a download retry does happen).

## The regular layer uploads were still serial (29 December 2026)

Fixing the download-retry stalls (PR 183, above) still left the bigger
cost untouched: the same day's timing run put uploading at 67% of a run's
time against 12% for downloading, and the tile uploads (PR 176) were only
two of a step's roughly 16 layers. Every other layer's picture still went
up with one `sink.put()` at a time, waiting for each to finish before
starting the next.

Fixed the same day (PR 185): the per-step layer loop now encodes every
layer first (CPU-bound, already fast, left sequential), then submits each
layer's upload -- its picture, and for `wind`/`windspeed`, its tiles via
the existing `write_tiles()` -- to a 16-worker `ThreadPoolExecutor`
(`LAYER_UPLOAD_WORKERS`), one worker per layer, the same pattern
`wind_tiles.py` already uses for a single layer's 684 tiles. A failure in
any layer's upload still raises out of the pool before the manifest or
`latest.json` are reached, the same safety invariant a failing
`sink.put()` always gave. A new test
(`test_layer_uploads_overlap_within_a_step`) proves the uploads actually
overlap, the way `test_wind_tiles.py` already proves it for the tile
uploads. Checked: 19 `build_run` tests (18 before, plus the new one) and
the full `pipeline/` suite (366 passed, 1 skipped, 5 failed -- the same 5
pre-existing `netCDF4`-environment failures seen before this change, none
touching `build_run.py`) pass; `ruff` passes. Not checked: a real run with
this change, or whether 16 workers is the right number for roughly 16
larger picture files, as opposed to the 684 much smaller tile files PR
176 tuned that number for.

## Status

Plan written 28 December 2026. Pipeline tiling (`wind_tiles.py`) and the
browser-side tiled fetch (`web/map/tiles.js`, `map.js`) built, tested and
merged to `main` the same day (PR 173, squash commit `7bbddb2`). The serial
upload loop then blocked every run with a timeout (see above); the
thread-pool fix (PR 176, squash commit `10aed9e`) addresses that and was
confirmed on a real run 29 December 2026 (see above). A second, unrelated
timeout cause (download retries waiting a flat 120 s each) was found and
fixed the same day (PR 183, see above); a third fix the same day (PR 185,
see above) parallelises the regular per-step layer uploads, the bigger
share of a run's time. None of the three has yet been confirmed together
on a real scheduled run. Deciding whether to extend tiling to the other
layers still waits on measuring real byte savings from a full browser
session, not just a sampled tile. Open: the dispatcher/native-schedule
race noted above is unresolved.
