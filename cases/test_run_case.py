"""Tests for run_case.py on a small synthetic grid whose numbers can be worked out by hand.

Grid: 4 x 4 cells of 0.05 degrees. Latitudes -6.50, -6.55, -6.60, -6.65 (north to south, as CHIRPS files are),
longitudes 110.00, 110.05, 110.10, 110.15. Cell number c = 4 * row + col (0 to 15); the last cell (15) is sea (NaN).
Every dekad of year Y holds f(Y) * (1 + c) mm with f = 1, 2, 3, 4 for 2001 to 2004, so a month total is 3 * f * (1 + c).
Baseline 2001 to 2003: mean month total = 3 * 2 * (1 + c) = 6 (1 + c). Year 2004: 12 (1 + c), anomaly 6 (1 + c), +100 %,
rank 100 (above all three baseline years).
"""
import csv
import json

import numpy as np
import pytest
import xarray as xr
import yaml

import run_case as rc

LAT = np.array([-6.50, -6.55, -6.60, -6.65])
LON = np.array([110.00, 110.05, 110.10, 110.15])


def _dekads(year_from, year_to, drop=()):
    times, vals = [], []
    for y in range(year_from, year_to + 1):
        for m in range(1, 13):
            if (y, m) in drop:
                continue
            for d in (1, 11, 21):
                times.append(np.datetime64(f"{y}-{m:02d}-{d:02d}"))
                v = np.full((4, 4), float(y - 2000), dtype="float32") * (1 + np.arange(16, dtype="float32").reshape(4, 4))
                v[3, 3] = np.nan
                vals.append(v)
    return times, np.stack(vals)


def _write(path, year_from, year_to, drop=(), units="mm/dekad"):
    t, v = _dekads(year_from, year_to, drop)
    ds = xr.Dataset({"precip": (("time", "latitude", "longitude"), v, {"units": units})},
                    coords={"time": t, "latitude": LAT, "longitude": LON}, attrs={"source": "synthetic test grid"})
    ds.to_netcdf(path)


SQUARE = [[109.99, -6.57], [110.07, -6.57], [110.07, -6.49], [109.99, -6.49], [109.99, -6.57]]     # contains cells 0, 1, 4, 5
TINY = [[110.01, -6.51], [110.03, -6.51], [110.03, -6.53], [110.01, -6.53], [110.01, -6.51]]       # contains no cell centre


@pytest.fixture
def case(tmp_path):
    (tmp_path / "data").mkdir()
    _write(tmp_path / "data/a.nc", 2001, 2002)
    _write(tmp_path / "data/b.nc", 2003, 2004)
    gj = {"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"zid": "sq", "label": "Square"}, "geometry": {"type": "Polygon", "coordinates": [SQUARE]}},
        {"type": "Feature", "properties": {"zid": "tiny", "label": "Tiny"}, "geometry": {"type": "Polygon", "coordinates": [TINY]}}]}
    (tmp_path / "data/zones.geojson").write_text(json.dumps(gj))
    cfg = {"case": {"id": "test-case", "title": "Test case"},
           "locations": [{"id": "pt", "name": "A point", "type": "point", "lon": 110.10, "lat": -6.55},
                         {"id": "sea", "type": "point", "lon": 110.15, "lat": -6.65},
                         {"type": "polygons", "file": "data/zones.geojson", "id_field": "zid", "name_field": "label", "id_prefix": "z-"}],
           "period": {"baseline": [2001, 2003], "analysis": [2003, 2004]},
           "data": {"source": "chirps-v3-dekad", "files": ["data/b.nc", "data/a.nc"]},       # given out of order on purpose
           "indicators": ["monthly_total", "climatology", "anomaly", "percentile_rank"],
           "parameters": {"min_baseline_years": 3}}
    p = tmp_path / "case.yml"
    p.write_text(yaml.safe_dump(cfg))
    return tmp_path, cfg, p


def _rows(path):
    with open(path) as f:
        return list(csv.DictReader(f))


