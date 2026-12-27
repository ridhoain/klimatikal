// Reports JavaScript errors on the weather map to /api/err (the Worker in ops/error-worker),
// so failures on visitors' devices are seen, not only those on ours. Loaded in the <head>,
// before the map scripts, so it is listening when they run.
//
// Sent: the kind (error, rejection, boot), the message, the script file, line and column, a
// short stack, the page path (no query or hash) and the map.js version. The Worker adds the
// browser's user-agent and the country. No cookie, no identifier, no IP address kept.
// Only on klimatikal.com (never from a local copy), only errors from our own scripts or
// MapLibre (browser extensions are ignored), at most 5 per page view and each once.
(() => {
  const ENDPOINT = "/api/err";
  const MAX = 5;
  const OURS = /^https:\/\/(www\.)?klimatikal\.com\/|^https:\/\/unpkg\.com\/maplibre-gl@/;
  const LIVE = location.hostname === "klimatikal.com" || location.hostname === "www.klimatikal.com";
  const seen = new Set();
  let sent = 0;

  function release() {
    const s = document.querySelector('script[src^="/map.js"]');
    const m = s && /[?&]v=([0-9a-f]+)/.exec(s.getAttribute("src"));
    return m ? m[1] : null;
  }

  function send(kind, message, source, line, col, stack) {
    if (!LIVE || sent >= MAX) return;
    const key = `${kind}|${message}|${source}|${line}`;
    if (seen.has(key)) return;
    seen.add(key);
    sent += 1;
    const body = JSON.stringify({
      kind,
      message: String(message).slice(0, 500),
      source: source || null,
      line: line ?? null,
      col: col ?? null,
      stack: stack ? String(stack).slice(0, 2000) : null,
      page: location.pathname,
      release: release(),
    });
    try {
      const blob = new Blob([body], { type: "application/json" });
      if (!(navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, blob))) {
        fetch(ENDPOINT, { method: "POST", body, headers: { "content-type": "application/json" }, keepalive: true }).catch(() => {});
      }
    } catch {
      /* reporting must never break the page */
    }
  }

  addEventListener("error", (e) => {
    if (!e.message || (e.filename && !OURS.test(e.filename))) return;
    if (!e.filename && e.message === "Script error.") return; // opaque cross-origin error, nothing to learn
    if (/^ResizeObserver loop/.test(e.message)) return; // harmless browser warning, not a fault
    const src = e.filename ? e.filename.split("#")[0] : null;
    send("error", e.message, src && !/\.js(\?|$)/.test(src) ? src.split("?")[0] : src, e.lineno || null, e.colno || null, e.error && e.error.stack);
  });

  addEventListener("unhandledrejection", (e) => {
    const r = e.reason;
    const stack = r && r.stack ? String(r.stack) : "";
    if (stack && /(chrome|moz|safari)-extension:\/\//.test(stack)) return;
    send("rejection", (r && r.message) || String(r), null, null, null, stack);
  });

  // For errors the map catches itself, such as a failed start: window.klimatikalReport("boot", err).
  window.klimatikalReport = (kind, err, note) =>
    send(kind, `${note ? `${note}: ` : ""}${(err && err.message) || String(err)}`, null, null, null, err && err.stack);
})();
