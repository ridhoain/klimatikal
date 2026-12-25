#!/usr/bin/env python3
"""Write the data file of the forecast skill map page (/en/product/, /id/product/).

    python3 -I publish_skill_atlas.py FINDINGS.csv [OUT_DIR] [--id FINDINGS-ID.json]

FINDINGS.csv is the findings table of the forecast skill atlas (kept outside the repository until
every row has been checked by a person; see docs/forecast-skill-atlas-plan.md). Region shapes come
from data/skill-atlas/regions.geojson (build_skill_regions.py) and the land outline from
web/geo/countries.json (Natural Earth, public domain).

OUT_DIR defaults to web/product/skill-map/ and gets:
    atlas.json      regions (label, kind, approximate flag, note, rings), findings, land outline
    findings.csv    the findings as shown on the page, for download

--id gives the Indonesian text: a JSON file with "findings" (finding_id -> field -> text, for
the fields in TRANSLATED) and "regions" (region_id -> label, definition). Every finding needs an
entry, and every number in an English field must appear in its Indonesian field (decimal comma and
thousands dot are read as point and nothing), so a translation cannot change a value. Without --id
the page shows the English text in both languages.

No score is computed here: each finding is the study authors' own result, copied as text.
"""
from __future__ import annotations

import csv
import hashlib
import io
import json
import re
import sys
from pathlib import Path

VERSION = "publish_skill_atlas 2"
HERE = Path(__file__).resolve().parent
ATLAS = HERE / "data" / "skill-atlas"
SITE = HERE.parent / "web"
COUNTRIES = SITE / "geo" / "countries.json"
OUT = SITE / "product" / "skill-map"
BBOX = (55.0, -20.0, 165.0, 35.0)       # lon0, lat0, lon1, lat1 of the land outline kept
NDIG = 2                                  # about 1 km: enough for a page-wide map

# Fields shown on the page (and written to the download), in this order.
FIELDS = ("finding_id", "study_id", "authors", "year", "title", "venue", "doi", "status", "region",
          "region_id", "timescale", "product", "comparator", "variable", "lead", "period", "reference",
          "metric", "value", "result", "finding", "read_from", "checked", "notes")

# Free-text fields that get an Indonesian version (shown as f["id"][field] on /id/product/).
TRANSLATED = ("product", "comparator", "variable", "lead", "period", "reference", "metric", "value",
              "result", "finding", "notes")

# Timescale groups for the page filter. A finding can fall in more than one.
GROUPS = {
    "short-range": ("short",),
    "short- to medium-range": ("short",),
    "medium-range": ("short",),
    "subseasonal": ("subseasonal",),
    "seasonal": ("seasonal",),
    "short-range to seasonal": ("short", "subseasonal", "seasonal"),
}


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def rings_of(geom: dict | None) -> list:
    """GeoJSON Polygon or MultiPolygon -> list of polygons, each a list of rings, rounded."""
    if not geom:
        return []
    polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
    out = []
    for poly in polys:
        out.append([[[round(x, NDIG), round(y, NDIG)] for x, y in ring] for ring in poly])
    return out


def overlaps(b, box=BBOX) -> bool:
    return not (b[2] < box[0] or b[0] > box[2] or b[3] < box[1] or b[1] > box[3])


def land(countries: list) -> list:
    """Natural Earth rings of countries that reach into BBOX, each a [[x, y], ...] list."""
    out = []
    for c in countries:
        if overlaps(c["b"]):
            for ring in c["p"]:            # countries.json: a flat list of rings per country
                out.append([[round(x, NDIG), round(y, NDIG)] for x, y in ring])
    return out


def load_findings(path: Path, region_ids: set) -> list:
    rows = list(csv.DictReader(path.open(encoding="utf-8")))
    missing = [c for c in FIELDS if rows and c not in rows[0]]
    if missing:
        raise SystemExit(f"findings table lacks columns: {', '.join(missing)}")
    out = []
    for r in rows:
        ids = [s.strip() for s in r["region_id"].split(";") if s.strip()]
        bad = [i for i in ids if i not in region_ids]
        if not ids or bad:
            raise SystemExit(f"{r['finding_id']}: unknown region_id {bad or '(empty)'}")
        if r["timescale"] not in GROUPS:
            raise SystemExit(f"{r['finding_id']}: timescale {r['timescale']!r} has no filter group")
        f = {k: r[k].strip() for k in FIELDS}
        f["regions"] = ids
        f["groups"] = list(GROUPS[r["timescale"]])
        out.append(f)
    return out


_NUM = re.compile(r"\d+(?:[.,]\d+)*")


def numbers(text: str, lang: str) -> list:
    """Numbers in text as sorted strings, with Indonesian 1.234,5 and English 1,234.5 both read as 1234.5."""
    out = []
    for tok in _NUM.findall(text):
        if lang == "id":
            tok = re.sub(r"^(\d{1,3})((?:\.\d{3})+)$", lambda m: m.group(1) + m.group(2).replace(".", ""), tok)
            tok = tok.replace(",", ".") if re.fullmatch(r"\d+,\d+", tok) else tok
        else:
            tok = tok.replace(",", "") if re.fullmatch(r"\d{1,3}(?:,\d{3})+", tok) else tok
        out.append(tok)
    return sorted(out)


