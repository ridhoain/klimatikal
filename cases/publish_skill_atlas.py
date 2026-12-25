#!/usr/bin/env python3
"""Write the data file of the forecast skill map page (/en/product/forecast-evaluation/, /id/product/forecast-evaluation/).

    python3 -I publish_skill_atlas.py FINDINGS.csv [OUT_DIR] [--id FINDINGS-ID.json]
        [--seas5 SKILL.csv] [--aifs ZOM-EVAL.json] [--bench RUN_DIR] [--bench-ens RUN_DIR] [--preview]
    python3 -I publish_skill_atlas.py --own-only [OUT_DIR] [--seas5 ...] [--aifs ...] [--bench ...] [--bench-ens ...]

--own-only writes Klimatikal's own scores and nothing from the literature: no findings, studies, summary,
regions or findings.csv. This is the file the public page uses until every finding has been checked by a person.
Writing findings into the site folder (the default OUT_DIR) is refused unless every finding is marked checked,
or --preview is given for a local look; the site folder's atlas.json is committed, so unchecked findings must
never land there.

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

Each finding also carries standard fields (STD_FIELDS), the same for every study: what was
verified (var_std), which kind of score (score_type), against what (baseline), the authors'
verdict in fixed words (verdict), the leads tested and the last lead with useful skill
(lead_unit, lead_from, lead_to, skill_to), and the months tested and the months where skill was
found (months_tested, skill_months, as "6-9", "11-4" or "1,3,5"). They are read from the row's
own text, never computed, and checked against the vocabularies below.

No score is computed from the literature: each finding is the study authors' own result.

--seas5 and --aifs add Klimatikal's own scores, computed one way for every month and lead by our
own code (seasonal_skill.py for the SEAS5 hindcast against CHIRPS and ERA5-Land; zom-eval
score_aifs.py for AIFS ten-day totals against CHIRPS; with --bench, forecast_bench.py and bench_run.py
for IFS HRES, AIFS Single and GFS ten-day totals on Java against CHIRPS, from a runs/bench/<n>/
folder; with --bench-ens, bench1_run.py for IFS ENS, scored by CRPSS against the climatological
ensemble). These are copied, not recomputed. Each
cell gets a class from its skill score against climatology and its bootstrap range: "clear"
when the lower end of the range is above 0, "weak" when the score is above 0 but the range
reaches 0, "worse" when the upper end is below 0, "none" otherwise. No score is combined across variables, products or regions.
"""
from __future__ import annotations

import csv
import hashlib
import io
import json
import re
import sys
from pathlib import Path

VERSION = "publish_skill_atlas 12"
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
          "metric", "value", "result", "finding", "read_from",
          "ref_type", "var_std", "score_type", "baseline", "verdict", "lead_unit", "lead_from", "lead_to", "skill_to",
          "metrics_std", "values_std", "months_tested", "skill_months", "conditions", "checked", "notes")

# Standard fields and their vocabularies (the page translates the codes).
STD_FIELDS = ("ref_type", "var_std", "score_type", "baseline", "verdict", "lead_unit", "lead_from", "lead_to", "skill_to",
              "metrics_std", "values_std", "months_tested", "skill_months", "conditions")
# Conditions under which the authors found the product works better (+) or weaker or not shown (-).
CONDITIONS = {"near_equator", "tropics", "boreal_summer", "boreal_winter", "dry_season", "wet_season",
              "season_transition", "enso_affected", "mjo_active", "mjo_onset", "light_rain", "moderate_rain",
              "heavy_rain", "frequent_rain", "area_mean", "grid_point", "local_scale", "high_elevation",
              "windward_slopes", "diurnal_timing", "bias_corrected", "uncorrected", "convection_permitting",
              "monsoonal_type"}
# Region nesting for the page's region step. The first parent is the one the list nests under; the others
# are wider areas that also contain the region (their findings show as background). GLOBAL is the root.
PARENTS = {
    "ID": ["MC", "MC-LOOSE", "ID-BMKG120", "ID-RAINTYPE"], "ID-SUM": ["ID"], "ID-JAW": ["ID", "MC-S"], "ID-JI": ["ID-JAW"],
    "ID-BNT": ["ID", "MC-S"], "ID-KAL": ["ID"], "ID-MLP": ["ID"], "ID-SUM-C": ["ID-SUM"],
    "ID-SUM-S": ["ID-SUM", "MC-S"], "ID-KAL-S": ["ID-KAL", "MC-S"], "ID-SUL-S": ["ID", "MC-S"],
    "ID-PAP-S": ["ID-MLP", "MC-S"],
    # the two BMKG station sets cover all of Indonesia (drawn with its outline), so they sit beside it
    "ID-BMKG120": ["MC"], "ID-RAINTYPE": ["MC"],
    "MC": ["TROP"], "MC-S": ["MC"], "MC-LOOSE": ["TROP"], "EIO": ["TROP"], "SG": ["MC", "MC-LOOSE"],
    # Vietnam: 62% of its land lies in the Maritime Continent box (see box_share); India: none, and the
    # South Asia study is drawn as India, so it sits beside India as a wider area
    "VN": ["MC", "MC-LOOSE"], "VN-C": ["VN"], "IN": ["TROP", "SAS"], "IN-CMZ": ["IN"], "SAS": ["TROP"],
    "TROP": ["GLOBAL"], "GLOBAL": [], "EU-LUX": ["GLOBAL"],
}
# Named scores. family groups them on the page; unit=True means the score sits on a 0-1 (or -1 to 1)
# scale, so values from different studies can share one axis on the page (still not a ranking).
METRICS = {
    "acc": ("correlation", True), "pcc": ("correlation", True), "corr": ("correlation", True), "r2": ("correlation", True),
    "rmse": ("error", False), "mae": ("error", False), "mape": ("error", False), "me": ("error", False),
    "bias": ("error", False),
    "msss": ("error_skill", True), "rmsess": ("error_skill", True), "maess": ("error_skill", True),
    "crps": ("probabilistic", False), "crpss": ("probabilistic", True), "bs": ("probabilistic", False),
    "bss": ("probabilistic", True), "rps": ("probabilistic", False), "rpss": ("probabilistic", True),
    "rocss": ("probabilistic", True), "reliability": ("probabilistic", False),
    "pc": ("categorical", True), "pod": ("categorical", True), "far": ("categorical", True), "fbi": ("categorical", False),
    "csi": ("categorical", True), "seeps": ("categorical", False), "categorical": ("categorical", False),
    "fss": ("spatial", True),
    "other": ("other", False), "unstated": ("other", False),
}
_VAL = re.compile(r"^(~|<=|>=|<|>)?(-?\d+(?:\.\d+)?)(%)?(?:\.\.(-?\d+(?:\.\d+)?)(%)?)?$")
VAR_STD = {"rain_6h", "rain_day", "rain_10day", "rain_week", "rain_month", "rain_season", "rain_event",
           "rain_diurnal", "water_balance", "solar_radiation", "several", "other"}
