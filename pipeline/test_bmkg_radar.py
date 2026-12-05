"""Tests for bmkg_radar.py with BMKG's responses replaced by canned ones (no network)."""
import base64
import datetime as dt
import io
import json
import sys

import pytest
from PIL import Image

import bmkg_radar as br

UTC = dt.timezone.utc


def png(color=(10, 200, 30, 255), size=(4, 4)):
    buf = io.BytesIO()
    Image.new("RGBA", size, color).save(buf, format="PNG")
    return buf.getvalue()


def layer_url(site, t, name="Semarang", fname=None):
    fname = fname or f"{site}-{t:%Y%m%d-%H%M}.png"
    path = f"/data/{name}/CMAX/{fname}"
    return "https://x.test/img?file=" + base64.b64encode(path.encode()).decode()


def wib(t):
    return f"{t + dt.timedelta(hours=7):%Y-%m-%d %H:%M} WIB"


class FakeBMKG:
    """Stands in for http_get: serves site metadata and the image."""

    def __init__(self):
        self.sites = {}                 # site -> (t, overrides) or Exception
        self.image = png()
        self.image_requests = 0

    def add(self, site, t, **over):
        """t may be an Exception, to make that site's metadata request fail."""
        self.sites[site] = t if isinstance(t, Exception) else (t, over)

    def __call__(self, url, accept):
        if url.startswith(br.BASE):
            site = url.split("site=")[1]
            entry = self.sites.get(site)
            if isinstance(entry, Exception):
                raise entry
            if entry is None:
                return json.dumps({"layers": [], "bounds": [[0, 0], [0, 0]]}).encode()
            t, over = entry
            layer = {"url": layer_url(site, t, fname=over.get("fname"), name=over.get("name", "Semarang")),
                     "time": over.get("wib", wib(t))}
            layers = [] if over.get("no_layers") else [layer]
            return json.dumps({"layers": layers, "bounds": [[-5.0, 108.0], [-9.0, 112.0]]}).encode()
        self.image_requests += 1
        return self.image


@pytest.fixture
def bmkg(monkeypatch):
    fake = FakeBMKG()
    monkeypatch.setattr(br, "http_get", fake)
    return fake


NOW = dt.datetime(2026, 12, 4, 3, 20, tzinfo=UTC)
T = dt.datetime(2026, 12, 4, 3, 10, tzinfo=UTC)


# --- one site ----------------------------------------------------------------

def test_a_frame_is_parsed_stored_as_lossless_webp_and_described(bmkg, tmp_path):
    bmkg.add("SMG", T)
    res = br.fetch_site("SMG", br.Sink(str(tmp_path), True), NOW)
    assert res["station"] == {"id": "SMG", "name": "Semarang"}
    f = res["frame"]
    assert f["t"] == "2026-12-04T03:10Z" and f["image"] == "SMG/20261204T0310Z.webp"
    assert f["bounds"] == {"south": -9.0, "north": -5.0, "west": 108.0, "east": 112.0}   # BMKG sends [[N,W],[S,E]]
    assert "suspect_time" not in f
    stored = Image.open(tmp_path / "radar" / f["image"])
    assert stored.format == "WEBP" and stored.convert("RGBA").getpixel((0, 0)) == (10, 200, 30, 255)


def test_a_frame_stamped_in_the_future_is_flagged(bmkg, tmp_path):
    bmkg.add("PKP", NOW + dt.timedelta(minutes=5))
    assert br.fetch_site("PKP", br.Sink(str(tmp_path), True), NOW)["frame"]["suspect_time"] is True


def test_a_frame_within_the_clock_slack_is_trusted(bmkg, tmp_path):
    bmkg.add("PKP", NOW + dt.timedelta(minutes=1))
    assert "suspect_time" not in br.fetch_site("PKP", br.Sink(str(tmp_path), True), NOW)["frame"]


def test_a_wib_label_that_disagrees_with_the_filename_is_flagged(bmkg, tmp_path):
    bmkg.add("SMG", T, wib="2026-12-04 12:10 WIB")           # filename says 03:10Z = 10:10 WIB
    assert br.fetch_site("SMG", br.Sink(str(tmp_path), True), NOW)["frame"]["suspect_time"] is True


