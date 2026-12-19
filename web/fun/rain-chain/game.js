/* Rain Chain: Just for fun story game. Educational and entertainment, not a forecast or an analysis.
 *
 * This file holds everything that must be identical in every language: the cards, the cause-and-effect
 * links, the scenes and the logic. All words live in data.<lang>.js (window.RC_TEXT[lang]); chapters[i].links[j]
 * is the text of CHAPTERS[i].links[j]. The script policy forbids inline scripts, so this is an external file.
 * Calculations: none. Nothing here estimates rainfall, flooding or loss.
 */
(function () {
  "use strict";
  const lang = document.documentElement.lang === "id" ? "id" : "en";
  const TX = (window.RC_TEXT || {})[lang];
  const root = document.getElementById("rc-app");
  const intro = document.getElementById("rc-intro");
  if (!TX || !root || !intro) return;
  const UI = TX.ui;

  /* ---- Icons (48x48, drawn for this game) ---- */
  const ICON = {"el":"<circle cx=\"34\" cy=\"13\" r=\"8\" fill=\"#f2994a\"/><path d=\"M2 32q5-6 10 0t10 0 10 0 10 0v12H2z\" fill=\"#2f80a8\"/><path d=\"M2 38q5-5 10 0t10 0 10 0 10 0\" fill=\"none\" stroke=\"#9fd3e8\" stroke-width=\"2\"/>","late":"<circle cx=\"16\" cy=\"18\" r=\"8\" fill=\"#c9d3d9\"/><circle cx=\"30\" cy=\"17\" r=\"9\" fill=\"#c9d3d9\"/><rect x=\"8\" y=\"18\" width=\"30\" height=\"8\" rx=\"4\" fill=\"#c9d3d9\"/><circle cx=\"34\" cy=\"35\" r=\"10\" fill=\"#fff\" stroke=\"#12303d\" stroke-width=\"2.5\"/><path d=\"M34 29v6l4 3\" stroke=\"#12303d\" stroke-width=\"2.5\" fill=\"none\" stroke-linecap=\"round\"/>","plant":"<rect x=\"4\" y=\"38\" width=\"40\" height=\"6\" rx=\"2\" fill=\"#8a5a2b\"/><path d=\"M14 38c0-10 0-14-6-20M14 38c0-8 3-12 9-14M34 38c0-10 0-14-6-20M34 38c0-8 3-12 9-14M24 38V12\" stroke=\"#2f9e44\" stroke-width=\"3\" fill=\"none\" stroke-linecap=\"round\"/>","ghg0":"<rect x=\"6\" y=\"24\" width=\"30\" height=\"18\" fill=\"#6b7a85\"/><rect x=\"10\" y=\"12\" width=\"6\" height=\"14\" fill=\"#55626b\"/><rect x=\"22\" y=\"16\" width=\"6\" height=\"10\" fill=\"#55626b\"/><circle cx=\"14\" cy=\"8\" r=\"4\" fill=\"#9aa5ad\"/><circle cx=\"23\" cy=\"6\" r=\"5\" fill=\"#b4bdc3\"/><circle cx=\"33\" cy=\"10\" r=\"4\" fill=\"#9aa5ad\"/><rect x=\"38\" y=\"34\" width=\"6\" height=\"8\" fill=\"#8a5a2b\"/>","ghg":"<circle cx=\"16\" cy=\"18\" r=\"10\" fill=\"#c98a5e\"/><circle cx=\"32\" cy=\"22\" r=\"12\" fill=\"#b8764a\"/><circle cx=\"20\" cy=\"34\" r=\"9\" fill=\"#d29b72\"/><text x=\"24\" y=\"27\" font-size=\"11\" font-weight=\"700\" fill=\"#fff\" text-anchor=\"middle\" font-family=\"sans-serif\">CO₂</text>","warm":"<rect x=\"20\" y=\"4\" width=\"8\" height=\"28\" rx=\"4\" fill=\"#fff\" stroke=\"#12303d\" stroke-width=\"2.5\"/><circle cx=\"24\" cy=\"36\" r=\"8\" fill=\"#d6452f\" stroke=\"#12303d\" stroke-width=\"2.5\"/><rect x=\"22.5\" y=\"12\" width=\"3\" height=\"22\" fill=\"#d6452f\"/>","moist":"<circle cx=\"16\" cy=\"16\" r=\"9\" fill=\"#dfe8ec\"/><circle cx=\"29\" cy=\"14\" r=\"11\" fill=\"#dfe8ec\"/><rect x=\"8\" y=\"16\" width=\"32\" height=\"9\" rx=\"4\" fill=\"#dfe8ec\"/><ellipse cx=\"14\" cy=\"36\" rx=\"3\" ry=\"4.5\" fill=\"#2f80a8\"/><ellipse cx=\"25\" cy=\"39\" rx=\"3\" ry=\"4.5\" fill=\"#2f80a8\"/><ellipse cx=\"36\" cy=\"36\" rx=\"3\" ry=\"4.5\" fill=\"#2f80a8\"/>","heavy":"<circle cx=\"16\" cy=\"16\" r=\"9\" fill=\"#5b6b78\"/><circle cx=\"29\" cy=\"14\" r=\"11\" fill=\"#4a5967\"/><rect x=\"8\" y=\"16\" width=\"32\" height=\"9\" rx=\"4\" fill=\"#4a5967\"/><path d=\"M14 30l-3 10M22 30l-3 10M30 30l-3 10M38 30l-3 10\" stroke=\"#3b8fc4\" stroke-width=\"3\" stroke-linecap=\"round\"/>","flood":"<path d=\"M6 22L24 8l18 14z\" fill=\"#b5533c\"/><rect x=\"10\" y=\"22\" width=\"28\" height=\"18\" fill=\"#f0e2c8\"/><path d=\"M2 34q5-4 10 0t10 0 10 0 10 0 6 0v12H2z\" fill=\"#3b8fc4\" opacity=\".85\"/>","ice":"<polygon points=\"8,24 20,8 40,14 42,34 28,42 10,38\" fill=\"#bfe6f5\" stroke=\"#5aa9c9\" stroke-width=\"2\"/><path d=\"M20 8l8 16 14-10M28 24v18\" stroke=\"#5aa9c9\" stroke-width=\"1.5\" fill=\"none\"/><ellipse cx=\"40\" cy=\"43\" rx=\"3\" ry=\"4\" fill=\"#3b8fc4\"/>","sea":"<path d=\"M2 28q5-5 10 0t10 0 10 0 10 0 6 0v16H2z\" fill=\"#2f80a8\"/><path d=\"M40 24V6M34 12l6-6 6 6\" stroke=\"#d6452f\" stroke-width=\"3\" fill=\"none\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M4 20h8M4 14h8\" stroke=\"#12303d\" stroke-width=\"2\"/>","pump":"<rect x=\"6\" y=\"38\" width=\"36\" height=\"6\" fill=\"#8a5a2b\"/><rect x=\"18\" y=\"12\" width=\"12\" height=\"26\" fill=\"#6b7a85\"/><path d=\"M30 16h8v6\" stroke=\"#6b7a85\" stroke-width=\"5\" fill=\"none\"/><ellipse cx=\"38\" cy=\"30\" rx=\"3\" ry=\"4.5\" fill=\"#3b8fc4\"/><rect x=\"14\" y=\"6\" width=\"20\" height=\"7\" rx=\"2\" fill=\"#55626b\"/>","sink":"<rect x=\"2\" y=\"28\" width=\"44\" height=\"16\" fill=\"#8a5a2b\"/><g transform=\"rotate(8 18 28)\"><path d=\"M6 28L18 16l12 12z\" fill=\"#b5533c\"/><rect x=\"9\" y=\"28\" width=\"18\" height=\"2\" fill=\"#f0e2c8\"/></g><path d=\"M40 6v16M34 16l6 6 6-6\" stroke=\"#d6452f\" stroke-width=\"3\" fill=\"none\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/><path d=\"M2 34l8 3 6-4 8 5\" stroke=\"#5a3a1c\" stroke-width=\"2\" fill=\"none\"/>","tide":"<path d=\"M4 26L20 12l16 14z\" fill=\"#b5533c\"/><rect x=\"8\" y=\"26\" width=\"24\" height=\"12\" fill=\"#f0e2c8\"/><path d=\"M2 36q5-5 10 0t10 0 10 0 10 0 4 0v10H2z\" fill=\"#2f80a8\"/><path d=\"M40 6q4 6 0 12\" stroke=\"#2f80a8\" stroke-width=\"3\" fill=\"none\"/>","mang":"<path d=\"M24 30V18\" stroke=\"#5a3a1c\" stroke-width=\"4\"/><circle cx=\"24\" cy=\"14\" r=\"11\" fill=\"#2f9e44\"/><circle cx=\"14\" cy=\"20\" r=\"7\" fill=\"#3dae52\"/><circle cx=\"34\" cy=\"20\" r=\"7\" fill=\"#3dae52\"/><path d=\"M24 30l-10 12M24 30l-3 12M24 30l3 12M24 30l10 12\" stroke=\"#5a3a1c\" stroke-width=\"2.5\" fill=\"none\"/><path d=\"M2 43q5-3 10 0t10 0 10 0 10 0\" stroke=\"#2f80a8\" stroke-width=\"3\" fill=\"none\"/>","pipe":"<path d=\"M5 20h26v16\" stroke=\"#6b7a85\" stroke-width=\"7\" fill=\"none\" stroke-linejoin=\"round\"/><rect x=\"26\" y=\"36\" width=\"12\" height=\"7\" rx=\"2\" fill=\"#55626b\"/><rect x=\"2\" y=\"13\" width=\"7\" height=\"14\" fill=\"#55626b\"/><ellipse cx=\"32\" cy=\"46\" rx=\"2.5\" ry=\"2\" fill=\"#3b8fc4\"/>","raise":"<path d=\"M6 18L24 4l18 14z\" fill=\"#b5533c\"/><rect x=\"10\" y=\"18\" width=\"28\" height=\"12\" fill=\"#f0e2c8\"/><path d=\"M12 30v14M24 30v14M36 30v14\" stroke=\"#5a3a1c\" stroke-width=\"3\"/><path d=\"M2 41q5-3 10 0t10 0 10 0 10 0 6 0\" stroke=\"#3b8fc4\" stroke-width=\"3\" fill=\"none\"/>","info":"<rect x=\"12\" y=\"3\" width=\"24\" height=\"42\" rx=\"5\" fill=\"#12303d\"/><rect x=\"15\" y=\"9\" width=\"18\" height=\"28\" fill=\"#cfe9f2\"/><circle cx=\"21\" cy=\"17\" r=\"4\" fill=\"#f2c94c\"/><ellipse cx=\"27\" cy=\"22\" rx=\"7\" ry=\"4\" fill=\"#fff\"/><path d=\"M19 29v5M24 29v5M29 29v5\" stroke=\"#3b8fc4\" stroke-width=\"2\"/>","cut":"<rect x=\"6\" y=\"22\" width=\"14\" height=\"22\" fill=\"#6b7a85\"/><circle cx=\"12\" cy=\"14\" r=\"4\" fill=\"#b4bdc3\"/><path d=\"M24 42c0-14 6-22 20-24 0 14-6 22-20 24z\" fill=\"#2f9e44\"/><path d=\"M24 42c4-8 8-12 14-16\" stroke=\"#e8f5ec\" stroke-width=\"2\" fill=\"none\"/>","climate":"<circle cx=\"24\" cy=\"24\" r=\"18\" fill=\"#3b8fc4\"/><path d=\"M12 18q6-8 14-4t-2 10-12 4zM28 30q8-2 10 4\" fill=\"#2f9e44\"/><ellipse cx=\"24\" cy=\"24\" rx=\"8\" ry=\"18\" fill=\"none\" stroke=\"#fff\" stroke-width=\"1.5\" opacity=\".6\"/>","ozone":"<circle cx=\"24\" cy=\"24\" r=\"17\" fill=\"none\" stroke=\"#7aa6d6\" stroke-width=\"6\" stroke-dasharray=\"5 3\"/><circle cx=\"24\" cy=\"24\" r=\"9\" fill=\"#e6f0f8\"/><text x=\"24\" y=\"28\" font-size=\"11\" font-weight=\"700\" fill=\"#4b78a8\" text-anchor=\"middle\" font-family=\"sans-serif\">O₃</text>"};
  /* ---- Story skeleton: scene, card positions [desktop %, phone %], links [from, to, confidence, required, myth, source] ---- */
  const SK = {"chapters":[{"scene":"dry","asp":[0.62,1.25],"talk":["siti","rafi","lurah"],"cards":[["el",[20,40],[28,46]],["late",[52,18],[68,24]],["plant",[80,80],[66,82]],["climate",[18,16],[24,10]]],"links":[["el","late","nat",1,0,"WFP and UN OCHA reports on the 2015 El Niño"],["late","plant","est",1,0,"Local farming practice"],["climate","late","myth",0,1,""]],"twist":0},{"scene":"storm","asp":[0.62,1.5],"talk":["siti","lurah","rafi"],"cards":[["ghg0",[11,64],[20,74]],["ghg",[28,14],[26,12]],["warm",[50,10],[74,14]],["moist",[74,18],[76,32]],["heavy",[58,42],[52,50]],["flood",[80,80],[62,88]],["ozone",[11,32],[82,66]]],"links":[["ghg0","ghg","est",1,0,"IPCC AR6 WG1, Summary for Policymakers"],["ghg","warm","est",1,0,"IPCC AR6 WG1, Summary for Policymakers"],["warm","moist","est",1,0,"IPCC AR6 WG1, Chapter 11 (FAQ)"],["moist","heavy","loc",1,0,"IPCC AR6 WG1, Chapters 11 and 12"],["heavy","flood","loc",1,0,"General hydrology"],["ozone","warm","myth",0,1,""],["ozone","heavy","myth",0,1,""]],"twist":0},{"scene":"tide","asp":[0.62,1.5],"talk":["rafi","siti","lurah"],"cards":[["warm",[14,12],[25,9]],["ice",[36,28],[72,20]],["sea",[58,34],[30,34]],["tide",[78,66],[72,54]],["sink",[48,82],[30,68]],["pump",[18,82],[70,86]]],"links":[["warm","ice","est",1,0,"IPCC AR6 WG1, Chapter 9"],["ice","sea","est",1,0,"IPCC AR6 WG1, Summary for Policymakers"],["sea","tide","est",1,0,"IPCC AR6 WG1, Chapter 9"],["pump","sink","lc",1,0,"Demak subsidence studies, e.g. mdpi.com/2076-3263/15/12/455 (to confirm)"],["sink","tide","lc",1,0,"Demak subsidence studies, e.g. mdpi.com/2076-3263/15/12/455 (to confirm)"],["sea","sink","myth",0,1,""]],"twist":1},{"scene":"calm","asp":[0.66,1.95],"talk":["lurah","siti"],"cards":[["cut",[12,16],[24,10]],["ghg",[34,12],[76,10]],["pipe",[13,84],[24,30]],["sink",[35,84],[76,30]],["mang",[44,50],[24,50]],["tide",[70,52],[76,50]],["raise",[60,84],[24,70]],["flood",[86,72],[76,70]],["info",[76,18],[24,90]],["plant",[90,38],[76,90]]],"links":[["cut","ghg","ch",1,0,"IPCC AR6 WG3"],["pipe","sink","ch",1,0,"Demak subsidence studies, e.g. mdpi.com/2076-3263/15/12/455 (to confirm)"],["mang","tide","ch",1,0,"TU Delft theses on Demak permeable structures"],["raise","flood","ch",1,0,"General practice"],["raise","tide","ch",0,0,"General practice"],["info","plant","ch",1,0,"BMKG seasonal information"]],"twist":0}],"kinds":{"el":"nat","late":"impact","plant":"impact","ghg0":"human","ghg":"climate","warm":"climate","moist":"climate","heavy":"climate","flood":"impact","ice":"climate","sea":"climate","pump":"local","sink":"local","tide":"impact","mang":"choice","pipe":"choice","raise":"choice","info":"choice","cut":"choice","climate":"decoy","ozone":"decoy"},"speakers":{"siti":["Bu Siti","#b5533c"],"rafi":["Rafi","#1d5fa8"],"lurah":["Pak Lurah","#7a4fa3"]}};
  const COL = { est: "#2f9e62", loc: "#d9962b", lc: "#9a6fc4", ch: "#4a8fdc", nat: "#8aa0ad" };
  const BASE = "https://klimatikal.com/" + lang + "/fun/rain-chain/";

  const CH = SK.chapters.map(function (s, i) {
    const t = TX.chapters[i];
    return {
      scene: s.scene, asp: s.asp, cards: s.cards, title: t.title, moral: t.moral, twist: t.twist,
      talk: s.talk.map(function (who, j) { return [who, t.talk[j]]; }),
      links: s.links.map(function (l, j) { return { f: l[0], t: l[1], c: l[2], req: !!l[3], myth: !!l[4], src: l[5], text: t.links[j] }; })
    };
  });
  const NCH = CH.length;
  const $ = function (s) { return root.querySelector(s); };
  const icon = function (id) { return '<svg viewBox="0 0 48 48" aria-hidden="true">' + ICON[id] + "</svg>"; };
  const esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  const card = function (id) { return TX.cards[id]; };

  let ci = 0, built = [], busted = [], allBuilt = [], allMyths = [], misses = 0, selId = null, lastBuilt = null, picks = [], voted = false;
  function reset() { built = []; built.chap = -1; busted = []; allBuilt = []; allMyths = []; picks = []; voted = false; }

  function render() {
    if (ci < NCH) return chapter();
    if (ci === NCH) return vote();
    summary();
  }
  document.getElementById("rc-start").addEventListener("click", function () {
    intro.hidden = true; root.hidden = false; ci = 0; reset(); render(); root.scrollIntoView({ block: "start" });
  });

  /* ---- Scene art, drawn in code so it fits any screen ---- */
  function rng(seed) { let s = seed; return function () { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
  function house(x, y, u, wall, roof) {
    return '<g transform="translate(' + x + " " + y + ") scale(" + u + ')"><rect x="-22" y="-26" width="44" height="26" fill="' + (wall || "#f0e2c8") + '"/><path d="M-28 -26L0 -48L28 -26z" fill="' + (roof || "#b5533c") + '"/><rect x="-5" y="-17" width="10" height="17" fill="#8a5a2b"/><rect x="11" y="-20" width="8" height="8" fill="#9fd3e8"/></g>';
  }
  function palm(x, y, u) {
    return '<g transform="translate(' + x + " " + y + ") scale(" + u + ')"><path d="M0 0Q4 -22 -2 -44" stroke="#7a5230" stroke-width="5" fill="none"/><g fill="#2f9e44"><ellipse cx="-14" cy="-46" rx="14" ry="4.5" transform="rotate(-25 -14 -46)"/><ellipse cx="12" cy="-48" rx="14" ry="4.5" transform="rotate(20 12 -48)"/><ellipse cx="-4" cy="-54" rx="11" ry="4" transform="rotate(-85 -4 -54)"/><ellipse cx="-2" cy="-44" rx="13" ry="4.5"/></g></g>';
  }
  function mangrove(x, y, u) {
    return '<g transform="translate(' + x + " " + y + ") scale(" + u + ')"><path d="M0 0L-10 12M0 0L-3 12M0 0L4 12M0 0L11 12" stroke="#5a3a1c" stroke-width="2.4" fill="none"/><circle cx="0" cy="-8" r="11" fill="#2b8a3e"/><circle cx="-9" cy="-3" r="7" fill="#37a24d"/><circle cx="9" cy="-3" r="7" fill="#37a24d"/></g>';
  }
  function cloud(x, y, u, c) {
    return '<g transform="translate(' + x + " " + y + ") scale(" + u + ')" fill="' + c + '"><ellipse cx="0" cy="0" rx="34" ry="13"/><ellipse cx="-16" cy="-8" rx="18" ry="13"/><ellipse cx="12" cy="-11" rx="21" ry="15"/></g>';
  }
  function waves(w, y0, y1, col, gap) {
    let o = ""; const R = rng(7);
    for (let y = y0; y < y1; y += gap) for (let x = -10; x < w + 20; x += 26 + R() * 18) o += '<path d="M' + x + " " + y + 'q6-5 12 0" stroke="' + col + '" stroke-width="1.6" fill="none" opacity=".8"/>';
    return o;
  }
  function drawScene(w, h, st) {
    const u = Math.min(h / 430, w / 700), R = rng(11); let o = "";
    const SKY = { dry: ["#f4c06a", "#fce9c2"], storm: ["#3c4a5b", "#8999ab"], tide: ["#9fd2e6", "#e9f5f6"], calm: ["#bde2f0", "#f5faf7"] }[st];
    const seaTop = h * (st === "tide" ? 0.285 : 0.31), seaBot = h * 0.5, landTop = h * 0.64;
    o += '<defs><linearGradient id="rcsk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + SKY[0] + '"/><stop offset="1" stop-color="' + SKY[1] + '"/></linearGradient><linearGradient id="rcse" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + (st === "storm" ? "#4f6b7c" : "#4a9ab4") + '"/><stop offset="1" stop-color="' + (st === "storm" ? "#3a5565" : "#2f7f9c") + '"/></linearGradient></defs>';
    o += '<rect width="' + w + '" height="' + h + '" fill="url(#rcsk)"/>';
    if (st === "dry") o += '<circle cx="' + w * 0.84 + '" cy="' + h * 0.13 + '" r="' + 70 * u + '" fill="#ffd27a" opacity=".45"/><circle cx="' + w * 0.84 + '" cy="' + h * 0.13 + '" r="' + 40 * u + '" fill="#f2994a"/>';
    if (st === "calm" || st === "tide") o += '<circle cx="' + w * 0.86 + '" cy="' + h * 0.1 + '" r="' + 26 * u + '" fill="#fff1b8"/>';
    if (st === "storm") {
      for (let i = 0; i < 7; i++) o += cloud(w * (0.08 + i * 0.15), h * (0.06 + R() * 0.1), u * 1.6, "#4d5b6b");
      for (let i = 0; i < 4; i++) o += cloud(w * (0.15 + i * 0.25), h * (0.2 + R() * 0.05), u * 1.3, "#5d6c7c");
    }
    if (st === "tide" || st === "calm") {
      o += cloud(w * 0.2, h * 0.11, u * 1.2, "#fff") + cloud(w * 0.62, h * 0.18, u, "#fff");
      if (st === "calm") o += cloud(w * 0.42, h * 0.06, u * 0.8, "#fff");
    }
    o += '<rect y="' + seaTop + '" width="' + w + '" height="' + (seaBot - seaTop + 4) + '" fill="url(#rcse)"/>' + waves(w, seaTop + 10, seaBot - 6, "#cfe9f2", 15 * u + 6);
    const sm = st === "storm" ? "#566" : "#c9d1d6";
    o += '<g transform="translate(' + w * 0.02 + " " + (seaBot - 4 * u) + ") scale(" + u * 0.9 + ')"><rect x="0" y="-26" width="44" height="26" fill="#7a8791"/><rect x="6" y="-50" width="7" height="26" fill="#66737d"/><rect x="22" y="-42" width="7" height="18" fill="#66737d"/><ellipse cx="12" cy="-58" rx="9" ry="5" fill="' + sm + '" opacity=".85"/><ellipse cx="24" cy="-66" rx="12" ry="6" fill="' + sm + '" opacity=".7"/></g>';
    o += '<g transform="translate(' + w * 0.66 + " " + (seaTop + (seaBot - seaTop) * 0.55) + ") scale(" + u + ')"><path d="M-24 0L24 0L16 9L-16 9z" fill="#8a5a2b"/><path d="M0 0V-26L14 -4z" fill="#fff"/></g>';
    o += '<rect y="' + seaBot + '" width="' + w + '" height="' + (landTop - seaBot + 2) + '" fill="' + (st === "dry" ? "#e6cd96" : "#e2d3a3") + '"/>';
    const pondY = seaBot + (landTop - seaBot) * 0.35, pondH = (landTop - seaBot) * 0.5;
    for (let i = 0; i < 3; i++) o += '<rect x="' + w * (0.52 + i * 0.15) + '" y="' + pondY + '" width="' + w * 0.12 + '" height="' + pondH + '" rx="3" fill="' + (st === "dry" ? "#6aa2a8" : "#5fb0c0") + '" stroke="#a9885a" stroke-width="3"/>';
    const nm = st === "calm" ? 10 : 6;
    for (let i = 0; i < nm; i++) o += mangrove(w * (0.05 + i * (0.42 / nm)), seaBot + (landTop - seaBot) * 0.55, u * (st === "calm" ? 1.25 : 0.95));
    const grass = { dry: "#d9bf7e", storm: "#7aa862", tide: "#95c47a", calm: "#9fd07f" }[st];
    o += '<rect y="' + landTop + '" width="' + w + '" height="' + (h - landTop) + '" fill="' + grass + '"/>';
    if (st === "dry") {
      for (let i = 0; i < 28; i++) { const x = R() * w, y = landTop + 10 + R() * (h - landTop - 14); o += '<path d="M' + x + " " + y + "l" + 6 * u + " " + 4 * u + "l" + -3 * u + " " + 7 * u + "l" + 7 * u + " " + 4 * u + '" stroke="#a9884f" stroke-width="1.6" fill="none"/>'; }
      for (let i = 0; i < 10; i++) { const x = w * (0.55 + R() * 0.4), y = landTop + (h - landTop) * (0.25 + R() * 0.55); o += '<path d="M' + x + " " + y + "q3-10 0-14M" + (x + 5) + " " + y + 'q4-8 1-12" stroke="#c8b26a" stroke-width="2" fill="none"/>'; }
    } else {
      const rows = Math.round((h - landTop) / (11 * u + 3));
      for (let r = 0; r < rows; r++) { const y = landTop + 12 + r * (11 * u + 3); for (let x = w * 0.45; x < w - 4; x += 9 * u + 4) o += '<path d="M' + x + " " + y + "l-2 -" + 7 * u + "M" + x + " " + y + "l2 -" + 8 * u + '" stroke="' + (st === "storm" ? "#4f8a3d" : "#3f9d3a") + '" stroke-width="2" fill="none"/>'; }
    }
    const hx = w * 0.1, hy = landTop + (h - landTop) * 0.55;
    o += palm(w * 0.04, hy + 10 * u, u * 1.15) + house(hx + 8 * u, hy + 6 * u, u * 1.15) + house(hx + 68 * u, hy + 20 * u, u, "#e9d6b0", "#a8472f") + palm(hx + 110 * u, hy + 14 * u, u);
    o += '<rect y="' + (h - 22 * u - 6) + '" width="' + w + '" height="' + 18 * u + '" fill="' + (st === "dry" ? "#c9a46a" : "#b9a58a") + '" opacity=".95"/><path d="M0 ' + (h - 13 * u - 6) + "H" + w + '" stroke="#fff" stroke-width="2" stroke-dasharray="' + 14 * u + " " + 12 * u + '" opacity=".7"/>';
    if (st === "calm") o += house(w * 0.62, hy + 4 * u, u * 1.05) + '<path d="M' + (w * 0.62 - 26 * u) + " " + (hy + 4 * u) + "v" + 10 * u + "M" + (w * 0.62 + 26 * u) + " " + (hy + 4 * u) + "v" + 10 * u + '" stroke="#5a3a1c" stroke-width="3"/>';
    if (st === "storm") {
      o += '<rect y="' + (landTop + (h - landTop) * 0.35) + '" width="' + w + '" height="' + (h - landTop) * 0.65 + '" fill="#8aa6b3" opacity=".55"/>' + waves(w, landTop + (h - landTop) * 0.4, h - 4, "#e7f2f6", 17 * u + 6);
      for (let i = 0; i < 90; i++) { const x = R() * w, y = R() * h * 0.9; o += '<path d="M' + x + " " + y + "l" + -5 * u + " " + 14 * u + '" stroke="#d9e8f0" stroke-width="1.4" opacity=".55"/>'; }
    }
    if (st === "tide") {
      o += '<rect y="' + h * 0.72 + '" width="' + w + '" height="' + h * 0.28 + '" fill="#4a9ab4" opacity=".55"/>' + waves(w, h * 0.74, h - 3, "#e3f3f7", 16 * u + 6);
      o += '<rect y="' + (seaBot + (landTop - seaBot) * 0.7) + '" width="' + w * 0.5 + '" height="' + ((landTop - seaBot) * 0.3 + 2) + '" fill="#4a9ab4" opacity=".5"/>';
    }
    return o;
  }

  /* ---- Chapter screen ---- */
  function chapter() {
    const ch = CH[ci]; misses = 0; selId = null; lastBuilt = null;
    if (built.chap !== ci) { built = []; built.chap = ci; busted = []; }
    const steps = CH.map(function (_, i) { return '<i class="' + (i <= ci ? "on" : "") + '"></i>'; }).join("") + "<i></i>";
    const talk = ch.talk.map(function (t) { return '<div class="rc-bub"><b style="background:' + SK.speakers[t[0]][1] + '">' + esc(SK.speakers[t[0]][0]) + "</b><span>" + esc(t[1]) + "</span></div>"; }).join("");
    const markers = Object.keys(COL).map(function (k) { return '<marker id="rcm-' + k + '" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4.2" markerHeight="4.2" orient="auto"><path d="M0 0L10 5L0 10z" fill="' + COL[k] + '"/></marker>'; }).join("");
    root.innerHTML = '<div class="rc-steps">' + steps + "</div><h2>" + esc(UI.chap) + " " + (ci + 1) + ": " + esc(ch.title) + '</h2><div class="rc-chat">' + talk + '</div><p class="rc-task">' + esc(UI.task) + "</p>" +
      '<div id="rc-scene"><svg id="rc-bg" aria-hidden="true"></svg><svg id="rc-arrows" aria-hidden="true"><defs>' + markers + '</defs><g id="rc-lines"></g><line id="rc-drag" stroke="#E6F9AF" stroke-width="3" stroke-dasharray="6 5" class="rc-hide"/></svg></div>' +
      '<div id="rc-detail"></div><div id="rc-msg" role="status" aria-live="polite"></div><div id="rc-feed"></div><div id="rc-nav"></div>';
    const sc = $("#rc-scene");
    ch.cards.forEach(function (c) {
      const id = c[0], el = document.createElement("div");
      el.className = "rc-card"; el.dataset.id = id; el.dataset.k = SK.kinds[id]; el.tabIndex = 0; el.setAttribute("role", "button");
      el.innerHTML = icon(id) + "<b>" + esc(card(id)[0]) + "</b>";
      sc.appendChild(el);
    });
    wire(sc, ch); layout(); showDetail(null);
    built.forEach(addNote); busted.forEach(addNote); checkDone(ch, true);
  }
  function layout() {
    const sc = $("#rc-scene"); if (!sc || ci >= NCH) return;
    const ch = CH[ci], w = sc.clientWidth, narrow = w < 560, h = Math.round(w * ch.asp[narrow ? 1 : 0]);
    sc.style.height = h + "px"; sc.classList.toggle("narrow", narrow);
    $("#rc-bg").setAttribute("viewBox", "0 0 " + w + " " + h); $("#rc-bg").innerHTML = drawScene(w, h, ch.scene);
    $("#rc-arrows").setAttribute("viewBox", "0 0 " + w + " " + h);
    ch.cards.forEach(function (c) {
      const e = sc.querySelector('.rc-card[data-id="' + c[0] + '"]'), p = narrow ? c[2] : c[1];
      e.style.left = p[0] + "%"; e.style.top = p[1] + "%";
    });
    redraw();
  }
  window.addEventListener("resize", layout);
  function center(el) {
    const b = $("#rc-scene").getBoundingClientRect(), r = el.getBoundingClientRect();
    return { x: r.left - b.left + r.width / 2, y: r.top - b.top + r.height / 2, w: r.width / 2 + 3, h: r.height / 2 + 3 };
  }
  function edge(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, sx = dx ? a.w / Math.abs(dx) : 1e9, sy = dy ? a.h / Math.abs(dy) : 1e9, s = Math.min(sx, sy);
    return { x: a.x + dx * s, y: a.y + dy * s };
  }
  function cardEl(id) { return root.querySelector('.rc-card[data-id="' + id + '"]'); }
  function redraw() {
    const g = $("#rc-lines"); if (!g) return; g.innerHTML = "";
    built.forEach(function (l) {
      const a = center(cardEl(l.f)), b = center(cardEl(l.t)), p = edge(a, b), q = edge(b, a);
      const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2, dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy) || 1, k = 0.14;
      const d = "M" + p.x + " " + p.y + "Q" + (mx - dy / len * len * k) + " " + (my + dx / len * len * k) + " " + q.x + " " + q.y;
      g.insertAdjacentHTML("beforeend", '<path d="' + d + '" stroke="#fff" stroke-width="8" fill="none" opacity=".9" stroke-linecap="round"/><path d="' + d + '" pathLength="1" class="' + (l === lastBuilt ? "rc-draw" : "") + '" stroke="' + COL[l.c] + '" stroke-width="4" fill="none" stroke-linecap="round" marker-end="url(#rcm-' + l.c + ')"/>');
    });
  }

  /* ---- Interaction: tap one card, then the card it causes (dragging an arrow also works) ---- */
  function wire(sc, ch) {
    let src = null, sx = 0, sy = 0, moved = false;
    sc.onpointerdown = function (e) { const c = e.target.closest(".rc-card"); if (!c) return; src = c; sx = e.clientX; sy = e.clientY; moved = false; sc.setPointerCapture(e.pointerId); };
    sc.onpointermove = function (e) {
      if (!src) return; if (Math.hypot(e.clientX - sx, e.clientY - sy) > 10) moved = true; if (!moved) return;
      const a = center(src), b = sc.getBoundingClientRect(), d = $("#rc-drag"); d.classList.remove("rc-hide");
      d.setAttribute("x1", a.x); d.setAttribute("y1", a.y); d.setAttribute("x2", e.clientX - b.left); d.setAttribute("y2", e.clientY - b.top);
      sc.querySelectorAll(".rc-card").forEach(function (c) { c.classList.remove("over"); }); const o = under(e); if (o && o !== src) o.classList.add("over");
    };
    sc.onpointerup = function (e) {
      if (!src) return; $("#rc-drag").classList.add("rc-hide"); sc.querySelectorAll(".rc-card").forEach(function (c) { c.classList.remove("over"); });
      const from = src; src = null;
      if (moved) { const o = under(e); if (o && o !== from) attempt(from.dataset.id, o.dataset.id, ch); return; }
      tap(from.dataset.id, ch);
    };
    sc.onpointercancel = function () { src = null; $("#rc-drag").classList.add("rc-hide"); };
    sc.onkeydown = function (e) { if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("rc-card")) { e.preventDefault(); tap(e.target.dataset.id, ch); } };
  }
  function under(e) { const el = document.elementFromPoint(e.clientX, e.clientY); return el && el.closest(".rc-card"); }
  function mark() { root.querySelectorAll(".rc-card").forEach(function (c) { c.classList.toggle("sel", c.dataset.id === selId); }); }
  function tap(id, ch) {
    if (selId && selId !== id) { const f = selId; selId = null; mark(); attempt(f, id, ch); return; }
    if (selId === id) { selId = null; mark(); showDetail(null); return; }
    selId = id; mark(); showDetail(id, true);
  }
  function showDetail(id, asking) {
    const d = $("#rc-detail"); if (!d) return;
    if (!id) { d.innerHTML = "<span>" + esc(UI.prompt) + "</span>"; return; }
    const c = card(id);
    d.innerHTML = icon(id) + "<div><b>" + esc(c[0]) + "</b><br>" + esc(c[1]) + "<em>" + esc(UI.real) + " " + esc(c[2]) + "</em>" + (asking ? '<em class="go">' + esc(UI.nowtap) + "</em>" : "") + "</div>";
  }
  function say(m) { $("#rc-msg").textContent = m; }
  function reach(ch, f, t) {
    const seen = { [f]: 1 }, q = [f];
    while (q.length) { const x = q.shift(); for (const l of ch.links) if (!l.myth && l.f === x && !seen[l.t]) { if (l.t === t) return true; seen[l.t] = 1; q.push(l.t); } }
    return false;
  }
  function flash(id) { const el = cardEl(id); if (!el) return; el.classList.add("shake"); setTimeout(function () { el.classList.remove("shake"); }, 400); }
  function attempt(f, t, ch) {
    showDetail(t);
    const hit = ch.links.find(function (l) { return l.f === f && l.t === t; });
    if (hit && hit.myth) { if (busted.indexOf(hit) < 0) { busted.push(hit); allMyths.push(hit); addNote(hit); } flash(f); say(UI.myth); return; }
    if (hit) {
      if (built.indexOf(hit) >= 0) return say(UI.dup);
      built.push(hit); allBuilt.push(hit); lastBuilt = hit; say(UI.ok); addNote(hit); redraw();
      cardEl(f).classList.add("done"); cardEl(t).classList.add("done"); checkDone(ch); return;
    }
    flash(f); misses++;
    say(ch.links.find(function (l) { return !l.myth && l.f === t && l.t === f; }) ? UI.wrongway : reach(ch, f, t) ? UI.skip : UI.nolink);
    if (misses >= 3) {
      const nxt = ch.links.find(function (l) { return l.req && built.indexOf(l) < 0; });
      if (nxt) { const h = cardEl(nxt.f); h.classList.add("hint"); setTimeout(function () { h.classList.remove("hint"); }, 4500); }
    }
  }
  function addNote(l) {
    const d = document.createElement("div"); d.className = "rc-note";
    d.innerHTML = '<span class="rc-chip ' + l.c + '">' + esc(UI.keys[l.c]) + "</span>" + esc(l.text) + (l.src ? '<span class="rc-src">' + esc(l.src) + "</span>" : "");
    $("#rc-feed").prepend(d);
  }
  function checkDone(ch, quiet) {
    const need = ch.links.filter(function (l) { return l.req; });
    if (!need.every(function (l) { return built.indexOf(l) >= 0; })) { $("#rc-nav").innerHTML = ""; return; }
    if (!quiet) say(UI.done + " " + ch.moral);
    const last = ci === NCH - 1;
    $("#rc-nav").innerHTML = (ch.twist ? '<div class="rc-twist"><b>' + esc(UI.twist) + ".</b> " + esc(ch.twist) + "</div>" : "") + '<button class="fz-btn primary" id="rc-next" type="button">' + esc(last ? UI.meet : UI.next) + "</button>";
    $("#rc-next").addEventListener("click", function () { ci++; render(); root.scrollIntoView({ block: "start" }); });
  }

  /* ---- Village vote and what happened next ---- */
  const VOTE_IDS = ["cut", "pipe", "mang", "raise", "info"];
  function vote() {
    if (!voted) {
      root.innerHTML = '<div class="rc-steps">' + CH.map(function () { return '<i class="on"></i>'; }).join("") + '<i class="on"></i></div><h2>' + esc(UI.voteH) + '</h2><div class="rc-chat"><div class="rc-bub"><b style="background:' + SK.speakers.lurah[1] + '">' + esc(SK.speakers.lurah[0]) + "</b><span>" + esc(UI.voteL) + "</span></div></div>" +
        '<div class="rc-votes">' + VOTE_IDS.map(function (i) { return '<button class="rc-vote' + (picks.indexOf(i) >= 0 ? " on" : "") + '" data-i="' + i + '" type="button" aria-pressed="' + (picks.indexOf(i) >= 0) + '">' + icon(i) + "<b>" + esc(card(i)[0]) + "</b><span>" + esc(card(i)[2]) + "</span></button>"; }).join("") + "</div>" +
        '<p class="rc-count"><b>' + picks.length + "/3 " + esc(UI.votes) + '</b> <button class="fz-btn primary" id="rc-dec" type="button"' + (picks.length === 3 ? "" : " disabled") + ">" + esc(UI.decide) + "</button></p>";
      root.querySelectorAll(".rc-vote").forEach(function (b) {
        b.addEventListener("click", function () { const i = b.dataset.i, k = picks.indexOf(i); if (k >= 0) picks.splice(k, 1); else if (picks.length < 3) picks.push(i); vote(); });
      });
      $("#rc-dec").addEventListener("click", function () { voted = true; vote(); root.scrollIntoView({ block: "start" }); });
      return;
    }
    const rows = VOTE_IDS.map(function (i) { const v = TX.vote[i], got = picks.indexOf(i) >= 0; return '<div class="rc-note"><span class="rc-chip ' + (got ? "est" : "loc") + '">' + esc(got ? UI.fixed : UI.open) + "</span><b>" + esc(v[0]) + ".</b> " + esc(got ? v[2] : v[1]) + "</div>"; }).join("");
    root.innerHTML = "<h2>" + esc(UI.out) + '</h2><div id="rc-feed">' + rows + "</div><p>" + esc(UI.outEnd) + '</p><button class="fz-btn primary" id="rc-fin" type="button">' + esc(UI.finish) + "</button>";
    $("#rc-fin").addEventListener("click", function () { ci = NCH + 1; render(); root.scrollIntoView({ block: "start" }); });
  }

  /* ---- Summary and share card ---- */
  function counts() { const c = { est: 0, loc: 0, lc: 0, ch: 0, nat: 0 }; allBuilt.forEach(function (l) { if (l.req) c[l.c]++; }); return c; }
  function shareText() {
    const c = counts();
    return UI.shareText.replace("{est}", c.est).replace("{loc}", c.loc).replace("{lc}", c.lc).replace("{ch}", c.ch).replace("{m}", allMyths.length).replace("{url}", BASE);
  }
  function summary() {
    const groups = { est: [], nat: [], loc: [], lc: [], ch: [] };
    allBuilt.forEach(function (l) { if (l.req) groups[l.c].push(l); });
    const rows = Object.keys(groups).filter(function (k) { return groups[k].length; }).map(function (k) {
      return '<div class="rc-note"><span class="rc-chip ' + k + '">' + esc(UI.keys[k]) + "</span><ul>" + groups[k].map(function (l) { return "<li>" + esc(card(l.f)[0]) + " → " + esc(card(l.t)[0]) + "</li>"; }).join("") + "</ul></div>";
    }).join("");
    root.innerHTML = "<h2>" + esc(UI.sum) + "</h2><p>" + esc(UI.sumLead) + '</p><div id="rc-feed">' + rows + '<div class="rc-note"><span class="rc-chip myth">' + esc(UI.keys.myth) + "</span>" + esc(UI.mythsDone) + ": " + allMyths.length + "</div></div>" +
      "<p>" + esc(UI.read) + '</p><p class="rc-links"><b>' + esc(UI.more) + ':</b><br><a href="/' + lang + '/atlas-cuaca/">' + esc(UI.atlas) + '</a> <a href="/' + lang + '/analysis/zom-central-java-aifs/">' + esc(UI.analysis) + "</a></p>" +
      '<canvas id="rc-card" width="1080" height="1080"></canvas><div class="actions"><button class="fz-btn primary" id="rc-shr" type="button">' + esc(UI.share) + '</button><button class="fz-btn" id="rc-dl" type="button">' + esc(UI.download) + '</button><button class="fz-btn" id="rc-cp" type="button">' + esc(UI.copy) + '</button><button class="fz-btn" id="rc-again" type="button">' + esc(UI.again) + '</button></div><div id="rc-msg2" class="note" role="status"></div>';
    const cv = $("#rc-card"), txt = shareText();
    drawCard(cv);
    const blob = function () { return new Promise(function (r) { cv.toBlob(r, "image/png"); }); };
    $("#rc-again").addEventListener("click", function () { ci = 0; reset(); render(); root.scrollIntoView({ block: "start" }); });
    $("#rc-dl").addEventListener("click", function () { blob().then(function (b) { const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = "rain-chain.png"; a.click(); }); });
    $("#rc-cp").addEventListener("click", function () {
      (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(function () { $("#rc-msg2").textContent = UI.copied; }, function () { $("#rc-msg2").textContent = txt; });
    });
    $("#rc-shr").addEventListener("click", function () {
      if (navigator.share) navigator.share({ title: UI.shareTitle, text: txt, url: BASE }).catch(function () {});
      else $("#rc-dl").click();
    });
  }
  function wrap(g, text, x, y, w, lh) {
    const words = text.split(" "); let line = "";
    for (const wd of words) { const t = line ? line + " " + wd : wd; if (g.measureText(t).width > w && line) { g.fillText(line, x, y); y += lh; line = wd; } else line = t; }
    g.fillText(line, x, y); return y + lh;
  }
  function drawCard(cv) {
    const S = 1080, g = cv.getContext("2d"), F = '"Space Grotesk","DM Sans",system-ui,sans-serif';
    g.fillStyle = "#0D0630"; g.fillRect(0, 0, S, S); g.fillStyle = "#E6F9AF"; g.fillRect(0, 0, S, 14);
    g.fillStyle = "#8BBEB2"; g.font = "600 30px " + F; g.fillText("KLIMATIKAL · JUST FOR FUN", 70, 100);
    g.fillStyle = "#fff"; g.font = "700 92px " + F; g.fillText(UI.shareTitle, 70, 210);
    g.fillStyle = "#EAF2EE"; g.font = "400 38px " + F;
    let y = wrap(g, UI.cardLine, 70, 290, 940, 52);
    const c = counts(), rows = [["est", c.est], ["loc", c.loc], ["lc", c.lc], ["ch", c.ch]]; y += 30;
    rows.forEach(function (r) {
      g.fillStyle = COL[r[0]]; g.beginPath(); if (g.roundRect) g.roundRect(70, y - 52, 150, 78, 18); else g.rect(70, y - 52, 150, 78); g.fill();
      g.fillStyle = "#fff"; g.font = "700 52px " + F; g.textAlign = "center"; g.fillText(String(r[1]), 145, y + 5); g.textAlign = "left";
      g.font = "500 38px " + F; g.fillText(UI.keys[r[0]], 250, y + 4); y += 108;
    });
    g.fillStyle = "#E6F9AF"; g.font = "500 34px " + F; g.fillText(UI.mythsDone + ": " + allMyths.length, 70, y + 10);
    g.fillStyle = "#9FB8B4"; g.font = "400 28px " + F; wrap(g, UI.badge, 70, S - 110, 940, 38);
    g.fillStyle = "#fff"; g.font = "600 30px " + F; g.textAlign = "right"; g.fillText("klimatikal.com", S - 70, S - 48); g.textAlign = "left";
  }
})();
