"""Turn per-index NetCDF files into the static data risk.klimatikal.com loads.

Input contract (what this repo ASSUMES about MSS V3 files; unverified against real
files, see risk/README.md):

    <input>/historical/<INDEX>.nc
    <input>/<ssp126|ssp245|ssp585>/<INDEX>.nc

  * one variable named after the index (see indices.py), dims lat, lon (1-D, regular,
    either direction) and one of
      - period (with integer coords period_start, period_end), or
      - year (annual values; every year of a period must be present),
    plus an optional member/realization dim, which is averaged with no skipping of gaps;
  * cells that must not be drawn (sea, if you want land only) are NaN;
  * the `units` attribute must match the catalog unit (a few spellings are accepted).
  A 2-D lat/lon (rotated or projected grid) is refused: regrid to a regular lat/lon
  grid first, so the map shows exactly the cells you give it.

Output (<out>/):

    manifest.json                       everything the page needs besides the fields
    fields/<INDEX>/<key>.bin.gz         key = baseline | <ssp>_<start>-<end>

Field encoding (decoded in risk/web/risk-core.js decodeField; test_build.py checks the
two agree): rows run north to south, columns west to east, uint16 little-endian;
65535 = no data, otherwise value = vmin + q * step; each row is delta-coded (every
sample after the first stores its difference from the left neighbour, modulo 65536)
and the whole thing is gzipped. vmin/step are per index and shared by all of its
fields, so a given colour means the same number in every scenario and period.

Non-synthetic builds refuse to run without an attribution and a permission
reference: the data may not be republished until MSS has said so in writing.
"""
import argparse
import datetime
import gzip
import json
import os
import shutil
import sys

import numpy as np

import indices as ix

NODATA = 65535
QMAX = 65534
SCHEMA = "risk-data/1"

LAT_NAMES = ("lat", "latitude")
LON_NAMES = ("lon", "longitude")
MEMBER_NAMES = ("member", "realization", "ensemble")
UNIT_ALIASES = {
    "°C": {"°C", "degc", "degree_celsius", "degrees_celsius", "celsius", "c"},
    "days": {"days", "day", "d", "1"},
    "%": {"%", "percent", "per cent"},
    "mm": {"mm", "millimetre", "millimeter"},
    "mm/day": {"mm/day", "mm day-1", "mm d-1", "mm/d"},
}


class ContractError(Exception):
    """The input does not follow the contract; the message says how."""


class IncompleteIndex(Exception):
    """A scenario file of an index is missing; the index is skipped, not the build."""


# ------------------------------------------------------------------ reading

def _first_dim(da, names, what):
    for n in names:
        if n in da.dims:
            return n
    raise ContractError(f"{what}: none of {names} is a dimension of {da.name} (dims {da.dims}). "
                        "A rotated or projected grid must be regridded to regular lat/lon first.")


def _axis(values, what):
    v = np.asarray(values, dtype=np.float64)
    if v.ndim != 1 or len(v) < 2:
        raise ContractError(f"{what} must be a 1-D axis with at least 2 values")
    step = np.diff(v)
    if not np.allclose(step, step[0], rtol=1e-3, atol=1e-6):
        raise ContractError(f"{what} is not regularly spaced; regrid to a regular grid first")
    return v


def _select_periods(da, wanted, path):
    """-> {(start, end): DataArray(lat, lon)} for the wanted year ranges."""
    out = {}
    if "period" in da.dims:
        st, en = da.coords.get("period_start"), da.coords.get("period_end")
        if st is None or en is None:
            raise ContractError(f"{path}: dim 'period' needs integer coords period_start and period_end")
        st, en = np.asarray(st), np.asarray(en)
        for s, e in wanted:
            hit = np.where((st == s) & (en == e))[0]
            if len(hit) != 1:
                raise ContractError(f"{path}: expected exactly one period {s}-{e}, found {len(hit)} "
                                    f"(file has {list(zip(st.tolist(), en.tolist()))})")
            out[(s, e)] = da.isel(period=int(hit[0]))
        return out
    if "year" in da.dims:
        years = np.asarray(da.coords["year"]).astype(int)
        for s, e in wanted:
            sel = np.where((years >= s) & (years <= e))[0]
            if len(sel) != e - s + 1:
                raise ContractError(f"{path}: period {s}-{e} needs {e - s + 1} annual values, file has {len(sel)}")
            out[(s, e)] = da.isel(year=sel).mean("year", skipna=False)
        return out
    raise ContractError(f"{path}: needs a 'period' or 'year' dimension (dims {da.dims})")


