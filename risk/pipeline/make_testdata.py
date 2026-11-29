"""Write SYNTHETIC index files in the input layout build_site_data.py reads.

These numbers are invented. They are smooth random fields with a latitude trend, a
made-up "terrain" term and scenario-dependent changes, so that the page, the builder
and the colour scales can be developed and tested before any real V3 file is
available. They are not climate projections and carry no physical meaning. Every
file is stamped synthetic=1, and the site built from them shows a TEST DATA banner
and watermark and is marked noindex.

Layout written (the V3 contract this repo assumes; see risk/README.md):

    <out>/historical/<INDEX>.nc   period dim: 1995-2014
    <out>/ssp126/<INDEX>.nc       period dim: 2021-2040, 2041-2060, 2081-2100
    <out>/ssp245/<INDEX>.nc
    <out>/ssp585/<INDEX>.nc

Each file has one variable named after the index, dims (period, lat, lon), latitude
ascending (south to north) and longitude ascending, plus integer coordinates
period_start and period_end on the period dim. The builder also accepts annual
series on a `year` dim; the tests cover both.

Usage:
    python make_testdata.py --out ../out/testdata
"""
import argparse
import os
import sys

import numpy as np
from scipy.ndimage import gaussian_filter

import indices as ix

# An 8 km-ish regular grid over a Southeast Asia box. NOT the V3 domain (unverified).
DEFAULT_BBOX = (90.0, -15.0, 145.0, 27.0)   # west, south, east, north
DEFAULT_CELL = 0.075
NE_LAND = os.path.expanduser("~/.local/share/cartopy/shapefiles/natural_earth/physical/ne_10m_land.shp")

# Toy spec per index: baseline = mean + a1*Z(regional) + a2*Z(local) + lat*|lat| + lapse*terrain,
# clipped to [lo, hi]. Change = amount * scenario*time factor * (1 + mix*Zd): added ('abs') or
# multiplied into the baseline ('rel'). mix > 0.4 makes some cells change the other way.
SPEC = {
    "TXx":     dict(mean=35.5, a1=1.6, a2=0.8, lat=-0.08, lapse=-2.5, lo=22, hi=44, mode="abs", amount=3.6, mix=0.3),
    "TNn":     dict(mean=21.0, a1=1.2, a2=0.6, lat=-0.12, lapse=-3.5, lo=4, hi=26, mode="abs", amount=3.0, mix=0.3),
    "SU":      dict(mean=330, a1=20, a2=10, lat=-1.5, lapse=-45, lo=10, hi=365, mode="abs", amount=25, mix=0.3),
    "TR":      dict(mean=250, a1=50, a2=20, lat=-3.0, lapse=-90, lo=0, hi=365, mode="abs", amount=60, mix=0.4),
    "TX90p":   dict(mean=10.5, a1=0.6, a2=0.4, lat=0, lapse=0, lo=5, hi=100, mode="abs", amount=45, mix=0.3),
    "WSDI":    dict(mean=4.0, a1=2.0, a2=1.5, lat=0, lapse=0, lo=0, hi=365, mode="abs", amount=90, mix=0.5),
    "DTR":     dict(mean=7.5, a1=1.8, a2=1.0, lat=0.02, lapse=0.8, lo=3, hi=14, mode="abs", amount=-0.3, mix=1.2),
    "Rx1day":  dict(mean=110, a1=35, a2=25, lat=0, lapse=-5, lo=30, hi=400, mode="rel", amount=0.12, mix=0.9),
    "Rx5day":  dict(mean=230, a1=70, a2=40, lat=0, lapse=-10, lo=60, hi=800, mode="rel", amount=0.10, mix=0.9),
    "PRCPTOT": dict(mean=2400, a1=700, a2=350, lat=0, lapse=-100, lo=400, hi=6000, mode="rel", amount=0.04, mix=2.5),
    "R20mm":   dict(mean=35, a1=12, a2=8, lat=0, lapse=-2, lo=0, hi=120, mode="rel", amount=0.08, mix=1.0),
    "R95p":    dict(mean=520, a1=160, a2=90, lat=0, lapse=-20, lo=80, hi=1500, mode="rel", amount=0.15, mix=0.9),
    "SDII":    dict(mean=12, a1=2, a2=1.2, lat=0, lapse=-0.5, lo=5, hi=25, mode="rel", amount=0.06, mix=0.8),
    "CDD":     dict(mean=35, a1=20, a2=10, lat=0.3, lapse=0, lo=5, hi=200, mode="rel", amount=0.10, mix=1.5),
    "CWD":     dict(mean=12, a1=4, a2=2.5, lat=0, lapse=0, lo=2, hi=40, mode="rel", amount=-0.03, mix=2.0),
}
# Fraction of the end-of-century SSP5-8.5 change reached by each scenario and slice (toy values).
SCN_FACTOR = {"ssp126": 0.45, "ssp245": 0.75, "ssp585": 1.0}
TIME_FACTOR = {"2021-2040": 0.22, "2041-2060": 0.50, "2081-2100": 1.0}
SCN_TIME_TWEAK = {("ssp126", "2081-2100"): 0.9, ("ssp585", "2021-2040"): 1.1}   # SSP1-2.6 plateaus, SSP5-8.5 runs ahead early


def grid_axes(bbox, cell):
    w, s, e, n = bbox
    nx = int(round((e - w) / cell))
    ny = int(round((n - s) / cell))
    lon = w + cell * (np.arange(nx) + 0.5)
    lat = s + cell * (np.arange(ny) + 0.5)          # ascending (south to north)
    return lat.astype(np.float64), lon.astype(np.float64)


