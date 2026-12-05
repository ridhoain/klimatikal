"""Tests for himawari.py: finding the newest complete slot, colouring, and the manifest.

Reading the real files needs satpy and a download, so those steps are not covered
here; everything around them is.
"""
import datetime as dt
import io

import numpy as np
import pytest
from PIL import Image

import himawari as hw
from fakes3 import FakeS3

UTC = dt.timezone.utc


def key(slot, seg, band="B13", total=10):
    return (f"{hw.PRODUCT}/{slot:%Y/%m/%d/%H%M}/HS_H09_{slot:%Y%m%d_%H%M}_{band}_FLDK_R20_S{seg:02d}{total:02d}.DAT")


def full_slot(slot, segs=range(1, 11), band="B13"):
    return [key(slot, s, band) for s in segs]


def slot_at(h, m):
    return dt.datetime(2026, 12, 4, h, m, tzinfo=UTC)


# --- listing a slot ----------------------------------------------------------

def test_slot_keys_returns_only_band_13_sorted_across_pages():
    slot = slot_at(3, 0)
    keys = full_slot(slot)[::-1] + full_slot(slot, band="B03") + [key(slot_at(3, 10), 1)]
    s3 = FakeS3({hw.BUCKET: keys}, page_size=3)
    got = hw.slot_keys(s3, slot)
    assert got == sorted(full_slot(slot)) and len(got) == 10
    assert s3.listed == [(hw.BUCKET, f"{hw.PRODUCT}/2026/12/04/0300/")]


def test_an_empty_slot_gives_no_keys():
    assert hw.slot_keys(FakeS3({hw.BUCKET: []}), slot_at(3, 0)) == []


def test_a_slot_is_complete_only_with_all_ten_segments():
    slot = slot_at(3, 0)
    assert hw.is_complete(full_slot(slot)) is True
    assert hw.is_complete(full_slot(slot, segs=range(1, 10))) is False
    assert hw.is_complete(full_slot(slot, segs=range(2, 11))) is False
    assert hw.is_complete([]) is False


def test_duplicate_segments_do_not_make_a_slot_complete():
    slot = slot_at(3, 0)
    assert hw.is_complete(full_slot(slot, segs=[1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6])) is False


# --- walking back to the newest complete slot -------------------------------

def test_the_newest_complete_slot_is_found_walking_back_in_ten_minute_steps():
    complete = slot_at(2, 40)
    partial = slot_at(2, 50)                      # a slot still uploading is skipped
    s3 = FakeS3({hw.BUCKET: full_slot(complete) + full_slot(partial, segs=range(1, 6))})
    slot, keys = hw.newest_complete_slot(s3, slot_at(3, 4))
    assert slot == complete and keys == sorted(full_slot(complete))


def test_the_search_starts_at_the_current_ten_minute_mark():
    now_slot = slot_at(3, 20)
    s3 = FakeS3({hw.BUCKET: full_slot(now_slot)})
    assert hw.newest_complete_slot(s3, slot_at(3, 27))[0] == now_slot


def test_nothing_within_the_search_window_gives_none():
    old = slot_at(0, 0)
    s3 = FakeS3({hw.BUCKET: full_slot(old)})
    assert hw.newest_complete_slot(s3, slot_at(3, 0), tries=12) is None      # 12 tries reach only back to 01:10
    assert hw.newest_complete_slot(s3, slot_at(3, 0), tries=20)[0] == old


# --- geometry and colour -----------------------------------------------------

def test_mercator_origin_and_antimeridian():
    x, y = hw.mercator(0.0, 0.0)
    assert x == 0.0 and y == pytest.approx(0.0, abs=1e-6)
    x, _ = hw.mercator(180.0, 0.0)
    assert x == pytest.approx(np.pi * 6378137.0)


def test_mercator_is_symmetric_and_clamps_the_poles():
    _, north = hw.mercator(0.0, 30.0)
    _, south = hw.mercator(0.0, -30.0)
    assert north == pytest.approx(-south)
    assert hw.mercator(0.0, 89.9)[1] == hw.mercator(0.0, 85.0)[1]


def kelvin(celsius):
    return np.array([[celsius + 273.15]], dtype="float64")


