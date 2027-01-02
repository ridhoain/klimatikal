"""ens_rain.py: the definition (totals, probabilities, percentiles), the window logic and the index selection."""
import json

import numpy as np
import pytest

import ens_rain as er
import pointseries as ps


def test_totals_difference_the_accumulation_and_convert_to_mm():
    end = np.full((50, 1, 2), 0.012, dtype=np.float32)       # metres since the start of the run
    start = np.full((50, 1, 2), 0.002, dtype=np.float32)
    assert er.window_totals(end, start)[0, 0, 0] == pytest.approx(10.0, abs=1e-4)
    assert er.window_totals(end, None)[0, 0, 0] == pytest.approx(12.0, abs=1e-4)


def test_negative_rounding_noise_is_clipped_to_zero():
    a = np.full((50, 1, 1), 0.0010000, dtype=np.float32)
    b = np.full((50, 1, 1), 0.0010001, dtype=np.float32)
    assert er.window_totals(a, b).min() == 0.0


def test_probability_is_the_member_share_at_or_above_each_threshold():
    totals = np.zeros((50, 1, 1), dtype=np.float32)
    totals[:25, 0, 0] = 1.0       # 25 members at exactly 1 mm: counts as >= 1 (the threshold is inclusive)
    totals[:10, 0, 0] = 12.0      # 10 members at 12 mm
    totals[:1, 0, 0] = 60.0       # 1 member at 60 mm
    p = er.probabilities(totals)
    assert p.dtype == np.uint8
    assert p[:, 0, 0].tolist() == [50, 20, 2]       # 25/50, 10/50, 1/50


def test_all_dry_and_all_wet_cells():
    dry = er.probabilities(np.zeros((50, 1, 1), dtype=np.float32))
    wet = er.probabilities(np.full((50, 1, 1), 80.0, dtype=np.float32))
    assert dry.max() == 0 and wet.min() == 100


def test_percentiles_are_ordered_and_use_linear_interpolation():
    totals = np.arange(50, dtype=np.float32).reshape(50, 1, 1)      # 0..49 mm
    q = er.percentiles(totals)
    assert q[:, 0, 0] == pytest.approx([0.0, 4.9, 12.25, 24.5, 36.75, 44.1, 49.0], abs=1e-4)
    assert (np.diff(q[:, 0, 0]) >= 0).all()


def test_windows_use_each_steps_own_accumulation_and_fetch_each_step_once():
    calls = []

    def fetch(step):
        calls.append(step)
        # every member has had 1 mm per hour: a 24 h window always totals 24 mm
        return np.full((50, 2, 2), step * 0.001, dtype=np.float32)

    out = er.rain_windows(fetch, ends=[24, 48, 72])
    assert calls == [24, 48, 72]                  # the previous window's end is reused as the next start
    for end in (24, 48, 72):
        assert out[end]["prob"][:, 0, 0].tolist() == [100, 100, 0]    # 24 mm: above 1 and 10, below 50
        assert out[end]["pct"][1, 0, 0] == pytest.approx(24.0, abs=1e-3)


def test_a_gap_between_windows_fetches_the_start_step():
    calls = []

    def fetch(step):
        calls.append(step)
        return np.zeros((50, 1, 1), dtype=np.float32)

    er.rain_windows(fetch, ends=[24, 72])
    assert calls == [24, 48, 72]


def _row(number, offset, length, param="tp", typ="pf"):
    return json.dumps({"param": param, "type": typ, "number": str(number), "_offset": offset, "_length": length})


def test_index_selection_keeps_only_perturbed_tp_in_member_order():
    lines = [_row(n, n * 100, 50) for n in range(50, 0, -1)]
    lines += [_row(1, 9, 9, param="2t"), _row(0, 9, 9, typ="cf")]
    ranges = er.select_tp_ranges(lines)
    assert len(ranges) == 50
    assert ranges[0] == (100, 50) and ranges[-1] == (5000, 50)


def test_index_with_a_missing_member_is_refused():
    with pytest.raises(ValueError):
        er.select_tp_ranges([_row(n, n * 100, 50) for n in range(1, 50)])


def test_url_for_a_run():
    assert er.run_url("2026-12-19T00Z", 24, "index") == (
        "https://data.ecmwf.int/forecasts/20261219/00z/ifs/0p25/enfo/20261219000000-24h-enfo-ef.index")


class MemSink:
    def __init__(self):
        self.files = {}

    def put(self, key, body, content_type, cache_control, content_encoding=None):
        self.files[key] = (body, content_encoding, cache_control)


def _result():
    from encoding import NLAT, NLON
    shape = (NLAT, NLON)
    out = {}
    for k, end in enumerate((24, 48)):
        prob = np.zeros((3,) + shape, dtype=np.uint8)
        prob[0, 100, 200], prob[1, 100, 200], prob[2, 100, 200] = 90 - k * 10, 40, 4
        pct = np.zeros((len(er.PERCENTILES),) + shape, dtype=np.float32)
        pct[:, 100, 200] = (0.5, 2.5, 6.0, 12.3, 30.0, 55.0 + k, 90.0)      # min, 10, 25, 50, 75, 90, max
        out[end] = {"prob": prob, "pct": pct}
    return out


