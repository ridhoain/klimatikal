"""Tests for the Atlas builder. Run from the repository root:

    python -m pytest atlas/test_build_atlas.py
"""
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import build_atlas as b  # noqa: E402


def draft_page(slug, notes):
    e = json.loads((b.PHENOMENA / f"{slug}.json").read_text(encoding="utf-8"))
    e["status"] = "draft"
    e["curator_notes"] = notes
    b.LAND = b.BORDER = ""
    html = b.entry_page(e)
    m = re.search(r'<details class="curator">.*?</details>', html, re.S)
    return m.group(0) if m else ""


def items(block):
    return re.findall(r"<li>(.*?)</li>", block, re.S)


def test_string_notes_render_as_one_item_not_one_per_character():
    block = draft_page("borneo-vortex", "Check the 2019 date. Add a second source.")
    assert items(block) == ["Check the 2019 date. Add a second source."]


def test_list_notes_render_one_item_each():
    block = draft_page("cens", ["first", "second", "third"])
    assert items(block) == ["first", "second", "third"]


def test_blank_and_missing_notes_render_no_block():
    assert draft_page("cens", "   ") == ""
    assert draft_page("cens", []) == ""
    assert draft_page("cens", None) == ""


def test_notes_are_escaped():
    assert items(draft_page("cens", "<b>x</b> & y")) == ["&lt;b&gt;x&lt;/b&gt; &amp; y"]


def test_every_committed_entry_has_valid_notes():
    entries, problems = b.load_entries()
    assert not [p for p in problems if "curator_notes" in p], problems
    assert entries
