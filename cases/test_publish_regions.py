"""Tests for publish_regions.py on a hand-made run folder.

Three regions: A (10 cells), B (2 cells, few), C (1 cell, flagged). Months 2025-01, 2025-02 and 2025-04 (2025-03 missing).
Region A, 2025-01: total 250.04 mm, baseline mean 200.0, anomaly 50.04, rank 83.333. Published rounded to 0.1:
250.0, 50.0, 83.3. Region C has no value in 2025-04 (empty), which must be null.
"""
import csv
import json

import pytest

import publish_regions as pr


def _csv(path, header, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


@pytest.fixture
def run(tmp_path):
    r = tmp_path / "run"
    (r / "qa").mkdir(parents=True)
    (r / "manifest.json").write_text(json.dumps({
        "case_id": "t", "run_id": "20250101T0000Z", "run_case_version": "0.1.0", "git_commit": None,
        "definitions": {"monthly_percentile_rank": "1.0.0"},
        "inputs": [{"path": "x/chirps.nc", "sha256": "ab" * 32, "dekads": 3, "source_attr": "CHIRPS v3.0", "units": "mm/dekad"}]}))
    (r / "qa" / "checks.json").write_text(json.dumps({
        "baseline_years_per_calendar_month": {"min": 30, "max": 30},
        "cells_per_location": {"IDA": 10, "IDB": 2, "IDC": 1},
        "locations_with_flags": {"IDC": ["no land cell centre inside; used the nearest land cell (0.5 km away)"]}}))
    h = ["location_id", "month", "total_mm", "baseline_mean_mm", "anomaly_mm", "anomaly_pct", "percentile_rank"]
    _csv(r / "data" / "anomalies.csv", h, [
        ["IDA", "2025-01", "250.04", "200.0", "50.04", "25.02", "83.333"],
        ["IDA", "2025-02", "100.0", "150.0", "-50.0", "-33.3", "10.0"],
        ["IDA", "2025-04", "90.96", "100.0", "-9.04", "-9.04", "40.0"],
        ["IDB", "2025-01", "300.0", "200.0", "100.0", "50.0", "100.0"],
        ["IDB", "2025-02", "150.0", "150.0", "0.0", "0.0", "50.0"],
        ["IDB", "2025-04", "80.0", "100.0", "-20.0", "-20.0", "0.0"],
        ["IDC", "2025-01", "10.0", "20.0", "-10.0", "-50.0", "5.0"],
        ["IDC", "2025-02", "20.0", "20.0", "0.0", "0.0", "50.0"],
        ["IDC", "2025-04", "", "", "", "", ""],
    ])
    _csv(r / "data" / "climatology.csv", ["location_id", "calendar_month", "mean_mm", "p10_mm", "p90_mm", "baseline_years"],
         [[c, m, 100 + m, 50 + m, 150 + m, 30] for c in ("IDA", "IDB", "IDC") for m in range(1, 13)])
    return r


@pytest.fixture
def regions(tmp_path):
    sq = [[[0, 0], [0.123456, 0], [0.123456, 1], [0, 0]]]
    f = tmp_path / "regions.geojson"
    f.write_text(json.dumps({"type": "FeatureCollection", "properties": {"source": "test boundaries"}, "features": [
        {"type": "Feature", "properties": {"code": c, "name": n, "province": "P", "kind": k}, "geometry": {"type": "Polygon", "coordinates": sq}}
        for c, n, k in (("IDA", "Alpha", "kabupaten"), ("IDB", "Kota Beta", "kota"), ("IDC", "Gamma", "kabupaten"))]}))
    return f


def test_manifest_and_flags(run, regions, tmp_path):
    out = tmp_path / "out"
    m = pr.publish(run, regions, out)
    assert m["schema"] == pr.SCHEMA
    assert m["months"] == ["2025-01", "2025-02", "2025-04"]
    assert m["missing_months"] == ["2025-03"]
    assert m["latest"] == "2025-04" and m["first"] == "2025-01"
    assert [r["code"] for r in m["regions"]] == ["IDA", "IDB", "IDC"]
    assert [r["few_cells"] for r in m["regions"]] == [False, True, True]
    assert m["regions"][2]["flags"] and not m["regions"][0]["flags"]
    assert m["attribution"]["boundaries"] == "test boundaries"
    assert m["run"]["manifest_sha256"] and m["inputs"][0]["file"] == "chirps.nc"
    assert json.loads((out / "manifest.json").read_text()) == m


def test_month_file_hand_checked(run, regions, tmp_path):
    out = tmp_path / "out"
    pr.publish(run, regions, out)
    jan = json.loads((out / "months" / "2025-01.json").read_text())
    assert jan == {"month": "2025-01", "total": [250.0, 300.0, 10.0], "usual": [200.0, 200.0, 20.0], "anom": [50.0, 100.0, -10.0], "rank": [83.3, 100.0, 5.0]}
    apr = json.loads((out / "months" / "2025-04.json").read_text())
    assert apr["total"] == [91.0, 80.0, None] and apr["rank"] == [40.0, 0.0, None]    # empty month stays null, rank 0 kept
    assert not (out / "months" / "2025-03.json").exists()


def test_region_file_and_boundaries(run, regions, tmp_path):
    out = tmp_path / "out"
    pr.publish(run, regions, out)
    a = json.loads((out / "regions" / "IDA.json").read_text())
    assert a["months"] == ["2025-01", "2025-02", "2025-04"]
    assert a["total"] == [250.0, 100.0, 91.0] and a["rank"] == [83.3, 10.0, 40.0] and a["anom"] == [50.0, -50.0, -9.0]
    assert a["clim"]["mean"][0] == 101 and a["clim"]["p10"][11] == 62 and a["clim"]["p90"][5] == 156 and len(a["clim"]["mean"]) == 12
    b = json.loads((out / "boundaries.json").read_text())
    assert [f["properties"] for f in b["features"]] == [{"code": "IDA"}, {"code": "IDB"}, {"code": "IDC"}]
    assert b["features"][0]["geometry"]["coordinates"][0][1] == [0.1235, 0]      # rounded to 4 decimals


def test_verify_round_trip_and_detects_edit(run, regions, tmp_path):
    out = tmp_path / "out"
    pr.publish(run, regions, out)
    assert pr.verify(run, out) == 9
    assert json.loads((out / "months" / "2025-01.json").read_text())["usual"][0] == 200.0
    p = out / "months" / "2025-02.json"
    d = json.loads(p.read_text())
    d["rank"][1] = 51.0
    p.write_text(json.dumps(d))
    with pytest.raises(AssertionError, match="IDB 2025-02 rank"):
        pr.verify(run, out)


def test_mismatched_regions_stop(run, regions, tmp_path):
    d = json.loads(regions.read_text())
    d["features"] = d["features"][:2]
    regions.write_text(json.dumps(d))
    with pytest.raises(SystemExit):
        pr.publish(run, regions, tmp_path / "out")
