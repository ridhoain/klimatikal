/* Air mass personality types: the dedicated page that describes all six. Just for Fun section:
 * educational and entertainment, not a forecast. Words come from data.<lang>.js (window.QUIZ_TEXT)
 * and the scenes from scenes.js, the same sources the quiz result uses, so the two never disagree.
 * The script policy forbids inline scripts, so this is an external file.
 */
(function () {
  "use strict";
  var lang = document.documentElement.lang === "id" ? "id" : "en";
  var L = (window.QUIZ_TEXT || {})[lang];
  var root = document.getElementById("types");
  if (!L || !root) return;
  var UI = L.ui, ORDER = ["cA", "cP", "mP", "cT", "mT", "mE"];
  function esc(t) { return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function fill(tpl, vars) { return tpl.replace(/\{(\w+)\}/g, function (_, k) { return vars[k]; }); }
  function li(arr) { return "<ul>" + arr.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>"; }

  root.innerHTML = ORDER.map(function (code) {
    var T = L.types[code], f = (window.QUIZ_SCENES || {})[code];
    return '<article class="fz-type" id="' + code + '" aria-labelledby="h-' + code + '">' +
      '<div class="fz-hero">' +
        (f ? '<div class="fz-scene" role="img" aria-label="' + esc(T.sceneAlt) + '">' + f() + "</div>" : "") +
        '<div class="fz-over"><div class="res-code">' + T.code + '</div><div class="res-name">' + esc(fill(UI.airMassSuffix, { name: T.name })) + "</div>" +
        '<h2 id="h-' + code + '">' + esc(T.title) + "</h2></div></div>" +
      '<p class="tag">' + esc(T.tag) + "</p>" +
      '<p class="fz-vibe"><b>' + esc(UI.vibeLabel) + ":</b> " + esc(T.vibe) + "</p>" +
      '<p class="desc">' + esc(T.desc) + "</p>" +
      '<div class="grid2"><div class="fz-card"><h3>' + esc(UI.strengths) + "</h3>" + li(T.strengths) + "</div>" +
      '<div class="fz-card"><h3>' + esc(UI.watch) + "</h3>" + li(T.watch) + "</div></div>" +
      '<div class="fz-card"><h3>' + esc(UI.atmosphere) + "</h3><p>" + esc(T.atmos) + "</p><p>" + esc(T.source) + "</p><p>" + esc(T.front) + "</p></div>" +
      "</article>";
  }).join("");

  // Arriving from a result (#cP): bring that type into view.
  var h = (location.hash || "").slice(1), el = h && document.getElementById(h);
  if (el) el.scrollIntoView();
})();