SCORE_TYPES = {"correlation", "error", "categorical", "probabilistic", "spatial", "bias", "other"}
BASELINES = {"climatology", "persistence", "other_models", "uncorrected_model", "other_method", "none"}
# With a baseline the verdict says how the product compared; without one, the authors' own verdict.
VERDICT_VS = {"better", "similar", "worse", "mixed"}
VERDICT_ALONE = {"skilful", "limited", "not_skilful", "mixed", "unclear"}
LEAD_UNITS = {"hour", "day", "week", "month"}
# What the forecasts were checked against: gauges, merged gauge and satellite products (GPCP, CHIRPS,
# MSWEP), satellite estimates (IMERG, TRMM), a reanalysis, or not stated.
REF_TYPES = {"gauge", "merged", "satellite", "reanalysis", "unstated"}

# ---- Executive summary: rules (shown on the page, in the same words) ----
# Rows are Indonesian regions; columns are the three timescale groups. A cell's evidence is every
# rainfall finding (and Klimatikal rainfall grid) on the region itself or on a wider Indonesian or
# Maritime Continent area that contains it; tropical and global studies are left out. Findings on
# smaller parts of the region are counted ("parts") but do not decide the region's verdict.
SUMMARY_GROUPS = (
    ("indonesia", ("ID", "ID-SUM", "ID-JAW", "ID-KAL", "ID-SUL-S", "ID-BNT", "ID-MLP")),
    ("southeast_asia", ("C-MYS", "C-PHL", "C-THA", "VN", "C-MMR", "C-KHM", "C-LAO", "SG", "C-BRN", "C-TLS")),
    ("south_asia", ("IN",)),
)
SUMMARY_ROWS = tuple(r for _, rows in SUMMARY_GROUPS for r in rows)
# Countries added for the summary only, outlined from web/geo/countries.json (Natural Earth, public domain).
# They carry no study of their own yet; wider-area studies reach them through box_share below.
EXTRA_COUNTRIES = {  # region id: (Natural Earth ISO code, English label, Indonesian label)
    "C-MYS": ("MYS", "Malaysia", "Malaysia"), "C-PHL": ("PHL", "Philippines", "Filipina"),
    "C-THA": ("THA", "Thailand", "Thailand"), "C-MMR": ("MMR", "Myanmar", "Myanmar"),
    "C-KHM": ("KHM", "Cambodia", "Kamboja"), "C-LAO": ("LAO", "Laos", "Laos"),
    "C-BRN": ("BRN", "Brunei", "Brunei"), "C-TLS": ("TLS", "Timor-Leste", "Timor-Leste"),
}
# Study boxes a country can sit in (lon0, lat0, lon1, lat1, from regions.csv); a country takes a box as a
# wider area when at least half of its land (0.1 degree sample) lies inside it. MC-LOOSE goes with MC.
BOXES = {"MC": (90.0, -10.0, 150.0, 20.0), "MC-S": (90.0, -10.0, 150.0, 0.0)}
BOX_SHARE_MIN = 0.5
SUMMARY_SKIP = {"TROP", "GLOBAL"}
SUMMARY_VARS_OUT = {"water_balance", "solar_radiation"}      # the summary is about rainfall
PEER = {"peer-reviewed", "agency report"}
OWN_YEAR = 2026            # year Klimatikal's own grids were computed; they count as one study each, not peer reviewed
OBS = {"gauge", "merged"}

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
        try:
            f["std"] = standard(f)
        except ValueError as e:
            raise SystemExit(f"{r['finding_id']}: standard field: {e}") from None
        f["regions"] = ids
        f["groups"] = list(GROUPS[r["timescale"]])
        out.append(f)
    return out


_NUM = re.compile(r"\d+(?:[.,]\d+)*")


def months(spec: str) -> list:
    """'6-9' -> [6, 7, 8, 9]; '11-2' -> [11, 12, 1, 2]; '1,3' -> [1, 3]; '' -> []."""
    out = []
    for part in [x.strip() for x in spec.split(",") if x.strip()]:
        if "-" in part:
            a, b = (int(x) for x in part.split("-"))
            if not (1 <= a <= 12 and 1 <= b <= 12):
                raise ValueError(part)
            out += [(a - 1 + i) % 12 + 1 for i in range((b - a) % 12 + 1)]
        else:
            m = int(part)
            if not 1 <= m <= 12:
                raise ValueError(part)
            out.append(m)
    return out


def _num(x: str):
    return None if x == "" else (int(x) if re.fullmatch(r"\d+", x) else float(x))


def standard(r: dict) -> dict:
    """The standard fields of one finding as typed values; raises ValueError on a bad value."""
    if r["ref_type"] not in REF_TYPES:
        raise ValueError(f"ref_type {r['ref_type']!r}")
    if r["var_std"] not in VAR_STD:
        raise ValueError(f"var_std {r['var_std']!r}")
    scores = [x.strip() for x in r["score_type"].split(";") if x.strip()]
    if not scores or set(scores) - SCORE_TYPES:
        raise ValueError(f"score_type {r['score_type']!r}")
    if r["baseline"] not in BASELINES:
        raise ValueError(f"baseline {r['baseline']!r}")
    allowed = VERDICT_ALONE if r["baseline"] == "none" else VERDICT_VS
    if r["verdict"] not in allowed:
        raise ValueError(f"verdict {r['verdict']!r} with baseline {r['baseline']!r}")
    unit = r["lead_unit"]
    lead = [_num(r[k]) for k in ("lead_from", "lead_to", "skill_to")]
    if unit and unit not in LEAD_UNITS:
        raise ValueError(f"lead_unit {unit!r}")
    if not unit and any(v is not None for v in lead):
        raise ValueError("lead values without lead_unit")
    lo, hi, sk = lead
    if lo is not None and hi is not None and hi < lo:
        raise ValueError("lead_to before lead_from")
    if sk is not None and ((lo is not None and sk < lo) or (hi is not None and sk > hi)):
        raise ValueError("skill_to outside the leads tested")
    codes = [x.strip() for x in r["metrics_std"].split(";") if x.strip()]
    if not codes or set(codes) - set(METRICS):
        raise ValueError(f"metrics_std {r['metrics_std']!r}")
    vals = parse_values(r["values_std"], codes, r["value"] + " " + r["finding"])
    conds = []
    for part in [x.strip() for x in r["conditions"].split(";") if x.strip()]:
        if part[:1] not in "+-" or part[1:] not in CONDITIONS:
            raise ValueError(f"condition {part!r}")
        conds.append({"tag": part[1:], "sign": part[0]})
    tested, skill = months(r["months_tested"]), months(r["skill_months"])
    if tested and set(skill) - set(tested):
        raise ValueError("skill_months outside months_tested")
    return {"ref_type": r["ref_type"], "var": r["var_std"], "scores": scores, "baseline": r["baseline"], "verdict": r["verdict"],
            "lead": {"unit": unit, "from": lo, "to": hi, "skill_to": sk},
            "metrics": codes, "values": vals, "months_tested": tested, "skill_months": skill, "conditions": conds}


