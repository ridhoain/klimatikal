"""
200 hPa velocity potential and its MJO-band divergent wind, for the Equatorial waves preset.

Why: the velocity potential chi of the upper-level wind is the smooth, planetary-scale picture of the
MJO's circulation: the air flowing out of the convective centre aloft and in again elsewhere. On three
years (2020 to 2022, NOAA OLR and NCEP winds; scratch experiment of 26 December 2026) the MJO band of
chi200 agreed better with the BoM RMM index than OLR did (R2 against RMM1 0.45 against 0.28; real-time
correlation 0.35 against 0.18) and settled a little earlier at the end of a record (error 0.92 against
1.01 on the newest day). It does NOT fix the end-of-record problem, and in that test adding OLR to chi
gained nothing, so the two stay separate fields. Only the MJO band was tested; Kelvin was not.

What this module does:
  * velocity_potential(u, v): chi (units of 10^6 m2 s-1) from a 200 hPa wind on the 1 degree archive grid,
    by solving laplacian(chi) = divergence with spherical harmonics (numpy only, lmax 60);
  * a day archive like olr_record's, under chi/record/: seeded once from ERA5 (CDS, 200 hPa u and v at
    00, 06, 12 and 18 UTC, daily mean) and topped up daily from the IFS open data (00Z run, the same four
    times, lead 0), with forecast days after it;
  * build(): the MJO band of chi (olr_waves.filter_wave, the same filter as the OLR waves), then the
    divergent wind of that band, u = d chi / (a cos lat d lon), v = d chi / (a d lat), written as one small
    vector PNG per published day (the site's "vector8" encoding, equirectangular, row 0 north).

The wind is the MJO's own divergent flow, a few m/s at most: it is a model and reanalysis diagnostic, not
an observation, and not a wind forecast to plan by. Daily means of four instants (00, 06, 12, 18 UTC), not
of 24 hours.

    python3 chi_wind.py seed --start 2026-03-01 --end 2026-12-19 --dry-run --dest ../web/data/preset-test
    python3 chi_wind.py update --dry-run --dest ../web/data/preset-test
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import io
import json
import tempfile
from functools import lru_cache
from pathlib import Path

import numpy as np

import olr_forecast
import olr_record
import olr_waves
from himawari import Sink, log
from olr_record import CACHE_FILE, CACHE_INDEX, LATS, LONS

A = 6.371e6                    # Earth radius, m
UNIT = 1.0e6                   # chi is kept in 10^6 m2 s-1
LMAX = 60                      # spherical-harmonic truncation: the MJO is wavenumber 1 to 5, the 1 degree grid carries more
LEVEL = 200                    # hPa
HOURS = (0, 6, 12, 18)         # the instants averaged into a day (ERA5 and the IFS run both have them)
INDEX_KEY = "chi/record/index.json"
WIND_RANGE = 4.0               # m s-1 either side of zero in the published pictures (8 bits: 0.03 m/s per step; the MJO band peaks near 2)
FADE_FROM, FADE_TO = 20.0, 30.0     # the divergent wind fades to nothing between these latitudes
WAVE_LAT = 30.0


# --------------------------------------------------------------------------
# chi from the wind
# --------------------------------------------------------------------------

def divergence(u: np.ndarray, v: np.ndarray, lats: np.ndarray, lons: np.ndarray) -> np.ndarray:
    """Horizontal divergence (s-1) of a wind on a regular grid, lat ascending, lon periodic: centred
    differences. u, v: (..., lat, lon). The pole rows copy their neighbours."""
    phi = np.deg2rad(lats)
    dlam = np.deg2rad(float(np.median(np.diff(lons))))
    cos = np.cos(phi)[:, None]
    dudl = (np.roll(u, -1, axis=-1) - np.roll(u, 1, axis=-1)) / (2.0 * dlam)
    dvcdp = np.gradient(v * cos, phi, axis=-2)
    with np.errstate(divide="ignore", invalid="ignore"):
        d = (dudl + dvcdp) / (A * cos)
    d[..., 0, :] = d[..., 1, :]
    d[..., -1, :] = d[..., -2, :]
    return d


@lru_cache(maxsize=4)
def _legendre(lats_key: tuple, lmax: int):
    """Orthonormal associated Legendre functions of sin(lat) on the grid: P[m] is (l from m to lmax, lat),
    and the quadrature weights (cos lat dlat, trapezoid). Orthonormal on [-1, 1] in sin(lat), so the
    coefficient of a latitude profile is a plain weighted sum."""
    lats = np.array(lats_key)
    phi = np.deg2rad(lats)
    x, s = np.sin(phi), np.cos(phi)
    w = np.cos(phi) * np.gradient(phi)
    pmm = np.full_like(x, np.sqrt(0.5))
    tables = {}
    for m in range(lmax + 1):
        if m > 0:
            pmm = np.sqrt((2 * m + 1) / (2.0 * m)) * s * pmm
        rows = [pmm]
        if lmax > m:
            rows.append(np.sqrt(2 * m + 3.0) * x * pmm)
        for l in range(m + 2, lmax + 1):
            a = np.sqrt((4.0 * l * l - 1.0) / (l * l - m * m))
            b = np.sqrt(((l - 1.0) ** 2 - m * m) / (4.0 * (l - 1.0) ** 2 - 1.0))
            rows.append(a * (x * rows[-1] - b * rows[-2]))
        tables[m] = np.array(rows)
    return tables, w


def chi_from_divergence(d: np.ndarray, lats: np.ndarray, lmax: int = LMAX) -> np.ndarray:
    """Solve laplacian(chi) = d on the sphere. d: (lat, lon) in s-1, lat ascending -90..90, lon periodic and
    equally spaced -> chi (lat, lon) in m2 s-1 with zero global mean (chi is only defined up to a constant)."""
    nlon = d.shape[-1]
    lmax = min(lmax, nlon // 2 - 1)
    tables, w = _legendre(tuple(np.round(lats, 6)), lmax)
    dm = np.fft.rfft(np.nan_to_num(d), axis=-1) / nlon                  # (lat, m)
    out = np.zeros_like(dm)
    for m in range(lmax + 1):
        p = tables[m]                                                   # (l - m + 1, lat)
        c = p @ (w * dm[:, m])                                 # coefficients of this wavenumber
        ls = np.arange(m, lmax + 1)
        scale = np.zeros(len(ls))
        ok = ls > 0
        scale[ok] = -(A ** 2) / (ls[ok] * (ls[ok] + 1.0))
        out[:, m] = (c * scale) @ p
    return np.fft.irfft(out * nlon, n=nlon, axis=-1)


def velocity_potential(u: np.ndarray, v: np.ndarray, lats: np.ndarray = LATS, lons: np.ndarray = LONS,
                       lmax: int = LMAX) -> np.ndarray:
    """chi in 10^6 m2 s-1 from a wind (m s-1) on the archive grid, (lat, lon)."""
    return chi_from_divergence(divergence(u, v, lats, lons), lats, lmax) / UNIT


def divergent_wind(chi: np.ndarray, lats: np.ndarray, lons: np.ndarray):
    """The wind of a chi field (10^6 m2 s-1): u = d chi / (a cos lat d lon), v = d chi / (a d lat), in m s-1,
    faded to zero between 20 and 30 degrees latitude and zero beyond. chi: (..., lat, lon)."""
    phi = np.deg2rad(lats)
    dlam = np.deg2rad(float(np.median(np.diff(lons))))
    c = np.asarray(chi, dtype=np.float64) * UNIT
    cos = np.cos(phi)[:, None]
    u = (np.roll(c, -1, axis=-1) - np.roll(c, 1, axis=-1)) / (2.0 * dlam) / (A * cos)
    v = np.gradient(c, phi, axis=-2) / A
    fade = np.clip((FADE_TO - np.abs(lats)) / (FADE_TO - FADE_FROM), 0.0, 1.0)[:, None]
    return u * fade, v * fade


# --------------------------------------------------------------------------
# daily winds -> chi
# --------------------------------------------------------------------------

def chi_of_day(u_stamps: np.ndarray, v_stamps: np.ndarray) -> np.ndarray:
    """Daily chi from the winds at the instants of a day, (n, lat, lon) on the archive grid: the mean of the
    winds first (the divergence is linear, so this is the mean of the instants' chi)."""
    return velocity_potential(np.nanmean(u_stamps, axis=0), np.nanmean(v_stamps, axis=0))


def read_era5_uv(path: str):
    """A CDS NetCDF of 200 hPa u and v at 00, 06, 12 and 18 UTC -> (dates, chi (days, lat, lon) on the archive
    grid). A date needs all four instants."""
    from netCDF4 import Dataset, num2date

    with Dataset(path) as ds:
        for name in ("u", "v"):
            if name not in ds.variables:
                raise SystemExit(f"{path}: no variable {name!r} (has {sorted(ds.variables)})")
        tname = "valid_time" if "valid_time" in ds.variables else "time"
        tv = ds.variables[tname]
        times = num2date(tv[:], tv.units, only_use_cftime_datetimes=False, only_use_python_datetimes=True)
        la = ds.variables["latitude" if "latitude" in ds.variables else "lat"][:]
        lo = ds.variables["longitude" if "longitude" in ds.variables else "lon"][:]
        by_day: dict[dt.date, list[int]] = {}
        for i, t in enumerate(times):
            by_day.setdefault(t.date(), []).append(i)
        dates, days = [], []

        def block(var, idx):
            x = np.ma.filled(ds.variables[var][idx[0]:idx[-1] + 1].astype(np.float64), np.nan)
            while x.ndim > 3:                       # a length-one pressure level axis
                x = x[:, 0]
            return olr_record.to_archive_grid(x, la, lo)

        for d in sorted(by_day):
            idx = by_day[d]
            if len(idx) != len(HOURS):
                continue
            dates.append(d)
            days.append(chi_of_day(block("u", idx), block("v", idx)))
    return dates, (np.stack(days) if days else np.empty((0, len(LATS), len(LONS))))


def era5_months(client, year: int, months: list[int], workdir: Path):
    """Several months of one year in one CDS request -> (dates, chi)."""
    target = workdir / f"era5-uv{LEVEL}-{year}{months[0]:02d}-{months[-1]:02d}.nc"
    if not target.exists():
        client.retrieve("reanalysis-era5-pressure-levels", {
            "product_type": ["reanalysis"],
            "variable": ["u_component_of_wind", "v_component_of_wind"],
            "pressure_level": [str(LEVEL)],
            "year": [f"{year}"], "month": [f"{m:02d}" for m in months],
            "day": [f"{d:02d}" for d in range(1, 32)],
            "time": [f"{h:02d}:00" for h in HOURS],
            "grid": [1, 1], "data_format": "netcdf", "download_format": "unarchived",
        }, str(target))
    return read_era5_uv(str(target))


# --------------------------------------------------------------------------
# IFS open data: the days after the ERA5 record, and the forecast
# --------------------------------------------------------------------------

def _read_uv_grib(path: Path):
    """u and v at 200 hPa from one GRIB file with several steps -> the mean over the steps, on the file's grid."""
    import cfgrib

    got = {}
    for ds in cfgrib.open_datasets(str(path)):
        for name in ("u", "v"):
            if name in ds:
                x = ds[name]
                got[name] = (np.asarray(x.values, dtype=np.float64), x.latitude.values, x.longitude.values)
    if "u" not in got or "v" not in got:
        raise SystemExit(f"{path}: need u and v, found {sorted(got)}")
    out = []
    for name in ("u", "v"):
        a = got[name][0]
        while a.ndim > 2:
            a = np.nanmean(a, axis=0)
        out.append(a)
    return out[0], out[1], got["u"][1], got["u"][2]


def fetch_day(client, run: dt.date, lead: int, workdir: Path):
    """The wind of run + lead days from the 00Z run's steps 24*lead + 0, 6, 12, 18 -> chi on the archive grid."""
    target = workdir / f"uv{LEVEL}-{run:%Y%m%d}-{lead:02d}.grib2"
    if not target.exists():
        client.retrieve(date=run.strftime("%Y%m%d"), time=0, stream="oper", type="fc",
                        step=[24 * lead + h for h in HOURS], levtype="pl", levelist=LEVEL,
                        param=["u", "v"], target=str(target))
    u, v, la, lo = _read_uv_grib(target)
    u1 = olr_forecast.regrid(u, la, lo, LATS, LONS)
    v1 = olr_forecast.regrid(v, la, lo, LATS, LONS)
    return velocity_potential(u1, v1)


def extension(client, last_obs: dt.date, workdir: Path, observed_tail: np.ndarray | None = None,
              tail_dates: list[dt.date] | None = None, days: int = olr_forecast.EXTENSION_DAYS):
    """Forecast days after `last_obs` on the archive grid -> (dates, chi (days, lat, lon), bias or None), shifted
    by the latitude bias of the newest observed days where a run still covers them (as olr_forecast.extension)."""
    run = olr_forecast.newest_run(client)
    want = [last_obs + dt.timedelta(days=i + 1) for i in range(days)]
    want = [t for t in want if 24 * ((t - run).days + 1) <= olr_forecast.MAX_STEP]
    overlap = list(tail_dates or [])[-olr_forecast.OVERLAP_DAYS:]
    stacks = {}
    for t, r, lead in olr_forecast.plan(want + overlap, run):
        try:
            stacks[t] = fetch_day(client, r, lead, workdir)
        except Exception as exc:  # noqa: BLE001 - an overlap day whose run the server has dropped (404) is only skipped
            if t in want:
                raise
            log(f"chi overlap day {t} not available ({type(exc).__name__}); bias from the other days")
    ext = np.stack([stacks[t] for t in want])
    bias = None
    have = [i for i, t in enumerate(overlap) if t in stacks]
    if observed_tail is not None and have:
        obs = observed_tail[-len(overlap):][have]
        bias = olr_forecast.bias_by_latitude(obs, np.stack([stacks[overlap[i]] for i in have]), lats=LATS)
        ext = ext + bias[None, :, None]
    return want, ext, bias


# --------------------------------------------------------------------------
# the archive (same layout and rules as olr_record, under chi/)
# --------------------------------------------------------------------------

def read_index(sink: Sink) -> list[dt.date]:
    idx = sink.read_json(INDEX_KEY)
    return sorted(dt.date.fromisoformat(d) for d in idx["dates"]) if idx else []


def write_index(sink: Sink, dates) -> None:
    body = json.dumps({"grid": {"lat": [-90, 90, 1], "lon": [-180, 179, 1]}, "unit": "1e6 m2 s-1", "level_hpa": LEVEL,
                       "dates": [d.isoformat() for d in sorted(set(dates))]}, separators=(",", ":")).encode()
    sink.put(INDEX_KEY, body, "application/json", CACHE_INDEX)


def put_day(sink: Sink, day: dt.date, chi: np.ndarray) -> None:
    buf = io.BytesIO()
    np.savez_compressed(buf, chi=np.asarray(chi, dtype=np.float16))     # 0.03 at 30: far below the signal
    sink.put(f"chi/record/{day:%Y%m%d}.npz", buf.getvalue(), "application/octet-stream", CACHE_FILE)


def get_day(sink: Sink, day: dt.date):
    raw = sink.read_bytes(f"chi/record/{day:%Y%m%d}.npz")
    return None if raw is None else np.load(io.BytesIO(raw))["chi"].astype(np.float64)


def load(sink: Sink, days: int):
    """The newest `days` of the archive, short holes filled -> (dates, chi), or None when there is no archive."""
    have = read_index(sink)
    if not have:
        return None
    want = have[-days:]
    fields = []
    for d in want:
        f = get_day(sink, d)
        if f is None:
            raise SystemExit(f"chi archive index lists {d} but chi/record/{d:%Y%m%d}.npz is missing")
        fields.append(f)
    full, chi, filled = olr_record.fill_gaps(want, np.stack(fields))
    if filled:
        log(f"chi: interpolated {len(filled)} missing day(s): {', '.join(d.isoformat() for d in filled)}")
    ok = np.isfinite(chi).reshape(len(full), -1).any(axis=1)
    if not ok.all():
        start = max(i for i in range(len(full)) if not ok[i]) + 1
        log(f"chi archive has a hole of more than {olr_record.MAX_FILL_DAYS} days before {full[start]}; using the days after it")
        full, chi = full[start:], chi[start:]
    return full, chi


def seed(sink: Sink, client, start: dt.date, end: dt.date, workdir: Path) -> int:
    """Fill the archive from ERA5, in a few large requests one after the other. A download already in
    `workdir` is not requested again."""
    have = set(read_index(sink))
    added = 0
    cds = client() if callable(client) else client
    for y, months in olr_record.chunks(start, end):
        dates, chi = era5_months(cds, y, months, workdir)
        for d, f in zip(dates, chi):
            if start <= d <= end and d not in have:
                put_day(sink, d, f)
                have.add(d)
                added += 1
        write_index(sink, have)
        log(f"ERA5 chi {y} months {months[0]}-{months[-1]}: archive now {len(have)} days")
    return added


def update(sink: Sink, ifs_client, today: dt.date, workdir: Path, fetch=None) -> list[dt.date]:
    """Add the days after the newest archived one, up to yesterday, from the IFS 00Z runs at lead 0."""
    have = read_index(sink)
    if not have:
        raise SystemExit("the chi archive is empty: run `chi_wind.py seed` first")
    run = olr_forecast.newest_run(ifs_client) if fetch is None else today
    oldest_kept = run - dt.timedelta(days=3)
    added = []
    d = have[-1] + dt.timedelta(days=1)
    while d <= today - dt.timedelta(days=1):
        if d < oldest_kept and fetch is None:
            log(f"chi {d}: the open-data server no longer has that run; leaving a hole")
            d += dt.timedelta(days=1)
            continue
        try:
            chi = fetch(d) if fetch is not None else fetch_day(ifs_client, d, 0, workdir)
        except Exception as exc:  # noqa: BLE001 - a run the server has already dropped (404) or a bad file is a hole, not a failed job
            log(f"chi {d}: not available ({type(exc).__name__}); leaving a hole")
            d += dt.timedelta(days=1)
            continue
        put_day(sink, d, chi)
        added.append(d)
        d += dt.timedelta(days=1)
    if added:
        write_index(sink, have + added)
        log(f"chi archive: added {added[0]} to {added[-1]}")
    else:
        log("chi archive is up to date")
    return added


# --------------------------------------------------------------------------
# the published pictures
# --------------------------------------------------------------------------

def wind_png(u: np.ndarray, v: np.ndarray) -> bytes:
    """u and v (m s-1, lat ascending -90..90, lon -180..179) as the site's vector8 picture: equirectangular,
    row 0 = 90N, column 0 = 180W, u in R and v in G, scaled over +-WIND_RANGE, alpha 255."""
    from PIL import Image

    def enc(x):
        return np.round((np.clip(x, -WIND_RANGE, WIND_RANGE) + WIND_RANGE) / (2 * WIND_RANGE) * 255.0).astype(np.uint8)

    rgba = np.zeros(u.shape + (4,), dtype=np.uint8)
    rgba[..., 0], rgba[..., 1], rgba[..., 3] = enc(u[::-1]), enc(v[::-1]), 255
    buf = io.BytesIO()
    Image.fromarray(rgba, "RGBA").save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def decode_wind_png(raw: bytes):
    """Inverse of wind_png, for tests: -> (u, v) in m s-1, lat ascending."""
    from PIL import Image

    a = np.asarray(Image.open(io.BytesIO(raw)).convert("RGBA")).astype(np.float64)
    dec = lambda c: c / 255.0 * 2 * WIND_RANGE - WIND_RANGE
    return dec(a[::-1, :, 0]), dec(a[::-1, :, 1])


def mjo_chi(dates, chi: np.ndarray, extension: tuple | None = None, keep_extension: bool = True) -> np.ndarray:
    """The MJO band of chi over the record (and the forecast days when given) -> (days, lat in +-30, lon).
    Same filter and end taper as the OLR waves (olr_waves.filter_waves)."""
    band = np.abs(LATS) <= WAVE_LAT
    a = chi[:, band, :]
    ext = None if extension is None else extension[1][:, band, :]
    return olr_waves.filter_waves(a, LATS[band], names=["mjo"], extension=ext, keep_extension=keep_extension)["mjo"]


def build_winds(dates, chi: np.ndarray, sink: Sink, want: list[dt.date], extension: tuple | None = None,
                prefix: str = "olr/") -> tuple[dict, dict | None]:
    """Publish one wind picture for each date of `want` that the chi record (plus forecast days) covers ->
    ({date iso: file name under olr/}, manifest block). Pictures are named by content, so a rebuild with
    nothing new changes nothing. A record shorter than the wave filter wants gives ({}, None)."""
    if len(dates) < olr_waves_record_days():
        log(f"chi record is {len(dates)} days; {olr_waves_record_days()} are wanted for the filter: no wind published")
        return {}, None
    if extension is not None and extension[1].shape[0] < olr_waves.MIN_EXTENSION_DAYS:
        extension = None
    all_dates = list(dates) + (list(extension[0]) if extension is not None else [])
    band = np.abs(LATS) <= WAVE_LAT
    mjo = mjo_chi(dates, chi, extension, keep_extension=extension is not None)
    where = {d: i for i, d in enumerate(all_dates)}
    files, rms = {}, []
    for day in want:
        k = where.get(day)
        if k is None or k >= mjo.shape[0]:
            continue
        full = np.zeros((len(LATS), len(LONS)))
        full[band] = mjo[k]
        u, v = divergent_wind(full, LATS, LONS)
        body = wind_png(u, v)
        name = f"chi/{day:%Y%m%d}-{hashlib.sha256(body).hexdigest()[:8]}.png"
        if not sink.exists(prefix + name):
            sink.put(prefix + name, body, "image/png", CACHE_FILE)
        files[day.isoformat()] = name
        rms.append(float(np.sqrt(np.mean(np.hypot(u, v)[band] ** 2))))
    if not files:
        return {}, None
    block = {
        "unit": "m s-1", "range": [-WIND_RANGE, WIND_RANGE], "level_hpa": LEVEL,
        "grid": {"lat": [90, -90, 1], "lon": [-180, 179, 1]},
        "band": "MJO: eastward, wavenumber 1 to 5, 30 to 96 days (same filter as the OLR waves)",
        "method": ("divergent wind of the MJO band of the 200 hPa velocity potential; ERA5 (Copernicus Climate Change Service) "
                   "and ECMWF IFS open data (CC BY 4.0), four times a day; a model diagnostic, not an observation or a wind forecast"),
        "typical_ms": round(float(np.median(rms)), 2),
        "faded_between_deg": [FADE_FROM, FADE_TO],
        "forecast_days": 0 if extension is None else int(extension[1].shape[0]),
    }
    return files, block


def olr_waves_record_days() -> int:
    """Days of record the wave filter wants (olr_anom.WAVE_RECORD_DAYS)."""
    import olr_anom

    return olr_anom.WAVE_RECORD_DAYS


# --------------------------------------------------------------------------
# command line
# --------------------------------------------------------------------------

def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("seed", "update", "push"):
        p = sub.add_parser(name)
        p.add_argument("--dry-run", action="store_true", help="write to --dest instead of R2")
        p.add_argument("--dest", default="./out")
        if name == "push":
            p.add_argument("--src", required=True, help="folder holding chi/record/ from a --dry-run seed")
        if name == "seed":
            p.add_argument("--start", type=dt.date.fromisoformat, required=True)
            p.add_argument("--end", type=dt.date.fromisoformat, required=True)
            p.add_argument("--workdir", default=None, help="keep the downloaded files here (default: a temporary folder)")
    args = ap.parse_args()
    with tempfile.TemporaryDirectory() as work:
        sink = Sink(args.dest, args.dry_run)
        if args.cmd == "push":
            src = Path(args.src)
            files = sorted((src / "chi" / "record").glob("*.npz"))
            if not files:
                raise SystemExit(f"no chi/record/*.npz under {src}")
            sent = 0
            for f in files:
                key = f"chi/record/{f.name}"
                if not sink.exists(key):
                    sink.put(key, f.read_bytes(), "application/octet-stream", CACHE_FILE)
                    sent += 1
            if (src / INDEX_KEY).exists():
                sink.put(INDEX_KEY, (src / INDEX_KEY).read_bytes(), "application/json", CACHE_INDEX)
            log(f"pushed {sent} new chi day files")
        elif args.cmd == "seed":
            import cdsapi

            log(f"seeded {seed(sink, cdsapi.Client, args.start, args.end, Path(args.workdir or work))} days")
        else:
            update(sink, olr_forecast.open_client(), dt.datetime.now(dt.timezone.utc).date(), Path(work))


if __name__ == "__main__":
    main()
