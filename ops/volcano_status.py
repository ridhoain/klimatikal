#!/usr/bin/env python3
"""Enter PVMBG volcano alert levels for the Mountain hiking panel by hand.

    python3 ops/volcano_status.py --list                 # every volcano with its level and date
    python3 ops/volcano_status.py slamet 2               # Slamet is on level 2 (Waspada), dated today
    python3 ops/volcano_status.py slamet 2 --date 2026-12-17
    python3 ops/volcano_status.py slamet --clear         # remove the entry (the panel then shows no level)

Levels: 1 Normal, 2 Waspada, 3 Siaga, 4 Awas. Read them from the official source (PVMBG, MAGMA Indonesia) on the day;
do not scrape it (its robots.txt disallows automated access). The file is web/hiking/volcano-status.json: commit and
deploy it for the change to reach the site. The panel shows the date and warns when an entry is over 3 days old.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
from pathlib import Path

HIKING = Path(__file__).resolve().parent.parent / "web" / "hiking"
NAMES = {1: "Normal", 2: "Waspada", 3: "Siaga", 4: "Awas"}


def load():
    mountains = json.loads((HIKING / "mountains.json").read_text("utf-8"))["mountains"]
    return {m["id"]: m for m in mountains if m.get("volcano")}, json.loads((HIKING / "volcano-status.json").read_text("utf-8"))


def find(volcanoes, key):
    k = key.lower().replace(" ", "-")
    hits = [i for i, m in volcanoes.items() if k in (i, i.removeprefix("gunung-"), m["volcano"].lower().replace(" ", "-"))]
    if len(hits) != 1:
        sys.exit(f"no single volcano matches '{key}'. Try --list.")
    return hits[0]


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("volcano", nargs="?")
    ap.add_argument("level", nargs="?", type=int)
    ap.add_argument("--date", help="the date the level was set, YYYY-MM-DD (default today)")
    ap.add_argument("--clear", action="store_true")
    ap.add_argument("--list", action="store_true")
    a = ap.parse_args(argv)
    volcanoes, doc = load()
    st = doc.setdefault("status", {})
    if a.list or not a.volcano:
        for i, m in volcanoes.items():
            s = st.get(i)
            print(f"{i:28} {m['volcano']:18} " + (f"level {s['level']} {NAMES[s['level']]}, {s['updated']}" if s else "-"))
        return 0
    i = find(volcanoes, a.volcano)
    if a.clear:
        st.pop(i, None)
    else:
        if a.level not in NAMES:
            sys.exit("give the level: 1 Normal, 2 Waspada, 3 Siaga or 4 Awas")
        date = a.date or dt.date.today().isoformat()
        dt.date.fromisoformat(date)
        st[i] = {"level": a.level, "updated": date}
    (HIKING / "volcano-status.json").write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n", "utf-8")
    print(f"{i}: " + ("cleared" if a.clear else f"level {a.level} {NAMES[a.level]}, {st[i]['updated']}"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
