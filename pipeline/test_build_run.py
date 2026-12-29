"""Tests for build_run.py: the publish order, failure handling, pruning and the storage layer.

The whole safety design of the forecast build is the order at the end of a
run: every file is uploaded first and latest.json is written last, so the site
keeps serving the previous run until the new one is complete. These tests pin
that down, using --offline synthetic fields so no ECMWF access is needed.
"""
import argparse
import contextlib
import datetime as dt
import io
import json
import tempfile
import threading
from pathlib import Path

import pytest

import build_run
from build_run import Sink


def make_args(dest, steps, model="ifs", **over):
    args = argparse.Namespace(dest=str(dest), dry_run=True, offline=True, run=None,
                              steps=steps, keep=2, force=False, model=model)
    for k, v in over.items():
        setattr(args, k, v)
    return args


def build_quietly(args):
    with contextlib.redirect_stdout(io.StringIO()):
        build_run.build(args)


@pytest.fixture
def puts(monkeypatch):
    """Record the key of every Sink.put, in order, while still writing the file."""
    keys = []
    real = Sink.put

    def spy(self, key, *a, **kw):
        keys.append(key)
        return real(self, key, *a, **kw)

    monkeypatch.setattr(Sink, "put", spy)
    return keys


# --- publish order -----------------------------------------------------------

@pytest.mark.parametrize("model,steps,prefix", [("ifs", [0, 3], ""), ("aifs", [0, 6], "aifs/")])
def test_latest_json_is_written_last_after_the_manifest(tmp_path, puts, model, steps, prefix):
    build_quietly(make_args(tmp_path, steps, model=model))

    assert puts[-1] == "latest.json"
    assert puts.count("latest.json") == 1
    assert puts[-2].startswith("runs/") and puts[-2].endswith("/manifest.json")
    # Everything before the pointer belongs to the run, not to the top level.
    assert all(k.startswith("runs/") for k in puts[:-1])

    latest = json.loads((tmp_path / prefix / "latest.json").read_text())
    manifest_path = tmp_path / prefix / latest["manifest"]
    assert manifest_path.exists()
    manifest = json.loads(manifest_path.read_text())
    assert manifest["run"] == latest["run"] and manifest["steps"] == steps
    assert manifest["model_id"] == model


def test_layer_uploads_overlap_within_a_step(tmp_path, monkeypatch):
    """The whole point of the fix: a step's ~16 layer uploads should overlap, not run strictly in
    series. A slow Sink.put that records how many calls are in flight at once proves it, the same
    way test_wind_tiles.py proves it for a single layer's tiles."""
    in_flight = 0
    max_in_flight = 0
    lock = threading.Lock()
    real_put = Sink.put

    def slow_put(self, key, body, *a, **kw):
        nonlocal in_flight, max_in_flight
        with lock:
            in_flight += 1
            max_in_flight = max(max_in_flight, in_flight)
        threading.Event().wait(0.01)      # stand-in for real network latency
        with lock:
            in_flight -= 1
        return real_put(self, key, body, *a, **kw)

    monkeypatch.setattr(Sink, "put", slow_put)
    build_quietly(make_args(tmp_path, [0]))
    assert max_in_flight > 1


def test_every_layer_and_step_in_the_manifest_has_its_file(tmp_path, puts):
    build_quietly(make_args(tmp_path, [0, 3]))
    manifest = json.loads((tmp_path / puts[-2]).read_text())
    run_dir = tmp_path / puts[-2].rsplit("/", 1)[0]
    assert manifest["layers"], "an empty manifest would make this test vacuous"
    for name in manifest["layers"]:
        for step in manifest["steps"]:
            ext = manifest.get("format", "png")
            assert (run_dir / name / f"f{step:03d}.{ext}").exists(), f"layer {name} has no file for step {step}"
    for step in manifest["steps"]:
        assert (run_dir / "fronts" / f"f{step:03d}.json").exists()
    assert (run_dir / "lows.json").exists() and (run_dir / "pts").is_dir()


# --- failure handling --------------------------------------------------------

