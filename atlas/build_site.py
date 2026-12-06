#!/usr/bin/env python3
"""Build the whole Atlas Cuaca section: Indonesian + English pages and the sitemap.

    python3 atlas/build_site.py            # from klimatikal/

Three steps, in order:
  1. atlas/build_atlas.py   atlas/phenomena/*.json -> atlas/.build/ (bilingual pages)
  2. sync                   copy those pages into i18n/src/atlas-cuaca/, the bilingual
                            source i18n/build.py reads (stale entry folders are removed),
                            and write English title/description for entries that
                            i18n/meta.en.json does not cover (i18n/meta.generated.en.json)
  3. i18n/build.py          split into web/id/atlas-cuaca/ (id) and web/en/atlas-cuaca/ (en),
                            hreflang, sitemap.

Needs no packages. Pass --with-drafts to build_atlas.py through the environment
variable ATLAS_BUILD_ARGS if you want draft pages (default: none).
"""
import json, os, shutil, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "atlas" / ".build"      # build_atlas.py writes the bilingual pages here
SRC = ROOT / "i18n" / "src" / "atlas-cuaca"
PHEN = ROOT / "atlas" / "phenomena"
META_EN = ROOT / "i18n" / "meta.en.json"
GEN = ROOT / "i18n" / "meta.generated.en.json"


def run(*cmd):
    print("$", " ".join(str(c) for c in cmd))
    subprocess.run([str(c) for c in cmd], cwd=ROOT, check=True)


def pages():
    """index.html and <slug>/index.html that build_atlas.py just wrote."""
    out = {"": OUT / "index.html"}
    for d in sorted(OUT.iterdir()):
        if d.is_dir() and (d / "index.html").exists():
            out[d.name] = d / "index.html"
    return out


def first_sentence(text, limit=300):
    text = " ".join((text or "").split())
    cut = text.find(". ")
    text = text[: cut + 1] if 0 < cut < limit else text[:limit]
    return text


def main():
    run(sys.executable, ROOT / "i18n" / "nav.py")
    run(sys.executable, ROOT / "atlas" / "build_atlas.py", *os.environ.get("ATLAS_BUILD_ARGS", "").split())

    built = pages()
    SRC.mkdir(parents=True, exist_ok=True)
    for slug, html in built.items():
        dest = SRC / slug / "index.html" if slug else SRC / "index.html"
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(html, dest)
    for d in SRC.iterdir():
        if d.is_dir() and d.name not in built:
            print("removing stale", d.relative_to(ROOT))
            shutil.rmtree(d)

    hand = json.loads(META_EN.read_text("utf-8"))
    gen = {}
    for slug in built:
        key = f"atlas-cuaca/{slug}/" if slug else "atlas-cuaca/"
        if not slug or key in hand:
            continue
        e = json.loads((PHEN / f"{slug}.json").read_text("utf-8"))
        name = e.get("name_en") or e["name_id"]
        desc = ((e.get("summary") or {}).get("en") or first_sentence((e.get("scientific") or {}).get("en")))
        gen[key] = {"title": f"{name} · Atlas Cuaca · Klimatikal", "description": desc}
    if gen:
        GEN.write_text(json.dumps(gen, indent=2, ensure_ascii=False) + "\n", "utf-8")
        print("English metadata generated for:", ", ".join(gen))
    elif GEN.exists():
        GEN.unlink()

    run(sys.executable, ROOT / "i18n" / "build.py")


if __name__ == "__main__":
    main()
