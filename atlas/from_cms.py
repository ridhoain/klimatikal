#!/usr/bin/env python3
"""CMS export -> atlas/phenomena/<slug>.json, ready for atlas/build_site.py.

    python3 atlas/from_cms.py --url https://<cms-host>/atlas-export.json
    python3 atlas/from_cms.py --file export.json [--out DIR]

The CMS holds only text and numbers. Repo-held fields (`diagram`, `photo`) are
merged back in from the existing atlas/phenomena/<slug>.json with the same slug,
so animated figures survive text edits. Consequences, reported as warnings:

  * a CMS entry with no repo file (or a repo file without a diagram) builds as a
    text-only page, with no animation. Add the diagram in the repo to change that.
  * a repo file that is not in the export is left untouched (still built).
  * a photo uploaded in the CMS is downloaded to web/atlas-cuaca/photos/ and replaces
    the repo's photo; a photo set only in the repo is kept.
  * curator_notes always stay as they are in the repo.

Do not change a slug in the CMS: the diagram is looked up by slug.
Needs no packages.
"""
import argparse, hashlib, json, sys, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PHEN = ROOT / "atlas" / "phenomena"
PHOTOS = ROOT / "web" / "atlas-cuaca" / "photos"
REPO_HELD = ("diagram", "photo")
OPTIONAL_PAIRS = ("summary", "scientific", "caveat", "local_knowledge")


def load(args):
    if args.url:
        req = urllib.request.Request(args.url, headers={"User-Agent": "atlas-build"})
        return json.load(urllib.request.urlopen(req, timeout=30))
    return json.load(open(args.file, encoding="utf-8"))


def fetch_photo(url, slug, photos_dir):
    """Download a CMS photo into web/atlas-cuaca/photos/ under a stable, content-hashed name."""
    req = urllib.request.Request(url, headers={"User-Agent": "atlas-build"})
    blob = urllib.request.urlopen(req, timeout=60).read()
    ext = Path(urllib.parse.urlparse(url).path).suffix.lower() or ".jpg"
    if ext not in (".jpg", ".jpeg", ".png", ".webp"):
        ext = ".jpg"
    name = f"{slug}-{hashlib.sha1(blob).hexdigest()[:8]}{ext}"
    photos_dir.mkdir(parents=True, exist_ok=True)
    dest = photos_dir / name
    if not dest.exists():
        dest.write_bytes(blob)
    return name, len(blob)


def convert(e, old, photos_dir=PHOTOS):
    d, slug = e["data"], e["slug"]
    r = {"id": slug, "status": "reviewed" if e["status"] == "published" else "draft"}
    for k in ("name_id", "name_local", "name_en", "scale", "documentation"):
        r[k] = d.get(k)
    r["place"] = {"id": d["place_id"], "en": d["place_en"]}
    r["lat"], r["lon"] = d["lat"], d["lon"]
    for p in OPTIONAL_PAIRS:
        if d.get(f"{p}_id") or d.get(f"{p}_en"):
            r[p] = {"id": d.get(f"{p}_id", ""), "en": d.get(f"{p}_en", "")}
        elif p == "local_knowledge":
            r[p] = None
    r["sources"] = d.get("sources", [])
    # curator_notes are internal and never leave the CMS export: keep the repo's own
    if "curator_notes" in d:
        r["curator_notes"] = [n["note"] for n in d["curator_notes"]]
    else:
        notes = old.get("curator_notes", [])
        r["curator_notes"] = notes if isinstance(notes, list) else [notes]
    for k in REPO_HELD:
        if old.get(k):
            r[k] = old[k]
        elif k == "photo":
            r[k] = None
    if d.get("photo_url"):  # a photo uploaded in the CMS replaces the repo's
        missing = [k for k in ("photo_alt", "photo_credit", "photo_licence") if not str(d.get(k) or "").strip()]
        if missing:
            raise SystemExit(f"{slug}: photo is missing {', '.join(missing)} (the CMS should have blocked publishing)")
        name, size = fetch_photo(d["photo_url"], slug, photos_dir)
        r["photo"] = {"file": name, "alt": d["photo_alt"].strip(), "credit": d["photo_credit"].strip(), "licence": d["photo_licence"].strip()}
        if size > 400_000:
            print(f"  note: {slug} photo is {size // 1000} KB; the Atlas guide asks for about 300 KB or less")
    return r


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--url")
    g.add_argument("--file")
    ap.add_argument("--out", default=str(PHEN))
    args = ap.parse_args()

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    entries = load(args).get("content", {}).get("phenomena", [])
    if not entries:
        sys.exit("export has no phenomena: refusing to continue (the CMS may be down or empty)")

    seen = set()
    for e in entries:
        slug = e["slug"]
        seen.add(slug)
        old_p = PHEN / f"{slug}.json"
        existed = old_p.exists()  # before writing: --out may be the repo folder itself
        old = json.loads(old_p.read_text("utf-8")) if existed else {}
        r = convert(e, old, PHOTOS)
        (out / f"{slug}.json").write_text(json.dumps(r, indent=2, ensure_ascii=False) + "\n", "utf-8")
        note = ""
        if not existed:
            note = "  WARNING: new entry, no repo file: text-only page (no diagram, no photo)"
        elif not old.get("diagram"):
            note = "  WARNING: no diagram in the repo file: text-only page (no animation)"
        print(f"wrote {slug}{note}")

    for f in sorted(PHEN.glob("*.json")):
        if f.stem not in seen:
            print(f"WARNING: {f.stem} is in the repo but not in the CMS export; kept as is")


if __name__ == "__main__":
    main()