def test_tiles_round_trip_in_the_page_format():
    import gzip
    series, ends = er.build_series(_result())
    assert ends == [24, 48]
    # cell (100, 200) is in tile (2, 5), row 20, col 0 inside it (tiles are 40 cells)
    raw = np.frombuffer(gzip.decompress(series.tile_bytes(2, 5)), dtype="<i2")
    rows, cols, nsteps = 40, 40, 2
    pos, got = 0, {}
    for name, (_, offset, scale, _) in er.ENS_VARS.items():
        n = nsteps * rows * cols
        block = raw[pos:pos + n].reshape(nsteps, rows, cols).astype(np.int32)
        pos += n
        got[name] = np.cumsum(block, axis=0) / scale + offset
    assert pos == raw.size
    assert got["p1"][:, 20, 0].tolist() == [90, 80]
    assert got["p10"][0, 20, 0] == 40 and got["p50"][0, 20, 0] == 4
    assert got["q10"][0, 20, 0] == pytest.approx(2.5) and got["q50"][0, 20, 0] == pytest.approx(12.3)
    assert got["q90"][:, 20, 0] == pytest.approx([55.0, 56.0])
    assert [got[k][0, 20, 0] for k in ("q0", "q25", "q75", "q100")] == pytest.approx([0.5, 6.0, 30.0, 90.0])


def test_publish_writes_tiles_then_meta_then_latest_last():
    sink = MemSink()
    written = er.publish(sink, "2026-12-19T00Z", _result())
    keys = list(sink.files)
    assert keys[-1] == "latest.json" and keys[-2] == "runs/2026-12-19T00Z/meta.json"
    assert sum(k.startswith("runs/2026-12-19T00Z/pts/") for k in keys) == ps.NTY * ps.NTX
    assert written > 0 and sink.files[keys[0]][1] == "gzip"
    meta = json.loads(sink.files["runs/2026-12-19T00Z/meta.json"][0])
    assert meta["definition"] == "ens_rain v3" and meta["points"]["steps"] == [24, 48]
    assert list(meta["points"]["vars"]) == list(er.ENS_VARS) and "caveat" in meta
    assert json.loads(sink.files["latest.json"][0]) == {"run": "2026-12-19T00Z", "meta": "runs/2026-12-19T00Z/meta.json"}


def test_candidate_runs_are_00z_and_12z_only_once_their_files_are_due():
    import datetime as dt
    utc = dt.timezone.utc
    assert er.candidate_runs(dt.datetime(2026, 12, 19, 8, 0, tzinfo=utc)) == ["2026-12-19T00Z", "2026-12-18T12Z"]
    assert er.candidate_runs(dt.datetime(2026, 12, 19, 7, 0, tzinfo=utc))[0] == "2026-12-18T12Z"    # 00z not due yet
    assert er.candidate_runs(dt.datetime(2026, 12, 19, 20, 0, tzinfo=utc))[0] == "2026-12-19T12Z"


def test_pick_run_takes_the_newest_run_that_is_actually_out():
    import datetime as dt
    now = dt.datetime(2026, 12, 19, 8, 0, tzinfo=dt.timezone.utc)
    assert er.pick_run(now, 120, ready=lambda r, s: True) == "2026-12-19T00Z"
    assert er.pick_run(now, 120, ready=lambda r, s: r.startswith("2026-12-18")) == "2026-12-18T12Z"
    assert er.pick_run(now, 120, ready=lambda r, s: False) is None


def test_prune_keeps_the_newest_runs():
    class S:
        deleted = []
        def list_run_prefixes(self): return ["a", "b", "c", "d", "e"]
        def delete_run(self, n): self.deleted.append(n)
    s = S()
    er.prune(s, keep=3)
    assert s.deleted == ["a", "b"]


def test_http_get_retries_with_a_growing_pause(monkeypatch):
    import http.client

    calls, pauses = [], []

    class Resp:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def read(self):
            return b"ok"

    def fake_urlopen(req, timeout):
        calls.append(req.full_url)
        if len(calls) < 4:
            raise http.client.RemoteDisconnected("Remote end closed connection without response")
        return Resp()

    monkeypatch.setattr(er.urllib.request, "urlopen", fake_urlopen)
    monkeypatch.setattr(er.time, "sleep", pauses.append)
    assert er.http_get("https://example.invalid/x") == b"ok"
    assert pauses == [5.0, 10.0, 20.0]
    assert [er.retry_pause(i) for i in range(7)] == [5.0, 10.0, 20.0, 40.0, 60.0, 60.0, 60.0]


def test_quantile_mapping_applies_only_inside_its_area_and_windows_and_keeps_member_order():
    totals = np.full((50, er.NLAT if hasattr(er, "NLAT") else 721, 1440), 20.0, dtype=np.float32)
    totals[:25] = 0.5
    inside, outside = (360, 1160), (100, 200)                    # 0 N 110 E, and 65 N 130 W
    out = er.calibrate(totals, 24)
    assert out[0][inside] == pytest.approx(0.0) and out[-1][inside] == pytest.approx(27.4, abs=0.2)
    assert out[0][outside] == 0.5 and out[-1][outside] == 20.0
    assert er.calibrate(totals, 72) is totals
    assert (np.diff(er.CALIBRATION["mapped_mm"]) >= 0).all()
