#!/usr/bin/env python3
"""The site's main menu, defined once (i18n/nav.json) and written into every page.

    python3 i18n/nav.py            # rewrite the <nav> of every page that is out of date
    python3 i18n/nav.py --check    # change nothing; exit 1 and list the pages that are

Pages that carry the menu, and the flavour each needs (see FLAVOURS):

    i18n/src/**/index.html      paired    both languages in <span lang> pairs (i18n/build.py splits them)
    web/en/**/index.html        english     plain English; the ID | EN switch links to the Indonesian page
    web/id/**/index.html        indonesian  Indonesian labels; the same switch links back to the English page
    web/404.html                english     one file for every missing address, so no switch
    web/index.html              map       the map page's own <nav class="site-nav">, no "Weather map" item
    atlas/build_atlas.py        paired    imports render() below instead of keeping its own copy

The current page is worked out from its address, so there is nothing to mark by hand.
"""
from __future__ import annotations

import json
import re
import sys
from html import escape
from pathlib import Path

import langpaths

ROOT = Path(__file__).resolve().parent.parent
ITEMS = json.loads((ROOT / "i18n" / "nav.json").read_text("utf-8"))["items"]

# flavour -> how the menu is written
FLAVOURS = {
    "paired": dict(tag='<nav aria-label="Main">', map=True, text="paired", data_id=False, switcher="buttons-multiline", level="section", lang=None),
    "english": dict(tag='<nav aria-label="Main">', map=True, text="en", data_id=False, switcher=None, level="page", lang="en"),
    "indonesian": dict(tag='<nav aria-label="Main">', map=True, text="id", data_id=False, switcher=None, level="page", lang="id"),
    "map": dict(tag='<nav class="site-nav" aria-label="Site">', map=False, text="en", data_id=False, switcher=None, level="page", lang="en"),
}
# `lang` is the language prefix the menu links carry (see langpaths.py). The paired pages keep
# plain links; i18n/build.py prefixes them when it splits the page into /id/ and /en/.

NAV_RE = re.compile(r'^([ \t]*)<nav\b[^>]*\baria-label="(?:Main|Site)"[^>]*>.*?</nav>', re.S | re.M)


def _label(item: dict, how: str) -> str:
    if "label" in item:
        return escape(item["label"])
    if how == "id":
        return escape(item["id"])
    if how == "paired":
        return f'<span lang="id">{escape(item["id"])}</span><span lang="en">{escape(item["en"])}</span>'
    return escape(item["en"])


def _link(item: dict, how: str, data_id: bool, current: tuple[str, str] | None, lang: str | None = None) -> str:
    attrs = f'href="{item["href"]}"'
    if lang:
        attrs = langpaths.localise(attrs, lang)
    if current and current[0] == item["key"]:
        attrs += f' aria-current="{current[1]}"'
    if data_id and "label" not in item:
        attrs += f' data-id="{escape(item["id"], quote=True)}"'
    return f"<a {attrs}>{_label(item, how)}</a>"


def render(flavour: str, current: tuple[str, str] | None = None, indent: str = "  ",
           switch: tuple[str, str, str] | None = None) -> str:
    """The <nav> element. `current` is (item key, "page" or "true") or None.
    `switch` is (this page's language, Indonesian address, English address): the ID | EN links."""
    f = FLAVOURS[flavour]
    inner = indent + "  "
    lines = [indent + f["tag"]]
    if 'aria-label="Main"' in f["tag"]:
        # Phone menu button (nav-product.css): a checkbox and its label, so it needs no script.
        lines.append(f'{inner}<input type="checkbox" id="nav-toggle" class="nav-toggle">'
                     '<label for="nav-toggle" class="nav-burger"><span class="nav-burger-text">Menu</span><i></i></label>')
    for item in ITEMS:
        if item["key"] == "map" and not f["map"]:
            continue
        if "menu" in item:
            in_menu = current is not None and any(m["key"] == current[0] for m in item["menu"])
            btn_attrs = 'type="button" tabindex="0" aria-haspopup="true"'
            if f["data_id"]:
                btn_attrs += f' data-id="{escape(item["id"], quote=True)}"'
            menu = "".join(_link(m, f["text"], f["data_id"], current, f["lang"]) for m in item["menu"])
            lines.append(f'{inner}<div class="navdd{" current" if in_menu else ""}">'
                         f'<button {btn_attrs}>{_label(item, f["text"])}</button><div class="menu">{menu}</div></div>')
        else:
            lines.append(inner + _link(item, f["text"], f["data_id"], current, f["lang"]))
    if f["switcher"] == "buttons-multiline":
        lines += [f'{inner}<span class="lang" role="group" aria-label="Language">',
                  f'{inner}  <button type="button" data-set-lang="id" aria-pressed="true">ID</button>'
                  '<button type="button" data-set-lang="en" aria-pressed="false">EN</button>',
                  f"{inner}</span>"]
    if switch:
        lines.append(inner + langpaths.switch_html(*switch))
    lines.append(indent + "</nav>")
    return "\n".join(lines)


