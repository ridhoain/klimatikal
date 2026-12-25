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
             result="better", finding="Correlation 0.63 at lead 1.", read_from="full text", checked="no",
             ref_type="gauge", var_std="rain_month", score_type="correlation", baseline="climatology", verdict="better",
             lead_unit="month", lead_from="1", lead_to="6", skill_to="3", months_tested="1-12", skill_months="6-10",
             metrics_std="corr", values_std="corr@lead 1=0.63", conditions="+dry_season;-wet_season")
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
    assert set(on_disk["regions"]) == set(TABLE) | set(psa.EXTRA_COUNTRIES)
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


# ---------- standard fields ----------

@pytest.mark.parametrize("spec, want", [
    ("6-9", [6, 7, 8, 9]), ("11-2", [11, 12, 1, 2]), ("1,3,5", [1, 3, 5]), ("12", [12]), ("", []),
    ("1-12", list(range(1, 13))),
])
def test_months(spec, want):
    assert psa.months(spec) == want


@pytest.mark.parametrize("spec", ["0-3", "13", "5-14", "x"])
def test_months_rejects(spec):
    with pytest.raises(ValueError):
        psa.months(spec)


def test_standard_types_the_fields():
    s = psa.standard(finding(score_type="correlation; error", skill_to="2.5"))
    assert s == {"ref_type": "gauge", "var": "rain_month", "scores": ["correlation", "error"], "baseline": "climatology", "verdict": "better",
                 "lead": {"unit": "month", "from": 1, "to": 6, "skill_to": 2.5},
                 "metrics": ["corr"], "values": [{"metric": "corr", "ctx": "lead 1", "text": "0.63", "op": "",
                                                  "lo": 0.63, "hi": 0.63, "pct": False}],
                 "months_tested": list(range(1, 13)), "skill_months": [6, 7, 8, 9, 10],
                 "conditions": [{"tag": "dry_season", "sign": "+"}, {"tag": "wet_season", "sign": "-"}]}


def test_standard_allows_unstated_leads_and_months():
    s = psa.standard(finding(lead_unit="", lead_from="", lead_to="", skill_to="", months_tested="", skill_months=""))
    assert s["lead"] == {"unit": "", "from": None, "to": None, "skill_to": None}
    assert s["months_tested"] == [] and s["skill_months"] == []


@pytest.mark.parametrize("bad, msg", [
    ({"var_std": "temperature"}, "var_std"),
    ({"score_type": "vibes"}, "score_type"),
    ({"score_type": ""}, "score_type"),
    ({"baseline": "gut feeling"}, "baseline"),
    ({"verdict": "skilful"}, "verdict"),                         # needs baseline none
    ({"baseline": "none", "verdict": "better"}, "verdict"),      # better than nothing is not a verdict
    ({"lead_unit": "year"}, "lead_unit"),
    ({"lead_unit": ""}, "without lead_unit"),
    ({"lead_from": "4", "lead_to": "2", "skill_to": ""}, "before lead_from"),
    ({"skill_to": "9"}, "outside the leads"),
    ({"months_tested": "6-9", "skill_months": "1-3"}, "outside months_tested"),
])
def test_standard_rejects(bad, msg):
    with pytest.raises(ValueError, match=msg):
        psa.standard(finding(**bad))


def test_load_findings_stops_on_bad_standard_field(tmp_path):
    with pytest.raises(SystemExit, match="T01-F1: standard field: baseline"):
        psa.load_findings(write_csv(tmp_path / "f.csv", [finding(baseline="nope")]), set(TABLE))


def test_main_writes_standard_fields_to_atlas_and_csv(tmp_path):
    doc = psa.main(write_csv(tmp_path / "f.csv", [finding()]), tmp_path / "out")
    assert doc["findings"][0]["std"]["skill_months"] == [6, 7, 8, 9, 10]
    with (tmp_path / "out" / "findings.csv").open(encoding="utf-8") as fh:
        got = next(csv.DictReader(fh))
    assert got["baseline"] == "climatology" and got["skill_months"] == "6-10"


# ---------- own standard scores ----------

@pytest.mark.parametrize("v, lo, hi, want", [(0.2, 0.05, 0.3, "clear"), (0.2, -0.01, 0.3, "weak"), (0.2, 0.0, 0.3, "weak"),
                                             (0.0, -0.1, 0.1, "none"), (-0.1, -0.2, 0.0, "none"),
                                             (-0.1, -0.2, -0.01, "worse"), (-0.1, -0.2, None, "none"),
                                             (None, None, None, "na")])
def test_cell_class(v, lo, hi, want):
    assert psa.cell_class(v, lo, hi) == want


