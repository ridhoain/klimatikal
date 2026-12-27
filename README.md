# Klimatikal

A weather map built from ECMWF open data, served as static files. No tile
server, no runtime backend: a scheduled job turns GRIB into lossless image
textures (WebP since pipeline revision 19, PNG before) that carry real values,
and the browser colours them on the GPU.

```
pipeline/   fetch, decode, encode, upload  (runs 4x a day, nothing serves from it)
web/        the pages and the map          (static, deployed to Cloudflare Pages)
functions/  the contact form endpoint      (Cloudflare Pages Function)
atlas/      Atlas Cuaca content and build  (JSON in, bilingual pages out)
i18n/       bilingual sources, the site menu (nav.json) and the build to web/
docs/       the guides below
```

## Try it locally

No accounts and no network access to ECMWF needed for a first look:

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -c pipeline/constraints.txt numpy pillow
cd pipeline
python build_run.py --dry-run --offline --steps 0,3,6,9,12 --dest ../web/data
cd ../web && python3 -m http.server 8000
# open http://localhost:8000/?data=./data
```

The fields are synthetic in `--offline` mode: shaped like weather, not weather.
[Development](docs/development.md) has the full setup, tests, lint, real data and
publishing.

## The one rule

`pipeline/encoding.py`, the GLSL in `web/map.js`, and `decodeOnCPU()` in the same
file all implement the same decode. Change one and you must change all three,
then rerun `pipeline/test_encoding.py`. The map showing one number while the
readout shows another is the failure this prevents.

## Guides

| | |
|---|---|
| [Development](docs/development.md) | Python setup, tests, lint, running against real data, publishing |
| [Forecast model and meteogram](docs/forecast-layers.md) | AIFS as a second model; the meteogram tool and its point tiles |
| [Presets](docs/presets.md) | Heat stress, Synoptic overview, Convection, Stargazing, Mountain hiking: layers, fronts, lows, legend |
| [Satellite layer](docs/satellite.md) | Himawari-9 infrared and the global mosaic |
| [Tropical systems](docs/tropical-systems.md) | JTWC and NHC storms |
| [MJO / OLR monitor](docs/mjo-olr-monitor.md) | Built, not yet publishing: what is missing |
| [Contact form](docs/contact-form.md) | Resend, Turnstile and the rate limit |
| [UTCI validation](docs/utci-validation.md) | Heat stress checked against ERA5-HEAT |
| [Atlas Cuaca](atlas/README.md) | Adding a phenomenon, the build rules, the site menu |
| [Recovery runbook](docs/recovery.md) | What to do when a store is lost: site, R2 data, Workers, CMS, secrets |

## Licence and attribution

Forecast data is ECMWF open data under CC BY 4.0. The required attribution
travels in each run's `manifest.json` and the page renders it from there, so
it cannot drift out of sync with the data.
