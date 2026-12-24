"""How well did SEAS5 rainfall hindcasts match CHIRPS v3 over Java? (skill check, version in SKILL_VERSION)

Reads the files made by fetch_seas5.py and the CHIRPS dekad file, averages CHIRPS to the SEAS5 1 degree boxes, then
scores tercile probabilities for every start month and lead with the functions in seasonal.py.

  python seasonal_skill.py --seas5 ../../zom-eval/data/seas5 --chirps ../../zom-eval/data/chirps_v3_dekad_java_1991_2020.nc --out skill

Reading the result: RPSS above 0 beats a "one third each" forecast. With 24 years the score is noisy, so each row has a
bootstrap range over years (2.5th to 97.5th percentile of 1000 resamples). Terciles come from the same 24 years that are
verified, a standard but slightly optimistic choice for hindcasts.
"""

from __future__ import annotations

import argparse
import calendar
import csv
from pathlib import Path

import numpy as np

import seasonal as sn

SKILL_VERSION = "1.0.0"
MIN_BOX_FRAC = 0.5      # a 1 degree box counts as land only if half its CHIRPS cells hold data
N_BOOT = 1000


def month_label(start_label: int, lead: int) -> int:
    """yyyymm of forecast month `lead` (1 = the start month itself)."""
    y, m = divmod(start_label, 100)
    k = m - 1 + (lead - 1)
    return (y + k // 12) * 100 + k % 12 + 1


def rate_to_mm_month(rate_m_s, label: int):
    """Mean precipitation rate in m/s to mm over the calendar month `label` (yyyymm)."""
    y, m = divmod(label, 100)
    return np.asarray(rate_m_s, dtype=float) * 1000.0 * 86400.0 * calendar.monthrange(y, m)[1]


def hindcast_mm(rate, start_labels, leads):
    """rate (member, year, lead, lat, lon) in m/s -> mm per month, plus the yyyymm target of every (year, lead)."""
    targets = np.array([[month_label(int(s), int(l)) for l in leads] for s in start_labels])
    out = np.empty(rate.shape, dtype=float)
    for i in range(targets.shape[0]):
        for j in range(targets.shape[1]):
            out[:, i, j] = rate_to_mm_month(rate[:, i, j], int(targets[i, j]))
    return out, targets


def observed_on_boxes(totals, labels, lat, lon, tlat, tlon):
    """CHIRPS monthly totals (months, lat, lon) -> (months, len(tlat), len(tlon)) box means; sea boxes are NaN."""
    return sn.box_mean(totals, lat, lon, tlat, tlon, half=0.5, min_frac=MIN_BOX_FRAC)


def verify_one(hind, obs, boot_seed: int = 0, n_boot: int = N_BOOT) -> dict:
    """hind (member, year, lat, lon) mm, obs (year, lat, lon) mm for one start month and lead."""
    h_edges = sn.pooled_edges(np.moveaxis(hind, 0, 1))                       # pool years and members
    o_edges = sn.tercile_edges(obs)
    probs = np.stack([sn.tercile_probabilities(hind[:, y], h_edges) for y in range(hind.shape[1])], axis=1)   # (3, year, lat, lon)
    ocat = sn.observed_category(obs, o_edges)                                # (year, lat, lon)
    land = ~np.isnan(obs).all(axis=0)
    p = probs[:, :, land]
    o = ocat[:, land]
    mean_h = np.nanmean(hind, axis=0)                                        # ensemble mean (year, lat, lon)
    corr = sn.per_cell_correlation(mean_h[:, land], obs[:, land])
    n_year = o.shape[0]
    rng = np.random.default_rng(boot_seed)
    boots = np.array([sn.rpss(p[:, ix], o[ix]) for ix in (rng.integers(0, n_year, n_year) for _ in range(n_boot))])
    return {
        "boxes": int(land.sum()), "years": int(n_year),
        "rpss": sn.rpss(p, o), "rpss_lo": float(np.nanpercentile(boots, 2.5)), "rpss_hi": float(np.nanpercentile(boots, 97.5)),
        "hit_rate": sn.hit_rate(p, o), "corr_mean": float(np.nanmean(corr)),
        "corr_pos_boxes": float(np.mean(corr[~np.isnan(corr)] > 0)),
        "bias_pct": float(100 * (np.nanmean(hind[:, :, land]) / np.nanmean(obs[:, land]) - 1)),
    }


def skill_rows(hind_by_start: dict, obs_lookup, leads) -> list[dict]:
    """hind_by_start: start month number -> (mm array (member, year, lead, lat, lon), targets (year, lead));
    obs_lookup(label) -> (lat, lon) box array or None. Returns one row per start month and lead."""
    rows = []
    for start_month, (mm, targets) in sorted(hind_by_start.items()):
        for k, lead in enumerate(leads):
            obs = [obs_lookup(int(t)) for t in targets[:, k]]
            if any(o is None for o in obs):
                continue
            r = verify_one(mm[:, :, k], np.stack(obs))
            rows.append({"start_month": start_month, "lead": int(lead), **r})
    return rows


def load_hindcast(path: Path):
    import xarray as xr
    d = xr.open_dataset(path)
    v = d["tprate"].transpose("number", "forecast_reference_time", "forecastMonth", "latitude", "longitude")
    t = d.forecast_reference_time.values.astype("datetime64[M]")
    starts = (t.astype("datetime64[Y]").astype(int) + 1970) * 100 + t.astype(int) % 12 + 1
    return v.values.astype(float), starts, d.forecastMonth.values, d.latitude.values, d.longitude.values


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--seas5", required=True)
    ap.add_argument("--chirps", required=True, help="CHIRPS v3 dekad NetCDF covering the hindcast years")
    ap.add_argument("--out", required=True)
    a = ap.parse_args(argv)
    import run_case
    import indicators
    vals, dates, lat, lon, _ = run_case.load_dekads([Path(a.chirps)])
    labels, totals = indicators.monthly_from_dekads(vals, dates)
    files = sorted(Path(a.seas5).glob("seas5_hindcast_m*_1993-2016.nc"))
    hind, leads, grid = {}, None, None
    for f in files:
        rate, starts, leads, glat, glon = load_hindcast(f)
        mm, targets = hindcast_mm(rate, starts, leads)
        hind[int(f.name.split("_m")[1][:2])] = (mm, targets)
        grid = (glat, glon)
    obs_boxes = observed_on_boxes(totals, labels, lat, lon, grid[0], grid[1])
    at = {int(l): i for i, l in enumerate(labels)}
    rows = skill_rows(hind, lambda lb: obs_boxes[at[lb]] if lb in at and not np.isnan(obs_boxes[at[lb]]).all() else None, leads)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    cols = ["start_month", "lead", "boxes", "years", "rpss", "rpss_lo", "rpss_hi", "hit_rate", "corr_mean", "corr_pos_boxes", "bias_pct"]
    with open(out / "skill.csv", "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(cols)
        for r in rows:
            w.writerow([round(r[c], 3) if isinstance(r[c], float) else r[c] for c in cols])
    print(f"wrote {out / 'skill.csv'} ({len(rows)} rows, skill {SKILL_VERSION})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