def publish_old_run(dest):
    sink = Sink(str(dest), True)
    sink.put("runs/OLD/manifest.json", json.dumps({"run": "OLD", "steps": [0]}).encode(), "application/json", "x")
    sink.put("latest.json", json.dumps({"run": "OLD", "manifest": "runs/OLD/manifest.json"}).encode(),
             "application/json", "x")
    return (Path(dest) / "latest.json").read_bytes()


def test_a_failing_step_leaves_the_previous_run_live(tmp_path, monkeypatch, puts):
    before = publish_old_run(tmp_path)
    puts.clear()
    real = build_run.synthetic_fields

    def failing(step):
        if step == 3:
            raise RuntimeError("download died")
        return real(step)

    monkeypatch.setattr(build_run, "synthetic_fields", failing)
    with pytest.raises(RuntimeError, match="download died"):
        build_quietly(make_args(tmp_path, [0, 3]))

    assert (tmp_path / "latest.json").read_bytes() == before, "the live pointer must not move"
    assert "latest.json" not in puts
    assert not any(k.endswith("/manifest.json") for k in puts), "no manifest for an incomplete run"


def test_the_scratch_directory_is_removed_even_when_a_step_fails(tmp_path, monkeypatch):
    made = []
    real_mkdtemp = tempfile.mkdtemp

    def tracking(*a, **kw):
        d = real_mkdtemp(*a, **kw)
        made.append(Path(d))
        return d

    monkeypatch.setattr(build_run.tempfile, "mkdtemp", tracking)
    monkeypatch.setattr(build_run, "synthetic_fields", lambda step: (_ for _ in ()).throw(RuntimeError("boom")))
    with pytest.raises(RuntimeError):
        build_quietly(make_args(tmp_path, [0]))
    assert made and not any(p.exists() for p in made)


def test_a_later_step_without_its_predecessor_is_refused(tmp_path):
    # Precipitation is accumulated, so step 3 alone has nothing to subtract.
    with pytest.raises(SystemExit, match="needs the step before it"):
        build_quietly(make_args(tmp_path, [3]))
    assert not (tmp_path / "latest.json").exists()


# --- the guard ---------------------------------------------------------------

def test_already_published_needs_a_matching_manifest(tmp_path):
    sink = Sink(str(tmp_path), True)
    assert build_run.already_published(sink, "R", [0]) is False            # nothing live

    sink.put("latest.json", json.dumps({"run": "R", "manifest": "runs/R/manifest.json"}).encode(), "a", "b")
    assert build_run.already_published(sink, "R", [0]) is False            # pointer but no manifest

    good = {"format_version": build_run.FORMAT_VERSION, "revision": build_run.REVISION, "steps": [0]}
    sink.put("runs/R/manifest.json", json.dumps(good).encode(), "a", "b")
    assert build_run.already_published(sink, "R", [0]) is True
    assert build_run.already_published(sink, "R", [0, 3]) is False         # different step list
    assert build_run.already_published(sink, "OTHER", [0]) is False        # a different run is live


# --- pruning -----------------------------------------------------------------

def make_runs(dest, names):
    sink = Sink(str(dest), True)
    for n in names:
        sink.put(f"runs/{n}/manifest.json", b"{}", "a", "b")
    return sink


def test_prune_keeps_the_newest_runs(tmp_path):
    sink = make_runs(tmp_path, ["r1", "r2", "r3", "r4", "r5"])
    build_run.prune(sink, keep=2, current="r5")
    assert sink.list_run_prefixes() == ["r4", "r5"]


def test_prune_never_deletes_the_current_run(tmp_path):
    sink = make_runs(tmp_path, ["r1", "r2", "r3", "r4", "r5"])
    build_run.prune(sink, keep=2, current="r2")           # e.g. a rebuild of an older cycle
    left = sink.list_run_prefixes()
    assert "r2" in left and len(left) == 2


def test_prune_with_fewer_runs_than_keep_deletes_nothing(tmp_path):
    sink = make_runs(tmp_path, ["r1", "r2"])
    build_run.prune(sink, keep=5, current="r2")
    assert sink.list_run_prefixes() == ["r1", "r2"]


