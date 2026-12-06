/* Optional Google Analytics 4, loaded only after the visitor accepts.
 *
 * Cloudflare Web Analytics (cookieless) is separate and always on; it is switched on in the
 * Cloudflare dashboard, not here. This file does nothing until GA_ID below is a real
 * Measurement ID, so it is safe to ship with the placeholder.
 *
 * The choice is kept in this browser's local storage ("kl-analytics"). Any element with a
 * data-analytics-settings attribute reopens the banner so the choice can be changed.
 * No inline script and no inline handler: the site's CSP forbids both.
 */
(function () {
  "use strict";

  var GA_ID = "G-0C0BD3S5NN"; // Measurement ID of the klimatikal.com web stream
  var KEY = "kl-analytics";

  if (!/^G-[A-Z0-9]{6,}$/.test(GA_ID) || GA_ID === "G-XXXXXXXXXX") return;

  var TEXT = {
    en: {
      msg: "We would like to use Google Analytics, which sets cookies, to see how the site is used. We already count visits without cookies. Your choice is stored on this device.",
      yes: "Accept", no: "Decline", more: "Privacy", label: "Analytics choice", href: "/en/privacy/"
    },
    id: {
      msg: "Kami ingin memakai Google Analytics, yang memasang cookie, untuk melihat bagaimana situs ini dipakai. Kami sudah menghitung kunjungan tanpa cookie. Pilihan Anda disimpan di perangkat ini.",
      yes: "Terima", no: "Tolak", more: "Privasi", label: "Pilihan analitik", href: "/id/privacy/"
    }
  };

  var loaded = false;

  function stored() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }
  function store(v) {
    try { localStorage.setItem(KEY, v); } catch (e) { /* private mode: ask again next visit */ }
  }
  function lang() {
    return (document.documentElement.lang || "").toLowerCase().indexOf("id") === 0 ? "id" : "en";
  }

  function load() {
    if (loaded) return;
    loaded = true;
    window["ga-disable-" + GA_ID] = false;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag("consent", "default", {
      analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied"
    });
    window.gtag("js", new Date());
    window.gtag("config", GA_ID, { allow_google_signals: false, allow_ad_personalization_signals: false });
    var s = document.createElement("script");
    s.async = true;
    s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(GA_ID);
    document.head.appendChild(s);
  }

  function stop() {
    window["ga-disable-" + GA_ID] = true;
    var host = location.hostname, parts = host.split("."), root = parts.slice(-2).join(".");
    document.cookie.split(";").forEach(function (c) {
      var name = c.split("=")[0].trim();
      if (name === "_ga" || name.indexOf("_ga_") === 0 || name === "_gid") {
        [host, "." + host, "." + root].forEach(function (d) {
          document.cookie = name + "=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=" + d;
        });
      }
    });
  }

  function banner() {
    var old = document.getElementById("kl-analytics-banner");
    if (old) old.remove();
    var t = TEXT[lang()];
    var box = document.createElement("div");
    box.id = "kl-analytics-banner";
    box.setAttribute("role", "region");
    box.setAttribute("aria-label", t.label);
    box.style.cssText = "position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483000;max-width:640px;" +
      "margin:0 auto;padding:14px 16px;border:1px solid #8BBEB2;border-radius:10px;background:#18314F;" +
      "color:#fff;font:14px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;box-shadow:0 6px 24px rgba(13,6,48,.45)";
    var p = document.createElement("p");
    p.style.cssText = "margin:0 0 10px";
    p.textContent = t.msg + " ";
    var a = document.createElement("a");
    a.href = t.href; a.textContent = t.more; a.style.cssText = "color:#E6F9AF";
    p.appendChild(a);
    var row = document.createElement("div");
    row.style.cssText = "display:flex;gap:8px;flex-wrap:wrap";
    function btn(text, primary, fn) {
      var b = document.createElement("button");
      b.type = "button"; b.textContent = text;
      b.style.cssText = "cursor:pointer;padding:8px 16px;border-radius:6px;font:inherit;font-weight:600;" +
        (primary ? "background:#E6F9AF;color:#0D0630;border:1px solid #E6F9AF" : "background:transparent;color:#fff;border:1px solid #8BBEB2");
      b.addEventListener("click", function () { fn(); box.remove(); });
      return b;
    }
    row.appendChild(btn(t.yes, true, function () { store("granted"); load(); }));
    row.appendChild(btn(t.no, false, function () { store("denied"); stop(); }));
    box.appendChild(p); box.appendChild(row);
    document.body.appendChild(box);
  }

  /* Other scripts can report an event; it is dropped unless the visitor accepted. */
  window.klimatikalTrack = function (name, params) {
    if (loaded && window.gtag && stored() === "granted") window.gtag("event", name, params || {});
  };

  function init() {
    var choice = stored();
    if (choice === "granted") load();
    else if (choice !== "denied") banner();
    document.addEventListener("click", function (e) {
      var el = e.target.closest && e.target.closest("[data-analytics-settings]");
      if (el) { e.preventDefault(); banner(); }
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