def read_scenario_file(path, name, wanted):
    """-> lat, lon (as in the file), units, synthetic, {(s, e): float32 (lat, lon) in file order}"""
    import xarray as xr
    with xr.open_dataset(path, decode_times=False, mask_and_scale=True) as ds:
        if name not in ds:
            raise ContractError(f"{path}: no variable {name!r} (has {list(ds.data_vars)})")
        da = ds[name]
        latn, lonn = _first_dim(da, LAT_NAMES, "latitude"), _first_dim(da, LON_NAMES, "longitude")
        for m in MEMBER_NAMES:
            if m in da.dims:
                da = da.mean(m, skipna=False)
        per = _select_periods(da, wanted, path)
        lat, lon = _axis(ds[latn].values, f"{path} latitude"), _axis(ds[lonn].values, f"{path} longitude")
        arrs = {}
        for k, v in per.items():
            v = v.transpose(latn, lonn)
            arrs[k] = np.asarray(v.values, dtype=np.float32)
        return lat, lon, str(da.attrs.get("units", "")), bool(ds.attrs.get("synthetic", 0)), arrs


def unit_ok(file_unit, catalog_unit):
    f = file_unit.strip().lower()
    return f == catalog_unit.lower() or f in UNIT_ALIASES.get(catalog_unit, set())


def read_index(root, name, accept_units=False):
    """Read historical + every scenario for one index.

    -> lat_north_to_south, lon_west_to_east, synthetic, {key: float32 (ny, nx)}"""
    fields, ref, synthetic = {}, None, False
    jobs = [(ix.HISTORICAL, [ix.BASELINE], lambda p: "baseline")]
    jobs += [(s, ix.FUTURE, (lambda s: lambda p: ix.field_key(s, ix.period_id(*p)))(s)) for s, _ in ix.SCENARIOS]
    for scn, wanted, keyer in jobs:
        path = os.path.join(root, scn, f"{name}.nc")
        if not os.path.exists(path):
            raise IncompleteIndex(os.path.relpath(path, root))
        lat, lon, units, syn, arrs = read_scenario_file(path, name, wanted)
        if not accept_units and not unit_ok(units, ix.BY_ID[name]["unit"]):
            raise ContractError(f"{path}: units {units!r} do not match the catalog unit {ix.BY_ID[name]['unit']!r}. "
                                "Convert the file, or pass --accept-units if the catalog is what is wrong.")
        synthetic |= syn
        if lat[0] < lat[-1]:                       # file is south-to-north: flip to north-up
            lat = lat[::-1]
            arrs = {k: v[::-1] for k, v in arrs.items()}
        if lon[0] > lon[-1]:
            lon = lon[::-1]
            arrs = {k: v[:, ::-1] for k, v in arrs.items()}
        if ref is None:
            ref = (lat, lon)
        elif not (np.allclose(lat, ref[0], atol=1e-5) and np.allclose(lon, ref[1], atol=1e-5)):
            raise ContractError(f"{path}: grid differs from the other files of {name}")
        for k, v in arrs.items():
            fields[keyer(k)] = np.ascontiguousarray(v)
    return ref[0], ref[1], synthetic, fields


# ------------------------------------------------------------------ encoding

def quantizer(values):
    """vmin, step shared by every field of an index."""
    finite = np.concatenate([v[np.isfinite(v)] for v in values])
    if finite.size == 0:
        raise ContractError("an index has no finite values at all")
    vmin, vmax = float(finite.min()), float(finite.max())
    step = (vmax - vmin) / QMAX if vmax > vmin else 1.0
    return vmin, step


def quantize(arr, vmin, step):
    q = np.full(arr.shape, NODATA, dtype=np.uint16)
    ok = np.isfinite(arr)
    q[ok] = np.clip(np.rint((arr[ok].astype(np.float64) - vmin) / step), 0, QMAX).astype(np.uint16)
    return q


def encode_field(q):
    q32 = q.astype(np.int32)
    d = q32.copy()
    d[:, 1:] = (q32[:, 1:] - q32[:, :-1]) & 0xFFFF
    return gzip.compress(d.astype("<u2").tobytes(), compresslevel=9, mtime=0)


def decode_field(blob, ny, nx):
    """Inverse of encode_field -> uint16 (ny, nx). The page does the same in risk-core.js."""
    d = np.frombuffer(gzip.decompress(blob), dtype="<u2").reshape(ny, nx).astype(np.int64)
    return (np.cumsum(d, axis=1) & 0xFFFF).astype(np.uint16)