def _go(tmp, p, run_id="r1"):
    return rc.run_case(p, tmp / "runs", root=tmp, run_id=run_id)


def test_hand_checked_numbers_for_a_point(case):
    tmp, _, p = case
    run = _go(tmp, p)
    an = [r for r in _rows(run / "data/anomalies.csv") if r["location_id"] == "pt" and r["month"] == "2004-01"][0]
    # point (110.10, -6.55) is row 1, col 2 -> c = 6, 1 + c = 7 : total 12*7 = 84 ; baseline mean 6*7 = 42 ; anomaly 42 mm = +100 % ; rank 100
    assert (an["total_mm"], an["baseline_mean_mm"], an["anomaly_mm"], an["anomaly_pct"], an["percentile_rank"]) == \
           ("84.000", "42.000", "42.000", "100.000", "100.000")
    cl = [r for r in _rows(run / "data/climatology.csv") if r["location_id"] == "pt" and r["calendar_month"] == "1"][0]
    # monthly totals for 2001-2003 are 21, 42, 63 : mean 42, p10 = 21 + 0.2*21 = 25.2, p90 = 42 + 0.8*21 = 58.8
    assert (cl["mean_mm"], cl["p10_mm"], cl["p90_mm"], cl["baseline_years"]) == ("42.000", "25.200", "58.800", "3")


def test_polygon_is_the_mean_of_cells_whose_centre_is_inside(case):
    tmp, _, p = case
    run = _go(tmp, p)
    # cells 0, 1, 4, 5 -> (1 + c) = 1, 2, 5, 6 -> mean 3.5 ; 2004 month total 12 * 3.5 = 42 ; baseline mean 21 ; anomaly 21
    r = [x for x in _rows(run / "data/anomalies.csv") if x["location_id"] == "z-sq" and x["month"] == "2004-06"][0]
    assert (r["total_mm"], r["baseline_mean_mm"], r["anomaly_mm"]) == ("42.000", "21.000", "21.000")
    feats = {f["properties"]["id"]: f for f in json.loads((run / "geo/locations.geojson").read_text())["features"]}
    assert feats["z-sq"]["properties"]["cells"] == 4 and feats["z-sq"]["properties"]["name"] == "Square"
    assert feats["z-sq"]["properties"]["latest_month"] == "2004-12"


def test_fallbacks_are_flagged_not_hidden(case):
    tmp, _, p = case
    run = _go(tmp, p)
    qa = json.loads((run / "qa/checks.json").read_text())
    flags = qa["locations_with_flags"]
    assert "sea" in flags and "sea (" not in flags["sea"][0] and "nearest land cell" in flags["sea"][0]
    assert "z-tiny" in flags and "no land cell centre inside" in flags["z-tiny"][0]
    assert "pt" not in flags and "z-sq" not in flags
    # sea point moved to the nearest land cell: cell 11 (row 2, col 3) or 14 (row 3, col 2), both 5.5 km; either way it is land
    assert qa["cells_per_location"]["sea"] == 1 and qa["cells_per_location"]["z-tiny"] == 1


def test_analysis_years_filter_the_output_rows_but_not_the_baseline(case):
    tmp, _, p = case
    run = _go(tmp, p)
    months = {r["month"] for r in _rows(run / "data/monthly_totals.csv")}
    assert min(months) == "2003-01" and max(months) == "2004-12" and len(months) == 24
    assert _rows(run / "data/climatology.csv")[0]["baseline_years"] == "3"        # baseline 2001-2003 still used in full


def test_two_files_given_out_of_order_are_joined_and_nothing_is_missing(case):
    tmp, _, p = case
    qa = json.loads((_go(tmp, p) / "qa/checks.json").read_text())
    assert qa["missing_months"] == [] and qa["months_with_data"] == 48 and qa["empty_months_per_location"] == {}


