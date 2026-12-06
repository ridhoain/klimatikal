#!/usr/bin/env python3
"""Make sure every page loads /analytics.js (the consent-gated Google Analytics loader).

    python3 i18n/analytics.py            # add the tag to pages that lack it
    python3 i18n/analytics.py --check    # change nothing; exit 1 and list the pages that lack it

The tag goes just before </body>. Its ?v= is kept in step with the file by i18n/stamp.py.
Pages that are generated (Atlas Cuaca) get the tag from atlas/build_atlas.py; this check is
what catches a page that was missed.
"""
from __future__ import annotations

import hashlib
import re
import sys
from pathlib import Path

import stamp

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
HAS_TAG = re.compile(r'<script src="/analytics\.js\?v=[0-9a-f]+" defer></script>')
SKIP = {"googlebf3864356387a3e0.html"}  # Search Console verification file, not a page


def tag() -> str:
    digest = hashlib.sha1((WEB / "analytics.js").read_bytes()).hexdigest()[:10]
    return f'<script src="/analytics.js?v={digest}" defer></script>'


def targets():
    for p in stamp.pages():
        if p.name in SKIP:
            continue
        yield p


def sync(check: bool = False) -> list[Path]:
    changed, new = [], tag()
    for p in targets():
        text = p.read_text("utf-8")
        if HAS_TAG.search(text):
            continue
        if "</body>" not in text:
            raise SystemExit(f"{p.relative_to(ROOT)}: no </body> to put the tag before")
        changed.append(p)
        if not check:
            p.write_text(text.replace("</body>", new + "\n</body>", 1), "utf-8")
    return changed


def main(argv=None) -> int:
    check = "--check" in (argv if argv is not None else sys.argv[1:])
    changed = sync(check=check)
    for p in changed:
        print(("missing: " if check else "added: ") + str(p.relative_to(ROOT)))
    if check and changed:
        print("\nThese pages do not load analytics.js. Run: python3 i18n/analytics.py", file=sys.stderr)
        return 1
    if not changed:
        print("every page loads analytics.js")
    return 0


if __name__ == "__main__":
    sys.exit(main())
