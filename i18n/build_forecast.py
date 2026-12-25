#!/usr/bin/env python3
"""Write the Indonesian forecast approach finder page from the English one.

    python3 i18n/build_forecast.py            # from klimatikal/

web/en/product/forecast-services/index.html is the source. Every element that carries a
data-id="..." attribute has its Indonesian text there; this script writes
web/id/product/forecast-services/index.html with that text in place, so the Indonesian page is
real, readable HTML at its own address (the interactive guide, forecast.js, still translates the
content it draws by itself from <html data-lang>, which each page now fixes in its markup).

Edit the English file, never the Indonesian one. i18n/test_urls.py checks the two agree.
"""
from __future__ import annotations

import html as H
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EN = ROOT / "web" / "en" / "product" / "forecast-services" / "index.html"
ID = ROOT / "web" / "id" / "product" / "forecast-services" / "index.html"
SITE = "https://klimatikal.com"
PATH = "/product/forecast-services/"


def head_urls(s: str, lang: str) -> str:
    en, idu = f"{SITE}/en{PATH}", f"{SITE}/id{PATH}"
    own = en if lang == "en" else idu
    s = re.sub(r'(<link rel="canonical" href=")[^"]*"', lambda m: m.group(1) + own + '"', s, count=1)
    s = re.sub(r'(<meta property="og:url" content=")[^"]*"', lambda m: m.group(1) + own + '"', s, count=1)
    s = re.sub(r'<link rel="alternate" hreflang="[^"]*" href="[^"]*">\n', "", s)
    s = re.sub(r'<meta property="og:locale[^>]*>\n', "", s)
    alt = (f'<link rel="alternate" hreflang="id" href="{idu}">\n<link rel="alternate" hreflang="en" href="{en}">\n'
           f'<link rel="alternate" hreflang="x-default" href="{en}">\n')
    m = re.search(r'<link rel="canonical"[^>]*>\n', s)
    s = s[:m.end()] + alt + s[m.end():]
    loc, other = ("en_US", "id_ID") if lang == "en" else ("id_ID", "en_US")
    m = re.search(r'<meta property="og:url"', s)
    return s[:m.start()] + f'<meta property="og:locale" content="{loc}">\n<meta property="og:locale:alternate" content="{other}">\n' + s[m.start():]


def to_indonesian(src: str) -> str:
    s = src.replace('<html lang="en" data-lang="en">', '<html lang="id" data-lang="id">')
    n_before = len(re.findall(r'\bdata-id="', s))
    done = 0

    def void_tag(m):                       # <meta ... data-id="X" content="Y"> : content becomes X
        nonlocal done
        tag = m.group(0)
        val = re.search(r'\bdata-id="([^"]*)"', tag).group(1)
        done += 1
        return re.sub(r'\bcontent="[^"]*"', lambda _: 'content="%s"' % val, tag, count=1)

    s = re.sub(r"<meta\b[^>]*\bdata-id=\"[^\"]*\"[^>]*>", void_tag, s)

    def element(m):                        # <tag ... data-id="X">anything</tag> : anything becomes X
        nonlocal done
        done += 1
        return "<%s%s>%s</%s>" % (m.group(1), m.group(2), H.unescape(m.group(3)), m.group(1))

    s = re.sub(r'<([a-z0-9]+)(\b[^>]*\bdata-id="([^"]*)"[^>]*)>.*?</\1>', element, s, flags=re.S)
    assert done == n_before, f"{done} of {n_before} data-id elements translated"
    # the canvas label is held in data-idlabel
    m = re.search(r'data-idlabel="([^"]*)"', s)
    s = re.sub(r'aria-label="[^"]*"( data-idlabel)', lambda x: 'aria-label="%s"%s' % (m.group(1), x.group(1)), s, count=1) if m else s
    s = s.replace('aria-label="Klimatikal home"', 'aria-label="Beranda Klimatikal"')
    return head_urls(s, "id")


def main() -> int:
    en = head_urls(EN.read_text("utf-8"), "en")
    out = to_indonesian(en)
    changed = []
    for path, text in ((EN, en), (ID, out)):
        old = path.read_text("utf-8") if path.exists() else None
        if old != text:
            changed.append(path)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, "utf-8")
    for p in changed:
        print("wrote", p.relative_to(ROOT))
    return 0


if __name__ == "__main__":
    sys.exit(main())