def test_an_unreadable_wib_label_is_ignored(bmkg, tmp_path):
    bmkg.add("SMG", T, wib="soon")
    assert "suspect_time" not in br.fetch_site("SMG", br.Sink(str(tmp_path), True), NOW)["frame"]


def test_a_site_with_no_layers_returns_none(bmkg, tmp_path):
    bmkg.add("MCRC", T, no_layers=True)
    assert br.fetch_site("MCRC", br.Sink(str(tmp_path), True), NOW) is None


@pytest.mark.parametrize("fname", ["SMG-latest.png", "smg-20261204-0310.png", "SMG-20261204-0310.jpg"])
def test_an_unexpected_file_name_is_skipped(bmkg, tmp_path, fname):
    bmkg.add("SMG", T, fname=fname)
    assert br.fetch_site("SMG", br.Sink(str(tmp_path), True), NOW) is None
    assert bmkg.image_requests == 0


def test_a_product_other_than_cmax_is_skipped(bmkg, tmp_path, monkeypatch):
    path = "/data/Semarang/ZDR/SMG-20261204-0310.png"
    monkeypatch.setattr(br, "http_get", lambda url, accept: json.dumps({
        "layers": [{"url": "https://x.test/img?file=" + base64.b64encode(path.encode()).decode(), "time": ""}],
        "bounds": [[0, 0], [0, 0]]}).encode())
    assert br.fetch_site("SMG", br.Sink(str(tmp_path), True), NOW) is None


def test_a_body_that_is_not_a_png_is_not_stored(bmkg, tmp_path):
    bmkg.add("SMG", T)
    bmkg.image = b"<html>blocked</html>"
    assert br.fetch_site("SMG", br.Sink(str(tmp_path), True), NOW) is None
    assert not (tmp_path / "radar").exists()


def test_an_image_already_published_is_not_downloaded_again(bmkg, tmp_path):
    bmkg.add("SMG", T)
    sink = br.Sink(str(tmp_path), True)
    br.fetch_site("SMG", sink, NOW)
    assert bmkg.image_requests == 1
    again = br.fetch_site("SMG", sink, NOW)
    assert bmkg.image_requests == 1 and again["frame"]["image"] == "SMG/20261204T0310Z.webp"


# --- manifest ----------------------------------------------------------------

def frame(t, site="SMG"):
    return {"t": t, "image": f"{site}/{t}.webp", "bounds": {"south": 0, "north": 1, "west": 0, "east": 1}}


def test_manifest_lists_stations_sorted_with_their_newest_frame():
    stations = {"YOG": {"name": "Yogya", "frames": [frame("2026-12-04T03:00Z", "YOG")]},
                "SMG": {"name": "Semarang", "frames": [frame("2026-12-04T03:10Z"), frame("2026-12-04T03:00Z")]}}
    m = br.build_manifest(stations)
    assert [s["id"] for s in m["stations"]] == ["SMG", "YOG"]
    smg = m["stations"][0]
    assert smg["t"] == "2026-12-04T03:10Z" and smg["image"] == "SMG/2026-12-04T03:10Z.webp"
    assert [f["t"] for f in smg["frames"]] == ["2026-12-04T03:00Z", "2026-12-04T03:10Z"]   # oldest first
    assert m["attribution"] == br.ATTRIBUTION and m["unit"] == "dBZ"


def test_iso_format():
    assert br.iso(T) == "2026-12-04T03:10Z"


def test_webp_is_lossless_so_the_colours_stay_the_dbz_scale():
    src = Image.new("RGBA", (3, 3), (123, 45, 67, 89))
    out = Image.open(io.BytesIO(br.webp_bytes(png((123, 45, 67, 89), (3, 3))))).convert("RGBA")
    assert out.getpixel((1, 1)) == (123, 45, 67, 89) and src.size == out.size


# --- the whole run -----------------------------------------------------------

def run_main(monkeypatch, tmp_path, *sites):
    monkeypatch.setattr(sys, "argv", ["bmkg_radar.py", "--dry-run", "--dest", str(tmp_path),
                                      "--delay", "0", "--sites", *sites])
    return br.main()


