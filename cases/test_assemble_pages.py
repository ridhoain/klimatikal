"""Tests for assemble_pages.py: tokens are filled from the run folder, claims must be true, anything unresolved stops the build."""
import json

import pytest

import assemble_pages as ap
import indicators as ind

HEADER = "location_id,month,total_mm,baseline_mean_mm,anomaly_mm,anomaly_pct,percentile_rank\n"


@pytest.fixture
def run(tmp_path):
    (tmp_path / "data").mkdir()
    rows = [("a", "2026-06", 10.0, 90.0, -80.0, -88.9, 13.3), ("a", "2026-07", 7.0, 47.0, -40.0, -85.1, 20.0),
            ("a", "2026-08", 8.0, 34.0, -26.0, -76.5, 0.0), ("b", "2026-08", 12.4, 35.0, -22.6, -64.6, 3.3)]
    (tmp_path / "data/anomalies.csv").write_text(HEADER + "".join(
        f"{l},{m},{t:.3f},{b:.3f},{a:.3f},{p:.3f},{r:.3f}\n" for l, m, t, b, a, p, r in rows))
    (tmp_path / "manifest.json").write_text(json.dumps({"case_id": "c", "run_id": "r1", "config_sha256": "abcdef0123456789",
                                                          "code_sha256": {"indicators.py": "1234567890abcdef"},
                                                          "inputs": [{"sha256": "ffeeddccbbaa9988"}]}))
    return ap.Data(tmp_path)


def test_values_sums_and_decimals(run):
    out, _ = ap.expand("{{v|a|2026-06|total_mm|0}} mm, {{v|b|2026-08|total_mm|1}} mm, {{v|a|2026-08|percentile_rank|0}}", run)
    assert out == "10 mm, 12.4 mm, 0"
    out, _ = ap.expand("{{sum|a|2026-06|2026-08|total_mm|0}} of {{sum|a|2026-06|2026-08|baseline_mean_mm|0}}", run)
    assert out == "25 of 171"                                    # 10 + 7 + 8 = 25 ; 90 + 47 + 34 = 171


def test_manifest_definition_and_run_tokens(run):
    out, _ = ap.expand("{{manifest|config_sha256|8}} {{manifest|code_sha256.indicators.py|6}} {{manifest|inputs.0.sha256|4}} {{runid}}", run)
    assert out == "abcdef01 123456 ffee c/r1"
    out, _ = ap.expand("v{{defver|monthly_percentile_rank}}", run)
    assert out == "v" + ind.DEFINITIONS["monthly_percentile_rank"]["version"]


@pytest.mark.parametrize("bad", ["{{v|a|2030-01|total_mm|0}}", "{{v|a|2026-06|nonsense|0}}", "{{nope|x}}", "{{manifest|missing.key|3}}",
                                 "{{sum|a|2031-01|2031-02|total_mm|0}}", "{{v|a|2026-06|total_mm}}"])
def test_bad_or_unresolvable_tokens_stop_the_build(run, bad):
    with pytest.raises(ap.PageError):
        ap.expand(bad, run)


def test_true_claims_pass_and_are_removed_from_the_output(run):
    src = "<!--CLAIM: all(rank('a', m) <= 25 for m in ['2026-06', '2026-07', '2026-08'])-->\nbody"
    out, n = ap.expand(src, run)
    assert n == 1 and out == "body"


def test_false_or_broken_claims_stop_the_build(run):
    with pytest.raises(ap.PageError, match="not true"):
        ap.expand("<!--CLAIM: rank('a', '2026-06') > 50-->", run)
    with pytest.raises(ap.PageError, match="could not be evaluated"):
        ap.expand("<!--CLAIM: rank('zzz', '2026-06') > 50-->", run)
    with pytest.raises(ap.PageError, match="could not be evaluated"):
        ap.expand("<!--CLAIM: __import__('os').getcwd()-->", run)         # no builtins available to a claim


def test_unresolved_figure_marker_is_an_error(run):
    with pytest.raises(ValueError, match="not in"):
        ap.expand("<!--FIG:nowhere:cap:2026-06:2026-08-->", run)
    with pytest.raises(ap.PageError, match="no months"):
        ap.expand("<!--FIG:a:cap:2031-01:2031-02-->", run)
    with pytest.raises(ap.PageError, match="unresolved"):
        ap.expand("<!--FIG:a:cap-->", run)             # a range is required: a chart must say which months it shows


def test_figure_range_limits_the_bars(run):
    out, _ = ap.expand("<!--FIG:a:cap:2026-07:2026-08-->", run)
    assert "2026-07 ·" in out and "2026-08 ·" in out and "2026-06" not in out


def test_whole_page_smoke_both_languages_and_final_flag(tmp_path, run):
    page = tmp_path / "p.src.html"
    page.write_text('<!doctype html>\n<html lang="id">\n<head>\n<meta charset="utf-8">\n<title>Judul</title>\n'
                    '<meta name="description" content="Deskripsi">\n<link rel="canonical" href="https://klimatikal.com/x/">\n'
                    '<meta property="og:type" content="article">\n<meta property="og:title" content="Judul">\n'
                    '<meta property="og:description" content="Deskripsi">\n<meta property="og:url" content="">\n'
                    '<meta name="robots" content="noindex">\n</head>\n<body>\n<!--HEADER-->\n<div class="draftbanner">DRAFT</div>\n'
                    '<p><span lang="id">Total {{v|a|2026-06|total_mm|0}} mm</span><span lang="en">Total {{v|a|2026-06|total_mm|0}} mm</span></p>\n'
                    '<!--FOOTER-->\n</body></html>\n<!--EN-META {"title": "Title", "description": "Description"}-->\n')
    out = tmp_path / "out"
    ap.assemble(page, run.run, out, "case-studies/demo")
    en = (out / "en/case-studies/demo/index.html").read_text()
    idn = (out / "id/case-studies/demo/index.html").read_text()
    assert '<html lang="en"' in en and "<title>Title</title>" in en
    assert '<span lang="id">' not in en and '<span lang="en">' not in idn            # the other language is stripped from each page
    assert "Total 10 mm" in en and "Total 10 mm" in idn and "DRAFT" in en and 'content="noindex"' in en
    assert "<title>Judul</title>" in idn and '<html lang="id"' in idn
    ap.assemble(page, run.run, tmp_path / "final", "case-studies/demo", final=True)
    fin = (tmp_path / "final/en/case-studies/demo/index.html").read_text()
    assert "DRAFT" not in fin and "noindex" not in fin
