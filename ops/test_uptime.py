"""Tests for uptime.py with a fake fetch: no network."""
import json
import sys
from datetime import datetime, timedelta, timezone
from email.message import Message
from email.utils import format_datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import uptime  # noqa: E402

NOW = datetime(2026, 12, 5, 12, 0, tzinfo=timezone.utc)


def reply(status=200, body=b"", **headers):
    h = Message()
    for k, v in headers.items():
        h[k.replace("_", "-")] = v
    return lambda url, method="GET", timeout=20: (status, h, body)


def test_a_page_passes_when_status_and_text_match():
    c = uptime.Check("home", "u", contains="Klimatikal")
    assert uptime.run_check(c, reply(200, b"<h1>Klimatikal</h1>")) is None


def test_wrong_status_and_missing_text_are_reported():
    c = uptime.Check("home", "u", contains="Klimatikal")
    assert "HTTP 502" in uptime.run_check(c, reply(502, b"bad gateway"))
    assert "does not contain" in uptime.run_check(c, reply(200, b"<h1>Oops</h1>"))


def test_the_404_check_fails_when_unknown_paths_return_the_home_page():
    c = next(c for c in uptime.SITE_CHECKS if c.name == "404 page")
    assert "HTTP 200, expected 404" in uptime.run_check(c, reply(200, b"Klimatikal"))
    assert uptime.run_check(c, reply(404, b"<h1>You have left the atmosphere.</h1>")) is None


def test_the_cms_export_must_list_entries():
    c = uptime.Check("cms", "u", min_entries=1)
    ok = json.dumps({"content": {"phenomena": [{"slug": "a"}]}}).encode()
    assert uptime.run_check(c, reply(200, ok)) is None
    assert "0 entries" in uptime.run_check(c, reply(200, json.dumps({"content": {"phenomena": []}}).encode()))
    assert "not the expected JSON" in uptime.run_check(c, reply(200, b"<html>login</html>"))


def test_a_network_error_is_a_failed_check_not_a_crash():
    def boom(*a, **k):
        raise OSError("timed out")
    assert "no answer" in uptime.run_check(uptime.Check("x", "u"), boom)


def feed_reply(hours_old):
    return reply(200, b"", Last_Modified=format_datetime(NOW - timedelta(hours=hours_old), usegmt=True))


def test_a_feed_is_stale_only_past_its_limit():
    f = uptime.Feed("ifs", "u", 16)
    assert uptime.run_feed(f, NOW, feed_reply(15)) is None
    assert "last written 17.0 h ago (limit 16 h)" in uptime.run_feed(f, NOW, feed_reply(17))


def test_a_missing_feed_or_header_is_reported():
    f = uptime.Feed("ifs", "u", 16)
    assert "HTTP 404" in uptime.run_feed(f, NOW, reply(404))
    assert "no Last-Modified" in uptime.run_feed(f, NOW, reply(200))


def good(url, method="GET", timeout=20):
    if url.endswith("atlas-export.json"):
        return 200, Message(), json.dumps({"content": {"phenomena": [1]}}).encode()
    if "does-not-exist" in url:
        return 404, Message(), b"You have left the atmosphere."
    return 200, Message(), b"Klimatikal Atlas"


def test_a_blip_is_forgiven_but_a_lasting_failure_is_reported():
    calls = {"n": 0}

    def flaky(url, method="GET", timeout=20):
        calls["n"] += 1
        return (503, Message(), b"") if calls["n"] == 1 else good(url)

    assert uptime.run_group("site", NOW, flaky, retries=3, wait=0) == []
    assert len(uptime.run_group("site", NOW, reply(500), retries=2, wait=0)) == len(uptime.SITE_CHECKS)