# --- the storage layer -------------------------------------------------------

def test_local_sink_round_trips_and_honours_the_prefix(tmp_path):
    sink = Sink(str(tmp_path), True, prefix="aifs/")
    sink.put("a/b.json", b'{"x": 1}', "application/json", "no-cache")
    assert (tmp_path / "aifs" / "a" / "b.json").exists()
    assert sink.read_json("a/b.json") == {"x": 1}
    assert sink.read_json("missing.json") is None


def test_delete_run_removes_only_that_run(tmp_path):
    sink = make_runs(tmp_path, ["keep", "drop"])
    sink.delete_run("drop")
    assert sink.list_run_prefixes() == ["keep"]


def test_require_env(monkeypatch):
    monkeypatch.delenv("KL_TEST_VAR", raising=False)
    with pytest.raises(SystemExit, match="KL_TEST_VAR"):
        build_run.require_env("KL_TEST_VAR")
    monkeypatch.setenv("KL_TEST_VAR", "v")
    assert build_run.require_env("KL_TEST_VAR") == "v"


class FakeClient:
    """Stands in for the boto3 S3 client."""

    def __init__(self, error_code=None):
        self.error_code = error_code
        self.calls = []

    def get_object(self, **kw):
        from botocore.exceptions import ClientError

        raise ClientError({"Error": {"Code": self.error_code}}, "GetObject")

    def put_object(self, **kw):
        self.calls.append(kw)


def r2_sink(client):
    sink = object.__new__(Sink)          # skip __init__, which wants real credentials
    sink.dry_run, sink.prefix, sink.dest, sink.client, sink.bucket = False, "", "", client, "b"
    return sink


def test_r2_read_json_treats_only_a_missing_key_as_none():
    assert r2_sink(FakeClient("NoSuchKey")).read_json("latest.json") is None
    # An outage or bad credentials must raise, not look like "nothing published".
    from botocore.exceptions import ClientError

    with pytest.raises(ClientError):
        r2_sink(FakeClient("AccessDenied")).read_json("latest.json")


def test_r2_put_sets_content_encoding_only_when_given():
    client = FakeClient()
    sink = r2_sink(client)
    sink.put("k", b"x", "application/json", "no-cache")
    sink.put("k2", b"x", "application/octet-stream", "no-cache", content_encoding="gzip")
    assert "ContentEncoding" not in client.calls[0]
    assert client.calls[1]["ContentEncoding"] == "gzip"
    assert client.calls[0]["CacheControl"] == "no-cache" and client.calls[0]["Bucket"] == "b"


# --- small pure helpers ------------------------------------------------------

def test_parse_steps():
    assert build_run.parse_steps("0,3, 6,") == [0, 3, 6]
    assert build_run.parse_steps("") == []


def test_kelvin_fields_are_converted_to_celsius():
    unit, convert = build_run.CONVERSIONS["2t"]
    assert unit == "degC" and convert(273.15) == pytest.approx(0.0)
    assert build_run.CONVERSIONS["lcc"][1](0.5) == pytest.approx(50.0)     # fraction -> percent


def test_open_client_backs_off_short_instead_of_the_library_s_flat_120_s():
    client = build_run.open_client("ifs")
    assert client.retry_after == (10, 90, 2)       # start short, cap well under the 120 s default
    assert client.use_server_retry_after is True    # a server Retry-After header still overrides this


def test_fetch_gust_is_best_effort_not_fatal(tmp_path):
    """The whole point of pulling the gust field out of fetch_step: a bad or missing parameter here must
    never take a step down with it, the way "10fg" (should have been "10fg3") once did for the whole run."""

    class FailingClient:
        def retrieve(self, **kw):
            raise RuntimeError("No index entries for param=10fg3")

    run = dt.datetime(2026, 12, 29, 0, tzinfo=dt.timezone.utc)
    assert build_run.fetch_gust(FailingClient(), run, 93, tmp_path) is None
