"""
Point time series for the meteogram: every step of a run, for one grid cell.

The weather PNGs are one image per step, so a point's whole forecast would
mean downloading every step of every layer (about 100 MB). This module writes
the same values the other way round: the globe is cut into 10 x 10 degree
tiles, each tile file holds all steps for the cells inside it, and the page
fetches one tile when someone picks a point (a few hundred KB, gzip).

Per tile file, for each variable in VARS order, an int16 array shaped
(steps, rows, cols), little endian, delta-coded along the step axis:

    stored[0] = raw[0];  stored[s] = raw[s] - raw[s-1]

and raw = round((value - offset) * scale), always inside 0..32767, so every
difference fits int16 too. Delta coding is what makes gzip worthwhile: a
temperature series changes by a few hundredths of a degree from step to step.
The page reverses it with a running sum and applies value = raw / scale + offset.

Tile (ty, tx) covers rows ty*TILE_CELLS.. and columns tx*TILE_CELLS.. of the
image grid (row 0 is 90 N, column 0 is 180 W; see encoding.reproject), so a
cell is found from latitude and longitude with no lookup table. The last tile
row is one cell tall (latitude -90).
"""

from __future__ import annotations

import gzip
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

import numpy as np

from encoding import NLAT, NLON

TILE_DEG = 10
TILE_CELLS = 40                     # 0.25 degree cells in 10 degrees
NTY = -(-NLAT // TILE_CELLS)        # 19: 18 full rows of tiles and the pole row
NTX = NLON // TILE_CELLS            # 36

# Mirrors wind_tiles.py's own UPLOAD_WORKERS, for the same reason: boto3 clients are documented safe for
# concurrent calls, and write() below uploads the same NTY*NTX count of independent tiles write_tiles does.
UPLOAD_WORKERS = 16
WRITE_LOG_EVERY = 100     # about 7 progress lines over NTY*NTX = 684 tiles

# name -> (field name in build_run, offset, scale, unit). raw = (value - offset) * scale.
VARS = {
    "t":   ("2t",  -100.0, 100.0, "degC"),
    "u":   ("10u", -100.0, 100.0, "m s-1"),
    "v":   ("10v", -100.0, 100.0, "m s-1"),
    "p":   ("tp",     0.0, 100.0, "mm/3h"),
    "c":   ("tcc",    0.0, 100.0, "%"),
    "msl": ("msl",  800.0, 100.0, "hPa"),
}
# Only for runs that compute the thermal layers (the radiation fields): the Heat stress meteogram plots them.
# Appended after VARS, so a run without them is byte-for-byte what it was, and the manifest lists what a run has.
HEAT_VARS = {
    "utci":  ("utci_sun",   -60.0, 100.0, "degC"),     # feels-like in direct sun (UTCI)
    "utcis": ("utci_shade", -60.0, 100.0, "degC"),     # feels-like in shade
    "uvi":   ("uvi",          0.0, 100.0, "index"),
    "rh":    ("rh",           0.0, 100.0, "%"),         # 2 m relative humidity, from temperature and dewpoint
    "sm":    ("sm",           0.0, 1000.0, "m3 m-3"),   # top-layer soil water; RAW_MAX stored where the run has none (see quantise)
}
# IFS only (no AIFS equivalent). Kept apart from HEAT_VARS, which is about the thermal/radiation layers, not wind;
# the Mountain hiking preset's wind-gust hazard is the only reader today.
GUST_VARS = {
    "g": ("10fg3", 0.0, 100.0, "m s-1"),      # max 10 m gust over the previous 3 h
}
# IFS only (no AIFS mucape). For the Local storms preset's click readout and meteogram; "storms" piggybacks on
# the same "radiation" flag as HEAT_VARS and GUST_VARS (true only for IFS), see build_run.py's PointSeries() call.
STORMS_VARS = {
    # scale 1.0, not 10: a raw value above RAW_MAX (32767) reads as missing (see quantise), so CAPE needs
    # headroom past the encoding layer's 4,000 J/kg display range for a rare real value above it.
    "cape": ("mucape", 0.0, 1.0, "J kg-1"),     # most-unstable CAPE
    "pwat": ("tcwv",   0.0, 100.0, "kg m-2"),   # precipitable water
}
RAW_MAX = 32767


def quantise(value: np.ndarray, offset: float, scale: float) -> np.ndarray:
    """NaN (no value) is stored as RAW_MAX, which the page reads as missing: no real variable reaches it."""
    raw = (np.asarray(value, dtype=np.float64) - offset) * scale
    return np.where(np.isnan(raw), RAW_MAX, np.clip(np.rint(np.nan_to_num(raw)), 0, RAW_MAX)).astype(np.int16)


class PointSeries:
    def __init__(self, nsteps: int, heat: bool = False, gust: bool = False, storms: bool = False,
                 variables: dict | None = None):
        """`variables` replaces the weather variables with another set of the same shape (ens_rain.py uses it for
        the ensemble rain tiles); "steps" is then whatever axis that set runs along."""
        self.nsteps = nsteps
        self.vars = dict(variables) if variables else {**VARS, **(HEAT_VARS if heat else {}), **(GUST_VARS if gust else {}),
                                                         **(STORMS_VARS if storms else {})}
        self.data = {name: np.zeros((nsteps, NLAT, NLON), dtype=np.int16) for name in self.vars}

    def add_step(self, index: int, fields: dict[str, np.ndarray]) -> None:
        for name, (field, offset, scale, _) in self.vars.items():
            self.data[name][index] = quantise(fields[field], offset, scale)

    def tile_bytes(self, ty: int, tx: int) -> bytes:
        r0, r1 = ty * TILE_CELLS, min((ty + 1) * TILE_CELLS, NLAT)
        c0, c1 = tx * TILE_CELLS, (tx + 1) * TILE_CELLS
        parts = []
        for name in self.vars:
            block = self.data[name][:, r0:r1, c0:c1].astype(np.int32)
            delta = block.copy()
            delta[1:] -= block[:-1]
            parts.append(delta.astype("<i2").tobytes())
        return gzip.compress(b"".join(parts), compresslevel=9, mtime=0)

    def meta(self, steps: list[int]) -> dict:
        return {
            "tile_deg": TILE_DEG, "tile_cells": TILE_CELLS, "tiles": [NTY, NTX],
            "nlat": NLAT, "nlon": NLON, "steps": steps, "path": "pts",
            "vars": {n: {"offset": o, "scale": s, "unit": u} for n, (_, o, s, u) in self.vars.items()},
            "encoding": "int16 LE, delta along steps, vars in order, gzip",
        }

    def write(self, sink, run_id: str, steps: list[int], cache_control: str, log=None,
              max_workers: int = UPLOAD_WORKERS) -> int:
        """Upload every tile concurrently, the same pattern wind_tiles.write_tiles already uses for its own
        684 tiles, and for the same reason: NTY*NTX network round trips in a row, one at a time, were still
        the stage running, with nothing logged, when a build timed out on 31 December 2026 (PR 201 added the
        progress log below first, to see that; this parallelises the loop itself, as PR 176 already did for
        write_tiles). `log`, if given, is called every WRITE_LOG_EVERY tiles as the pool completes them, in
        whatever order the workers finish in (not (ty, tx) order), with elapsed seconds and tiles done."""
        coords = [(ty, tx) for ty in range(NTY) for tx in range(NTX)]

        def upload(coord: tuple[int, int]) -> int:
            ty, tx = coord
            body = self.tile_bytes(ty, tx)
            sink.put(f"runs/{run_id}/pts/{ty}-{tx}.bin", body, "application/octet-stream",
                     cache_control, content_encoding="gzip")
            return len(body)

        total = 0
        started = time.perf_counter()
        with ThreadPoolExecutor(max_workers=max_workers) as pool:
            futures = [pool.submit(upload, coord) for coord in coords]
            for done, future in enumerate(as_completed(futures), 1):
                total += future.result()
                if log and done % WRITE_LOG_EVERY == 0:
                    log(f"meteogram tiles: {done}/{len(coords)} ({time.perf_counter() - started:.0f} s so far)")
        return total
