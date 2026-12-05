"""The script policy has no 'unsafe-inline', so no page may depend on an inline script or handler."""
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
