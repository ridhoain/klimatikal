#!/usr/bin/env python3
"""Weekly copy of the Klimatikal stores that cannot be rebuilt quickly, kept outside Cloudflare.

    python3 ops/backup.py make --out ./out          # write backup-<date>.tar.gz and manifest.json
    python3 ops/backup.py verify ./out/backup-*.tar.gz ./out/manifest.json
    python3 ops/backup.py prune --today 2026-12-27 backup-2026-12-20 backup-2026-12-13 ...

`make` needs CF_API_TOKEN and CF_ACCOUNT_ID. The token needs only two read permissions:
Account > D1 > Read and Account > Workers R2 Storage > Read. It cannot change anything.

What goes in (see docs/recovery.md and the internal backup plan):
  * R2 klimatikal-data: olr/record/, chi/record/, olr/climatology.npz, darksky/, static/, the
    files that take hours of ERA5 downloads or a one-off script to rebuild. The forecast runs
    and pictures are left out: the scheduled jobs rebuild them.
  * R2 atlas-cms-media: every object (the CMS photos).
  * D1 atlas-cms: the content tables, read with SELECT through the query API and written to a
    SQLite file. Tables holding users, credentials, tokens, sessions, rate limits and logs are
    left out on purpose, so the file can be stored without care for secrets; a restore brings
    back the content, and people sign in again. A full `wrangler d1 export` would need write
    permission and blocks the CMS while it runs.

The run is run by the workflow in the private repo ridhoain/klimatikal-backups, which uploads
the two files as a release and prunes old ones with `prune`. Standard library only.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import io
import json
import os
import re
import sqlite3
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

API = "https://api.cloudflare.com/client/v4"
UA = "klimatikal-backup/1.0 (+https://github.com/ridhoain/klimatikal)"

R2_SETS = [
    ("klimatikal-data", ["olr/record/", "chi/record/", "olr/climatology.npz", "darksky/", "static/"]),
    ("atlas-cms-media", [""]),
]
D1_DATABASES = ["atlas-cms"]
# Tables never copied: anything about people, sign-in, secrets, abuse limits or request logs.
SENSITIVE = re.compile(
    r"(^users$|user|credential|auth|token|oauth|session|password|secret|challenge|allowed_domain|"
    r"rate_limit|audit|404_log|device_code|api_key|invite)",
    re.I,
)
PAGE = 500  # rows per SELECT
WORKERS = 8  # parallel R2 downloads


class CloudflareAPI:
    def __init__(self, token: str, account: str, opener=urllib.request.urlopen):
        self.token, self.account, self.opener = token, account, opener

    def _req(self, method: str, path: str, body: dict | None = None, raw: bool = False):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(
            f"{API}/accounts/{self.account}{path}",
            data=data,
            method=method,
            headers={"Authorization": f"Bearer {self.token}", "User-Agent": UA, "Content-Type": "application/json"},
        )
        for attempt in range(4):
            try:
                with self.opener(req, timeout=120) as r:
                    payload = r.read()
                break
            except urllib.error.HTTPError as e:
                if e.code in (429, 500, 502, 503, 504) and attempt < 3:
                    time.sleep(2 ** attempt * 3)
                    continue
                raise SystemExit(f"{method} {path}: HTTP {e.code} {e.read()[:300]!r}") from None
        if raw:
            return payload
        doc = json.loads(payload)
        if not doc.get("success", False):
            raise SystemExit(f"{method} {path}: {doc.get('errors')}")
        return doc

    def list_objects(self, bucket: str, prefix: str):
        cursor = None
        while True:
            q = {"per_page": "1000", "prefix": prefix}
            if cursor:
                q["cursor"] = cursor
            doc = self._req("GET", f"/r2/buckets/{bucket}/objects?{urllib.parse.urlencode(q)}")
            yield from doc["result"]
            info = doc.get("result_info") or {}
            if not info.get("is_truncated"):
                return
            cursor = info["cursor"]

    def get_object(self, bucket: str, key: str) -> bytes:
        return self._req("GET", f"/r2/buckets/{bucket}/objects/{urllib.parse.quote(key, safe='/')}", raw=True)

    def d1_id(self, name: str) -> str:
        doc = self._req("GET", f"/d1/database?name={urllib.parse.quote(name)}")
        for db in doc["result"]:
            if db["name"] == name:
                return db["uuid"]
        raise SystemExit(f"D1 database {name} not found")

    def d1_query(self, db: str, sql: str, params: list | None = None) -> list[dict]:
        doc = self._req("POST", f"/d1/database/{db}/query", {"sql": sql, "params": params or []})
        return doc["result"][0]["results"]


def content_tables(schema: list[dict]) -> tuple[list[dict], list[str]]:
    """Split sqlite_master rows into tables to copy and names left out."""
    keep, skipped = [], []
    for row in schema:
        name, sql = row["name"], row.get("sql") or ""
        if row["type"] != "table" or name.startswith(("sqlite_", "_cf_", "d1_")):
            continue
        if sql.upper().startswith("CREATE VIRTUAL") or SENSITIVE.search(name):
            skipped.append(name)
            continue
        keep.append(row)
    return keep, sorted(skipped)


def dump_d1(api: CloudflareAPI, name: str, path: Path) -> dict:
    db = api.d1_id(name)
    schema = api.d1_query(db, "SELECT type, name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name")
    keep, skipped = content_tables(schema)
    out = sqlite3.connect(path)
    counts = {}
    for t in keep:
        out.execute(t["sql"])
        cols = None
        offset = 0
        n = 0
        while True:
            rows = api.d1_query(db, f'SELECT * FROM "{t["name"]}" ORDER BY rowid LIMIT {PAGE} OFFSET {offset}')
            if not rows:
                break
            cols = cols or list(rows[0].keys())
            marks = ",".join("?" * len(cols))
            out.executemany(
                f'INSERT INTO "{t["name"]}" ({",".join(chr(34) + c + chr(34) for c in cols)}) VALUES ({marks})',
                [[r[c] for c in cols] for r in rows],
            )
            n += len(rows)
            offset += PAGE
            if len(rows) < PAGE:
                break
        counts[t["name"]] = n
    out.commit()
    out.close()
    return {"database": name, "tables": counts, "left_out": skipped}


def sha256(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def make(api: CloudflareAPI, out: Path, today: dt.date) -> tuple[Path, Path]:
    out.mkdir(parents=True, exist_ok=True)
    tar_path = out / f"backup-{today.isoformat()}.tar.gz"
    manifest = {"made": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "r2": [], "d1": []}
    with tarfile.open(tar_path, "w:gz") as tar, tempfile.TemporaryDirectory() as tmp:
        wanted = []
        for bucket, prefixes in R2_SETS:
            for prefix in prefixes:
                for obj in api.list_objects(bucket, prefix):
                    if prefix and not prefix.endswith("/") and obj["key"] != prefix:
                        continue
                    if obj["key"].endswith("/"):
                        continue  # a zero-byte "folder" marker, not a file
                    wanted.append((bucket, obj))
        # Downloads run WORKERS at a time; the archive is written in listing order.
        with ThreadPoolExecutor(max_workers=WORKERS) as pool:
            bodies = pool.map(lambda bo: api.get_object(bo[0], bo[1]["key"]), wanted)
            for (bucket, obj), body in zip(wanted, bodies):
                if len(body) != int(obj.get("size", len(body))):
                    raise SystemExit(f"{bucket}/{obj['key']}: got {len(body)} bytes, listed {obj['size']}")
                arc = f"r2/{bucket}/{obj['key']}"
                info = tarfile.TarInfo(arc)
                info.size = len(body)
                info.mode = 0o644
                tar.addfile(info, io.BytesIO(body))
                manifest["r2"].append({"path": arc, "size": len(body), "sha256": sha256(body), "etag": obj.get("etag")})
        for name in D1_DATABASES:
            p = Path(tmp) / f"{name}-content.sqlite"
            meta = dump_d1(api, name, p)
            body = p.read_bytes()
            arc = f"d1/{name}-content.sqlite"
            tar.add(p, arcname=arc)
            manifest["d1"].append({**meta, "path": arc, "size": len(body), "sha256": sha256(body)})
    manifest["archive"] = {"name": tar_path.name, "size": tar_path.stat().st_size, "sha256": sha256(tar_path.read_bytes())}
    man_path = out / "manifest.json"
    man_path.write_text(json.dumps(manifest, indent=1))
    return tar_path, man_path


def verify(tar_path: Path, man_path: Path) -> list[str]:
    """Problems found when the archive is read back against its manifest (empty list: all good)."""
    man = json.loads(man_path.read_text())
    problems = []
    if sha256(tar_path.read_bytes()) != man["archive"]["sha256"]:
        problems.append("archive checksum differs from the manifest")
    want = {e["path"]: e["sha256"] for e in man["r2"] + man["d1"]}
    seen = {}
    with tarfile.open(tar_path, "r:gz") as tar:
        for m in tar.getmembers():
            if m.isfile():
                seen[m.name] = sha256(tar.extractfile(m).read())
    for path, digest in want.items():
        if path not in seen:
            problems.append(f"missing: {path}")
        elif seen[path] != digest:
            problems.append(f"checksum differs: {path}")
    for path in seen.keys() - want.keys():
        problems.append(f"not in manifest: {path}")
    return problems


def prune(tags: list[str], today: dt.date, weekly: int = 8, monthly: int = 12) -> list[str]:
    """Release tags to delete: keep the newest `weekly`, plus the first backup of each of the last
    `monthly` months. Tags that are not backup-YYYY-MM-DD are never touched."""
    dated = []
    for t in tags:
        m = re.fullmatch(r"backup-(\d{4}-\d{2}-\d{2})", t)
        if m:
            dated.append((dt.date.fromisoformat(m.group(1)), t))
    dated.sort(reverse=True)
    keep = {t for _, t in dated[:weekly]}
    first_of_month: dict[tuple[int, int], tuple[dt.date, str]] = {}
    for d, t in dated:
        k = (d.year, d.month)
        if k not in first_of_month or d < first_of_month[k][0]:
            first_of_month[k] = (d, t)
    months = sorted(first_of_month, reverse=True)[:monthly]
    keep |= {first_of_month[k][1] for k in months}
    return [t for _, t in dated if t not in keep]


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("make")
    p.add_argument("--out", type=Path, required=True)
    p = sub.add_parser("verify")
    p.add_argument("archive", type=Path)
    p.add_argument("manifest", type=Path)
    p = sub.add_parser("prune")
    p.add_argument("--today", type=dt.date.fromisoformat, default=dt.date.today())
    p.add_argument("tags", nargs="*")
    args = ap.parse_args(argv)

    if args.cmd == "make":
        token, account = os.environ.get("CF_API_TOKEN"), os.environ.get("CF_ACCOUNT_ID")
        if not token or not account:
            raise SystemExit("CF_API_TOKEN and CF_ACCOUNT_ID must be set")
        tar_path, man_path = make(CloudflareAPI(token, account), args.out, dt.date.today())
        problems = verify(tar_path, man_path)
        man = json.loads(man_path.read_text())
        print(f"{tar_path.name}: {len(man['r2'])} R2 objects, {man['archive']['size'] / 1e6:.1f} MB")
        for d in man["d1"]:
            print(f"  D1 {d['database']}: {sum(d['tables'].values())} rows in {len(d['tables'])} tables; left out {len(d['left_out'])}")
        for prob in problems:
            print("PROBLEM:", prob, file=sys.stderr)
        return 1 if problems else 0
    if args.cmd == "verify":
        problems = verify(args.archive, args.manifest)
        for prob in problems:
            print("PROBLEM:", prob)
        print("ok" if not problems else f"{len(problems)} problem(s)")
        return 1 if problems else 0
    for t in prune(args.tags, args.today):
        print(t)
    return 0


if __name__ == "__main__":
    sys.exit(main())
