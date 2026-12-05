"""Tests for watchdog.py: exit codes and messages for fresh, stale and unreachable data."""
import datetime as dt
import io
import json
import sys

import watchdog


class Resp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def run_id(hours_ago):
    t = dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=hours_ago)
    return t.strftime("%Y-%m-%dT%HZ")


def serve(monkeypatch, responses):
    """responses: url suffix -> dict to serve, or an Exception to raise."""
    def fake_urlopen(url, timeout=None):
        for suffix, body in responses.items():
            if url.endswith(suffix):
                if isinstance(body, Exception):
                    raise body
                return Resp(json.dumps(body).encode())
        raise AssertionError(f"unexpected url {url}")

    monkeypatch.setattr(watchdog.urllib.request, "urlopen", fake_urlopen)


def run(monkeypatch, capsys, *extra):
    monkeypatch.setattr(sys, "argv", ["watchdog.py", "https://example.test/", *extra])
    code = watchdog.main()
    return code, capsys.readouterr().out


def test_a_fresh_run_with_a_readable_manifest_is_ok(monkeypatch, capsys):
    rid = run_id(2)
    serve(monkeypatch, {"/latest.json": {"run": rid, "manifest": f"runs/{rid}/manifest.json"},
                        "manifest.json": {"steps": [0, 3, 6]}})
    code, out = run(monkeypatch, capsys)
    assert code == 0 and out.startswith(f"OK run {rid}") and "3 steps" in out


def test_a_stale_run_is_critical_and_exits_non_zero(monkeypatch, capsys):
    rid = run_id(20)
    serve(monkeypatch, {"/latest.json": {"run": rid, "manifest": "m.json"}})
    code, out = run(monkeypatch, capsys)
    assert code == 2 and "CRITICAL" in out and "limit 8.0h" in out


def test_the_age_limit_is_configurable(monkeypatch, capsys):
    rid = run_id(10)
    serve(monkeypatch, {"/latest.json": {"run": rid, "manifest": "m.json"}, "m.json": {"steps": [0]}})
    assert run(monkeypatch, capsys)[0] == 2
    assert run(monkeypatch, capsys, "--max-age-hours", "12")[0] == 0


def test_an_unreachable_latest_json_is_critical(monkeypatch, capsys):
    serve(monkeypatch, {"/latest.json": OSError("connection refused")})
    code, out = run(monkeypatch, capsys)
    assert code == 2 and "cannot read" in out and "connection refused" in out


def test_an_unparseable_run_id_is_critical(monkeypatch, capsys):
    serve(monkeypatch, {"/latest.json": {"run": "yesterday", "manifest": "m.json"}})
    code, out = run(monkeypatch, capsys)
    assert code == 2 and "unparseable run" in out


def test_a_missing_run_field_is_critical(monkeypatch, capsys):
    serve(monkeypatch, {"/latest.json": {}})
    assert run(monkeypatch, capsys)[0] == 2


def test_a_fresh_run_whose_manifest_will_not_load_is_critical(monkeypatch, capsys):
    rid = run_id(1)
    serve(monkeypatch, {"/latest.json": {"run": rid, "manifest": "m.json"}, "m.json": OSError("404")})
    code, out = run(monkeypatch, capsys)
    assert code == 2 and "manifest is unreadable" in out


def test_the_base_url_trailing_slash_is_not_doubled(monkeypatch, capsys):
    seen = []

    def fake_urlopen(url, timeout=None):
        seen.append(url)
        raise OSError("stop")

    monkeypatch.setattr(watchdog.urllib.request, "urlopen", fake_urlopen)
    run(monkeypatch, capsys)
    assert seen == ["https://example.test/latest.json"]
