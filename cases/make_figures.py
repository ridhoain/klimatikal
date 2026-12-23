"""Figures for a run_case folder: static SVG, no JavaScript (the site's CSP forbids inline scripts).

    python make_figures.py runs/semarang-demak/20261223 semarang demak

Writes figures/rank_<location>.svg into the run folder. The chart shows, for each month, where its rainfall falls among
the same calendar month in the baseline years (percentile rank 0 to 100), as a bar from the 50th percentile: blue above,
orange below, with the 10th and 90th percentiles as dashed lines. Rank is comparable across wet and dry months; a
millimetre departure or a percentage is not (a -40 mm month is large in July and small in February).

Colours were checked with the dataviz validator on the site's chart surface #18314F (dark): orange #DB832B and blue
#4C9AF5 pass the lightness band, chroma, colour-blind separation (worst DeltaE 27), normal-vision and 3:1 contrast checks.
Text labels are language pairs (<text lang="id"> / <text lang="en">) that i18n/build.py splits per page.
"""
from __future__ import annotations

import csv
import sys
from html import escape
from pathlib import Path

SURFACE, ABOVE, BELOW, NEUTRAL, TEXT, GRID = "#18314F", "#4C9AF5", "#DB832B", "#9AA6BD", "#E9EDF7", "#8BBEB2"
MONTHS = {"en": "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(),
          "id": "Jan Feb Mar Apr Mei Jun Jul Agu Sep Okt Nov Des".split()}
W, H = 760, 268
L, R, T, B = 54, 12, 14, 62
PW, PH = W - L - R, H - T - B


def load_rows(run: Path, location: str) -> list[dict]:
    """Rows of data/anomalies.csv for one location, in month order."""
    with open(run / "data/anomalies.csv") as f:
        rows = [r for r in csv.DictReader(f) if r["location_id"] == location]
    if not rows:
        raise ValueError(f"{location!r} is not in {run / 'data/anomalies.csv'}")
    return sorted(rows, key=lambda r: r["month"])


def _num(s: str):
    return float(s) if s != "" else None


def _y(rank: float) -> float:
    return T + (100.0 - rank) / 100.0 * PH


def _bar(x: float, w: float, rank: float, r: float = 3.0) -> str:
    """A bar from the 50th percentile line to `rank`, with its outer end rounded and the baseline end square."""
    y0, y1 = _y(50.0), _y(rank)
    if abs(y1 - y0) < 0.01:
        return ""
    r = min(r, abs(y1 - y0), w / 2)
    if y1 < y0:      # up
        return f"M{x:.1f},{y0:.1f}V{y1 + r:.1f}Q{x:.1f},{y1:.1f} {x + r:.1f},{y1:.1f}H{x + w - r:.1f}Q{x + w:.1f},{y1:.1f} {x + w:.1f},{y1 + r:.1f}V{y0:.1f}Z"
    return f"M{x:.1f},{y0:.1f}V{y1 - r:.1f}Q{x:.1f},{y1:.1f} {x + r:.1f},{y1:.1f}H{x + w - r:.1f}Q{x + w:.1f},{y1:.1f} {x + w:.1f},{y1 - r:.1f}V{y0:.1f}Z"


def _pair(x, y, en, idn, anchor="start", size=11, fill=TEXT, rotate=None, opacity=None) -> str:
    tr = f' transform="rotate({rotate} {x:.1f} {y:.1f})"' if rotate is not None else ""
    op = f' fill-opacity="{opacity}"' if opacity is not None else ""
    base = f'x="{x:.1f}" y="{y:.1f}" text-anchor="{anchor}" font-size="{size}" fill="{fill}"{op}{tr}'
    return f'<text lang="id" {base}>{escape(idn)}</text><text lang="en" {base}>{escape(en)}</text>'


