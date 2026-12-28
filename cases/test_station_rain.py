"""Tests for station_rain.py. Expected totals worked out by hand in the comments.
Run from this folder: python -m pytest test_station_rain.py"""
import csv
import datetime as dt
import json

import station_rain as sr

D = dt.date(2026, 1, 5)
T0 = dt.datetime(2026, 1, 5)


def at(h):
    return T0 + dt.timedelta(hours=h)


def reps(entries):
    """{(station, time): totals} from (hour, {name: value})."""
    return {("96805", at(h)): v for h, v in entries}


def test_eight_three_hour_totals():
    # 1+0+0+2.5+0+0+4+0.5 = 8.0
    vals = [1, 0, 0, 2.5, 0, 0, 4, 0.5]
    r = sr.daily_total(reps([(3 * (k + 1), {"tp03": v}) for k, v in enumerate(vals)]), "96805", D)
    assert r["rain_mm"] == 8.0 and r["cover"] == "8x03h" and r["flag"] == ""


def test_mixed_three_and_six_hour_cover():
    # 6 h totals at 06, 12, 18, 24 (2, 0, 3, 1) with 3 h totals only at 03 and 21:
    # covers: 06+12+18+24 -> 6.0; or 03(0.5) can't pair without 06's other half, so the 6 h cover is used.
    r = sr.daily_total(reps([(3, {"tp03": 0.5}), (6, {"tp06": 2}), (12, {"tp06": 0}), (18, {"tp06": 3}),
                             (21, {"tp03": 0.2}), (24, {"tp06": 1})]), "96805", D)
    assert r["rain_mm"] == 6.0 and r["cover"] == "4x06h"


def test_prefers_shorter_periods():
    # 3 h at 03 and 06 (1 + 2) and a 6 h at 06 of 3.5 disagreeing; the two 3 h pieces win: 1+2 + 6h 12..24 (0, 0, 0)
    r = sr.daily_total(reps([(3, {"tp03": 1}), (6, {"tp03": 2, "tp06": 3.5}), (12, {"tp06": 0}),
                             (18, {"tp06": 0}), (24, {"tp06": 0})]), "96805", D)
    assert r["rain_mm"] == 3.0 and r["cover"] == "2x03h+3x06h"


def test_gap_is_missing_not_zero():
    # 3 h totals for seven steps, the 15 UTC report missing: no cover
    r = sr.daily_total(reps([(h, {"tp03": 0.0}) for h in (3, 6, 9, 12, 18, 21, 24)]), "96805", D)
    assert r["rain_mm"] is None and r["flag"] == "incomplete"


def test_tp24_only_and_mismatch():
    r = sr.daily_total(reps([(24, {"tp24": 12.3})]), "96805", D)
    assert r["rain_mm"] == 12.3 and r["cover"] == "1x24h" and r["flag"] == ""
    # 8 x 3 h of 1 mm = 8 mm against a 24 h report of 20 mm: differs by 12 > max(1, 2) -> flagged, sum kept
    e = [(3 * (k + 1), {"tp03": 1.0}) for k in range(8)]
    e[-1] = (24, {"tp03": 1.0, "tp24": 20.0})
    r = sr.daily_total(reps(e), "96805", D)
    assert r["rain_mm"] == 8.0 and r["tp24"] == 20.0 and r["flag"] == "tp24_mismatch"


def test_dekads_need_every_day():
    full = [{"station": "96805", "date": (dt.date(2026, 2, 21) + dt.timedelta(days=i)).isoformat(),
             "rain_mm": 1.0, "flag": ""} for i in range(8)]          # 21 to 28 February 2026: 8 days
    first = [{"station": "96805", "date": f"2026-03-{d:02d}", "rain_mm": (None if d == 4 else 2.0), "flag": ""}
             for d in range(1, 11)]
    out = {r["dekad"]: r for r in sr.dekads(full + first)}
    assert out["2026-02-21"]["days"] == 8 and out["2026-02-21"]["rain_mm"] == 8.0
    assert out["2026-03-01"]["days_complete"] == 9 and out["2026-03-01"]["rain_mm"] is None


def _raw_line(st, t, **tp):
    v = {k: "" for k in sr.FIELDS}
    v.update(msgtype="NC000001", wmob="96", wmos=st[2:], lat="-7.730", lon="109.020", year=str(t.year),
             month=str(t.month), day=str(t.day), hour=str(t.hour), minute="0", inpc="3")
    v.update({k: str(x) for k, x in tp.items()})
    return [v[k] for k in sr.FIELDS]


def test_build_end_to_end(tmp_path):
    raw = tmp_path / "raw"
    raw.mkdir()
    # 5 Jan: eight 3 h totals of 0.5 (4.0 mm), one duplicated with a conflicting value; file for 6 Jan closes it
    with open(raw / "20260105.csv", "w", newline="") as fh:
        w = csv.writer(fh)
        for k in range(1, 8):
            w.writerow(_raw_line("96805", at(3 * k), tp03=0.5))
        w.writerow(_raw_line("96805", at(9), tp03=0.7))                          # conflicting copy
    with open(raw / "20260106.csv", "w", newline="") as fh:
        csv.writer(fh).writerow(_raw_line("96805", at(24), tp03=0.5, tp24=4.0))
    out = tmp_path / "out"
    sr.build(str(raw), str(out), stations={"96805": "Cilacap"})
    days = list(csv.DictReader(open(out / "daily.csv")))
    assert [d["date"] for d in days] == ["2026-01-05"] and days[0]["rain_mm"] == "4.0" and days[0]["flag"] == ""
    man = json.load(open(out / "manifest.json"))
    assert man["method"] == sr.METHOD and man["stations"]["96805"]["conflicting_copies"] == 1


def test_trace_counts_as_zero():
    assert sr._f("-0.1") == 0.0 and sr._f("") is None and sr._f("2.5") == 2.5
