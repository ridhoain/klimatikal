"""Check the IFS forecast's UTCI inputs at SYNOP stations, for the days in era5heat_cases.py.

    python synop_check.py fetch <case|all> <cache dir>     # OGIMET SYNOP, NOAA station list, IFS by byte range
    python synop_check.py score <case|all> <cache dir> [--csv out.csv]

What it compares: the 00 UTC IFS HRES run of the case day (ECMWF open data, CC BY 4.0), steps 3 to 24 h
(valid 03 UTC to 00 UTC next day), against the SYNOP reports at the same valid times. The model is
interpolated bilinearly to each station and moved to the station height the way the map does it
(terrain_adjust.adjusted_utci: 5.8 K/km for air temperature, 2.0 K/km for dewpoint). Reported:
air temperature, dewpoint, relative humidity and 10 m wind errors (model minus observation), and the
UTCI in sun built two ways with the same model radiant temperature: from the model's own temperature,
humidity and wind, and from the station's. Their difference is the part of the UTCI error that comes
from the inputs a station measures; stations measure no radiation, so the radiant part is not tested.

Data sources and terms:
  * SYNOP reports through OGIMET (https://www.ogimet.com/). OGIMET allows reuse with a link to it; the
    coded reports remain copyright of each country's weather service (WMO Resolution 40), so only
    statistics are published, never the reports. One request per WMO block and day, 20 s apart.
  * Station coordinates and heights: NOAA NCEI isd-history.csv (US government, public).
  * IFS: ECMWF open data, Google Cloud copy, CC BY 4.0 and ECMWF's terms.
"""
from __future__ import annotations

import csv
import datetime as dt
import json
import os
import sys
import time
import urllib.request

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
from era5heat_cases import ALL_CASES, CASES, FIELD_CASES, TRAIN_CASES  # noqa: E402

UA = {"User-Agent": "klimatikal-validation/1.0 (forecast verification; low request rate)"}
OGIMET = "https://www.ogimet.com/cgi-bin/getsynop?block={block}&begin={begin}&end={end}"
ISD_HISTORY = "https://www.ncei.noaa.gov/pub/data/noaa/isd-history.csv"
IFS = "https://storage.googleapis.com/ecmwf-open-data/{d:%Y%m%d}/00z/ifs/0p25/oper/{d:%Y%m%d}000000-{h}h-oper-fc"
STEPS = list(range(0, 25, 3))
PARAMS = ("2t", "2d", "10u", "10v", "ssrd", "ssr", "strd", "str")
STATIC = ("z", "lsm")
EXTRA = ("tcc",)              # only to sort station hours into clear and cloudy
# WMO blocks for each region (first two digits of the station id)
BLOCKS = {"indonesia": ("96", "97"), "mainland-sea": ("48",), "north-australia": ("94",),
          "maritime": ("48", "94", "96", "97")}
KNOT = 0.514444


# --------------------------------------------------------------------------
# SYNOP (FM 12) decoding: only what UTCI needs
# --------------------------------------------------------------------------

def _num(s: str) -> int | None:
    return None if "/" in s or not s.isdigit() else int(s)


