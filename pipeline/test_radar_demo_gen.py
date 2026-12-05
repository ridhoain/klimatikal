"""Tests for radar_demo_gen.py: the placeholder radar tiles and their colour ramp."""
import numpy as np

import radar_demo_gen as rg


def colour(dbz):
    return rg.colour_for(np.array([float(dbz)])).reshape(-1, 4)[0].tolist()


def test_weak_echoes_below_the_first_stop_are_transparent():
    assert colour(0) == [0, 0, 0, 0] and colour(4.9) == [0, 0, 0, 0]


def test_each_stop_value_gives_exactly_its_colour():
    for dbz, rgba in rg.STOPS[:-1]:
        assert colour(dbz) == list(rgba), dbz
    assert colour(rg.STOPS[-1][0]) == list(rg.STOPS[-1][1])


def test_colours_are_interpolated_between_stops():
    (v0, c0), (v1, c1) = rg.STOPS[1], rg.STOPS[2]
    mid = colour((v0 + v1) / 2)
    assert mid == [round((a + b) / 2) for a, b in zip(c0, c1)]


def test_echoes_above_the_top_stop_stay_at_the_top_colour():
    assert colour(80) == list(rg.STOPS[-1][1])


def test_the_ramp_gets_more_opaque_with_intensity():
    alphas = [colour(v)[3] for v in range(5, 66, 5)]
    assert alphas == sorted(alphas)


def test_colour_for_keeps_the_input_shape_and_uses_uint8():
    out = rg.colour_for(np.zeros((7, 9)))
    assert out.shape == (7, 9, 4) and out.dtype == np.uint8


def test_synthetic_tiles_are_deterministic_per_seed_and_differ_between_seeds():
    a, b, c = rg.synthetic_tile(1), rg.synthetic_tile(1), rg.synthetic_tile(2)
    assert np.array_equal(a, b) and not np.array_equal(a, c)


def test_synthetic_tile_shape_and_range():
    t = rg.synthetic_tile(3)
    assert t.shape == (rg.SIZE, rg.SIZE)
    assert t.min() >= 0 and t.max() <= 65 and t.max() > 15      # has real echoes, not just noise


def test_demo_stations_are_unique_and_labelled_as_demo():
    ids = [s["id"] for s in rg.STATIONS]
    assert len(ids) == len(set(ids))
    assert all(i.startswith("demo-") and s["name"].endswith("(demo)") for i, s in zip(ids, rg.STATIONS))
    assert all(-90 <= s["lat"] <= 90 and -180 <= s["lon"] <= 180 for s in rg.STATIONS)
