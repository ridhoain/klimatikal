#!/usr/bin/env python3
"""
Build one forecast run: ECMWF open data -> PNG layers + manifest -> R2.

    python3 build_run.py --dry-run --steps 0,3,6      # local, no R2, 3 steps
    python3 build_run.py                              # newest run, all steps
    python3 build_run.py --run 2026-11-11T00Z         # a named run

The order at the end is the whole safety design: every file of the run is
uploaded first, and latest.json is written last. Until that final write the
site keeps serving the previous run, so a crash at any earlier point costs
nothing but disk.

ECMWF open data is CC BY 4.0 and the attribution travels in the manifest, so
the site can render it from the data rather than hard-coding a string that
drifts out of date.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import io
import json
import os
import shutil
import tempfile
import time
from pathlib import Path

import numpy as np
from PIL import Image

import ecmwf_client
from fronts import detect_fronts
from pointseries import NTX, NTY, PointSeries
from lows import detect_lows, track_lows
import thermal
import utci_correction
from terrain_adjust import SHIFT_DZ_M, utci_at_shifts
from thermal import relative_humidity, utci_sun_shade, uv_index, wet_bulb
from encoding import (FORMAT_VERSION, IMAGE_FORMAT, LAYERS, NLAT, NLON, REVISION, encode, layer_manifest, reproject,
                      smooth_over_terrain, terrain_weight)
from wind_tiles import TILED_LAYERS, tiles_meta, write_tiles

# 0 to 144 by 3 is published by all four daily cycles. 00z and 12z go on to
# 360 by 6; ignoring that keeps every cycle identical, which keeps the client
# simple and the time slider the same length all day.
STEPS = list(range(0, 145, 3))

ATTRIBUTION = (
    'Adapted from "ECMWF IFS 15-day Forecast Data" by ECMWF, '
    "licensed under CC BY 4.0, available at https://data.ecmwf.int/forecasts/"
)

# GRIB short name -> (our unit, conversion from the GRIB unit)
CONVERSIONS = {
    "10u": ("m s-1", lambda a: a),
    "10v": ("m s-1", lambda a: a),
    "10fg3": ("m s-1", lambda a: a),           # max 10 m gust over the previous 3 h (oper/HRES only, no AIFS equivalent)
    "2t": ("degC", lambda a: a - 273.15),      # Kelvin
    "2d": ("degC", lambda a: a - 273.15),      # dewpoint, Kelvin
    "lcc": ("%", lambda a: a * 100.0),
    "mcc": ("%", lambda a: a * 100.0),
    "hcc": ("%", lambda a: a * 100.0),
    "u850": ("m s-1", lambda a: a),            # pressure-level fields: GRIB short name + level
    "v850": ("m s-1", lambda a: a),
    "t850": ("degC", lambda a: a - 273.15),    # Kelvin; with r850, only for the front detection
    "r850": ("%", lambda a: a),
    "ptype": ("code", lambda a: a),            # ECMWF precipitation type code, stored as it is
    "sf": ("mm", lambda a: a * 1000.0),        # snowfall, same unit as tp (AIFS: already mm)
    "tp": ("mm", lambda a: a * 1000.0),        # metres of water equivalent
    "tcc": ("%", lambda a: a * 100.0),         # 0..1 fraction
    "msl": ("hPa", lambda a: a / 100.0),       # Pascals
    "sp": ("hPa", lambda a: a / 100.0),        # surface pressure: only decides where msl is smoothed
    "lsm": ("0-1", lambda a: a),               # land-sea mask, step 0 only: weights the UTCI input correction
    # Radiation is accumulated from the start of the forecast, J m-2. Kept raw
    # here; the step loop differences consecutive steps into W m-2.
    "ssrd": ("J m-2", lambda a: a),            # surface solar radiation downwards
    "ssr": ("J m-2", lambda a: a),             # surface net solar radiation
    "strd": ("J m-2", lambda a: a),            # surface thermal radiation downwards
    "str": ("J m-2", lambda a: a),             # surface net thermal radiation
    "mucape": ("J kg-1", lambda a: a),         # most-unstable CAPE, already J/kg in the GRIB
    "tcwv": ("kg m-2", lambda a: a),           # precipitable water, already kg/m^2 (= mm) in the GRIB
}

ALL_PARAMS = sorted({p for spec in LAYERS.values() if not spec.get("computed") for p in spec["params"]})
# Fields on a pressure level are a second request (levtype "pl"). Their names
# here are the GRIB short name with the level appended.
PL_FIELDS = {"u850": "u", "v850": "v", "t850": "t", "r850": "r"}
PL_LEVEL = 850
RADIATION = ["ssrd", "ssr", "strd", "str"]   # accumulated; feed the UTCI layers
EXTRA_PARAMS = ["sp", "t850", "r850"] + RADIATION               # read but not stored as a layer
# The gust field ("10fg3", ECMWF's name for the max 10 m gust over the previous 3 h, matching this model's
# 3-hourly steps) is IFS-only, like the rest of EXTRA_PARAMS, and only the meteogram point tiles read it
# (pointseries.py's gust var, never a map layer) -- but it is fetched on its own by fetch_gust(), not bundled
# into the main surface request above, so a bad or temporarily missing gust parameter can never fail a step's
# required layers (see fetch_gust's docstring).
SFC_PARAMS = [p for p in ALL_PARAMS + EXTRA_PARAMS if p not in PL_FIELDS]

# Second model: ECMWF AIFS Single (the data-driven forecast), same open-data
# service, same 0.25 degree grid, but 6-hourly steps and fewer fields. It is
# published under aifs/ on R2 (aifs/latest.json, aifs/runs/...) beside the IFS
# run, and the page switches between the two with ?model=aifs. What it lacks:
#   - no net radiation (ssr, str) and no 850 hPa humidity (only specific
#     humidity), so the UTCI, wet-bulb and UV layers and the fronts are not
#     built; presets that need them are simply not offered for AIFS;
#   - tp is already in mm (kg m-2), not metres like the IFS files, and steps are
#     6 h apart, so the 6 h total is halved to "mm/3h" to keep one precipitation
#     unit and colour scale for both models.
AIFS_LAYERS = ["wind", "windspeed", "temp", "heatindex", "precip", "cloud", "lcc", "mcc", "hcc", "wind850", "msl",
               "ptype_sf"]
MODELS = {
    "ifs": {
        "prefix": "", "client_model": "ifs", "steps": STEPS, "layers": [n for n in LAYERS if n != "ptype_sf"],
        "sfc": SFC_PARAMS, "pl": sorted(set(PL_FIELDS.values())),
        "label": "ECMWF IFS open data 0.25 degree", "attribution": ATTRIBUTION,
        "tp_scale": 1000.0, "precip_hours": 3, "radiation": True, "fronts_lows": True, "ptype": True, "snowfall": False,
    },
    "aifs": {
        "prefix": "aifs/", "client_model": "aifs-single", "steps": list(range(0, 145, 6)), "layers": AIFS_LAYERS,
        "sfc": ["10u", "10v", "2t", "2d", "tp", "sf", "tcc", "lcc", "mcc", "hcc", "msl", "sp"], "pl": ["u", "v"],
        "label": "ECMWF AIFS Single open data 0.25 degree",
        "attribution": ('Adapted from "ECMWF AIFS Single Forecast Data" by ECMWF, '
                        "licensed under CC BY 4.0, available at https://data.ecmwf.int/forecasts/"),
        "tp_scale": 1.0, "precip_hours": 6, "radiation": False, "fronts_lows": False, "ptype": False, "snowfall": True,
    },
}

CACHE_RUN_FILES = "public, max-age=31536000, immutable"
CACHE_LATEST = "public, max-age=60"

# A step's ~16 layer pictures used to go up one sink.put() at a time; a timing
# run on 29 December 2026 found that serial upload is 67% of a run's time
# against 12% for download, leaving a run only about 10 minutes of slack
# under the 90-minute build timeout. One worker per layer is enough width to
# upload them all at once; boto3 clients are documented safe for concurrent
# calls (the same reasoning wind_tiles.py's own thread pool already relies on).
LAYER_UPLOAD_WORKERS = 16


# --------------------------------------------------------------------------
# download and decode
# --------------------------------------------------------------------------

def open_client(model: str = "ifs"):
    from ecmwf.opendata import Client

    # A connection error or 5xx with no server Retry-After header otherwise waits
    # the library's flat 120 s default on every retry (multiurl.robust); a timing
    # run on 29 December 2026 showed download alone is a small share of a step's
    # time (uploading is the big one, see the "timing:" log line), so one or two
    # of those 120 s waits is enough on its own to push the whole 49-step run past
    # the workflow's 90-minute timeout. Start short and back off instead, capped
    # well under the old flat wait; a server Retry-After header still overrides
    # this (use_server_retry_after defaults to True).
    return ecmwf_client.harden(Client(source="ecmwf", model=MODELS[model]["client_model"], resol="0p25",
                                      retry_after=(10, 90, 2)))


def resolve_run(client, requested: str | None) -> dt.datetime:
    """Pick the run to build, and wait for it if it is not out yet.

    client.latest() asks ECMWF which run is actually complete, which is the
    only honest answer: open data appears one to two hours after the nominal
    run time and the exact delay moves.
    """
    if requested:
        return dt.datetime.strptime(requested, "%Y-%m-%dT%HZ").replace(tzinfo=dt.timezone.utc)

    deadline = time.time() + 3 * 3600
    while True:
        latest = client.latest(stream="oper", type="fc", param="10u")
        if latest is not None:
            return latest.replace(tzinfo=dt.timezone.utc)
        if time.time() > deadline:
            raise SystemExit("no complete run after 3 hours of polling")
        log("no complete run yet, sleeping 10 minutes")
        time.sleep(600)


def fetch_step(client, run: dt.datetime, step: int, workdir: Path, cfg: dict, extra: tuple = ()) -> list[Path]:
    """Surface fields and the pressure-level fields, two GRIB files."""
    common = dict(date=run.strftime("%Y%m%d"), time=run.hour, stream="oper", type="fc", step=step)
    sfc = workdir / f"step{step:03d}.grib2"
    pl = workdir / f"step{step:03d}-pl.grib2"
    if not sfc.exists():
        client.retrieve(param=list(cfg["sfc"]) + list(extra), target=str(sfc), **common)
    if not pl.exists():
        client.retrieve(param=cfg["pl"], levtype="pl", levelist=PL_LEVEL,
                        target=str(pl), **common)
    return [sfc, pl]


def fetch_land_mask(client, run: dt.datetime, workdir: Path) -> np.ndarray | None:
    """The model land-sea mask (0 to 1), which the open data carries at step 0 only. Best-effort: if it is
    missing, the UTCI input correction is skipped (zero weight everywhere) and the log says so."""
    target = workdir / "lsm.grib2"
    try:
        if not target.exists():
            client.retrieve(param="lsm", target=str(target), date=run.strftime("%Y%m%d"), time=run.hour,
                            stream="oper", type="fc", step=0)
        return read_fields([target], {"lsm"})["lsm"]
    except (Exception, SystemExit) as err:  # noqa: BLE001 - without a mask the run still publishes, uncorrected inputs
        log(f"no land-sea mask ({err}); UTCI input correction skipped")
        return np.zeros((NLAT, NLON))


def fetch_ptype(client, run: dt.datetime, step: int, workdir: Path) -> Path | None:
    """The precipitation-type field, on its own and best-effort: it only decorates the precipitation
    colours, so if it is missing for a step the run is still published (and says so in the log)."""
    target = workdir / f"step{step:03d}-ptype.grib2"
    try:
        client.retrieve(param="ptype", target=str(target), date=run.strftime("%Y%m%d"), time=run.hour,
                        stream="oper", type="fc", step=step)
    except Exception as err:  # noqa: BLE001 - any download failure leaves this step without a type
        log(f"step {step}: no precipitation type ({err}); it will draw as rain")
        return None
    return target


def fetch_soil(client, run: dt.datetime, step: int, workdir: Path) -> Path | None:
    """Volumetric soil water of the top soil layer (0 to 7 cm), on its own and best-effort: it only feeds the
    mountain panel's ground-condition reading, so a missing or unreadable file leaves the step without it
    (the page then says so) and never stops the run."""
    target = workdir / f"step{step:03d}-soil.grib2"
    try:
        client.retrieve(param="vsw", levtype="sol", levelist=1, target=str(target), date=run.strftime("%Y%m%d"),
                        time=run.hour, stream="oper", type="fc", step=step)
    except Exception as err:  # noqa: BLE001 - any download failure leaves this step without soil moisture
        log(f"step {step}: no soil moisture ({err})")
        return None
    return target


def fetch_gust(client, run: dt.datetime, step: int, workdir: Path) -> Path | None:
    """Max 10 m wind gust over the previous 3 h, on its own and best-effort: it only feeds the Mountain
    hiking panel's wind-gust hazard, so a missing or unreadable file leaves the step without it (the tile
    reads as n/a) and never stops the run. Kept apart from the main surface request (fetch_step) on purpose:
    a single bad or temporarily absent parameter there used to fail the whole step, taking the required map
    layers down with it (see the module history: PR 179 requested a parameter ECMWF's index did not have,
    "10fg", and every run failed outright until it was corrected to "10fg3")."""
    target = workdir / f"step{step:03d}-gust.grib2"
    try:
        client.retrieve(param="10fg3", target=str(target), date=run.strftime("%Y%m%d"), time=run.hour,
                        stream="oper", type="fc", step=step)
    except Exception as err:  # noqa: BLE001 - any download failure leaves this step without the gust field
        log(f"step {step}: no wind gust ({err})")
        return None
    return target


def read_soil(path: Path) -> np.ndarray | None:
    """The top-layer volumetric soil water (m3 m-3) as an image-oriented grid, or None if the file holds none."""
    import cfgrib

    for ds in cfgrib.open_datasets(str(path)):
        for name in ds.data_vars:
            if ds[name].attrs.get("GRIB_shortName", str(name)) != "vsw":
                continue
            values = np.asarray(ds[name].values, dtype=np.float64)
            while values.ndim > 2:         # a single soil layer may still carry a length-one axis
                values = values[0]
            if values.shape != (NLAT, NLON):
                return None
            return reproject(values, lats=ds[name].coords["latitude"].values, lons=ds[name].coords["longitude"].values)
    return None


def read_fields(paths: list[Path], wanted: set[str], tp_scale: float = 1000.0) -> dict[str, np.ndarray]:
    """Read every parameter in the GRIB files into image-oriented arrays.

    cfgrib.open_datasets, not xarray.open_dataset: one GRIB file holds several
    incompatible hypercubes (different levels and step types) and the single
    open_dataset call silently drops all but one of them.
    """
    import cfgrib

    fields: dict[str, np.ndarray] = {}
    datasets = [ds for path in paths for ds in cfgrib.open_datasets(str(path))]
    for ds in datasets:
        for name in ds.data_vars:
            short = ds[name].attrs.get("GRIB_shortName", str(name))
            if "isobaricInhPa" in ds[name].coords:      # pressure-level field: u -> u850
                short += str(int(ds[name].coords["isobaricInhPa"].values))
            if short not in wanted:
                continue
            values = np.asarray(ds[name].values, dtype=np.float64)
            if values.shape != (NLAT, NLON):
                raise SystemExit(f"{short}: unexpected grid {values.shape}")
            _, convert = CONVERSIONS[short]
            if short in ("tp", "sf"):
                convert = lambda a, k=tp_scale: a * k
            # Reorder with the file's own coordinates, never an assumption
            # about which way the grid runs.
            fields[short] = reproject(
                convert(values),
                lats=ds[name].coords["latitude"].values,
                lons=ds[name].coords["longitude"].values,
            )
    missing = wanted - set(fields)
    if missing:
        raise SystemExit(f"missing parameters in {[p.name for p in paths]}: {sorted(missing)}")
    return fields


# --------------------------------------------------------------------------
# encode and upload
# --------------------------------------------------------------------------

def image_bytes(rgba: np.ndarray, fmt: str = IMAGE_FORMAT) -> bytes:
    """One field picture. Lossless either way: the page decodes the exact RGBA bytes (see encoding.IMAGE_FORMAT)."""
    buf = io.BytesIO()
    img = Image.fromarray(rgba, mode="RGBA")
    if fmt == "webp":
        img.save(buf, format="WEBP", lossless=True, quality=100, method=4, exact=True)
    else:
        img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()



class Sink:
    """Where the files go. Local directory, or R2."""

    def __init__(self, dest: str, dry_run: bool, prefix: str = ""):
        self.dry_run = dry_run
        self.prefix = prefix       # "" for IFS, "aifs/" for AIFS: everything below is under it
        self.dest = dest
        self.client = None
        if not dry_run:
            import boto3
            from botocore.config import Config

            account = require_env("R2_ACCOUNT_ID")
            self.client = boto3.client(
                "s3",
                endpoint_url=f"https://{account}.r2.cloudflarestorage.com",
                aws_access_key_id=require_env("R2_ACCESS_KEY_ID"),
                aws_secret_access_key=require_env("R2_SECRET_ACCESS_KEY"),
                config=Config(signature_version="s3v4", region_name="auto"),
            )
            self.bucket = require_env("R2_BUCKET")

    def put(self, key: str, body: bytes, content_type: str, cache_control: str,
            content_encoding: str | None = None) -> None:
        key = self.prefix + key
        if self.dry_run:
            path = Path(self.dest) / key
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(body)
            return
        self.client.put_object(
            Bucket=self.bucket,
            Key=key,
            Body=body,
            ContentType=content_type,
            CacheControl=cache_control,
            **({"ContentEncoding": content_encoding} if content_encoding else {}),
        )

    def read_json(self, key: str) -> dict | None:
        """The JSON object at key, or None if it does not exist.

        Only "does not exist" is None. Bad credentials or a network failure
        raise, so the guard cannot mistake an outage for "nothing published"
        and quietly rebuild (or skip) on the strength of it.
        """
        key = self.prefix + key
        if self.dry_run:
            path = Path(self.dest) / key
            return json.loads(path.read_text()) if path.exists() else None
        from botocore.exceptions import ClientError

        try:
            body = self.client.get_object(Bucket=self.bucket, Key=key)["Body"].read()
        except ClientError as err:
            if err.response.get("Error", {}).get("Code") in ("NoSuchKey", "404", "NotFound"):
                return None
            raise
        return json.loads(body)

    def list_run_prefixes(self) -> list[str]:
        if self.dry_run:
            root = Path(self.dest) / self.prefix / "runs"
            return sorted(p.name for p in root.iterdir()) if root.exists() else []
        paginator = self.client.get_paginator("list_objects_v2")
        names = set()
        for page in paginator.paginate(Bucket=self.bucket, Prefix=self.prefix + "runs/", Delimiter="/"):
            for entry in page.get("CommonPrefixes", []):
                names.add(entry["Prefix"].rstrip("/").split("/")[-1])
        return sorted(names)

    def delete_run(self, name: str) -> None:
        if self.dry_run:
            shutil.rmtree(Path(self.dest) / self.prefix / "runs" / name, ignore_errors=True)
            return
        paginator = self.client.get_paginator("list_objects_v2")
        batch = []
        for page in paginator.paginate(Bucket=self.bucket, Prefix=f"{self.prefix}runs/{name}/"):
            for obj in page.get("Contents", []):
                batch.append({"Key": obj["Key"]})
                if len(batch) == 1000:
                    self.client.delete_objects(Bucket=self.bucket, Delete={"Objects": batch})
                    batch = []
        if batch:
            self.client.delete_objects(Bucket=self.bucket, Delete={"Objects": batch})


def require_env(name: str) -> str:
    value = os.environ.get(name)
    if not value:
        raise SystemExit(f"environment variable {name} is not set")
    return value


# --------------------------------------------------------------------------
# the run
# --------------------------------------------------------------------------

def log(message: str) -> None:
    stamp = dt.datetime.now(dt.timezone.utc).strftime("%H:%M:%S")
    print(f"[{stamp}] {message}", flush=True)


def _synthetic_radiation(step: int, lat, lon, warm) -> dict[str, np.ndarray]:
    """Accumulated radiation for --offline: sun follows local solar time, thermal is blackbody-ish."""
    def flux(h: float):
        return 900.0 * np.clip(np.cos(np.deg2rad(lat)) * np.cos(np.deg2rad(15.0 * (h + lon / 15.0 - 12.0))), 0, None)
    hours = np.arange(0.0, step + 0.5, 0.5)
    ssrd = sum(flux(h) for h in hours) * 0.5 * 3600.0 if step else np.zeros((NLAT, NLON))
    ssrd = np.broadcast_to(ssrd, (NLAT, NLON)).copy()
    strd = np.broadcast_to(5.670374419e-8 * (warm + 273.15 - 15.0) ** 4 * step * 3600.0, (NLAT, NLON)).copy()
    return {"ssrd": ssrd, "ssr": 0.85 * ssrd, "strd": strd, "str": strd * -0.12}


def synthetic_fields(step: int) -> dict[str, np.ndarray]:
    """Plausible-looking fields for --offline, so the plumbing either side of
    the download can be exercised without ECMWF or eccodes installed."""
    lat = np.linspace(90, -90, NLAT)[:, None]
    lon = np.linspace(-180, 180, NLON, endpoint=False)[None, :]
    phase = np.deg2rad(step * 2.0)
    swirl = np.sin(np.deg2rad(lon) * 3 + phase) * np.cos(np.deg2rad(lat) * 2)
    warm = 30.0 - 60.0 * (np.abs(lat) / 90.0) ** 1.5 + 4.0 * swirl
    return {
        "10u": 12.0 * swirl + 6.0 * np.sin(np.deg2rad(lat) * 4),
        "10v": 9.0 * np.cos(np.deg2rad(lon) * 2 + phase) * np.cos(np.deg2rad(lat)),
        "2t": np.broadcast_to(warm, (NLAT, NLON)).copy(),
        "2d": np.broadcast_to(warm - 3.0 - 6.0 * (1 - swirl), (NLAT, NLON)).copy(),
        # tp is accumulated in the real data, so the fake must be too.
        "tp": np.clip(swirl, 0, None) * 0.4 * (step / 3.0 + 1),
        "tcc": np.clip(50 + 50 * swirl, 0, 100),
        "sf": np.clip(swirl, 0, None) * 0.4 * (step / 3.0 + 1) * np.clip((2.0 - warm) / 4.0, 0, 1),
        # snow where it is below freezing, a mix just above, rain elsewhere, a freezing-rain band between
        "ptype": np.where(np.abs(warm) > 60, 0, np.where(warm < 0, 5, np.where(warm < 2, 7, np.where(warm < 4, 3, 1)))),
        "msl": 1013.0 + 25.0 * swirl,
        "sp": 1000.0 - 450.0 * np.exp(-((lat - 30) ** 2 + (lon - 85) ** 2) / 200.0),   # a plateau
        "lcc": np.clip(40 + 50 * swirl, 0, 100),
        "mcc": np.clip(30 + 40 * np.roll(swirl, 60, axis=1), 0, 100),
        "hcc": np.clip(20 + 50 * np.roll(swirl, 150, axis=1), 0, 100),
        "t850": warm - 8.0, "r850": np.clip(60 + 30 * swirl, 0, 100),
        "lsm": np.ones((NLAT, NLON)),
        "sm": np.clip(0.30 + 0.12 * swirl, 0.0, 0.6),       # volumetric soil water, top layer, m3 m-3
        "10fg3": np.hypot(12.0 * swirl + 6.0 * np.sin(np.deg2rad(lat) * 4),
                          9.0 * np.cos(np.deg2rad(lon) * 2 + phase) * np.cos(np.deg2rad(lat))) * 1.6,   # a gust some way above the steady wind
        # most-unstable CAPE and precipitable water, tropics-biased like the real Java feasibility check
        # (docs/local-storms-plan.md: 1,480 to 2,520 J/kg, 63 to 67 kg/m^2), fading towards the poles.
        "mucape": np.clip(1800.0 + 700.0 * swirl, 0, None) * np.clip(1 - (np.abs(lat) / 70.0) ** 2, 0, 1),
        "tcwv": np.clip(55.0 + 10.0 * swirl, 5, None) * np.clip(1 - (np.abs(lat) / 80.0) ** 2, 0.1, 1),
        # accumulated like the real ones: a day-night cycle in W m-2, integrated over the steps
        **_synthetic_radiation(step, lat, lon, warm),
        "u850": 15.0 * swirl, "v850": 10.0 * np.cos(np.deg2rad(lon) * 2 + phase) * np.cos(np.deg2rad(lat)),
    }


def already_published(sink: Sink, run_id: str, steps: list[int], correction: dict | None = None) -> bool:
    """True if this exact run is already live, built by this pipeline.

    Matters because a scheduled build can start before ECMWF has finished
    uploading the next cycle; client.latest() then returns the cycle that is
    already published, and without this check the job would spend sixteen
    minutes re-uploading 143 MB of identical files. It is only a skip if the
    run, the format, the pipeline revision and the step list all match, so a
    fix to the pipeline, or a different --steps, still rebuilds.
    """
    live = sink.read_json("latest.json")
    if not live or live.get("run") != run_id:
        return False
    manifest = sink.read_json(live.get("manifest", ""))
    return bool(
        manifest
        and manifest.get("format_version") == FORMAT_VERSION
        and manifest.get("revision") == REVISION
        and manifest.get("steps") == steps
        and manifest.get("utci_correction") == correction
    )


def build(args) -> None:
    cfg = MODELS[args.model]
    sink = Sink(args.dest, args.dry_run, cfg["prefix"])
    client = None if args.offline else open_client(args.model)
    layers = {name: LAYERS[name] for name in cfg["layers"]}
    wanted = {p for spec in layers.values() if not spec.get("computed") for p in spec["params"]}
    wanted |= {"sp"}
    if cfg.get("snowfall"):
        wanted |= {"sf"}
    if cfg["radiation"]:
        wanted |= set(EXTRA_PARAMS)
    # On by default for IFS: the station and ERA5-HEAT correction of the inputs UTCI is computed from
    # (utci_correction.py; --no-utci-correction turns it off). It needs the land-sea mask, read once at
    # step 0. Not for AIFS, which has no UTCI.
    corr_on = not getattr(args, "no_utci_correction", False) and cfg["radiation"]
    corr_meta = utci_correction.manifest_entry() if corr_on else None
    grid_lat, grid_lon = (thermal.grid_latlon(NLAT, NLON) if corr_on else (None, None))
    land = None

    run = resolve_run(client, args.run) if client else dt.datetime.now(dt.timezone.utc)
    run_id = run.strftime("%Y-%m-%dT%HZ")
    steps = args.steps or cfg["steps"]
    if not getattr(args, "force", False) and already_published(sink, run_id, steps, corr_meta):
        log(f"run {run_id} is already published with this pipeline revision; "
            "nothing to do (use --force to rebuild)")
        return
    log(f"building {args.model} run {run_id}, {len(steps)} steps, {len(layers)} layers")

    # Seconds spent per phase, so a slow build says where the time went.
    spent = {"thermal": 0.0, "download": 0.0, "read": 0.0, "fronts": 0.0, "lows": 0.0, "encode": 0.0, "png": 0.0, "upload": 0.0}
    build_started = time.perf_counter()
    lows_by_step: dict[int, list[dict]] = {}
    workdir = Path(tempfile.mkdtemp(prefix="klimatikal-"))
    previous_tp: np.ndarray | None = None
    series = PointSeries(len(steps), heat=bool(cfg["radiation"]), gust=bool(cfg["radiation"]),
                         storms=bool(cfg["radiation"]))      # meteogram tiles, written after the last step; UTCI, UV, gust and CAPE/tcwv where computed
    previous_sf: np.ndarray | None = None
    prev_tp_step = 0
    previous_rad: tuple[int, dict[str, np.ndarray]] | None = None
    terrain_w: np.ndarray | None = None     # fixed from the first step so the smoothing does not flicker
    written = 0
    total_bytes = 0

    try:
        for step_index, step in enumerate(steps):
            step_started = time.perf_counter()
            if args.offline:
                grib = None
                fields = synthetic_fields(step)
            else:
                t0 = time.perf_counter()
                grib = fetch_step(client, run, step, workdir, cfg)
                if corr_on and land is None:
                    land = fetch_land_mask(client, run, workdir)
                t1 = time.perf_counter()
                fields = read_fields(grib, wanted, cfg["tp_scale"])
                if cfg.get("ptype"):
                    pt = fetch_ptype(client, run, step, workdir)
                    fields["ptype"] = np.zeros((NLAT, NLON))
                    if pt:
                        try:
                            fields["ptype"] = read_fields([pt], {"ptype"})["ptype"]
                        except SystemExit as err:      # the file came but held no ptype: draw as rain
                            log(f"step {step}: ptype file unreadable ({err})")
                        pt.unlink(missing_ok=True)
                if cfg["radiation"]:
                    fields["sm"] = np.full((NLAT, NLON), np.nan)      # NaN: no soil moisture for this step, stored as "missing"
                    soil = fetch_soil(client, run, step, workdir)
                    if soil:
                        try:
                            got = read_soil(soil)
                            if got is not None:
                                fields["sm"] = got
                            else:
                                log(f"step {step}: soil file held no vsw")
                        except Exception as err:  # noqa: BLE001 - unreadable file: this step goes without
                            log(f"step {step}: soil file unreadable ({err})")
                        soil.unlink(missing_ok=True)
                    fields["10fg3"] = np.full((NLAT, NLON), np.nan)   # NaN: no gust for this step, stored as "missing"
                    gust = fetch_gust(client, run, step, workdir)
                    if gust:
                        try:
                            got = read_fields([gust], {"10fg3"})["10fg3"]
                            fields["10fg3"] = got
                        except SystemExit as err:      # the file came but held no gust: leave it missing
                            log(f"step {step}: gust file unreadable ({err})")
                        gust.unlink(missing_ok=True)
                spent["download"] += t1 - t0
                spent["read"] += time.perf_counter() - t1

            # tp is accumulated from the start of the forecast, so the rate
            # over this step is the difference from the step before. Step 0 is
            # all zeros by definition.
            accumulated = fields["tp"]
            if step == 0:
                fields["tp"] = np.zeros_like(accumulated)
            elif previous_tp is None:
                raise SystemExit(
                    f"step {step} needs the step before it for precipitation; "
                    "run consecutive steps or start at 0"
                )
            else:
                # Total over the gap since the previous step, scaled to the
                # 3-hour unit the layer is published in (a no-op for IFS).
                gap = step - prev_tp_step
                fields["tp"] = np.maximum(accumulated - previous_tp, 0.0) * (3.0 / gap)
            if cfg.get("snowfall"):
                # Snowfall is accumulated like tp; its rate over the same window. Computed after the
                # tp bookkeeping above, with the same gap, so the two stay comparable.
                acc_sf = fields["sf"]
                fields["sf"] = (np.zeros_like(acc_sf) if step == 0
                                else np.maximum(acc_sf - previous_sf, 0.0) * (3.0 / (step - prev_tp_step)))
                previous_sf = acc_sf
            previous_tp = accumulated
            prev_tp_step = step

            if cfg["radiation"]:
                # Same for radiation: the mean flux over the window since the step
                # before, in W m-2. Step 0 has none; thermal.py says what it does then.
                window = None
                if step > 0:
                    if previous_rad is None:
                        raise SystemExit(
                            f"step {step} needs the step before it for radiation; "
                            "run consecutive steps or start at 0"
                        )
                    prev_step, prev = previous_rad
                    seconds = (step - prev_step) * 3600.0
                    window = {k: np.maximum(fields[k] - prev[k], 0.0) / seconds for k in RADIATION}
                    span = (run + dt.timedelta(hours=prev_step), run + dt.timedelta(hours=step))
                else:
                    span = (run, run)
                previous_rad = (step, {k: fields[k] for k in RADIATION})
                t0 = time.perf_counter()
                # UTCI is computed from the corrected inputs and sun Tmrt (utci_correction.py) when the
                # correction is on; wet-bulb, UV and the 2 m temperature layer keep the raw model value.
                if corr_on:
                    mask = land if land is not None else fields.get("lsm", np.zeros((NLAT, NLON)))
                    ufields = utci_correction.adjust_inputs(fields, run + dt.timedelta(hours=step),
                                                            grid_lat, grid_lon, mask)
                else:
                    ufields = fields
                fields["utci_sun"], fields["utci_shade"] = utci_sun_shade(ufields, window, *span,
                                                                         correct_tmrt=corr_on)
                # the same cell moved 1000 m up and down, for the page's per-pixel terrain correction
                assert tuple(LAYERS["utci_sun"]["terrain"]["dz"]) == SHIFT_DZ_M
                (fields["utci_sun_up"], fields["utci_shade_up"]), (fields["utci_sun_down"], fields["utci_shade_down"]) = \
                    utci_at_shifts(ufields, window, *span, correct_tmrt=corr_on)
                fields["rh"] = relative_humidity(fields["2t"], fields["2d"])
                fields["wetbulb"] = wet_bulb(fields["2t"], fields["rh"])
                fields["uvi"] = uv_index(fields, window, *span)
                spent["thermal"] += time.perf_counter() - t0

            if terrain_w is None:
                terrain_w = terrain_weight(fields["sp"])
            fields["msl"] = smooth_over_terrain(fields["msl"], terrain_w)

            if cfg["fronts_lows"]:
                t0 = time.perf_counter()
                front_lines = detect_fronts(fields["t850"], fields["r850"], fields["u850"], fields["v850"], fields["msl"], terrain_w)
                spent["fronts"] += time.perf_counter() - t0
                t0 = time.perf_counter()
                lows_by_step[step] = detect_lows(fields["msl"])
                spent["lows"] += time.perf_counter() - t0
                sink.put(f"runs/{run_id}/fronts/f{step:03d}.json",
                         json.dumps(front_lines, separators=(",", ":")).encode(), "application/json", CACHE_RUN_FILES)
                written += 1

            series.add_step(step_index, fields)

            # Encoding is CPU-bound and already fast (see "encode"/"png" in the timing log), so it stays a plain
            # sequential pass; only the network upload is parallelised, across a step's ~16 layers, the way
            # wind_tiles.py already parallelises a single layer's 684 tiles. A layer's picture and (for
            # wind/windspeed) its tiles still go up as one unit per layer, so a failure in any of them raises
            # out of the pool and aborts the run exactly as a failing sink.put() always did: future.result()
            # re-raises it here, before the manifest or latest.json are ever reached (see the module
            # docstring's safety design).
            to_publish = []
            for layer, spec in layers.items():
                published = spec.get("publish_as", layer)
                t0 = time.perf_counter()
                rgba = encode(layer, [fields[p] for p in spec["params"]])
                t1 = time.perf_counter()
                body = image_bytes(rgba)
                spent["encode"] += t1 - t0
                spent["png"] += time.perf_counter() - t1
                to_publish.append((published, body, rgba))

            def _publish_layer(published: str, body: bytes, rgba: np.ndarray, step: int = step) -> tuple[int, int]:
                sink.put(
                    f"runs/{run_id}/{published}/f{step:03d}.{IMAGE_FORMAT}",
                    body,
                    f"image/{IMAGE_FORMAT}",
                    CACHE_RUN_FILES,
                )
                n_written, n_bytes = 1, len(body)
                # Tiled alongside the unchanged global picture above (REVISION 20, wind_tiles.py): a page that
                # reads the manifest's "tiles" block fetches only what the view needs instead of this whole file.
                if published in TILED_LAYERS:
                    n_bytes += write_tiles(sink, run_id, published, step, rgba, CACHE_RUN_FILES)
                    n_written += NTY * NTX
                return n_written, n_bytes

            t2 = time.perf_counter()
            with concurrent.futures.ThreadPoolExecutor(max_workers=LAYER_UPLOAD_WORKERS) as pool:
                futures = [pool.submit(_publish_layer, *args) for args in to_publish]
                for future in futures:
                    n_written, n_bytes = future.result()
                    written += n_written
                    total_bytes += n_bytes
            spent["upload"] += time.perf_counter() - t2

            for g in grib or []:
                g.unlink(missing_ok=True)
            log(f"step {step:3d} done  ({total_bytes/1024/1024:.0f} MB so far, "
                f"{time.perf_counter() - step_started:.0f} s)")

        if cfg["fronts_lows"]:
            sink.put(f"runs/{run_id}/lows.json",
                     json.dumps({"run": run_id, "tracks": track_lows(lows_by_step)}, separators=(",", ":")).encode(),
                     "application/json", CACHE_RUN_FILES)

        t0 = time.perf_counter()
        pts_bytes = series.write(sink, run_id, steps, CACHE_RUN_FILES, log=log)
        spent["upload"] += time.perf_counter() - t0
        total_bytes += pts_bytes
        written += NTY * NTX
        log(f"meteogram tiles: {pts_bytes/1024/1024:.0f} MB")

        manifest = {
            "format_version": FORMAT_VERSION,
            "revision": REVISION,
            "format": IMAGE_FORMAT,          # extension of the field pictures (absent in older runs: "png")
            "run": run_id,
            "model": cfg["label"],
            "model_id": args.model,
            "generated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
            "grid": {
                "width": NLON,
                "height": NLAT,
                "lon_min": -180.0,
                "lon_max": 180.0,
                "lat_min": -90.0,
                "lat_max": 90.0,
            },
            "steps": steps,
            # "tiles" (REVISION 20, wind_tiles.py): wind and windspeed are also published as tiles, alongside the
            # global picture above; a page that reads this fetches only what the view needs, not the whole file.
            "layers": {
                spec.get("publish_as", name): {
                    **layer_manifest(name),
                    **({"tiles": tiles_meta()} if spec.get("publish_as", name) in TILED_LAYERS else {}),
                }
                for name, spec in layers.items()
            },
            **({"utci_correction": corr_meta} if corr_meta else {}),   # UTCI inputs and sun Tmrt corrected, see utci_correction.py
            "points": series.meta(steps),   # meteogram tiles under pts/, see pointseries.py
            "fronts": cfg["fronts_lows"],        # fronts/fNNN.json per step: GeoJSON, see fronts.py
            "lows": cfg["fronts_lows"],          # lows.json: tracked low-pressure centres, see lows.py
            "attribution": cfg["attribution"],
            "licence": "CC BY 4.0",
        }
        sink.put(
            f"runs/{run_id}/manifest.json",
            json.dumps(manifest, indent=2).encode(),
            "application/json",
            CACHE_RUN_FILES,
        )

        # Everything is up. Only now does the run become visible.
        sink.put(
            "latest.json",
            json.dumps({"run": run_id, "manifest": f"runs/{run_id}/manifest.json"}).encode(),
            "application/json",
            CACHE_LATEST,
        )
        log(f"published {run_id}: {written} files, {total_bytes/1024/1024:.0f} MB")
        total = time.perf_counter() - build_started
        log("timing: " + ", ".join(f"{k} {v:.0f} s ({100 * v / total:.0f}%)" for k, v in spent.items())
            + f", total {total/60:.1f} min")

        prune(sink, keep=args.keep, current=run_id)
    finally:
        shutil.rmtree(workdir, ignore_errors=True)


def prune(sink: Sink, keep: int, current: str) -> None:
    runs = sink.list_run_prefixes()
    stale = [r for r in runs if r != current][: max(0, len(runs) - keep)]
    for name in stale:
        log(f"deleting old run {name}")
        sink.delete_run(name)


def parse_steps(value: str) -> list[int]:
    return [int(piece) for piece in value.split(",") if piece.strip()]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", choices=sorted(MODELS), default="ifs",
                        help="ifs (default) or aifs; aifs is written under aifs/")
    parser.add_argument("--run", help="run to build, e.g. 2026-11-11T00Z; default newest")
    parser.add_argument("--steps", type=parse_steps, help="comma-separated, default 0..144 by 3 (IFS) or by 6 (AIFS)")
    parser.add_argument("--dry-run", action="store_true", help="write to --dest instead of R2")
    parser.add_argument("--offline", action="store_true", help="skip ECMWF; for wiring tests only")
    parser.add_argument("--dest", default="./out", help="output directory for --dry-run")
    parser.add_argument("--keep", type=int, default=2, help="how many runs to retain")
    parser.add_argument("--force", action="store_true",
                        help="rebuild even if this run is already published")
    parser.add_argument("--no-utci-correction", action="store_true",
                        help="compute UTCI from the raw model inputs (utci_correction.py is on by default; IFS only)")
    args = parser.parse_args()

    if args.offline and not args.dry_run:
        parser.error("--offline only makes sense with --dry-run")
    build(args)


if __name__ == "__main__":
    main()
