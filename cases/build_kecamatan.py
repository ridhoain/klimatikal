"""build_kecamatan: Java kecamatan polygons for the climate map's "This cell covers" list.

Input (downloaded by hand, not kept in the repo): OCHA COD-AB Indonesia, idn_admin3.geojson from
idn_admin_boundaries.geojson.zip on the Humanitarian Data Exchange (CC BY-IGO, valid from 2020-04-01).
Keeps the kecamatan whose district (adm2_srcid) is one of the 119 kabupaten and kota in java-kabupaten.geojson, so the
three non-district units (a forest and two reservoirs) drop out the same way as in build_regions.py. Coordinates are
rounded to 4 decimals (about 11 m). Output properties: code (BPS, e.g. ID3322010), name, district (e.g. ID3322).

    python3 -I build_kecamatan.py idn_admin3.geojson data/java-kabupaten.geojson OUT.geojson
"""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

VERSION = "build_kecamatan 1"


def _round(c):
    return round(c, 4) if isinstance(c, float) else [_round(x) for x in c]


def build(admin3: Path, districts: Path, out: Path) -> int:
    ok = {f["properties"]["code"] for f in json.loads(Path(districts).read_text())["features"]}
    feats, seen = [], set()
    for f in json.loads(Path(admin3).read_text())["features"]:
        p = f["properties"]
        if p["adm2_srcid"] not in ok:
            continue
        if p["adm3_srcid"] in seen:
            raise SystemExit(f"duplicate kecamatan code {p['adm3_srcid']}")
        seen.add(p["adm3_srcid"])
        g = f["geometry"]
        feats.append({"type": "Feature", "properties": {"code": p["adm3_srcid"], "name": p["adm3_name"], "district": p["adm2_srcid"]},
                      "geometry": {"type": g["type"], "coordinates": _round(g["coordinates"])}})
    left = ok - {x["properties"]["district"] for x in feats}
    if left:
        raise SystemExit(f"districts with no kecamatan: {sorted(left)}")
    fc = {"type": "FeatureCollection", "properties": {
        "source": "OCHA COD-AB Indonesia adm3 (BPS codes), CC BY-IGO, valid from 2020-04-01",
        "input_sha256": hashlib.sha256(Path(admin3).read_bytes()).hexdigest(), "builder": VERSION, "count": len(feats)}, "features": feats}
    Path(out).write_text(json.dumps(fc, separators=(",", ":"), ensure_ascii=False))
    return len(feats)


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    print(build(Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])), "kecamatan")