def parse_values(spec: str, codes: list, text: str) -> list:
    """'pc@day 1=0.63; csi@days 1-3=0.34..0.43' -> list of values. Every code must be one of codes and
    every number must appear in text (the row's own value and finding), so nothing is invented."""
    allowed = set(numbers(text, "en"))
    out = []
    for part in [x.strip() for x in spec.split(";") if x.strip()]:
        m = re.fullmatch(r"([a-z0-9]+)(?:@([^=]+))?=(.+)", part)
        if not m:
            raise ValueError(f"value {part!r} is not code@context=value")
        code, ctx, val = m.group(1), (m.group(2) or "").strip(), m.group(3).strip()
        if code not in codes:
            raise ValueError(f"value {part!r} uses {code!r}, not in metrics_std")
        v = _VAL.fullmatch(val)
        if not v:
            raise ValueError(f"value {part!r}: {val!r} is not a number, ~n, <n, >n or n..m")
        nums = [x for x in (v.group(2), v.group(4)) if x is not None]
        missing = [x for x in nums if x.lstrip("-") not in allowed]
        if missing:
            raise ValueError(f"value {part!r}: {', '.join(missing)} not in the row's value or finding text")
        lo = float(v.group(2))
        hi = float(v.group(4)) if v.group(4) is not None else lo
        pct = bool(v.group(3) or v.group(5))
        out.append({"metric": code, "ctx": ctx, "text": val, "op": v.group(1) or "", "lo": min(lo, hi),
                    "hi": max(lo, hi), "pct": pct})
    return out


def cell_class(v, lo, hi=None) -> str:
    """clear: whole range above 0; weak: above 0 but the range reaches 0; worse: whole range below 0
    (worse than climatology); none: not shown either way."""
    if v is None:
        return "na"
    if lo is not None and lo > 0:
        return "clear"
    if hi is not None and hi < 0:
        return "worse"
    return "weak" if v > 0 else "none"


def own_seas5(path: Path) -> list:
    """runs/seas5-skill/v2/skill.csv -> one grid per variable: start month x lead, RPSS."""
    names = {"rain": ("rain_month", "Monthly rainfall", "CHIRPS v3 (satellite and gauge)",
                      "Curah hujan bulanan", "CHIRPS v3 (satelit dan penakar)"),
             "pme": ("water_balance", "Rain minus evaporation (water-balance proxy)",
                     "CHIRPS v3 rain plus ERA5-Land evaporation (mixed record, reanalysis)",
                     "Hujan dikurangi evaporasi (proksi neraca air)",
                     "Hujan CHIRPS v3 ditambah evaporasi ERA5-Land (rekaman campuran, reanalisis)"),
             "rad": ("solar_radiation", "Surface solar radiation", "ERA5-Land (reanalysis)",
                     "Radiasi matahari di permukaan", "ERA5-Land (reanalisis)")}
    rows = list(csv.DictReader(path.open(encoding="utf-8")))
    need = {"variable", "start_month", "lead", "boxes", "years", "rpss", "rpss_lo", "rpss_hi", "hit_rate",
            "corr_mean", "bias_pct"}
    if not rows or need - set(rows[0]):
        raise SystemExit(f"{path}: not a seasonal_skill.py table")
    out = []
    for var, (vstd, label, ref, label_id, ref_id) in names.items():
        sub = [r for r in rows if r["variable"] == var]
        if not sub:
            continue
        cells = {}
        for r in sub:
            v, lo, hi = float(r["rpss"]), float(r["rpss_lo"]), float(r["rpss_hi"])
            cells[f"{int(r['start_month'])}-{int(r['lead'])}"] = {
                "v": v, "lo": lo, "hi": hi, "n": int(r["years"]), "boxes": int(r["boxes"]),
                "cls": cell_class(v, lo, hi),
                "more": {"hit_rate": float(r["hit_rate"]), "corr": float(r["corr_mean"]),
                         "bias_pct": float(r["bias_pct"])}}
        if len(cells) != 72:
            raise SystemExit(f"{path}: {var} has {len(cells)} start month and lead cells, not 72")
        out.append({
            "id": f"seas5-{var}", "product": "ECMWF SEAS5 (raw, 25-member hindcast)", "region_id": "ID-JAW",
            "area": "Java, " + ("16" if var == "rain" else "8") + " land boxes of 1 degree, pooled",
            "variable": label, "var_std": vstd, "reference": ref, "period": "1993-2016",
            "score": "RPSS", "baseline": "climatology", "range": "bootstrap over years",
            "rows": {"kind": "start_month", "keys": list(range(1, 13))},
            "cols": {"kind": "lead", "unit": "month", "keys": list(range(1, 7)), "note": "lead 1 = the start month"},
            "cells": cells,
            "source": "seasonal_skill.py 2.0.0; runs/seas5-skill/v2/skill.csv",
            "caveats": ["Terciles come from the same 24 years that are verified (slightly optimistic).",
                        "Neighbouring boxes are not independent; the real sample is smaller than boxes times years.",
                        "No calibration; SEAS5 is drier than CHIRPS, which tercile scores do not see."]
                       + (["Verified against a reanalysis, not measurements."] if var != "rain" else []),
            "groups": ["seasonal"],
            "conditions": [],
            "id_text": {
                "product": "ECMWF SEAS5 (mentah, hindcast 25 anggota)",
                "area": "Jawa, " + ("16" if var == "rain" else "8") + " kotak darat 1 derajat, digabung",
                "variable": label_id, "reference": ref_id, "range": "bootstrap atas tahun",
                "note": "lead 1 = bulan awal",
                "caveats": ["Batas tersil diambil dari 24 tahun yang sama dengan yang diverifikasi (sedikit optimistis).",
                            "Kotak yang bertetangga tidak saling bebas; sampel sebenarnya lebih kecil daripada "
                            "jumlah kotak kali tahun.",
                            "Tanpa kalibrasi; SEAS5 lebih kering daripada CHIRPS, dan skor tersil tidak melihatnya."]
                           + (["Diverifikasi terhadap reanalisis, bukan pengukuran."] if var != "rain" else []),
            },
        })
    return out


