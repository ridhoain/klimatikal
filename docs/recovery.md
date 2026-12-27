# Recovery runbook

What to do when a part of klimatikal.com is lost or broken, store by store. Written 27 December 2026; the commands were checked against the code and, where marked, run once. The wider plan (targets, backup copies, who decides what) is kept with the project's internal documents.

Most of the site recovers by itself: code is in git, Cloudflare Pages keeps every deployment, and the scheduled jobs rebuild nearly everything on R2 from upstream. The parts that do not are marked **slow** or **no copy**.

## Site pages (Cloudflare Pages `klimatikal`)

Broken after a merge: Cloudflare dashboard → Workers & Pages → `klimatikal` → Deployments → the last good one → Rollback. Then revert the PR on GitHub so the next build does not bring it back.

The Pages build runs `atlas/from_cms.py` against cms.klimatikal.com first. If the CMS is down the build stops ("export has no phenomena") and nothing can deploy; the live site stays as it was. To deploy anyway, set the Pages build command to `python3 atlas/build_site.py` for that build (the repo's Atlas files are used, possibly older than the CMS text), and put it back afterwards.

## Forecast data on the map (R2 `klimatikal-data`)

| Prefix | Rebuilt by | How |
|---|---|---|
| `latest.json`, `runs/` | `build forecast run` | Actions → run workflow, `force` ticked; or wait for the next dispatch (00:45, 07:45, 12:45, 19:45 UTC). ECMWF open data keeps about four runs. |
| `aifs/` | `build aifs run` | as above |
| `ens/` | `build ensemble rain` | as above |
| `sat/` | `satellite`, `satellite-global` | next run, every 10 to 15 min |
| `tropical/`, `aurora/` | `tropical`, `aurora` | next run |
| `fire/` | `build fire danger` | run the workflow |
| `so2/` | `build volcanic so2` | run the workflow (needs `ADS_API_KEY`) |
| `olr/` pictures and manifests | `build olr monitor` | run the workflow; rebuilt from `olr/record/` |
| `olr/record/` | **slow** | see below |
| `chi/record/` | **slow** | see below |
| `olr/climatology.npz` | **slow** | re-upload a saved copy; rebuilding means `olr_record.py climate-files` for 1991 to 2020 and `olr_anom.py --make-climatology` (many hours of CDS downloads) |
| `static/orography-ifs-0p25.png` | one-off | `python pipeline/orography.py --out orography.png --publish` |
| `darksky/` | one-off | `python pipeline/darksky.py --src <night-lights GeoTIFF> --year <year>`, then upload `darksky/` (see the script header) |

### OLR record

Pause the `olr` workflow first so it does not build pictures from a half-restored record. Then, from `pipeline/` with the R2 variables set (see `development.md`) and a CDS account:

    python olr_record.py seed --start 2026-03-01 --end <about 6 days ago> --dry-run --dest ./out --workdir ./era5
    python olr_record.py push --src ./out
    python olr_record.py update     # adds the recent days from IFS; works for about the last 3 days only

Days that were IFS-based and are older than about three days come back as ERA5 days once ERA5 reaches them. Re-enable the workflow and run it once.

### chi record

    python chi_wind.py seed --start 2026-03-01 --end <about 6 days ago> --dry-run --dest ./out --workdir ./era5
    python chi_wind.py push --src ./out

The `olr` workflow's `chi_wind.py update` step tops up the recent days.

## Workers (`ops/`)

All three deploy from their folder with `npx wrangler deploy` and roll back with `npx wrangler rollback`:

- `ops/data-worker/` (data.klimatikal.com cache, CORS, 404). If the map's textures fail with CORS errors, compare its `allowedOrigin()` with `npx wrangler r2 bucket cors list klimatikal-data`.
- `ops/dispatcher/` (starts the scheduled workflows). Needs the secret `GITHUB_TOKEN` (fine-grained, Actions read and write on this repo): `npx wrangler secret put GITHUB_TOKEN`. While it is down, the workflows' own crons still run, hours late.
- `ops/error-worker/` (`/api/err`). A new database: `npx wrangler d1 create klimatikal-errors`, put its id in `wrangler.toml`, then `npx wrangler d1 execute klimatikal-errors --remote --file schema.sql`. The reports themselves are disposable.

## Atlas CMS (D1 `atlas-cms`, R2 `atlas-cms-media`) — no copy outside Cloudflare yet

Content damaged or deleted within the last 30 days (the account's D1 Time Travel window, checked 27 December 2026):

    cd atlas-cms
    npx wrangler d1 time-travel info atlas-cms --timestamp=<ISO time before the damage>
    npx wrangler d1 time-travel restore atlas-cms --timestamp=<ISO time before the damage>

The restore replaces the whole database, so it also undoes good edits made after that time; note them first. Then trigger a Pages build so the site picks up the text.

An export for safekeeping: `npx wrangler d1 export atlas-cms --remote --output atlas-cms.sql` (about 450 KB, 7 s, restores cleanly into SQLite). It contains the CMS user, credential and token tables: keep it private, never in this repository.

Photos: if `atlas-cms-media` loses a file, the built copy is in `web/atlas-cuaca/photos/` of the last good deployment.

## Secrets

The names are listed in each workflow, `functions/`, and `wrangler.toml`; the values live only at the providers. Re-issue at the provider, then set them again: GitHub repository secrets for the workflows, Pages project settings for the contact form, `npx wrangler secret put` for Workers.
