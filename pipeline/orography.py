"""Model orography of the IFS 0.25 degree open data, as a static image for the page.

The per-pixel terrain correction of the heat-stress layer needs two heights:
the real terrain under each screen pixel (the AWS Terrarium tiles the Terrain
button already loads) and the height the forecast model itself puts that spot
at. This module produces the second one. It is the surface geopotential `z`
(ECMWF open data, step 0, surface level) divided by g.

The image uses the Terrarium encoding on purpose, so the shader decodes it with
the same line as the terrain tiles:

    metres = R * 256 + G + B / 256 - 32768

Layout is the pipeline's image grid (encoding.reproject): 1440 x 721, row 0 is
90 N, column 0 is 180 W. IFS only; the AIFS run has no UTCI layer and its own,
different orography.

The orography does not change between runs (it changes only when ECMWF changes
the model's resolution or terrain, which is announced), so build it once and
keep it with the static assets, not with each run.

    python3 orography.py --out orography-ifs-0p25.png            # newest run
    python3 orography.py --out o.png --run 2026-12-08T18Z
    python3 orography.py --out o.png --publish                   # also upload to R2 (R2_* variables)

`--publish` puts the image at static/orography-ifs-0p25.png in the data bucket,
where the page looks for it. The "publish orography" workflow does this by hand.
"""

from __future__ import annotations

import argparse
import datetime as dt
import os
import tempfile
from pathlib import Path

import numpy as np

import ecmwf_client
from encoding import NLAT, NLON, reproject

G = 9.80665                 # m s-2, the constant ECMWF divides geopotential by
OFFSET = 32768.0            # Terrarium: metres + 32768 is stored in R*256 + G + B/256
R2_KEY = "static/orography-ifs-0p25.png"
ATTRIBUTION = ('Model orography: ECMWF IFS open data, CC BY 4.0, '
               "https://data.ecmwf.int/forecasts/")


def encode_terrarium(height_m: np.ndarray) -> np.ndarray:
    """Heights in metres to an (rows, cols, 3) uint8 array, Terrarium encoding.
    Resolution is 1/256 m; heights outside -32768..32767 m cannot occur on Earth."""
    h = np.clip(np.asarray(height_m, dtype=np.float64), -OFFSET, OFFSET - 1.0 / 256.0)
    v = np.rint((h + OFFSET) * 256.0).astype(np.int64)
    return np.stack([(v >> 16) & 255, (v >> 8) & 255, v & 255], axis=-1).astype(np.uint8)


def decode_terrarium(rgb: np.ndarray) -> np.ndarray:
    """The inverse, with the formula the shader will use."""
    a = np.asarray(rgb, dtype=np.float64)
    return a[..., 0] * 256.0 + a[..., 1] + a[..., 2] / 256.0 - OFFSET


def height_from_geopotential(z: np.ndarray) -> np.ndarray:
    return np.asarray(z, dtype=np.float64) / G


def fetch_z(run: dt.datetime | None, workdir: Path) -> Path:
    """Surface geopotential, step 0, one field (levtype sfc: without it the
    request also returns z on every pressure level, 13 MB instead of under 1)."""
    from ecmwf.opendata import Client

    client = ecmwf_client.harden(Client(source="ecmwf", model="ifs", resol="0p25"))
    if run is None:
        run = client.latest(stream="oper", type="fc", param="z")
    target = workdir / "z-step0.grib2"
    client.retrieve(date=run.strftime("%Y%m%d"), time=run.hour, stream="oper", type="fc", step=0,
                    levtype="sfc", param="z", target=str(target))
    return target


def read_orography(path: Path) -> np.ndarray:
    """Model orography in metres, (NLAT, NLON) in image orientation."""
    import cfgrib

    for ds in cfgrib.open_datasets(str(path)):
        if "z" in ds.data_vars and "isobaricInhPa" not in ds["z"].coords:
            z = ds["z"]
            values = np.asarray(z.values, dtype=np.float64)
            if values.shape != (NLAT, NLON):
                raise SystemExit(f"z: unexpected grid {values.shape}")
            return reproject(height_from_geopotential(values),
                             lats=z.coords["latitude"].values, lons=z.coords["longitude"].values)
    raise SystemExit(f"no surface z in {path.name}")


def publish(path: Path) -> None:
    """Upload the image to R2 under R2_KEY. Needs the four R2_* environment variables."""
    import boto3

    def need(name: str) -> str:
        value = os.environ.get(name)
        if not value:
            raise SystemExit(f"environment variable {name} is not set")
        return value

    client = boto3.client(
        "s3", endpoint_url=f"https://{need('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com",
        aws_access_key_id=need("R2_ACCESS_KEY_ID"), aws_secret_access_key=need("R2_SECRET_ACCESS_KEY"),
        region_name="auto")
    bucket = need("R2_BUCKET")
    client.put_object(Bucket=bucket, Key=R2_KEY, Body=path.read_bytes(),
                      ContentType="image/png", CacheControl="public, max-age=86400")
    print(f"uploaded {path} to {R2_KEY} ({path.stat().st_size} bytes)")


def main() -> None:
    from PIL import Image

    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--run", help="e.g. 2026-12-08T18Z; default is the newest complete run")
    ap.add_argument("--publish", action="store_true", help="after writing --out, upload it to R2")
    args = ap.parse_args()
    run = dt.datetime.strptime(args.run, "%Y-%m-%dT%HZ") if args.run else None
    with tempfile.TemporaryDirectory() as tmp:
        height = read_orography(fetch_z(run, Path(tmp)))
    Image.fromarray(encode_terrarium(height), "RGB").save(args.out, optimize=True)
    print(f"wrote {args.out}: {NLON} x {NLAT}, {height.min():.0f} to {height.max():.0f} m. {ATTRIBUTION}")
    if args.publish:
        publish(args.out)


if __name__ == "__main__":
    main()