def _flat(items=None):
    for item in items or ITEMS:
        if "href" in item:
            yield item
        for sub in item.get("menu", []):
            yield sub


def current_for(url: str, flavour: str) -> tuple[str, str] | None:
    """Which menu item a page address belongs to, and how it is marked.

    The section's own landing page is aria-current="page". A page inside a section is
    "true" in the bilingual pages (atlas.css styles it); the hand-written pages' own
    stylesheets only know "page", so they use that for subpages too."""
    best = None
    for item in _flat():
        href = item["href"]
        if href == "/":
            if url == "/":
                best = (item["key"], "page")
        elif url.startswith(href) and (best is None or len(href) > len(_href_of(best[0]))):
            exact = url == href
            level = "page" if exact or FLAVOURS.get(flavour, {}).get("level") == "page" else "true"
            best = (item["key"], level)
    return best


def _href_of(key: str) -> str:
    return next(i["href"] for i in _flat() if i["key"] == key)


def targets(root: Path = ROOT):
    """(path, flavour, page address) for every page that carries the menu."""
    src = root / "i18n" / "src"
    for p in sorted(src.rglob("index.html")):
        rel = p.relative_to(src).as_posix()
        yield p, "paired", "/" + rel.removesuffix("index.html")
    web = root / "web"
    yield web / "index.html", "map", "/"
    for rel, flavour in (("en/about-us/ainur-ridho/index.html", "english"), ("id/about-us/ainur-ridho/index.html", "indonesian"),
                         ("en/contact-us/index.html", "english"), ("id/contact-us/index.html", "indonesian"),
                         ("en/about-us/index.html", "english"), ("id/about-us/index.html", "indonesian"),
                         ("en/privacy/index.html", "english"), ("id/privacy/index.html", "indonesian"),
                         ("en/product/forecast-services/index.html", "english"),
                         ("id/product/forecast-services/index.html", "indonesian"),
                         ("404.html", "english")):
        # a translated page belongs to the same menu item as its language-less address
        yield web / rel, flavour, langpaths.strip_prefix("/" + rel).removesuffix("index.html")


def sync(root: Path = ROOT, check: bool = False) -> list[Path]:
    """Rewrite each page's menu from nav.json. Returns the pages that differed."""
    changed = []
    for path, flavour, url in targets(root):
        text = path.read_text("utf-8")
        m = NAV_RE.search(text)
        if not m:
            raise SystemExit(f"{path.relative_to(root)}: no <nav> found to replace")
        web = root / "web"
        top = path.relative_to(web).parts[0] if web in path.parents else None
        switch = (top, f"/id{url}", f"/en{url}") if top in langpaths.LANGS else None
        new = render(flavour, current_for(url, flavour), indent=m.group(1), switch=switch)
        if m.group(0) != new:
            changed.append(path)
            if not check:
                path.write_text(text[:m.start()] + new + text[m.end():], "utf-8")
    return changed


def main(argv=None) -> int:
    check = "--check" in (argv if argv is not None else sys.argv[1:])
    changed = sync(check=check)
    for p in changed:
        print(("out of date: " if check else "updated: ") + str(p.relative_to(ROOT)))
    if check and changed:
        print("\nThe menu differs from i18n/nav.json. Run: python3 i18n/nav.py", file=sys.stderr)
        return 1
    if not changed:
        print("menu is up to date in", sum(1 for _ in targets()), "pages")
    return 0


if __name__ == "__main__":
    sys.exit(main())