def own_aifs(path: Path) -> list:
    """web/analysis/zom-central-java-aifs/zom-eval.json -> lead grid (all months) plus wet and dry rows."""
    d = json.loads(path.read_text("utf-8"))
    sk, se = d["skill"], d["season"]
    cells = {}
    for i, lead in enumerate(sk["lead"]):
        v, lo, hi = sk["MAESS"][i]
        cells[f"all-{lead}"] = {"v": v, "lo": lo, "hi": hi, "n": sk["n_dekads"][i], "cls": cell_class(v, lo, hi),
                                "more": {"acc": sk["ACC"][i][0], "bias_mm": sk["bias"][i][0]}}
    for key in ("wet", "dry"):
        v, lo, hi = se[key]["MAESS"]
        cells[f"{key}-{se['lead']}"] = {"v": v, "lo": lo, "hi": hi, "n": se[key]["n"], "cls": cell_class(v, lo, hi),
                                        "more": {"acc": se[key]["ACC"][0], "bias_mm": se[key]["bias"][0]}}
    return [{
        "id": "aifs-rain", "product": "ECMWF AIFS Single", "region_id": "ID-JAW",
        "area": f"Central Java, {d['n_main_zones']} BMKG seasonal zones (ZOM), mean of zones",
        "variable": "Ten-day rainfall total", "var_std": "rain_10day", "reference": "CHIRPS v3 (satellite and gauge)",
        "period": f"{d['period'][0][:7]} to {d['period'][1][:7]}",
        "score": "MAESS", "baseline": "climatology", "range": "95% moving-block bootstrap over ten-day periods",
        "rows": {"kind": "season", "keys": ["all", "wet", "dry"], "months": {"wet": [12, 1, 2, 3], "dry": [6, 7, 8, 9]}},
        "cols": {"kind": "lead", "unit": "day", "keys": sk["lead"],
                 "note": "days from issue to the start of the ten days; seasons scored at lead 2 only"},
        "cells": cells,
        "source": "zom-eval score_aifs.py; web/analysis/zom-central-java-aifs/zom-eval.json",
        "caveats": [f"Only {d['n_dekads']} ten-day periods, about one and a half wet seasons.",
                    "The model version changed on 27 August 2025, inside the period.",
                    "CHIRPS is not validated against stations here."],
        "groups": ["short"],
        # read off the season cells: + where the whole range is above 0, - where it is not
        "conditions": [{"tag": k + "_season", "sign": "+" if cells[f"{k}-{se['lead']}"]["cls"] == "clear" else "-"}
                       for k in ("dry", "wet")],
        "id_text": {
            "product": "ECMWF AIFS Single",
            "area": f"Jawa Tengah, {d['n_main_zones']} zona musim (ZOM) BMKG, rata-rata zona",
            "variable": "Total curah hujan dasarian (10 hari)", "reference": "CHIRPS v3 (satelit dan penakar)",
            "range": "bootstrap blok bergerak 95% atas dasarian",
            "note": "hari dari terbit prakiraan sampai awal dasarian; musim dinilai hanya pada lead 2",
            "caveats": [f"Hanya {d['n_dekads']} dasarian, sekitar satu setengah musim hujan.",
                        "Versi model berubah pada 27 Agustus 2025, di dalam periode ini.",
                        "CHIRPS di sini tidak divalidasi terhadap stasiun."],
        },
    }]


BENCH_PRODUCTS = {  # product code in scores.csv: (page label, Indonesian label)
    "ifs": ("ECMWF IFS HRES (00 UTC, open data)", "ECMWF IFS HRES (00 UTC, data terbuka)"),
    "aifs": ("ECMWF AIFS Single (00 UTC, open data)", "ECMWF AIFS Single (00 UTC, data terbuka)"),
    "gfs": ("NOAA GFS (00 UTC, open data)", "NOAA GFS (00 UTC, data terbuka)"),
}
BENCH_ROWS = ("all", "DJF", "MAM", "JJA", "SON")


def own_bench(run_dir: Path, region: str = "ID-JAW") -> list:
    """runs/bench/<n>/ (bench_run.py: scores.csv and manifest.json) -> one grid per product:
    season x lead in days, per-cell MAESS on the region, the window all products share."""
    man = json.loads((run_dir / "manifest.json").read_text("utf-8"))
    rows = list(csv.DictReader((run_dir / "scores.csv").open(encoding="utf-8")))
    need = {"product", "region_id", "area_kind", "window", "row_key", "lead", "score", "value", "lo", "hi", "n", "flag"}
    if not rows or need - set(rows[0]):
        raise SystemExit(f"{run_dir}: not a bench_run.py scores table")
    pick = {}
    for r in rows:
        if r["region_id"] == region and r["area_kind"] == "cell_mean" and r["window"] == "common":
            pick[(r["product"], r["row_key"], int(r["lead"]), r["score"])] = r
    leads = list(man["leads_days"])
    n_cells = man["regions"][region]["cells"]
    out = []
    for prod, (label, label_id) in BENCH_PRODUCTS.items():
        if prod not in man["products"]:
            continue
        cells, small = {}, False
        for rk in BENCH_ROWS:
            for ld in leads:
                m = pick.get((prod, rk, ld, "MAESS"))
                if m is None:
                    continue                      # too few ten-day periods to score (bench_run skips n < 8)
                v, lo, hi = float(m["value"]), float(m["lo"]), float(m["hi"])
                acc, bias = pick.get((prod, rk, ld, "ACC")), pick.get((prod, rk, ld, "bias"))
                cells[f"{rk}-{ld}"] = {"v": v, "lo": lo, "hi": hi, "n": int(m["n"]), "cls": cell_class(v, lo, hi),
                                       "more": {"acc": float(acc["value"]) if acc else None,
                                                "bias_mm": float(bias["value"]) if bias else None}}
                small = small or m["flag"] == "small_n"
        if not any(k.startswith("all-") for k in cells):
            raise SystemExit(f"{run_dir}: {prod} has no all-months row for {region}")
        p0, p1 = man["period"]
        out.append({
            "id": f"bench-{prod}", "product": label, "region_id": region,
            "area": f"Java, {n_cells} cells of 0.25 degree, score averaged over cells",
            "variable": "Ten-day rainfall total", "var_std": "rain_10day",
            "reference": "CHIRPS v3 (satellite and gauge)", "period": f"{p0[:7]} to {p1[:7]}",
            "score": "MAESS", "baseline": "climatology",
            "range": f"95% moving-block bootstrap over ten-day periods (block {man['bootstrap']['block']}, "
                     f"{man['bootstrap']['n']} resamples, shared by the three products)",
            "rows": {"kind": "season", "keys": [rk for rk in BENCH_ROWS if any(k.startswith(rk + "-") for k in cells)]},
            "cols": {"kind": "lead", "unit": "day", "keys": leads,
                     "note": "days from issue to the start of the ten days; climatology 1991-2020 by ten-day period"},
            "cells": cells,
            "source": f"forecast_bench.py {man['method_version']}, bench_run.py; runs/bench/{man['benchmark']}/scores.csv",
            "caveats": [f"Only {man['n_dekads']} ten-day periods, one wet season; season rows have under 30"
                        " periods and very wide ranges." if small else f"Only {man['n_dekads']} ten-day periods.",
                        "A per-cell MAE score rewards smooth forecasts, so it can favour a smoother model.",
                        "CHIRPS is not checked against stations here; the score says agreement with CHIRPS.",
                        "Model versions change inside the period and are not split."],
            "groups": ["short"],
            "conditions": [],
            "id_text": {
                "product": label_id,
                "area": f"Jawa, {n_cells} sel 0,25 derajat, skor dirata-ratakan atas sel",
                "variable": "Total curah hujan dasarian (10 hari)", "reference": "CHIRPS v3 (satelit dan penakar)",
                "range": f"bootstrap blok bergerak 95% atas dasarian (blok {man['bootstrap']['block']}, "
                         f"{man['bootstrap']['n']} sampel ulang, sama untuk ketiga produk)",
                "note": "hari dari terbit prakiraan sampai awal dasarian; klimatologi 1991-2020 per dasarian",
                "caveats": [f"Hanya {man['n_dekads']} dasarian, satu musim hujan; baris musim kurang dari 30"
                            " dasarian dan rentangnya sangat lebar." if small else f"Hanya {man['n_dekads']} dasarian.",
                            "Skor MAE per sel menguntungkan prakiraan yang halus, sehingga bisa memihak model yang lebih halus.",
                            "CHIRPS di sini tidak diperiksa terhadap stasiun; skor menunjukkan kecocokan dengan CHIRPS.",
                            "Versi model berganti di dalam periode dan tidak dipisah."],
            },
        })
    return out