def dequantize(q, vmin, step):
    v = vmin + q.astype(np.float64) * step
    v[q == NODATA] = np.nan
    return v


# ------------------------------------------------------------------ statistics

def change_field(base, fut, mode):
    """Change of a future field against the baseline, in the unit the map shows.
    Same rule as changeValue() in risk-core.js: 'pct' leaves cells with a baseline
    below 5 % of the median baseline empty, where a percentage means nothing."""
    base, fut = base.astype(np.float64), fut.astype(np.float64)
    if mode == "abs":
        return fut - base
    med = np.nanmedian(base)
    ok = np.isfinite(base) & (base > 0.05 * med)
    out = np.full(base.shape, np.nan)
    out[ok] = 100.0 * (fut[ok] - base[ok]) / base[ok]
    return out


def _sig(x, n=4):
    return float(f"{x:.{n}g}")


def stats_for(fields, mode):
    allv = np.concatenate([v[np.isfinite(v)] for v in fields.values()])
    lo, hi = np.percentile(allv, [2, 98])
    base = fields["baseline"]
    deltas = []
    for k, v in fields.items():
        if k == "baseline":
            continue
        d = change_field(base, v, mode)
        deltas.append(np.abs(d[np.isfinite(d)]))
    dmax = float(np.percentile(np.concatenate(deltas), 98)) if deltas else 0.0
    return [_sig(lo), _sig(hi)], _sig(max(dmax, 1e-6))


# ------------------------------------------------------------------ build

def _scan_synthetic(input_dir, present):
    """True if any input file says synthetic=1. Reads attributes only, so it is quick."""
    import xarray as xr
    for e in present:
        for scn in [ix.HISTORICAL] + [s for s, _ in ix.SCENARIOS]:
            p = os.path.join(input_dir, scn, f"{e['id']}.nc")
            if os.path.exists(p):
                with xr.open_dataset(p, decode_times=False) as ds:
                    if ds.attrs.get("synthetic", 0):
                        return True
    return False


def _publish_gate(attribution, permission_ref):
    if not (attribution and attribution.get("en") and attribution.get("id") and permission_ref):
        raise ContractError("a real-data build needs --attribution-en, --attribution-id and --permission-ref "
                            "(where MSS's written permission is on file); see risk/README.md")


def build(input_dir, out_dir, **kw):
    """Build into a staging folder and replace <out>/fields only when everything worked, so a
    refused or failed run leaves the previous build exactly as it was."""
    fields_dir = os.path.join(out_dir, "fields")
    staging = os.path.join(out_dir, ".fields-building")
    manifest_path = os.path.join(out_dir, "manifest.json")
    os.makedirs(out_dir, exist_ok=True)
    if os.path.exists(fields_dir) and not os.path.exists(manifest_path):
        raise ContractError(f"{fields_dir} exists but {manifest_path} does not: refusing to delete a folder this tool did not make")
    shutil.rmtree(staging, ignore_errors=True)
    os.makedirs(staging)
    try:
        manifest, total = _build(input_dir, staging, **kw)
        shutil.rmtree(fields_dir, ignore_errors=True)
        os.replace(staging, fields_dir)
        with open(manifest_path, "w", encoding="utf-8") as f:
            json.dump(manifest, f, ensure_ascii=False, separators=(",", ":"))
    except BaseException:
        shutil.rmtree(staging, ignore_errors=True)
        raise
    if not kw.get("quiet"):
        g = manifest["grid"]
        print(f"manifest.json + {sum(len(e['keys']) for e in manifest['indices'])} fields, {total / 1e6:.1f} MB gz, "
              f"grid {g['nx']} x {g['ny']}{'  [SYNTHETIC]' if manifest['synthetic'] else ''}", flush=True)
    return manifest


