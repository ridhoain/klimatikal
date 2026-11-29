"""Derive the one-hue sequential and two-hue diverging colour ramps used by the map.

Run by hand when the palette changes; the printed hex lists are pasted into
risk/web/risk-core.js (RAMPS). Not part of the data build.

Method (dataviz skill, color-formula.md): sequential = one hue, light -> dark, lightness
strictly monotone; diverging = two hues with a neutral grey midpoint and the same
number of steps per arm. Hues are taken from the reference palette's own slots so
the ramps sit in the same family as the rest of the page:

    blue   slot 1  #2a78d6   (ramp given in palette.md, used as is)
    orange slot 2  #eb6834
    yellow slot 4  #eda100   (ochre ramp, for dry spells)
    red    slot 8  #e34948   (diverging warm arm)

Only numpy is needed. Colour maths is OKLab/OKLCH (Ottosson 2020).
"""
import math

import numpy as np

BLUE_SEQ = ["#cde2fb", "#9ec5f4", "#6da7ec", "#3987e5", "#256abf", "#184f95", "#0d366b"]  # palette.md 100..700
NEUTRAL_LIGHT = "#f0efec"
NEUTRAL_DARK = "#383835"


def hex_to_rgb(h):
    h = h.lstrip("#")
    return [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]


def rgb_to_hex(rgb):
    return "#" + "".join(f"{int(round(min(1, max(0, c)) * 255)):02x}" for c in rgb)


def lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def delin(c):
    return 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


def rgb_to_oklab(rgb):
    r, g, b = (lin(c) for c in rgb)
    l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b
    m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b
    s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b
    l, m, s = (math.cbrt(x) for x in (l, m, s))
    return (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s)


def oklab_to_rgb(L, a, b, clip=True):
    l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3
    rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
           -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
           -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s]
    return [delin(c) for c in rgb] if clip is False else [delin(min(1, max(0, c))) for c in rgb]


def in_gamut(L, a, b):
    l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3
    rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
           -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
           -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s]
    return all(-1e-4 <= c <= 1 + 1e-4 for c in rgb)


def hue_of(hexcol):
    L, a, b = rgb_to_oklab(hex_to_rgb(hexcol))
    return math.atan2(b, a), math.hypot(a, b)


def max_chroma(L, h):
    lo, hi = 0.0, 0.4
    for _ in range(40):
        mid = (lo + hi) / 2
        if in_gamut(L, mid * math.cos(h), mid * math.sin(h)):
            lo = mid
        else:
            hi = mid
    return lo


def ramp(hexcol, Ls, chroma_share=0.88, cap=0.20):
    """One-hue ramp at the given OKLab lightnesses, holding the hue of `hexcol`."""
    h, _ = hue_of(hexcol)
    out = []
    for L in Ls:
        c = min(max_chroma(L, h) * chroma_share, cap)
        # fade chroma at the light end so the lightest step reads as a tint, not a colour
        c *= min(1.0, 0.35 + (1 - L) * 1.2)
        out.append(rgb_to_hex(oklab_to_rgb(L, c * math.cos(h), c * math.sin(h))))
    return out


def lightness(hexcol):
    return rgb_to_oklab(hex_to_rgb(hexcol))[0]


def arm(hexcol, neutral, Ls):
    """Diverging arm: neutral midpoint + steps of one hue."""
    return ramp(hexcol, Ls)


SEQ_L = [0.94, 0.86, 0.77, 0.68, 0.58, 0.48, 0.38]   # 7 steps, light -> dark
ARM_L = [0.86, 0.76, 0.65, 0.54]                       # 4 steps per arm, light -> strong

if __name__ == "__main__":
    ramps = {
        "wet (blue, palette.md)": BLUE_SEQ,
        "heat (orange)": ramp("#eb6834", SEQ_L),
        "dry (ochre)": ramp("#eda100", SEQ_L, cap=0.16),
        "div warm arm (red)": ramp("#e34948", ARM_L),
        "div cool arm (blue)": ramp("#2a78d6", ARM_L),
    }
    for k, v in ramps.items():
        Ls = [lightness(x) for x in v]
        mono = all(Ls[i] > Ls[i + 1] for i in range(len(Ls) - 1)) or all(Ls[i] < Ls[i + 1] for i in range(len(Ls) - 1))
        print(f"{k:26s} {v}  L={[round(x, 2) for x in Ls]}  monotone={mono}")
    print("neutral light", NEUTRAL_LIGHT, round(lightness(NEUTRAL_LIGHT), 2), "dark", NEUTRAL_DARK, round(lightness(NEUTRAL_DARK), 2))
