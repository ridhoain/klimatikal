"""Tests for nav.py: the one menu definition and the pages that carry it."""
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import langpaths  # noqa: E402
import nav  # noqa: E402


def hrefs(html):
    """The menu's links without their /en/ or /id/ prefix, so flavours can be compared."""
    return [langpaths.strip_prefix(h) for h in re.findall(r'<a href="([^"]+)"', html)]


def test_every_flavour_lists_the_same_pages_in_the_same_order():
    expected = ["/", "/atlas-cuaca/", "/analysis/", "/product/", "/product/forecast-services/", "/product/forecast-evaluation/", "/about-us/", "/contact-us/"]
    for flavour in ("paired", "english", "indonesian"):
        assert hrefs(nav.render(flavour)) == expected, flavour
    assert hrefs(nav.render("map")) == expected[1:]          # the map page is the Weather map


def test_paired_labels_carry_both_languages_and_the_switcher_has_buttons():
    out = nav.render("paired")
    assert '<span lang="id">Peta cuaca</span><span lang="en">Weather map</span>' in out
    assert 'data-set-lang="id" aria-pressed="true"' in out and 'data-set-lang="en"' in out


def test_the_language_switch_is_plain_links_to_the_two_pages_and_marks_the_current_one():
    assert "data-set-lang" not in nav.render("english") and 'class="lang"' not in nav.render("english")
    out = nav.render("indonesian", switch=("id", "/id/privacy/", "/en/privacy/"))
    assert 'href="/id/privacy/" hreflang="id" title="Bahasa Indonesia" aria-label="Bahasa Indonesia" aria-current="true"' in out
    assert 'src="/brand/flag-id.svg"' in out and 'src="/brand/flag-gb.svg"' in out
    assert ">ID<" not in out and ">EN<" not in out                       # flags only, no text
    en = nav.render("english", switch=("en", "/id/privacy/", "/en/privacy/"))
    assert 'href="/en/privacy/" hreflang="en" title="English" aria-label="English" aria-current="true"' in en
    assert en.count('aria-current="true"') == 1
    # atlas.css hides every [lang="en"] on an Indonesian page, so a flag link must not carry lang=
    assert ' lang="' not in out.split('class="lang"')[1].split('</span>')[0]


def test_the_current_page_is_marked_once_and_a_section_lights_its_menu():
    out = nav.render("paired", ("forecast", "page"))
    assert out.count("aria-current") == 1
    assert '<div class="navdd current">' in out
    assert 'aria-current' not in nav.render("paired") and "navdd current" not in nav.render("paired")


def test_current_for_picks_the_section_and_how_to_mark_it():
    assert nav.current_for("/", "paired") == ("map", "page")
    assert nav.current_for("/atlas-cuaca/", "paired") == ("atlas", "page")
    assert nav.current_for("/atlas-cuaca/cens/", "paired") == ("atlas", "true")
    assert nav.current_for("/about-us/ainur-ridho/", "english") == ("about", "page")   # their css only knows "page"
    assert nav.current_for("/product/forecast-services/", "dataid") == ("forecast", "page")
    assert nav.current_for("/privacy/", "english") is None
    assert nav.current_for("/404.html", "english") is None


def test_the_indonesian_flavour_uses_the_id_labels_and_marks_the_page():
    out = nav.render("indonesian", nav.current_for("/about-us/ainur-ridho/", "indonesian"))
    assert "Tentang kami" in out and "About us" not in out and "Peta cuaca" in out
    assert out.count("aria-current") == 1 and 'class="lang"' not in out
    # menu links carry the page's language prefix; only the map at / stays unprefixed
    assert 'href="/id/contact-us/"' in out and 'href="/id/atlas-cuaca/"' in out and 'href="/id/about-us/"' in out
    assert 'href="/id/product/forecast-services/"' in out and 'href="/"' in out
    en = nav.render("english")
    assert 'href="/en/contact-us/"' in en and 'href="/en/analysis/"' in en and 'href="/id/' not in en
    assert 'href="/atlas-cuaca/"' in nav.render("paired")        # build.py prefixes these per language


def test_the_root_item_does_not_claim_every_page():
    assert nav.current_for("/contact-us/", "english") == ("contact", "page")


def test_sync_rewrites_a_stale_menu_and_check_leaves_the_file_alone(tmp_path):
    (tmp_path / "i18n" / "src").mkdir(parents=True)
    (tmp_path / "web").mkdir()
    stale = '<body>\n  <nav aria-label="Main">\n    <a href="/old/">Old</a>\n  </nav>\n<p>keep</p>\n</body>'
    for rel in ("i18n/src/index.html", "web/index.html", "web/en/about-us/index.html", "web/id/about-us/index.html",
                "web/en/privacy/index.html", "web/id/privacy/index.html",
                "web/en/product/forecast-services/index.html", "web/id/product/forecast-services/index.html",
                "web/en/about-us/ainur-ridho/index.html",
                "web/id/about-us/ainur-ridho/index.html", "web/id/contact-us/index.html", "web/en/contact-us/index.html", "web/404.html"):
        p = tmp_path / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(stale)
    page = tmp_path / "web" / "en" / "privacy" / "index.html"
    assert page in nav.sync(tmp_path, check=True) and page.read_text() == stale
    assert page in nav.sync(tmp_path)
    fixed = page.read_text()
    assert "/old/" not in fixed and "<p>keep</p>" in fixed and fixed.count("<nav") == 1
    assert nav.sync(tmp_path) == []                           # second run changes nothing


def test_the_committed_pages_match_the_definition():
    assert nav.sync(check=True) == []
