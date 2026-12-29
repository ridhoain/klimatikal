"""
Tile wind and wind speed instead of shipping one global picture per step.

Pipeline side only (see docs/wind-tiling-plan.md for the plan and what is
still open). This writes tile files alongside the existing global image,
which stays published unchanged, so nothing a visitor sees changes until the
browser side reads the manifest's "tiles" block (not built yet).

Reuses pointseries.py's tile grid (TILE_DEG, TILE_CELLS, NTY, NTX) so the
codebase has one tiling scheme, not two: tile (ty, tx) covers rows
ty*TILE_CELLS.. and columns tx*TILE_CELLS.. of the image grid (row 0 is 90 N,
column 0 is 180 W, same as the global picture; see encoding.reproject), so a
tile is found from latitude and longitude with no lookup table, exactly as a
point-series tile is. The last tile row is one cell tall (latitude -90).

Each tile is the same RGBA bytes the global picture would have in that crop,
lossless, so the browser's existing decode (encoding.decode, the fragment
shader) needs no change once it reads tiles instead of one picture.
"""

from __future__ import annotations

import io
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

from encoding import NLAT, NLON
from pointseries import NTX, NTY, TILE_CELLS, TILE_DEG

# v1 scope (see the plan): the two layers the map spends the most bytes on
# for the view it actually shows. Other layers stay as one global image.
TILED_LAYERS = ("wind", "windspeed")

# Tiles are tiny and independent, so a thread pool overlaps their network
# latency instead of paying it NTY*NTX times in a row: that serial version
# pushed a run's total runtime well past the pipeline workflow's 90-minute
# job timeout the first night it ran (see docs/wind-tiling-plan.md). boto3
# clients are documented as safe for concurrent calls from multiple threads,
# so every tile in a layer's step shares the one client Sink already holds.
UPLOAD_WORKERS = 16


def tile_bounds(ty: int, tx: int) -> tuple[int, int, int, int]:
    """Row/column bounds of one tile: (r0, r1, c0, c1), half-open."""
    r0, r1 = ty * TILE_CELLS, min((ty + 1) * TILE_CELLS, NLAT)
    c0, c1 = tx * TILE_CELLS, (tx + 1) * TILE_CELLS
    return r0, r1, c0, c1


def tile_bytes(rgba: np.ndarray, ty: int, tx: int, fmt: str = "webp") -> bytes:
    """One tile's picture, lossless, cropped from the already-encoded global RGBA array (encoding.encode's output)."""
    if rgba.shape[:2] != (NLAT, NLON):
        raise ValueError(f"expected {(NLAT, NLON)}, got {rgba.shape[:2]}")
    r0, r1, c0, c1 = tile_bounds(ty, tx)
    img = Image.fromarray(rgba[r0:r1, c0:c1], mode="RGBA")
    buf = io.BytesIO()
    if fmt == "webp":
        img.save(buf, format="WEBP", lossless=True, quality=100, method=4, exact=True)
    else:
        img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def tiles_meta() -> dict:
    """The manifest block a tiled layer carries. Shape matches pointseries.meta()'s "tiles"/"tile_deg"/"tile_cells"
    so the browser's tile math, once built, is the same for both."""
    return {"tile_deg": TILE_DEG, "tile_cells": TILE_CELLS, "tiles": [NTY, NTX]}


def write_tiles(sink, run_id: str, layer: str, step: int, rgba: np.ndarray, cache_control: str,
                 fmt: str = "webp", max_workers: int = UPLOAD_WORKERS) -> int:
    """Publish every tile for one layer's one step, uploaded concurrently. Returns the bytes written."""

    def upload(coord: tuple[int, int]) -> int:
        ty, tx = coord
        body = tile_bytes(rgba, ty, tx, fmt)
        sink.put(f"runs/{run_id}/tiles/{layer}/f{step:03d}/{ty}-{tx}.{fmt}", body,
                  f"image/{fmt}", cache_control)
        return len(body)

    coords = [(ty, tx) for ty in range(NTY) for tx in range(NTX)]
    with ThreadPoolExecutor(max_workers=max_workers) as pool:
        return sum(pool.map(upload, coords))