SKILL_COLS = ["variable", "start_month", "lead", "boxes", "years", "rpss", "rpss_lo", "rpss_hi", "hit_rate",
              "corr_mean", "corr_pos_boxes", "bias_pct"]


def skill_csv(path, variables=("rain",), drop=0):
    rows = []
    for var in variables:
        for m in range(1, 13):
            for lead in range(1, 7):
                rpss = 0.3 if lead == 1 else (0.05 if lead == 2 else -0.05)
                lo = 0.1 if lead == 1 else -0.05
                rows.append([var, m, lead, 16, 24, rpss, lo, rpss + 0.1, 0.5, 0.4, 1.0, -5.0])
    rows = rows[:len(rows) - drop]
    with path.open("w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(SKILL_COLS)
        w.writerows(rows)
    return path


def test_own_seas5_copies_cells_and_classes(tmp_path):
    (o,) = psa.own_seas5(skill_csv(tmp_path / "s.csv"))
    assert o["id"] == "seas5-rain" and o["region_id"] == "ID-JAW" and o["groups"] == ["seasonal"]
    assert o["score"] == "RPSS" and o["baseline"] == "climatology"
    assert len(o["cells"]) == 72
    c = o["cells"]["7-1"]
    assert (c["v"], c["lo"], c["n"], c["cls"]) == (0.3, 0.1, 24, "clear")
    assert o["cells"]["7-2"]["cls"] == "weak" and o["cells"]["7-3"]["cls"] == "none"
    assert c["more"] == {"hit_rate": 0.5, "corr": 0.4, "bias_pct": -5.0}
    assert o["id_text"]["variable"] == "Curah hujan bulanan"


def test_own_seas5_one_grid_per_variable(tmp_path):
    out = psa.own_seas5(skill_csv(tmp_path / "s.csv", ("rain", "pme", "rad")))
    assert [o["id"] for o in out] == ["seas5-rain", "seas5-pme", "seas5-rad"]
    assert [o["var_std"] for o in out] == ["rain_month", "water_balance", "solar_radiation"]
    assert "reanalysis" in " ".join(out[2]["caveats"])


def test_own_seas5_stops_on_incomplete_or_foreign_table(tmp_path):
    with pytest.raises(SystemExit, match="not 72"):
        psa.own_seas5(skill_csv(tmp_path / "s.csv", drop=1))
    bad = tmp_path / "b.csv"
    bad.write_text("variable,lead\nrain,1\n", "utf-8")
    with pytest.raises(SystemExit, match="not a seasonal_skill.py table"):
        psa.own_seas5(bad)


def test_own_aifs_from_the_published_analysis():
    src = psa.SITE / "analysis" / "zom-central-java-aifs" / "zom-eval.json"
    d = json.loads(src.read_text("utf-8"))
    (o,) = psa.own_aifs(src)
    assert o["score"] == "MAESS" and o["groups"] == ["short"]
    assert len(o["cells"]) == len(d["skill"]["lead"]) + 2
    v, lo, hi = d["skill"]["MAESS"][0]
    assert (o["cells"]["all-0"]["v"], o["cells"]["all-0"]["lo"], o["cells"]["all-0"]["hi"]) == (v, lo, hi)
    lead = d["season"]["lead"]
    assert o["cells"][f"wet-{lead}"]["v"] == d["season"]["wet"]["MAESS"][0]
    assert o["cells"][f"wet-{lead}"]["cls"] == psa.cell_class(*d["season"]["wet"]["MAESS"])


def test_main_adds_own_layer(tmp_path):
    aifs = psa.SITE / "analysis" / "zom-central-java-aifs" / "zom-eval.json"
    doc = psa.main(write_csv(tmp_path / "f.csv", [finding()]), tmp_path / "out", None,
                   skill_csv(tmp_path / "s.csv"), aifs)
    assert [o["id"] for o in doc["own"]] == ["seas5-rain", "aifs-rain"]
    assert doc["inputs"]["seas5_sha256"] and doc["inputs"]["aifs_sha256"]
    assert psa.main(write_csv(tmp_path / "f.csv", [finding()]), tmp_path / "out2")["own"] == []


# ---------- named scores and reported values ----------

TEXT = "FBI 1.44-2.11; TS 0.34-0.43; MAE 25% lower; correlation about 0.77; bias -0.7 to -1.2 mm/day"


@pytest.mark.parametrize("spec, want", [
    ("fbi@days 1-3=1.44..2.11", {"metric": "fbi", "ctx": "days 1-3", "lo": 1.44, "hi": 2.11, "op": "", "pct": False}),
    ("maess=25%", {"metric": "maess", "ctx": "", "lo": 25.0, "hi": 25.0, "op": "", "pct": True}),
    ("corr@after=~0.77", {"metric": "corr", "ctx": "after", "lo": 0.77, "hi": 0.77, "op": "~", "pct": False}),
    ("bias=-0.7..-1.2", {"metric": "bias", "ctx": "", "lo": -1.2, "hi": -0.7, "op": "", "pct": False}),
    ("csi=<=0.43", {"metric": "csi", "ctx": "", "lo": 0.43, "hi": 0.43, "op": "<=", "pct": False}),
])
def test_parse_values(spec, want):
    (v,) = psa.parse_values(spec, ["fbi", "maess", "corr", "bias", "csi"], TEXT)
    assert {k: v[k] for k in want} == want


def test_parse_values_several_and_empty():
    assert len(psa.parse_values("fbi=1.44; csi=0.34..0.43", ["fbi", "csi"], TEXT)) == 2
    assert psa.parse_values("", ["fbi"], TEXT) == []


@pytest.mark.parametrize("spec, msg", [
    ("fbi=1.45", "not in the row"),                    # a number the row never states
    ("csi=0.34..0.44", "not in the row"),
    ("pod=0.34", "not in metrics_std"),
    ("fbi=high", "not a number"),
    ("fbi 1.44", "code@context=value"),
])
def test_parse_values_rejects(spec, msg):
    with pytest.raises(ValueError, match=msg):
        psa.parse_values(spec, ["fbi", "csi"], TEXT)


def test_standard_rejects_unknown_or_missing_metric():
    with pytest.raises(ValueError, match="metrics_std"):
        psa.standard(finding(metrics_std="nse"))
    with pytest.raises(ValueError, match="metrics_std"):
        psa.standard(finding(metrics_std="", values_std=""))


def test_values_are_checked_against_value_and_finding_text():
    psa.standard(finding(value="", finding="Correlation 0.63 at lead 1."))          # number only in the finding
    with pytest.raises(ValueError, match="not in the row"):
        psa.standard(finding(value="", finding="Correlation was good."))


def test_metrics_vocabulary_is_grouped():
    fams = {f for f, _ in psa.METRICS.values()}
    assert fams == {"correlation", "error", "error_skill", "probabilistic", "categorical", "spatial", "other"}
    assert psa.METRICS["bs"] == ("probabilistic", False) and psa.METRICS["bss"] == ("probabilistic", True)
    assert psa.METRICS["rmse"][1] is False                 # error in the variable's units has no common axis


# ---------- studies cited ----------

def test_study_list_numbers_by_author_and_links_findings(tmp_path):
    rows = [finding("T02-F1", authors="Zulu, A.", title="Second"), finding("T01-F1", authors="Alpha, B."),
            finding("T02-F2", authors="Zulu, A.", title="Second", region_id="MC", read_from="abstract")]
    doc = psa.main(write_csv(tmp_path / "f.csv", rows), tmp_path / "out")
    st = doc["studies"]
    assert [(s["n"], s["study_id"]) for s in st] == [(1, "T01"), (2, "T02")]
    assert st[1]["findings"] == ["T02-F1", "T02-F2"] and st[1]["regions"] == ["ID-JAW", "MC"]
    assert st[1]["read_from"] == ["full text", "abstract"]
    assert {f["finding_id"]: f["ref"] for f in doc["findings"]} == {"T02-F1": 2, "T01-F1": 1, "T02-F2": 2}
    assert doc["metrics"]["corr"] == {"family": "correlation", "unit": True}


def test_study_list_stops_when_rows_of_one_study_disagree(tmp_path):
    rows = [finding("T01-F1"), finding("T01-F2", doi="10.1/other")]
    with pytest.raises(SystemExit, match="doi differs"):
        psa.main(write_csv(tmp_path / "f.csv", rows), tmp_path / "out")


# ---------- conditions and region nesting ----------

@pytest.mark.parametrize("bad", ["dry_season", "+monsoon_magic", "*heavy_rain", "+"])
def test_conditions_rejected(bad):
    with pytest.raises(ValueError, match="condition"):
        psa.standard(finding(conditions=bad))


def test_conditions_optional():
    assert psa.standard(finding(conditions=""))["conditions"] == []


def test_parents_cover_every_region_and_reach_global():
    assert set(psa.PARENTS) == set(TABLE)
    psa.check_parents(set(TABLE))
    for rid in TABLE:                       # every chain ends at GLOBAL
        seen, todo = set(), [rid]
        while todo:
            q = todo.pop()
            seen.add(q)
            todo += [x for x in psa.PARENTS[q] if x not in seen]
        assert "GLOBAL" in seen, rid


def test_java_sees_indonesia_station_sets_and_southern_box():
    def ancestors(rid):
        out, todo = set(), list(psa.PARENTS[rid])
        while todo:
            q = todo.pop()
            if q not in out:
                out.add(q)
                todo += psa.PARENTS[q]
        return out
    a = ancestors("ID-JI")
    assert {"ID-JAW", "ID", "ID-BMKG120", "ID-RAINTYPE", "MC-S", "MC", "TROP", "GLOBAL"} <= a
    assert "ID-SUM" not in a and "VN" not in a


@pytest.mark.parametrize("parents, msg", [
    ({"A": ["B"], "B": ["A"], "GLOBAL": []}, "own ancestor"),
    ({"A": ["X"], "GLOBAL": []}, "unknown parent"),
    ({"A": [], "GLOBAL": []}, "no parent"),
    ({"A": ["GLOBAL"]}, "PARENTS and regions differ"),
])
def test_check_parents_rejects(parents, msg):
    rids = {"A", "B", "GLOBAL"} & set(parents) | ({"GLOBAL"} if msg.startswith("PARENTS") else set())
    with pytest.raises(SystemExit, match=msg):
        psa.check_parents(rids, parents)


def test_main_writes_parents_and_conditions(tmp_path):
    doc = psa.main(write_csv(tmp_path / "f.csv", [finding()]), tmp_path / "out")
    assert doc["regions"]["ID-JI"]["parents"] == ["ID-JAW"]
    assert doc["findings"][0]["std"]["conditions"][0] == {"tag": "dry_season", "sign": "+"}


def test_own_grids_name_their_variable_and_aifs_seasons():
    aifs = psa.SITE / "analysis" / "zom-central-java-aifs" / "zom-eval.json"
    (o,) = psa.own_aifs(aifs)
    assert o["var_std"] == "rain_10day"
    lead = json.loads(aifs.read_text("utf-8"))["season"]["lead"]
    want = [{"tag": k + "_season", "sign": "+" if o["cells"][f"{k}-{lead}"]["cls"] == "clear" else "-"} for k in ("dry", "wet")]
    assert o["conditions"] == want
    for oo in [o]:
        assert oo["var_std"] in psa.VAR_STD


# ---------- executive summary ----------

def std_of(baseline, verdict):
    return psa.standard(finding(baseline=baseline, verdict=verdict))


@pytest.mark.parametrize("baseline, verdict, want", [
    ("climatology", "better", "pos"), ("persistence", "worse", "neg"), ("climatology", "similar", "lim"),
    ("climatology", "mixed", "lim"), ("none", "skilful", "pos"), ("none", "limited", "lim"),
    ("none", "not_skilful", "neg"), ("none", "unclear", None),
    ("other_models", "better", None), ("uncorrected_model", "better", None), ("other_method", "worse", None),
])
def test_signal(baseline, verdict, want):
    assert psa.signal(std_of(baseline, verdict)) == want


@pytest.mark.parametrize("signals, n, want", [
    ([], 0, "none"), ([None, None], 2, "compare"), (["pos", None], 2, "useful"), (["pos", "lim"], 2, "useful"),
    (["pos", "neg"], 2, "limited"), (["lim"], 1, "limited"), (["neg", "lim"], 2, "limited"), (["neg"], 1, "not_useful"),
])
def test_cell_verdict(signals, n, want):
    assert psa.cell_verdict(signals, n) == want


def item(study, year=2022, peer=True, obs=True):
    return {"study": study, "year": year, "peer": peer, "obs": obs}


@pytest.mark.parametrize("items, grade", [
    ([item("a"), item("b"), item("c", obs=False)], "strong"),
    ([item("a"), item("b", obs=False), item("c", obs=False)], "moderate"),     # only one against observations
    ([item("a", year=2019), item("b", year=2018), item("c", year=2017)], "moderate"),   # nothing from 2020 on
    ([item("a"), item("b", peer=False), item("c", peer=False)], "moderate"),
    ([item("a")], "moderate"),
    ([item("a", year=2016)], "weak"),
    ([item("a", peer=False)], "weak"),
    ([item("a", obs=False), item("b", obs=False)], "weak"),
    ([], "none"),
])
def test_evidence_grade(items, grade):
    assert psa.evidence_grade(items)["grade"] == grade


def test_evidence_grade_counts_studies_not_findings():
    e = psa.evidence_grade([item("a"), item("a"), item("a"), item("b", obs=False)])
    assert (e["studies"], e["peer"], e["obs"], e["newest"]) == (2, 2, 1, 2022)


def test_own_signal(tmp_path):
    (o,) = psa.own_seas5(skill_csv(tmp_path / "s.csv"))          # lead 1 clear everywhere
    assert psa.own_signal(o) == "pos"
    for c in o["cells"].values():
        c["cls"] = "none"
    assert psa.own_signal(o) == "lim"                 # not shown better or worse
    for rk in o["rows"]["keys"]:
        o["cells"][f"{rk}-1"]["cls"] = "worse"
    assert psa.own_signal(o) == "neg"                 # every row worse at the first lead
    o["cells"]["5-1"]["cls"] = "none"
    assert psa.own_signal(o) == "lim"                 # one row not shown either way
    o["cells"]["5-1"]["cls"] = "worse"
    o["cells"]["3-2"]["cls"] = "clear"
    assert psa.own_signal(o) == "lim"                 # better at a later lead


def test_descendants_and_ancestors():
    assert psa.descendants("ID-JAW") == {"ID-JAW", "ID-JI"}
    assert {"ID-SUM-C", "ID-SUM-S"} <= psa.descendants("ID-SUM")
    assert "ID-BMKG120" in psa.ancestors("ID-SUM") and "TROP" in psa.ancestors("ID-SUM")


def test_summary_uses_region_and_wider_not_parts_or_global(tmp_path):
    rows = [finding("T01-F1", region_id="ID-JAW"),                              # on Java: counts for Java
            finding("T02-F1", region_id="ID-JI", baseline="climatology", verdict="worse"),   # part of Java only
            finding("T03-F1", region_id="ID", baseline="none", verdict="limited", skill_to=""),  # wider: counts
            finding("T04-F1", region_id="GLOBAL", baseline="climatology", verdict="worse")]   # left out
    doc = psa.main(write_csv(tmp_path / "f.csv", rows), tmp_path / "out")
    c = doc["summary"]["cells"]["ID-JAW|seasonal"]
    assert c["n_findings"] == 2 and c["n_parts"] == 1
    assert c["verdict"] == "useful"                   # pos + lim, the worse result sits on a part and on global
    assert c["scope"] == {"local": 1, "wider": 1}
    assert c["best"]["finding_id"] == "T01-F1"
    assert doc["summary"]["cells"]["ID-JAW|short"]["verdict"] == "none"
    assert doc["summary"]["cells"]["ID|seasonal"]["verdict"] == "limited"   # only the national finding
    assert set(doc["summary"]["rows"]) == set(psa.SUMMARY_ROWS)


def test_summary_leaves_out_non_rain_and_prefers_own_grid(tmp_path):
    aifs = psa.SITE / "analysis" / "zom-central-java-aifs" / "zom-eval.json"
    rows = [finding(var_std="solar_radiation", region_id="ID-JAW")]
    doc = psa.main(write_csv(tmp_path / "f.csv", rows), tmp_path / "out", None,
                   skill_csv(tmp_path / "s.csv", ("rain", "rad")), aifs)
    c = doc["summary"]["cells"]["ID-JAW|seasonal"]
    assert c["n_findings"] == 0 and c["n_own"] == 1    # radiation finding and grid left out
    assert c["best"]["kind"] == "own" and c["best"]["id"] == "seas5-rain"
    assert c["best"]["rows"] == list(range(1, 13)) and c["best"]["lead"] == 1
    assert doc["summary"]["cells"]["ID-JAW|short"]["best"]["id"] == "aifs-rain"


def test_ref_type_rejected():
    with pytest.raises(ValueError, match="ref_type"):
        psa.standard(finding(ref_type="vibes"))


# ---------- Southeast Asia and India ----------

COUNTRIES = json.loads(psa.COUNTRIES.read_text("utf-8"))


def test_box_share_on_a_square():
    sq = [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]]
    assert psa.box_share(sq, [0, 0, 10, 10], (0, 0, 10, 5), step=0.5) == pytest.approx(0.5, abs=0.06)
    assert psa.box_share(sq, [0, 0, 10, 10], (20, 20, 30, 30), step=1) == 0.0


