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