ENS_TEXT = {
    "ens": {
        "id": "bench-ens",
        "product": "ECMWF IFS ENS ({m} members, 00 UTC, open data)",
        "product_id": "ECMWF IFS ENS ({m} anggota, 00 UTC, data terbuka)",
        "caveats": ["Scored on the 50 perturbed members; the control member left the open data around 19 May 2026.",
                    "Raw output, no bias correction: the ensemble mean differs from CHIRPS by {bias:+d} %."],
        "pair": ["That bias explains most of its distance to NOAA GEFS: with ENS averaged to 0.5 degree and both "
                 "bias-corrected to CHIRPS, the two score about the same (benchmark 2 variants)."],
        "caveats_id": ["Dinilai pada 50 anggota terganggu; anggota kontrol hilang dari data terbuka sekitar 19 Mei 2026.",
                       "Keluaran mentah tanpa koreksi bias: rata-rata ansambel berbeda {bias:+d} % dari CHIRPS."],
        "pair_id": ["Bias itu menjelaskan sebagian besar selisihnya dengan NOAA GEFS: setelah ENS dirata-ratakan ke "
                    "0,5 derajat dan keduanya dikoreksi bias terhadap CHIRPS, skor keduanya hampir sama (varian "
                    "tolok ukur 2)."],
    },
    "gefs": {
        "id": "bench-gefs",
        "product": "NOAA GEFS ({m} members, 00 UTC, 0.5 degree, open data)",
        "product_id": "NOAA GEFS ({m} anggota, 00 UTC, 0,5 derajat, data terbuka)",
        "caveats": ["Scored from the 0.5 degree output averaged onto the 0.25 degree cells (the 0.25 degree files stop "
                    "at 240 hours), so it is smoother than the other products, which a per-cell score rewards.",
                    "Raw output, no bias correction: the ensemble mean differs from CHIRPS by {bias:+d} %."],
        "pair": ["Its lead over IFS ENS comes mostly from that small bias (IFS ENS is much drier than CHIRPS): with "
                 "ENS averaged to 0.5 degree and both bias-corrected, the two score about the same."],
        "caveats_id": ["Dinilai dari keluaran 0,5 derajat yang dirata-ratakan ke sel 0,25 derajat (berkas 0,25 derajat "
                       "berhenti pada 240 jam), sehingga lebih halus daripada produk lain, yang diuntungkan skor per sel.",
                       "Keluaran mentah tanpa koreksi bias: rata-rata ansambel berbeda {bias:+d} % dari CHIRPS."],
        "pair_id": ["Keunggulannya atas IFS ENS sebagian besar berasal dari bias yang kecil itu (IFS ENS jauh lebih "
                    "kering daripada CHIRPS): setelah ENS dirata-ratakan ke 0,5 derajat dan keduanya dikoreksi bias, "
                    "skor keduanya hampir sama."],
    },
}


def own_bench_ens(run_dir: Path, region: str = "ID-JAW") -> list:
    """runs/bench/<n>/ from bench1_run.py -> one grid per ensemble in it (IFS ENS, and NOAA GEFS from benchmark
    2): season x lead in days, per-cell CRPSS (pooled over cells) against the climatological ensemble, on the
    window all products share."""
    man = json.loads((run_dir / "manifest.json").read_text("utf-8"))
    rows = list(csv.DictReader((run_dir / "scores.csv").open(encoding="utf-8")))
    need = {"product", "region_id", "area_kind", "window", "row_key", "lead", "score", "value", "lo", "hi", "n",
            "flag", "events"}
    if not rows or need - set(rows[0]) or "ens" not in man.get("products", {}):
        raise SystemExit(f"{run_dir}: not a bench1_run.py scores table")
    return [_ens_grid(man, rows, p, region) for p in ENS_TEXT if p in man["products"]]


