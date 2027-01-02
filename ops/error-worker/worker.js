// Cloudflare Worker on klimatikal.com/api/err: receives JavaScript error reports from the
// weather map (web/errors.js) and keeps them in the D1 database klimatikal-errors.
//
// It runs on a Worker route rather than as a Pages Function so it can have its own D1 binding
// without moving the Pages project's settings into a wrangler file.
//
// What is stored, per day and per error fingerprint (kind, message, file, line): the first and
// last time it was seen, how often, the message, file, line, column, a short stack, the page path
// (no query or hash), the browser's user-agent string cut to 200 characters, the visitor's
// country as Cloudflare reports it, and the map script version. No IP address, no cookie, no
// identifier. Rows older than 90 days are deleted by the daily cron.
//
// Abuse limits: POST only, same-origin only (Origin or Referer on klimatikal.com), body at most
// 8 KB, at most 20 reports per IP per hour (Cache API, per data centre, IP not stored), and at
// most 2,000 distinct fingerprints a day; beyond that, repeats of known ones are still counted.

export const ALLOWED_HOSTS = new Set(["klimatikal.com", "www.klimatikal.com"]);
export const MAX_BODY = 8 * 1024;
export const IP_LIMIT = 20;
export const IP_WINDOW_S = 3600;
export const DAILY_NEW_LIMIT = 2000;
export const KEEP_DAYS = 90;

// Crawlers, and our own agent browser, by what their user-agent says of itself. Keep in step with ops/error_alert.py.
const CRAWLER = /\+http|bot\/|crawler|spider|claude-agent|headlesschrome/i;

const KINDS = new Set(["error", "rejection", "boot", "report"]);
const clip = (v, n) => (v === undefined || v === null ? null : String(v).slice(0, n));
const int = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Math.trunc(Number(v)));

// A script address without its hash, and without its query unless it is a .js file (whose ?v=
// version is worth keeping). Errors raised outside a script file give the page address as their
// source, and the privacy page promises the path only.
export function cleanSource(v) {
  if (v === undefined || v === null || v === "") return null;
  try {
    const u = new URL(String(v));
    const keepQuery = u.pathname.endsWith(".js");
    return clip(`${u.origin}${u.pathname}${keepQuery ? u.search : ""}`, 300);
  } catch {
    return clip(String(v).split(/[?#]/)[0], 300);
  }
}

export function sameOrigin(request) {
  for (const h of ["origin", "referer"]) {
    const v = request.headers.get(h);
    if (!v) continue;
    try {
      return ALLOWED_HOSTS.has(new URL(v).hostname);
    } catch {
      return false;
    }
  }
  return false;
}

// The report as it will be stored, or null if it is not a report.
export function normalise(body, request) {
  if (!body || typeof body !== "object" || !KINDS.has(body.kind)) return null;
  const message = clip(body.message, 500);
  if (!message) return null;
  let page = null;
  try {
    page = clip(new URL(String(body.page || "/"), "https://klimatikal.com").pathname, 200);
  } catch {
    page = "/";
  }
  return {
    kind: body.kind,
    message,
    source: cleanSource(body.source),
    line: int(body.line),
    col: int(body.col),
    stack: clip(body.stack, 2000),
    page,
    release: clip(body.release, 40),
    ua: clip(request.headers.get("user-agent"), 200),
    country: clip(request.cf?.country, 2),
  };
}

export async function fingerprint(r) {
  const data = new TextEncoder().encode([r.kind, r.message, r.source, r.line].join("|"));
  const hash = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(hash)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function rateLimited(cache, ip, now = Date.now()) {
  const key = new Request(`https://rate-limit.invalid/err/${encodeURIComponent(ip)}`);
  const hit = await cache.match(key);
  const state = hit ? await hit.json() : { n: 0, reset: now + IP_WINDOW_S * 1000 };
  if (now > state.reset) Object.assign(state, { n: 0, reset: now + IP_WINDOW_S * 1000 });
  if (state.n >= IP_LIMIT) return true;
  state.n += 1;
  await cache.put(
    key,
    new Response(JSON.stringify(state), {
      headers: { "cache-control": `max-age=${Math.max(1, Math.ceil((state.reset - now) / 1000))}` },
    }),
  );
  return false;
}

export async function store(db, r, fp, now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  const ts = now.toISOString();
  const bumped = await db
    .prepare("UPDATE errors SET count = count + 1, last_seen = ? WHERE day = ? AND fp = ?")
    .bind(ts, day, fp)
    .run();
  if (bumped.meta.changes > 0) {
    // The row keeps one browser per day. A crawler's does not alert, so a real visitor's takes its place.
    const seen = await db.prepare("SELECT ua FROM errors WHERE day = ? AND fp = ?").bind(day, fp).first();
    if (CRAWLER.test(seen.ua || "") && !CRAWLER.test(r.ua || "")) {
      await db.prepare("UPDATE errors SET ua = ?, country = ? WHERE day = ? AND fp = ?").bind(r.ua, r.country, day, fp).run();
    }
    return "counted";
  }
  const { n } = await db.prepare("SELECT COUNT(*) AS n FROM errors WHERE day = ?").bind(day).first();
  if (n >= DAILY_NEW_LIMIT) return "capped";
  await db
    .prepare(
      `INSERT INTO errors (day, fp, first_seen, last_seen, count, kind, message, source, line, col, stack, page, release, ua, country)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (day, fp) DO UPDATE SET count = count + 1, last_seen = excluded.last_seen`,
    )
    .bind(day, fp, ts, ts, r.kind, r.message, r.source, r.line, r.col, r.stack, r.page, r.release, r.ua, r.country)
    .run();
  return "stored";
}

const reply = (status) => new Response(null, { status, headers: { "cache-control": "no-store" } });

export async function handle(request, env, deps) {
  if (request.method !== "POST") return reply(405);
  if (!sameOrigin(request)) return reply(403);
  const len = Number(request.headers.get("content-length") || 0);
  if (len > MAX_BODY) return reply(413);
  const text = await request.text();
  if (text.length > MAX_BODY) return reply(413);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return reply(400);
  }
  const r = normalise(body, request);
  if (!r) return reply(400);
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  if (await deps.rateLimited(ip)) return reply(429);
  await store(env.DB, r, await fingerprint(r));
  return reply(204);
}

export async function cleanup(db, now = new Date()) {
  const cutoff = new Date(now.getTime() - KEEP_DAYS * 86400 * 1000).toISOString().slice(0, 10);
  return db.prepare("DELETE FROM errors WHERE day < ?").bind(cutoff).run();
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env, { rateLimited: (ip) => rateLimited(caches.default, ip) });
    } catch (err) {
      console.error("error report not stored", err);
      return reply(500);
    }
  },
  async scheduled(_event, env) {
    await cleanup(env.DB);
  },
};
