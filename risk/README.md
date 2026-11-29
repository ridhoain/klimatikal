# risk.klimatikal.com

A static map of ETCCDI climate extreme indices on the model grid across Southeast Asia, for three
emissions scenarios, meant to be fed by the MSS V3 regional projections
(<https://www.mss-int.sg/v3-climate-projections>).

**Status: built and working on SYNTHETIC test data. It must not go public with real V3 data until MSS has
given written permission.** Everything below is about that gap.

## Why it is gated

What the MSS material says (read 2026-11-29; Science Report ch. 14, the extremes brochure, and the V3 pages):

- The data sit in the V3 Data Sharing Portal, behind a login. The only portal link on the MSS site points at a
  UAT host (`v3-climate-projections-uat.mss-int.sg`).
- Ch. 14 describes tiered access: for the first 2-3 years restricted to Singapore government agencies and local
  universities and research institutes, then "open for all". The About page says data go to ASEAN member states
  through ASMC. No public licence, citation text or redistribution rule is readable on any page.
- The FAQ has entries "How do I access V3 climate projections data?" and "How do I cite the website and its
  resources?", but their answers load client-side and were not captured. **Read them in a browser first.**

Same rule as the BMKG radar pipeline: the code is built, but nothing publishes until permission is on file.
`build_site_data.py` enforces it: real data (anything not stamped synthetic) will not build without
`--attribution-en`, `--attribution-id` and `--permission-ref` (where the permission is on file).

What V3 is, as stated in those documents: 8 km dynamical downscaling (SINGV-RCM) of CMIP6 models over Southeast
Asia, SSP1-2.6 / SSP2-4.5 / SSP5-8.5, historical to 2014 and future 2015-2100 (with a 2 km Singapore domain),
and "climate extreme indices" among the products. **Not stated anywhere I could read:** which GCMs, the
exact domain, file formats and variable names, which indices exist (the brochure names only TXx, Rx1day, R95p,
and also lists non-ETCCDI products such as wet-bulb globe temperature, wind gust and drought counts), the
percentile base period, and whether the published indices are ensemble means.

## Try it (test data)

```bash
python3.11 -m venv .venv && . .venv/bin/activate
pip install -r risk/pipeline/requirements.txt

cd risk/pipeline
python make_testdata.py --out ../out/testdata          # synthetic NetCDFs, ~10 s, needs Natural Earth land (see below)
python build_site_data.py --input ../out/testdata --out ../web/data
python build_geo.py                                    # basemap lines and labels (already committed; rerun to change the box)
python -m pytest -q                                    # 16 tests, incl. Python-vs-JavaScript decoding

python -m http.server 8766 --directory ../web          # open http://localhost:8766/
```

`make_testdata.py` rasterises a Natural Earth 10 m land shapefile
(`~/.local/share/cartopy/shapefiles/natural_earth/physical/ne_10m_land.shp` by default, `--land-shp` to point
elsewhere). Test data are smooth random fields with invented scenario changes. They are not physical, they
carry `synthetic=1`, and a site built from them shows a TEST DATA banner and watermark, a `[TEST DATA]` page
title, and is `noindex`.

The page accepts `?data=<folder or URL>` to read another build, and keeps its state in the address
(`#i=TXx&s=ssp245&p=2041-2060&m=change&l=en&t=dark&v=lng,lat,zoom&c=lat,lng`).

## Input contract (assumed, unverified against real V3 files)

```
<input>/historical/<INDEX>.nc                     period 1995-2014
<input>/{ssp126,ssp245,ssp585}/<INDEX>.nc         periods 2021-2040, 2041-2060, 2081-2100
```

- one variable named after the index (ids in `pipeline/indices.py`), dims `lat`, `lon` (1-D, regular, either
  direction; `latitude`/`longitude` also accepted) plus either `period` (with integer coords `period_start`,
  `period_end`) or `year` (annual values; every year of a period must be present);
- an optional `member`/`realization`/`ensemble` dim is averaged without skipping gaps;
- NaN cells are not drawn (so sea is masked here, in the files, not by the page);
- `units` must match the catalog (`°C`, `days`, `%`, `mm`, `mm/day`, a few spellings accepted).

A rotated or projected grid is refused with a message: regrid to regular lat/lon first, so the map shows exactly
the cells given. When real files arrive, change `read_scenario_file()` / `read_index()` to match them and keep
the tests green. Indices V3 publishes that are not ETCCDI need an entry in `indices.py` (`etccdi=False`).

## What is built

| Path | What |
|---|---|
| `pipeline/indices.py` | The index catalog: names, one-sentence definitions (EN and ID), units, colour ramp, how change is drawn. Single source of truth; copied into the manifest. |
| `pipeline/make_testdata.py` | Synthetic input files (see above). |
| `pipeline/build_site_data.py` | Input NetCDFs to `web/data/`: period means, one 16-bit scale per index shared by all its maps, row-delta gzip fields, `manifest.json`. Builds in a staging folder and swaps it in only on success; refuses to delete a `fields/` folder it did not make. |
| `pipeline/build_geo.py` | Clips the main site's Natural Earth coastline/borders/country labels (`web/geo/`) to the data box; country names are an allow-list (ten ASEAN states, Timor-Leste, PNG). `--bbox W S E N` for the real grid. |
| `pipeline/make_ramps.py` | Derives the colour ramps (OKLCH, hue held, lightness monotone). Run only when the palette changes. |
| `web/index.html`, `risk.css`, `risk.js`, `risk-core.js` | The page. `risk-core.js` has no DOM code and is what the tests import. |
| `web/_headers` | CSP and security headers, checked against the running page (no violations). |

Page behaviour: index picker, scenario (baseline / SSP1-2.6 / SSP2-4.5 / SSP5-8.5), period, value or change
from the 1995-2014 baseline, hover readout, click a cell for a scenario-by-period table, English and Indonesian,
light and dark. Rain-amount indices show change in percent of the baseline; the rest in their own unit. The
colour scale is fixed per index (2nd to 98th percentile over all its maps), so a colour means the same number in
every scenario and period.

## The one rule here

The field encoding lives in two places: `encode_field()` in `build_site_data.py` and `decodeField()` in
`web/risk-core.js`; the change rule in `change_field()` and `changeValue()`. Change one, change the other, and run
`pytest`: `test_javascript_decoder_and_change_rule_match_python` builds a tiny dataset and has Node compare
every cell (needs Node 22.7+). Field format: uint16 little-endian, rows north to south, 65535 = no data, value =
`vmin + q * step`, each row delta-coded modulo 65536, then gzip. The page decompresses with
`DecompressionStream`, so it needs a current browser (Chrome 80, Firefox 113, Safari 16.4).

## Before it goes live

1. Written MSS permission to publish derived maps, and their required citation text (the FAQ answers above).
2. Get the V3 files; adapt the reader to them; decide whether ocean cells are shown (the builder shows what is
   non-NaN); settle which indices exist and which are ETCCDI.
3. Build with the real arguments, for example
   `python build_site_data.py --input <v3> --out ../web/data --attribution-en "..." --attribution-id "..." --source-name "..." --permission-ref "<where it is filed>"`,
   then `python build_geo.py --bbox <grid west south east north>` using `grid` from `manifest.json`.
4. Remove `<meta name="robots" content="noindex">` from `web/index.html` and the `X-Robots-Tag` line from
   `web/_headers`. Leave them while the data is synthetic.
5. Have a native Indonesian speaker read `indices.py` (descriptions) and the strings in `risk.js`; they are
   unreviewed.
6. Decide about model spread: the page shows one number per cell and says so. If V3 gives an ensemble, a spread
   or agreement layer is the obvious next addition.

## Deploying (not done)

A separate Cloudflare Pages project on this repo: build command none, output directory `risk/web`, custom
domain `risk.klimatikal.com`. `web/data/` is gitignored, so it must be uploaded with the deploy
(`wrangler pages deploy risk/web --project-name <name>`) or served from R2, in which case point the page at it
with `?data=` or change the default in `risk.js` and add the host to `connect-src` (`data.klimatikal.com` is
already allowed). The test data is 25 MB in 151 files; real data will compress worse (real fields have more
texture than the synthetic ones). No workflow is provided, deliberately.

## Notes

- The indices are hazard indicators. The page says so; they are not risk until combined with exposure and
  vulnerability, which this site does not do.
- Colour: ramps follow the dataviz palette rules (one hue light to dark for magnitude; two hues around a neutral
  grey for change, equal steps per arm; dark mode has its own steps and a flipped sequential anchor).
- The map draws each field as one image at twice the grid width, in Web Mercator rows, with nearest-neighbour
  sampling, so every drawn pixel is a real cell. In the page's own code a redraw measured 15 ms to paint and
  30 ms to encode (one outlier at 160 ms); loading a cold pair of fields took about 0.3 s. Add `?debug` to the
  address to print these steps to the console.
- Boundaries are Natural Earth (public domain); the drawn lines show de facto borders and no disputed-area names.