def _ens_grid(man: dict, rows: list, prod: str, region: str) -> dict:
    pick = {(r["row_key"], int(r["lead"]), r["score"]): r for r in rows
            if r["product"] == prod and r["region_id"] == region and r["area_kind"] == "cell_mean"
            and r["window"] == "common"}
    means = {(r["row_key"], int(r["lead"])): r for r in rows
             if r["product"] == prod + "_mean" and r["region_id"] == region and r["area_kind"] == "cell_mean"
             and r["window"] == "common" and r["score"] == "bias_pct"}
    leads = list(man["leads_days"])
    cells, small = {}, False
    for rk in BENCH_ROWS:
        for ld in leads:
            m = pick.get((rk, ld, "CRPSS"))
            if m is None:
                continue
            v, lo, hi = float(m["value"]), float(m["lo"]), float(m["hi"])
            more = {}
            for key, sc in (("bss50", "BSS_50mm"), ("rpss", "RPSS"), ("spread", "spread_ratio")):
                x = pick.get((rk, ld, sc))
                more[key] = float(x["value"]) if x else None
            cells[f"{rk}-{ld}"] = {"v": v, "lo": lo, "hi": hi, "n": int(m["n"]), "cls": cell_class(v, lo, hi),
                                   "more": more}
            small = small or m["flag"] == "small_n"
    first = f"all-{leads[0]}"
    if first not in cells:
        raise SystemExit(f"{man.get('benchmark')}: {prod} has no all-months row for {region}")
    spread = cells[first]["more"]["spread"]
    b0 = means.get(("all", leads[0]))
    bias = round(float(b0["value"])) if b0 else None
    tx = ENS_TEXT[prod]
    pm = man["products"][prod]
    n_cells = man["regions"][region]["cells"]
    p0, p1 = man["period"]
    b = man["bootstrap"]
    n = man["n_dekads"]
    sp_en = (f"At lead {leads[0]} the ensemble spread is {spread:.2f} times the error of its mean (1 would be right), "
             "so its probabilities are too confident.") if spread is not None else None
    sp_id = (f"Pada lead {leads[0]} sebaran ansambel {spread:.2f} kali galat rata-ratanya (1 berarti tepat), "
             "sehingga peluangnya terlalu yakin.").replace(f"{spread:.2f}", f"{spread:.2f}".replace(".", ",")) \
        if spread is not None else None
    both = all(p in man["products"] for p in ENS_TEXT)
    extra_en = [c.format(bias=bias) for c in tx["caveats"] if bias is not None or "{bias" not in c] \
        + (tx["pair"] if both else [])
    extra_id = [c.format(bias=bias) for c in tx["caveats_id"] if bias is not None or "{bias" not in c] \
        + (tx["pair_id"] if both else [])
    return {
        "id": tx["id"], "product": tx["product"].format(m=pm["members"]),
        "region_id": region,
        "area": f"Java, {n_cells} cells of 0.25 degree, score pooled over cells",
        "variable": "Ten-day rainfall total", "var_std": "rain_10day",
        "reference": "CHIRPS v3 (satellite and gauge)", "period": f"{p0[:7]} to {p1[:7]}",
        "score": "CRPSS", "baseline": "climatology",
        "range": f"95% moving-block bootstrap over ten-day periods (block {b['block']}, {b['n']} resamples, "
                 "shared with the single-forecast grids)",
        "rows": {"kind": "season", "keys": [rk for rk in BENCH_ROWS if any(k.startswith(rk + "-") for k in cells)]},
        "cols": {"kind": "lead", "unit": "day", "keys": leads,
                 "note": "days from issue to the start of the ten days; the climatology is the 30 values of "
                         "1991-2020 for the same ten days, used as an ensemble"},
        "cells": cells,
        "source": f"forecast_bench.py {man['method_version']}, bench1_run.py; runs/bench/{man['benchmark']}/scores.csv",
        "caveats": [f"Only {n} ten-day periods, one wet season; season rows have under 30"
                    " periods and very wide ranges." if small else f"Only {n} ten-day periods."]
                   + ([sp_en] if sp_en else []) + extra_en
                   + ["CHIRPS is not checked against stations here; the score says agreement with CHIRPS.",
                      "Model versions change inside the period and are not split."],
        "groups": ["short"],
        "conditions": [],
        "id_text": {
            "product": tx["product_id"].format(m=pm["members"]),
            "area": f"Jawa, {n_cells} sel 0,25 derajat, skor digabung atas sel",
            "variable": "Total curah hujan dasarian (10 hari)", "reference": "CHIRPS v3 (satelit dan penakar)",
            "range": f"bootstrap blok bergerak 95% atas dasarian (blok {b['block']}, {b['n']} sampel ulang, "
                     "sama dengan kisi prakiraan tunggal)",
            "note": "hari dari terbit prakiraan sampai awal dasarian; klimatologi adalah 30 nilai 1991-2020 untuk "
                    "dasarian yang sama, dipakai sebagai ansambel",
            "caveats": [f"Hanya {n} dasarian, satu musim hujan; baris musim kurang dari 30"
                        " dasarian dan rentangnya sangat lebar." if small else f"Hanya {n} dasarian."]
                       + ([sp_id] if sp_id else []) + extra_id
                       + ["CHIRPS di sini tidak diperiksa terhadap stasiun; skor menunjukkan kecocokan dengan CHIRPS.",
                          "Versi model berganti di dalam periode dan tidak dipisah."],
        },
    }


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
        if r.get("extra"):
            continue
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


def _in_ring(x: float, y: float, ring: list) -> bool:
    c = False
    for i in range(len(ring)):
        x1, y1 = ring[i - 1]
        x2, y2 = ring[i]
        if (y2 > y) != (y1 > y) and x < (x1 - x2) * (y - y2) / (y1 - y2) + x2:
            c = not c
    return c


def box_share(rings: list, bbox: list, box: tuple, step: float = 0.1) -> float:
    """Share of the land in rings (a flat list of outer rings) that lies inside box, by a grid sample."""
    n = k = 0
    y = bbox[1] + step / 2
    while y < bbox[3]:
        x = bbox[0] + step / 2
        while x < bbox[2]:
            if any(_in_ring(x, y, r) for r in rings):
                n += 1
                k += box[0] <= x <= box[2] and box[1] <= y <= box[3]
            x += step
        y += step
    return k / n if n else 0.0


_EXTRA_CACHE: dict = {}


def extra_regions(countries: list) -> tuple:
    """Region entries and parent lists for EXTRA_COUNTRIES (cached: the land sample takes about 2 s)."""
    key = json.dumps([[c["a"], c["b"]] for c in countries if c["a"] in {v[0] for v in EXTRA_COUNTRIES.values()}])
    if key not in _EXTRA_CACHE:
        _EXTRA_CACHE[key] = _extra_regions(countries)
    regs, parents = _EXTRA_CACHE[key]
    return json.loads(json.dumps(regs)), {k: list(v) for k, v in parents.items()}


def _extra_regions(countries: list) -> tuple:
    by = {c["a"]: c for c in countries}
    regs, parents = {}, {}
    for rid, (iso, en, idn) in EXTRA_COUNTRIES.items():
        if iso not in by:
            raise SystemExit(f"{rid}: {iso} not in countries.json")
        c = by[iso]
        shares = {k: box_share(c["p"], c["b"], b) for k, b in BOXES.items()}
        ps = ["MC", "MC-LOOSE"] if shares["MC"] >= BOX_SHARE_MIN else ["TROP"]
        if shares["MC-S"] >= BOX_SHARE_MIN:
            ps.append("MC-S")
        parents[rid] = ps
        regs[rid] = {"label": en, "label_id": idn, "kind": "country", "approximate": False, "extra": True,
                     "definition": f"{en} national boundary (Natural Earth 1:50m)",
                     "definition_id": f"batas negara {idn} (Natural Earth 1:50m)", "note": "",
                     "source": "Natural Earth 1:50m admin-0 (public domain)",
                     "shape": [[[[round(x, NDIG), round(y, NDIG)] for x, y in ring]] for ring in c["p"]],
                     "box_share": {k: round(v, 2) for k, v in shares.items()}}
    return regs, parents


def signal(std: dict):
    """What one finding says about usefulness: 'pos', 'lim', 'neg', or None when it only compares
    products with each other (or cannot be judged)."""
    b, v = std["baseline"], std["verdict"]
    if b in ("climatology", "persistence"):
        return {"better": "pos", "similar": "lim", "mixed": "lim", "worse": "neg"}[v]
    if b == "none":
        return {"skilful": "pos", "limited": "lim", "mixed": "lim", "not_skilful": "neg", "unclear": None}[v]
    return None


def own_signal(o: dict) -> str:
    """A Klimatikal grid: 'pos' if some row beats climatology with its whole range above 0 at the first
    lead; 'neg' if every scored row at the first lead is worse than climatology with its whole range
    below 0 (and no cell anywhere beats it); 'lim' otherwise: better only at later leads, or not shown
    better or worse, like a finding that calls the forecast similar to climatology or mixed."""
    first = o["cols"]["keys"][0]
    at_first = [o["cells"][f"{rk}-{first}"]["cls"] for rk in o["rows"]["keys"] if f"{rk}-{first}" in o["cells"]]
    if "clear" in at_first:
        return "pos"
    if any(c["cls"] == "clear" for c in o["cells"].values()):
        return "lim"
    return "neg" if at_first and all(c == "worse" for c in at_first) else "lim"


