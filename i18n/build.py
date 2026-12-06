#!/usr/bin/env python3
"""Build separate Indonesian and English pages from the bilingual sources.

    python3 i18n/build.py            # from klimatikal/

Sources in i18n/src/ hold both languages in one file, as paired elements:
    <span lang="id">…</span><span lang="en">…</span>
For each source page this writes
    web/id/<path>/index.html     Indonesian
    web/en/<path>/index.html     English
and each page declares its own <html lang>, canonical URL and hreflang
alternates. Edit the files in i18n/src/ (and i18n/meta.en.json), never the
generated pages. Also rewrites web/sitemap.xml.
"""
import hashlib, json, re, sys
from pathlib import Path

import langpaths

ROOT = Path(__file__).resolve().parent.parent
SRC, WEB = ROOT / "i18n" / "src", ROOT / "web"
SITE = "https://klimatikal.com"
LANGS = ("id", "en")
LOCALE = {"id": "id_ID", "en": "en_US"}
META_EN = json.loads((ROOT / "i18n" / "meta.en.json").read_text("utf-8"))
# Optional, generated (atlas/build_site.py): English title and description for
# Atlas entries that come from the CMS. Hand-written meta.en.json always wins.
_GEN = ROOT / "i18n" / "meta.generated.en.json"
if _GEN.exists():
    META_EN = {**json.loads(_GEN.read_text("utf-8")), **META_EN}
# Elements that carry a lang pair in the sources.
PAIRED = re.compile(r'<(/?)(span|button|text)\b([^>]*)>')


def url_of(rel: str, lang: str) -> str:
    return "/" + lang + "/" + rel.replace("index.html", "")


def strip_other(html: str, keep: str) -> str:
    """Drop every paired element whose lang is the other language (nesting-safe)."""
    drop = "en" if keep == "id" else "id"
    out, pos, skip = [], 0, None
    for m in PAIRED.finditer(html):
        closing, tag, attrs = m.group(1), m.group(2), m.group(3)
        if not closing and not attrs.rstrip().endswith("/"):
            if skip is None:
                if re.search(r'\blang="%s"' % drop, attrs):
                    out.append(html[pos:m.start()]); skip = [tag, 1]
            elif tag == skip[0]:
                skip[1] += 1
        elif closing and skip is not None and tag == skip[0]:
            skip[1] -= 1
            if skip[1] == 0:
                pos, skip = m.end(), None
    if skip is not None:
        sys.exit("unbalanced <%s lang=%s> element" % (skip[0], drop))
    out.append(html[pos:])
    return "".join(out)


def set_meta(html: str, lang: str, rel: str) -> str:
    url = SITE + url_of(rel, lang)
    if lang == "en":
        m = META_EN.get(rel.replace("index.html", ""), {})
        if "title" in m:
            html = re.sub(r"<title>[^<]*</title>", "<title>%s</title>" % m["title"], html, count=1)
            html = re.sub(r'(<meta property="og:title" content=")[^"]*', r"\g<1>" + m["title"], html, count=1)
        if "description" in m:
            html = re.sub(r'(<meta name="description" content=")[^"]*', r"\g<1>" + m["description"], html, count=1)
            html = re.sub(r'(<meta property="og:description" content=")[^"]*', r"\g<1>" + m["description"], html, count=1)
        else:
            print("  ! no English description for", rel)
    # Links to other translated pages stay inside this language's tree.
    html = langpaths.localise(html, lang)
    html = re.sub(r'(<link rel="canonical" href=")[^"]*', r"\g<1>" + url, html, count=1)
    html = re.sub(r'(<meta property="og:url" content=")[^"]*', r"\g<1>" + url, html, count=1)
    alt = "".join('<link rel="alternate" hreflang="%s" href="%s%s">\n' % (l, SITE, url_of(rel, l)) for l in LANGS)
    alt += '<link rel="alternate" hreflang="x-default" href="%s%s">\n' % (SITE, url_of(rel, "id"))
    html = re.sub(r'(<link rel="canonical"[^>]*>\n)', lambda x: x.group(1) + alt, html, count=1)
    loc = '<meta property="og:locale" content="%s">\n' % LOCALE[lang]
    loc += '<meta property="og:locale:alternate" content="%s">\n' % LOCALE["en" if lang == "id" else "id"]
    return re.sub(r'(<meta property="og:type"[^>]*>\n)', lambda x: x.group(1) + loc, html, count=1)