def test_outputs_are_identical_between_runs_and_manifest_checksums_are_right(case):
    tmp, _, p = case
    a, b = _go(tmp, p, "r1"), _go(tmp, p, "r2")
    ma, mb = json.loads((a / "manifest.json").read_text()), json.loads((b / "manifest.json").read_text())
    assert ma["outputs"] == mb["outputs"] and ma["config_sha256"] == mb["config_sha256"]
    assert ma["inputs"][0]["sha256"] == mb["inputs"][0]["sha256"]
    for rel, digest in ma["outputs"].items():
        assert rc._sha256(a / rel) == digest
    assert set(ma["definitions"]) == {"monthly_total_from_dekads", "monthly_climatology", "monthly_anomaly", "monthly_percentile_rank"}
    assert "manifest.json" not in ma["outputs"] and "config.yml" in ma["outputs"]


def test_methods_note_states_sources_baseline_limits_and_draft_status(case):
    tmp, _, p = case
    txt = (_go(tmp, p) / "methods/methods.md").read_text()
    for needle in ("DRAFT", "Baseline for climatology", "2001 to 2003", "synthetic test grid", "Nothing in it is a forecast", "monthly_percentile_rank",
                   "Departures", "exposure", "doi.org/10.15780/G2JQ0P", "never scaled up", "cannot clip to an administrative boundary"):
        assert needle in txt or needle.lower() in txt.lower(), needle
    assert "2004-12" in txt and "T0" not in txt           # months, no timestamps in the note


def test_a_missing_month_is_listed_and_blanks_its_rank(tmp_path):
    (tmp_path / "data").mkdir()
    _write(tmp_path / "data/a.nc", 2001, 2004, drop={(2002, 6)})
    cfg = {"case": {"id": "gap", "title": "Gap"}, "locations": [{"id": "pt", "type": "point", "lon": 110.10, "lat": -6.55}],
           "period": {"baseline": [2001, 2003]}, "data": {"source": "chirps-v3-dekad", "files": ["data/a.nc"]},
           "indicators": ["monthly_total", "climatology", "anomaly", "percentile_rank"], "parameters": {"min_baseline_years": 3}}
    p = tmp_path / "c.yml"
    p.write_text(yaml.safe_dump(cfg))
    run = rc.run_case(p, tmp_path / "runs", root=tmp_path, run_id="x")
    assert json.loads((run / "qa/checks.json").read_text())["missing_months"] == [200206]
    jun = [r for r in _rows(run / "data/anomalies.csv") if r["month"] == "2004-06"][0]
    assert jun["percentile_rank"] == "" and jun["total_mm"] != ""              # only 2 June baseline years: no rank, total still shown
    cl = [r for r in _rows(run / "data/climatology.csv") if r["calendar_month"] == "6"][0]
    assert cl["baseline_years"] == "2"


def test_config_errors_are_plain_and_stop_the_run(case):
    tmp, cfg, p = case
    for change, text in (({"indicators": ["rx1day"]}, "need a daily record"),
                         ({"indicators": ["nonsense"]}, "unknown indicators"),
                         ({"data": {"source": "chirps-v3-daily", "files": ["x"]}}, "chirps-v3-dekad"),
                         ({"period": {"baseline": [2003, 2001]}}, "baseline"),
                         ({"locations": []}, "locations"),
                         ({"case": {"id": "Bad Id", "title": "t"}}, "case.id")):
        bad = dict(cfg); bad.update(change)
        q = tmp / "bad.yml"; q.write_text(yaml.safe_dump(bad))
        with pytest.raises(rc.CaseError, match=text):
            rc.run_case(q, tmp / "runs", root=tmp, run_id="e")
    dup = dict(cfg); dup["locations"] = [cfg["locations"][0], cfg["locations"][0]]
    q = tmp / "dup.yml"; q.write_text(yaml.safe_dump(dup))
    with pytest.raises(rc.CaseError, match="duplicate location id"):
        rc.run_case(q, tmp / "runs", root=tmp, run_id="e")
    out = dict(cfg); out["locations"] = [{"id": "far", "type": "point", "lon": 120.0, "lat": -6.5}]
    q = tmp / "out.yml"; q.write_text(yaml.safe_dump(out))
    with pytest.raises(rc.CaseError, match="outside the data grid"):
        rc.run_case(q, tmp / "runs", root=tmp, run_id="e")


