"""build_skill_regions: polygons for the forecast skill atlas regions.

Reads cases/data/skill-atlas/regions.csv (one row per region: id, label, kind, definition, source, approximate, note)
and writes cases/data/skill-atlas/regions.geojson next to it. The atlas findings that point at these regions are kept
outside the repo until each row has been checked against its paper.

Inputs (downloaded by hand, not kept in the repo):
  * geoBoundaries gbOpen IDN ADM2 simplified GeoJSON (BPS-Statistics Indonesia, WFP, OCHA ROAP; 2020; CC BY 3.0 IGO):
    the shapes of the kabupaten and kota
  * OCHA COD-AB Indonesia idn_admin2.geojson (CC BY-IGO): only its attributes are read, for the BPS province code
    (adm1_srcid) of each kabupaten and kota
  * web/geo/countries.json in this repo (Natural Earth 1:50m admin-0, public domain, already simplified)

Provinces are made by merging their kabupaten and kota, so every region has the same source and licence as the
Seasonal outlook page (build_regions.py); no share-alike data is used. The 2020 boundaries have 34 provinces; regions
that need a post-2022 Papua province are built from regencies by BPS code instead.

The join is the one build_regions.py uses (names with spaces, punctuation, case and 'kabupaten' removed), but for all
of Indonesia: every shape must match exactly one OCHA row, or the script stops. Lakes ('Danau') are left out: OCHA has
four lake units in four provinces under one name, they are not districts, and leaving them out only leaves holes.
Every region in regions.csv must have an entry in SPEC below, and the other way round. Regions with no fixed area
(TROP, GLOBAL) get a null geometry: they are context, never a region panel.

    python3 -I build_skill_regions.py GB_IDN_ADM2.geojson OCHA_idn_admin2.geojson
"""
from __future__ import annotations

import csv
import hashlib
import json
import re
import sys
from pathlib import Path

from shapely.geometry import Polygon, box, mapping, shape
from shapely.ops import unary_union

VERSION = "build_skill_regions 2"
HERE = Path(__file__).resolve().parent
ATLAS = HERE / "data" / "skill-atlas"
COUNTRIES = HERE.parent / "web" / "geo" / "countries.json"
TOL = 0.01          # simplification in degrees (about 1 km): enough for a region outline on a map
NDIG = 3            # coordinate rounding
MIN_PART = 1e-4     # islets under about 1.2 km2 are dropped (square degrees near the Equator)
MIN_HOLE = 5e-4     # holes under about 6 km2 are slivers between merged kabupaten, not lakes
LEAVE_OUT = ("danau",)   # normalised names of non-district units left out on purpose (lakes)

ADM2 = "geoBoundaries gbOpen IDN ADM2 (BPS, WFP, OCHA ROAP, 2020), CC BY 3.0 IGO; province codes from OCHA COD-AB, CC BY-IGO"
NE = "Natural Earth 1:50m admin-0 (public domain)"