def parse_synop(report: str) -> dict | None:
    """Air temperature, dewpoint or humidity, and wind from one AAXX report.

    Returns {"station", "day", "hour", "t", "td", "rh", "wind"} (degC, degC, %, m/s; None when missing),
    or None when the text is not a land SYNOP or is NIL.
    """
    g = report.replace("=", " ").split()
    if "AAXX" not in g:
        return None
    g = g[g.index("AAXX") + 1:]
    if len(g) < 4 or "NIL" in g[:3]:
        return None
    yygg, station = g[0], g[1]
    iw = yygg[4:5]
    day, hour = _num(yygg[:2]), _num(yygg[2:4])
    if day is None or hour is None:
        return None
    if day > 50:              # wind in knots is also flagged by adding 50 to the day in some old reports
        day -= 50
    out = {"station": station, "day": day, "hour": hour, "t": None, "td": None, "rh": None, "wind": None}
    body = []
    for x in g[2:]:
        if x in ("222", "333", "444", "555") or x.startswith("222"):
            break
        body.append(x)
    if len(body) < 2:
        return out
    nddff = body[1]
    rest = body[2:]
    ff = _num(nddff[3:5])
    if ff == 99 and rest and rest[0].startswith("00"):
        ff = _num(rest[0][2:5])
        rest = rest[1:]
    if ff is not None and iw in ("0", "1", "3", "4"):
        out["wind"] = ff * (KNOT if iw in ("3", "4") else 1.0)
    seen = set()
    for x in rest:
        if len(x) != 5 or x[0] in seen:
            continue
        k = x[0]
        if k not in "12":
            if k in "3456789":
                seen.add(k)
            continue
        seen.add(k)
        sign, val = x[1], _num(x[2:])
        if k == "2" and sign == "9":
            out["rh"] = None if val is None else float(val)
            continue
        if val is None or sign not in "01":
            continue
        v = (val / 10.0) * (-1.0 if sign == "1" else 1.0)
        out["t" if k == "1" else "td"] = v
    if out["rh"] is None and out["t"] is not None and out["td"] is not None:
        import thermal
        out["rh"] = float(thermal.relative_humidity(np.float64(out["t"]), np.float64(out["td"])))
    return out


# --------------------------------------------------------------------------
# downloads (cached)
# --------------------------------------------------------------------------

def _get(url: str, rng: tuple[int, int] | None = None, tries: int = 6) -> bytes:
    h = dict(UA)
    if rng:
        h["Range"] = f"bytes={rng[0]}-{rng[0] + rng[1] - 1}"
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=180) as r:
                return r.read()
        except Exception:  # noqa: BLE001 - retried below
            if k == tries - 1:
                raise
            time.sleep(5 * 2 ** k)
    raise AssertionError


def region_of(case: str) -> str:
    return next(r for r in BLOCKS if case.endswith(r))


def fetch_synop(case: str, cache: str) -> None:
    d = dt.date.fromisoformat(ALL_CASES[case]["date"])
    os.makedirs(os.path.join(cache, "synop"), exist_ok=True)
    begin, end = f"{d:%Y%m%d}0300", f"{d + dt.timedelta(days=1):%Y%m%d}0000"
    for block in BLOCKS[region_of(case)]:
        path = os.path.join(cache, "synop", f"{d:%Y%m%d}_{block}.txt")
        if os.path.exists(path):
            continue
        body = _get(OGIMET.format(block=block, begin=begin, end=end))
        with open(path, "wb") as f:
            f.write(body)
        print(case, "synop", block, body.count(b"\n"), "lines", flush=True)
        time.sleep(20)


def fetch_stations(cache: str) -> None:
    path = os.path.join(cache, "isd-history.csv")
    if not os.path.exists(path):
        with open(path, "wb") as f:
            f.write(_get(ISD_HISTORY))


def stations(cache: str) -> dict[str, tuple[float, float, float]]:
    """WMO id -> (lat, lon, height m), from the newest isd-history entry of each id."""
    best: dict[str, tuple[str, tuple[float, float, float]]] = {}
    with open(os.path.join(cache, "isd-history.csv"), newline="") as f:
        for r in csv.DictReader(f):
            usaf = r["USAF"]
            if len(usaf) != 6 or not usaf.endswith("0") or not r["LAT"] or not r["LON"] or not r["ELEV(M)"]:
                continue
            try:
                lat, lon, z = float(r["LAT"]), float(r["LON"]), float(r["ELEV(M)"])
            except ValueError:
                continue
            if z < -400:
                continue
            wmo = usaf[:5]
            if wmo not in best or r["END"] > best[wmo][0]:
                best[wmo] = (r["END"], (lat, lon, z))
    return {k: v for k, (_, v) in best.items()}


