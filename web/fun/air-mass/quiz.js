/* Air mass personality quiz. Just for Fun section: educational and entertainment, not a forecast.
 *
 * This file holds everything that must be identical in every language: the scores and the decision
 * tree. The animated scenes are in scenes.js. All words live in data.<lang>.js (window.QUIZ_TEXT[lang]), so a result
 * can never differ between /en/ and /id/. Option order in SCORES matches the option order in each
 * language's questions[i].o. The script policy forbids inline scripts, so this is an external file.
 */
(function () {
  "use strict";

  // Each option is [warmth, moisture, volatility], each in -2..+2. SCORES[question][option].
  var SCORES = [
    [[-2, -2, -2], [-1, 1, 1], [2, -2, 1], [1, 1, 0]],
    [[-2, -2, -2], [-1, 1, 1], [2, -2, 1], [2, 2, 2]],
    [[-2, -2, -2], [-1, 1, 1], [1, 1, -1], [2, 2, 2]],
    [[-2, -2, -2], [-0.5, -2, -0.5], [2, -1, 1], [2, 2, 2]],
    [[-2, -2, -2], [2, -2, 1], [1, 2, 0], [2, 2, 2]],
    [[-0.5, -2, -0.5], [-1, 1, 1], [2, -2, 1], [2, 2, 2]],
    [[-2, -2, -2], [-0.5, -2, -0.5], [-1, 1, 1], [1, 1, 0]],
    [[-0.5, -1, -0.5], [1, -2, 1], [-2, -2, -2], [2, 2, 2]],
    [[-2, -2, -2], [-0.5, -2, -0.5], [-1, 1, 2], [1, 1, 0]]
  ];

  // Prototypes, used only to name a close neighbour on the result page.
  var PROTO = { cA: [-2, -2, -2], cP: [-0.5, -2, -0.5], mP: [-1, 1, 1], cT: [2, -2, 1], mT: [1, 1, 0], mE: [2, 2, 2] };

  // Decision tree (not shown to visitors). W warmth, H moisture, V volatility; all averages in [-2, 2].
  // Moisture first (maritime if H >= -0.4), then warmth, then volatility only for mE versus mT.
  // If you change a threshold, re-run tests/air-mass/sim.js.
  function classify(s) {
    if (s.H >= -0.4) { // maritime
      if (s.W < 0) return { code: "mP" };
      if (s.W >= 0.8 && s.V >= 0.3) return { code: "mE" };
      return { code: "mT" };
    }
    if (s.W < -1.2) return { code: "cA" }; // continental
    if (s.W < -0.2) return { code: "cP" };
    return { code: "cT" };
  }
  function score(picks) {
    var t = { W: 0, H: 0, V: 0 };
    picks.forEach(function (p) { t.W += p[0]; t.H += p[1]; t.V += p[2]; });
    var n = picks.length || 1;
    return { W: t.W / n, H: t.H / n, V: t.V / n };
  }
  function neighbour(s, skip) {
    var best = null, bd = 1e9;
    Object.keys(PROTO).forEach(function (c) {
      if (c === skip) return;
      var p = PROTO[c], d = Math.pow(s.W - p[0], 2) + Math.pow(s.H - p[1], 2) + Math.pow(s.V - p[2], 2);
      if (d < bd) { bd = d; best = c; }
    });
    return best;
  }

  // Exposed for tools/sim.js and tools/grid.js (Node). Nothing else leaves this file.
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { SCORES: SCORES, PROTO: PROTO, classify: classify, score: score, neighbour: neighbour };
  }
  if (typeof document === "undefined") return;

  var lang = document.documentElement.lang === "id" ? "id" : "en";
  var L = (window.QUIZ_TEXT || {})[lang];
  if (!L) return;
  var QUESTIONS = L.questions, TYPES = L.types, UI = L.ui;
  var $ = function (id) { return document.getElementById(id); };
  var picks = [], order = [], idx = 0;

  function esc(t) { return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

  // ---- Quiz flow ----
  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function show(id) { ["intro", "quiz", "result"].forEach(function (s) { $(s).hidden = (s !== id); }); window.scrollTo(0, 0); }
  function fill(tpl, vars) { return tpl.replace(/\{(\w+)\}/g, function (_, k) { return vars[k]; }); }

  function start() {
    picks = []; idx = 0;
    // order[q] is a shuffled list of option indexes, so text and score stay paired.
    order = QUESTIONS.map(function (q) { return shuffle(q.o.map(function (_, i) { return i; })); });
    show("quiz"); render();
  }
  function render() {
    var q = QUESTIONS[idx];
    $("qn").textContent = fill(UI.questionOf, { n: idx + 1, total: QUESTIONS.length });
    $("qt").textContent = q.t;
    $("bar").style.width = (idx / QUESTIONS.length * 100) + "%";
    document.querySelector(".prog").setAttribute("aria-valuenow", idx);
    $("back").disabled = idx === 0;
    var ul = $("opts"); ul.innerHTML = "";
    order[idx].forEach(function (oi, i) {
      var li = document.createElement("li");
      var b = document.createElement("button");
      b.type = "button"; b.className = "opt" + (picks[idx] && picks[idx].oi === oi ? " sel" : "");
      var k = document.createElement("kbd"); k.textContent = i + 1;
      var sp = document.createElement("span"); sp.textContent = q.o[oi];
      b.appendChild(k); b.appendChild(sp);
      b.addEventListener("click", function () { choose(oi, b); });
      li.appendChild(b); ul.appendChild(li);
    });
  }
  function choose(oi, btn) {
    var sc = SCORES[idx][oi];
    picks[idx] = [sc[0], sc[1], sc[2]]; picks[idx].oi = oi;
    Array.prototype.forEach.call(document.querySelectorAll(".opt"), function (x) { x.classList.remove("sel"); });
    btn.classList.add("sel");
    setTimeout(function () {
      if (idx < QUESTIONS.length - 1) { idx++; render(); } else { finish(); }
    }, 180);
  }
  function scene(code, alt) {
    var f = (window.QUIZ_SCENES || {})[code];
    return f ? '<div class="fz-scene" role="img" aria-label="' + esc(alt) + '">' + f() + '</div>' : '';
  }
  function pct(v) { return ((v + 2) / 4 * 100).toFixed(1) + "%"; }
  function fmt(v) { return (v > 0 ? "+" : "") + v.toFixed(2); }

  function finish() {
    $("bar").style.width = "100%";
    var s = score(picks), r = classify(s), T = TYPES[r.code], nbCode = neighbour(s, r.code), nb = TYPES[nbCode];
    var axes = L.axes.map(function (a) {
      return '<div class="axis"><div class="lab"><span>' + esc(a.lo) + '</span><b>' + esc(a.label) + ' ' + fmt(s[a.k]) + '</b><span>' + esc(a.hi) + '</span></div>' +
        '<div class="track"><span class="dot" data-pos="' + pct(s[a.k]) + '"></span></div></div>';
    }).join("");
    var li = function (arr) { return "<ul>" + arr.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>"; };
    $("result").innerHTML =
      '<div class="res-code">' + T.code + '</div>' +
      '<div class="res-name">' + esc(fill(UI.airMassSuffix, { name: T.name })) + '</div>' +
      scene(r.code, T.sceneAlt) +
      '<h2>' + esc(T.title) + '</h2>' +
      '<p class="tag">' + esc(T.tag) + '</p>' +
      '<p class="desc">' + esc(T.desc) + '</p>' +
      '<div class="grid2"><div class="fz-card"><h3>' + esc(UI.strengths) + '</h3>' + li(T.strengths) + '</div>' +
      '<div class="fz-card"><h3>' + esc(UI.watch) + '</h3>' + li(T.watch) + '</div></div>' +
      '<div class="fz-card mb"><h3>' + esc(UI.scores) + '</h3><div class="axes">' + axes + '</div></div>' +
      '<div class="fz-card mb"><h3>' + esc(UI.atmosphere) + '</h3><p>' + esc(T.atmos) + '</p><p>' + esc(T.front) + '</p></div>' +
      '<div class="fz-card"><h3>' + esc(UI.neighbour) + '</h3><p>' + esc(fill(UI.neighbourText, { code: nb.code, name: nb.name, title: nb.title })) + '</p></div>' +
      '<div class="actions"><button class="fz-btn primary" id="copy" type="button">' + esc(UI.copy) + '</button><button class="fz-btn" id="again" type="button">' + esc(UI.again) + '</button></div>' +
      '<p class="note" id="copied" aria-live="polite"></p>' +
      '<p class="note">' + esc(UI.disclaimer) + '</p>';
    // Dot positions go through CSSOM: the style policy may not allow inline style attributes later.
    Array.prototype.forEach.call(document.querySelectorAll(".dot"), function (d) { d.style.left = d.getAttribute("data-pos"); });
    show("result");
    $("again").addEventListener("click", start);
    $("copy").addEventListener("click", function () {
      var txt = fill(UI.shareText, { code: T.code, name: T.name, title: T.title, tag: T.tag });
      var done = function (ok) { $("copied").textContent = ok ? UI.copied : UI.copyFailed; };
      try { navigator.clipboard.writeText(txt).then(function () { done(true); }, function () { done(false); }); } catch (e) { done(false); }
    });
  }

  $("start").addEventListener("click", start);
  $("back").addEventListener("click", function () { if (idx > 0) { idx--; render(); } });
  document.addEventListener("keydown", function (e) {
    if ($("quiz").hidden || e.ctrlKey || e.metaKey || e.altKey) return;
    var n = parseInt(e.key, 10);
    if (n >= 1 && n <= order[idx].length) { document.querySelectorAll(".opt")[n - 1].click(); }
  });
}());
