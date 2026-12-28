"""The days and regions used to check thermal.py against ERA5-HEAT (see docs/utci-validation.md).

Each case is one UTC day over one box. The fetch script also takes the last hours of the day
before, so every step of the day has a full 3 h window behind it.
"""
from __future__ import annotations

INDONESIA = (8, 95, -11, 141)        # N, W, S, E as the CDS wants it

CASES = {
    # The first check (one day, November transition season, Indonesia).
    "2026-11-05-indonesia": dict(date="2026-11-05", area=INDONESIA,
                                 why="first check; transition season, inter-monsoon"),
    # Wet season: north-west monsoon over Java and the Lesser Sundas, deep cloud.
    "2026-01-20-indonesia": dict(date="2026-01-20", area=INDONESIA,
                                 why="DJF wet monsoon; cloudy"),
    # Transition from wet to dry.
    "2026-04-15-indonesia": dict(date="2026-04-15", area=INDONESIA,
                                 why="MAM transition"),
    # Dry season: south-east monsoon, clear skies over Java and Nusa Tenggara.
    "2026-08-12-indonesia": dict(date="2026-08-12", area=INDONESIA,
                                 why="JJA dry season; clear south of the equator"),
    # Mainland Southeast Asia in its hot season, before the south-west monsoon.
    "2026-04-20-mainland-sea": dict(date="2026-04-20", area=(24, 92, 5, 110),
                                    why="hot pre-monsoon season; Thailand, Myanmar, Indochina"),
    # Northern Australia before its monsoon: hot, dry, mostly clear, large desert sun load.
    "2026-11-25-north-australia": dict(date="2026-11-25", area=(-10, 120, -25, 150),
                                       why="hot, dry pre-monsoon; outside the tropics' cloud belt"),
}
