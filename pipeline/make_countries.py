"""Country shapes for the map's "which country is under the centre" lookup.

Reads Natural Earth 1:50m admin-0 countries (public domain, https://www.naturalearthdata.com/,
the shapefile ne_50m_admin_0_countries.shp) and writes web/geo/countries.json: for each country
its name, its ADM0_A3 code and its polygons, simplified and rounded, with a bounding box so the
browser can skip most countries without testing a point against them.

    python3 -I pipeline/make_countries.py path/to/ne_50m_admin_0_countries.shp

Needs pyshp and shapely. Used only to decide which agency a pointer names, never to draw
anything, so the 0.06 degree simplification (about 6 km) is plenty. Rings are kept as
[lon, lat] pairs rounded to 2 decimals; holes are dropped (lakes and enclaves do not matter
for a map-centre lookup, and a hole would let a neighbour answer).
"""
import json
import sys
from pathlib import Path

import shapefile
from shapely.geometry import shape

OUT = Path(__file__).resolve().parent.parent / "web" / "geo" / "countries.json"
TOL = 0.06


def rings(geom):
    polys = [geom] if geom.geom_type == "Polygon" else list(geom.geoms)
    for p in polys:
        p = p.simplify(TOL, preserve_topology=True)
        if p.is_empty:
            continue
        for q in ([p] if p.geom_type == "Polygon" else list(p.geoms)):
            yield [[round(x, 2), round(y, 2)] for x, y in q.exterior.coords]


def main(path):
    rd = shapefile.Reader(path)
    names = [f[0] for f in rd.fields[1:]]
    out = []
    for sr in rd.shapeRecords():
        rec = dict(zip(names, sr.record))
        rs = list(rings(shape(sr.shape.__geo_interface__)))
        if not rs:
            continue
        xs = [x for r in rs for x, _ in r]
        ys = [y for r in rs for _, y in r]
        out.append({"n": rec["NAME"], "a": rec["ADM0_A3"], "b": [min(xs), min(ys), max(xs), max(ys)], "p": rs})
    OUT.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    print(f"{len(out)} countries, {OUT.stat().st_size / 1024:.0f} KB -> {OUT}")


if __name__ == "__main__":
    main(sys.argv[1])
