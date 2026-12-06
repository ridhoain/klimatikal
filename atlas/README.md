# Atlas Cuaca Indonesia

Source for `klimatikal.com/id/atlas-cuaca/` (Indonesian) and `klimatikal.com/en/atlas-cuaca/` (English). One JSON file per phenomenon in
`atlas/phenomena/`; the pages are generated from them.

```bash
python3 atlas/build_site.py                  # full build: Indonesian + English pages, sitemap (use this one)
python3 atlas/build_atlas.py                 # step 1 only: bilingual pages into atlas/.build/ (stdlib only)
python3 atlas/build_atlas.py --with-drafts   # a preview that also lists drafts in the index
```

It produces:

- `/id/atlas-cuaca/` and `/en/atlas-cuaca/`: the index, with compact cards you can filter and search,
  and a map of every pin;
- `/id/atlas-cuaca/<id>/` and `/en/atlas-cuaca/<id>/`: one full page per phenomenon (scientific text, local
  knowledge, sources, location map, link to the weather map).

## Adding a phenomenon

Copy `phenomena/angin-bahorok.json`, rename it to the new slug, and edit. The
file name must equal `id`, and it is the page address: `id` `angin-bahorok`
becomes `/id/atlas-cuaca/angin-bahorok/` and `/en/atlas-cuaca/angin-bahorok/`. Use lowercase letters, digits and hyphens.

| Field | Notes |
|---|---|
| `id` | slug, same as the file name |
| `status` | `draft` or `reviewed` |
| `name_id`, `name_en` | required |
| `name_local` | local-language name, or `null` |
| `scale` | `local` or `regional` |
| `documentation` | `well` or `poor` |
| `place` | `{ "id": "...", "en": "..." }` |
| `lat`, `lon` | the pin; decimal degrees |
| `scientific` | `{ "id": "...", "en": "..." }`, the main text |
| `summary` | optional `{ "id": "...", "en": "..." }` for the index card; if left out, the first sentence of `scientific` is used |
| `caveat` | optional `{ "id": "...", "en": "..." }`: a public note under the science text, for where sources disagree or something is unsettled |
| `diagram` | optional; see "Terrain diagrams" below |
| `local_knowledge` | `{ "id": "...", "en": "..." }` or `null` |
| `photo` | `null`, or `{ "file", "alt", "credit", "licence" }` |
| `sources` | list of `{ "text", "url" }` (`url` optional) |
| `curator_notes` | what is still to check; shown only on drafts |

## Rules the build enforces

- **A photo needs a credit and a licence.** The file goes in
  `web/atlas-cuaca/photos/` (about 1600 px wide, JPEG or WebP, under ~300 KB).
  Use only photos you own or that have a licence that allows it.
- **Local and indigenous knowledge needs a named source** (a person or a
  publication). Leave it `null` rather than paraphrase from memory.
- **Drafts are private previews.** A `draft` entry still gets its page, so you
  can read it at its address, but that page is `noindex` and the entry is left
  out of the public index and map. Set `status` to `reviewed` once the text,
  sources and photo have been checked, and it is listed and indexable. One
  draft never hides the rest of the atlas.
- **Removing an entry removes its page** on the next build.

## Terrain diagrams

A foehn entry can carry a cross-section drawn from **real elevation data**, with
the airflow, cloud and rain laid over it as an illustration of the mechanism
(never as a measurement). Bahorok has one.

1. Sample a terrain line, once. It is saved in `atlas/diagrams/` and committed,
   so the site build never touches the network:

   ```bash
   python3 atlas/diagrams/fetch_transect.py --name bahorok-transect \
       --lat 3.60 --lon 98.10 --azimuth 45 --from-km -200 --to-km 120
   ```

   The line passes through (lat, lon) at 0 km and runs along `azimuth` (degrees
   clockwise from north). Elevations are NASA's SRTM 30 m model (public domain)
   via the OpenTopoData public API: gentle use only, about 4 requests. Choose
   the azimuth across the range, and check the printed profile before using it.

2. Add to the entry's JSON:

   ```json
   "diagram": {
     "type": "foehn",
     "transect": "bahorok-transect",
     "view_km": [-120, 90],
     "labels": {
       "sea_left":  { "id": "...", "en": "..." },
       "sea_right": { "id": "...", "en": "..." },
       "range":     { "id": "...", "en": "..." },
       "plain":     { "id": "...", "en": "..." },
       "site":      { "id": "...", "en": "...", "km": 0 }
     }
   }
   ```

   `view_km` is the stretch of the line to draw; `site.km` is where the entry's
   place lies on it. Check the labels against the profile (is the left end
   really sea?). The crest is the highest point in view. The caption, the
   vertical exaggeration and the highest elevation are worked out for you.

