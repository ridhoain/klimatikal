import json

import pytest

import clip_cells as cc


def sq(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)]


def test_clip_ring_inside_outside_and_half():
    assert cc.area(cc.clip_ring(sq(0, 0, 1, 1), 0.2, 0.2, 0.4, 0.4)) == pytest.approx(0.04)      # square swallows the rectangle: rectangle left
    assert cc.clip_ring(sq(5, 5, 6, 6), 0, 0, 1, 1) == []                                       # far away
    half = cc.clip_ring(sq(-1, -1, 0.5, 2), 0, 0, 1, 1)                                         # covers x 0 to 0.5 of the rectangle
    assert cc.area(half) == pytest.approx(0.5)
    assert cc.area(cc.clip_ring(sq(-1, -1, 2, 2), 0, 0, 1, 1)) == pytest.approx(1.0)            # rectangle inside the polygon


def test_clip_ring_triangle_hand_checked():
    tri = [(0, 0), (2, 0), (0, 2), (0, 0)]                 # hypotenuse x + y = 2 ; clip to the unit square: all of it lies under the line
    assert cc.area(cc.clip_ring(tri, 0, 0, 1, 1)) == pytest.approx(1.0)
    tri2 = [(0, 0), (1, 0), (0, 1), (0, 0)]                # x + y = 1: half of the unit square
    assert cc.area(cc.clip_ring(tri2, 0, 0, 1, 1)) == pytest.approx(0.5)


def _out(tmp_path, centres):
    (tmp_path / "manifest.json").write_text(json.dumps({"lon": [c[0] for c in centres], "lat": [c[1] for c in centres]}))
    return tmp_path


def _land(tmp_path, feats):
    p = tmp_path / "land.geojson"
    p.write_text(json.dumps({"type": "FeatureCollection", "features": feats}))
    return p


def feat(x0, y0, x1, y1, adm1="ID33"):
    return {"type": "Feature", "properties": {"adm1_srcid": adm1}, "geometry": {"type": "Polygon", "coordinates": [[list(p) for p in sq(x0, y0, x1, y1)]]}}


def test_build_clips_coast_cell_and_leaves_inland_cell(tmp_path):
    # cells: A at (110.025, -6.525) spans lon 110.00-110.05, lat -6.55 to -6.50; B next to it at (110.075, -6.525)
    out = _out(tmp_path, [(110.025, -6.525), (110.075, -6.525)])
    # land covers lon 110.00-110.075 (all of A, half of B) and lat -6.60 to -6.50
    o = cc.build(out, _land(tmp_path, [feat(110.0, -6.6, 110.075, -6.5)]))
    assert list(o["clip"]) == ["1"] and o["count"] == 1 and o["empty"] == 0
    ring = o["clip"]["1"][0]
    xs = [p[0] for p in ring]
    assert min(xs) == pytest.approx(110.05) and max(xs) == pytest.approx(110.075) and ring[0] == ring[-1]
    assert cc.area(ring[:-1]) == pytest.approx(0.025 * 0.05)
    assert json.loads((out / "manifest.json").read_text())["shape"]["clipped_cells"] == 1


def test_build_two_pieces_and_adm1_filter_and_no_land(tmp_path):
    out = _out(tmp_path, [(110.025, -6.525), (115.0, -6.0)])
    land = _land(tmp_path, [feat(110.0, -6.6, 110.01, -6.5), feat(110.04, -6.6, 110.05, -6.5), feat(110.0, -6.6, 110.05, -6.5, adm1="ID99")])
    o = cc.build(out, land, {"ID33"})
    assert len(o["clip"]["0"]) == 2                                       # a bay between two strips of land: two pieces
    assert o["empty"] == 1 and "1" not in o["clip"]                       # the far cell has no land: left as a square
    o2 = cc.build(out, land)                                              # without the filter the ID99 polygon fills cell 0 completely
    assert "0" not in o2["clip"]


def test_simplify_ring_drops_flat_points_keeps_corners():
    import numpy as np
    ring = [(0, 0), (0.5, 0.00001), (1, 0), (1, 1), (0, 1)]       # one point barely off the bottom edge
    out = cc.simplify_ring(ring, 0.001)
    assert (0.5, 0.00001) not in out and len(out) == 4
    assert cc.area(out) == pytest.approx(1.0)
    assert len(cc.simplify_ring([(0, 0), (1, 0), (1, 1)], 0.5)) == 3
    assert np.isclose(cc.area(cc.simplify_ring(cc.clip_ring(sq(0, 0, 2, 2), 0.5, 0.5, 1.5, 1.5)[:-0 or None], 0.001)), 1.0)
