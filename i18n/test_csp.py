"""The script policy has no 'unsafe-inline', so no page may depend on an inline script or handler."""
import base64
import hashlib
import re
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"
SCRIPT = re.compile(r"<script\b([^>]*)>(.*?)</script>", re.S | re.I)
HANDLER = re.compile(r"""\son[a-z]+\s*=\s*["']""", re.I)


def pages():
    return sorted(WEB.rglob("*.html"))


def test_script_policy_forbids_inline_scripts():
    policy = next(line for line in (WEB / "_headers").read_text().splitlines() if "Content-Security-Policy" in line)
    script_src = re.search(r"script-src([^;]*)", policy).group(1)
    assert "'unsafe-inline'" not in script_src and "'unsafe-eval'" not in script_src


def test_no_page_has_an_inline_script():
    bad = []
    for p in pages():
        for attrs, body in SCRIPT.findall(p.read_text("utf-8")):
            if "src=" not in attrs and "ld+json" not in attrs and body.strip():
                bad.append(str(p.relative_to(WEB)))
    assert not bad, f"move these scripts into .js files: {bad}"


def test_no_page_has_an_inline_event_handler_or_javascript_url():
    bad = [str(p.relative_to(WEB)) for p in pages()
           if HANDLER.search(re.sub(r"<script.*?</script>|<!--.*?-->", "", p.read_text("utf-8"), flags=re.S))
           or 'href="javascript:' in p.read_text("utf-8")]
    assert not bad, bad


def test_the_map_script_builds_no_inline_handlers_into_html_strings():
    assert not HANDLER.search(" ".join(re.findall(r"innerHTML\s*=\s*[^;]*", (WEB / "map.js").read_text("utf-8"))))


UNPKG = re.compile(r"""<(?:script|link)\b[^>]*?(?:src|href)="(https://unpkg\.com/[^"]+)"[^>]*>""", re.I)


def directive(name):
    policy = next(line for line in (WEB / "_headers").read_text().splitlines() if "Content-Security-Policy" in line)
    return re.search(name + r"([^;]*)", policy).group(1).split()


def test_unpkg_is_allowed_only_for_the_exact_files_the_pages_load():
    for d in ("script-src", "style-src"):
        assert "https://unpkg.com" not in directive(d) and "https://unpkg.com/" not in directive(d), d
    loaded = set()
    for p in pages():
        for tag in re.findall(r"<(?:script|link)\b[^>]*>", p.read_text("utf-8"), re.I):
            m = UNPKG.match(tag)
            if not m:
                continue
            url = m.group(1)
            loaded.add(url)
            assert 'integrity="sha384-' in tag and 'crossorigin="anonymous"' in tag, f"{p.name}: {url} needs SRI"
            allowed = directive("script-src") if url.endswith(".js") else directive("style-src")
            assert url in allowed, f"{url} is loaded by {p.relative_to(WEB)} but not allowed in the CSP"
    listed = {u for d in ("script-src", "style-src") for u in directive(d) if u.startswith("https://unpkg.com/")}
    assert listed == loaded, f"CSP lists unpkg files no page loads: {listed - loaded}"


def test_hsts_covers_subdomains_for_at_least_180_days_without_preload():
    line = next(x for x in (WEB / "_headers").read_text().splitlines() if "Strict-Transport-Security" in x)
    value = line.split(":", 1)[1]
    parts = [p.strip() for p in value.split(";")]
    assert int(parts[0].removeprefix("max-age=")) >= 15552000
    assert "includeSubDomains" in parts
    assert "preload" not in parts, "joining the HSTS preload list is a separate decision"


def test_maplibre_is_ours_and_matches_its_integrity_hash():
    """The copy in web/vendor/ is the published file: the hash in the tag was checked against unpkg and jsDelivr."""
    tags = re.findall(r'(?:src|href)="(/vendor/[^"]+)"[^>]*integrity="sha384-([^"]+)"', (WEB / "index.html").read_text("utf-8"))
    assert len(tags) == 2
    for path, want in tags:
        got = base64.b64encode(hashlib.sha384((WEB / path.lstrip("/")).read_bytes()).digest()).decode()
        assert got == want, path