def _decode(buf: bytes):
    import eccodes
    gid = eccodes.codes_new_from_message(buf)
    try:
        ni, nj = eccodes.codes_get(gid, "Ni"), eccodes.codes_get(gid, "Nj")
        lat0 = eccodes.codes_get(gid, "latitudeOfFirstGridPointInDegrees")
        lon0 = eccodes.codes_get(gid, "longitudeOfFirstGridPointInDegrees")
        dlat = eccodes.codes_get(gid, "jDirectionIncrementInDegrees")
        dlon = eccodes.codes_get(gid, "iDirectionIncrementInDegrees")
        vals = eccodes.codes_get_values(gid).reshape(nj, ni)
    finally:
        eccodes.codes_release(gid)
    lats = lat0 - dlat * np.arange(nj)
    lons = ((lon0 + dlon * np.arange(ni)) + 180.0) % 360.0 - 180.0
    return lats, lons, vals


def fetch_ifs(case: str, cache: str) -> None:
    """Every PARAMS field (and z, lsm at step 0) for steps 0 to 24, cropped to the case box + 1 degree."""
    spec = ALL_CASES[case]
    d = dt.date.fromisoformat(spec["date"])
    path = os.path.join(cache, "ifs", f"{d:%Y%m%d}_{region_of(case)}.npz")
    if os.path.exists(path):
        return
    n, w, s, e = spec["area"]
    out: dict[str, np.ndarray] = {}
    for step in STEPS:
        url = IFS.format(d=d, h=step)
        index = [json.loads(x) for x in _get(url + ".index").decode().splitlines() if x.strip()]
        want = PARAMS + EXTRA + (STATIC if step == 0 else ())
        for p in want:
            rows = [r for r in index if r.get("param") == p and r.get("levtype") == "sfc"]
            if not rows:
                raise SystemExit(f"{p} not in {url}.index")
            lats, lons, vals = _decode(_get(url + ".grib2", (rows[0]["_offset"], rows[0]["_length"])))
            iy = np.where((lats <= n + 1) & (lats >= s - 1))[0]
            order = np.argsort(lons)
            lons_s = lons[order]
            ix = np.where((lons_s >= w - 1) & (lons_s <= e + 1))[0]
            out[p if p in STATIC else f"{p}_{step}"] = vals[iy][:, order[ix]].astype(np.float32)
            out["lat"], out["lon"] = lats[iy], lons_s[ix]
        print(case, "ifs step", step, flush=True)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    np.savez_compressed(path, **out)


# --------------------------------------------------------------------------
# NCAR GDEX ds461.0: NCEP ADP global surface observations (GDAS dumps), CC BY 4.0
# --------------------------------------------------------------------------

DS461 = "https://data.gdex.ucar.edu/d461000/tarfiles/{d:%Y}/gdassfcobs.{d:%Y%m%d}.tar.gz"
DS461_KEYS = {"YEAR": "year", "MNTH": "month", "DAYS": "day", "HOUR": "hour", "MINU": "minute",
              "RPID": "station", "CLAT": "lat", "CLON": "lon", "SELV": "height",
              "CLATH": "lat", "CLONH": "lon", "HSMSL": "height",        # the same in reports sent as BUFR
              "TMDB": "t", "TMDP": "td", "WSPD": "wind", "TOCC": "tocc"}


SYNOP_TYPES = ("NC000001", "NC000101")   # land SYNOP sent as text (TAC), and sent as BUFR


def parse_debufr(lines, types=SYNOP_TYPES):
    """Subsets of the wanted message types from NCEPLIBS-bufr `debufr` text output.

    NC000001 is the land SYNOP sent as text, NC000101 the same sent as BUFR. Yields dicts with the DS461_KEYS names; temperatures in degC, wind in m/s,
    total cloud in percent; a missing value is None. Only the first value of a mnemonic in a subset is kept
    (later ones sit in replicated sequences)."""
    cur = None
    for line in lines:
        if line.startswith("MESSAGE TYPE"):
            mtype = line.split()[2]
            cur = {} if mtype in types else None
            continue
        if cur is None:
            continue
        if ">>> END OF SUBSET <<<" in line:
            if cur:
                yield cur
            cur = {}
            continue
        parts = line.split()
        if len(parts) < 3 or parts[1] not in DS461_KEYS or DS461_KEYS[parts[1]] in cur:
            continue
        key, raw = DS461_KEYS[parts[1]], parts[2]
        if key == "station":
            cur[key] = raw
            continue
        try:
            v = float(raw)
        except ValueError:
            v = None                       # MISSING
        if v is not None and key in ("t", "td"):
            v -= 273.15
        cur[key] = v