def cell_verdict(signals: list, n_items: int, local_pos: bool = True) -> str:
    """local_pos: at least one positive result is on the region itself (not only on a wider area).
    Without it a region is never called useful: a wider box study cannot vouch for one country."""
    if not n_items:
        return "none"                      # no evidence yet
    sig = [x for x in signals if x]
    if not sig:
        return "compare"                   # only comparisons between products
    if "pos" in sig and "neg" not in sig:
        return "useful" if local_pos else "limited"
    if "neg" in sig and "pos" not in sig and "lim" not in sig:
        return "not_useful"
    return "limited"


def evidence_grade(items: list) -> dict:
    """items: dicts with study, year, peer, obs for the findings that carry a signal."""
    studies = {}
    for it in items:
        st = studies.setdefault(it["study"], {"year": it["year"], "peer": it["peer"], "obs": False})
        st["obs"] = st["obs"] or it["obs"]
    n = len(studies)
    peer = sum(st["peer"] for st in studies.values())
    obs = sum(st["obs"] for st in studies.values())
    newest = max((st["year"] for st in studies.values()), default=None)
    if n >= 3 and peer >= 2 and obs >= 2 and newest >= 2020:
        grade = "strong"
    elif (n >= 2 and obs >= 1) or (n == 1 and peer and obs and newest >= 2018):
        grade = "moderate"
    elif n:
        grade = "weak"
    else:
        grade = "none"
    return {"grade": grade, "studies": n, "peer": peer, "obs": obs, "newest": newest}


def descendants(rid: str, parents: dict = PARENTS) -> set:
    out, grew = {rid}, True
    while grew:
        grew = False
        for k, ps in parents.items():
            if k not in out and any(q in out for q in ps):
                out.add(k)
                grew = True
    return out


def ancestors(rid: str, parents: dict = PARENTS) -> set:
    out, todo = set(), list(parents[rid])
    while todo:
        q = todo.pop()
        if q not in out:
            out.add(q)
            todo += parents[q]
    return out


def summary(findings: list, own: list, studies: list, parents: dict = PARENTS) -> dict:
    """The executive grid. Every number in it is a count or a year read off the findings; the verdict
    and grade follow the rules above and are never a skill score."""
    ref_of = {st["study_id"]: st["n"] for st in studies}
    cells = {}
    for rid in SUMMARY_ROWS:
        parts = descendants(rid, parents) - {rid}
        wider = ancestors(rid, parents) - SUMMARY_SKIP
        area = {rid} | wider
        for g in ("short", "subseasonal", "seasonal"):
            fs = [f for f in findings if g in f["groups"] and f["std"]["var"] not in SUMMARY_VARS_OUT
                  and set(f["regions"]) & area]
            os_ = [o for o in own if g in o["groups"] and o["var_std"] not in SUMMARY_VARS_OUT and o["region_id"] in area]
            sig_f = [(f, signal(f["std"])) for f in fs]
            sig_o = [(o, own_signal(o)) for o in os_]
            items = [{"study": f["study_id"], "year": int(f["year"]), "peer": f["status"] in PEER,
                      "obs": f["std"]["ref_type"] in OBS} for f, sg in sig_f if sg]
            items += [{"study": "K-" + o["id"].split("-")[0], "year": OWN_YEAR, "peer": False,
                       "obs": o["reference"].startswith("CHIRPS")} for o, sg in sig_o]
            ev = evidence_grade(items)
            scope = {"local": 0, "wider": 0}
            for f in fs:
                scope["local" if rid in f["regions"] else "wider"] += 1
            for o in os_:
                scope["local" if o["region_id"] == rid else "wider"] += 1
            n_parts = sum(1 for f in findings if g in f["groups"] and f["std"]["var"] not in SUMMARY_VARS_OUT
                          and set(f["regions"]) & parts and not set(f["regions"]) & area) + \
                sum(1 for o in own if g in o["groups"] and o["var_std"] not in SUMMARY_VARS_OUT
                    and o["region_id"] in parts)
            best = None
            for o, sg in sig_o:                       # our own grids first: same method everywhere
                if sg == "pos":
                    first = o["cols"]["keys"][0]
                    rows = [rk for rk in o["rows"]["keys"] if o["cells"].get(f"{rk}-{first}", {}).get("cls") == "clear"]
                    best = {"kind": "own", "id": o["id"], "product": o["product"], "variable": o["variable"],
                            "area": o["area"], "area_id": o.get("id_text", {}).get("area", o["area"]),
                            "rows_kind": o["rows"]["kind"], "rows": rows, "lead": first, "unit": o["cols"]["unit"]}
                    break
            if best is None:
                pos = [f for f, sg in sig_f if sg == "pos"]
                pos.sort(key=lambda f: (f["std"]["lead"]["skill_to"] is None and not f["std"]["skill_months"],
                                        f["status"] not in PEER, -int(f["year"])))
                if pos:
                    f = pos[0]
                    best = {"kind": "finding", "finding_id": f["finding_id"], "ref": ref_of[f["study_id"]],
                            "product": f["product"], "var": f["std"]["var"], "lead": f["std"]["lead"],
                            "months": f["std"]["skill_months"]}
            local_pos = any(sg == "pos" and rid in f["regions"] for f, sg in sig_f) or \
                any(sg == "pos" and o["region_id"] == rid for o, sg in sig_o)
            cells[f"{rid}|{g}"] = {
                "verdict": cell_verdict([sg for _, sg in sig_f] + [sg for _, sg in sig_o], len(fs) + len(os_), local_pos),
                "local_pos": local_pos,
                "evidence": ev, "n_findings": len(fs), "n_own": len(os_), "scope": scope, "n_parts": n_parts,
                "signals": {k: sum(1 for _, sg in sig_f + sig_o if sg == k) for k in ("pos", "lim", "neg")}
                           | {"compare": sum(1 for _, sg in sig_f if sg is None)},
                "best": best,
            }
    return {"rows": list(SUMMARY_ROWS), "groups": [{"key": k, "rows": list(r)} for k, r in SUMMARY_GROUPS],
            "cols": ["short", "subseasonal", "seasonal"], "cells": cells}


def check_parents(rids: set, parents: dict = PARENTS) -> None:
    """Every region has a parent list, parents exist, GLOBAL is the only root and there are no loops."""
    if set(parents) != rids:
        raise SystemExit(f"PARENTS and regions differ: {sorted(set(parents) ^ rids)}")
    for rid, ps in parents.items():
        if not ps and rid != "GLOBAL":
            raise SystemExit(f"region {rid} has no parent")
        for q in ps:
            if q not in rids:
                raise SystemExit(f"region {rid}: unknown parent {q}")
        seen, todo = set(), list(ps)
        while todo:
            q = todo.pop()
            if q == rid:
                raise SystemExit(f"region {rid} is its own ancestor")
            if q not in seen:
                seen.add(q)
                todo += parents[q]


