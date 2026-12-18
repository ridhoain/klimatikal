import numpy as np

from lightning import CAPE_MIN, RAIN_MIN, lightning_potential


def test_needs_both_energy_and_convective_rain():
    cape = np.array([2000.0, 2000.0, 100.0, 2000.0, 1500.0])
    rain = np.array([0.0, 0.1, 5.0, 3.0, 2.0])
    out = lightning_potential(cape, rain)
    assert list(out[:3]) == [0.0, 0.0, 0.0]          # no rain, too little rain, too little CAPE
    assert out[3] == 6000.0 and out[4] == 3000.0


def test_gates_are_inclusive_and_bad_values_clip():
    assert lightning_potential(np.array([CAPE_MIN]), np.array([RAIN_MIN]))[0] == CAPE_MIN * RAIN_MIN
    assert lightning_potential(np.array([-5.0]), np.array([4.0]))[0] == 0.0     # negative CAPE (a stable column) is nothing


def test_lightning_layer_is_built_for_ifs_only():
    import build_run
    assert "lightning" in build_run.MODELS["ifs"]["layers"]
    assert "lightning" not in build_run.MODELS["aifs"]["layers"]
    assert {"mucape", "cp"} <= set(build_run.MODELS["ifs"]["sfc"])
    assert not {"mucape", "cp"} & set(build_run.MODELS["aifs"]["sfc"])
