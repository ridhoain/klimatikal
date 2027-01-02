"""
Forecast OLR to extend the observed record, so the wave filters have something past "today" to work with
(olr_waves.py: without it the newest 10 to 20 days of a wave map are provisional).

Source: ECMWF open data, IFS HRES 0.25 degree (CC BY 4.0), the accumulated top net thermal radiation `ttr`
(J m-2 from the start of the forecast, negative because the flux is upward). The daily mean OLR of a day is
minus the difference of two 24-hour-apart steps over 86400 s. Checked on 2026-11-28 00Z: global mean 225 W m-2
and range 119 to 322, which is right. `oper` is published out to step 360 at 00 and 12 UTC, so 15 days
past a run are available; the 24-hourly steps all exist.

Day t (UTC) comes from the 00Z run of the same date when that run is still on the server (the open data
keeps about four days), at lead 0; otherwise from the newest 00Z run, at the lead that reaches t. The
observed record ends one to two days behind, so the gap days come from fresh runs and the later days from
the newest one.

Model OLR is not observed OLR. Left alone, a constant offset between the two would sit as a step at the
seam and leak into the lowest wave bands. `bias_by_latitude` measures it from the days both exist and the
extension is shifted by it. That is a zonal-mean correction from a few days, a rough fix, not a
model-output-statistics scheme: the extension also damps the waves it carries (the model's own skill falls
with lead), which the synthetic edge test in test_olr_waves.py bounds but real data has not.
"""

from __future__ import annotations

import datetime as dt
from pathlib import Path

import numpy as np

import ecmwf_client

DAY_S = 86400.0
EXTENSION_DAYS = 15          # past the newest observed day; olr_waves.MIN_EXTENSION_DAYS is 14
OVERLAP_DAYS = 3             # observed days compared with the forecast to measure its bias
MAX_STEP = 360


def olr_from_ttr(acc_end: np.ndarray, acc_start: np.ndarray | None) -> np.ndarray:
    """Daily mean OLR (W m-2, positive) from two accumulations of ttr (J m-2, negative). acc_start None is the
    run's own start, where the accumulation is zero."""
    start = 0.0 if acc_start is None else acc_start
    return -(np.asarray(acc_end, dtype=np.float64) - start) / DAY_S


def plan(days: list[dt.date], newest_run: dt.date, runs_kept: int = 4) -> list[tuple[dt.date, dt.date, int]]:
    """Which forecast gives each day: [(day, run date, lead in days)], lead 0 being the run's own date.
    A run of date r gives day t = r + lead from steps 24*lead and 24*(lead+1). Days before the newest run's
    date come from the run of that date when it is still kept, else from the oldest kept run; days after it
    from the newest run."""
    out = []
    oldest = newest_run - dt.timedelta(days=runs_kept - 1)
    for t in days:
        run = min(max(t, oldest), newest_run)
        lead = (t - run).days
        if lead < 0 or 24 * (lead + 1) > MAX_STEP:
            raise ValueError(f"{t} cannot be reached from the run of {run}")
        out.append((t, run, lead))
    return out