def test_only_keeps_the_listed_polygons_and_rejects_unknown_ids(case):
    tmp, cfg, _ = case
    cfg["locations"] = [{"type": "polygons", "file": "data/zones.geojson", "id_field": "zid", "only": ["sq"]}]
    q = tmp / "only.yml"; q.write_text(yaml.safe_dump(cfg))
    run = rc.run_case(q, tmp / "runs", root=tmp, run_id="only")
    assert {r["location_id"] for r in _rows(run / "data/monthly_totals.csv")} == {"sq"}
    cfg["locations"][0]["only"] = ["sq", "nope"]
    q.write_text(yaml.safe_dump(cfg))
    with pytest.raises(rc.CaseError, match="no feature with zid"):
        rc.run_case(q, tmp / "runs", root=tmp, run_id="only2")


def test_wrong_units_and_existing_run_folder_are_refused(case):
    tmp, _, p = case
    _go(tmp, p, "same")
    with pytest.raises(rc.CaseError, match="already exists"):
        _go(tmp, p, "same")
    _write(tmp / "data/b.nc", 2003, 2004, units="mm/day")
    with pytest.raises(rc.CaseError, match="mm/dekad"):
        _go(tmp, p, "other")


def test_baseline_outside_the_data_is_refused(case):
    tmp, cfg, _ = case
    cfg["period"]["baseline"] = [1991, 1992]
    q = tmp / "b.yml"; q.write_text(yaml.safe_dump(cfg))
    with pytest.raises(rc.CaseError, match="no data inside the baseline"):
        rc.run_case(q, tmp / "runs", root=tmp, run_id="b")


def test_point_in_polygon_with_a_hole_and_a_multipolygon():
    px, py = np.array([0.5, 1.5, 5.5, 3.0]), np.array([0.5, 1.5, 5.5, 3.0])
    outer = [[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]]
    hole = [[1, 1], [2, 1], [2, 2], [1, 2], [1, 1]]
    island = [[5, 5], [6, 5], [6, 6], [5, 6], [5, 5]]
    got = rc._in_geometry(px, py, {"type": "MultiPolygon", "coordinates": [[outer, hole], [island]]})
    # (0.5, 0.5) in the outer ring; (1.5, 1.5) is inside the hole -> out; (5.5, 5.5) in the island; (3, 3) in the outer ring
    assert list(got) == [True, False, True, True]


def test_cells_location_gives_every_land_cell_its_own_value(case):
    tmp, cfg, _ = case
    cfg["locations"] = [{"type": "cells"}]
    p = tmp / "cells.yml"
    p.write_text(yaml.safe_dump(cfg))
    run = _go(tmp, p, run_id="cells")
    ids = {r["location_id"] for r in _rows(run / "data/anomalies.csv")}
    assert len(ids) == 15                                    # 16 cells, the last one is sea
    # cell 6 is row 1, col 2: lon 110.10, lat -6.55 -> the same hand-checked numbers as the point at that place
    r = [x for x in _rows(run / "data/anomalies.csv") if x["location_id"] == "110.100_-6.550" and x["month"] == "2004-01"][0]
    assert (r["total_mm"], r["baseline_mean_mm"], r["anomaly_mm"], r["percentile_rank"]) == ("84.000", "42.000", "42.000", "100.000")
    f = [x for x in json.loads((run / "geo/locations.geojson").read_text())["features"] if x["properties"]["id"] == "110.100_-6.550"][0]
    xs = [c[0] for c in f["geometry"]["coordinates"][0]]
    assert f["properties"]["kind"] == "cell" and f["properties"]["cells"] == 1 and abs(max(xs) - min(xs) - 0.05) < 1e-9
    assert "grid cells" in (run / "methods/methods.md").read_text()
