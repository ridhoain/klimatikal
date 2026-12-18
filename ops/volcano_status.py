#!/usr/bin/env python3
"""Enter PVMBG volcano alert levels for the Mountain hiking panel by hand.

    python3 ops/volcano_status.py --list                 # every volcano with its level and date
    python3 ops/volcano_status.py slamet 2               # Slamet is on level 2 (Waspada), dated today
    python3 ops/volcano_status.py slamet 2 --date 2026-12-17
    python3 ops/volcano_status.py slamet --clear         # remove the entry (the panel then shows no level)

    python3 ops/volcano_status.py --all                  # one sitting: walk through every volcano, one prompt each
    python3 ops/volcano_status.py --all --date 2026-12-17
    printf 'slamet 2\nmerapi 3\nrinjani 1\n' | python3 ops/volcano_status.py --bulk    # or paste "name level" lines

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


def save(doc):
    (HIKING / "volcano-status.json").write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n", "utf-8")


def walk(volcanoes, st, date, ask=input, out=print):
    """One prompt per volcano. Enter keeps what is there, 1 to 4 sets the level (dated `date`), c clears, q stops and keeps
    what was done so far. Returns the number of changes."""
    changed = 0
    items = list(volcanoes.items())
    for n, (i, m) in enumerate(items, 1):
        s = st.get(i)
        now = f"level {s['level']} {NAMES[s['level']]}, {s['updated']}" if s else "none"
        while True:
            a = ask(f"[{n}/{len(items)}] {m['volcano']} ({m['region']}), now: {now}  -> 1-4, c = clear, Enter = keep, q = stop: ").strip().lower()
            if a == "" or a in ("1", "2", "3", "4", "c", "q"):
                break
            out("  give 1, 2, 3, 4, c, q or just Enter")
        if a == "q":
            break
        if a == "":
            continue
        if a == "c":
            if st.pop(i, None) is not None:
                changed += 1
            continue
        st[i] = {"level": int(a), "updated": date}
        changed += 1
    return changed


def bulk(volcanoes, st, lines, date):
    """Lines of 'name level' (or 'name clear'). Returns (changes, errors); a bad line is reported, not fatal."""
    changed, errors = 0, []
    for raw in lines:
        raw = raw.strip()
        if not raw or raw.startswith("#"):
            continue
        parts = raw.rsplit(None, 1)
        try:
            if len(parts) != 2:
                raise ValueError("expected 'name level'")
            i = find(volcanoes, parts[0])
            if parts[1].lower() in ("c", "clear"):
                st.pop(i, None)
            elif parts[1].isdigit() and int(parts[1]) in NAMES:
                st[i] = {"level": int(parts[1]), "updated": date}
            else:
                raise ValueError("the level must be 1 to 4 or clear")
            changed += 1
        except (ValueError, SystemExit) as err:
            errors.append(f"{raw!r}: {err}")
    return changed, errors


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("volcano", nargs="?")
    ap.add_argument("level", nargs="?", type=int)
    ap.add_argument("--date", help="the date the level was set, YYYY-MM-DD (default today)")
    ap.add_argument("--clear", action="store_true")
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--all", action="store_true", help="walk through every volcano in one sitting")
    ap.add_argument("--bulk", action="store_true", help="read 'name level' lines from standard input")
    a = ap.parse_args(argv)
    volcanoes, doc = load()
    st = doc.setdefault("status", {})
    if a.all or a.bulk:
        date = a.date or dt.date.today().isoformat()
        dt.date.fromisoformat(date)
        if a.all:
            changed = walk(volcanoes, st, date)
            errors = []
        else:
            changed, errors = bulk(volcanoes, st, sys.stdin.read().splitlines(), date)
        for e in errors:
            print("skipped", e)
        if changed:
            save(doc)
        print(f"{changed} change{'' if changed == 1 else 's'} saved" + (f", {len(errors)} line(s) skipped" if errors else "")
              + (f" (dated {date})" if changed else ""))
        return 1 if errors else 0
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
    save(doc)
    print(f"{i}: " + ("cleared" if a.clear else f"level {a.level} {NAMES[a.level]}, {st[i]['updated']}"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
