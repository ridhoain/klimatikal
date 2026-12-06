"""The /en/ + /id/ URL scheme: pages, links, canonical/hreflang addresses and the old-URL redirects."""
import re
from pathlib import Path

import langpaths

WEB = Path(__file__).resolve().parent.parent / "web"
SITE = "https://klimatikal.com"
SKIP = ("data", "radar", "brand", "geo")


def pages():
    return [p for p in sorted(WEB.rglob("*.html")) if p.relative_to(WEB).parts[0] not in SKIP]


def url_of(p: Path) -> str:
    rel = p.relative_to(WEB).as_posix()
    return "/" + rel.removesuffix("index.html")


def redirects():
    rules = []
    for line in (WEB / "_redirects").read_text().splitlines():
        line = line.strip()
        if line and not line.startswith("#"):
            src, dst, code = line.split()
            rules.append((src, dst, code))
    return rules


def test_every_translated_page_exists_in_both_languages():
    for lang, other in (("id", "en"), ("en", "id")):
        for p in (WEB / lang).rglob("index.html"):
            twin = WEB / other / p.relative_to(WEB / lang)
            assert twin.exists(), f"{p.relative_to(WEB)} has no {other} twin"


def test_no_page_links_to_a_retired_root_address():
    bad = []
    for p in pages():
        html = p.read_text("utf-8")
        for m in langpaths.PAGE_LINK.finditer(html):
            bad.append(f"{p.relative_to(WEB)}: {m.group(0)}")
    assert not bad, "links must carry /en/ or /id/ (use langpaths.localise):\n" + "\n".join(bad[:20])


def test_canonical_and_og_url_match_the_page_address():
    bad = []
    for p in pages():
        if not p.relative_to(WEB).parts[0] in ("id", "en"):
            continue
        html = p.read_text("utf-8")
        for pat in (r'<link rel="canonical" href="([^"]+)"', r'<meta property="og:url" content="([^"]+)"'):
            m = re.search(pat, html)
            if m and m.group(1) != SITE + url_of(p):
                bad.append(f"{p.relative_to(WEB)}: {m.group(1)}")
    assert not bad, bad


def test_html_lang_matches_the_prefix():
    for p in pages():
        top = p.relative_to(WEB).parts[0]
        if top in ("id", "en"):
            assert f'<html lang="{top}"' in p.read_text("utf-8"), p.relative_to(WEB)


def test_hreflang_alternates_point_at_real_pages():
    bad = []
    for p in pages():
        for href in re.findall(r'<link rel="alternate" hreflang="[^"]+" href="([^"]+)"', p.read_text("utf-8")):
            assert href.startswith(SITE), (p, href)
            path = href[len(SITE):]
            if not (WEB / path.lstrip("/") / "index.html").exists():
                bad.append(f"{p.relative_to(WEB)} -> {path}")
    assert not bad, bad


def test_redirects_are_permanent_land_on_real_pages_and_shadow_nothing():
    rules = redirects()
    assert rules
    for src, dst, code in rules:
        assert code == "301", (src, code)
        assert (WEB / dst.lstrip("/") / "index.html").exists(), f"{src} -> {dst} does not exist"
        assert dst.split("/")[1] in ("id", "en"), f"{src} should land on a prefixed page"
        if src.endswith("/"):
            assert not (WEB / src.lstrip("/") / "index.html").exists(), f"{src} still has a page, so the redirect would hide it"


def test_every_moved_section_has_redirects_for_its_old_pages():
    sources = {s for s, _, _ in redirects()}
    for lang in ("id", "en"):
        for p in (WEB / lang).rglob("index.html"):
            logical = "/" + p.parent.relative_to(WEB / lang).as_posix() + "/"
            if any(logical.startswith(f"/{m}/") or logical == f"/{m}/" for m in langpaths.MOVED):
                assert logical in sources, f"old address {logical} has no redirect"


def test_sitemap_lists_each_translated_page_with_alternates():
    xml = (WEB / "sitemap.xml").read_text()
    for p in (WEB / "id").rglob("index.html"):
        path = "/" + p.relative_to(WEB / "id").as_posix().removesuffix("index.html")
        for lang in ("id", "en"):
            assert f"<loc>{SITE}/{lang}{path}</loc>" in xml, path
    assert "<loc>https://klimatikal.com/atlas-cuaca/</loc>" not in xml and "<loc>https://klimatikal.com/contact-us/</loc>" not in xml
