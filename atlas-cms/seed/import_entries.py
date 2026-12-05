"""Fill atlas-cms/seed/atlas.json `content` from atlas/phenomena/*.json (repo -> CMS, one-off import).
Run from the klimatikal folder: python3 atlas-cms/seed/import_entries.py
Diagrams, photos stay in the repo; the CMS holds text only."""
import json, glob
ROOT = __import__("os").path.dirname(__file__)
SEED = ROOT + "/atlas.json"
PAIRS = ["place", "summary", "scientific", "caveat", "local_knowledge"]
seed = json.load(open(SEED))
content = []
for f in sorted(glob.glob(ROOT + "/../../atlas/phenomena/*.json")):
    e = json.load(open(f))
    data = {k: e[k] for k in ("name_id", "name_en", "name_local", "scale", "documentation", "lat", "lon",
                              "local_knowledge_source") if e.get(k) is not None}
    for p in PAIRS:
        v = e.get(p)
        if v:
            data[f"{p}_id"], data[f"{p}_en"] = v["id"], v["en"]
    if e.get("sources"):
        data["sources"] = [{k: v for k, v in s.items() if v} for s in e["sources"]]
    if e.get("curator_notes"):
        cn = e["curator_notes"]
        data["curator_notes"] = [{"note": n} for n in ([cn] if isinstance(cn, str) else cn)]
    content.append({"id": e["id"], "slug": e["id"],
                    "status": "published" if e["status"] == "reviewed" else "draft", "data": data})
seed["content"] = {"phenomena": content}
json.dump(seed, open(SEED, "w"), indent=2, ensure_ascii=False)
print(len(content), "entries imported")