def regrid(field: np.ndarray, src_lats: np.ndarray, src_lons: np.ndarray, lats: np.ndarray, lons: np.ndarray) -> np.ndarray:
    """A 0.25 degree field onto the observed record's grid: a box smoothing as wide as the target cell, then
    bilinear interpolation (olr_anom._interp_ring). The target is coarser, so this is an area average."""
    import olr_anom

    order = np.argsort(src_lats)
    f = field[order]
    la = np.asarray(src_lats)[order]
    d_src_lat = abs(float(np.median(np.diff(la))))
    d_src_lon = abs(float(np.median(np.diff(src_lons))))
    wl = max(1, int(round(abs(float(np.median(np.diff(lats)))) / d_src_lat))) if len(lats) > 1 else 1
    wo = max(1, int(round(abs(float(np.median(np.diff(lons)))) / d_src_lon))) if len(lons) > 1 else 1
    if wl > 1:
        k = np.ones(wl) / wl
        pad = np.pad(f, ((wl // 2, wl - 1 - wl // 2), (0, 0)), mode="edge")
        f = np.stack([np.convolve(pad[:, j], k, mode="valid") for j in range(f.shape[1])], axis=1)
    if wo > 1:
        k = np.ones(wo) / wo
        f = sum(np.roll(f, s - wo // 2, axis=1) * k[s] for s in range(wo))
    lon_src = ((np.asarray(src_lons) + 180.0) % 360.0) - 180.0
    o = np.argsort(lon_src)
    return olr_anom._interp_ring(f[:, o], la, lon_src[o], np.asarray(lats), np.asarray(lons))


def bias_by_latitude(observed: np.ndarray, forecast: np.ndarray, smooth_deg: float = 5.0,
                     lats: np.ndarray | None = None) -> np.ndarray:
    """Observed minus forecast OLR, averaged over the overlap days and all longitudes -> (lat,). Smoothed
    along latitude, because a few days of weather is noise at any single latitude. Days or latitudes with
    no data are ignored."""
    diff = np.nanmean(observed - forecast, axis=(0, 2))
    if lats is not None and smooth_deg > 0:
        step = abs(float(np.median(np.diff(lats))))
        w = max(1, int(round(smooth_deg / step)))
        ok = np.isfinite(diff)
        pad = lambda x: np.pad(x, w // 2, mode="edge")
        num = np.convolve(pad(np.where(ok, diff, 0.0)), np.ones(w), mode="valid")
        den = np.convolve(pad(ok.astype(float)), np.ones(w), mode="valid")
        diff = np.where(den > 0, num / np.maximum(den, 1e-9), np.nan)
    return np.nan_to_num(diff, nan=0.0)


# --------------------------------------------------------------------------
# download (needs ecmwf-opendata, cfgrib; not exercised by the tests)
# --------------------------------------------------------------------------

def _read_ttr(path: Path):
    import cfgrib

    ds = cfgrib.open_datasets(str(path))[0]
    v = ds["ttr"]
    return np.asarray(v.values, dtype=np.float64), v.latitude.values, v.longitude.values


def fetch_day(client, run: dt.date, lead: int, workdir: Path):
    """Daily mean OLR for run + lead days, on the file's own grid: (field, lats, lons)."""
    def get(step: int):
        target = workdir / f"ttr-{run:%Y%m%d}-{step:03d}.grib2"
        if not target.exists():
            client.retrieve(date=run.strftime("%Y%m%d"), time=0, stream="oper", type="fc", step=step,
                            param="ttr", target=str(target))
        return _read_ttr(target)

    end, lats, lons = get(24 * (lead + 1))
    start = get(24 * lead)[0] if lead > 0 else None
    return olr_from_ttr(end, start), lats, lons


def open_client():
    from ecmwf.opendata import Client

    return ecmwf_client.harden(Client(source="ecmwf", model="ifs", resol="0p25"))


def newest_run(client) -> dt.date:
    latest = client.latest(stream="oper", type="fc", param="ttr", time=0)
    if latest is None:
        raise SystemExit("no 00Z IFS run is on the open-data server")
    return latest.date()


def extension(client, last_obs: dt.date, lats: np.ndarray, lons: np.ndarray, workdir: Path,
              observed_tail: np.ndarray | None = None, tail_dates: list[dt.date] | None = None,
              days: int = EXTENSION_DAYS):
    """The forecast days after `last_obs` on the observed grid -> (dates, (days, lat, lon) OLR in W m-2),
    shifted by the latitude bias measured on `observed_tail` (the newest observed days, with `tail_dates`)
    where a run still covers them. Returns the bias used too: (dates, olr, bias or None)."""
    run = newest_run(client)
    want = [last_obs + dt.timedelta(days=i + 1) for i in range(days)]
    want = [t for t in want if 24 * ((t - run).days + 1) <= MAX_STEP]     # past the run's last day there is nothing
    overlap = list(tail_dates or [])[-OVERLAP_DAYS:]
    stacks = {}
    for t, r, lead in plan(want + overlap, run):
        field, la, lo = fetch_day(client, r, lead, workdir)
        stacks[t] = regrid(field, la, lo, lats, lons)
    ext = np.stack([stacks[t] for t in want])
    bias = None
    if observed_tail is not None and overlap:
        obs = observed_tail[-len(overlap):]
        bias = bias_by_latitude(obs, np.stack([stacks[t] for t in overlap]), lats=lats)
        ext = ext + bias[None, :, None]
    return want, ext, bias
