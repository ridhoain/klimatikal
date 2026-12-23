# Dev container for `cases/`

Python 3.11 with the packages in `cases/requirements.txt` (numpy, xarray, netCDF4,
pyyaml, pytest) plus ruff, which CI runs (`ruff check`, config in `ruff.toml`).

Open the folder in VS Code and choose "Reopen in Container", or from a terminal:

    devcontainer up --workspace-folder .
    devcontainer exec --workspace-folder . bash -c "cd cases && python -m pytest -q"

Tests (`cases/`) import their siblings by bare name, so run them from inside `cases/`.
Lint: `ruff check cases` from the repo root.

Not included: the CHIRPS dekad files and `zom-eval/` (the study configs point at
paths outside this repository). Mount them if you want to run `run_case.py`, for
example by adding a `mounts` entry to `devcontainer.json`.
