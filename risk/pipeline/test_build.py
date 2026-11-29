"""Tests for the risk.klimatikal.com data build. Run from this folder: pytest -q

Covers the field encoding, the input contract (what is accepted and what is refused),
the rule that real-data builds need an attribution and a permission reference, and
that the page's JavaScript decoder (risk/web/risk-core.js) reads what the builder
writes. The JS check needs Node 22.7 or newer and is skipped without it.
"""
import json
import os
import shutil
import subprocess

import numpy as np
import pytest
import xarray as xr

import build_site_data as bs
import indices as ix
import make_testdata as mt

HERE = os.path.dirname(os.path.abspath(__file__))
BBOX = (90.0, -15.0, 145.0, 27.0)
CELL = 5.0          # 11 x 8 cells: tiny, so every test runs in well under a second


def oval_land(lat, lon):
    la, lo = np.meshgrid(lat, lon, indexing="ij")
    return ((la - 6) / 18) ** 2 + ((lo - 118) / 24) ** 2 < 1


@pytest.fixture()
def tiny(tmp_path):
    lat, lon = mt.grid_axes(BBOX, CELL)
    land = oval_land(lat, lon)
    inp = tmp_path / "in"
    mt.generate(str(inp), bbox=BBOX, cell=CELL, land=land, only=["TXx", "Rx1day", "CDD"], quiet=True)
    return inp, tmp_path / "out", lat, lon, land


# ------------------------------------------------------------------ encoding

def test_encode_decode_roundtrip_with_wraparound_and_nodata():
    rng = np.random.default_rng(1)
    q = rng.integers(0, bs.QMAX + 1, size=(40, 57)).astype(np.uint16)       # big jumps force mod-65536 wrap
    q[3, 5:9] = bs.NODATA
    q[:, 0] = [0, 65534] * 20
    assert np.array_equal(bs.decode_field(bs.encode_field(q), 40, 57), q)


def test_quantize_error_is_within_half_a_step():
    rng = np.random.default_rng(2)
    a = rng.normal(30, 4, size=(25, 30)).astype(np.float32)
    a[2, 2] = np.nan
    vmin, step = bs.quantizer([a])
    back = bs.dequantize(bs.quantize(a, vmin, step), vmin, step)
    assert np.isnan(back[2, 2])
    ok = np.isfinite(a)
    assert np.max(np.abs(back[ok] - a[ok])) <= step / 2 + 1e-9


def test_constant_field_does_not_divide_by_zero():
    a = np.full((4, 4), 7.0, dtype=np.float32)
    vmin, step = bs.quantizer([a])
    assert np.allclose(bs.dequantize(bs.quantize(a, vmin, step), vmin, step), 7.0)


def test_pct_change_leaves_tiny_baselines_empty():
    base = np.array([[100.0, 100.0, 1.0, np.nan]])
    fut = np.array([[110.0, 90.0, 5.0, 3.0]])
    out = bs.change_field(base, fut, "pct")           # median 100 -> floor 5; 1.0 is below it
    assert np.allclose(out[0, :2], [10.0, -10.0]) and np.isnan(out[0, 2]) and np.isnan(out[0, 3])
    assert np.allclose(bs.change_field(base, fut, "abs")[0, :3], [10, -10, 4])


# ------------------------------------------------------------------ end to end

