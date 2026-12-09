"""Tests for orography.py: the Terrarium round trip and the image orientation."""
import numpy as np
import pytest

import orography
from encoding import NLAT, NLON, reproject


def test_round_trip_is_within_a_256th_of_a_metre_including_below_sea_level():
    h = np.array([-422.0, -0.3, 0.0, 1.0, 1385.4, 2033.123, 8848.0])
    back = orography.decode_terrarium(orography.encode_terrarium(h))
    assert np.allclose(back, h, atol=1 / 256 + 1e-9)


def test_encoding_matches_the_terrarium_formula_for_known_values():
    rgb = orography.encode_terrarium(np.array([0.0, 1000.0]))
    assert rgb[0].tolist() == [128, 0, 0]                       # 0 m is R = 128: the flattening in map.js relies on this
    assert rgb[1].tolist() == [131, 232, 0]                     # 1000 m = 33768 = 131 * 256 + 232


def test_values_outside_the_earth_are_clamped_not_wrapped():
    back = orography.decode_terrarium(orography.encode_terrarium(np.array([-1e6, 1e6])))
    assert back[0] == pytest.approx(-32768.0) and back[1] == pytest.approx(32767.0, abs=1)


def test_geopotential_is_divided_by_standard_gravity():
    assert orography.height_from_geopotential(np.array([9.80665 * 1385.0]))[0] == pytest.approx(1385.0)


def test_image_orientation_north_first_and_west_first():
    """A ridge at 7.25 S, 109.75 E must land on that row and column of the image grid
    even when the source file runs south to north and from 0 to 360."""
    lats = np.linspace(-90.0, 90.0, NLAT)                       # south first, as a file may run
    lons = np.arange(0.0, 360.0, 0.25)
    field = np.zeros((NLAT, NLON))
    field[np.argmin(abs(lats - -7.25)), np.argmin(abs(lons - 109.75))] = 1385.0
    img = reproject(field, lats=lats, lons=lons)
    row, col = np.argwhere(img == 1385.0)[0]
    assert row == int((90.0 - -7.25) / 0.25) and col == int((109.75 + 180.0) / 0.25)
