"""Tests for pointseries.py: the meteogram tile encoding the page decodes in JavaScript.

The decode rule (documented in the module): int16 little endian, delta coded
along the step axis, variables in VARS order, gzip; value = raw / scale + offset.
"""
import gzip
import threading

import numpy as np
import pytest

import pointseries as ps
from encoding import NLAT, NLON


def fields_for(step, t=15.0):
    shape = (NLAT, NLON)
    return {"2t": np.full(shape, t + step), "10u": np.full(shape, 3.0), "10v": np.full(shape, -4.0),
            "tp": np.full(shape, 0.5 * step), "tcc": np.full(shape, 40.0 + step), "msl": np.full(shape, 1010.0)}


def decode_tile(blob, nsteps, rows, cols):
    """What the page does: gunzip, un-delta with a running sum, then raw / scale + offset."""
    raw = np.frombuffer(gzip.decompress(blob), dtype="<i2")
    out, pos = {}, 0
    for name, (_, offset, scale, _) in ps.VARS.items():
        n = nsteps * rows * cols
        block = raw[pos:pos + n].reshape(nsteps, rows, cols).astype(np.int32)
        pos += n
        out[name] = np.cumsum(block, axis=0) / scale + offset
    assert pos == raw.size, "no bytes left over"
    return out


def test_tile_grid_covers_the_globe():
    assert ps.NTY == 19 and ps.NTX == 36
    assert ps.NTX * ps.TILE_CELLS == NLON
    assert (ps.NTY - 1) * ps.TILE_CELLS + 1 == NLAT        # the last tile row is the pole row, one cell tall


def test_quantise_rounds_clips_and_uses_int16():
    q = ps.quantise(np.array([-200.0, 15.0, 1e9]), offset=-100.0, scale=100.0)
    assert q.dtype == np.int16
    assert q.tolist() == [0, 11500, ps.RAW_MAX]            # below range, exact, above range


def test_every_raw_value_and_every_delta_fits_int16():
    assert ps.RAW_MAX * 2 < 2 ** 16 and ps.RAW_MAX == np.iinfo(np.int16).max


def test_tile_round_trips_through_the_documented_decode():
    series = ps.PointSeries(3)
    for i in range(3):
        series.add_step(i, fields_for(i))
    blob = series.tile_bytes(5, 7)
    got = decode_tile(blob, 3, ps.TILE_CELLS, ps.TILE_CELLS)
    for i in range(3):
        assert got["t"][i] == pytest.approx(15.0 + i, abs=0.01)
        assert got["u"][i] == pytest.approx(3.0, abs=0.01)
        assert got["v"][i] == pytest.approx(-4.0, abs=0.01)
        assert got["p"][i] == pytest.approx(0.5 * i, abs=0.01)
        assert got["msl"][i] == pytest.approx(1010.0, abs=0.01)


def test_the_pole_tile_row_is_one_cell_tall():
    series = ps.PointSeries(2)
    for i in range(2):
        series.add_step(i, fields_for(i))
    blob = series.tile_bytes(ps.NTY - 1, 0)
    got = decode_tile(blob, 2, 1, ps.TILE_CELLS)
    assert got["t"].shape == (2, 1, ps.TILE_CELLS)


def test_a_cell_is_found_from_its_lat_lon_without_a_lookup_table():
    series = ps.PointSeries(1)
    fields = fields_for(0)
    fields["2t"] = fields["2t"].copy()
    row, col = 100, 250                                    # 65 N, 97.5 E on the 0.25 degree grid
    fields["2t"][row, col] = 33.0
    series.add_step(0, fields)
    ty, tx = row // ps.TILE_CELLS, col // ps.TILE_CELLS
    got = decode_tile(series.tile_bytes(ty, tx), 1, ps.TILE_CELLS, ps.TILE_CELLS)
    assert got["t"][0, row % ps.TILE_CELLS, col % ps.TILE_CELLS] == pytest.approx(33.0, abs=0.01)


def test_output_is_deterministic():
    a, b = ps.PointSeries(2), ps.PointSeries(2)
    for s in (a, b):
        for i in range(2):
            s.add_step(i, fields_for(i))
    assert a.tile_bytes(3, 3) == b.tile_bytes(3, 3)        # gzip mtime is pinned to 0


def test_meta_describes_the_files():
    meta = ps.PointSeries(2).meta([0, 3])
    assert meta["tiles"] == [ps.NTY, ps.NTX] and meta["steps"] == [0, 3] and meta["path"] == "pts"
    assert list(meta["vars"]) == list(ps.VARS)             # the decode order is the VARS order
    assert meta["vars"]["t"] == {"offset": -100.0, "scale": 100.0, "unit": "degC"}


class Recorder:
    """A thread-safe stand-in for Sink: write() now uploads from a pool, so calls land in whatever order
    the worker threads finish in, not submission order (unlike the old serial loop)."""

    def __init__(self):
        self.calls = []
        self._lock = threading.Lock()

    def put(self, key, body, content_type, cache_control, content_encoding=None):
        with self._lock:
            self.calls.append((key, len(body), content_type, cache_control, content_encoding))


