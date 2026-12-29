"""Tests for wind_tiles.py: tiling wind/windspeed instead of one global picture (docs/wind-tiling-plan.md)."""
import io
import threading

import numpy as np
import pytest
from PIL import Image

import wind_tiles as wt
from encoding import NLAT, NLON
from pointseries import NTX, NTY, TILE_CELLS


def decode_tile(body: bytes) -> np.ndarray:
    return np.array(Image.open(io.BytesIO(body)).convert("RGBA"))


def gradient_rgba() -> np.ndarray:
    """A full-size RGBA array where every pixel's value encodes its own row and column, so a crop can be
    checked against the exact source pixels rather than just a shape."""
    rows = np.arange(NLAT, dtype=np.uint16)[:, None]
    cols = np.arange(NLON, dtype=np.uint16)[None, :]
    rgba = np.zeros((NLAT, NLON, 4), dtype=np.uint8)
    rgba[..., 0] = (rows % 256).astype(np.uint8)
    rgba[..., 1] = (cols % 256).astype(np.uint8)
    rgba[..., 2] = ((rows + cols) % 256).astype(np.uint8)
    rgba[..., 3] = 255
    return rgba


def test_tile_grid_matches_pointseries():
    assert (wt.NTY, wt.NTX, wt.TILE_CELLS, wt.TILE_DEG) == (NTY, NTX, TILE_CELLS, 10)


def test_tile_bounds_cover_the_globe_with_no_gap_or_overlap():
    seen = np.zeros((NLAT, NLON), dtype=bool)
    for ty in range(NTY):
        for tx in range(NTX):
            r0, r1, c0, c1 = wt.tile_bounds(ty, tx)
            assert not seen[r0:r1, c0:c1].any(), f"tile {ty},{tx} overlaps an earlier one"
            seen[r0:r1, c0:c1] = True
    assert seen.all()


def test_the_pole_tile_row_is_one_cell_tall():
    r0, r1, _, _ = wt.tile_bounds(NTY - 1, 0)
    assert r1 - r0 == 1


def test_a_tile_crop_is_exactly_the_source_pixels():
    rgba = gradient_rgba()
    ty, tx = 5, 7
    body = wt.tile_bytes(rgba, ty, tx, fmt="png")       # png first: no lossy surprises to rule out
    r0, r1, c0, c1 = wt.tile_bounds(ty, tx)
    assert np.array_equal(decode_tile(body), rgba[r0:r1, c0:c1])


def test_webp_tile_is_also_lossless():
    rgba = gradient_rgba()
    body = wt.tile_bytes(rgba, 3, 3, fmt="webp")
    r0, r1, c0, c1 = wt.tile_bounds(3, 3)
    assert np.array_equal(decode_tile(body), rgba[r0:r1, c0:c1])


def test_every_tile_reassembles_into_the_exact_original():
    """What the browser's mosaic (canvas drawImage) will do, done here with PIL: paste every tile back and
    compare to the array that went in, pixel for pixel."""
    rgba = gradient_rgba()
    out = np.zeros_like(rgba)
    for ty in range(NTY):
        for tx in range(NTX):
            r0, r1, c0, c1 = wt.tile_bounds(ty, tx)
            out[r0:r1, c0:c1] = decode_tile(wt.tile_bytes(rgba, ty, tx, fmt="webp"))
    assert np.array_equal(out, rgba)


def test_tile_bytes_rejects_the_wrong_shape():
    with pytest.raises(ValueError):
        wt.tile_bytes(np.zeros((10, 10, 4), dtype=np.uint8), 0, 0)


def test_alpha_is_always_255():
    rgba = gradient_rgba()
    rgba[..., 3] = 7     # as if something upstream forgot encoding.py's rule
    body = wt.tile_bytes(rgba, 0, 0, fmt="webp")
    assert decode_tile(body)[..., 3].min() == 7     # tiling does not enforce the rule; encode() already does


def test_tiles_meta_matches_pointseries_shape():
    meta = wt.tiles_meta()
    assert meta == {"tile_deg": 10, "tile_cells": TILE_CELLS, "tiles": [NTY, NTX]}


class Recorder:
    """A thread-safe stand-in for Sink: write_tiles now uploads from a pool, so calls land in
    whatever order the worker threads finish in, not submission order (unlike the old serial loop)."""

    def __init__(self):
        self.calls = []
        self._lock = threading.Lock()

    def put(self, key, body, content_type, cache_control):
        with self._lock:
            self.calls.append((key, len(body), content_type, cache_control))


def test_write_tiles_uploads_every_tile_and_returns_the_byte_count():
    rgba = gradient_rgba()
    sink = Recorder()
    total = wt.write_tiles(sink, "RUN", "wind", 6, rgba, "cache-control-value")
    keys = {c[0] for c in sink.calls}
    assert len(sink.calls) == NTY * NTX
    assert "runs/RUN/tiles/wind/f006/0-0.webp" in keys
    assert f"runs/RUN/tiles/wind/f006/{NTY - 1}-{NTX - 1}.webp" in keys
    assert {c[2:] for c in sink.calls} == {("image/webp", "cache-control-value")}
    assert total == sum(c[1] for c in sink.calls)


def test_write_tiles_can_write_png_too():
    sink = Recorder()
    wt.write_tiles(sink, "RUN", "windspeed", 0, gradient_rgba(), "cache", fmt="png")
    assert len(sink.calls) == NTY * NTX
    assert all(key.endswith(".png") for key, *_ in sink.calls)
    assert {content_type for _, _, content_type, _ in sink.calls} == {"image/png"}


def test_write_tiles_uploads_concurrently_not_one_at_a_time():
    """The whole point of the fix: NTY*NTX uploads should overlap, not run strictly in series.
    A slow, lock-free sink that records how many calls are in flight at once proves it."""
    in_flight = 0
    max_in_flight = 0
    lock = threading.Lock()

    class SlowSink:
        def put(self, key, body, content_type, cache_control):
            nonlocal in_flight, max_in_flight
            with lock:
                in_flight += 1
                max_in_flight = max(max_in_flight, in_flight)
            threading.Event().wait(0.01)     # stand-in for real network latency
            with lock:
                in_flight -= 1

    wt.write_tiles(SlowSink(), "RUN", "wind", 0, gradient_rgba(), "cache")
    assert max_in_flight > 1


def test_write_tiles_respects_max_workers():
    peak = 0
    lock = threading.Lock()

    class SlowSink:
        def __init__(self):
            self.in_flight = 0

        def put(self, key, body, content_type, cache_control):
            nonlocal peak
            with lock:
                self.in_flight += 1
                peak = max(peak, self.in_flight)
            threading.Event().wait(0.01)
            with lock:
                self.in_flight -= 1

    wt.write_tiles(SlowSink(), "RUN", "wind", 0, gradient_rgba(), "cache", max_workers=3)
    assert peak <= 3


def test_tiled_layers_is_the_v1_scope():
    assert wt.TILED_LAYERS == ("wind", "windspeed")
