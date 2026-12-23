"""Assemble draft site pages from a run_case folder, so that every number and every claim on the page is tied to the data.

    python assemble_pages.py PAGE.src.html --run runs/semarang-demak/20261223 --out OUTDIR --slug case-studies/rainfall-semarang-demak

A page source is a normal i18n/src bilingual page (<span lang="id">..</span><span lang="en">..</span>) plus:

  {{v|loc|2025-08|total_mm|0}}                value from data/anomalies.csv (fields: total_mm baseline_mean_mm anomaly_mm anomaly_pct percentile_rank), N decimals
  {{sum|loc|2026-06|2026-09|total_mm|0}}      sum of a field over a month range, inclusive
  {{manifest|config_sha256|12}}               a value from manifest.json (dotted path, e.g. inputs.0.sha256, code_sha256.indicators.py), first N characters
  {{defver|monthly_percentile_rank}}          version of an indicator definition in indicators.py
  {{runid}}                                   case id / run id
  <!--FIG:loc:caption-id:2025-02:2026-10-->   inline SVG chart for a location over a month range, inclusive (make_figures.py)
  <!--HEADER--> <!--FOOTER-->                 the site header and footer, copied from an existing source page
  <!--CLAIM: python expression -->            must be true of the data, or the build fails (v(loc, month, field), rank(loc, month))

Unknown or unresolved tokens, and false claims, stop the build. The output keeps the language pairs; per-language pages are
written as OUTDIR/en/<slug>/index.html and OUTDIR/id/<slug>/index.html with i18n/build.py's own functions. `--final` removes the
DRAFT banner and the noindex tag; without it both stay.
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import sys
from pathlib import Path

import indicators as ind
import make_figures as mf

HERE = Path(__file__).resolve().parent
SITE_ROOT = HERE.parent                                     # klimatikal/
HEADER_SOURCE = SITE_ROOT / "i18n/src/analysis/zom-central-java-aifs/index.html"
FIELDS = ("total_mm", "baseline_mean_mm", "anomaly_mm", "anomaly_pct", "percentile_rank")


class PageError(ValueError):
    pass


class Data:
    def __init__(self, run: Path):
        self.run = run
        self.manifest = json.loads((run / "manifest.json").read_text())
        self.rows: dict[tuple[str, str], dict] = {}
        with open(run / "data/anomalies.csv") as f:
            for r in csv.DictReader(f):
                self.rows[(r["location_id"], r["month"])] = r

    def v(self, loc: str, month: str, field: str) -> float:
        if field not in FIELDS:
            raise PageError(f"unknown field {field!r}")
        r = self.rows.get((loc, month))
        if r is None:
            raise PageError(f"no row for {loc} {month}")
        if r[field] == "":
            raise PageError(f"{loc} {month} has no {field}")
        return float(r[field])

    def months(self, loc: str, m1: str, m2: str) -> list[str]:
        ms = sorted(m for (l, m) in self.rows if l == loc and m1 <= m <= m2)
        if not ms:
            raise PageError(f"no months for {loc} between {m1} and {m2}")
        return ms

    def manifest_value(self, dotted: str):
        cur = self.manifest
        for part in dotted.split("."):
            try:
                cur = cur[int(part)] if isinstance(cur, list) else cur[part]
            except (KeyError, IndexError, ValueError, TypeError) as e:
                raise PageError(f"manifest has no {dotted!r}") from e
        return cur


def _expand_token(body: str, d: Data) -> str:
    p = body.split("|")
    kind = p[0]
    try:
        if kind == "v":
            return f"{d.v(p[1], p[2], p[3]):.{int(p[4])}f}"
        if kind == "sum":
            return f"{sum(d.v(p[1], m, p[4]) for m in d.months(p[1], p[2], p[3])):.{int(p[5])}f}"
        if kind == "manifest":
            m = d.manifest
            key = p[1]
            if key.startswith("code_sha256."):
                val = m["code_sha256"][key.split(".", 1)[1]]
            else:
                val = d.manifest_value(key)
            s = str(val)
            return s[:int(p[2])] if len(p) > 2 else s
        if kind == "defver":
            return ind.DEFINITIONS[p[1]]["version"]
        if kind == "runid":
            return f"{d.manifest['case_id']}/{d.manifest['run_id']}"
    except (IndexError, KeyError, ValueError) as e:
        raise PageError(f"bad token {{{{{body}}}}}: {e!r}") from e
    raise PageError(f"unknown token {{{{{body}}}}}")


def check_claims(text: str, d: Data) -> tuple[str, int]:
    env = {"v": d.v, "rank": lambda loc, m: d.v(loc, m, "percentile_rank"), "all": all, "any": any, "min": min, "max": max,
           "sum": sum, "abs": abs, "round": round, "len": len}
    n = 0
    for m in re.finditer(r"<!--CLAIM:(.*?)-->", text, re.S):
        expr = m.group(1).strip()
        try:
            ok = eval(expr, {"__builtins__": {}, **env})     # noqa: S307 - our own page sources; helpers in globals so generator expressions see them
        except Exception as e:  # noqa: BLE001 - any failure to evaluate a claim is a build failure with the claim named
            raise PageError(f"claim could not be evaluated: {expr!r}: {e!r}") from e
        if ok is not True:
            raise PageError(f"claim is not true of the data: {expr}")
        n += 1
    return re.sub(r"<!--CLAIM:.*?-->\n?", "", text, flags=re.S), n


def expand(text: str, d: Data, label_ids: dict | None = None) -> tuple[str, int]:
    text, nclaims = check_claims(text, d)

    def fig(m):
        loc, cap, m1, m2 = m.group(1), m.group(2), m.group(3), m.group(4)
        rows = [r for r in mf.load_rows(d.run, loc) if m1 <= r["month"] <= m2]
        if not rows:
            raise PageError(f"figure for {loc} has no months between {m1} and {m2}")
        return mf.rank_bars_svg(rows, label_id=cap)

    text = re.sub(r"<!--FIG:([^:>]+):([^:>]+):(\d{4}-\d{2}):(\d{4}-\d{2})-->", fig, text)
    text = re.sub(r"\{\{([^{}]+)\}\}", lambda m: _expand_token(m.group(1), d), text)
    left = re.findall(r"\{\{[^}]*\}\}|<!--(?:FIG|CLAIM)[^>]*-->", text)
    if left:
        raise PageError(f"unresolved markers: {left[:3]}")
    return text, nclaims


def header_footer() -> tuple[str, str]:
    src = HEADER_SOURCE.read_text("utf-8")
    h = re.search(r'<header class="site-header">.*?</header>', src, re.S)
    f = re.search(r'<footer class="site-footer">.*?</footer>', src, re.S)
    if not (h and f):
        raise PageError(f"could not find the header and footer in {HEADER_SOURCE}")
    return h.group(0), f.group(0)


def emit_source(src: Path, run: Path, src_root: Path, slug: str) -> tuple[Path, dict]:
    """Write the filled-in, final, still bilingual page to <src_root>/<slug>/index.html (an i18n/src tree) and return it with its English meta."""
    d = Data(run)
    text = src.read_text("utf-8")
    hd, ft = header_footer()
    text = text.replace("<!--HEADER-->", hd).replace("<!--FOOTER-->", ft)
    text, nclaims = expand(text, d)
    text = re.sub(r'<meta name="robots" content="noindex">\n?', "", text)
    text = re.sub(r'<div class="draftbanner".*?</div>\n?', "", text, flags=re.S)
    m = re.search(r"\n?<!--EN-META\s*(\{.*?\})\s*-->\n?", text, re.S)
    meta = json.loads(m.group(1)) if m else {}
    if m:
        text = text.replace(m.group(0), "\n")
    p = src_root / slug / "index.html"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text.rstrip("\n") + "\n", "utf-8")
    print(f"{src.name}: {nclaims} claims checked; wrote {p}")
    return p, meta


def assemble(src: Path, run: Path, out: Path, slug: str, final: bool = False) -> list[Path]:
    d = Data(run)
    text = src.read_text("utf-8")
    hd, ft = header_footer()
    text = text.replace("<!--HEADER-->", hd).replace("<!--FOOTER-->", ft)
    text, nclaims = expand(text, d)
    if final:
        text = re.sub(r'<meta name="robots" content="noindex">\n?', "", text)
        text = re.sub(r'<div class="draftbanner".*?</div>\n?', "", text, flags=re.S)
    sys.path.insert(0, str(SITE_ROOT / "i18n"))
    import build          # i18n/build.py: strip_other, set_meta, switcher (importing it does not build anything)
    en_meta = re.search(r"<!--EN-META\s*(\{.*?\})\s*-->", text, re.S)
    if en_meta:
        build.META_EN[slug + "/"] = json.loads(en_meta.group(1))
        text = text.replace(en_meta.group(0), "")
    written = []
    rel = f"{slug}/index.html"
    for lang in build.LANGS:
        html = build.strip_other(text, lang)
        html = re.sub(r'<html lang="[a-z]+"[^>]*>', f'<html lang="{lang}" data-lang="{lang}">', html, count=1)
        html = build.set_meta(html, lang, rel)
        html = re.sub(r'<span class="lang"[^>]*>.*?</span>', lambda _, lang=lang: build.switcher(rel, lang), html, count=1, flags=re.S)
        p = out / lang / slug / "index.html"
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(html, "utf-8")
        written.append(p)
    print(f"{src.name}: {nclaims} claims checked against {d.manifest['case_id']}/{d.manifest['run_id']}; wrote {len(written)} pages")
    return written


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("page")
    ap.add_argument("--run", required=True)
    ap.add_argument("--out", help="write per-language preview pages here")
    ap.add_argument("--emit-source", metavar="SRC_ROOT", help="write the final bilingual page into an i18n/src tree and print its English meta")
    ap.add_argument("--slug", required=True)
    ap.add_argument("--final", action="store_true")
    a = ap.parse_args(argv)
    sys.path.insert(0, str(SITE_ROOT / "i18n"))
    try:
        if a.emit_source:
            _, meta = emit_source(Path(a.page), Path(a.run), Path(a.emit_source), a.slug)
            print(json.dumps({a.slug + "/": meta}, ensure_ascii=False, indent=2))
        elif a.out:
            assemble(Path(a.page), Path(a.run), Path(a.out), a.slug, a.final)
        else:
            ap.error("give --out or --emit-source")
    except PageError as e:
        print(f"assemble_pages: {e}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