def natural_earth_land(lat, lon, cell, shp=NE_LAND):
    """True where the cell centre is on land, from a Natural Earth 10 m land shapefile."""
    import rasterio.features
    import shapefile
    from rasterio.transform import from_origin
    if not os.path.exists(shp):
        sys.exit(f"Land shapefile not found: {shp}\n"
                 "Pass --land-shp, or download ne_10m_land from naturalearthdata.com (public domain).")
    geoms = [s.__geo_interface__ for s in shapefile.Reader(shp).shapes()]
    transform = from_origin(lon[0] - cell / 2, lat[-1] + cell / 2, cell, cell)   # top-left, north-up
    north_up = rasterio.features.rasterize(geoms, out_shape=(len(lat), len(lon)), transform=transform,
                                           fill=0, default_value=1, dtype="uint8").astype(bool)
    return north_up[::-1]                                                           # back to south-to-north


def _smooth(rng, shape, sigma):
    f = gaussian_filter(rng.standard_normal(shape), sigma, mode="reflect")
    return (f - f.mean()) / f.std()


def synth_index(name, lat, lon, land, seed):
    """-> {period_id: float32 (lat, lon) south-to-north} for historical + every scenario slice."""
    sp = SPEC[name]
    rng = np.random.default_rng(seed)
    shape = (len(lat), len(lon))
    sig = max(1.5, 40 * DEFAULT_CELL / (lon[1] - lon[0]))   # 40 default cells (~3 deg) at any cell size
    z1, z2 = _smooth(rng, shape, sig), _smooth(rng, shape, sig / 5)
    zd = _smooth(rng, shape, sig * 0.8)
    terrain = np.clip(_smooth(rng, shape, sig / 3) + 0.4 * _smooth(rng, shape, sig / 9), 0, None)
    alat = np.abs(lat)[:, None] * np.ones(shape)
    base = sp["mean"] + sp["a1"] * z1 + sp["a2"] * z2 + sp["lat"] * alat + sp["lapse"] * terrain
    base = np.clip(base, sp["lo"], sp["hi"])
    out = {ix.period_id(*ix.BASELINE): np.where(land, base, np.nan).astype(np.float32)}
    for scn, _ in ix.SCENARIOS:
        for per in (ix.period_id(*p) for p in ix.FUTURE):
            f = SCN_FACTOR[scn] * TIME_FACTOR[per] * SCN_TIME_TWEAK.get((scn, per), 1.0)
            jitter = 0.03 * _smooth(rng, shape, sig / 4)                  # makes slices differ a little beyond the trend
            change = sp["amount"] * f * (1 + sp["mix"] * zd) + sp["amount"] * jitter
            fut = base + change if sp["mode"] == "abs" else base * (1 + change)
            fut = np.clip(fut, sp["lo"] * 0.5 if sp["mode"] == "rel" else sp["lo"], sp["hi"] * 1.2 if sp["mode"] == "rel" else sp["hi"])
            out[(scn, per)] = np.where(land, fut, np.nan).astype(np.float32)
    return out


def write_index_files(out_dir, name, fields, lat, lon, unit):
    import xarray as xr
    title = "SYNTHETIC TEST DATA - not climate projections - generated by risk/pipeline/make_testdata.py"

    def one(path, periods):
        data = np.stack([fields[p] for p in periods])
        starts = [int(str(p[-1] if isinstance(p, tuple) else p).split("-")[0]) for p in periods]
        ends = [int(str(p[-1] if isinstance(p, tuple) else p).split("-")[1]) for p in periods]
        ds = xr.Dataset(
            {name: (("period", "lat", "lon"), data, {"units": unit, "long_name": name})},
            coords={"period": np.arange(len(periods)),
                    "period_start": ("period", np.array(starts, dtype="int32")),
                    "period_end": ("period", np.array(ends, dtype="int32")),
                    "lat": ("lat", lat, {"units": "degrees_north"}),
                    "lon": ("lon", lon, {"units": "degrees_east"})},
            attrs={"title": title, "synthetic": 1})
        os.makedirs(os.path.dirname(path), exist_ok=True)
        ds.to_netcdf(path, encoding={name: {"zlib": True, "complevel": 4, "_FillValue": np.float32("nan")}})

    one(os.path.join(out_dir, ix.HISTORICAL, f"{name}.nc"), [ix.period_id(*ix.BASELINE)])
    for scn, _ in ix.SCENARIOS:
        one(os.path.join(out_dir, scn, f"{name}.nc"), [(scn, ix.period_id(*p)) for p in ix.FUTURE])


def generate(out_dir, *, bbox=DEFAULT_BBOX, cell=DEFAULT_CELL, land=None, only=None, quiet=False):
    lat, lon = grid_axes(bbox, cell)
    if land is None:
        land = natural_earth_land(lat, lon, cell)
    names = [n for n in SPEC if only is None or n in only]
    for k, name in enumerate(names):
        fields = synth_index(name, lat, lon, land, seed=1000 + k)
        write_index_files(out_dir, name, fields, lat, lon, ix.BY_ID[name]["unit"])
        if not quiet:
            print(f"  {name:8s} wrote 4 files", flush=True)
    return lat, lon, land


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--out", required=True)
    ap.add_argument("--cell", type=float, default=DEFAULT_CELL)
    ap.add_argument("--land-shp", default=NE_LAND)
    ap.add_argument("--only", help="comma-separated index ids")
    a = ap.parse_args()
    lat, lon = grid_axes(DEFAULT_BBOX, a.cell)
    land = natural_earth_land(lat, lon, a.cell, a.land_shp)
    print(f"grid {len(lon)} x {len(lat)}, land cells {int(land.sum())} of {land.size}")
    generate(a.out, cell=a.cell, land=land, only=a.only.split(",") if a.only else None)


if __name__ == "__main__":
    main()
