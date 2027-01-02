#!/usr/bin/env python3
"""Daily alert: browser errors on the weather map that have never been seen before.

    python3 ops/error_alert.py --known known.txt > issue.md     # exit 0: nothing new; exit 3: new errors

Reads the D1 table klimatikal-errors (filled by ops/error-worker from web/errors.js) through the
Cloudflare query API and lists every error fingerprint whose first day falls in the last
--days days (default 3, so a missed daily run is caught up) and which is not named in --known
(the bodies of earlier alert issues; each fingerprint is written there as `fp:<id>`). Each one
is reported once, ever.

The issue text holds the message, script file and line, count, map version and page path. It
leaves out crawlers, and the user-agent and country the table also keeps, and it is meant for a PRIVATE
repository: the workflow is .github/workflows/error-alert.yml in ridhoain/klimatikal-backups,
which already has a read-only Cloudflare token (CF_API_TOKEN, D1 Read) and opens the issue there,
so GitHub emails the owner. Exit code 3 tells the workflow to open the issue.

Needs CF_API_TOKEN and CF_ACCOUNT_ID. Standard library only.
"""
from __future__ import annotations

import argparse
import datetime as dt
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from backup import CloudflareAPI  # noqa: E402

DATABASE = "klimatikal-errors"
NEW_ERRORS = 3

# Crawlers, and our own agent browser, by what their user-agent says of itself. Their rows stay in the
# table (a check after a deploy still sees them) but do not alert. Keep in step with ops/error-worker/worker.js.
CRAWLER_MARKS = ("+http", "bot/", "crawler", "spider", "claude-agent", "headlesschrome")
NOT_CRAWLER = " AND ".join(f"COALESCE(ua, '') NOT LIKE '%{m}%'" for m in CRAWLER_MARKS)   # LIKE ignores case

QUERY = f"""
SELECT fp, MIN(day) AS first_day, SUM(count) AS total, COUNT(*) AS days,
       MAX(kind) AS kind, MAX(message) AS message, MAX(source) AS source, MAX(line) AS line,
       MAX(release) AS release, GROUP_CONCAT(DISTINCT page) AS pages
FROM errors WHERE {NOT_CRAWLER} GROUP BY fp HAVING MIN(day) >= ? ORDER BY total DESC
"""


def new_errors(rows: list[dict], known_text: str) -> list[dict]:
    known = set(re.findall(r"fp:([0-9a-f]{16})", known_text))
    return [r for r in rows if r["fp"] not in known]


def cell(v, n: int) -> str:
    """A value safe for a Markdown table cell, cut to n characters."""
    s = "" if v is None else str(v)
    s = s.replace("\r", " ").replace("\n", " ").replace("|", "\\|").replace("`", "'")
    return s if len(s) <= n else s[: n - 1] + "…"


def issue_body(errors: list[dict], today: dt.date) -> str:
    lines = [
        f"{len(errors)} browser error{'s' if len(errors) != 1 else ''} on the weather map seen for the first time "
        f"(checked {today.isoformat()}). Each is reported once; a repeat of a known error does not alert. "
        "Crawlers are left out.",
        "",
        "| Fingerprint | First day | Count | Kind | Message | Where | Map version | Pages |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for e in errors:
        where = f"{cell(e.get('source'), 80)}:{e['line']}" if e.get("line") is not None else cell(e.get("source"), 80)
        lines.append(
            f"| fp:{e['fp']} | {e['first_day']} | {e['total']} | {cell(e.get('kind'), 10)} | {cell(e.get('message'), 200)} "
            f"| {where} | {cell(e.get('release'), 12)} | {cell(e.get('pages'), 60)} |"
        )
    lines += [
        "",
        "Details (stack, user-agent): `npx wrangler d1 execute klimatikal-errors --remote --command "
        "\"SELECT * FROM errors WHERE fp = '<id>'\"` from `ops/error-worker` in ridhoain/klimatikal.",
        "A map version is the `?v=` stamp of map.js, so a new error can be tied to a deploy.",
    ]
    return "\n".join(lines) + "\n"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--known", type=Path, help="text of earlier alert issues (fingerprints already reported)")
    ap.add_argument("--days", type=int, default=3)
    ap.add_argument("--today", type=dt.date.fromisoformat, default=dt.datetime.now(dt.timezone.utc).date())
    args = ap.parse_args(argv)
    token, account = os.environ.get("CF_API_TOKEN"), os.environ.get("CF_ACCOUNT_ID")
    if not token or not account:
        raise SystemExit("CF_API_TOKEN and CF_ACCOUNT_ID must be set")
    api = CloudflareAPI(token, account)
    since = (args.today - dt.timedelta(days=args.days - 1)).isoformat()
    rows = api.d1_query(api.d1_id(DATABASE), QUERY, [since])
    known = args.known.read_text() if args.known and args.known.exists() else ""
    errors = new_errors(rows, known)
    print(f"{len(rows)} fingerprint(s) first seen since {since}; {len(errors)} not reported before", file=sys.stderr)
    if not errors:
        return 0
    sys.stdout.write(issue_body(errors, args.today))
    return NEW_ERRORS


if __name__ == "__main__":
    sys.exit(main())
