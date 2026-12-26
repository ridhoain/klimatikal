"""Province and state shapes for naming large heat stress areas ("Northern Western Australia").

Reads Natural Earth 1:10m admin-1 states and provinces (public domain, https://www.naturalearthdata.com/,
the shapefile ne_10m_admin_1_states_provinces.shp) and writes web/geo/regions.json: for each region its
English name, its Indonesian name, its ADM0_A3 code, its size in km², its centre and bounding box, and
its polygons, simplified and rounded, so the browser can tell which region a model cell centre is in.

    python3 -I pipeline/make_regions.py path/to/ne_10m_admin_1_states_provinces.shp

Needs pyshp and shapely. Used only to name areas, never to draw, so a 0.1 degree simplification
(about 11 km, under half a model cell) is plenty. Holes are dropped and rings are [lon, lat] pairs rounded to 2 decimals.
Indonesian names: Indonesia's own provinces keep their official name (Jawa Tengah, Sumatera Selatan),
everywhere else Natural Earth's name_id, else the English name. Natural Earth 5.1.1 has the 34
Indonesian provinces from before the 2022 Papua split.
"""
import json
import math
import re
import sys
from pathlib import Path

import shapefile
from shapely.geometry import shape

OUT = Path(__file__).resolve().parent.parent / "web" / "geo" / "regions.json"
TOL = 0.1
# A name that is only a direction ("Western", Papua New Guinea; "Central", Ghana) gets its type and country, so a
# title never reads "Central part of Western": "Western Province, Papua New Guinea", "Provinsi Barat, Papua New Guinea".
BARE = re.compile(r"^(north|south|east|west|central|centre|center|northern|southern|eastern|western|upper|lower|"
                  r"north[- ]?(east|west)(ern)?|south[- ]?(east|west)(ern)?)$", re.I)
TYPE_ID = {"Province": "Provinsi", "Region": "Wilayah", "District": "Distrik", "State": "Negara Bagian", "Division": "Divisi",
           "Department": "Departemen", "Governorate": "Kegubernuran", "National Capital Area": "Wilayah"}
ID_FIX = {"Jakarta Raya": "DKI Jakarta", "Yogyakarta": "DI Yogyakarta", "Bangka-Belitung": "Kepulauan Bangka Belitung"}


def km2(geom):
    """Size from the area in square degrees, each polygon scaled by the cosine of its own latitude."""
    polys = [geom] if geom.geom_type == "Polygon" else list(geom.geoms)
    return sum(p.area * math.cos(math.radians(p.centroid.y)) * 111.32 ** 2 for p in polys)


def rings(geom):
    polys = [geom] if geom.geom_type == "Polygon" else list(geom.geoms)
    for p in polys:
        p = p.simplify(TOL, preserve_topology=True)
        if p.is_empty:
            continue
        for q in ([p] if p.geom_type == "Polygon" else list(p.geoms)):
            r = [[round(x, 2), round(y, 2)] for x, y in q.exterior.coords]
            if len(r) >= 4:
                yield r


def main(path):
    rd = shapefile.Reader(path)
    names = [f[0] for f in rd.fields[1:]]
    out = []
    for sr in rd.shapeRecords():
        d = dict(zip(names, sr.record))
        if not sr.shape.points:
            continue
        g = shape(sr.shape.__geo_interface__)
        if not g.is_valid:
            g = g.buffer(0)
        en = (d.get("name_en") or d.get("name") or "").strip()
        if not en:
            continue
        if d["adm0_a3"] == "IDN":
            ind = ID_FIX.get(d["name"], d["name"])
        else:
            ind = (d.get("name_id") or "").strip() or en
        if BARE.match(en):
            typ = (d.get("type_en") or "").strip() or "Region"
            en = f"{en} {typ}, {d['admin']}"
            t_id = TYPE_ID.get(typ, "Wilayah")
            ind = f"{ind if ind.split()[0] in TYPE_ID.values() else f'{t_id} {ind}'}, {d['admin']}"
        rs = list(rings(g))
        if not rs:
            continue
        x0, y0, x1, y1 = g.bounds
        c = g.representative_point() if g.geom_type != "Polygon" else g.centroid
        if g.geom_type != "Polygon":
            big = max(g.geoms, key=lambda p: p.area)   # the centre of the main land, not of scattered islands
            c = big.centroid
        out.append({"n": en, "i": ind, "c": d["adm0_a3"], "a": round(km2(g)),
                    "m": [round(c.x, 2), round(c.y, 2)], "b": [round(x0, 2), round(y0, 2), round(x1, 2), round(y1, 2)],
                    "p": rs})
    doc = {"source": "Natural Earth 1:10m admin-1 states and provinces, public domain", "regions": out}
    OUT.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")))
    print(f"{len(out)} regions, {OUT.stat().st_size / 1e6:.2f} MB -> {OUT}")


if __name__ == "__main__":
    main(sys.argv[1])