def test_build_end_to_end_and_values_survive(tiny):
    inp, out, lat, lon, land = tiny
    m = bs.build(str(inp), str(out), quiet=True)
    assert m["synthetic"] is True and "Not MSS V3" in m["attribution"]["en"]
    assert [e["id"] for e in m["indices"]] == ["TXx", "Rx1day", "CDD"]       # catalog order, only what was supplied
    g = m["grid"]
    assert (g["nx"], g["ny"]) == (len(lon), len(lat))
    assert g["south"] == lat[0] - CELL / 2 and g["north"] == lat[-1] + CELL / 2          # edges, not cell centres
    assert g["west"] == lon[0] - CELL / 2 and g["east"] == lon[-1] + CELL / 2
    e = next(x for x in m["indices"] if x["id"] == "TXx")
    assert len(e["keys"]) == 10 and e["keys"][0] == "baseline" and "ssp585_2081-2100" in e["keys"]
    # the baseline field read back from disk equals the source, north-up
    blob = (out / "fields" / "TXx" / "baseline.bin.gz").read_bytes()
    got = bs.dequantize(bs.decode_field(blob, g["ny"], g["nx"]), e["vmin"], e["step"])
    src = xr.open_dataset(inp / "historical" / "TXx.nc", decode_times=False)["TXx"].isel(period=0).values[::-1]
    assert np.array_equal(np.isnan(got), np.isnan(src))
    assert np.nanmax(np.abs(got - src)) <= e["step"] / 2 + 1e-6
    assert np.isnan(got[0, 0]) and not np.isnan(got[g["ny"] // 2 - 1, g["nx"] // 2])   # sea at the corner, land in the middle


def test_year_dim_gives_the_same_means_as_period_dim(tiny, tmp_path):
    inp, _, lat, lon, land = tiny
    ref = bs.read_index(str(inp), "TXx")[3]
    # rewrite every file of TXx as annual values (north-to-south and west-to-east flipped on purpose)
    alt = tmp_path / "alt"
    for scn in [ix.HISTORICAL] + [s for s, _ in ix.SCENARIOS]:
        ds = xr.open_dataset(inp / scn / "TXx.nc", decode_times=False).load()
        starts, ends, data = ds["period_start"].values, ds["period_end"].values, ds["TXx"].values
        years = np.arange(1995, 2101)
        ann = np.full((len(years), len(lat), len(lon)), np.nan, np.float32)
        for k, (s, e) in enumerate(zip(starts, ends)):
            ann[(years >= s) & (years <= e)] = data[k]                     # constant within a slice, so the mean is exact
        out = xr.Dataset({"TXx": (("year", "lat", "lon"), ann[:, ::-1], {"units": "degC"})},
                         coords={"year": years, "lat": lat[::-1], "lon": lon})
        os.makedirs(alt / scn, exist_ok=True)
        out.to_netcdf(alt / scn / "TXx.nc")
    got = bs.read_index(str(alt), "TXx")[3]
    assert set(got) == set(ref)
    for k in ref:
        assert np.allclose(got[k], ref[k], equal_nan=True, atol=1e-4), k


def test_missing_year_is_refused(tiny, tmp_path):
    inp, _, lat, lon, _ = tiny
    years = np.arange(2021, 2040)                                        # 19 of 20 years
    ds = xr.Dataset({"TXx": (("year", "lat", "lon"), np.ones((19, len(lat), len(lon)), np.float32), {"units": "degC"})},
                    coords={"year": years, "lat": lat, "lon": lon})
    p = tmp_path / "f.nc"
    ds.to_netcdf(p)
    with pytest.raises(bs.ContractError, match="needs 20 annual values"):
        bs.read_scenario_file(str(p), "TXx", [(2021, 2040)])


def test_rotated_or_projected_grid_is_refused(tmp_path):
    ds = xr.Dataset({"TXx": (("period", "y", "x"), np.ones((1, 3, 3), np.float32), {"units": "degC"})},
                    coords={"period_start": ("period", [1995]), "period_end": ("period", [2014]),
                            "lat": (("y", "x"), np.ones((3, 3))), "lon": (("y", "x"), np.ones((3, 3)))})
    p = tmp_path / "f.nc"
    ds.to_netcdf(p)
    with pytest.raises(bs.ContractError, match="regrid"):
        bs.read_scenario_file(str(p), "TXx", [(1995, 2014)])


def test_irregular_axis_is_refused(tmp_path):
    ds = xr.Dataset({"TXx": (("period", "lat", "lon"), np.ones((1, 4, 3), np.float32), {"units": "degC"})},
                    coords={"period_start": ("period", [1995]), "period_end": ("period", [2014]),
                            "lat": [0, 1, 3, 4], "lon": [0, 1, 2]})
    p = tmp_path / "f.nc"
    ds.to_netcdf(p)
    with pytest.raises(bs.ContractError, match="not regularly spaced"):
        bs.read_scenario_file(str(p), "TXx", [(1995, 2014)])


def test_wrong_units_are_refused(tiny, tmp_path):
    inp, out, *_ = tiny
    p = inp / "historical" / "TXx.nc"
    ds = xr.open_dataset(p, decode_times=False).load()
    ds["TXx"].attrs["units"] = "K"
    ds.close()
    ds.to_netcdf(p)
    with pytest.raises(bs.ContractError, match="units 'K'"):
        bs.build(str(inp), str(out), only=["TXx"], quiet=True)
    bs.build(str(inp), str(out), only=["TXx"], accept_units=True, quiet=True)       # the override exists


def test_failed_build_leaves_the_previous_output_untouched(tiny):
    inp, out, *_ = tiny
    bs.build(str(inp), str(out), quiet=True)
    before = {str(p.relative_to(out)): p.read_bytes() for p in out.rglob("*") if p.is_file()}
    p = inp / "ssp585" / "CDD.nc"
    ds = xr.open_dataset(p, decode_times=False).load()
    ds["CDD"].attrs["units"] = "K"
    ds.close()
    ds.to_netcdf(p)
    with pytest.raises(bs.ContractError):
        bs.build(str(inp), str(out), quiet=True)
    after = {str(q.relative_to(out)): q.read_bytes() for q in out.rglob("*") if q.is_file()}
    assert after == before and not (out / ".fields-building").exists()


def test_incomplete_index_is_skipped_not_fatal(tiny):
    inp, out, *_ = tiny
    os.remove(inp / "ssp245" / "CDD.nc")
    m = bs.build(str(inp), str(out), quiet=True)
    assert [e["id"] for e in m["indices"]] == ["TXx", "Rx1day"]


def test_refuses_to_delete_a_foreign_fields_folder(tiny):
    inp, out, *_ = tiny
    (out / "fields").mkdir(parents=True)
    (out / "fields" / "mine.txt").write_text("not generated by this tool")
    with pytest.raises(bs.ContractError, match="refusing to delete"):
        bs.build(str(inp), str(out), quiet=True)
    assert (out / "fields" / "mine.txt").exists()


# ------------------------------------------------------------------ the publish gate

def _strip_synthetic(inp):
    for f in inp.rglob("*.nc"):
        ds = xr.open_dataset(f, decode_times=False).load()
        ds.close()
        ds.attrs.pop("synthetic", None)
        ds.to_netcdf(f)


def test_real_build_needs_attribution_and_permission(tiny):
    inp, out, *_ = tiny
    _strip_synthetic(inp)
    with pytest.raises(bs.ContractError, match="permission-ref"):
        bs.build(str(inp), str(out), only=["TXx"], quiet=True)
    with pytest.raises(bs.ContractError, match="permission-ref"):
        bs.build(str(inp), str(out), only=["TXx"], attribution={"en": "x", "id": "y"}, quiet=True)   # no permission ref
    m = bs.build(str(inp), str(out), only=["TXx"], attribution={"en": "x", "id": "y"},
                 source={"name": "n", "url": None}, permission_ref="email 2026-12-01", quiet=True)
    assert m["synthetic"] is False and m["attribution"] == {"en": "x", "id": "y"} and m["permission_ref"] == "email 2026-12-01"


def test_synthetic_files_cannot_be_published_as_real(tiny):
    inp, out, *_ = tiny
    m = bs.build(str(inp), str(out), only=["TXx"], attribution={"en": "MSS V3", "id": "MSS V3"},
                 permission_ref="forged", quiet=True)
    assert m["synthetic"] is True and "MSS" not in m["attribution"]["en"].replace("Not MSS", "") and m["permission_ref"] is None


# ------------------------------------------------------------------ JS agrees with Python

def _node_ok():
    try:
        v = subprocess.run(["node", "--version"], capture_output=True, text=True, timeout=20).stdout.strip().lstrip("v")
        major, minor = (int(x) for x in v.split(".")[:2])
        return (major, minor) >= (22, 7)
    except Exception:
        return False


@pytest.mark.skipif(not _node_ok(), reason="needs Node 22.7+ to import the ES module risk-core.js")
def test_javascript_decoder_and_change_rule_match_python(tiny):
    inp, out, *_ = tiny
    m = bs.build(str(inp), str(out), quiet=True)
    g = m["grid"]
    exp = {"grid": g, "indices": {}}
    for e in m["indices"]:
        fields, base = {}, None
        for k in e["keys"]:
            blob = (out / "fields" / e["id"] / f"{k}.bin.gz").read_bytes()
            v = bs.dequantize(bs.decode_field(blob, g["ny"], g["nx"]), e["vmin"], e["step"])
            fields[k] = v
        base = fields["baseline"]
        exp["indices"][e["id"]] = {
            "meta": {k: e[k] for k in ("vmin", "step", "change")},
            "values": {k: [None if np.isnan(x) else float(x) for x in v.ravel()] for k, v in fields.items()},
            "change": {k: [None if np.isnan(x) else float(x) for x in bs.change_field(base, v, e["change"]).ravel()]
                       for k, v in fields.items() if k != "baseline"},
        }
    (out / "expected.json").write_text(json.dumps(exp))
    r = subprocess.run(["node", os.path.join(HERE, "test_core.mjs"), str(out)], capture_output=True, text=True, timeout=120)
    assert r.returncode == 0, r.stdout + r.stderr
