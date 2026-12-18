"""Parser tests for ibtracs.py on a tiny hand-made CSV in IBTrACS v04 layout (two header rows).

    python -m pytest test_ibtracs.py
"""
from datetime import datetime, timezone

import ibtracs

NOW = datetime(2026, 12, 17, 9, 0, tzinfo=timezone.utc)
HEAD = "SID,SEASON,NUMBER,BASIN,SUBBASIN,NAME,ISO_TIME,NATURE,LAT,LON,WMO_WIND,WMO_PRES,WMO_AGENCY,TRACK_TYPE,USA_WIND\n"
UNITS = " ,Year, , , , , , ,degrees_north,degrees_east,kts,mb, , ,kts\n"


def row(sid, name, t, lat, lon, wmo, track="main", usa=""):
    return f"{sid},2026,1,SP,MM,{name},{t},TS,{lat},{lon},{wmo},990,x,{track},{usa}\n"


def parse(*rows):
    return ibtracs.parse(HEAD + UNITS + "".join(rows), NOW)


def test_one_event_per_storm_and_day_nearest_noon():
    ev = parse(row("A1", "ALPHA", "2026-12-10 00:00:00", -12, 115, 40),
               row("A1", "ALPHA", "2026-12-10 12:00:00", -12.5, 114, 45),
               row("A1", "ALPHA", "2026-12-10 18:00:00", -13, 113, 50))
    assert len(ev) == 1 and (ev[0]["lat"], ev[0]["lon"], ev[0]["kt"]) == (-12.5, 114.0, 45)


def test_weak_missing_wind_and_spur_tracks_are_dropped():
    ev = parse(row("A1", "ALPHA", "2026-12-10 12:00:00", -12, 115, 25),
               row("A1", "ALPHA", "2026-12-11 12:00:00", -12, 115, " "),
               row("A1", "ALPHA", "2026-12-12 12:00:00", -12, 115, 50, track="spur-track"))
    assert ev == []


def test_usa_wind_used_when_wmo_missing_and_window_applies():
    ev = parse(row("A1", "ALPHA", "2026-12-11 12:00:00", -12, 115, " ", usa="55"),
               row("A0", "OLD", "2026-08-01 12:00:00", -12, 115, 60))
    assert [(e["sid"], e["kt"]) for e in ev] == [("A1", 55)]


def test_unnamed_and_provisional_flags():
    ev = parse(row("A1", "NOT_NAMED", "2026-12-16 12:00:00", 10, -170, 40, track="PROVISIONAL"))
    assert ev[0]["name"] == "" and ev[0]["provisional"] is True and ev[0]["lon"] == -170.0


def test_check_rejects_a_wrong_or_short_file():
    import pytest
    for bad in ("<html>Service unavailable</html>", HEAD + UNITS):
        with pytest.raises(ValueError):
            ibtracs.check(bad)
    ibtracs.check(HEAD + UNITS + "".join(row("A1", "A", "2026-12-10 12:00:00", -12, 115, 40) for _ in range(1000)))