def study_list(findings: list) -> list:
    """One entry per study, numbered by first author then year; each finding gets its study number."""
    by = {}
    for f in findings:
        st = by.setdefault(f["study_id"], {"study_id": f["study_id"], "authors": f["authors"], "year": f["year"],
                                           "title": f["title"], "venue": f["venue"], "doi": f["doi"],
                                           "status": f["status"], "read_from": [], "findings": [], "regions": []})
        for k in ("authors", "year", "title", "venue", "doi", "status"):
            if st[k] != f[k]:
                raise SystemExit(f"{f['finding_id']}: {k} differs from other rows of study {f['study_id']}")
        st["findings"].append(f["finding_id"])
        if f["read_from"] not in st["read_from"]:
            st["read_from"].append(f["read_from"])
        st["regions"] += [r for r in f["regions"] if r not in st["regions"]]
    out = sorted(by.values(), key=lambda st: (st["authors"].lower(), st["year"], st["title"].lower()))
    num = {}
    for i, st in enumerate(out, 1):
        st["n"] = i
        num[st["study_id"]] = i
    for f in findings:
        f["ref"] = num[f["study_id"]]
    return out


def own_layer(seas5_path, aifs_path, bench_dir, bench_ens_dir) -> list:
    return ((own_seas5(seas5_path) if seas5_path else []) + (own_aifs(aifs_path) if aifs_path else [])
            + (own_bench(bench_dir) if bench_dir else []) + (own_bench_ens(bench_ens_dir) if bench_ens_dir else []))


def own_inputs(seas5_path, aifs_path, bench_dir, bench_ens_dir) -> dict:
    return {"seas5_sha256": sha(seas5_path) if seas5_path else None,
            "aifs_sha256": sha(aifs_path) if aifs_path else None,
            "bench_sha256": sha(bench_dir / "scores.csv") if bench_dir else None,
            "bench_ens_sha256": sha(bench_ens_dir / "scores.csv") if bench_ens_dir else None}


def main_own(out_dir: Path = OUT, seas5_path: Path | None = None, aifs_path: Path | None = None,
             bench_dir: Path | None = None, bench_ens_dir: Path | None = None) -> dict:
    """atlas.json with Klimatikal's own grids only (mode own_only); any findings.csv in out_dir is removed."""
    rids = {r["region_id"] for r in csv.DictReader((ATLAS / "regions.csv").open(encoding="utf-8"))}
    own = own_layer(seas5_path, aifs_path, bench_dir, bench_ens_dir)
    if not own:
        raise SystemExit("--own-only needs at least one of --seas5, --aifs, --bench, --bench-ens")
    for o in own:
        if o["region_id"] not in rids:
            raise SystemExit(f"{o['id']}: unknown region_id {o['region_id']}")
    doc = {"version": VERSION, "mode": "own_only",
           "inputs": own_inputs(seas5_path, aifs_path, bench_dir, bench_ens_dir),
           "counts": {"findings": 0, "studies": 0, "own": len(own)},
           "findings": [], "studies": [], "regions": {},
           "metrics": {k: {"family": v[0], "unit": v[1]} for k, v in METRICS.items()},
           "own": own}
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "atlas.json").write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), "utf-8")
    (out_dir / "findings.csv").unlink(missing_ok=True)
    return doc


def main(findings_path: Path, out_dir: Path = OUT, id_path: Path | None = None,
         seas5_path: Path | None = None, aifs_path: Path | None = None, bench_dir: Path | None = None,
         bench_ens_dir: Path | None = None, preview: bool = False) -> dict:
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
    countries = json.loads(COUNTRIES.read_text("utf-8"))
    extra, extra_parents = extra_regions(countries)
    regions.update(extra)
    parents = dict(PARENTS, **extra_parents)
    check_parents(set(regions), parents)
    for rid in regions:
        regions[rid]["parents"] = parents[rid]
    findings = load_findings(findings_path, set(regions))
    if id_path:
        apply_id(findings, regions, id_path)
    studies = study_list(findings)
    own = own_layer(seas5_path, aifs_path, bench_dir, bench_ens_dir)
    for o in own:
        if o["region_id"] not in regions:
            raise SystemExit(f"{o['id']}: unknown region_id {o['region_id']}")
    used = {i for f in findings for i in f["regions"]}
    for rid in regions:
        regions[rid]["n"] = sum(rid in f["regions"] for f in findings)
    doc = {
        "version": VERSION,
        "inputs": {"findings_sha256": sha(findings_path), "regions_sha256": sha(ATLAS / "regions.geojson"),
                   "countries_sha256": sha(COUNTRIES),
                   "id_text_sha256": sha(id_path) if id_path else None,
                   "seas5_sha256": sha(seas5_path) if seas5_path else None,
                   "aifs_sha256": sha(aifs_path) if aifs_path else None,
                   "bench_sha256": sha(bench_dir / "scores.csv") if bench_dir else None,
                   "bench_ens_sha256": sha(bench_ens_dir / "scores.csv") if bench_ens_dir else None},
        "counts": {"findings": len(findings), "studies": len({f["study_id"] for f in findings}),
                   "regions_used": len(used),
                   "full_text": sum(f["read_from"] != "abstract" for f in findings),
                   "checked_by_person": sum(f["checked"] == "yes" for f in findings)},
        "bbox": list(BBOX),
        "regions": regions,
        "findings": findings,
        "studies": studies,
        "metrics": {k: {"family": v[0], "unit": v[1]} for k, v in METRICS.items()},
        "own": own,
        "summary": summary(findings, own, studies, parents),
        "land": land(countries),
        "geometry_meta": geo.get("metadata", {}),
    }
    unchecked = sum(f["checked"] != "yes" for f in findings)
    if out_dir.resolve() == OUT.resolve() and unchecked and not preview:
        raise SystemExit(f"{unchecked} findings are not checked by a person; the site folder's atlas.json is "
                         "committed, so write them elsewhere, use --own-only, or pass --preview for a local look")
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
    opt = {}
    own_only, preview = "--own-only" in args, "--preview" in args
    args = [x for x in args if x not in ("--own-only", "--preview")]
    for flag in ("--id", "--seas5", "--aifs", "--bench", "--bench-ens"):
        if flag in args:
            i = args.index(flag)
            if i + 1 >= len(args):
                sys.exit(__doc__)
            opt[flag] = Path(args[i + 1])
            del args[i:i + 2]
    if own_only:
        if len(args) > 1:
            sys.exit(__doc__)
        d = main_own(Path(args[0]) if args else OUT, opt.get("--seas5"), opt.get("--aifs"), opt.get("--bench"),
                     opt.get("--bench-ens"))
        print(json.dumps(d["counts"]))
        sys.exit(0)
    if len(args) not in (1, 2):
        sys.exit(__doc__)
    d = main(Path(args[0]), Path(args[1]) if len(args) == 2 else OUT, opt.get("--id"), opt.get("--seas5"),
             opt.get("--aifs"), opt.get("--bench"), opt.get("--bench-ens"), preview)
    print(json.dumps(d["counts"]))
