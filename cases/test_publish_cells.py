"""Tests for publish_cells.py on a hand-made run folder.

Cells (0.05 degrees, centres): N1 (110.025, -6.525) and S1 (110.025, -6.575) are the left column, N2 (110.075, -6.525)
and S2 (110.075, -6.575) the right column, FAR (111.000, -6.525) is far away. Region R1 covers lon 110.00 to 110.05 (the whole
left column), region R2 covers lon 110.05 to 110.075 (the left half of the right column). So N1 and S1 are 100 % R1,
N2 and S2 are 50 % R2 and 50 % outside, FAR touches nothing and is dropped. Order is north to south, west to east: N1, N2, S1, S2.
"""
import csv
import json

import pytest

import publish_cells as pc

CELLS = ["110.025_-6.525", "110.075_-6.525", "110.025_-6.575", "110.075_-6.575", "111.000_-6.525"]


def _csv(path, header, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


def _rect(x0, x1, y0=-6.60, y1=-6.50):
    return {"type": "Polygon", "coordinates": [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]]}


@pytest.fixture
def run(tmp_path):
    r = tmp_path / "run"
    (r / "qa").mkdir(parents=True)
    (r / "manifest.json").write_text(json.dumps({
        "case_id": "g", "run_id": "20250101T0000Z", "run_case_version": "0.2.0", "git_commit": None,
        "definitions": {"monthly_percentile_rank": "1.0.0"},
        "inputs": [{"path": "x/chirps.nc", "sha256": "cd" * 32, "dekads": 3, "source_attr": "CHIRPS v3.0", "units": "mm/dekad"}]}))
    (r / "qa" / "checks.json").write_text(json.dumps({"baseline_years_per_calendar_month": {"min": 30, "max": 30},
                                                      "cells_per_location": {c: 1 for c in CELLS}}))
    h = ["location_id", "month", "total_mm", "baseline_mean_mm", "anomaly_mm", "anomaly_pct", "percentile_rank"]
    rows = []
    for k, c in enumerate(CELLS):
        rows += [[c, "2025-01", 100 + k, 80, 20 + k, 25, 60 + k], [c, "2025-02", 50, 60, -10, -16.7, 20.04], [c, "2025-04", "", "", "", "", ""]]
    _csv(r / "data" / "anomalies.csv", h, rows)
    _csv(r / "data" / "climatology.csv", ["location_id", "calendar_month", "mean_mm", "p10_mm", "p90_mm", "baseline_years"],
         [[c, m, 10 * m, 5 * m, 20 * m, 30] for c in CELLS for m in range(1, 13)])
    return r


@pytest.fixture
def regions(tmp_path):
    f = tmp_path / "regions.geojson"
    f.write_text(json.dumps({"type": "FeatureCollection", "properties": {"source": "test boundaries"}, "features": [
        {"type": "Feature", "properties": {"code": "R1", "name": "Region One"}, "geometry": _rect(110.00, 110.05)},
        {"type": "Feature", "properties": {"code": "R2", "name": "Region Two"}, "geometry": _rect(110.05, 110.075)}]}))
    return f


def test_cells_kept_ordered_and_covered(run, regions, tmp_path):
    out = tmp_path / "out"
    m = pc.publish(run, regions, out)
    assert m["schema"] == pc.SCHEMA and m["count"] == 4
    assert list(zip(m["lon"], m["lat"])) == [(110.025, -6.525), (110.075, -6.525), (110.025, -6.575), (110.075, -6.575)]   # FAR dropped
    cv = json.loads((out / "cover.json").read_text())
    assert cv["cover"] == [[["R1", 100]], [["R2", 50]], [["R1", 100]], [["R2", 50]]]
    assert cv["outside"] == [0, 50, 0, 50]
    assert m["districts"] == {"R1": "Region One", "R2": "Region Two"}
    assert m["months"] == ["2025-01", "2025-02", "2025-04"] and m["missing_months"] == ["2025-03"] and m["latest"] == "2025-04"
    assert m["attribution"]["boundaries"] == "test boundaries"