def apply_id(findings: list, regions: dict, path: Path) -> None:
    """Attach Indonesian text from path; stop on a missing entry, an unknown field or a changed number."""
    tr = json.loads(path.read_text("utf-8"))
    tf, trg = tr.get("findings", {}), tr.get("regions", {})
    errors = []
    known = {f["finding_id"] for f in findings}
    errors += [f"{k}: translation for a finding not in the table" for k in tf if k not in known]
    for f in findings:
        t = tf.get(f["finding_id"])
        if t is None:
            errors.append(f"{f['finding_id']}: no Indonesian text")
            continue
        errors += [f"{f['finding_id']}.{k}: not a translated field" for k in t if k not in TRANSLATED]
        out = {}
        for k in TRANSLATED:
            en, idn = f[k], (t.get(k) or "").strip()
            if en and not idn:
                errors.append(f"{f['finding_id']}.{k}: English text but no Indonesian")
            elif idn and not en:
                errors.append(f"{f['finding_id']}.{k}: Indonesian text but no English")
            elif numbers(en, "en") != numbers(idn, "id"):
                errors.append(f"{f['finding_id']}.{k}: numbers differ {numbers(en, 'en')} vs {numbers(idn, 'id')}")
            if idn:
                out[k] = idn
        f["id"] = out
    for rid, r in regions.items():
        t = trg.get(rid)
        if not t or not t.get("label"):
            errors.append(f"region {rid}: no Indonesian label")
            continue
        for k in ("label", "definition"):
            if r[k] and numbers(r[k], "en") != numbers(t.get(k, ""), "id"):
                errors.append(f"region {rid}.{k}: numbers differ")
        r["label_id"], r["definition_id"] = t["label"].strip(), t.get("definition", "").strip()
    if errors:
        raise SystemExit("Indonesian text rejected:\n  " + "\n  ".join(errors))


def main(findings_path: Path, out_dir: Path = OUT, id_path: Path | None = None) -> dict:
    geo = json.loads((ATLAS / "regions.geojson").read_text("utf-8"))
    table = {r["region_id"]: r for r in csv.DictReader((ATLAS / "regions.csv").open(encoding="utf-8"))}
    regions = {}
    for feat in geo["features"]:
        p = feat["properties"]
        rid = p["region_id"]
        t = table[rid]
        regions[rid] = {
            "label": t["label"], "kind": t["kind"], "approximate": t["approximate"] == "yes",
            "definition": t["definition"], "note": t["note"], "source": t["geometry_source"],
            "shape": rings_of(feat.get("geometry")),
        }
    if set(regions) != set(table):
        raise SystemExit("regions.geojson and regions.csv list different regions")
    findings = load_findings(findings_path, set(regions))
    if id_path:
        apply_id(findings, regions, id_path)
    used = {i for f in findings for i in f["regions"]}
    for rid in regions:
        regions[rid]["n"] = sum(rid in f["regions"] for f in findings)
    countries = json.loads(COUNTRIES.read_text("utf-8"))
    doc = {
        "version": VERSION,
        "inputs": {"findings_sha256": sha(findings_path), "regions_sha256": sha(ATLAS / "regions.geojson"),
                   "countries_sha256": sha(COUNTRIES),
                   "id_text_sha256": sha(id_path) if id_path else None},
        "counts": {"findings": len(findings), "studies": len({f["study_id"] for f in findings}),
                   "regions_used": len(used),
                   "full_text": sum(f["read_from"] != "abstract" for f in findings),
                   "checked_by_person": sum(f["checked"] == "yes" for f in findings)},
        "bbox": list(BBOX),
        "regions": regions,
        "findings": findings,
        "land": land(countries),
        "geometry_meta": geo.get("metadata", {}),
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "atlas.json").write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), "utf-8")
    buf = io.StringIO()
    w = csv.writer(buf)
    extra = [k + "_ind" for k in TRANSLATED] if id_path else []
    w.writerow(list(FIELDS) + extra)
    for f in findings:
        w.writerow([f[k] for k in FIELDS] + ([f["id"].get(k, "") for k in TRANSLATED] if extra else []))
    (out_dir / "findings.csv").write_text(buf.getvalue(), "utf-8")
    return doc


if __name__ == "__main__":
    args = sys.argv[1:]
    idp = None
    if "--id" in args:
        i = args.index("--id")
        if i + 1 >= len(args):
            sys.exit(__doc__)
        idp = Path(args[i + 1])
        del args[i:i + 2]
    if len(args) not in (1, 2):
        sys.exit(__doc__)
    d = main(Path(args[0]), Path(args[1]) if len(args) == 2 else OUT, idp)
    print(json.dumps(d["counts"]))
