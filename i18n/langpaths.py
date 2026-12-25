"""Where pages live: every translated page has an explicit language prefix, /en/ or /id/.

    /en/atlas-cuaca/cens/      English
    /id/atlas-cuaca/cens/      Indonesian

Source pages and the menu (i18n/nav.json) are written with the plain, language-less path
(/atlas-cuaca/cens/). `localise()` turns those into the prefixed address for one language.

MOVED lists the sections that have both languages. Their old root addresses (/atlas-cuaca/,
/analysis/, /contact-us/, /about-us/, /about-us/ainur-ridho/, /privacy/, /product/forecast-services/)
no longer hold a page: they are 301-redirected by web/_redirects. Assets that stay at the old path
(atlas.css, photos/, analysis data, contact.js, forecast.js, the profile photo) are never rewritten,
because a page link ends in "/".
Not language-prefixed: the weather map at / (the app itself, and the hreflang entry point) and
404.html (one file serves every missing address, so it carries both languages).
"""
from __future__ import annotations

import re

LANGS = ("id", "en")
MOVED = ("atlas-cuaca", "analysis", "contact-us", "about-us", "privacy", "product/forecast-services", "product", "fun")

_SECTIONS = "|".join(re.escape(s) for s in MOVED)
# href="/atlas-cuaca/cens/"   href="/analysis/#top"   "item": "https://klimatikal.com/atlas-cuaca/"
PAGE_LINK = re.compile(
    r'(?P<lead>href=|"item": |"url": )(?P<q>["\'])(?P<site>https://klimatikal\.com)?'
    r'/(?P<section>' + _SECTIONS + r')/(?P<rest>(?:[a-z0-9-]+/)*)(?P<frag>#[^"\']*)?(?P=q)'
)


def localise(html: str, lang: str) -> str:
    """Point every link to a moved page at its /<lang>/ address."""
    assert lang in LANGS, lang

    def fix(m):
        return (f'{m["lead"]}{m["q"]}{m["site"] or ""}/{lang}/{m["section"]}/{m["rest"]}'
                f'{m["frag"] or ""}{m["q"]}')

    return PAGE_LINK.sub(fix, html)


# The language switch is two flags and no text: Indonesia for Bahasa Indonesia, the United Kingdom
# for English. The words live in aria-label/title, so screen readers and tooltips still say them.
FLAGS = {"id": ("Bahasa Indonesia", "/brand/flag-id.svg"), "en": ("English", "/brand/flag-gb.svg")}


def switch_html(here: str, id_url: str, en_url: str) -> str:
    """The <span class="lang"> switch for a page in language `here`."""
    urls = {"id": id_url, "en": en_url}
    links = ""
    for lang in LANGS:
        name, flag = FLAGS[lang]
        cur = ' aria-current="true"' if lang == here else ""
        links += (f'<a href="{urls[lang]}" hreflang="{lang}" title="{name}" aria-label="{name}"{cur}>'
                  f'<img src="{flag}" alt="" width="22" height="15"></a>')
    return f'<span class="lang" role="group" aria-label="Language">{links}</span>'


def strip_prefix(path: str) -> str:
    """'/id/about-us/x/' -> '/about-us/x/' (a page's language-less address)."""
    for lang in LANGS:
        if path.startswith(f"/{lang}/"):
            return path[len(lang) + 1:]
    return path