Things to remember: it is one line through a complex range, not the whole range;
the vertical scale is exaggerated (stated in the caption); and the diagram
shows the mechanism only. It names no wind direction or monsoon: it labels the
windward and lee sides by role, which is what a foehn on that side implies.
On narrow screens the figure scrolls sideways inside its own box.

### Cold-air diagram (`"type": "coldair"`)

Musim Bediding uses a three-scene variant on one terrain line (air from height,
air along the warm surface, clear-versus-cloudy night cooling). Config needs
`transect`, `view_km` and `labels` `sea_left`, `sea_right`, `range` only. Scenes 1
and 2 come from Suaydhi (2022); scene 3 is from Wikipedia/BMKG staff and says so
in its caption. An optional `diagram.map` (`wind`, `starts`) adds a fourth scene: a map of 10-day backward streamlines through the long-term mean August wind (`atlas/diagrams/fetch_wind.py` fetches NCEP/NCAR data once; it is rate-limited, so run it gently). With JavaScript the scenes are tabs; without it they are stacked.

### Weather-map sequence (`"type": "synoptic"`)

Borneo Vortex uses a real-data map: sea-level pressure isobars, 925 hPa wind arrows,
H/L markers and peak cyclonic vorticity, one frame per day. `atlas/diagrams/fetch_daily.py`
downloads NCEP/NCAR Reanalysis 1 daily means once (gentle: it is rate-limited); the
page is drawn at build time from that committed JSON. Config: `data`, `view`, `bv_box`,
`labels`, `key_day`. A 2.5-degree grid shows broad flow, not a sharp vortex, and the
caption says so. A date must be backed by a source before it is called a vortex event.

### Frost slices (`"type": "frost"`)

Embun Upas uses a self-contained schematic: four slices of grass and air (dusk,
clear night, before dawn, cloudy night for comparison). Config is just
`"diagram": {"type": "frost"}`; no terrain or data file. Arrows drift by CSS only
(stopped under `prefers-reduced-motion`), it needs no JavaScript, and the caption
states that it is not to scale and shows no temperatures. The wording lives in
`build_atlas.py` (`frost_figure`, `FROST_UI`), so reuse it only for radiation frost.

### Surge map with index chart (`"type": "cens"`)

Cross Equatorial Northerly Surge: the daily weather-map frames of the synoptic type (SLP
isobars, 925 hPa wind arrows) for a run of days, the index box dashed, and under them a
daily index time series with a marker that follows the map (one Play button and slider
drive both). Config: `data` (map frames, from `fetch_daily.py`), `index` (daily series,
from `fetch_index.py`: the box-mean northerly 925 hPa wind from NCEP/NCAR Reanalysis 1),
`view`, `box`, `labels`, `key_day`, optional `threshold` (a reference line, default 5 m/s)
and `notes` (date -> `{id, en}` text added to that day's caption; each must name its
source). The index is our own reanalysis estimate, not the published QuikSCAT index, and
the caption and the entry's `caveat` must say so.

### Basin-fog physics view (`"type": "fogbasin"`)

Kabut Bromo explains WHY basin fog forms; it does not simulate it. A real SRTM elevation grid
(`atlas/diagrams/fetch_grid.py`, public domain via OpenTopoData, fetched once and committed) is
smoothed by bicubic interpolation and drawn as a top-down, satellite-style relief map with faint
contours. The physical processes are drawn on it as pictograms (red arrows: heat leaving to a
clear sky; blue arrows: cold air draining downhill; soft white areas: fog; yellow rays: sunlight
warming the ground) with short callouts, and under it a temperature graph (floor air, rim air,
dew point; qualitative, no numbers) whose marker follows the same slider. A time slider (and Play)
runs six keyframes (`FOG_DAY` in `build_atlas.py`; `figure.fogday` in `atlas.js`): anything with
`data-show="k,k"` fades in near those keyframes; the sky badge, light tint, clock and graph marker
are interpolated. Config: `grid`, `basin` (ellipse centre and radius in degrees), `marks` (named
places with cited heights), `callouts` (text, position, keyframes where shown), optional `fog`
(per-keyframe `level` / `patch` / `floorT` / `rimT` overrides), `dew_point`, `start_key`, `arrows`.
Terrain colours are an elevation tint, never land cover. Fog extent and depth, the graph curves
and the clock times are illustration only, and the entry's caveat must say what its sources do and
do not support. The build takes about 15 s. Without JavaScript the map shows the start keyframe
and the timeline list under it still tells the story.