def rank_bars_svg(rows: list[dict], label_id: str | None = None, standalone: bool = False) -> str:
    """SVG of one location. `label_id` is the id of the figcaption that names the chart (inline use)."""
    n = len(rows)
    slot = PW / n
    bw = round(slot * 0.66, 1)
    out = []
    for rk in (90, 50, 10):
        dash = ' stroke-dasharray="4 4"' if rk != 50 else ""
        sw = 1.4 if rk == 50 else 1
        out.append(f'<line x1="{L}" x2="{W - R}" y1="{_y(rk):.1f}" y2="{_y(rk):.1f}" stroke="{NEUTRAL if rk == 50 else GRID}" '
                   f'stroke-opacity="{0.9 if rk == 50 else 0.7}" stroke-width="{sw}"{dash}/>')
    for rk in (0, 10, 50, 90, 100):
        out.append(f'<text x="{L - 6}" y="{_y(rk) + 4:.1f}" text-anchor="end" font-size="11" fill="{TEXT}" fill-opacity="0.8">{rk}</text>')
    out.append(f'<line x1="{L}" x2="{W - R}" y1="{_y(0):.1f}" y2="{_y(0):.1f}" stroke="{GRID}" stroke-opacity="0.35"/>')
    out.append(f'<line x1="{L}" x2="{W - R}" y1="{_y(100):.1f}" y2="{_y(100):.1f}" stroke="{GRID}" stroke-opacity="0.35"/>')
    out.append(_pair(14, T + PH / 2, "drier ← → wetter", "lebih kering ← → lebih basah", "middle", 11, TEXT, rotate=-90, opacity=0.8))
    year_x = {}
    for k, r in enumerate(rows):
        y, m = int(r["month"][:4]), int(r["month"][5:7])
        x = L + k * slot + (slot - bw) / 2
        cx = x + bw / 2
        rank = _num(r["percentile_rank"])
        tot, mean = _num(r["total_mm"]), _num(r["baseline_mean_mm"])
        tip = f'{r["month"]} · {tot:.0f} mm · ' if tot is not None else f'{r["month"]} · '
        tip += (f"P{rank:.0f} · usual {mean:.0f} mm" if rank is not None and mean is not None else "no percentile (too few baseline years)")
        if rank is not None:
            path = _bar(x, bw, rank)
            colour = ABOVE if rank > 50 else BELOW
            if path:
                out.append(f'<path d="{path}" fill="{colour}"><title>{escape(tip)}</title></path>')
            else:
                out.append(f'<line x1="{x:.1f}" x2="{x + bw:.1f}" y1="{_y(50):.1f}" y2="{_y(50):.1f}" stroke="{NEUTRAL}" stroke-width="2"><title>{escape(tip)}</title></line>')
            if rank in (0.0, 100.0):      # outside every baseline year: a diamond past the bar end
                dy = _y(rank) + (-8 if rank == 100.0 else 8)
                out.append(f'<path d="M{cx:.1f},{dy - 4:.1f}l4,4l-4,4l-4,-4z" fill="{TEXT}"><title>{escape(tip)}</title></path>')
        else:
            out.append(f'<rect x="{x:.1f}" y="{_y(50) - 1:.1f}" width="{bw}" height="2" fill="{NEUTRAL}" fill-opacity="0.5"><title>{escape(tip)}</title></rect>')
        lab_y = H - B + 21
        out.append(f'<text lang="id" x="{cx:.1f}" y="{lab_y}" text-anchor="middle" font-size="11" fill="{TEXT}" fill-opacity="0.85">{MONTHS["id"][m - 1]}</text>'
                   f'<text lang="en" x="{cx:.1f}" y="{lab_y}" text-anchor="middle" font-size="11" fill="{TEXT}" fill-opacity="0.85">{MONTHS["en"][m - 1]}</text>')
        year_x.setdefault(y, []).append((k, cx))
    ybase = H - B + 46
    for y, pts in year_x.items():
        x0, x1 = pts[0][1] - slot / 2 + 3, pts[-1][1] + slot / 2 - 3
        out.append(f'<line x1="{x0:.1f}" x2="{x1:.1f}" y1="{ybase - 12}" y2="{ybase - 12}" stroke="{GRID}" stroke-opacity="0.5"/>')
        out.append(f'<text x="{(x0 + x1) / 2:.1f}" y="{ybase + 2}" text-anchor="middle" font-size="12" fill="{TEXT}">{y}</text>')
    head = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="100%" role="img"'
            + (f' aria-labelledby="{label_id}"' if label_id else "") + ' font-family="system-ui, sans-serif">')
    bg = f'<rect width="{W}" height="{H}" rx="10" fill="{SURFACE}"/>' if standalone else ""
    ttl = ("<title>Monthly rainfall percentile rank against the baseline, by month</title>" if standalone else "")
    return head + ttl + bg + "".join(out) + "</svg>"


def main(argv=None) -> int:
    a = sys.argv[1:] if argv is None else argv
    if len(a) < 2:
        print("usage: make_figures.py RUN_FOLDER LOCATION [LOCATION ...]", file=sys.stderr)
        return 2
    run = Path(a[0])
    (run / "figures").mkdir(exist_ok=True)
    for loc in a[1:]:
        p = run / "figures" / f"rank_{loc}.svg"
        p.write_text(rank_bars_svg(load_rows(run, loc), standalone=True))
        print(p)
    return 0


if __name__ == "__main__":
    sys.exit(main())
