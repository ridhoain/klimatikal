"""Tests for split_geo.py: line simplification and clipping into 30-degree map cells."""
import math

import pytest

import split_geo as sg


def length(line):
    return sum(math.dist(a, b) for a, b in zip(line, line[1:]))


# --- Douglas-Peucker ---------------------------------------------------------

def test_collinear_points_are_dropped_but_the_ends_are_kept():
    line = [[0, 0], [1, 0], [2, 0], [3, 0]]
    assert sg.douglas_peucker(line, 0.01) == [[0, 0], [3, 0]]


def test_a_real_corner_survives_and_a_tiny_wiggle_does_not():
    corner = [[0, 0], [5, 0], [5, 5]]
    assert sg.douglas_peucker(corner, 0.1) == corner
    wiggle = [[0, 0], [5, 0.01], [10, 0]]
    assert sg.douglas_peucker(wiggle, 0.1) == [[0, 0], [10, 0]]


def test_short_lines_are_returned_unchanged():
    assert sg.douglas_peucker([[0, 0], [1, 1]], 1.0) == [[0, 0], [1, 1]]
    assert sg.douglas_peucker([], 1.0) == []


def test_a_closed_ring_with_identical_ends_does_not_divide_by_zero():
    ring = [[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]]
    out = sg.douglas_peucker(ring, 0.1)
    assert out[0] == out[-1] == [0, 0] and len(out) >= 4


def test_every_removed_point_is_within_the_tolerance():
    line = [[x, math.sin(x) * 0.3] for x in [i * 0.1 for i in range(100)]]
    out = sg.douglas_peucker(line, 0.05)
    assert 2 <= len(out) < len(line)

    def dist_to_polyline(p, poly):
        best = 1e9
        for a, b in zip(poly, poly[1:]):
            dx, dy = b[0] - a[0], b[1] - a[1]
            t = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)))
            best = min(best, math.dist(p, (a[0] + t * dx, a[1] + t * dy)))
        return best

    assert max(dist_to_polyline(p, out) for p in line) <= 0.05 + 1e-9


# --- Chaikin -----------------------------------------------------------------

def test_chaikin_keeps_the_ends_so_cell_clipping_still_meets():
    line = [[0, 0], [10, 0], [10, 10]]
    out = sg.chaikin(line)
    assert out[0] == [0, 0] and out[-1] == [10, 10]
    assert len(out) == 2 * (len(line) - 1) + 2
    assert [10, 0] not in out                                     # the corner was cut


def test_chaikin_leaves_short_lines_alone():
    assert sg.chaikin([[0, 0], [1, 1]]) == [[0, 0], [1, 1]]


# --- thinning the coast ------------------------------------------------------

def test_thin_coast_drops_skerries_and_keeps_real_coastlines():
    skerry = [[0, 0], [0.2, 0.1], [0.3, 0.3], [0.1, 0.2]]            # well under MIN_RUN
    coast = [[0, 0], [1, 0.01], [2, 0], [3, 0.02], [4, 0]]
    out = sg.thin_coast([skerry, coast])
    assert len(out) == 1 and out[0][0] == [0, 0] and out[0][-1] == [4, 0]


# --- Liang-Barsky segment clipping ------------------------------------------

BOX = (0, 0, 10, 10)


def test_a_segment_inside_the_box_is_unchanged():
    assert sg.clip_segment([1, 1], [9, 9], *BOX) == ([1, 1], [9, 9])


def test_a_segment_crossing_an_edge_is_cut_at_the_edge():
    p, q = sg.clip_segment([5, 5], [15, 5], *BOX)
    assert p == [5, 5] and q == pytest.approx([10, 5])


def test_a_segment_through_the_box_is_cut_at_both_edges():
    p, q = sg.clip_segment([-5, 5], [15, 5], *BOX)
    assert p == pytest.approx([0, 5]) and q == pytest.approx([10, 5])


def test_a_segment_outside_or_parallel_outside_is_none():
    assert sg.clip_segment([11, 0], [12, 10], *BOX) is None
    assert sg.clip_segment([-5, 20], [15, 20], *BOX) is None
    assert sg.clip_segment([-1, -1], [-1, 11], *BOX) is None        # parallel to an edge, outside


# --- clipping a polyline -----------------------------------------------------

def test_a_line_wholly_inside_comes_back_as_one_piece():
    line = [[1, 1], [5, 5], [9, 1]]
    assert sg.clip_line(line, BOX) == [line]


def test_a_line_wholly_outside_gives_no_pieces():
    assert sg.clip_line([[20, 20], [30, 30]], BOX) == []


def test_a_line_that_leaves_and_re_enters_gives_two_pieces():
    line = [[5, 5], [15, 5], [15, 8], [5, 8]]
    pieces = sg.clip_line(line, BOX)
    assert len(pieces) == 2
    assert pieces[0][-1] == pytest.approx([10, 5]) and pieces[1][0] == pytest.approx([10, 8])


def test_adjacent_cells_split_a_line_without_gap_or_overlap():
    line = [[2, 2], [18, 6], [4, 9], [16, 1]]
    left = sg.clip_line(line, (0, 0, 10, 10))
    right = sg.clip_line(line, (10, 0, 20, 10))
    total = sum(length(p) for p in left) + sum(length(p) for p in right)
    assert total == pytest.approx(length(line))                 # nothing lost, nothing doubled
    for piece in left:
        assert all(0 <= x <= 10 + 1e-9 for x, _ in piece)
    for piece in right:
        assert all(10 - 1e-9 <= x <= 20 for x, _ in piece)