def manifest(tmp_path):
    return json.loads((tmp_path / "radar" / "manifest.json").read_text())


def now_floor():
    return dt.datetime.now(UTC).replace(second=0, microsecond=0)


def test_a_run_publishes_a_manifest_for_the_sites_that_answered(bmkg, tmp_path, monkeypatch):
    t = now_floor()
    bmkg.add("SMG", t)
    bmkg.add("YOG", t)
    assert run_main(monkeypatch, tmp_path, "SMG", "YOG") == 0
    assert [s["id"] for s in manifest(tmp_path)["stations"]] == ["SMG", "YOG"]


def test_one_failing_site_does_not_stop_the_others(bmkg, tmp_path, monkeypatch, capsys):
    bmkg.add("SMG", OSError("connection reset"))
    bmkg.add("YOG", now_floor())
    assert run_main(monkeypatch, tmp_path, "SMG", "YOG") == 0
    assert [s["id"] for s in manifest(tmp_path)["stations"]] == ["YOG"]
    assert "SMG: ERROR connection reset" in capsys.readouterr().out


def test_the_manifest_is_written_after_the_images(bmkg, tmp_path, monkeypatch):
    order = []
    real = br.Sink.put

    def spy(self, key, *a, **kw):
        order.append(key)
        return real(self, key, *a, **kw)

    monkeypatch.setattr(br.Sink, "put", spy)
    bmkg.add("SMG", now_floor())
    run_main(monkeypatch, tmp_path, "SMG")
    assert order[-1] == "radar/manifest.json" and order[0].endswith(".webp")


def test_frames_older_than_the_window_are_dropped_and_their_images_deleted(bmkg, tmp_path, monkeypatch):
    sink = br.Sink(str(tmp_path), True)
    old = (now_floor() - dt.timedelta(hours=5)).strftime("%Y-%m-%dT%H:%MZ")
    sink.put(f"radar/SMG/{old}.webp", b"x", "image/webp", "c")
    sink.put("radar/manifest.json", json.dumps(br.build_manifest(
        {"SMG": {"name": "Semarang", "frames": [frame(old)]}})).encode(), "application/json", "c")
    bmkg.add("SMG", now_floor())
    run_main(monkeypatch, tmp_path, "SMG")
    frames = manifest(tmp_path)["stations"][0]["frames"]
    assert len(frames) == 1 and frames[0]["t"] != old
    assert not (tmp_path / "radar" / "SMG" / f"{old}.webp").exists()


def test_a_frame_whose_image_has_gone_is_dropped_from_the_manifest(bmkg, tmp_path, monkeypatch):
    sink = br.Sink(str(tmp_path), True)
    ghost = (now_floor() - dt.timedelta(minutes=30)).strftime("%Y-%m-%dT%H:%MZ")
    sink.put("radar/manifest.json", json.dumps(br.build_manifest(
        {"SMG": {"name": "Semarang", "frames": [frame(ghost)]}})).encode(), "application/json", "c")
    bmkg.add("SMG", now_floor())
    run_main(monkeypatch, tmp_path, "SMG")
    assert ghost not in [f["t"] for f in manifest(tmp_path)["stations"][0]["frames"]]


def test_with_nothing_available_and_nothing_before_the_run_fails(bmkg, tmp_path, monkeypatch):
    assert run_main(monkeypatch, tmp_path, "SMG") == 1
    assert not (tmp_path / "radar" / "manifest.json").exists()


def test_with_nothing_new_the_previous_manifest_is_left_as_it_was(bmkg, tmp_path, monkeypatch):
    sink = br.Sink(str(tmp_path), True)
    stale = (now_floor() - dt.timedelta(hours=6)).strftime("%Y-%m-%dT%H:%MZ")
    sink.put("radar/manifest.json", json.dumps(br.build_manifest(
        {"SMG": {"name": "Semarang", "frames": [frame(stale)]}})).encode(), "application/json", "c")
    before = (tmp_path / "radar" / "manifest.json").read_bytes()
    assert run_main(monkeypatch, tmp_path, "SMG") == 0         # nothing fetched, everything aged out
    assert (tmp_path / "radar" / "manifest.json").read_bytes() == before