def test_extra_countries_take_boxes_by_land_share():
    regs, parents = psa.extra_regions(COUNTRIES)
    assert set(regs) == set(psa.EXTRA_COUNTRIES)
    assert parents["C-MYS"] == ["MC", "MC-LOOSE"] and parents["C-TLS"] == ["MC", "MC-LOOSE", "MC-S"]
    assert parents["C-MMR"] == ["TROP"]                     # about a third inside the box
    assert regs["C-MMR"]["box_share"]["MC"] < 0.5 <= regs["C-LAO"]["box_share"]["MC"]
    assert regs["C-PHL"]["label_id"] == "Filipina" and regs["C-PHL"]["extra"] and regs["C-PHL"]["shape"]


def test_hand_set_parents_agree_with_box_share():
    by = {c["a"]: c for c in COUNTRIES}
    vn = by["VNM"]
    assert psa.box_share(vn["p"], vn["b"], psa.BOXES["MC"]) >= psa.BOX_SHARE_MIN   # Vietnam under MC
    ind = by["IND"]
    assert psa.box_share(ind["p"], ind["b"], psa.BOXES["MC"]) < 0.01      # only the Andaman Islands
    assert psa.PARENTS["VN"][0] == "MC" and "MC" not in psa.PARENTS["IN"]


