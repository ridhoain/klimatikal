"""How well did SEAS5 hindcasts match observations over Java? (skill check, version in SKILL_VERSION)

Three variables, every start month and lead:
  rain   SEAS5 total precipitation        vs CHIRPS v3 monthly totals
  pme    SEAS5 rain minus evaporation     vs CHIRPS rain minus ERA5-Land evaporation (a mixed record)
  rad    SEAS5 surface solar radiation    vs ERA5-Land surface solar radiation downwards
`pme` is a water-balance PROXY, not soil moisture (SEAS5 has none). ERA5-Land is a reanalysis, so skill for pme and rad
means agreement with a model reanalysis, not with measurements. Observations are averaged to the SEAS5 1 degree boxes;
a box counts only where CHIRPS has data (the same land mask for all three variables).

  python seasonal_skill.py --seas5 ../../zom-eval/data/seas5 --chirps ../../zom-eval/data/chirps_v3_dekad_java_1991_2020.nc \
      --era5land ../../zom-eval/data/era5land/era5land_1993-2016.nc --out skill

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

SKILL_VERSION = "2.0.0"
MIN_BOX_FRAC = 0.5      # a 1 degree box counts as land only if half its CHIRPS cells hold data
N_BOOT = 1000
MIN_YEARS = 20          # a start month and lead needs at least this many verifiable years
VARIABLES = ("rain", "pme", "rad")


def month_label(start_label: int, lead: int) -> int:
    """yyyymm of forecast month `lead` (1 = the start month itself)."""
    y, m = divmod(start_label, 100)
    k = m - 1 + (lead - 1)
    return (y + k // 12) * 100 + k % 12 + 1


def rate_to_mm_month(rate_m_s, label: int):
    """Mean precipitation rate in m/s to mm over the calendar month `label` (yyyymm)."""
    y, m = divmod(label, 100)
    return np.asarray(rate_m_s, dtype=float) * 1000.0 * 86400.0 * calendar.monthrange(y, m)[1]


def hindcast_mm(rate, start_labels, leads, flux: bool = False):
    """rate (member, year, lead, lat, lon) in m/s -> mm per month, plus the yyyymm target of every (year, lead).
    flux=True: the field is already a monthly mean flux (W m-2) and is returned unchanged."""
    targets = np.array([[month_label(int(s), int(l)) for l in leads] for s in start_labels])
    if flux:
        return np.asarray(rate, dtype=float), targets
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
            keep = [i for i, o in enumerate(obs) if o is not None]
            if len(keep) < MIN_YEARS:
                continue                      # too few verifiable years (a short reference record); no row, never a guess
            r = verify_one(mm[:, keep, k], np.stack([obs[i] for i in keep]))
            rows.append({"start_month": start_month, "lead": int(lead), **r})
    return rows


def load_hindcast_all(path: Path, var: str):
    """One variable of the all-months file -> {start month: (array (member, year, lead, lat, lon), start labels yyyymm)}
    plus leads, lat, lon. Start times are grouped by calendar month and sorted by year."""
    import xarray as xr
    d = xr.open_dataset(path)
    v = d[var].transpose("number", "forecast_reference_time", "forecastMonth", "latitude", "longitude")
    t = d.forecast_reference_time.values.astype("datetime64[M]")
    labels = (t.astype("datetime64[Y]").astype(int) + 1970) * 100 + t.astype(int) % 12 + 1
    arr = v.values.astype(float)
    out = {}
    for m in range(1, 13):
        ix = np.where(labels % 100 == m)[0]
        ix = ix[np.argsort(labels[ix])]
        if len(ix):
            out[m] = (arr[:, ix], labels[ix])
    return out, d.forecastMonth.values, d.latitude.values, d.longitude.values


def load_era5land(path: Path):
    """ERA5-Land monthly means -> (labels yyyymm, lat, lon, evaporation mm per month (negative = water leaving),
    surface solar radiation W m-2). In this product `e` is m of water per day and `ssrd` is J m-2 per day (monthly
    means of daily accumulations), so e is multiplied by the days of the month and ssrd divided by 86400."""
    import xarray as xr
    d = xr.open_dataset(path)
    t = d.valid_time.values.astype("datetime64[M]")
    labels = (t.astype("datetime64[Y]").astype(int) + 1970) * 100 + t.astype(int) % 12 + 1
    days = np.array([calendar.monthrange(*divmod(int(lb), 100))[1] for lb in labels], dtype=float)
    e_mm = d["e"].values.astype(float) * 1000.0 * days[:, None, None]
    rad = d["ssrd"].values.astype(float) / 86400.0
    return labels, d.latitude.values, d.longitude.values, e_mm, rad


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--seas5", required=True, help="folder holding seas5_hindcast_3var_*.nc")
    ap.add_argument("--chirps", required=True, help="CHIRPS v3 dekad NetCDF covering the hindcast years")
    ap.add_argument("--era5land", required=True, help="ERA5-Land monthly means NetCDF (reference for pme and rad)")
    ap.add_argument("--common-boxes", action="store_true",
                    help="use only the boxes where ERA5-Land also has data, for all three variables (default: CHIRPS land boxes)")
    ap.add_argument("--out", required=True)
    a = ap.parse_args(argv)
    import run_case
    import indicators
    vals, dates, lat, lon, _ = run_case.load_dekads([Path(a.chirps)])
    labels, totals = indicators.monthly_from_dekads(vals, dates)
    file = sorted(Path(a.seas5).glob("seas5_hindcast_3var_*.nc"))[-1]
    arrays, leads, glat, glon = {}, None, None, None
    for var in ("tprate", "erate", "msdsrf"):
        arrays[var], leads, glat, glon = load_hindcast_all(file, var)
    e_labels, e_lat, e_lon, e_mm, e_rad = load_era5land(Path(a.era5land))

    rain_obs = observed_on_boxes(totals, labels, lat, lon, glat, glon)
    at = {int(l): i for i, l in enumerate(labels)}
    land = ~np.isnan(rain_obs).all(axis=0)            # same land mask for every variable
    ae = {int(l): i for i, l in enumerate(e_labels)}
    evap_boxes = sn.box_mean(e_mm, e_lat, e_lon, glat, glon, half=0.5, min_frac=MIN_BOX_FRAC)
    rad_boxes = sn.box_mean(e_rad, e_lat, e_lon, glat, glon, half=0.5, min_frac=MIN_BOX_FRAC)

    if a.common_boxes:
        land = land & ~np.isnan(rad_boxes).all(axis=0) & ~np.isnan(evap_boxes).all(axis=0)

    def masked(x):
        return np.where(land, x, np.nan)

    def obs_rain(lb):
        return masked(rain_obs[at[lb]]) if lb in at and not np.isnan(rain_obs[at[lb]]).all() else None

    def obs_pme(lb):
        if lb not in at or lb not in ae:
            return None
        x = masked(rain_obs[at[lb]] + evap_boxes[ae[lb]])        # evaporation is negative: rain minus evaporation
        return None if np.isnan(x).all() else x

    def obs_rad(lb):
        if lb not in ae:
            return None
        x = masked(rad_boxes[ae[lb]])
        return None if np.isnan(x).all() else x

    rows = []
    for var, lookup in (("rain", obs_rain), ("pme", obs_pme), ("rad", obs_rad)):
        hind = {}
        for m in range(1, 13):
            starts = arrays["tprate"][m][1]
            if var == "rain":
                field, flux = arrays["tprate"][m][0], False
            elif var == "pme":
                field, flux = arrays["tprate"][m][0] + arrays["erate"][m][0], False     # erate is negative
            else:
                field, flux = arrays["msdsrf"][m][0], True
            hind[m] = hindcast_mm(field, starts, leads, flux=flux)
        for r in skill_rows(hind, lookup, leads):
            rows.append({"variable": var, **r})
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    cols = ["variable", "start_month", "lead", "boxes", "years", "rpss", "rpss_lo", "rpss_hi", "hit_rate", "corr_mean", "corr_pos_boxes", "bias_pct"]
    with open(out / "skill.csv", "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(cols)
        for r in rows:
            w.writerow([round(r[c], 3) if isinstance(r[c], float) else r[c] for c in cols])
    print(f"wrote {out / 'skill.csv'} ({len(rows)} rows, skill {SKILL_VERSION})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
