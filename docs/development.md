# Development

Paths are from the repository root. Back to the [README](../README.md).

# Python setup

One supported way to run the pipeline and its tests locally (Python 3.11 or
newer; CI uses 3.12). Use a virtual environment, not the system Python, and
install with `pipeline/constraints.txt`, which pins the exact version of every
package so your install matches CI:

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -c pipeline/constraints.txt pytest \
  -r pipeline/requirements.txt -r pipeline/requirements-olr.txt -r pipeline/requirements-darksky.txt
cd pipeline && python -m pytest -q             # the whole suite
```

The `requirements-*.txt` files say what each stage needs; `constraints.txt`
says which versions. To update the pins, make a clean venv, install every
requirements file plus pytest, run the tests, then replace the package list in
`constraints.txt` with `pip freeze` (without pip, setuptools and wheel).

# Lint

CI (`.github/workflows/lint.yml`) runs two bug-finding checks, not style or
formatting checks (the code deliberately uses long lines, so `ruff format` is
not enforced):

```bash
pip install ruff==0.17.6 && ruff check .                # Python, config in ruff.toml
npx --yes @biomejs/biome@2.6.10 lint                    # JavaScript, config in biome.json
```

A broad `except Exception` is allowed only with a reason next to it:
`except Exception as err:  # noqa: BLE001 - keep the previous file if the source is down`.
The pipelines catch broadly on purpose, so the reason is the useful part.
`ruff.toml` and `biome.json` explain which rules are on and why. The page scripts (`web/map.js` and the others
next to the pages) are linted by Biome; there are no inline scripts.

# Try it locally in five minutes

No accounts, no network access to ECMWF needed for this first pass.

```bash
cd pipeline
pip install -c constraints.txt numpy pillow    # the full list is requirements.txt
python test_encoding.py                        # round-trip test + real file sizes
python build_run.py --dry-run --offline --steps 0,3,6,9,12 --dest ../web/data

cd ../web
python3 -m http.server 8000
# open http://localhost:8000/?data=./data
```

You should get a map with moving wind particles, a working time slider, and a
value readout on hover. The fields are synthetic in `--offline` mode; they are
shaped like weather but they are not weather.

# Against real data

```bash
pip install -r pipeline/requirements.txt -c pipeline/constraints.txt
python pipeline/build_run.py --dry-run --steps 0,3,6 --dest ./out
```

This downloads from ECMWF. Before trusting it, check that every parameter in
`ALL_PARAMS` is actually published in the open-data subset for the cycle you
are pulling: the list is set in `encoding.py` and the live index is at
<https://data.ecmwf.int/forecasts/>.

# Publishing

```bash
export R2_ACCOUNT_ID=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... R2_BUCKET=klimatikal-data
python pipeline/build_run.py
```

Every file of the run is uploaded before `latest.json` is written, so a crash
at any earlier point leaves the previous run live.

# The one rule

`encoding.py`, the GLSL in `web/map.js`, and `decodeOnCPU()` in the same
file all implement the same decode. Change one and you must change all three,
then rerun `test_encoding.py`. The map showing one number while the readout
shows another is the failure this prevents.

# Shipping a change to the website

`main` is protected: nothing is pushed to it directly. Every change goes through a
pull request, and Cloudflare Pages deploys `main` when the pull request is merged.

```bash
git switch main && git pull                  # start from the latest main
git switch -c fix-quiz-copy                  # one branch per change
# ...edit, then run the checks that apply:
python3 -m pytest -q i18n                    # menu, analytics tag, CSP
python3 i18n/stamp.py && python3 atlas/build_site.py   # refresh stamps and generated pages
git add <only the files for this change>     # never `git add .`
git commit -m "Say what changed and why"
git push -u origin fix-quiz-copy
gh pr create --fill
```

1. Wait for the checks on the pull request (lint, tests, site, functions). Each runs only
   when the pull request touches the folders it watches, so a docs-only change may show none.
2. Merge the pull request on GitHub.
3. Watch the build under Workers & Pages, then klimatikal, then Deployments.
4. Open the live page and check the change.

The weekly heartbeat commits to a `heartbeat` branch, not `main`, because of this rule.

# Uptime alert

`.github/workflows/uptime.yml` runs `ops/uptime.py` every 15 minutes: `site` checks the home page, both Atlas
index pages, the 404 page and the CMS export; `data` checks how old the files are that the scheduled jobs write to
R2. A failure opens a GitHub issue (labelled `uptime`, so GitHub emails you); it closes when the check passes.
Run it by hand: `python3 ops/uptime.py site` or `data` (no `--issues`, so nothing is opened). The stale limits are
in `FEEDS` in that file. They are loose on purpose, because GitHub's scheduler delays and drops the jobs.
Tests: `python -m pytest -q ops`.