def test_summary_groups_cover_rows_in_order():
    assert [g for g, _ in psa.SUMMARY_GROUPS] == ["indonesia", "southeast_asia", "south_asia"]
    assert psa.SUMMARY_ROWS[:7] == psa.SUMMARY_GROUPS[0][1] and psa.SUMMARY_ROWS[-1] == "IN"


def test_wider_area_evidence_cannot_make_a_country_useful(tmp_path):
    rows = [finding("T01-F1", region_id="MC", timescale="subseasonal", baseline="climatology", verdict="better",
                    lead_unit="week", lead_from="1", lead_to="4", skill_to="2")]
    doc = psa.main(write_csv(tmp_path / "f.csv", rows), tmp_path / "out")
    c = doc["summary"]["cells"]["C-MYS|subseasonal"]
    assert c["verdict"] == "limited" and not c["local_pos"] and c["scope"] == {"local": 0, "wider": 1}
    assert doc["summary"]["cells"]["C-MMR|subseasonal"]["verdict"] == "none"     # Myanmar is not in the box
    assert doc["summary"]["groups"][1]["key"] == "southeast_asia"


def test_local_positive_makes_useful(tmp_path):
    rows = [finding("T01-F1", region_id="VN", timescale="subseasonal", baseline="climatology", verdict="better",
                    lead_unit="week", lead_from="1", lead_to="4", skill_to="2")]
    doc = psa.main(write_csv(tmp_path / "f.csv", rows), tmp_path / "out")
    assert doc["summary"]["cells"]["VN|subseasonal"]["verdict"] == "useful"