def test_month_and_series_files_hand_checked(run, regions, tmp_path):
    out = tmp_path / "out"
    pc.publish(run, regions, out)
    jan = json.loads((out / "months" / "2025-01.json").read_text())
    # source order is N1=0, N2=1, S1=2, S2=3, FAR=4; kept order N1, N2, S1, S2
    assert jan["total"] == [100.0, 101.0, 102.0, 103.0] and jan["usual"] == [80.0] * 4 and jan["anom"] == [20.0, 21.0, 22.0, 23.0]
    assert jan["rank"] == [60.0, 61.0, 62.0, 63.0]
    feb = json.loads((out / "months" / "2025-02.json").read_text())
    assert feb["rank"] == [20.0] * 4                                    # 20.04 rounds to 20.0
    apr = json.loads((out / "months" / "2025-04.json").read_text())
    assert apr["total"] == [None] * 4
    s = json.loads((out / "series" / "0.json").read_text())
    assert s["start"] == 0 and len(s["total"]) == 4 and s["total"][1] == [101.0, 50.0, None] and s["rank"][3] == [63.0, 20.0, None]
    assert s["clim"]["mean"][0][2] == 30 and s["clim"]["p10"][0][11] == 60 and s["clim"]["p90"][2][0] == 20 and len(s["clim"]["mean"][0]) == 12


def test_verify_round_trip_and_detects_an_edit(run, regions, tmp_path):
    out = tmp_path / "out"
    pc.publish(run, regions, out)
    assert pc.verify(run, out) == 12                                  # 4 kept cells x 3 months
    p = out / "months" / "2025-01.json"
    d = json.loads(p.read_text())
    d["rank"][2] = 99.0
    p.write_text(json.dumps(d))
    with pytest.raises(AssertionError, match="110.025_-6.575 2025-01 rank"):
        pc.verify(run, out)


def test_overlap_shares_with_two_regions_in_one_cell():
    # one cell centred (0.025, 0.025): left third R1, middle third R2 (samples 10: points at x = 0.0025 + 0.005 k)
    regs = [{"geometry": _rect(0.0, 0.0166, 0.0, 0.05)}, {"geometry": _rect(0.0166, 0.0333, 0.0, 0.05)}]
    o, total = pc.overlaps([(0.025, 0.025)], regs)
    assert total == 100 and o == [{0: 30, 1: 40}]                       # x points 0.0025, 0.0075, 0.0125 left of 0.0166; 0.0175 to 0.0325 between


def _admin3(tmp_path, extra=True):
    def f(code, district, x0, x1):
        return {"type": "Feature", "properties": {"adm3_srcid": code, "adm3_name": "Kec " + code, "adm2_srcid": district}, "geometry": _rect(x0, x1)}
    feats = [f("K1", "R1", 110.00, 110.025), f("K2", "R1", 110.025, 110.05), f("K3", "R2", 110.05, 110.075)]
    if extra:
        feats.append(f("K9", "ZZ", 120.0, 120.1))                       # a district we do not publish
    p = tmp_path / "admin3.geojson"
    p.write_text(json.dumps({"type": "FeatureCollection", "features": feats}))
    return p


def test_kecamatan_builder_filters_and_rounds(run, regions, tmp_path):
    import build_kecamatan as bk
    out = tmp_path / "kec.geojson"
    assert bk.build(_admin3(tmp_path), regions, out) == 3
    fc = json.loads(out.read_text())
    assert [x["properties"]["code"] for x in fc["features"]] == ["K1", "K2", "K3"] and fc["properties"]["count"] == 3
    assert fc["features"][0]["properties"] == {"code": "K1", "name": "Kec K1", "district": "R1"}
    short = tmp_path / "short.geojson"                                  # R2 has no kecamatan here: the build must stop
    short.write_text(json.dumps({"type": "FeatureCollection", "features": json.loads(_admin3(tmp_path).read_text())["features"][:2]}))
    with pytest.raises(SystemExit):
        bk.build(short, regions, out)


def test_kecamatan_cover_shares(run, regions, tmp_path):
    import build_kecamatan as bk
    out, kec = tmp_path / "out", tmp_path / "kec.geojson"
    pc.publish(run, regions, out)
    bk.build(_admin3(tmp_path), regions, kec)
    o = pc.publish_kecamatan(out, kec)
    # cells N1, N2, S1, S2: left column halves K1/K2, right column half K3 and half outside
    assert o["cover"] == [[["K1", 50], ["K2", 50]], [["K3", 50]], [["K1", 50], ["K2", 50]], [["K3", 50]]]
    assert o["outside"] == [0, 50, 0, 50]
    # the test rectangles are 0.025 wide and 0.10 tall (lat -6.60 to -6.50): centroids at their middle
    assert o["names"] == {"K1": ["Kec K1", "R1", 110.0125, -6.55], "K2": ["Kec K2", "R1", 110.0375, -6.55], "K3": ["Kec K3", "R2", 110.0625, -6.55]}
    man = json.loads((out / "manifest.json").read_text())
    assert man["kecamatan"]["file"] == "cover_kec.json" and man["kecamatan"]["count"] == 3
