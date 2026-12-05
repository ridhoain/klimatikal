"""Tests for atlas/from_cms.py. Stdlib only:  python3 -m unittest discover -s atlas/tests"""
import contextlib, http.server, io, json, sys, tempfile, threading, unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import from_cms  # noqa: E402

JPEG = b"\xff\xd8\xff\xe0" + b"0" * 64


def entry(slug="mangkoso", **extra):
    data = {"name_id": "Petir", "name_en": "Lightning", "scale": "local", "documentation": "poor",
            "place_id": "Kelud", "place_en": "Kelud", "lat": -7.9, "lon": 112.3,
            "scientific_id": "a", "scientific_en": "b"}
    data.update(extra)
    return {"slug": slug, "status": "published", "data": data}


class Serve(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200); self.end_headers(); self.wfile.write(JPEG)
    def log_message(self, *a): pass


class FromCms(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.phen, self.photos = self.tmp / "phen", self.tmp / "photos"
        self.phen.mkdir()
        from_cms.PHEN, from_cms.PHOTOS = self.phen, self.photos
        self.srv = http.server.HTTPServer(("127.0.0.1", 0), Serve)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.url = f"http://127.0.0.1:{self.srv.server_port}/_emdash/api/media/file/ABC123.jpg"

    def tearDown(self):
        self.srv.shutdown()

    def run_main(self, entries):
        f = self.tmp / "export.json"
        f.write_text(json.dumps({"content": {"phenomena": entries}}))
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            old = sys.argv
            sys.argv = ["from_cms.py", "--file", str(f)]
            try:
                from_cms.main()
            finally:
                sys.argv = old
        return out.getvalue()

    def read(self, slug):
        return json.loads((self.phen / f"{slug}.json").read_text("utf-8"))

    def test_photo_is_downloaded_with_credit(self):
        self.run_main([entry(photo_url=self.url, photo_alt="a hill", photo_credit="Ainur", photo_licence="Own work, CC BY 4.0")])
        p = self.read("mangkoso")["photo"]
        self.assertEqual((p["alt"], p["credit"], p["licence"]), ("a hill", "Ainur", "Own work, CC BY 4.0"))
        self.assertTrue(p["file"].startswith("mangkoso-") and p["file"].endswith(".jpg"))
        self.assertEqual((self.photos / p["file"]).read_bytes(), JPEG)

    def test_photo_without_credit_stops_the_build(self):
        with self.assertRaises(SystemExit):
            self.run_main([entry(photo_url=self.url, photo_alt="a hill")])

    def test_repo_photo_and_diagram_survive_text_edits(self):
        (self.phen / "mangkoso.json").write_text(json.dumps(
            {"diagram": {"type": "frost"}, "photo": {"file": "x.jpg", "alt": "", "credit": "c", "licence": "l"}}))
        out = self.run_main([entry()])
        r = self.read("mangkoso")
        self.assertEqual(r["diagram"], {"type": "frost"})
        self.assertEqual(r["photo"]["file"], "x.jpg")
        self.assertNotIn("WARNING", out.split("\n")[0])

    def test_curator_notes_stay_in_the_repo(self):
        (self.phen / "mangkoso.json").write_text(json.dumps({"curator_notes": ["check Smith 2020"]}))
        self.run_main([entry()])
        self.assertEqual(self.read("mangkoso")["curator_notes"], ["check Smith 2020"])

    def test_warnings(self):
        out = self.run_main([entry("brandnew")])
        self.assertIn("new entry, no repo file: text-only page", out)
        (self.phen / "nodiagram.json").write_text("{}")
        self.assertIn("no diagram in the repo file", self.run_main([entry("nodiagram")]))
        (self.phen / "orphan.json").write_text("{}")
        self.assertIn("orphan is in the repo but not in the CMS export", self.run_main([entry("brandnew")]))

    def test_empty_export_is_refused(self):
        with self.assertRaises(SystemExit):
            self.run_main([])


if __name__ == "__main__":
    unittest.main()
