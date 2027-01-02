"""A stalled ECMWF download must time out and be fetched again, not hang the build.

A local server stands in for data.ecmwf.int: it sends half of one body and then
goes silent, as the 07:45 UTC build of 2 January 2027 saw at 96 % of a file.
"""

import datetime as dt
import json
import re
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest
import requests
from ecmwf.opendata import Client

import build_run
import ecmwf_client

FIELDS = {"10u": b"A" * 40_000, "10v": b"B" * 40_000, "u": b"C" * 40_000}
GAP = b"-" * 100  # keeps the two surface fields apart, so they are two byte ranges
GRIB = GAP.join(FIELDS.values())


def index_lines() -> bytes:
    lines, offset = [], 0
    for param, body in FIELDS.items():
        level = {"levtype": "pl", "levelist": "850"} if param == "u" else {"levtype": "sfc"}
        lines.append({"type": "fc", "step": "21", "param": param, "_offset": offset, "_length": len(body), **level})
        offset += len(body) + len(GAP)
    return "\n".join(map(json.dumps, lines)).encode()


class FakeEcmwf(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, multipart: bool, stalls: int):
        super().__init__(("127.0.0.1", 0), Handler)
        self.multipart, self.stalls = multipart, stalls
        self.release = threading.Event()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def _head(self, status: int, length: int, **headers):
        self.send_response(status)
        self.send_header("accept-ranges", "bytes")
        self.send_header("content-length", str(length))
        for name, value in headers.items():
            self.send_header(name.replace("_", "-"), value)
        self.end_headers()

    def do_HEAD(self):
        self._head(200, len(GRIB))

    def do_GET(self):
        if self.path.endswith(".index"):
            body = index_lines()
            self._head(200, len(body))
            self.wfile.write(body)
            return
        ranges = [(int(a), int(b)) for a, b in re.findall(r"(\d+)-(\d+)", self.headers["range"])]
        if len(ranges) > 1 and self.server.multipart:
            body = b"".join(
                b"--XX\r\ncontent-range: bytes %d-%d/%d\r\n\r\n%s\r\n" % (a, b, len(GRIB), GRIB[a : b + 1])
                for a, b in ranges
            ) + b"--XX--\r\n"
            self._head(206, len(body), content_type="multipart/byteranges; boundary=XX")
        else:
            a, b = ranges[0]
            body = GRIB[a : b + 1]
            self._head(206, len(body), content_type="application/octet-stream", content_range=f"bytes {a}-{b}/{len(GRIB)}")
        if self.server.stalls:
            self.server.stalls -= 1
            self.wfile.write(body[: len(body) // 2])
            self.wfile.flush()
            self.server.release.wait(30)
            return
        self.wfile.write(body)


def fetch(tmp_path, *, multipart=True, stalls=1):
    """Run build_run.fetch_step against the fake server; fail rather than hang with it."""
    server = FakeEcmwf(multipart, stalls)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    client = ecmwf_client.harden(
        Client(source=f"http://127.0.0.1:{server.server_port}", retry_after=0),
        timeout=1, pause=0,
    )
    outcome = {}

    def work():
        try:
            outcome["files"] = build_run.fetch_step(
                client, dt.datetime(2027, 1, 2, tzinfo=dt.timezone.utc), 21, tmp_path,
                {"sfc": ["10u", "10v"], "pl": ["u"]},
            )
        except requests.RequestException as error:  # handed back to the test thread
            outcome["error"] = error

    thread = threading.Thread(target=work, daemon=True)
    thread.start()
    thread.join(15)
    hung = thread.is_alive()
    server.release.set()
    server.shutdown()
    server.server_close()
    assert not hung, "the download hung on a silent connection"
    return outcome


# multipart=False is the library's fallback, which fetches later ranges outside the client's session
@pytest.mark.parametrize("multipart", [True, False])
def test_a_stalled_download_times_out_and_is_fetched_again(tmp_path, multipart):
    outcome = fetch(tmp_path, multipart=multipart)
    sfc, pl = outcome["files"]
    assert sfc.read_bytes() == FIELDS["10u"] + FIELDS["10v"]
    assert pl.read_bytes() == FIELDS["u"]


def test_a_server_that_always_stalls_fails_and_leaves_no_partial_file(tmp_path):
    outcome = fetch(tmp_path, stalls=99)
    assert "error" in outcome
    assert not list(tmp_path.glob("*.grib2"))
