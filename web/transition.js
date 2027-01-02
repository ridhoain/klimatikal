// Page changes: if the next page has not arrived after a short wait, cover this one with the turning mark.
// Nothing is delayed: a fast page change never shows it.
(function () {
  const WAIT_MS = 300;
  const GIVE_UP_MS = 10000;   // the visitor pressed Stop, or the link never left the page

  // Is this click going to replace the page with another page of this site?
  function leavesPage(event, link, here) {
    if (!link || event.defaultPrevented || event.button !== 0) return false;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
    if ((link.target && link.target !== "_self") || link.hasAttribute("download")) return false;
    const url = new URL(link.href, here.href);
    if (url.origin !== here.origin) return false;
    if (url.pathname === here.pathname && url.search === here.search) return false;   // a jump within this page
    const last = url.pathname.split("/").pop();
    return !last.includes(".") || last.endsWith(".html");   // not a CSV or a picture
  }

  if (typeof module !== "undefined") { module.exports = { leavesPage }; return; }

  // Built once, up front, so the picture is already there when the browser is busy leaving.
  const veil = document.createElement("div");
  veil.setAttribute("aria-hidden", "true");
  veil.style.cssText = "position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;" +
    "background:rgba(13,6,48,.86);opacity:0;visibility:hidden;transition:opacity .2s,visibility .2s";
  const mark = new Image(80, 80);
  mark.src = "/brand/klimatikal-loader.svg";
  mark.alt = "";
  veil.appendChild(mark);
  document.body.appendChild(veil);

  let wait, giveUp;
  function show(on) {
    veil.style.opacity = on ? "1" : "0";
    veil.style.visibility = on ? "visible" : "hidden";
  }
  function reset() { clearTimeout(wait); clearTimeout(giveUp); show(false); }

  // On window, so every handler on the page has had its say (the map's phone menu cancels the logo link).
  window.addEventListener("click", (event) => {
    const link = event.target.closest && event.target.closest("a[href]");
    if (!leavesPage(event, link, window.location)) return;
    reset();
    wait = setTimeout(() => { show(true); giveUp = setTimeout(reset, GIVE_UP_MS); }, WAIT_MS);
  });
  window.addEventListener("pageshow", reset);   // back button: the page returns as it was left
  veil.addEventListener("click", reset);
})();
