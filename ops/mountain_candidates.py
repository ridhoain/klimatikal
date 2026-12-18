#!/usr/bin/env python3
"""Candidate mountains for the Mountain hiking preset, from open data: Wikidata (CC0) and OpenStreetMap (ODbL).

    python3 ops/mountain_candidates.py                 # fetch both, write ops/mountain-candidates.json
    python3 ops/mountain_candidates.py --no-osm        # Wikidata only (the Overpass servers are often down)
    python3 ops/mountain_candidates.py --osm-file osm.json --wikidata-file wd.json    # from saved answers

What it does:
  1. Wikidata: every item that is a mountain or volcano (or a subclass) in Indonesia, with coordinates and an
     elevation of at least MIN_ELEV metres (SPARQL query below).
  2. OpenStreetMap: named natural=peak / natural=volcano nodes with an `ele` tag inside Indonesia's bounding box,
     through the Overpass API (the public servers are tried in turn; if none answers, the run goes on without it
     and says so).
  3. Merge: points of the two sources that are the same mountain (same name, or within MERGE_KM) become one
     candidate with both sources listed; the elevation is the Wikidata one when there is one.
  4. Drop what is already in web/hiking/mountains.json (same name, within EXISTING_KM of a listed summit, or within 15 km
     and 30 m of height of one: Puncak Jaya is listed as Carstensz), mountain
     ranges ("Pegunungan", "Range"), and anything below MIN_ELEV.

It writes ops/mountain-candidates.json for a person to review. It does NOT change web/hiking/mountains.json: a
mountain only joins the preset when it is copied across, with its region checked. `tz` is a guess from the longitude
(WIB / WITA / WIT) and `region` is whatever Wikidata names (often a district, or empty). Wikidata and OSM are
volunteer-made: heights and positions are not checked against a survey, and some items are the wrong mountain or a
duplicate. The file keeps `sources` (Wikidata Q-ids, OSM node ids) so every line can be traced.

Licences: Wikidata is CC0. OpenStreetMap data is ODbL: if candidates from it are added to the site, the credit
"© OpenStreetMap contributors" must be shown (the map already credits it for the place names).
"""
from __future__ import annotations

import argparse
import json
import math
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MIN_ELEV = 1000          # metres: below this a mountain is not what the preset is about
MERGE_KM = 3.0           # two source points this close are one mountain
EXISTING_KM = 6.0        # a candidate this close to a listed summit is that mountain
USER_AGENT = "open-data-mountain-list/1.0"

SPARQL = """
SELECT ?item ?itemLabel ?lat ?lon ?ele ?admLabel WHERE {
  VALUES ?cls { wd:Q8072 wd:Q8502 }          # volcano, mountain
  ?item wdt:P31/wdt:P279* ?cls .
  ?item wdt:P17 wd:Q252 .                    # country: Indonesia
  ?item p:P625/psv:P625 [ wikibase:geoLatitude ?lat ; wikibase:geoLongitude ?lon ] .
  ?item wdt:P2044 ?ele .
  FILTER(?ele >= %d)
  OPTIONAL { ?item wdt:P131 ?adm . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "id,en". }
}
""" % MIN_ELEV

OVERPASS = """[out:json][timeout:120];
node["natural"~"^(peak|volcano)$"]["name"]["ele"](-11.5,94.5,6.5,141.5);
out;"""
OVERPASS_SERVERS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter",
                    "https://overpass.private.coffee/api/interpreter"]


def km(a, b):
    return math.hypot((a["lat"] - b["lat"]) * 111.0, (a["lon"] - b["lon"]) * 111.0 * math.cos(math.radians(a["lat"])))


def norm(name: str) -> str:
    """A name reduced for comparison: 'Gunung Semeru', 'Mount Semeru' and 'Semeru' are the same."""
    n = re.sub(r"[^a-z0-9 ]", " ", name.lower())
    n = re.sub(r"\b(gunung|gn|mount|mt|mountain|puncak|bukit|volcano|g)\b", " ", n)
    return re.sub(r"\s+", " ", n).strip()


def is_range(name: str) -> bool:
    return bool(re.search(r"\b(pegunungan|range|mountains|kompleks|complex)\b", name.lower()))


def tz_for(lon: float) -> str:
    return "Asia/Jakarta" if lon < 109 else "Asia/Makassar" if lon < 127 else "Asia/Jayapura"