def test_write_uploads_every_tile_gzipped_and_returns_the_byte_count():
    series = ps.PointSeries(1)
    series.add_step(0, fields_for(0))
    sink = Recorder()
    total = series.write(sink, "RUN", [0], "cache")
    keys = {c[0] for c in sink.calls}
    assert len(sink.calls) == ps.NTY * ps.NTX
    assert "runs/RUN/pts/0-0.bin" in keys
    assert f"runs/RUN/pts/{ps.NTY - 1}-{ps.NTX - 1}.bin" in keys
    assert {c[2:] for c in sink.calls} == {("application/octet-stream", "cache", "gzip")}
    assert total == sum(c[1] for c in sink.calls)


def test_write_uploads_concurrently_not_one_at_a_time():
    """The whole point of the fix: NTY*NTX uploads should overlap, not run strictly in series.
    A slow, lock-free sink that records how many calls are in flight at once proves it."""
    series = ps.PointSeries(1)
    series.add_step(0, fields_for(0))
    in_flight = 0
    max_in_flight = 0
    lock = threading.Lock()

    class SlowSink:
        def put(self, key, body, content_type, cache_control, content_encoding=None):
            nonlocal in_flight, max_in_flight
            with lock:
                in_flight += 1
                max_in_flight = max(max_in_flight, in_flight)
            threading.Event().wait(0.01)     # stand-in for real network latency
            with lock:
                in_flight -= 1

    series.write(SlowSink(), "RUN", [0], "cache")
    assert max_in_flight > 1


def test_write_respects_max_workers():
    series = ps.PointSeries(1)
    series.add_step(0, fields_for(0))
    peak = 0
    lock = threading.Lock()

    class SlowSink:
        def __init__(self):
            self.in_flight = 0

        def put(self, key, body, content_type, cache_control, content_encoding=None):
            nonlocal peak
            with lock:
                self.in_flight += 1
                peak = max(peak, self.in_flight)
            threading.Event().wait(0.01)
            with lock:
                self.in_flight -= 1

    series.write(SlowSink(), "RUN", [0], "cache", max_workers=3)
    assert peak <= 3


def test_write_logs_progress_every_write_log_every_tiles():
    series = ps.PointSeries(1)
    series.add_step(0, fields_for(0))
    sink = Recorder()
    messages = []
    series.write(sink, "RUN", [0], "cache", log=messages.append, max_workers=4)
    assert len(messages) == (ps.NTY * ps.NTX) // ps.WRITE_LOG_EVERY       # 684 // 100 = 6
    assert all("meteogram tiles:" in m for m in messages)


def test_heat_series_add_utci_and_uv_after_the_standard_variables_and_round_trip():
    shape = (NLAT, NLON)
    f = fields_for(0)
    f.update({"utci_sun": np.full(shape, 41.2), "utci_shade": np.full(shape, 33.4), "uvi": np.full(shape, 7.6),
              "rh": np.full(shape, 63.0), "sm": np.full(shape, 0.31)})
    series = ps.PointSeries(1, heat=True)
    series.add_step(0, f)
    assert list(series.meta([0])["vars"]) == ["t", "u", "v", "p", "c", "msl", "utci", "utcis", "uvi", "rh", "sm"]
    raw = np.frombuffer(gzip.decompress(series.tile_bytes(0, 0)), dtype="<i2")
    rows, cols = ps.TILE_CELLS, ps.TILE_CELLS
    n = rows * cols
    blocks = raw.reshape(11, n)
    for k, (name, want) in enumerate([("utci", 41.2), ("utcis", 33.4), ("uvi", 7.6), ("rh", 63.0), ("sm", 0.31)], start=6):
        _, offset, scale, _ = series.vars[name]
        assert blocks[k][0] / scale + offset == pytest.approx(want, abs=0.01)


def test_a_run_without_heat_fields_keeps_the_original_six_variables():
    assert list(ps.PointSeries(1).meta([0])["vars"]) == ["t", "u", "v", "p", "c", "msl"]


def test_gust_series_adds_g_after_the_standard_variables_and_round_trips():
    shape = (NLAT, NLON)
    f = fields_for(0)
    f["10fg3"] = np.full(shape, 18.4)
    series = ps.PointSeries(1, gust=True)
    series.add_step(0, f)
    assert list(series.meta([0])["vars"]) == ["t", "u", "v", "p", "c", "msl", "g"]
    raw = np.frombuffer(gzip.decompress(series.tile_bytes(0, 0)), dtype="<i2")
    rows, cols = ps.TILE_CELLS, ps.TILE_CELLS
    n = rows * cols
    blocks = raw.reshape(7, n)
    _, offset, scale, _ = series.vars["g"]
    assert blocks[6][0] / scale + offset == pytest.approx(18.4, abs=0.01)


def test_a_run_without_gust_keeps_the_original_six_variables():
    assert list(ps.PointSeries(1, gust=False).meta([0])["vars"]) == ["t", "u", "v", "p", "c", "msl"]


def test_a_missing_value_is_stored_as_the_missing_marker_not_as_zero():
    raw = ps.quantise(np.array([0.31, np.nan]), 0.0, 1000.0)
    assert list(raw) == [310, ps.RAW_MAX]
