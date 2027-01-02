"""Tests for analytics.py and web/analytics.js: every page loads the loader, the CSP lets Google in."""
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import analytics  # noqa: E402

WEB = Path(__file__).resolve().parent.parent / "web"


def test_every_page_loads_the_site_wide_scripts():
    assert analytics.sync(check=True) == []


def test_the_loader_refuses_a_placeholder_id_and_carries_a_real_one():
    js = (WEB / "analytics.js").read_text("utf-8")
    assert 'GA_ID === "G-XXXXXXXXXX"' in js and "return;" in js.split('GA_ID === "G-XXXXXXXXXX"')[1][:20]
    assert re.search(r'var GA_ID = "G-[A-Z0-9]{8,}"', js) and "G-XXXXXXXXXX\";" not in js.split("var GA_ID = ")[1][:20]


def test_google_hosts_are_allowed_only_for_analytics():
    policy = next(l for l in (WEB / "_headers").read_text().splitlines() if "Content-Security-Policy" in l)
    assert "https://www.googletagmanager.com" in re.search(r"script-src([^;]*)", policy).group(1)
    assert "https://*.google-analytics.com" in re.search(r"connect-src([^;]*)", policy).group(1)
    assert "google" not in re.search(r"default-src([^;]*)", policy).group(1)


def test_the_privacy_pages_offer_a_way_to_change_the_choice():
    for lang in ("en", "id"):
        assert "data-analytics-settings" in (WEB / lang / "privacy" / "index.html").read_text("utf-8")


def test_a_sent_contact_form_reports_a_lead_without_form_content():
    js = (WEB / "contact-us" / "contact.js").read_text("utf-8")
    call = re.search(r'klimatikalTrack\("generate_lead",([^)]*)\)', js).group(1)
    assert "email" not in call and "message" not in call and "subject" not in call


def test_the_quiz_reports_its_funnel_events_and_no_answers():
    js = (WEB / "fun" / "air-mass" / "quiz.js").read_text("utf-8")
    for name in ("quiz_start", "quiz_complete", "quiz_share", "quiz_to_platform"):
        assert f'track("{name}"' in js, name
    assert "picks" not in " ".join(re.findall(r'track\("[a-z_]+"[^)]*\)', js))
