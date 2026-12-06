#!/usr/bin/env python3
"""Push atlas/phenomena/<slug>.json (repo format) into the CMS as a DRAFT.

    python3 atlas/push_draft.py check                       # test the credentials, list slugs
    python3 atlas/push_draft.py push atlas/phenomena/x.json            # dry run: shows what would change
    python3 atlas/push_draft.py push atlas/phenomena/x.json --apply    # create / update the draft

What it does and does not do
  * Text and numbers only (the same fields `from_cms.py` reads back). `diagram` and `photo`
    stay in the repo and are never sent.
  * New slug -> creates a draft. Existing slug -> saves a draft revision; a published entry
    keeps serving its live text until an administrator clicks "Publish changes" in the CMS.
  * It never calls publish/unpublish, and never sets `ready_for_review` or `animation_request`
    (those send email / open a GitHub issue).
  * `curator_notes` are sent as-is from the file (they stay internal; the export drops them).
  * A slug is the entry id. Do not rename it: the repo diagram is looked up by slug.

Two layers of authentication (both read from the environment or --env-file):
  CF_ACCESS_CLIENT_ID / CF_ACCESS_CLIENT_SECRET   Cloudflare Access service token: gets the
                                                  request past the Access login on cms.
  EMDASH_TOKEN                                    EmDash personal access token (ec_pat_...):
                                                  who the CMS thinks is writing. Its role is
                                                  the role of the user who created it.
Optional: ATLAS_CMS_URL (default https://cms.klimatikal.com).
Default env file: ~/.config/atlas-cms.env (outside the repo). See atlas/README.md.
Needs no packages.
"""
import argparse, json, os, sys, urllib.error, urllib.request
from pathlib import Path

DEFAULT_ENV = Path.home() / ".config" / "atlas-cms.env"
PAIRS = ("place", "summary", "scientific", "caveat", "local_knowledge")
SCALE = {"local", "regional"}
DOC = {"well", "poor"}
REQUIRED = ("name_id", "name_en", "scale", "documentation", "lat", "lon")


