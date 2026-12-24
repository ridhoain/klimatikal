"""
Wavenumber-frequency filtering of OLR anomalies: the MJO and the convectively
coupled equatorial waves (Kelvin, equatorial Rossby, mixed Rossby-gravity).

A daily OLR anomaly field a(time, lat, lon) is cut into wave types in the
(zonal wavenumber, frequency) plane, as Wheeler and Kiladis (1999) did to show
where in that plane the tropical convective variability sits, and as Wheeler
and Weickmann (2001) did in real time. Per latitude row: Fourier transform over
(time, longitude), keep the part of the plane inside a wave's band, transform
back. Nothing here knows where the data comes from.

Band check, 24 December 2026, against Wheeler and Kiladis (1999, JAS 56, 374-399): the
text confirms the MJO box (wavenumbers 1-5, 1/96 to 1/30 cpd, both edges included, both
symmetries), equivalent depths of 8 to 90 m for Kelvin, ER and MRG, the symmetric/
antisymmetric split, and that regions do not overlap within a component. Fig. 6 (read
by eye) agrees with BANDS: Kelvin s 1-14 from the 2.5 day line, ER s -10 to -1 from
about 10 days, MRG s -10 to -1 between the h = 8 and 90 m curves. The exact period
edges of those three boxes are not printed in the text; 2.5-30, 9.7-48 and 3-9.6 days
are the values the community's NCL kf_filter defaults use (read from the easyclimate
port, not from NCL itself). Ours are 3-10 days for MRG, which makes no difference:
the dispersion curves bind first (the retained MRG periods run 3.06 to 8.2 days; ER
9.76 to 48; Kelvin 2.5 to 30; MJO 30 to about 92 on a 1200 day grid). Not copied from
the paper: the filter here does not detrend or taper (WK99 and NCL filter long records),
and the record is only about 210 days, short for the 96 day MJO edge.

Each wave is a box in (wavenumber, period) cut by two
dispersion-relation curves of the shallow-water equations on an equatorial
beta-plane, for equivalent depths H_MIN to H_MAX:

    Kelvin   w = c k                                   eastward, symmetric about the equator
    ER (n=1) w = -beta k / (k^2 + 3 beta / c)          westward, symmetric
    MRG      w = c k / 2 + sqrt((c k / 2)^2 + beta c)  westward, antisymmetric
    MJO      a box only, 30 to 96 days, wavenumber 1 to 5, eastward, no symmetry split

with c = sqrt(g H), k = s / a for integer wavenumber s on a sphere of radius a.
The symmetry split is what the papers do: Kelvin and ER are filtered from the
part of the field symmetric about the equator, MRG from the antisymmetric part.

End of record. A filter over a finite record is least reliable at its two ends,
and "now" is an end. The module can filter a record that has been extended past
today with a forecast (`extension` of `filter_waves`), which is how the real-time
method gets sensible values for today; without one, the newest days are
provisional, and `PROVISIONAL_DAYS` says how many. Those numbers come from the
synthetic edge test in test_olr_waves.py, not from observations.
"""

from __future__ import annotations

import numpy as np

G = 9.81                   # m s-2
BETA = 2.28e-11            # m-1 s-1, df/dy at the equator
A = 6.37e6                 # m, Earth radius
H_MIN, H_MAX = 8.0, 90.0   # m, equivalent depths bounding Kelvin, ER and MRG
DAY = 86400.0

# name -> band. s: integer zonal wavenumber range (negative = westward);
# period: days; symmetry: which part of the field is filtered ("full", "sym", "anti").
BANDS = {
    "mjo":    {"s": (1, 5),    "period": (30.0, 96.0), "curve": None,     "symmetry": "full",
               "label": "MJO"},
    "kelvin": {"s": (1, 14),   "period": (2.5, 30.0),  "curve": "kelvin", "symmetry": "sym",
               "label": "Kelvin"},
    "er":     {"s": (-10, -1), "period": (9.7, 48.0),  "curve": "er",     "symmetry": "sym",
               "label": "Equatorial Rossby"},
    "mrg":    {"s": (-10, -1), "period": (3.0, 10.0),  "curve": "mrg",    "symmetry": "anti",
               "label": "Mixed Rossby-gravity"},
}

# Days at the end of an unextended record where a wave is provisional: the filtered value there has an
# error above about 30% of the wave's typical size. Read off the synthetic edge test (planted waves,
# 200-day record), so these are rough guides, not observed skill: the last day is mostly wrong
# (error 75 to 95%), and the MJO band needs about 20 days behind it.
PROVISIONAL_DAYS = {"mjo": 20, "kelvin": 12, "er": 10, "mrg": 10}
# With a 15-day forecast appended (even a noisy one, or one that damps the waves to 60%) the last day's
# error falls to about 20 to 35%; a 7-day one is not enough for the MJO (63%). Only the newest days stay
# provisional.
PROVISIONAL_DAYS_EXTENDED = 2
MIN_EXTENSION_DAYS = 14