# BPS province codes (2020): Sumatera 11-21, Java 31-36, Bali-Nusa Tenggara 51-53, Kalimantan 61-65,
# Sulawesi 71-76, Maluku 81-82, Papua Barat 91, Papua 94.
SUM = ["11", "12", "13", "14", "15", "16", "17", "18", "19", "21"]
SPEC = {
    "ID": ("country", "IDN"),
    "ID-SUM": ("prov", SUM),
    "ID-JAW": ("prov", ["31", "32", "33", "34", "35", "36"]),
    "ID-JI": ("prov", ["35"]),
    "ID-BNT": ("prov", ["51", "52", "53"]),
    "ID-KAL": ("prov", ["61", "62", "63", "64", "65"]),
    "ID-MLP": ("prov", ["81", "82", "91", "94"]),          # 2020 Papua and Papua Barat cover all six current Papua provinces
    "ID-SUM-C": ("prov", ["14", "13", "15"]),               # Riau, Sumatera Barat, Jambi
    "ID-SUM-S": ("prov", ["16", "17", "18", "19"]),         # Sumatera Selatan, Bengkulu, Lampung, Bangka Belitung
    "ID-KAL-S": ("prov", ["63", "62"]),                     # Kalimantan Selatan, Kalimantan Tengah
    "ID-SUL-S": ("prov", ["73", "74", "76"]),               # Sulawesi Selatan, Sulawesi Tenggara, Sulawesi Barat
    "ID-PAP-S": ("kab", ["9401", "9413", "9414", "9415"]),  # Merauke, Boven Digoel, Mappi, Asmat (Papua Selatan since 2022)
    "ID-BMKG120": ("country", "IDN"),                       # stand-in until the station list is known
    "ID-RAINTYPE": ("country", "IDN"),                      # stand-in until station clusters are known
    "MC": ("box", (90, -10, 150, 20)),
    "MC-S": ("box", (90, -10, 150, 0)),
    "MC-LOOSE": ("box", (90, -10, 150, 20)),
    "EIO": ("box", (60, -10, 90, 10)),
    "VN": ("country", "VNM"),
    "VN-C": ("country_band", ("VNM", 10.5, 20.4)),
    "SG": ("country", "SGP"),                               # stand-in: the SINGV domain is not known yet
    "IN": ("country", "IND"),
    "IN-CMZ": ("box", (75, 15, 90, 25)),
    "SAS": ("country", "IND"),
    "TROP": ("none", None),
    "GLOBAL": ("none", None),
    "EU-LUX": ("country", "LUX"),                           # stand-in: the study area also covers parts of BE, FR, DE
}


def norm(s: str) -> str:
    return re.sub(r"[^a-z]", "", s.lower().replace("kabupaten", "").replace("kab.", ""))


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def join_codes(gb_names: list[str], ocha_rows: list[dict]) -> dict[str, str]:
    """Map each geoBoundaries shape name to its BPS kabupaten code (e.g. '3201'); stop on any mismatch."""
    by_name: dict[str, list[str]] = {}
    for r in ocha_rows:
        k = norm(r["adm2_name"])
        if k not in LEAVE_OUT:
            by_name.setdefault(k, []).append(str(r["adm2_srcid"]).removeprefix("ID"))
    dup = {k: v for k, v in by_name.items() if len(v) > 1}
    if dup:
        raise SystemExit(f"ambiguous names in the OCHA list: {dup}")
    out, used = {}, set()
    for n in gb_names:
        k = norm(n)
        if k in LEAVE_OUT:
            continue
        if k not in by_name:
            raise SystemExit(f"shape {n!r} has no OCHA row")
        if k in used:
            raise SystemExit(f"two shapes match {k!r}")
        used.add(k)
        out[n] = by_name[k][0]
    missing = sorted(set(by_name) - used)
    if missing:
        raise SystemExit(f"OCHA rows with no shape: {missing}")
    return out


def pick(codes: dict[str, str], kind: str, wanted: list[str]) -> list[str]:
    """Shape names for a list of province codes ('prov', 2 digits) or kabupaten codes ('kab', 4 digits)."""
    if kind == "prov":
        names = [n for n, c in codes.items() if c[:2] in wanted]
        found = {codes[n][:2] for n in names}
    else:
        names = [n for n, c in codes.items() if c in wanted]
        found = {codes[n] for n in names}
    if found != set(wanted):
        raise SystemExit(f"codes with no shape: {sorted(set(wanted) - found)}")
    return names


def clean(geom):
    """Drop islets smaller than MIN_PART and holes smaller than MIN_HOLE (square degrees).

    Merging kabupaten leaves sliver holes along shared borders where the simplified shapes do not quite meet;
    real lakes are far larger than MIN_HOLE (Danau Toba is about 0.09 square degrees) and stay.
    """
    parts = []
    for p in getattr(geom, "geoms", [geom]):
        if p.area < MIN_PART:
            continue
        parts.append(Polygon(p.exterior, [h for h in p.interiors if Polygon(h).area >= MIN_HOLE]))
    return unary_union(parts)


def rnd(geom):
    """Clean, simplify and round coordinates, repairing with buffer(0) until the rounded shape is valid."""
    g = clean(clean(geom).simplify(TOL, preserve_topology=True))     # simplifying opens new slivers: clean again
    for _ in range(4):
        m = _round(g)
        if shape(m).is_valid:
            return m
        g = clean(shape(m).buffer(0))
    raise ValueError("geometry still invalid after rounding and repair")