def get(url, data=None, timeout=200):
    req = urllib.request.Request(url, data=data, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def wikidata_points(doc):
    items = {}
    for r in doc["results"]["bindings"]:
        q = r["item"]["value"].rsplit("/", 1)[1]
        e = items.setdefault(q, {"name": r["itemLabel"]["value"], "lat": float(r["lat"]["value"]), "lon": float(r["lon"]["value"]),
                                 "ele": 0.0, "adm": set(), "sources": [f"wikidata:{q}"]})
        e["ele"] = max(e["ele"], float(r["ele"]["value"]))
        if "admLabel" in r:
            e["adm"].add(r["admLabel"]["value"])
    # an item without a label comes back named by its own Q-id: keep it only if OSM can name it, i.e. drop the name
    for e in items.values():
        if re.fullmatch(r"Q\d+", e["name"]):
            e["name"] = ""
    return list(items.values())


def osm_points(doc):
    out = []
    for el in doc.get("elements", []):
        t = el.get("tags", {})
        raw = re.sub(r"^(\s*\d{1,3}),(\d{3})\b", r"\1\2", t.get("ele", ""))   # '2,300' is a thousands comma
        m = re.match(r"\s*(\d+(?:[.,]\d+)?)", raw)
        if not m or "name" not in t:
            continue
        ele = float(m.group(1).replace(",", "."))
        if ele < MIN_ELEV or ele > 5000:      # a wrong unit or a typo, not a mountain
            continue
        out.append({"name": t["name"], "lat": el["lat"], "lon": el["lon"], "ele": ele, "adm": set(),
                    "sources": [f"osm:node/{el['id']}"]})
    return out


def merge(points):
    """Points of one or several sources -> one record per mountain. The point with the Wikidata source leads."""
    points = sorted(points, key=lambda p: (not p["sources"][0].startswith("wikidata"), -p["ele"]))
    kept = []
    for p in points:
        for k in kept:
            same = (norm(p["name"]) and norm(p["name"]) == norm(k["name"]) and km(p, k) < 25) or km(p, k) < MERGE_KM
            if same:
                k["sources"] += p["sources"]
                k["adm"] |= p["adm"]
                if not k["name"]:
                    k["name"] = p["name"]
                break
        else:
            kept.append({**p, "sources": list(p["sources"]), "adm": set(p["adm"])})
    return kept


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--no-osm", action="store_true")
    ap.add_argument("--wikidata-file")
    ap.add_argument("--osm-file")
    ap.add_argument("--out", default=str(ROOT / "ops" / "mountain-candidates.json"))
    a = ap.parse_args(argv)

    if a.wikidata_file:
        wd = json.loads(Path(a.wikidata_file).read_text())
    else:
        wd = get("https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": SPARQL}))
    points = wikidata_points(wd)
    print(f"Wikidata: {len(points)} mountains of {MIN_ELEV} m or more with coordinates")

    osm_note = "not used"
    if not a.no_osm:
        doc = None
        if a.osm_file:
            doc = json.loads(Path(a.osm_file).read_text())
        else:
            for url in OVERPASS_SERVERS:
                try:
                    doc = get(url, urllib.parse.urlencode({"data": OVERPASS}).encode(), timeout=180)
                    print(f"OpenStreetMap: answered by {url}")
                    break
                except Exception as err:   # noqa: BLE001 - any failure of a public server just means try the next
                    print(f"OpenStreetMap: {url} failed ({str(err)[:60]})")
        if doc is None:
            osm_note = "no Overpass server answered: run again later"
        else:
            osm = osm_points(doc)
            points += osm
            osm_note = f"{len(osm)} named peaks of {MIN_ELEV} m or more"
        print(f"OpenStreetMap: {osm_note}")

    mine = json.loads((ROOT / "web/hiking/mountains.json").read_text())["mountains"]
    mine_names = {norm(m["name"]) for m in mine} | {norm(m.get("short", "")) for m in mine}
    out, dropped = [], {"listed": 0, "range": 0, "unnamed": 0, "low": 0}
    for c in merge(points):
        if not c["name"]:
            dropped["unnamed"] += 1
        elif is_range(c["name"]):
            dropped["range"] += 1
        elif c["ele"] < MIN_ELEV:
            dropped["low"] += 1
        elif (norm(c["name"]) in mine_names or any(km(c, m) < EXISTING_KM for m in mine)
              or any(km(c, m) < 15 and abs(c["ele"] - m["elev"]) <= 30 for m in mine)):   # same height, close: the same peak under another name
            dropped["listed"] += 1
        else:
            out.append({"name": c["name"], "lat": round(c["lat"], 5), "lon": round(c["lon"], 5), "elev": round(c["ele"]),
                        "region": ", ".join(sorted(c["adm"])), "tz": tz_for(c["lon"]), "sources": c["sources"]})
    out.sort(key=lambda c: -c["elev"])
    doc = {"generated_from": "Wikidata (CC0) and OpenStreetMap (ODbL, © OpenStreetMap contributors)", "min_elev_m": MIN_ELEV,
           "openstreetmap": osm_note, "dropped": dropped,
           "note": "Candidates for review, not yet in the preset. tz is a guess from longitude; region is as Wikidata names it. Not checked against a survey.",
           "candidates": out}
    Path(a.out).write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n", "utf-8")
    print(f"{len(out)} candidates written to {a.out}; dropped {dropped}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
