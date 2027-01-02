"""clip_cells: cut the published grid cells to the land outline so edge cells do not show as full squares over the sea.

    python clip_cells.py OUT_DIR LAND.geojson [ADM1_CODE,...]

OUT_DIR is a publish_cells output folder (manifest.json holds the cell centres). LAND.geojson is a polygon layer of the land
(the OCHA COD-AB Indonesia adm2 layer, which includes the three non-district units: a forest and two reservoirs); the optional
list keeps only features whose adm1_srcid is in it (Java: ID31,ID32,ID33,ID34,ID35,ID36). Writes OUT_DIR/shape.json:

    {"schema": "klimatikal-climate-shape/1", "source", "method", "cell_size_deg", "clip": {"<cell index>": [ring, ...]}}

Only cells that the land does not fill completely get an entry; a ring is [[lon, lat], ...] rounded to 4 decimals. Each ring is one
piece of land inside the cell, so a cell split by a bay has several. Cells missing from `clip` are full squares.
The clip is a Sutherland-Hodgman cut of each land polygon's outer ring against the cell square, then Douglas-Peucker simplified to 0.0006 degrees (about 65 m). Lakes inside a polygon are not cut out.
Coast detail is that of the land layer; the rainfall value belongs to the whole 0.05 degree cell, not to the visible piece.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

SCHEMA = "klimatikal-climate-shape/1"
VERSION = "clip_cells 1"
HALF = 0.025
SIMPLIFY_DEG = 0.0006      # about 65 m: below one screen pixel at the deepest zoom of the page


def clip_ring(ring, x0, y0, x1, y1):
    """Sutherland-Hodgman: the part of a polygon ring inside the rectangle, as a list of (x, y) (empty if none)."""
    pts = [tuple(p) for p in ring]
    if pts and pts[0] == pts[-1]:
        pts = pts[:-1]
    edges = ((0, x0, True), (0, x1, False), (1, y0, True), (1, y1, False))      # axis, value, keep-greater-side
    for axis, val, keep_ge in edges:
        if not pts:
            break
        sign = 1.0 if keep_ge else -1.0
        out = []
        for i, cur in enumerate(pts):
            prev = pts[i - 1]
            ci, pi = sign * (cur[axis] - val) >= 0, sign * (prev[axis] - val) >= 0
            if ci != pi:
                t = (val - prev[axis]) / (cur[axis] - prev[axis])
                out.append((val, prev[1] + t * (cur[1] - prev[1])) if axis == 0 else (prev[0] + t * (cur[0] - prev[0]), val))
            if ci:
                out.append(cur)
        pts = out
    return pts


def area(pts) -> float:
    if len(pts) < 3:
        return 0.0
    a = np.asarray(pts, dtype=float)
    return abs(float(np.sum(a[:, 0] * np.roll(a[:, 1], -1) - np.roll(a[:, 0], -1) * a[:, 1]))) / 2.0


def _dp(pts, tol):
    """Douglas-Peucker on an open polyline (numpy array, n x 2): indices to keep."""
    keep = np.zeros(len(pts), dtype=bool)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        if b <= a + 1:
            continue
        p, q = pts[a], pts[b]
        d = q - p
        seg = pts[a + 1:b] - p
        n = np.hypot(*d)
        dist = np.hypot(seg[:, 0], seg[:, 1]) if n == 0 else np.abs(d[0] * seg[:, 1] - d[1] * seg[:, 0]) / n
        k = int(np.argmax(dist))
        if dist[k] > tol:
            keep[a + 1 + k] = True
            stack += [(a, a + 1 + k), (a + 1 + k, b)]
    return keep


def simplify_ring(pts, tol: float = SIMPLIFY_DEG):
    """Douglas-Peucker for a closed ring given without the repeated first point; keeps at least 3 points."""
    a = np.asarray(pts, dtype=float)
    if len(a) <= 4:
        return [tuple(p) for p in a]
    far = int(np.argmax(np.hypot(*(a - a[0]).T)))
    first, second = a[:far + 1], np.vstack([a[far:], a[:1]])
    k1, k2 = _dp(first, tol), _dp(second, tol)
    out = np.vstack([first[k1][:-1], second[k2][:-1]])
    return [tuple(p) for p in out] if len(out) >= 3 else [tuple(p) for p in a[:3]]


def land_polygons(fc: dict, adm1: set[str] | None):
    """(bbox, outer ring array) for every polygon part of the land layer."""
    out = []
    for f in fc["features"]:
        if adm1 is not None and f["properties"].get("adm1_srcid") not in adm1:
            continue
        g = f["geometry"]
        parts = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        for p in parts:
            r = np.asarray(p[0], dtype=float)
            out.append(((r[:, 0].min(), r[:, 1].min(), r[:, 0].max(), r[:, 1].max()), r))
    return out


def clip_cells(centres, polys, min_piece_frac: float = 0.0005):
    """For each cell centre: None if the land fills the square (to within a tiny fraction), else a list of rings, or [] if
    the land layer has nothing in it (the caller keeps the full square then)."""
    full = (2 * HALF) ** 2
    res = []
    for cx, cy in centres:
        x0, y0, x1, y1 = cx - HALF, cy - HALF, cx + HALF, cy + HALF
        rings, covered = [], 0.0
        for (bx0, by0, bx1, by1), r in polys:
            if bx1 < x0 or bx0 > x1 or by1 < y0 or by0 > y1:
                continue
            piece = clip_ring(r, x0, y0, x1, y1)
            a = area(piece)
            if a > min_piece_frac * full:
                rings.append(simplify_ring(piece))
                covered += a
        res.append(None if covered >= 0.999 * full else rings)
    return res


def build(out: Path, land: Path, adm1: set[str] | None = None) -> dict:
    out = Path(out)
    man = json.loads((out / "manifest.json").read_text())
    fc = json.loads(Path(land).read_text())
    polys = land_polygons(fc, adm1)
    res = clip_cells(list(zip(man["lon"], man["lat"])), polys)
    clip = {}
    for i, rings in enumerate(res):
        if rings is None or not rings:                 # full square, or no land found: leave the square
            continue
        clip[str(i)] = [[[round(x, 4), round(y, 4)] for x, y in r] + [[round(r[0][0], 4), round(r[0][1], 4)]] for r in rings]
    obj = {"schema": SCHEMA, "builder": VERSION, "source": "OCHA COD-AB Indonesia adm2 land polygons (CC BY-IGO)", "cell_size_deg": 2 * HALF,
           "method": "Sutherland-Hodgman cut of each land polygon outer ring against the cell square, simplified to 0.0006 degrees; lakes not cut out", "count": len(clip), "clip": clip,
           "empty": sum(1 for r in res if r == [])}
    (out / "shape.json").write_text(json.dumps(obj, separators=(",", ":")))
    man["shape"] = {"file": "shape.json", "clipped_cells": len(clip)}
    (out / "manifest.json").write_text(json.dumps(man, separators=(",", ":"), ensure_ascii=False))
    return obj


if __name__ == "__main__":
    if len(sys.argv) not in (3, 4):
        raise SystemExit(__doc__)
    o = build(Path(sys.argv[1]), Path(sys.argv[2]), set(sys.argv[3].split(",")) if len(sys.argv) == 4 else None)
    print(f"{o['count']} cells clipped, {o['empty']} cells with no land found (kept as squares)")