def _cpd(omega: np.ndarray) -> np.ndarray:
    """rad s-1 -> cycles per day."""
    return omega * DAY / (2.0 * np.pi)


def curve_frequency(kind: str, s: np.ndarray, depth: float) -> np.ndarray:
    """Frequency (cycles per day) of a wave on the dispersion curve for equivalent
    depth `depth` at integer wavenumber s (negative = westward). Positive for the
    branch each wave type lives on."""
    c = np.sqrt(G * depth)
    k = np.asarray(s, dtype=np.float64) / A
    if kind == "kelvin":
        return _cpd(c * k)
    if kind == "er":
        return _cpd(-BETA * k / (k * k + 3.0 * BETA / c))
    if kind == "mrg":
        return _cpd(c * k / 2.0 + np.sqrt((c * k / 2.0) ** 2 + BETA * c))
    raise ValueError(kind)


def band_mask(name: str, nt: int, nlon: int) -> np.ndarray:
    """Boolean mask (nt, nlon) on numpy's fft2 layout for this wave, conjugate-
    symmetric so the filtered field stays real.

    Layout: axis 0 is time, axis 1 longitude. numpy's forward transform puts an
    eastward wave cos(s lon - 2 pi f t), f > 0, at (wavenumber +s, time-frequency
    -f), so the physical frequency used here is f = -fftfreq(nt)."""
    band = BANDS[name]
    f = -np.fft.fftfreq(nt, d=1.0)[:, None]                    # cycles per day, signed
    s = np.fft.fftfreq(nlon, d=1.0 / nlon)[None, :]            # integer wavenumber, signed
    lo_s, hi_s = band["s"]
    t_lo, t_hi = band["period"]

    def half(f, s):                                            # the f > 0 half of the plane
        ok = (f >= 1.0 / t_hi) & (f <= 1.0 / t_lo) & (s >= lo_s) & (s <= hi_s) & (f > 0)
        if band["curve"]:
            ok &= (f >= curve_frequency(band["curve"], s, H_MIN)) & (f <= curve_frequency(band["curve"], s, H_MAX))
        return ok

    return half(f, s) | half(-f, -s)


def split_symmetry(a: np.ndarray, lats: np.ndarray, kind: str) -> np.ndarray:
    """The part of a (time, lat, lon) about the equator that a wave is filtered from.
    Needs a latitude grid symmetric about 0."""
    if kind == "full":
        return a
    if not np.allclose(lats, -lats[::-1]):
        raise ValueError("latitudes must be symmetric about the equator")
    mirror = a[:, ::-1]
    return 0.5 * (a + mirror) if kind == "sym" else 0.5 * (a - mirror)


def taper(nt: int, fraction: float = 0.1) -> np.ndarray:
    """Tukey window: flat in the middle, a cosine ramp over `fraction` of each end."""
    w = np.ones(nt)
    n = int(round(nt * fraction))
    if n:
        ramp = 0.5 * (1.0 - np.cos(np.pi * (np.arange(n) + 0.5) / n))
        w[:n], w[-n:] = ramp, ramp[::-1]
    return w


def filter_wave(a: np.ndarray, lats: np.ndarray, name: str, ends_taper: float = 0.0) -> np.ndarray:
    """One wave's filtered field from a (time, lat, lon) anomaly. Same shape out.
    `ends_taper` > 0 fades the record in and out (use it for a record with no
    extension past today; for an extended one the end is not the end of the data)."""
    nt, _, nlon = a.shape
    x = split_symmetry(np.nan_to_num(a, nan=0.0), lats, BANDS[name]["symmetry"]).astype(np.float64)
    t = np.arange(nt)
    # remove the mean and linear trend in time, so slow drift does not leak into the bands
    tm = t - t.mean()
    x = x - x.mean(axis=0) - (tm[:, None, None] * (x * tm[:, None, None]).sum(axis=0) / (tm ** 2).sum())
    if ends_taper:
        x = x * taper(nt, ends_taper)[:, None, None]
    spec = np.fft.fft2(x, axes=(0, 2)) * band_mask(name, nt, nlon)[:, None, :]
    return np.fft.ifft2(spec, axes=(0, 2)).real


def filter_waves(a: np.ndarray, lats: np.ndarray, names=None, extension: np.ndarray | None = None,
                 ends_taper: float = 0.05, keep_extension: bool = False) -> dict[str, np.ndarray]:
    """All waves (or `names`) from an OLR anomaly record a (time, lat, lon).

    extension: optional (days, lat, lon) forecast anomaly that follows the record;
    it is filtered with it and then cut off again, so the returned fields cover
    the record only but its newest days are no longer an end of the data. keep_extension=True returns the
    extension's days as well (a wave forecast; its last days are the filter's own edge, so the last
    PROVISIONAL_DAYS_EXTENDED of them are the weak ones)."""
    names = list(names or BANDS)
    n = a.shape[0]
    full = a if extension is None else np.concatenate([a, extension], axis=0)
    stop = full.shape[0] if keep_extension else n
    return {name: filter_wave(full, lats, name, ends_taper)[:stop] for name in names}