def px(celsius):
    return hw.colourise(kelvin(celsius))[0, 0].tolist()


def test_warm_surfaces_and_low_cloud_are_fully_transparent():
    assert px(0.0)[3] == 0 and px(25.0)[3] == 0


def test_cold_cloud_tops_are_opaque():
    assert px(-6.0)[3] == 255 and px(-60.0)[3] == 255


def test_the_last_six_degrees_fade_in_without_a_hard_edge():
    assert px(-3.0)[3] == pytest.approx(127.5, abs=1)
    assert [px(-t)[3] for t in (0.5, 1, 2, 4, 6)] == sorted(px(-t)[3] for t in (0.5, 1, 2, 4, 6))


def test_the_colormap_stops_give_their_exact_colours():
    for celsius, rgb in hw.COLORMAP:
        if celsius < 0:
            assert tuple(px(celsius)[:3]) == rgb


@pytest.mark.filterwarnings("ignore:invalid value encountered in cast")   # NaN colour, alpha 0: never drawn
def test_pixels_outside_the_disk_are_transparent_not_an_error():
    out = hw.colourise(np.array([[np.nan, 200.0]]))
    assert out[0, 0, 3] == 0 and out.dtype == np.uint8 and out.shape == (1, 2, 4)


def test_webp_keeps_alpha_exact_so_the_disk_edge_is_clean():
    rgba = np.zeros((8, 8, 4), dtype="uint8")
    rgba[:4, :, :3] = (0, 0, 255)
    rgba[:4, :, 3] = 255
    out = Image.open(io.BytesIO(hw.webp_bytes(rgba))).convert("RGBA")
    alpha = np.asarray(out)[..., 3]
    assert (alpha[:4] == 255).all() and (alpha[4:] == 0).all()


# --- manifest ----------------------------------------------------------------

def test_manifest_carries_the_frames_legend_and_attribution():
    frames = [{"t": "2026-12-04T03:00Z"}, {"t": "2026-12-04T03:10Z"}]
    m = hw.manifest_for(frames)
    assert m["frames"] == frames and m["attribution"] == hw.ATTRIBUTION
    assert m["bounds"] == {"west": hw.WEST, "south": hw.SOUTH, "east": hw.EAST, "north": hw.NORTH}
    assert m["colormap"][0] == [hw.COLORMAP[0][0], list(hw.COLORMAP[0][1])]
    assert m["legend_ticks"] == hw.LEGEND_TICKS and m["projection"] == "web-mercator"


def test_iso_and_write_manifest(tmp_path):
    assert hw.iso(slot_at(3, 10)) == "2026-12-04T03:10Z"
    sink = hw.Sink(str(tmp_path), True)
    hw.write_manifest(sink, [{"t": "x"}])
    assert sink.read_json("sat/manifest.json")["frames"] == [{"t": "x"}]


def test_sink_distinguishes_missing_from_present(tmp_path):
    sink = hw.Sink(str(tmp_path), True)
    assert sink.read_json("a.json") is None and sink.read_bytes("a.bin") is None and not sink.exists("a.bin")
    sink.put("a.bin", b"1", "application/octet-stream", "c")
    assert sink.read_bytes("a.bin") == b"1" and sink.exists("a.bin")
    sink.delete("a.bin")
    assert not sink.exists("a.bin")


def test_the_sink_only_treats_a_missing_key_as_none_on_r2():
    from botocore.exceptions import ClientError

    class Client:
        def __init__(self, code):
            self.code = code

        def get_object(self, **kw):
            raise ClientError({"Error": {"Code": self.code}}, "GetObject")

        def head_object(self, **kw):
            raise ClientError({"Error": {"Code": self.code}}, "HeadObject")

    def sink_with(code):
        s = object.__new__(hw.Sink)
        s.dry_run, s.dest, s.client, s.bucket = False, "", Client(code), "b"
        return s

    assert sink_with("NoSuchKey").read_json("k") is None and sink_with("404").exists("k") is False
    with pytest.raises(ClientError):
        sink_with("AccessDenied").read_json("k")
    with pytest.raises(ClientError):
        sink_with("AccessDenied").exists("k")
