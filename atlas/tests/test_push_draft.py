"""Tests for atlas/push_draft.py against a fake CMS. Stdlib only:  python3 -m unittest discover -s atlas/tests"""
import contextlib, io, json, sys, tempfile, threading, unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import push_draft as pd  # noqa: E402

PHEN = ROOT / "phenomena"


class Fake(BaseHTTPRequestHandler):
    log = []

    def _send(self, obj):
        b = json.dumps({"data": obj}).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.end_headers()
        self.wfile.write(b)

    def _rec(self):
        n = int(self.headers.get("content-length") or 0)
        body = json.loads(self.rfile.read(n)) if n else None
        Fake.log.append((self.command, self.path, body, dict(self.headers)))

    def do_GET(self):
        self._rec()
        if "/content/phenomena/A1" in self.path:
            self._send({"item": {"id": "A1", "status": "published", "data": {"name_id": "old"}}, "_rev": "r1"})
        else:
            self._send({"items": [{"id": "A1", "slug": "cens", "status": "published"}]})

    def do_POST(self):
        self._rec()
        self._send({"item": {"id": "N1"}})

    def do_PUT(self):
        self._rec()
        self._send({"item": {"id": "A1"}, "_rev": "r2"})

    def log_message(self, *a):
        pass


class PushDraft(unittest.TestCase):
    def setUp(self):
        Fake.log.clear()
        self.srv = HTTPServer(("127.0.0.1", 0), Fake)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.cms = pd.Cms({"CF_ACCESS_CLIENT_ID": "id", "CF_ACCESS_CLIENT_SECRET": "sec", "EMDASH_TOKEN": "ec_pat_x",
                           "ATLAS_CMS_URL": f"http://127.0.0.1:{self.srv.server_port}"})

    def tearDown(self):
        self.srv.shutdown()
        self.srv.server_close()

    def run_push(self, files, apply):
        with contextlib.redirect_stdout(io.StringIO()):
            pd.cmd_push(self.cms, [str(f) for f in files], apply)

    def test_to_cms_matches_seed(self):
        seed = json.loads((ROOT.parent / "atlas-cms" / "seed" / "atlas.json").read_text("utf-8"))
        by = {e["slug"]: e["data"] for e in seed["content"]["phenomena"]}
        for f in PHEN.glob("*.json"):
            if f.stem not in by:  # entries added after the CMS was seeded have no seed to compare with
                continue
            self.assertEqual(pd.to_cms(json.loads(f.read_text("utf-8"))), by[f.stem], f.stem)

    def test_rejects_bad_scale(self):
        e = json.loads((PHEN / "cens.json").read_text("utf-8"))
        e["scale"] = "global"
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            pd.to_cms(e)

    def test_dry_run_sends_no_writes(self):
        self.run_push([PHEN / "cens.json"], apply=False)
        self.assertEqual({m for m, *_ in Fake.log}, {"GET"})

    def test_apply_updates_and_creates_but_never_publishes(self):
        new = json.loads((PHEN / "cens.json").read_text("utf-8"))
        new["id"] = "baru"
        with tempfile.TemporaryDirectory() as t:
            (Path(t) / "baru.json").write_text(json.dumps(new))
            self.run_push([PHEN / "cens.json", Path(t) / "baru.json"], apply=True)
        writes = [(m, p, b) for m, p, b, _ in Fake.log if m != "GET"]
        self.assertEqual([m for m, *_ in writes], ["PUT", "POST"])
        self.assertEqual(writes[0][2]["_rev"], "r1")
        self.assertTrue(writes[0][1].endswith("/content/phenomena/A1"))
        self.assertEqual((writes[1][2]["status"], writes[1][2]["slug"]), ("draft", "baru"))
        self.assertFalse(any("publish" in p for _, p, _ in writes))
        h = {k.lower(): v for k, v in Fake.log[0][3].items()}
        self.assertEqual((h["cf-access-client-id"], h["cf-access-client-secret"], h["authorization"]),
                         ("id", "sec", "Bearer ec_pat_x"))

    def test_missing_credentials_exit(self):
        with self.assertRaises(SystemExit):
            pd.Cms({})


if __name__ == "__main__":
    unittest.main()
