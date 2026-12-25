"""Tests for publish_skill_atlas.py. The findings here are made up: the real table stays outside the
repository until every row is checked by a person. Region shapes and the land outline are the
committed files, so these tests also catch a regions.csv / regions.geojson mismatch."""
import csv
import json

import pytest

import publish_skill_atlas as psa

TABLE = {r["region_id"]: r for r in csv.DictReader((psa.ATLAS / "regions.csv").open(encoding="utf-8"))}


def finding(fid="T01-F1", **kw):
    f = {k: "" for k in psa.FIELDS}
    f.update(finding_id=fid, study_id=fid.split("-")[0], authors="Doe et al.", year="2020", title="A test",
             venue="Test J. 1", status="peer-reviewed", region="Java", region_id="ID-JAW",
             timescale="seasonal", product="ECMWF SEAS5", variable="monthly rainfall", lead="month 1",
             period="1982-2020", reference="120 rain gauges", metric="correlation", value="0.63",
             result="better", finding="Correlation 0.63 at lead 1.", read_from="full text", checked="no")
    f.update(kw)
    return f


def write_csv(path, rows):
    with path.open("w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=psa.FIELDS)
        w.writeheader()
        w.writerows(rows)
    return path


def id_text(rows, **over):
    """A translation file that passes: Indonesian fields carry the same numbers (decimal comma)."""
    tf = {}
    for r in rows:
        tf[r["finding_id"]] = {k: r[k].replace("0.63", "0,63") + " (id)" for k in psa.TRANSLATED if r[k]}
    tf.update(over)
    regions = {rid: {"label": t["label"] + " (id)", "definition": t["definition"]} for rid, t in TABLE.items()}
    return {"findings": tf, "regions": regions}


def write_json(path, doc):
    path.write_text(json.dumps(doc, ensure_ascii=False), "utf-8")
    return path


# ---------- numbers ----------

@pytest.mark.parametrize("en, idn", [
    ("0.63", "0,63"),
    ("up to 6,995 gauges", "hingga 6.995 penakar"),
    ("WRF-ARW 3.5, GFS 0.5 deg", "WRF-ARW 3.5, GFS 0,5 derajat"),     # versions keep their point
    ("weeks 1-4, 1999-2010", "minggu 1-4, 1999-2010"),
    ("RMSE 11.79 (summer), 14.55", "RMSE 11,79 (musim panas), 14,55"),
    ("10% better", "10% lebih baik"),
])
def test_numbers_agree_across_conventions(en, idn):
    assert psa.numbers(en, "en") == psa.numbers(idn, "id")


@pytest.mark.parametrize("en, idn", [
    ("0.63", "0,36"),
    ("6,995 gauges", "6.959 penakar"),
    ("5 S2S models", "lima model S2S"),       # a number written as a word is a missing number
    ("weeks 3-4", "minggu 3"),
])
def test_numbers_differ(en, idn):
    assert psa.numbers(en, "en") != psa.numbers(idn, "id")


def test_numbers_does_not_merge_list_items():
    assert psa.numbers("0.65, 0.50", "en") == ["0.50", "0.65"]
    assert psa.numbers("0,65, 0,50", "id") == ["0.50", "0.65"]


# ---------- rings ----------

def test_rings_of_rounds_and_wraps_polygons():
    poly = {"type": "Polygon", "coordinates": [[[110.123, -7.456], [111.0, -7.0], [110.5, -6.5], [110.123, -7.456]]]}
    assert psa.rings_of(poly) == [[[[110.12, -7.46], [111.0, -7.0], [110.5, -6.5], [110.12, -7.46]]]]
    multi = {"type": "MultiPolygon", "coordinates": [poly["coordinates"], poly["coordinates"]]}
    assert len(psa.rings_of(multi)) == 2
    assert psa.rings_of(None) == []


# ---------- load_findings ----------

def test_load_findings_splits_regions_and_sets_groups(tmp_path):
    rows = [finding(region_id="ID-JAW; MC"), finding("T02-F1", timescale="short-range to seasonal", region_id="GLOBAL")]
    out = psa.load_findings(write_csv(tmp_path / "f.csv", rows), set(TABLE))
    assert out[0]["regions"] == ["ID-JAW", "MC"]
    assert out[0]["groups"] == ["seasonal"]
    assert out[1]["groups"] == ["short", "subseasonal", "seasonal"]


@pytest.mark.parametrize("bad, msg", [
    ({"region_id": "ATLANTIS"}, "unknown region_id"),
    ({"region_id": ""}, "unknown region_id"),
    ({"timescale": "decadal"}, "no filter group"),
])
def test_load_findings_stops_on_bad_rows(tmp_path, bad, msg):
    with pytest.raises(SystemExit, match=msg):
        psa.load_findings(write_csv(tmp_path / "f.csv", [finding(**bad)]), set(TABLE))


def test_load_findings_stops_on_missing_column(tmp_path):
    p = tmp_path / "f.csv"
    p.write_text("finding_id,region_id\nT01-F1,ID-JAW\n", "utf-8")
    with pytest.raises(SystemExit, match="lacks columns"):
        psa.load_findings(p, set(TABLE))


# ---------- main ----------

def test_main_writes_atlas_and_csv(tmp_path):
    rows = [finding(), finding("T01-F2", read_from="abstract", checked="yes", region_id="MC"),
            finding("T02-F1", region_id="ID-JAW")]
    doc = psa.main(write_csv(tmp_path / "f.csv", rows), tmp_path / "out")
    assert doc["counts"] == {"findings": 3, "studies": 2, "regions_used": 2, "full_text": 2, "checked_by_person": 1}
    on_disk = json.loads((tmp_path / "out" / "atlas.json").read_text("utf-8"))
    assert on_disk["version"] == psa.VERSION
    assert set(on_disk["regions"]) == set(TABLE)
    assert on_disk["regions"]["ID-JAW"]["n"] == 2 and on_disk["regions"]["MC"]["n"] == 1
    assert on_disk["regions"]["ID-JAW"]["shape"], "Java should have a drawn shape"
    assert on_disk["land"], "land outline should not be empty"
    assert on_disk["inputs"]["id_text_sha256"] is None
    assert "id" not in on_disk["findings"][0]
    with (tmp_path / "out" / "findings.csv").open(encoding="utf-8") as fh:
        got = list(csv.DictReader(fh))
    assert [r["finding_id"] for r in got] == ["T01-F1", "T01-F2", "T02-F1"]
    assert list(got[0]) == list(psa.FIELDS)


def test_main_draws_no_score(tmp_path):
    """The page shows the authors' results as text; no field may hold a computed score."""
    doc = psa.main(write_csv(tmp_path / "f.csv", [finding()]), tmp_path / "out")
    assert not {"score", "skill", "rank"} & set(doc["findings"][0])
    assert not {"score", "skill", "rank"} & set(doc["regions"]["ID-JAW"])


def test_land_keeps_only_rings_near_the_map():
    near = [[100, 0], [101, 0], [101, 1], [100, 0]]
    far = [[-60, 40], [-59, 40], [-59, 41], [-60, 40]]
    kept = psa.land([{"b": [100, 0, 101, 1], "p": [near]}, {"b": [-60, 40, -59, 41], "p": [far]}])
    assert kept == [near]                 # filtered by each country's bounding box "b"


# ---------- Indonesian text ----------

def test_main_attaches_indonesian_text(tmp_path):
    rows = [finding(notes="Lead 1 is the start month.")]
    doc = psa.main(write_csv(tmp_path / "f.csv", rows), tmp_path / "out", write_json(tmp_path / "id.json", id_text(rows)))
    f = doc["findings"][0]
    assert f["id"]["finding"] == "Correlation 0,63 at lead 1. (id)"
    assert f["id"]["notes"].endswith("(id)")
    assert "comparator" not in f["id"]                   # empty in English, so absent in Indonesian
    assert doc["regions"]["MC"]["label_id"].endswith("(id)")
    assert doc["inputs"]["id_text_sha256"]
    with (tmp_path / "out" / "findings.csv").open(encoding="utf-8") as fh:
        got = next(csv.DictReader(fh))
    assert got["finding_ind"] == "Correlation 0,63 at lead 1. (id)"
    assert got["comparator_ind"] == ""


@pytest.mark.parametrize("change, msg", [
    (lambda d: d["findings"].pop("T01-F1"), "no Indonesian text"),
    (lambda d: d["findings"]["T01-F1"].update(value="0,36"), "numbers differ"),
    (lambda d: d["findings"]["T01-F1"].pop("finding"), "English text but no Indonesian"),
    (lambda d: d["findings"]["T01-F1"].update(comparator="klimatologi"), "Indonesian text but no English"),
    (lambda d: d["findings"]["T01-F1"].update(title="Sebuah uji"), "not a translated field"),
    (lambda d: d["findings"].update({"T99-F1": {}}), "not in the table"),
    (lambda d: d["regions"].pop("MC"), "no Indonesian label"),
    (lambda d: d["regions"]["MC"].update(label="Benua Maritim (90-150°BT)"), "region MC.label: numbers differ"),
])
def test_indonesian_text_rejected(tmp_path, change, msg):
    rows = [finding()]
    doc = id_text(rows)
    change(doc)
    with pytest.raises(SystemExit, match=msg):
        psa.main(write_csv(tmp_path / "f.csv", rows), tmp_path / "out", write_json(tmp_path / "id.json", doc))
    assert not (tmp_path / "out" / "atlas.json").exists(), "nothing is written when the translation is rejected"