def load_env(path):
    env = dict(os.environ)
    p = Path(path).expanduser()
    if p.exists():
        for line in p.read_text("utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                env.setdefault(k.strip(), v.strip().strip("'\""))  # real environment wins
    return env


class Cms:
    def __init__(self, env):
        miss = [k for k in ("CF_ACCESS_CLIENT_ID", "CF_ACCESS_CLIENT_SECRET", "EMDASH_TOKEN") if not env.get(k)]
        if miss:
            sys.exit(f"missing credentials: {', '.join(miss)} (env or {DEFAULT_ENV}); see atlas/README.md")
        if not env["EMDASH_TOKEN"].startswith("ec_pat_"):
            sys.exit("EMDASH_TOKEN should start with ec_pat_ (create it in the CMS admin: Settings > API tokens)")
        self.base = env.get("ATLAS_CMS_URL", "https://cms.klimatikal.com").rstrip("/")
        self.headers = {
            "CF-Access-Client-Id": env["CF_ACCESS_CLIENT_ID"],
            "CF-Access-Client-Secret": env["CF_ACCESS_CLIENT_SECRET"],
            "Authorization": f"Bearer {env['EMDASH_TOKEN']}",
            "Accept": "application/json",
            "User-Agent": "atlas-push-draft",
        }

    def call(self, method, path, body=None):
        h = dict(self.headers)
        data = None
        if body is not None:
            h["Content-Type"] = "application/json"
            data = json.dumps(body).encode()
        req = urllib.request.Request(f"{self.base}/_emdash/api{path}", data=data, headers=h, method=method)
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                raw = r.read()
                ctype = r.headers.get("content-type", "")
        except urllib.error.HTTPError as e:
            raw, ctype = e.read(), e.headers.get("content-type", "")
            if "json" in ctype:
                err = (json.loads(raw).get("error") or {})
                sys.exit(f"{method} {path}: HTTP {e.code} {err.get('code', '')} {err.get('message', '')}".strip())
            hint = " (Cloudflare Access blocked it: check the service token and that the Access app has a Service Auth policy for it)" if e.code in (302, 401, 403) else ""
            sys.exit(f"{method} {path}: HTTP {e.code}{hint}")
        if "json" not in ctype:  # Access login page served with 200 by redirect-following
            sys.exit(f"{method} {path}: got {ctype or 'non-JSON'} instead of JSON: the request did not get past Cloudflare Access")
        return json.loads(raw).get("data")

    def items(self):
        out, cursor = [], None
        while True:
            q = "?limit=100" + (f"&cursor={cursor}" if cursor else "")
            page = self.call("GET", f"/content/phenomena{q}")
            out += page.get("items", [])
            cursor = page.get("nextCursor")
            if not cursor:
                return out


def to_cms(e):
    """Repo JSON -> CMS `data` (inverse of from_cms.convert; text and numbers only)."""
    errs = [f"missing {k}" for k in REQUIRED if e.get(k) in (None, "")]
    if e.get("scale") not in SCALE:
        errs.append(f"scale must be one of {sorted(SCALE)}, got {e.get('scale')!r}")
    if e.get("documentation") not in DOC:
        errs.append(f"documentation must be one of {sorted(DOC)}, got {e.get('documentation')!r}")
    for p in PAIRS:
        v = e.get(p)
        if v is not None and not (isinstance(v, dict) and "id" in v and "en" in v):
            errs.append(f"{p} must be an object with id and en")
    if not (e.get("place") or {}).get("id") or not (e.get("place") or {}).get("en"):
        errs.append("place needs id and en")
    if errs:
        sys.exit("invalid entry: " + "; ".join(errs))
    d = {k: e[k] for k in ("name_id", "name_en", "name_local", "scale", "documentation", "lat", "lon",
                           "local_knowledge_source") if e.get(k) is not None}
    for p in PAIRS:
        if e.get(p):
            d[f"{p}_id"], d[f"{p}_en"] = e[p]["id"], e[p]["en"]
    if e.get("sources"):
        d["sources"] = [{k: v for k, v in s.items() if v} for s in e["sources"]]
    cn = e.get("curator_notes")
    if cn:
        d["curator_notes"] = [{"note": n} for n in ([cn] if isinstance(cn, str) else cn)]
    return d


def diff(old, new):
    return sorted(k for k in set(old) | set(new) if old.get(k) != new.get(k))


def cmd_check(cms):
    items = cms.items()
    print(f"ok: {cms.base} reachable, {len(items)} entries")
    for i in items:
        print(f"  {i.get('slug') or '(no slug yet)':28} {i.get('status')}")


def cmd_push(cms, files, apply):
    existing = None
    for f in files:
        e = json.loads(Path(f).read_text("utf-8"))
        slug = e.get("id") or Path(f).stem
        if slug != Path(f).stem:
            sys.exit(f"{f}: id {slug!r} does not match the file name")
        data = to_cms(e)
        existing = existing if existing is not None else {i["slug"]: i for i in cms.items()}
        cur = existing.get(slug)
        if not cur:
            print(f"{slug}: NEW draft ({len(data)} fields)")
            if apply:
                cms.call("POST", "/content/phenomena", {"slug": slug, "status": "draft", "data": data})
                print("  created as draft")
            continue
        full = cms.call("GET", f"/content/phenomena/{cur['id']}")
        item, rev = full["item"], full.get("_rev")
        changed = diff(item.get("data") or {}, data)
        # fields the CMS holds but this file does not carry (photo, notes, flags) are left alone
        changed = [k for k in changed if k in data or k in ("sources", "curator_notes")]
        if not changed:
            print(f"{slug}: no change ({item.get('status')})")
            continue
        print(f"{slug}: UPDATE draft of {item.get('status')} entry; fields: {', '.join(changed)}")
        if apply:
            merged = {**(item.get("data") or {}), **data}
            body = {"data": merged, **({"_rev": rev} if rev else {})}
            cms.call("PUT", f"/content/phenomena/{cur['id']}", body)
            print("  saved as draft; an administrator must publish it")
    if not apply:
        print("dry run only: add --apply to send")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--env-file", default=str(DEFAULT_ENV))
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("check")
    p = sub.add_parser("push")
    p.add_argument("files", nargs="+")
    p.add_argument("--apply", action="store_true", help="actually send (default is a dry run)")
    a = ap.parse_args()
    if a.cmd == "push":  # validate before touching the network
        for f in a.files:
            to_cms(json.loads(Path(f).read_text("utf-8")))
    cms = Cms(load_env(a.env_file))
    cmd_check(cms) if a.cmd == "check" else cmd_push(cms, a.files, a.apply)


if __name__ == "__main__":
    main()
