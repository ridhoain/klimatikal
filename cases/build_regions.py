"""build_regions: Java kabupaten and kota polygons for the climate map and run_case.

Inputs (downloaded by hand, not kept in the repo):
  * geoBoundaries gbOpen IDN ADM2 simplified GeoJSON (CC BY 3.0 IGO; BPS, WFP, OCHA ROAP source)
  * OCHA COD-AB Indonesia spreadsheet idn_admin_boundaries.xlsx (CC BY-IGO), sheet idn_admin2

geoBoundaries gives shapes and names only (no province, no code). The spreadsheet gives the BPS code
(adm2_srcid) and the province. They are joined on the name with spaces, punctuation, case and the word
'kabupaten' removed. Every Java row of the spreadsheet (except the three NOT_DISTRICTS) must match exactly one polygon, and the other
way round, or the script stops: nothing is guessed.

    python3 -I build_regions.py GB_ADM2.geojson COD_AB.xlsx OUT.geojson
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
from pathlib import Path

import openpyxl

JAVA_PREFIXES = ("ID31", "ID32", "ID33", "ID34", "ID35", "ID36")   # Jakarta, West, Central, Yogyakarta, East, Banten
VERSION = "build_regions 2"
# Units in the BPS/OCHA ADM2 list that are not kabupaten or kota: a forest and two reservoirs. Left out, by name, on purpose.
NOT_DISTRICTS = ("Hutan", "Waduk Cirata", "Wadung Kedungombo")
EXPECTED = 119   # Java has 119 kabupaten and kota (Jakarta 6, Banten 8, West Java 27, Central Java 35, Yogyakarta 5, East Java 38)


def norm(s: str) -> str:
    return re.sub(r"[^a-z]", "", s.lower().replace("kabupaten", "").replace("kab.", ""))


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def main(gb: Path, xlsx: Path, out: Path) -> None:
    ws = openpyxl.load_workbook(xlsx, read_only=True)["idn_admin2"]
    rows = list(ws.iter_rows(values_only=True))
    ix = {k: i for i, k in enumerate(rows[0])}
    java = [r for r in rows[1:] if str(r[ix["adm2_srcid"]]).startswith(JAVA_PREFIXES) and r[ix["adm2_name"]] not in NOT_DISTRICTS]
    by_name: dict[str, list] = {}
    for r in java:
        by_name.setdefault(norm(r[ix["adm2_name"]]), []).append(r)
    dup = {k: len(v) for k, v in by_name.items() if len(v) > 1}
    if dup:
        raise SystemExit(f"ambiguous names in the spreadsheet: {dup}")

    shapes = json.loads(gb.read_text())["features"]
    feats, used = [], set()
    for f in shapes:
        k = norm(f["properties"]["shapeName"])
        if k in by_name:
            if k in used:
                raise SystemExit(f"two polygons match {k!r}")
            used.add(k)
            r = by_name[k][0]
            code = str(r[ix["adm2_srcid"]])
            feats.append({"type": "Feature", "properties": {
                "code": code, "name": r[ix["adm2_name"]], "province": r[ix["adm1_name"]],
                "province_code": str(r[ix["adm1_srcid"]]), "kind": "kota" if r[ix["adm2_name"]].startswith("Kota ") else "kabupaten",
                "shape_id": f["properties"]["shapeID"]}, "geometry": f["geometry"]})
    missing = sorted(set(by_name) - used)
    if missing:
        raise SystemExit(f"spreadsheet rows with no polygon: {missing}")
    if len(feats) != EXPECTED:
        raise SystemExit(f"expected {EXPECTED} Java kabupaten and kota, built {len(feats)}")
    feats.sort(key=lambda f: f["properties"]["code"])
    out.write_text(json.dumps({
        "type": "FeatureCollection",
        "properties": {
            "builder": VERSION, "count": len(feats),
            "source": "geoBoundaries gbOpen IDN ADM2 (BPS-Statistics Indonesia, WFP, OCHA ROAP), CC BY 3.0 IGO; codes and provinces from OCHA COD-AB Indonesia, CC BY-IGO",
            "boundary_year": 2020, "geoboundaries_sha256": sha(gb), "cod_ab_xlsx_sha256": sha(xlsx)},
        "features": feats}, separators=(",", ":")))
    print(f"{len(feats)} regions written to {out}")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    main(Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]))
