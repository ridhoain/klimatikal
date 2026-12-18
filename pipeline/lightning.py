"""Lightning potential from the forecast's own convection fields (IFS only).

ECMWF's open data has no lightning field. What it does have is the two ingredients that lightning needs: energy for deep
convection (mucape, the most unstable CAPE, J/kg) and the parametrised convective rain that falls from it (cp, here as mm
per 3 h). Their product is a standard first-order lightning proxy (flash rate rises with CAPE times precipitation, as in
Romps et al. 2014). This is a potential, NOT a forecast of strikes: the model does not simulate lightning, the proxy is
not calibrated for Indonesia, and a 9 km model places convection roughly. The page says so wherever it draws it.

Definition (version 1, 18 December 2026):
    potential = mucape * cp_rate   where mucape >= 300 J/kg and cp_rate >= 0.3 mm/3h, else 0
The gates keep weak, shallow or stratiform rain from scoring. The page reads the product as classes (see map.js,
LIGHTNING_CLASSES): possible, likely, frequent.
"""
from __future__ import annotations

import numpy as np

VERSION = 1
CAPE_MIN = 300.0        # J/kg
RAIN_MIN = 0.3          # mm per 3 h of convective rain
RANGE_MAX = 30000.0     # J/kg * mm/3h: the top of the stored range, a strong tropical storm


def lightning_potential(mucape: np.ndarray, cp_rate: np.ndarray) -> np.ndarray:
    cape = np.clip(mucape, 0.0, None)
    rain = np.clip(cp_rate, 0.0, None)
    return np.where((cape >= CAPE_MIN) & (rain >= RAIN_MIN), cape * rain, 0.0)