def fetch_ds461(case: str, cache: str, debufr: str) -> None:
    """Land SYNOPs at the forecast's valid times inside the case box, from the day's GDAS dumps and the
    next day's 00 UTC dump (which holds 21 UTC to 03 UTC), as one JSON list per case."""
    import subprocess
    import tarfile
    spec = ALL_CASES[case]
    d = dt.date.fromisoformat(spec["date"])
    out_path = os.path.join(cache, "ds461", f"{case}.json")
    if os.path.exists(out_path):
        return
    os.makedirs(os.path.join(cache, "ds461"), exist_ok=True)
    run = dt.datetime(d.year, d.month, d.day)
    n, w, s, e = spec["area"]
    keep: dict[tuple[str, int], dict] = {}
    for day, dumps in ((d, ("t00z", "t06z", "t12z", "t18z")), (d + dt.timedelta(days=1), ("t00z",))):
        tar_path = os.path.join(cache, "ds461", f"{day:%Y%m%d}.tar.gz")
        if not os.path.exists(tar_path):
            body = _get(DS461.format(d=day))
            with open(tar_path, "wb") as fh:
                fh.write(body)
        with tarfile.open(tar_path) as tf:
            for m in tf.getmembers():
                if "adpsfc" not in m.name or not any(t in m.name for t in dumps):
                    continue
                bufr = os.path.join(cache, "ds461", os.path.basename(m.name))
                with tf.extractfile(m) as src, open(bufr, "wb") as dst:
                    dst.write(src.read())
                text = bufr + ".txt"
                subprocess.run([debufr, "-o", text, bufr], check=True, capture_output=True)
                with open(text, errors="replace") as fh:
                    for r in parse_debufr(fh):
                        if None in (r.get("lat"), r.get("lon"), r.get("year"), r.get("hour")) or r.get("minute") != 0:
                            continue
                        if not (s <= r["lat"] <= n and w <= r["lon"] <= e) or r.get("t") is None:
                            continue
                        when = dt.datetime(int(r["year"]), int(r["month"]), int(r["day"]), int(r["hour"]))
                        step = int((when - run).total_seconds() // 3600)
                        if step in STEPS and step > 0:
                            keep[(r["station"], step)] = r      # one per station and time: a later copy wins
                os.remove(text)
                os.remove(bufr)
        print(case, "ds461", day, len(keep), "reports so far", flush=True)
    with open(out_path, "w") as fh:
        json.dump([{**v, "step": k[1]} for k, v in keep.items()], fh)


def read_ds461(case: str, cache: str) -> dict[tuple[str, int], dict]:
    import thermal
    with open(os.path.join(cache, "ds461", f"{case}.json")) as fh:
        rows = json.load(fh)
    out = {}
    for r in rows:
        rh = None
        if r.get("t") is not None and r.get("td") is not None:
            rh = float(thermal.relative_humidity(np.float64(r["t"]), np.float64(r["td"])))
        out[(r["station"], r["step"])] = {**r, "rh": rh}
    return out


# --------------------------------------------------------------------------
# scoring
# --------------------------------------------------------------------------

def bilinear(lat_axis, lon_axis, field, lat, lon) -> np.ndarray:
    """Bilinear interpolation on a regular grid; lat_axis may run north to south."""
    lat_axis, lon_axis = np.asarray(lat_axis, float), np.asarray(lon_axis, float)
    if lat_axis[0] > lat_axis[-1]:
        lat_axis, field = lat_axis[::-1], field[::-1]
    fy = np.interp(lat, lat_axis, np.arange(lat_axis.size))
    fx = np.interp(lon, lon_axis, np.arange(lon_axis.size))
    y0, x0 = np.clip(np.floor(fy).astype(int), 0, lat_axis.size - 2), np.clip(np.floor(fx).astype(int), 0, lon_axis.size - 2)
    wy, wx = fy - y0, fx - x0
    return ((1 - wy) * (1 - wx) * field[y0, x0] + (1 - wy) * wx * field[y0, x0 + 1]
            + wy * (1 - wx) * field[y0 + 1, x0] + wy * wx * field[y0 + 1, x0 + 1])


def read_synop(case: str, cache: str) -> dict[tuple[str, int], dict]:
    """(station, step) -> decoded report, for reports at the forecast's valid times."""
    d = dt.date.fromisoformat(ALL_CASES[case]["date"])
    out = {}
    for block in BLOCKS[region_of(case)]:
        with open(os.path.join(cache, "synop", f"{d:%Y%m%d}_{block}.txt"), errors="replace") as f:
            for line in f:
                parts = line.strip().split(",", 6)
                if len(parts) < 7 or parts[5] != "00":
                    continue
                when = dt.datetime(int(parts[1]), int(parts[2]), int(parts[3]), int(parts[4]))
                step = int((when - dt.datetime(d.year, d.month, d.day)).total_seconds() // 3600)
                if step not in STEPS or step == 0:
                    continue
                r = parse_synop(parts[6])
                if r and r["station"] == parts[0]:
                    out[(parts[0], step)] = r
    return out


QC_T_RANGE = (-40.0, 50.0)     # degC, plausible air temperature
QC_T_GROSS = 10.0              # K, largest |observation - height-adjusted model| kept (gross-error check)
QC_WIND_MAX = 30.0             # m/s
QC_TD_ABOVE_T = 0.5            # K, a dewpoint above the air temperature by more than this is dropped


def quality_control(o: dict, t_model: float) -> tuple[dict | None, str | None]:
    """The report with failed parts removed, and why the report or a part of it was dropped (None if kept whole).

    Air temperature outside QC_T_RANGE, or further than QC_T_GROSS from the model, drops the whole report;
    a dewpoint above the air temperature drops dewpoint and humidity; a wind above QC_WIND_MAX drops the wind."""
    t = o.get("t")
    if t is None or not QC_T_RANGE[0] <= t <= QC_T_RANGE[1]:
        return None, "t_range"
    if abs(t - t_model) > QC_T_GROSS:
        return None, "t_gross"
    o, why = dict(o), None
    if o.get("td") is not None and o["td"] > t + QC_TD_ABOVE_T:
        o["td"] = o["rh"] = None
        why = "td"
    if o.get("wind") is not None and not 0.0 <= o["wind"] <= QC_WIND_MAX:
        o["wind"] = None
        why = "wind"
    return o, why


def observations(case: str, cache: str, source: str) -> dict[tuple[str, int], dict]:
    """(station, step) -> {t, td, rh, wind, tocc, lat, lon, height}; tocc (observed total cloud, %) only from ds461."""
    if source == "ds461":
        return read_ds461(case, cache)
    meta = stations(cache)
    out = {}
    for k, o in read_synop(case, cache).items():
        if k[0] in meta:
            lat, lon, z = meta[k[0]]
            out[k] = {**o, "lat": lat, "lon": lon, "height": z, "tocc": None}
    return out


def score_case(case: str, cache: str, source: str = "ds461", correct: bool = False) -> list[dict]:
    """One row per station and step. With `correct`, the forecast goes through utci_correction
    (input offsets and sun Tmrt), as the pipeline does when the correction is on."""
    import terrain_adjust
    import thermal
    import utci_correction
    spec = ALL_CASES[case]
    d = dt.date.fromisoformat(spec["date"])
    run = dt.datetime(d.year, d.month, d.day, tzinfo=dt.timezone.utc)
    f = np.load(os.path.join(cache, "ifs", f"{d:%Y%m%d}_{region_of(case)}.npz"))
    lat_ax, lon_ax = f["lat"], f["lon"]
    obs = observations(case, cache, source)
    n, w, s, e = spec["area"]
    meta = {}
    for (sid, _), o in obs.items():
        if o.get("height") is not None and s <= o["lat"] <= n and w <= o["lon"] <= e:
            meta.setdefault(sid, (o["lat"], o["lon"], o["height"]))
    ids = sorted(meta)
    if not ids:
        return []
    lat = np.array([meta[i][0] for i in ids]); lon = np.array([meta[i][1] for i in ids])
    hgt = np.array([meta[i][2] for i in ids])
    at = lambda name: bilinear(lat_ax, lon_ax, f[name], lat, lon)  # noqa: E731
    orog = at("z") / 9.80665
    lsm = at("lsm")
    dz = terrain_adjust.height_difference(hgt, orog)
    rows = []
    qc_dropped: dict[str, int] = {}
    for step in STEPS[1:]:
        fields = {"2t": at(f"2t_{step}") - 273.15, "2d": at(f"2d_{step}") - 273.15,
                  "10u": at(f"10u_{step}"), "10v": at(f"10v_{step}")}
        flux = {k: np.maximum(at(f"{k}_{step}") - at(f"{k}_{step - 3}"), 0.0) / 10800.0 for k in ("ssrd", "ssr", "strd", "str")}
        start, end = run + dt.timedelta(hours=step - 3), run + dt.timedelta(hours=step)
        if correct:
            fields = utci_correction.adjust_inputs(fields, end, lat, lon, lsm)
        a = terrain_adjust.adjusted_utci(fields, flux, start, end, dz, lat=lat, lon=lon, correct_tmrt=correct)
        t, td, wind, tmrt_sun, _ = terrain_adjust._inputs(fields, flux, start, end, lat, lon, correct)
        tmrt_adj = tmrt_sun + (a["t_adj"] - a["t"])
        mu0 = thermal.window_mean_mu0(lat, lon, start, end)
        td_adj = terrain_adjust.adjust_t_td(t, td, dz)[1]
        tcc = 0.5 * (at(f"tcc_{step}") + at(f"tcc_{step - 3}"))
        tcc = tcc / 100.0 if np.nanmax(tcc) > 1.5 else tcc
        for j, sid in enumerate(ids):
            o = obs.get((sid, step))
            if o is None or o["t"] is None:
                continue
            o, why = quality_control(o, float(a["t_adj"][j]))
            if why:
                qc_dropped[why] = qc_dropped.get(why, 0) + 1
            if o is None:
                continue
            row = {"case": case, "station": sid, "lat": lat[j], "lon": lon[j], "height": hgt[j],
                   "model_height": orog[j], "lsm": lsm[j], "step": step, "tcc": tcc[j], "tocc": o.get("tocc"),
                   "local_hour": ((end.hour + lon[j] / 15.0) % 24.0), "mu0": mu0[j],
                   "t_obs": o["t"], "t_raw": t[j], "t_adj": a["t_adj"][j],
                   "td_obs": o["td"], "td_adj": td_adj[j],
                   "rh_obs": o["rh"], "rh_adj": a["rh_adj"][j],
                   "wind_obs": o["wind"], "wind_model": wind[j],
                   "utci_model": a["utci_sun_adj"][j], "utci_station": None}
            if o["rh"] is not None and o["wind"] is not None:
                row["utci_station"] = float(thermal.utci(np.array([o["t"]]), np.array([o["rh"]]),
                                                         np.array([o["wind"]]), np.array([tmrt_adj[j]]))[0])
            rows.append(row)
    print(case, "quality control:", qc_dropped or "nothing dropped", flush=True)
    return rows


def summarise(rows: list[dict], label: str, out: dict | None = None) -> None:
    res = {"stations": len({r["station"] for r in rows}), "n": len(rows)}

    def line(name, model, ref, tol=2.0):
        m = np.array([r[model] for r in rows if r[ref] is not None and r[model] is not None], float)
        o = np.array([r[ref] for r in rows if r[ref] is not None and r[model] is not None], float)
        if m.size == 0:
            return
        err = m - o
        res[model] = {"n": int(err.size), "bias": float(err.mean()), "rmse": float(np.sqrt((err ** 2).mean())),
                      "within": float((np.abs(err) <= tol).mean()), "tol": tol}
        print(f"  {name:28s} n={err.size:5d} bias={err.mean():+.2f} rmse={np.sqrt((err**2).mean()):.2f} "
              f"within{tol:g}={100 * (np.abs(err) <= tol).mean():.0f}%")
    print(f"\n== {label}: {res['stations']} stations, {len(rows)} station-steps")
    line("T raw (degC)", "t_raw", "t_obs")
    line("T height-adjusted", "t_adj", "t_obs")
    line("Td height-adjusted", "td_adj", "td_obs")
    line("RH height-adjusted (%)", "rh_adj", "rh_obs", tol=10.0)
    line("wind 10 m (m/s)", "wind_model", "wind_obs")
    line("UTCI sun: model - station in", "utci_model", "utci_station")
    if out is not None:
        out[label] = res


def main(argv):
    mode, which, cache = argv[1], argv[2], argv[3]
    source = argv[argv.index("--source") + 1] if "--source" in argv else "ds461"
    correct = "--corrected" in argv
    cases = {"all": list(CASES), "train": list(TRAIN_CASES), "field": list(FIELD_CASES)}.get(which, [which])
    if mode == "fetch":
        for c in cases:
            if source == "ds461":
                fetch_ds461(c, cache, argv[argv.index("--debufr") + 1] if "--debufr" in argv else "debufr")
            else:
                fetch_stations(cache)
                fetch_synop(c, cache)
            fetch_ifs(c, cache)
        return
    allrows, res = [], {}
    for c in cases:
        rows = score_case(c, cache, source, correct)
        allrows += rows
        summarise(rows, c, res)
        summarise([r for r in rows if r["mu0"] > 0.3], c + " daytime", res)
    summarise(allrows, "pooled", res)
    for lab, lo, hi in (("night 19-07 h", None, None), ("morning 07-11 h", 7, 11), ("midday 11-15 h", 11, 15),
                        ("afternoon 15-19 h", 15, 19)):
        sel = [r for r in allrows if (lo is None and not 7 <= r["local_hour"] < 19)
               or (lo is not None and lo <= r["local_hour"] < hi)]
        summarise(sel, "pooled, " + lab, res)
    day = [r for r in allrows if r["mu0"] > 0.3]
    summarise(day, "pooled, daytime", res)
    summarise([r for r in day if r["tocc"] is not None and r["tocc"] <= 25], "pooled, daytime, observed cloud <= 2 oktas", res)
    summarise([r for r in day if r["tocc"] is not None and r["tocc"] >= 75], "pooled, daytime, observed cloud >= 6 oktas", res)
    summarise([r for r in day if r["tcc"] < 0.3], "pooled, daytime, model cloud < 0.3", res)
    summarise([r for r in day if r["tcc"] > 0.7], "pooled, daytime, model cloud > 0.7", res)
    summarise([r for r in allrows if r["lsm"] > 0.5 and abs(r["height"] - r["model_height"]) < 300],
              "pooled, land cells, |dz|<300 m", res)
    if "--csv" in argv:
        path = argv[argv.index("--csv") + 1]
        with open(path, "w", newline="") as fh:
            wr = csv.DictWriter(fh, fieldnames=list(allrows[0]))
            wr.writeheader()
            wr.writerows(allrows)
    if "--json" in argv:
        with open(argv[argv.index("--json") + 1], "w") as fh:
            json.dump(res, fh, indent=1)


if __name__ == "__main__":
    main(sys.argv)
