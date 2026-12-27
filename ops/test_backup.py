"""Tests for ops/backup.py with a fake Cloudflare API (no network)."""
from __future__ import annotations

import datetime as dt
import json
import sqlite3
import sys
import tarfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import backup  # noqa: E402


class FakeAPI:
    """Stands in for CloudflareAPI: R2 objects in dicts, D1 tables in a real SQLite database."""

    def __init__(self):
        self.objects = {
            "klimatikal-data": {
                "olr/record/20261201.npz": b"a" * 10,
                "olr/record/20261202.npz": b"b" * 20,
                "olr/climatology.npz": b"clim",
                "olr/climatology.npz.old": b"not this one",
                "olr/anom/x.webp": b"rebuildable, not copied",
                "chi/record/20261201.npz": b"chi",
                "static/orography-ifs-0p25.png": b"oro",
                "darksky/": b"",
                "runs/2026-12-26T12Z/manifest.json": b"{}",
            },
            "atlas-cms-media": {"photo1.jpg": b"jpg"},
        }
        self.db = sqlite3.connect(":memory:")
        self.db.row_factory = sqlite3.Row
        self.db.executescript(
            """
            CREATE TABLE ec_phenomena (id TEXT PRIMARY KEY, slug TEXT, title TEXT);
            CREATE TABLE users (id TEXT, email TEXT);
            CREATE TABLE credentials (id TEXT, secret TEXT);
            CREATE TABLE _emdash_api_tokens (id TEXT);
            CREATE TABLE audit_logs (id TEXT, ip TEXT);
            CREATE TABLE media (id TEXT, key TEXT);
            """
        )
        self.db.executemany("INSERT INTO ec_phenomena VALUES (?,?,?)", [(f"p{i}", f"slug-{i}", f"Title {i}") for i in range(1203)])
        self.db.execute("INSERT INTO users VALUES ('u1', 'someone@example.com')")
        self.db.execute("INSERT INTO media VALUES ('m1', 'photo1.jpg')")

    def list_objects(self, bucket, prefix):
        for k, v in sorted(self.objects[bucket].items()):
            if k.startswith(prefix):
                yield {"key": k, "size": len(v), "etag": "e"}

    def get_object(self, bucket, key):
        return self.objects[bucket][key]

    def d1_id(self, name):
        return name

    def d1_query(self, db, sql, params=None):
        return [dict(r) for r in self.db.execute(sql, params or [])]


def test_content_tables_leaves_out_people_secrets_and_logs():
    schema = [{"type": "table", "name": n, "sql": f"CREATE TABLE {n} (x)"} for n in
              ["ec_phenomena", "revisions", "media", "users", "credentials", "auth_tokens", "oauth_accounts",
               "_emdash_api_tokens", "_emdash_rate_limits", "audit_logs", "_emdash_404_log", "allowed_domains",
               "_emdash_device_codes", "_emdash_authorization_codes", "_emdash_media_usage", "sqlite_sequence", "_cf_KV"]]
    schema.append({"type": "table", "name": "search_fts", "sql": "CREATE VIRTUAL TABLE search_fts USING fts5(x)"})
    keep, skipped = backup.content_tables(schema)
    assert [t["name"] for t in keep] == ["ec_phenomena", "revisions", "media", "_emdash_media_usage"]
    assert "users" in skipped and "credentials" in skipped and "search_fts" in skipped
    assert "sqlite_sequence" not in skipped


def test_make_copies_the_chosen_objects_and_content_then_verifies(tmp_path):
    api = FakeAPI()
    tar_path, man_path = backup.make(api, tmp_path, dt.date(2026, 12, 27))
    assert tar_path.name == "backup-2026-12-27.tar.gz"
    assert backup.verify(tar_path, man_path) == []
    man = json.loads(man_path.read_text())
    paths = {e["path"] for e in man["r2"]}
    assert paths == {
        "r2/klimatikal-data/olr/record/20261201.npz", "r2/klimatikal-data/olr/record/20261202.npz",
        "r2/klimatikal-data/olr/climatology.npz", "r2/klimatikal-data/chi/record/20261201.npz",
        "r2/klimatikal-data/static/orography-ifs-0p25.png", "r2/atlas-cms-media/photo1.jpg",
    }
    d1 = man["d1"][0]
    assert d1["tables"] == {"ec_phenomena": 1203, "media": 1}
    assert set(d1["left_out"]) == {"users", "credentials", "_emdash_api_tokens", "audit_logs"}
    with tarfile.open(tar_path) as tar:
        (tmp_path / "restored.sqlite").write_bytes(tar.extractfile("d1/atlas-cms-content.sqlite").read())
    db = sqlite3.connect(tmp_path / "restored.sqlite")
    assert db.execute("SELECT COUNT(*) FROM ec_phenomena").fetchone()[0] == 1203
    assert db.execute("SELECT title FROM ec_phenomena WHERE id='p1202'").fetchone()[0] == "Title 1202"
    assert db.execute("SELECT name FROM sqlite_master WHERE name='users'").fetchone() is None


def test_verify_catches_a_changed_or_missing_file(tmp_path):
    tar_path, man_path = backup.make(FakeAPI(), tmp_path, dt.date(2026, 12, 27))
    man = json.loads(man_path.read_text())
    man["r2"][0]["sha256"] = "0" * 64
    man["r2"].append({"path": "r2/klimatikal-data/olr/record/missing.npz", "sha256": "1" * 64})
    man_path.write_text(json.dumps(man))
    problems = backup.verify(tar_path, man_path)
    assert any(p.startswith("checksum differs") for p in problems)
    assert "missing: r2/klimatikal-data/olr/record/missing.npz" in problems


def test_prune_keeps_eight_weeks_and_one_per_month():
    tags = [f"backup-{(dt.date(2026, 12, 27) - dt.timedelta(weeks=i)).isoformat()}" for i in range(80)] + ["v1", "manual"]
    gone = backup.prune(tags, dt.date(2026, 12, 27))
    kept = sorted(set(tags) - set(gone))
    assert "v1" in kept and "manual" in kept
    assert all(f"backup-{(dt.date(2026, 12, 27) - dt.timedelta(weeks=i)).isoformat()}" in kept for i in range(8))
    dated = [t for t in kept if t.startswith("backup-")]
    assert len(dated) <= 8 + 12
    months = {t[7:14] for t in dated}
    assert len(months) >= 12
    assert backup.prune(["backup-2026-12-27"], dt.date(2026, 12, 27)) == []


def test_folder_markers_are_skipped_and_the_archive_extracts(tmp_path):
    tar_path, man_path = backup.make(FakeAPI(), tmp_path, dt.date(2026, 12, 27))
    assert not any(e["path"].endswith("/") for e in json.loads(man_path.read_text())["r2"])
    with tarfile.open(tar_path) as tar:
        names = tar.getnames()
        assert all(m.isfile() for m in tar.getmembers())
        tar.extractall(tmp_path / "x")  # trusted archive we just made
    assert "r2/klimatikal-data/darksky/" not in names
    assert (tmp_path / "x" / "r2" / "klimatikal-data" / "olr" / "record" / "20261201.npz").read_bytes() == b"a" * 10
