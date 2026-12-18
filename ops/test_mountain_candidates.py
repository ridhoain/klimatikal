import mountain_candidates as mc


def test_names_are_compared_without_prefixes():
    assert mc.norm("Gunung Semeru") == mc.norm("Mount Semeru") == mc.norm("Semeru") == "semeru"
    assert mc.is_range("Pegunungan Latimojong") and not mc.is_range("Gunung Latimojong")


def test_timezone_guess_from_longitude():
    assert mc.tz_for(106.8) == "Asia/Jakarta" and mc.tz_for(116.4) == "Asia/Makassar" and mc.tz_for(137.1) == "Asia/Jayapura"


def test_osm_points_read_height_and_skip_bad_ones():
    doc = {"elements": [
        {"id": 1, "lat": -7.9, "lon": 110.4, "tags": {"name": "Gunung A", "ele": "2,300 m"}},
        {"id": 2, "lat": -7.9, "lon": 110.5, "tags": {"name": "Gunung B", "ele": "300"}},       # too low
        {"id": 3, "lat": -7.9, "lon": 110.6, "tags": {"name": "Gunung C", "ele": "23000"}},     # a typo
        {"id": 4, "lat": -7.9, "lon": 110.7, "tags": {"ele": "2000"}},                          # no name
    ]}
    pts = mc.osm_points(doc)
    assert [p["name"] for p in pts] == ["Gunung A"] and pts[0]["ele"] == 2300 and pts[0]["sources"] == ["osm:node/1"]


def test_same_mountain_from_two_sources_merges_and_wikidata_leads():
    wd = {"name": "Gunung Foo", "lat": -2.0, "lon": 100.0, "ele": 2500.0, "adm": {"Jambi"}, "sources": ["wikidata:Q1"]}
    osm = {"name": "Mount Foo", "lat": -2.01, "lon": 100.01, "ele": 2490.0, "adm": set(), "sources": ["osm:node/9"]}
    other = {"name": "Gunung Bar", "lat": -3.0, "lon": 101.0, "ele": 2000.0, "adm": set(), "sources": ["osm:node/10"]}
    out = mc.merge([osm, other, wd])
    assert len(out) == 2
    foo = next(m for m in out if "Foo" in m["name"])
    assert foo["ele"] == 2500.0 and foo["sources"] == ["wikidata:Q1", "osm:node/9"]