def _build(input_dir, building, *, synthetic=False, attribution=None, source=None, permission_ref=None,
           only=None, accept_units=False, quiet=False):
    log = (lambda *a, **k: None) if quiet else (lambda *a, **k: print(*a, **k, flush=True))
    present = [e for e in ix.CATALOG if os.path.exists(os.path.join(input_dir, ix.HISTORICAL, f"{e['id']}.nc"))]
    known = {e["id"] for e in ix.CATALOG}
    for fn in sorted(os.listdir(os.path.join(input_dir, ix.HISTORICAL))) if os.path.isdir(os.path.join(input_dir, ix.HISTORICAL)) else []:
        if fn.endswith(".nc") and fn[:-3] not in known:
            log(f"  note: {fn} is not in the index catalog (indices.py) and is ignored")
    if only:
        present = [e for e in present if e["id"] in only]
    if not present:
        raise ContractError(f"no <input>/{ix.HISTORICAL}/<INDEX>.nc files for any catalog index in {input_dir}")

    any_synth = bool(synthetic) or _scan_synthetic(input_dir, present)
    if not any_synth:
        _publish_gate(attribution, permission_ref)          # fail before any heavy work

    grid, entries, total = None, [], 0
    for e in present:
        name = e["id"]
        try:
            lat, lon, syn, fields = read_index(input_dir, name, accept_units)
        except IncompleteIndex as err:
            log(f"  SKIP {name}: incomplete ({err} missing)")
            continue
        any_synth |= syn
        if grid is None:
            grid = (lat, lon)
        elif not (np.allclose(lat, grid[0], atol=1e-5) and np.allclose(lon, grid[1], atol=1e-5)):
            raise ContractError(f"{name}: grid differs from the first index; every index must share one grid")
        vmin, step = quantizer(list(fields.values()))
        rng, crng = stats_for(fields, e["change"])
        os.makedirs(os.path.join(building, name))
        size = 0
        for key, arr in fields.items():
            blob = encode_field(quantize(arr, vmin, step))
            with open(os.path.join(building, name, f"{key}.bin.gz"), "wb") as f:
                f.write(blob)
            size += len(blob)
        total += size
        keys = ["baseline"] + [ix.field_key(s, ix.period_id(*p)) for s, _ in ix.SCENARIOS for p in ix.FUTURE]
        entries.append({k: e[k] for k in ("id", "group", "unit", "ramp", "change", "warm", "decimals", "name", "desc", "etccdi")}
                       | {"vmin": vmin, "step": step, "range": rng, "change_range": crng, "keys": keys})
        log(f"  {name:8s} {len(fields)} fields, {size / 1e6:6.2f} MB, range {rng}, change +-{crng}")
    if not entries:
        raise ContractError("nothing was built")

    lat, lon = grid
    dx, dy = abs(lon[1] - lon[0]), abs(lat[0] - lat[1])
    if any_synth:
        attribution = {"en": "Synthetic test data generated by risk/pipeline/make_testdata.py. Not MSS V3 data and not climate projections.",
                       "id": "Data uji sintetis dari risk/pipeline/make_testdata.py. Bukan data MSS V3 dan bukan proyeksi iklim."}
        source = {"name": None, "url": None}
        permission_ref = None
    manifest = {
        "schema": SCHEMA,
        "synthetic": bool(any_synth),
        "generated": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "attribution": attribution,
        "source": source,
        "permission_ref": permission_ref,
        "grid": {"nx": len(lon), "ny": len(lat), "dx": round(dx, 6), "dy": round(dy, 6),
                 "west": round(float(lon[0]) - dx / 2, 6), "east": round(float(lon[-1]) + dx / 2, 6),
                 "north": round(float(lat[0]) + dy / 2, 6), "south": round(float(lat[-1]) - dy / 2, 6)},
        "encoding": {"dtype": "uint16", "nodata": NODATA, "rows": "north to south", "delta": "row", "compression": "gzip"},
        "fields_path": "fields/{index}/{key}.bin.gz",
        "scenarios": [{"id": s, "label": l} for s, l in ix.SCENARIOS],
        "baseline": {"start": ix.BASELINE[0], "end": ix.BASELINE[1], "id": ix.period_id(*ix.BASELINE)},
        "periods": [{"id": ix.period_id(*p), "start": p[0], "end": p[1]} for p in ix.FUTURE],
        "indices": sorted(entries, key=lambda x: ix.ORDER[x["id"]]),
    }
    return manifest, total


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--input", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--only", help="comma-separated index ids")
    ap.add_argument("--synthetic", action="store_true", help="force the TEST DATA treatment even for files that do not say so")
    ap.add_argument("--attribution-en")
    ap.add_argument("--attribution-id")
    ap.add_argument("--source-name")
    ap.add_argument("--source-url")
    ap.add_argument("--permission-ref", help="where MSS's written permission to republish is on file")
    ap.add_argument("--accept-units", action="store_true")
    a = ap.parse_args()
    attribution = {"en": a.attribution_en, "id": a.attribution_id} if a.attribution_en or a.attribution_id else None
    try:
        build(a.input, a.out, synthetic=a.synthetic, attribution=attribution,
              source={"name": a.source_name, "url": a.source_url}, permission_ref=a.permission_ref,
              only=a.only.split(",") if a.only else None, accept_units=a.accept_units)
    except ContractError as err:
        sys.exit(f"error: {err}")


if __name__ == "__main__":
    main()
