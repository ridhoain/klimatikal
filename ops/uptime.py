#!/usr/bin/env python3
"""Is klimatikal.com up, and are its data feeds still being refreshed?

    python3 ops/uptime.py site              # the pages and the CMS export
    python3 ops/uptime.py data              # age of the files the scheduled jobs write to R2
    python3 ops/uptime.py site --issues     # also open or close the GitHub issue (needs `gh`)

Each group exits 1 when something fails. With --issues the result is also kept in one GitHub issue
per group (label "uptime"): opened on the first failure, left alone while it keeps failing, closed
with a comment when the check passes again. GitHub emails you when the issue is opened.

Standard library only, so the workflow needs no install step.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

SITE = "https://klimatikal.com"
CMS = "https://cms.klimatikal.com"
DATA = "https://data.klimatikal.com"
UA = "klimatikal-uptime/1.0 (+https://github.com/ridhoain/klimatikal)"
LABEL = "uptime"


@dataclass
class Check:
    name: str
    url: str
    status: int = 200
    contains: str | None = None       # text the body must contain
    min_entries: int | None = None    # the CMS export must list at least this many entries


# A made-up address: a real 404 page, not the home page served for every unknown path, is what we want.
SITE_CHECKS = [
    Check("home page", f"{SITE}/", contains="Klimatikal"),
    Check("Atlas Cuaca (id)", f"{SITE}/id/atlas-cuaca/", contains="Atlas"),
    Check("Atlas Cuaca (en)", f"{SITE}/en/atlas-cuaca/", contains="Atlas"),
    Check("404 page", f"{SITE}/uptime-probe-does-not-exist/", status=404, contains="left the atmosphere"),
    Check("CMS export", f"{CMS}/atlas-export.json", min_entries=1),
]


@dataclass
class Feed:
    name: str
    url: str
    max_age_h: float   # older than this is reported as stale


# The limits are generous on purpose. The jobs are on GitHub's scheduler, which delays and drops runs:
# on 2026-12-05 the 15-minute aurora job last ran 8 hours earlier. An alert here means a feed is stuck,
# not that one run was late.
FEEDS = [
    Feed("IFS forecast (latest.json)", f"{DATA}/latest.json", 16),        # 4 runs a day
    Feed("AIFS forecast (aifs/latest.json)", f"{DATA}/aifs/latest.json", 16),
    Feed("OLR monitor (olr/manifest.json)", f"{DATA}/olr/manifest.json", 36),  # daily
    Feed("Tropical systems (tropical/tropical.json)", f"{DATA}/tropical/tropical.json", 12),
    Feed("Global satellite (sat/global.json)", f"{DATA}/sat/global.json", 12),
    Feed("Aurora (aurora/aurora.json)", f"{DATA}/aurora/aurora.json", 12),
]


def fetch(url: str, method: str = "GET", timeout: int = 20):
    """(status, headers, body bytes). HTTP errors are returned, not raised; network errors are raised."""
    req = urllib.request.Request(url, method=method, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:  # noqa: S310 - fixed https URLs above
            return r.status, r.headers, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.headers, e.read()


def run_check(c: Check, get=fetch) -> str | None:
    """None when the check passes, otherwise what was wrong."""
    try:
        status, _, body = get(c.url)
    except Exception as e:  # noqa: BLE001 - any network failure is a failed check, whatever its type
        return f"{c.name}: no answer ({type(e).__name__}: {e})"
    if status != c.status:
        return f"{c.name}: HTTP {status}, expected {c.status}"
    text = body.decode("utf-8", "replace")
    if c.contains and c.contains not in text:
        return f"{c.name}: the page does not contain {c.contains!r}"
    if c.min_entries is not None:
        try:
            entries = json.loads(text)["content"]["phenomena"]
        except (ValueError, KeyError, TypeError):
            return f"{c.name}: not the expected JSON"
        if len(entries) < c.min_entries:
            return f"{c.name}: {len(entries)} entries, expected at least {c.min_entries}"
    return None


def run_feed(f: Feed, now: datetime, get=fetch) -> str | None:
    try:
        status, headers, _ = get(f.url, "HEAD")
    except Exception as e:  # noqa: BLE001 - any network failure is a failed check, whatever its type
        return f"{f.name}: no answer ({type(e).__name__}: {e})"
    if status != 200:
        return f"{f.name}: HTTP {status}"
    stamp = headers.get("Last-Modified")
    if not stamp:
        return f"{f.name}: no Last-Modified header"
    age_h = (now - parsedate_to_datetime(stamp)).total_seconds() / 3600
    if age_h > f.max_age_h:
        return f"{f.name}: last written {age_h:.1f} h ago (limit {f.max_age_h:g} h)"
    return None


def run_group(group: str, now: datetime | None = None, get=fetch, retries: int = 3, wait: float = 20) -> list[str]:
    """Problems found, after retrying: a blip must not wake anyone. Only the checks that failed are retried."""
    now = now or datetime.now(timezone.utc)
    if group == "site":
        pending = [(c.name, lambda c=c: run_check(c, get)) for c in SITE_CHECKS]
    else:
        pending = [(f.name, lambda f=f: run_feed(f, datetime.now(timezone.utc), get)) for f in FEEDS]
    problems: dict[str, str] = {}
    for attempt in range(retries):
        if attempt:
            time.sleep(wait)
        still = []
        for name, fn in pending:
            p = fn()
            if p:
                problems[name] = p
                still.append((name, fn))
            else:
                problems.pop(name, None)
        pending = still
        if not pending:
            break
    return list(problems.values())


TITLES = {"site": "Uptime: klimatikal.com or the CMS is not answering correctly",
          "data": "Uptime: a data feed has stopped updating"}


def _gh(*args: str) -> str:
    return subprocess.run(["gh", *args], check=True, capture_output=True, text=True).stdout


def sync_issue(group: str, problems: list[str], run_url: str = "") -> str:
    """Open the group's issue on the first failure, close it when the check passes again."""
    title = TITLES[group]
    found = json.loads(_gh("issue", "list", "--label", LABEL, "--state", "open", "--json", "number,title"))
    number = next((i["number"] for i in found if i["title"] == title), None)
    if problems and number is None:
        _gh("label", "create", LABEL, "--color", "B60205", "--description", "Automatic uptime alert", "--force")
        body = "Found by the uptime check" + (f" ({run_url})" if run_url else "") + ":\n\n" + "\n".join(f"- {p}" for p in problems)
        body += "\n\nThis issue closes itself when the check passes again."
        return _gh("issue", "create", "--title", title, "--label", LABEL, "--body", body).strip()
    if not problems and number is not None:
        _gh("issue", "comment", str(number), "--body", "The check passes again. Closing.")
        _gh("issue", "close", str(number))
        return f"closed #{number}"
    return f"open issue #{number}, still failing" if number else "no issue needed"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("group", choices=["site", "data"])
    ap.add_argument("--issues", action="store_true", help="open or close the GitHub issue for this group")
    ap.add_argument("--run-url", default="", help="link to the workflow run, put in the issue")
    ap.add_argument("--retries", type=int, default=3)
    ap.add_argument("--wait", type=float, default=20, help="seconds between retries")
    a = ap.parse_args(argv)
    problems = run_group(a.group, retries=a.retries, wait=a.wait)
    print(f"[{a.group}] " + ("OK" if not problems else f"{len(problems)} problem(s)"))
    for p in problems:
        print("  -", p)
    if a.issues:
        print("  issue:", sync_issue(a.group, problems, a.run_url))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
