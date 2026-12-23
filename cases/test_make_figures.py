"""Tests for make_figures.py: geometry and colours worked out by hand from the layout constants."""
import re
import xml.dom.minidom

import pytest

import make_figures as mf


def row(month, rank, total="100.000", mean="80.000"):
    return {"location_id": "x", "month": month, "total_mm": total, "baseline_mean_mm": mean, "anomaly_mm": "", "anomaly_pct": "",
            "percentile_rank": "" if rank is None else f"{rank:.3f}"}


ROWS = [row("2025-07", 100), row("2025-08", 50), row("2025-09", 0), row("2025-10", 80), row("2025-11", 20), row("2025-12", None)]


def test_geometry_constants_make_rank_50_the_middle_and_100_the_top():
    assert mf._y(100) == mf.T and mf._y(0) == mf.T + mf.PH and mf._y(50) == mf.T + mf.PH / 2


def test_bars_go_up_for_above_median_and_down_for_below_and_are_coloured_by_side():
    svg = mf.rank_bars_svg(ROWS)
    paths = re.findall(r'<path d="(M[^"]+Q[^"]+)" fill="(#[0-9A-F]{6})"><title>([^<]*)</title>', svg)    # bars only: they have curves
    by_month = {t.split(" ")[0]: (d, c) for d, c, t in paths}
    assert by_month["2025-07"][1] == mf.ABOVE and by_month["2025-10"][1] == mf.ABOVE       # rank 100 and 80
    assert by_month["2025-09"][1] == mf.BELOW and by_month["2025-11"][1] == mf.BELOW       # rank 0 and 20
    assert "2025-08" not in by_month                                                          # rank 50: no bar, a neutral tick instead
    top = float(re.search(r"V([\d.]+)Q", by_month["2025-07"][0]).group(1)) - 3.0            # rounded end starts 3 px below the top
    assert top == pytest.approx(mf._y(100), abs=0.11)
    low = float(re.search(r"V([\d.]+)Q", by_month["2025-09"][0]).group(1)) + 3.0
    assert low == pytest.approx(mf._y(0), abs=0.11)


def test_rank_100_and_rank_0_get_a_diamond_and_nothing_else_does():
    svg = mf.rank_bars_svg(ROWS)
    assert len(re.findall(r"l4,4l-4,4l-4,-4z", svg)) == 2


def test_missing_rank_is_drawn_as_a_faint_tick_with_an_honest_tooltip():
    svg = mf.rank_bars_svg(ROWS)
    assert "2025-12 · 100 mm · no percentile (too few baseline years)" in svg


def test_tooltips_are_language_neutral_and_carry_mm_rank_and_usual():
    svg = mf.rank_bars_svg(ROWS)
    assert "2025-10 · 100 mm · P80 · usual 80 mm" in svg
    assert "2025-07 · 100 mm · P100 · usual 80 mm" in svg


def test_every_visible_label_exists_in_both_languages_and_months_differ_where_they_should():
    svg = mf.rank_bars_svg(ROWS)
    assert svg.count('lang="id"') == svg.count('lang="en"') > 0
    assert ">Mei<" in mf.rank_bars_svg([row("2025-05", 60)]) and ">May<" in mf.rank_bars_svg([row("2025-05", 60)])
    assert ">Agu<" in mf.rank_bars_svg([row("2025-08", 60)]) and ">Aug<" in mf.rank_bars_svg([row("2025-08", 60)])


def test_year_labels_and_reference_lines():
    svg = mf.rank_bars_svg(ROWS + [row("2026-01", 70)])
    assert ">2025<" in svg and ">2026<" in svg
    assert svg.count('stroke-dasharray="4 4"') == 2          # 10th and 90th percentile lines


def test_svg_is_well_formed_and_standalone_adds_background_and_title_only_then():
    inline = mf.rank_bars_svg(ROWS, label_id="cap1")
    xml.dom.minidom.parseString(inline)
    assert 'aria-labelledby="cap1"' in inline and 'fill="#18314F"' not in inline and "<title>Monthly rainfall" not in inline
    alone = mf.rank_bars_svg(ROWS, standalone=True)
    xml.dom.minidom.parseString(alone)
    assert 'fill="#18314F"' in alone and "<title>Monthly rainfall" in alone


def test_unknown_location_is_an_error(tmp_path):
    (tmp_path / "data").mkdir()
    (tmp_path / "data/anomalies.csv").write_text("location_id,month,total_mm,baseline_mean_mm,anomaly_mm,anomaly_pct,percentile_rank\n")
    with pytest.raises(ValueError, match="not in"):
        mf.load_rows(tmp_path, "nowhere")
