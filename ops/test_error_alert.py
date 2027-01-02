"""Tests for ops/error_alert.py: the query against a real SQLite copy of the schema, and the issue text."""
from __future__ import annotations

import datetime as dt
import sqlite3
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import error_alert  # noqa: E402

SCHEMA = (HERE / "error-worker" / "schema.sql").read_text()


def table(rows):
    db = sqlite3.connect(":memory:")
    db.row_factory = sqlite3.Row
    db.executescript(SCHEMA)
    for r in rows:
        db.execute(
            "INSERT INTO errors (day, fp, first_seen, last_seen, count, kind, message, source, line, page, release, ua, country) "
            "VALUES (?, ?, 't', 't', ?, 'error', ?, 'https://klimatikal.com/map.js?v=abc', 120, '/', 'abc', 'UA/1', 'ID')",
            r,
        )
    return db


def query(db, since):
    return [dict(r) for r in db.execute(error_alert.QUERY, [since])]


def test_only_fingerprints_first_seen_in_the_window_count():
    db = table([
        ("2026-12-20", "a" * 16, 5, "old error"),
        ("2026-12-27", "a" * 16, 2, "old error"),       # seen before the window: not new
        ("2026-12-26", "b" * 16, 1, "new yesterday"),
        ("2026-12-27", "b" * 16, 3, "new yesterday"),
        ("2026-12-27", "c" * 16, 1, "new today"),
    ])
    rows = query(db, "2026-12-25")
    assert [r["fp"] for r in rows] == ["b" * 16, "c" * 16]
    assert rows[0]["total"] == 4 and rows[0]["first_day"] == "2026-12-26" and rows[0]["days"] == 2


def test_fingerprints_named_in_earlier_issues_are_not_reported_again():
    rows = [{"fp": "b" * 16}, {"fp": "c" * 16}]
    assert error_alert.new_errors(rows, f"earlier issue ... | fp:{'b' * 16} | ...") == [{"fp": "c" * 16}]
    assert error_alert.new_errors(rows, "") == rows


def test_issue_body_is_a_safe_table_without_user_agent_or_country():
    db = table([("2026-12-27", "c" * 16, 1, "bad | pipe\nand `ticks`")])
    body = error_alert.issue_body(query(db, "2026-12-25"), dt.date(2026, 12, 27))
    row = next(line for line in body.splitlines() if line.startswith("| fp:"))
    assert f"fp:{'c' * 16}" in row
    assert "bad \\| pipe and 'ticks'" in row
    assert "map.js?v=abc:120" in row
    assert "UA/1" not in body and "| ID |" not in body
    assert row.count(" | ") == 7  # eight columns, no stray pipes


def test_long_messages_are_cut():
    assert error_alert.cell("x" * 300, 200) == "x" * 199 + "…"
    assert error_alert.cell(None, 10) == ""


GOOGLE = "Mozilla/5.0 (X11; Linux x86_64) (KHTML, like Gecko; compatible; Google-Agent; +https://developers.google.com/x) Chrome/156"
AHREFS = "Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)"
CLAUDE = "Mozilla/5.0 (X11; Linux x86_64) (KHTML, like Gecko; compatible; Claude-Agent/1.0) Chrome/159"
IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) Version/27.2 Mobile/15E148 Safari/604.1"
CUBOT = "Mozilla/5.0 (Linux; Android 13; CUBOT X70) Chrome/159 Mobile Safari/537.36"   # a phone maker, not a bot


def test_crawlers_do_not_alert_and_do_not_age_an_error():
    db = table([
        ("2026-12-20", "d" * 16, 1, "crawler first, long ago"),
        ("2026-12-27", "d" * 16, 2, "crawler first, long ago"),
        ("2026-12-27", "e" * 16, 1, "crawlers only"),
        ("2026-12-27", "f" * 16, 1, "crawlers only, ahrefs"),
        ("2026-12-27", "1" * 16, 1, "a CUBOT phone"),
        ("2026-12-27", "2" * 16, 1, "no user-agent"),
    ])
    for day, fp, ua in [
        ("2026-12-20", "d" * 16, GOOGLE), ("2026-12-27", "d" * 16, IPHONE), ("2026-12-27", "e" * 16, CLAUDE),
        ("2026-12-27", "f" * 16, AHREFS), ("2026-12-27", "1" * 16, CUBOT), ("2026-12-27", "2" * 16, None),
    ]:
        db.execute("UPDATE errors SET ua = ? WHERE day = ? AND fp = ?", (ua, day, fp))
    rows = {r["fp"][0]: r for r in query(db, "2026-12-25")}
    assert sorted(rows) == ["1", "2", "d"]
    assert rows["d"]["first_day"] == "2026-12-27" and rows["d"]["total"] == 2