def _round(g):
    def r(c):
        return [round(c[0], NDIG), round(c[1], NDIG)]
    m = mapping(g)
    if m["type"] == "Polygon":
        m["coordinates"] = [[r(c) for c in ring] for ring in m["coordinates"]]
    elif m["type"] == "MultiPolygon":
        m["coordinates"] = [[[r(c) for c in ring] for ring in poly] for poly in m["coordinates"]]
    else:
        raise ValueError(f"unexpected geometry {m['type']}")
    return m


def main(gb_path: Path, ocha_path: Path) -> None:
    regions = list(csv.DictReader(open(ATLAS / "regions.csv", encoding="utf-8")))
    ids = [r["region_id"] for r in regions]
    if set(ids) != set(SPEC) or len(ids) != len(set(ids)):
        sys.exit(f"regions.csv and SPEC disagree: only in csv {set(ids) - set(SPEC)}, only in SPEC {set(SPEC) - set(ids)}")

    gb = json.load(open(gb_path, encoding="utf-8"))["features"]
    shapes = {f["properties"]["shapeName"]: shape(f["geometry"]).buffer(0) for f in gb}
    ocha = [f["properties"] for f in json.load(open(ocha_path, encoding="utf-8"))["features"]]
    codes = join_codes(list(shapes), ocha)

    # Only the countries SPEC uses. The bundled rings are rounded to 0.01 deg, so some self-intersect:
    # buffer(0) repairs each ring before the union.
    wanted = {a if k == "country" else a[0] for k, a in SPEC.values() if k in ("country", "country_band")}
    countries = {}
    for c in json.load(open(COUNTRIES, encoding="utf-8")):
        if c["a"] in wanted:
            countries[c["a"]] = unary_union([Polygon(ring).buffer(0) for ring in c["p"] if len(ring) >= 4])
    if set(countries) != wanted:
        sys.exit(f"countries missing from {COUNTRIES.name}: {wanted - set(countries)}")

    feats = []
    for reg in regions:
        kind, arg = SPEC[reg["region_id"]]
        n_units = None
        if kind in ("prov", "kab"):
            names = pick(codes, kind, arg)
            geom, src, n_units = unary_union([shapes[n] for n in names]), ADM2, len(names)
        elif kind == "country":
            geom, src = countries[arg], NE
        elif kind == "country_band":
            code, lat0, lat1 = arg
            geom, src = countries[code].intersection(box(-180, lat0, 180, lat1)), NE + ", clipped to latitudes"
        elif kind == "box":
            geom, src = box(*arg), "box from the study's stated or assumed domain"
        else:
            geom, src = None, "none (context only)"
        if geom is not None and (geom.is_empty or not geom.is_valid):
            sys.exit(f"{reg['region_id']}: empty or invalid geometry")
        props = {"region_id": reg["region_id"], "label": reg["label"], "kind": reg["kind"],
                 "approximate": reg["approximate"] == "yes", "geometry_source": src}
        if n_units:
            props["kabupaten_kota"] = n_units
        feats.append({"type": "Feature", "properties": props, "geometry": rnd(geom) if geom is not None else None})

    out = ATLAS / "regions.geojson"
    fc = {
        "type": "FeatureCollection",
        "metadata": {
            "built_by": VERSION,
            "licence": "CC BY 3.0 IGO (geoBoundaries IDN ADM2) and CC BY-IGO (OCHA COD-AB codes); Natural Earth parts public domain",
            "attribution": "geoBoundaries (Runfola et al. 2020): BPS-Statistics Indonesia, WFP, OCHA ROAP; OCHA COD-AB Indonesia; Natural Earth",
            "boundary_year": 2020, "simplify_deg": TOL,
            "gb_adm2_sha256": sha(gb_path), "ocha_admin2_sha256": sha(ocha_path), "countries_sha256": sha(COUNTRIES),
        },
        "features": feats,
    }
    out.write_text(json.dumps(fc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    n_geom = sum(f["geometry"] is not None for f in feats)
    print(f"{out}: {len(feats)} regions, {n_geom} with geometry, {len(codes)} kabupaten and kota joined, "
          f"{out.stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(Path(sys.argv[1]), Path(sys.argv[2]))
