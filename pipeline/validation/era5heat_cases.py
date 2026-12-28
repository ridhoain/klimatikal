"""The days and regions used to check thermal.py against ERA5-HEAT (see docs/utci-validation.md).

Each case is one UTC day over one box. The fetch script also takes the last hours of the day
before, so every step of the day has a full 3 h window behind it.
"""
from __future__ import annotations

import datetime as dt

INDONESIA = (8, 95, -11, 141)        # N, W, S, E as the CDS wants it
MAINLAND = (24, 92, 5, 110)
NORTH_AUSTRALIA = (-10, 120, -25, 150)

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


# Days for fitting the UTCI correction (utci_correction.py). Chosen by month and region before any
# result was seen, kept apart from CASES above, which stay the test set the correction is judged on.
TRAIN_CASES = {
    f"{d}-{name}": dict(date=d, area=area, why="training day for utci_correction")
    for d, name, area in (
        ("2026-02-10", "indonesia", INDONESIA), ("2026-03-12", "indonesia", INDONESIA),
        ("2026-05-20", "indonesia", INDONESIA), ("2026-06-25", "indonesia", INDONESIA),
        ("2026-07-15", "indonesia", INDONESIA), ("2026-09-10", "indonesia", INDONESIA),
        ("2026-10-08", "indonesia", INDONESIA), ("2026-12-10", "indonesia", INDONESIA),
        ("2026-03-15", "mainland-sea", MAINLAND), ("2026-05-10", "mainland-sea", MAINLAND),
        ("2026-10-20", "north-australia", NORTH_AUSTRALIA), ("2026-12-05", "north-australia", NORTH_AUSTRALIA),
    )
}

# Days for the station correction field (utci_correction: the smoothed per-station part). One box
# over all three station regions, so each date is downloaded once. Five dates a month on fixed days
# of the month (3, 9, 15, 21, 27, moved by a day where that is a test or training day), chosen
# before any result was seen; no ERA5-HEAT is needed for them.
STATIONS_BOX = (24, 92, -25, 150)


def _station_dates() -> list[str]:
    taken = {c["date"] for c in (*CASES.values(), *TRAIN_CASES.values())}
    out = []
    for month in range(1, 13):
        for day in (3, 9, 15, 21, 27):
            d = dt.date(2026, month, day)
            while d.isoformat() in taken:
                d += dt.timedelta(days=1)
            if d <= dt.date(2026, 12, 20):
                out.append(d.isoformat())
    return out


FIELD_CASES = {f"{d}-maritime": dict(date=d, area=STATIONS_BOX, why="station correction field")
               for d in _station_dates()}
ALL_CASES = {**CASES, **TRAIN_CASES, **FIELD_CASES}