### Squall-line map (`"type": "squall"`)

Sumatra squall: a four-frame schematic map of a squall line's life cycle (20:00, 23:00, 03:00, 09:00,
Singapore time), drawn over the real Natural Earth coastlines, with a play button and slider. Under it
a strip marks the window in which 52 % of the squalls observed in Singapore arrived (03:00 to 08:00,
Lo and Orton 2016). The frames are an **illustration**, not data: the shapes and positions are drawn by
hand in `squall_figure` in `build_atlas.py` (`p1`/`p2` lines, `cells`, `rag`) to follow the order, times and
description of one published example, and the caption says so. Config: `view` (`lon`, `lat` as
`[low, high]`), `singapore` (`lon`, `lat`), `labels` (`sumatra`, `strait`, `malay`, `scs` as `[lon, lat]`),
optional `key_frame` (the frame shown without JavaScript or under reduced motion, default 2). No data
file and no network. The wording (frame captions, caption, key) lives in `UI` (`q_*` keys) and in
`squall_figure`, so reuse the type only for a squall line of the same shape (an east-moving line
that grows, bows, then dissipates), and rewrite the frames and the caption for any other case. It reuses
the weather-map play/slider code in `atlas.js` (`data-kind="squall"`).

## The site menu

The main menu is defined once, in `i18n/nav.json` (labels in Indonesian and English, and where each item links). `python3 i18n/nav.py` writes it into every page that carries one; `i18n/build.py` and `atlas/build_site.py` run it first, and the Atlas pages call the same renderer. Never edit a `<nav>` by hand. To add or rename an item, change `nav.json` and rebuild. The `site` workflow fails if a committed page differs from a fresh build.

## Publishing

**Rebuild after editing `atlas.css`, `atlas.js` or `about.css`.** The generated
pages carry a short hash of those files in their URLs (`atlas.css?v=7bd819005e`).
Cloudflare caches stylesheets and scripts for four hours, while pages are always
fresh, so without the hash a returning visitor could get the new page with an old
stylesheet (a new component would render unstyled). The hand-written About and
Contact pages do not use hashed URLs; if you change `about.css`, they can show the
old styles for up to four hours.

Commit the JSON, any photo, and the rebuilt `web/id/atlas-cuaca/` and `web/en/atlas-cuaca/` folders (the
index plus one folder per phenomenon), then push; Cloudflare Pages deploys it.
Old links of the form `/atlas-cuaca/#<id>` still work (the old root address is a 301 to `/id/atlas-cuaca/`): they jump to that
phenomenon's own page.

## Pushing a draft to the CMS from the command line (`push_draft.py`)

Text for the seven CMS-owned entries lives in the CMS: editing `atlas/phenomena/*.json` text
is overwritten at the next build. To write an entry in the repo format and land it in the
CMS as a **draft** (never published; an administrator still clicks Publish):

    python3 atlas/push_draft.py check
    python3 atlas/push_draft.py push atlas/phenomena/<slug>.json            # dry run
    python3 atlas/push_draft.py push atlas/phenomena/<slug>.json --apply

It sends text and numbers only (not `diagram`/`photo`), never publishes, and never sets
`ready_for_review` or `animation_request` (those email / open a GitHub issue).

**One-time credential setup** (two layers, kept outside the repo in `~/.config/atlas-cms.env`,
`chmod 600`):

1. *Cloudflare Access service token* (gets past the login on `cms.klimatikal.com`):
   Zero Trust > Access > Service credentials > Create service token. Then edit the `cms`
   Access application: add a policy with action **Service Auth** that includes that token.
   The secret is shown once.
2. *EmDash API token* (who the CMS thinks is writing): in the CMS admin, Settings > API
   tokens, create one with only the `content:write` and `content:read` scopes. It acts with
   the role of the user who creates it. The current token belongs to `atlas.cuaca`, the
   dedicated Atlas administrator, so it **can** publish if misused; the script never calls
   publish, and the token expires after 30 days (create a new one and replace `EMDASH_TOKEN`).
   To make a token that cannot publish, create it while signed in as an Editor.

```
CF_ACCESS_CLIENT_ID=....access
CF_ACCESS_CLIENT_SECRET=....
EMDASH_TOKEN=ec_pat_....
```