def switcher(rel: str, lang: str) -> str:
    links = "".join(
        '<a href="%s" hreflang="%s"%s>%s</a>' % (url_of(rel, l), l, ' aria-current="true"' if l == lang else "", l.upper())
        for l in LANGS)
    return '<span class="lang" role="group" aria-label="Language">%s</span>' % links


def build_page(path: Path) -> list:
    rel = path.relative_to(SRC).as_posix()
    source = path.read_text("utf-8")
    atlas_js = WEB / "atlas-cuaca" / "atlas.js"
    ver = hashlib.md5(atlas_js.read_bytes()).hexdigest()[:10]
    written = []
    for lang in LANGS:
        html = strip_other(source, lang)
        html = re.sub(r'<html lang="[a-z]+"[^>]*>', '<html lang="%s" data-lang="%s">' % (lang, lang), html, count=1)
        # Language is fixed by the URL now: drop the pick-on-first-paint script.
        html = re.sub(r"<script>\s*/\* Language is chosen before first paint.*?</script>\n?", "", html, count=1, flags=re.S)
        html = re.sub(r"(/atlas-cuaca/atlas\.js\?v=)[0-9a-f]+", r"\g<1>" + ver, html)
        html = set_meta(html, lang, rel)
        # After set_meta, which rewrites atlas links in the English tree.
        html = re.sub(r'<span class="lang"[^>]*>.*?</span>', lambda _: switcher(rel, lang), html, count=1, flags=re.S)
        out = WEB / url_of(rel, lang).lstrip("/") / "index.html"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(html, "utf-8")
        written.append(url_of(rel, lang))
    return written


def sitemap(generated: set) -> None:
    """Every page, with hreflang alternates for the ones that exist in both languages.

    `generated` holds the language-less paths of pages built from i18n/src (their x-default is
    Indonesian, as before); a hand-written pair such as the contact page has an English x-default."""
    single, pairs = [], {}
    for p in sorted(WEB.rglob("index.html")):
        rel = p.relative_to(WEB).as_posix()
        top = rel.split("/")[0]
        if top in ("data", "radar", "brand", "geo"):
            continue
        if top in LANGS:
            pairs.setdefault(rel[len(top) + 1:], set()).add(top)
        else:
            single.append("/" + rel.replace("index.html", ""))
    entries = []   # (sort key, xml)
    for u in single:
        entries.append((u, "  <url>\n    <loc>%s%s</loc>\n  </url>\n" % (SITE, u)))
    for rest, langs in pairs.items():
        path = "/" + rest.replace("index.html", "")
        if langs != set(LANGS):
            print("  ! %s exists in only %s" % (path, ", ".join(sorted(langs))))
        default = "id" if rest in generated else "en"
        for lang in LANGS:
            if lang not in langs:
                continue
            x = "  <url>\n    <loc>%s/%s%s</loc>\n" % (SITE, lang, path)
            if langs == set(LANGS):
                for l in LANGS:
                    x += '    <xhtml:link rel="alternate" hreflang="%s" href="%s/%s%s"/>\n' % (l, SITE, l, path)
                x += '    <xhtml:link rel="alternate" hreflang="x-default" href="%s/%s%s"/>\n' % (SITE, default, path)
            entries.append((path + ("0" if lang == "id" else "1"), x + "  </url>\n"))
    body = [x for _, x in sorted(entries, key=lambda e: e[0])]
    xml = ('<?xml version="1.0" encoding="UTF-8"?>\n'
           '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
           + "".join(body) + "</urlset>\n")
    (WEB / "sitemap.xml").write_text(xml, "utf-8")


if __name__ == "__main__":
    import build_forecast
    import nav
    build_forecast.main()      # web/id/product/forecast-services from the English page
    nav.sync()
    generated = set()
    for page in sorted(SRC.rglob("index.html")):
        for u in build_page(page):
            print("wrote", u)
        generated.add(page.relative_to(SRC).as_posix())
    sitemap(generated)
    print("wrote /sitemap.xml")
