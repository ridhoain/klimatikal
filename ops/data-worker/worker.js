// Cloudflare Worker on data.klimatikal.com/* (script name gentle-frog-aa23), in front of
// the R2 bucket that the pipeline publishes to. It does two things:
//
// 1. Edge cache. Responses from the R2 custom domain came back cf-cache-status DYNAMIC,
//    so every request for a forecast PNG went to R2. GET requests are now kept in the
//    Cloudflare cache of the data centre that served them, for as long as the object's
//    own Cache-Control allows (a year for the immutable run files, 60 s for latest.json,
//    5 to 15 min for the manifests). Only 200 responses with a max-age above 0 are
//    kept; anything marked no-store, private or no-cache, anything without a max-age,
//    and the pipeline's own archives under */record/ (a day's file there can be
//    rewritten) go straight through.
//
// 2. CORS. R2 answers with Access-Control-Allow-Origin only for the origins its CORS
//    rule lists, plus Vary: Origin. Cloudflare's cache ignores Vary, so a cached copy
//    could reach the map without the header and the textures would fail to load. The
//    Worker therefore asks R2 without the visitor's Origin, stores the copy with no
//    CORS headers, and adds the header per request for the origins below (the same two
//    that the R2 rule allows on 27 December 2026, plus its *.klimatikal.pages.dev preview
//    pattern). Keep the two lists in step: `npx wrangler r2 bucket cors list klimatikal-data`.
//
// 3. The branded 404 page (page404.js) for a browser that opens a missing address.
//
// Fail open: if the cache throws, the request is passed to R2 as before. HEAD, Range
// requests and other methods are passed through untouched. Response header
// x-data-cache says HIT, MISS or BYPASS.

import { HTML } from "./page404.js";

export const ALLOWED_ORIGINS = new Set(["https://klimatikal.com", "https://www.klimatikal.com"]);
// Cloudflare Pages preview builds (https://<hash>.klimatikal.pages.dev), as in the R2 rule.
const PREVIEW_ORIGIN = /^https:\/\/[a-z0-9-]+\.klimatikal\.pages\.dev$/;

export function allowedOrigin(origin) {
  return Boolean(origin) && (ALLOWED_ORIGINS.has(origin) || PREVIEW_ORIGIN.test(origin));
}
const CORS_HEADERS = ["access-control-allow-origin", "access-control-allow-credentials", "access-control-expose-headers"];

// Whether R2's answer may be kept in the edge cache.
export function cacheable(res, url) {
  if (res.status !== 200) return false;
  if (new URL(url).pathname.includes("/record/")) return false;
  const cc = (res.headers.get("cache-control") || "").toLowerCase();
  if (/(^|[\s,])(no-store|private|no-cache)([\s,=]|$)/.test(cc)) return false;
  const m = cc.match(/(?:^|[\s,])(?:s-maxage|max-age)=(\d+)/);
  return m !== null && Number(m[1]) > 0;
}

// A copy of res with the CORS header set for this visitor's origin (or none).
function forVisitor(res, origin, cacheStatus) {
  const h = new Headers(res.headers);
  for (const k of CORS_HEADERS) h.delete(k);
  if (allowedOrigin(origin)) h.set("access-control-allow-origin", origin);
  h.set("vary", "Origin");
  h.set("x-data-cache", cacheStatus);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

// What goes into the cache: R2's answer without CORS or Vary headers.
function forCache(res) {
  const h = new Headers(res.headers);
  for (const k of [...CORS_HEADERS, "vary", "set-cookie"]) h.delete(k);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

function page404(request, res) {
  const wantsPage = request.method === "GET" && (request.headers.get("accept") || "").includes("text/html");
  if (res.status === 404 && wantsPage) {
    return new Response(HTML, {
      status: 404,
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300", "x-robots-tag": "noindex" },
    });
  }
  return res;
}

export async function handle(request, ctx, deps) {
  const { fetch: fetchOrigin, cache } = deps;
  if (request.method !== "GET" || request.headers.has("range")) {
    return page404(request, await fetchOrigin(request));
  }
  const url = request.url;
  const origin = request.headers.get("origin");
  try {
    const key = new Request(url, { method: "GET" });
    const hit = await cache.match(key);
    if (hit) return forVisitor(hit, origin, "HIT");

    const res = await fetchOrigin(new Request(url, { method: "GET" }));
    if (!cacheable(res, url)) return page404(request, forVisitor(res, origin, "BYPASS"));
    const stored = forCache(res);
    ctx.waitUntil(cache.put(key, stored.clone()));
    return forVisitor(stored, origin, "MISS");
  } catch (err) {
    console.error("data-worker cache error, passing through", err);
    return page404(request, await fetchOrigin(request));
  }
}

export default {
  fetch(request, _env, ctx) {
    return handle(request, ctx, { fetch: (r) => fetch(r), cache: caches.default });
  },
};
