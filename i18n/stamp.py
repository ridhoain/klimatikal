#!/usr/bin/env python3
"""Keep the ?v= on shared stylesheets and scripts in step with the file, in every page that links them.

    python3 i18n/stamp.py            # rewrite stale versions
    python3 i18n/stamp.py --check    # change nothing; exit 1 and list the pages that are stale

Cloudflare caches stylesheets for hours while HTML is always fresh. If a page keeps asking for
the old ?v= after a stylesheet changes, a returning visitor gets the new page with the old
stylesheet (a new component renders unstyled). The hash is the same one atlas/build_atlas.py
uses (first 10 hex digits of the file's SHA-1), so the two never disagree.
"""
from __future__ import annotations

import hashlib
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
ASSETS = ("/map.js", "/errors.js", "/hiking.js", "/heat-areas.js", "/nav-menu.js", "/mobile-layout.js", "/about-us/about.css", "/nav-product.css", "/analytics.js", "/atlas-cuaca/atlas.css",
          "/product/intake.css", "/analysis/hub.css", "/analysis/paper.css", "/product/intake.js", "/product/forecast-services/forecast.js", "/contact-us/contact.js",
          "/fun/hub.css", "/fun/rain-chain/game.css", "/fun/rain-chain/game.js", "/fun/rain-chain/data.id.js", "/fun/rain-chain/data.en.js",
          "/fun/air-mass/quiz.css", "/fun/air-mass/quiz.js", "/fun/air-mass/scenes.js", "/fun/air-mass/world.js", "/fun/air-mass/types.js", "/fun/air-mass/data.id.js", "/fun/air-mass/data.en.js")
_REF = re.compile(r'(' + "|".join(re.escape(a) for a in ASSETS) + r')\?v=[0-9a-f]+')


def digest(url: str) -> str:
    return hashlib.sha1((WEB / url.lstrip("/")).read_bytes()).hexdigest()[:10]


def pages():
    for base in (WEB, ROOT / "i18n" / "src"):
        for p in sorted(base.rglob("*.html")):
            if base == WEB and p.relative_to(WEB).parts[0] in ("data", "radar"):
                continue
            yield p


def sync(check: bool = False) -> list[Path]:
    now = {a: digest(a) for a in ASSETS}
    stale = []
    for p in pages():
        text = p.read_text("utf-8")
        new = _REF.sub(lambda m: f"{m.group(1)}?v={now[m.group(1)]}", text)
        if new != text:
            stale.append(p)
            if not check:
                p.write_text(new, "utf-8")
    return stale


def main(argv=None) -> int:
    check = "--check" in (argv if argv is not None else sys.argv[1:])
    stale = sync(check)
    for p in stale:
        print(("stale: " if check else "stamped: ") + str(p.relative_to(ROOT)))
    if check and stale:
        print("\nRun: python3 i18n/stamp.py", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
