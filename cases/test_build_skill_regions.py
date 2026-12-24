import csv

import pytest

pytest.importorskip("shapely")   # build-only dependency; the rest of cases/ does not need it

from shapely.geometry import Polygon  # noqa: E402

import build_skill_regions as bsr  # noqa: E402


def row(name, code):
    return {"adm2_name": name, "adm2_srcid": f"ID{code}"}


def test_norm_matches_build_regions_rules():
    assert bsr.norm("Kabupaten Bandung Barat") == bsr.norm("Bandung Barat") == "bandungbarat"
    assert bsr.norm("Kota Bandung") == "kotabandung"          # kota keeps its prefix, so it never collides with the kabupaten


def test_join_codes_matches_and_leaves_lakes_out():
    ocha = [row("Merauke", "9401"), row("Kota Bandung", "3273"), row("Danau", "1388"), row("Danau", "1688")]
    codes = bsr.join_codes(["Merauke", "Kota Bandung", "Danau"], ocha)
    assert codes == {"Merauke": "9401", "Kota Bandung": "3273"}


def test_join_codes_stops_on_unmatched_shape_or_row():
    with pytest.raises(SystemExit, match="no OCHA row"):
        bsr.join_codes(["Atlantis"], [row("Merauke", "9401")])
    with pytest.raises(SystemExit, match="no shape"):
        bsr.join_codes(["Merauke"], [row("Merauke", "9401"), row("Asmat", "9415")])


def test_join_codes_stops_on_ambiguous_names():
    with pytest.raises(SystemExit, match="ambiguous"):
        bsr.join_codes(["Bandung"], [row("Bandung", "3204"), row("Kabupaten Bandung", "3299")])


def test_pick_by_province_and_by_regency():
    codes = {"A": "9401", "B": "9415", "C": "9102", "D": "3273"}
    assert sorted(bsr.pick(codes, "prov", ["94"])) == ["A", "B"]
    assert bsr.pick(codes, "kab", ["9415"]) == ["B"]
    with pytest.raises(SystemExit, match="codes with no shape"):
        bsr.pick(codes, "prov", ["94", "81"])


def test_clean_drops_islets_and_slivers_but_keeps_lakes():
    land = Polygon([(0, 0), (1, 0), (1, 1), (0, 1)],
                   [[(0.1, 0.1), (0.11, 0.1), (0.11, 0.11), (0.1, 0.11)],     # 1e-4 deg2: sliver, removed
                    [(0.5, 0.5), (0.8, 0.5), (0.8, 0.8), (0.5, 0.8)]])        # 0.09 deg2: a lake the size of Toba, kept
    islet = Polygon([(2, 2), (2.005, 2), (2.005, 2.005), (2, 2.005)])        # 2.5e-5 deg2: dropped
    out = bsr.clean(land.union(islet))
    assert out.geom_type == "Polygon"
    assert len(out.interiors) == 1
    assert out.area == pytest.approx(1 - 0.09)


def test_rnd_returns_valid_rounded_geometry():
    m = bsr.rnd(Polygon([(0, 0), (1.23456, 0), (1.23456, 1.98765), (0, 1.98765)]))
    assert m["type"] == "Polygon"
    assert all(len(str(c).split(".")[-1]) <= bsr.NDIG for ring in m["coordinates"] for pt in ring for c in pt)


def test_spec_covers_regions_csv_exactly():
    ids = [r["region_id"] for r in csv.DictReader(open(bsr.ATLAS / "regions.csv", encoding="utf-8"))]
    assert len(ids) == len(set(ids))
    assert set(ids) == set(bsr.SPEC)