def test_cell_verdict_local_flag():
    assert psa.cell_verdict(["pos"], 1, local_pos=False) == "limited"
    assert psa.cell_verdict(["pos"], 1, local_pos=True) == "useful"


# ---------- own benchmark (forecast_bench.py / bench_run.py) ----------

def bench_dir(path, products=("ifs", "aifs", "gfs"), clear=("aifs",)):
    """A made-up runs/bench/<n>/ folder: MAESS, ACC and bias per product, season and lead."""
    path.mkdir()
    man = {"benchmark": "9", "method_version": "1.0.0", "leads_days": [0, 1], "period": ["2025-03-01", "2026-10-21"],
           "n_dekads": 60, "bootstrap": {"block": 3, "n": 2000}, "regions": {"ID-JAW": {"cells": 228}},
           "products": {p: {} for p in products}}
    (path / "manifest.json").write_text(json.dumps(man), "utf-8")
    cols = ["product", "region_id", "area_kind", "window", "accumulation", "row_kind", "row_key", "lead",
            "lead_unit", "score", "value", "lo", "hi", "n", "flag"]
    rows = []
    for p in products:
        for rk, n in (("all", 60), ("DJF", 9)):
            for ld in (0, 1):
                if rk == "DJF" and ld == 1:
                    continue                                     # skipped like a short season
                lo = 0.05 if p in clear and rk == "all" else -0.2
                hi = -0.05 if rk == "DJF" else 0.3                     # DJF worse than climatology
                for kind, window, v in (("cell_mean", "common", 0.15), ("region_mean", "common", 0.9),
                                        ("cell_mean", "own", 0.8)):
                    flag = "small_n" if n < 30 else ""
                    rows.append([p, "ID-JAW", kind, window, "dekad", "season", rk, ld, "day", "MAESS", v, lo, hi, n, flag])
                    rows.append([p, "ID-JAW", kind, window, "dekad", "season", rk, ld, "day", "ACC", 0.5, 0.3, 0.6, n, flag])
                    rows.append([p, "ID-JAW", kind, window, "dekad", "season", rk, ld, "day", "bias", -1.5, -3, 0, n, flag])
    with (path / "scores.csv").open("w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(cols)
        w.writerows(rows)
    return path


def test_own_bench_takes_cell_mean_common_window(tmp_path):
    out = psa.own_bench(bench_dir(tmp_path / "b"))
    assert [o["id"] for o in out] == ["bench-ifs", "bench-aifs", "bench-gfs"]
    o = out[1]
    assert o["region_id"] == "ID-JAW" and o["score"] == "MAESS" and o["groups"] == ["short"]
    assert o["rows"] == {"kind": "season", "keys": ["all", "DJF"]} and o["cols"]["keys"] == [0, 1]
    assert set(o["cells"]) == {"all-0", "all-1", "DJF-0"}              # the skipped cell stays empty
    c = o["cells"]["all-0"]
    assert (c["v"], c["lo"], c["hi"], c["n"], c["cls"]) == (0.15, 0.05, 0.3, 60, "clear")   # not region_mean or own
    assert c["more"] == {"acc": 0.5, "bias_mm": -1.5}
    assert out[0]["cells"]["all-0"]["cls"] == "weak" and out[0]["cells"]["DJF-0"]["cls"] == "worse"
    assert "228 cells" in o["area"] and "under 30" in o["caveats"][0]


def test_own_bench_signals_and_summary(tmp_path):
    b = bench_dir(tmp_path / "b")
    sig = {o["id"]: psa.own_signal(o) for o in psa.own_bench(b)}
    assert sig == {"bench-ifs": "lim", "bench-aifs": "pos", "bench-gfs": "lim"}   # DJF worse, "all" not shown
    doc = psa.main(write_csv(tmp_path / "f.csv", [finding()]), tmp_path / "out", None, None, None, b)
    assert [o["id"] for o in doc["own"]] == ["bench-ifs", "bench-aifs", "bench-gfs"]
    assert doc["inputs"]["bench_sha256"] == psa.sha(b / "scores.csv")
    c = doc["summary"]["cells"]["ID-JAW|short"]
    assert c["n_own"] == 3 and c["evidence"]["studies"] == 1           # one benchmark is one study
    assert c["verdict"] == "useful"                                   # a positive and two limited grids
    assert c["signals"]["neg"] == 0
    assert c["best"]["id"] == "bench-aifs"


def test_own_bench_stops_on_foreign_table(tmp_path):
    b = bench_dir(tmp_path / "b")
    (b / "scores.csv").write_text("product,lead\nifs,0\n", "utf-8")
    with pytest.raises(SystemExit, match="not a bench_run.py scores table"):
        psa.own_bench(b)


def bench_ens_dir(path, gefs=False):
    """A made-up bench1_run.py folder: ENS CRPSS, BSS, RPSS and spread per season and lead; with gefs, a GEFS
    ensemble (clearly above 0 in all months) and the bias of both ensemble means (benchmark 2)."""
    path.mkdir()
    man = {"benchmark": "2" if gefs else "1", "method_version": "1.1.0", "leads_days": [0, 5], "period": ["2025-03-01", "2026-10-21"],
           "n_dekads": 60, "bootstrap": {"block": 3, "n": 2000}, "regions": {"ID-JAW": {"cells": 228}},
           "products": {"ens": {"members": 50}, "ifs": {}}}
    if gefs:
        man["products"].update(gefs={"members": 31}, gefs_mean={}, ens_mean={})
    (path / "manifest.json").write_text(json.dumps(man), "utf-8")
    cols = ["product", "region_id", "area_kind", "window", "accumulation", "row_kind", "row_key", "lead", "lead_unit",
            "score", "value", "lo", "hi", "n", "events", "flag"]
    rows = []
    for prod in ("ens", "ifs") + (("gefs",) if gefs else ()):
        for rk, n in (("all", 60), ("DJF", 9)):
            for ld in (0, 5):
                flag = "small_n" if n < 30 else ""
                lo, hi = (-0.3, -0.1) if rk == "DJF" else (0.02, 0.24) if prod == "gefs" else (-0.1, 0.1)
                for kind, window, v in (("cell_mean", "common", -0.01), ("region_mean", "common", 0.2),
                                        ("cell_mean", "own", 0.5)):
                    for sc, val in (("CRPSS", v), ("BSS_50mm", 0.08), ("RPSS", 0.06), ("spread_ratio", 0.5)):
                        rows.append([prod, "ID-JAW", kind, window, "dekad", "season", rk, ld, "day", sc,
                                     val if sc != "CRPSS" or rk == "all" else -0.2, lo, hi, n, "", flag])
    if gefs:
        for prod, bias in (("ens_mean", -21.3), ("gefs_mean", -1.7)):
            for ld in (0, 5):
                rows.append([prod, "ID-JAW", "cell_mean", "common", "dekad", "season", "all", ld, "day", "bias_pct",
                             bias, bias - 8, bias + 8, 60, "", ""])
    with (path / "scores.csv").open("w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(cols)
        w.writerows(rows)
    return path


def test_own_bench_ens_takes_ens_cell_mean_common(tmp_path):
    (o,) = psa.own_bench_ens(bench_ens_dir(tmp_path / "e"))
    assert o["id"] == "bench-ens" and o["score"] == "CRPSS" and "50 members" in o["product"]
    assert o["rows"]["keys"] == ["all", "DJF"] and o["cols"]["keys"] == [0, 5]
    c = o["cells"]["all-0"]
    assert (c["v"], c["cls"]) == (-0.01, "none")                       # not region_mean, own or ifs
    assert c["more"] == {"bss50": 0.08, "rpss": 0.06, "spread": 0.5}
    assert o["cells"]["DJF-0"]["cls"] == "worse"
    assert psa.own_signal(o) == "lim"                                  # one row not shown either way


def test_main_adds_ens_grid_as_part_of_the_benchmark_study(tmp_path):
    b, e = bench_dir(tmp_path / "b"), bench_ens_dir(tmp_path / "e")
    doc = psa.main(write_csv(tmp_path / "f.csv", [finding()]), tmp_path / "out", None, None, None, b, e)
    assert [o["id"] for o in doc["own"]][-1] == "bench-ens"
    assert doc["inputs"]["bench_ens_sha256"] == psa.sha(e / "scores.csv")
    c = doc["summary"]["cells"]["ID-JAW|short"]
    assert c["n_own"] == 4 and c["evidence"]["studies"] == 1          # still one benchmark study
    assert c["verdict"] == "useful"


def test_own_bench_ens_benchmark_1_folder_has_no_gefs_wording(tmp_path):
    (o,) = psa.own_bench_ens(bench_ens_dir(tmp_path / "e"))
    text = " ".join(o["caveats"] + o["id_text"]["caveats"])
    assert "GEFS" not in text and "0.50 times the error" in text and "0,50 kali" in text


def test_own_bench_ens_adds_a_gefs_grid_from_benchmark_2(tmp_path):
    e, g = psa.own_bench_ens(bench_ens_dir(tmp_path / "e", gefs=True))
    assert (e["id"], g["id"]) == ("bench-ens", "bench-gefs")
    assert "31 members" in g["product"] and "31 anggota" in g["id_text"]["product"]
    assert g["cells"]["all-0"]["cls"] == "clear" and psa.own_signal(g) == "pos"
    assert any("-21 %" in c for c in e["caveats"]) and any("-2 %" in c for c in g["caveats"])
    assert any("GEFS" in c for c in e["caveats"]) and any("IFS ENS" in c for c in g["caveats"])
    assert len(g["caveats"]) == len(g["id_text"]["caveats"])


def test_main_own_with_benchmark_2_ends_with_ens_then_gefs(tmp_path):
    doc = psa.main_own(tmp_path, None, None, bench_dir(tmp_path / "b"), bench_ens_dir(tmp_path / "e", gefs=True))
    assert [o["id"] for o in doc["own"]][-2:] == ["bench-ens", "bench-gefs"]


def test_own_bench_ens_stops_on_benchmark_0_folder(tmp_path):
    with pytest.raises(SystemExit, match="not a bench1_run.py scores table"):
        psa.own_bench_ens(bench_dir(tmp_path / "b"))


# ---------- own scores only (the public page until the findings are checked) ----------

def test_main_own_writes_no_literature(tmp_path):
    out = tmp_path / "out"
    out.mkdir()
    (out / "findings.csv").write_text("old", "utf-8")
    doc = psa.main_own(out, None, None, bench_dir(tmp_path / "b"), bench_ens_dir(tmp_path / "e"))
    assert doc["mode"] == "own_only" and doc["findings"] == [] and doc["studies"] == [] and doc["regions"] == {}
    assert "summary" not in doc and [o["id"] for o in doc["own"]][-1] == "bench-ens"
    assert not (out / "findings.csv").exists()
    on_disk = json.loads((out / "atlas.json").read_text("utf-8"))
    assert on_disk["counts"] == {"findings": 0, "studies": 0, "own": 4}
    with pytest.raises(SystemExit, match="needs at least one"):
        psa.main_own(out)


def test_main_refuses_unchecked_findings_in_the_site_folder(tmp_path, monkeypatch):
    site = tmp_path / "site"
    monkeypatch.setattr(psa, "OUT", site)
    f = write_csv(tmp_path / "f.csv", [finding()])
    with pytest.raises(SystemExit, match="not checked by a person"):
        psa.main(f, site)
    assert not (site / "atlas.json").exists()
    psa.main(f, site, preview=True)                                      # a deliberate local look
    assert (site / "atlas.json").exists()
    psa.main(write_csv(tmp_path / "g.csv", [finding(checked="yes")]), site)   # all checked: allowed
