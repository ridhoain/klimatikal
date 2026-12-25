/* /product/ : forecast skill map. Regions tested by published verification studies, and their findings.
   Data: atlas.json (cases/publish_skill_atlas.py). No libraries (CSP: script-src 'self').
   No score is computed or drawn: colour shows the type of region only. */
(function () {
  "use strict";
  var LANG = document.documentElement.lang === "en" ? "en" : "id";
  var BASE = "/product/skill-map/";
  var NS = "http://www.w3.org/2000/svg";
  var T = {
    id: {
      err: "Data peta tidak dapat dimuat.", place: "Tempat", here: "Temuan yang mencakup tempat ini, dari wilayah terkecil",
      none: "Tidak ada temuan untuk skala waktu ini di tempat ini.", approx: "batas perkiraan", ctx: "latar, bukan keandalan regional",
      vs: "dibandingkan dengan", ts: "Skala waktu", lead: "Lead", variable: "Variabel", metric: "Ukuran", value: "Nilai",
      period: "Periode", reference: "Data pembanding", result: "Hasil menurut penulis", notes: "Catatan pembaca",
      unchk: "Belum diperiksa oleh orang", readFrom: "Dibaca dari", chooseReg: "— pilih wilayah —",
      nFind: function (n) { return n + " temuan"; },
      counts: function (c) { return c.findings + " temuan dari " + c.studies + " studi pada " + c.regions_used + " wilayah. " + c.full_text + " dibaca melampaui abstrak (oleh agen AI); " + c.checked_by_person + " sudah diperiksa oleh orang."; },
      enOnly: "Teks temuan dalam bahasa Inggris.", trNote: "Teks temuan diterjemahkan dari bahasa Inggris oleh AI dan belum diperiksa oleh orang; makalah aslinya yang berlaku.", view: "Tampilan", viewAll: "Seluruh area", viewId: "Indonesia",
      tropics: "Tropis", global: "Global atau ekstratropis",
      cols: ["ID", "Wilayah", "Produk", "Skala waktu", "Temuan", "Studi", "Jenis", "Dibaca dari"],
      mapAria: "Peta wilayah yang diuji oleh studi verifikasi prakiraan hujan",
      tsName: { "short-range": "jangka pendek", "short- to medium-range": "jangka pendek sampai menengah", "medium-range": "jangka menengah", "subseasonal": "submusiman", "seasonal": "musiman", "short-range to seasonal": "jangka pendek sampai musiman" },
      status: { "peer-reviewed": "jurnal bertelaah", "conference": "makalah konferensi", "preprint": "pracetak, belum ditelaah", "conference slides": "slide konferensi", "agency report": "laporan lembaga", "thesis": "skripsi atau tesis" },
      read: { "full text": "teks lengkap", "abstract": "abstrak saja", "slides (full text)": "slide (seluruhnya)", "newsletter page (full)": "halaman buletin (seluruhnya)" }
    },
    en: {
      err: "Could not load the map data.", place: "Place", here: "Findings that cover this place, smallest region first",
      none: "No findings for this timescale at this place.", approx: "approximate boundary", ctx: "background, not regional skill",
      vs: "compared with", ts: "Timescale", lead: "Lead", variable: "Variable", metric: "Measure", value: "Value",
      period: "Period", reference: "Reference data", result: "Result as the authors state it", notes: "Reader's notes",
      unchk: "Not checked by a person", readFrom: "Read from", chooseReg: "— choose a region —",
      nFind: function (n) { return n + (n === 1 ? " finding" : " findings"); },
      counts: function (c) { return c.findings + " findings from " + c.studies + " studies over " + c.regions_used + " regions. " + c.full_text + " read beyond the abstract (by an AI agent); " + c.checked_by_person + " checked by a person."; },
      enOnly: "", trNote: "", view: "View", viewAll: "Whole area", viewId: "Indonesia",
      tropics: "Tropics", global: "Global or extratropical",
      cols: ["ID", "Region", "Product", "Timescale", "Finding", "Study", "Type", "Read from"],
      mapAria: "Map of regions tested by rainfall forecast verification studies",
      tsName: {}, status: {}, read: {}
    }
  }[LANG];
  var tr = function (dict, k) { return dict[k] || k; };
  // Indonesian text of a finding field or region, falling back to English when the data has none.
  function tx(f, k) { return LANG === "id" && f.id && f.id[k] ? f.id[k] : f[k]; }
  function lab(r) { return LANG === "id" && r.label_id ? r.label_id : r.label; }
  function def(r) { return LANG === "id" && r.definition_id ? r.definition_id : r.definition; }

  /* ---------- small DOM helpers ---------- */
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) { if (k === "text") e.textContent = attrs[k]; else e.setAttribute(k, attrs[k]); }
    (kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function sv(tag, attrs) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }

  /* ---------- geometry ---------- */
  var D, X0, Y1, K = 1000 / 110;   // set from bbox
  function px(lon) { return ((lon - X0) * K).toFixed(1); }
  function py(lat) { return ((Y1 - lat) * K).toFixed(1); }
  function ringPath(ring) {
    var s = "";
    for (var i = 0; i < ring.length; i++) s += (i ? "L" : "M") + px(ring[i][0]) + " " + py(ring[i][1]);
    return s + "Z";
  }
  function ringArea(ring) {
    var a = 0;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
    return Math.abs(a / 2);
  }
  function inRing(x, y, ring) {
    var c = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  function inShape(x, y, shape) {
    for (var p = 0; p < shape.length; p++) {
      if (!inRing(x, y, shape[p][0])) continue;
      var hole = false;
      for (var h = 1; h < shape[p].length; h++) if (inRing(x, y, shape[p][h])) { hole = true; break; }
      if (!hole) return true;
    }
    return false;
  }

  /* ---------- state ---------- */
  var ts = "all", svg, gReg, marker, selected = null, lastPoint = null;
  var VIEWS = { all: null, id: [92, 9, 144, -13] };      // lon0, lat1, lon1, lat0

  function visible(f) { return ts === "all" || f.groups.indexOf(ts) >= 0; }
  function findingsOf(rid) { return D.findings.filter(function (f) { return f.regions.indexOf(rid) >= 0 && visible(f); }); }

  /* ---------- cards ---------- */
  function card(f) {
    var dl = el("dl");
    [[T.ts, tr(T.tsName, f.timescale)], [T.lead, tx(f, "lead")], [T.variable, tx(f, "variable")], [T.metric, tx(f, "metric")],
     [T.value, tx(f, "value")], [T.period, tx(f, "period")], [T.reference, tx(f, "reference")], [T.result, tx(f, "result")]].forEach(function (r) {
      if (!r[1]) return;
      dl.appendChild(el("dt", { text: r[0] })); dl.appendChild(el("dd", { text: r[1] }));
    });
    var head = el("p", { "class": "prod" }, [el("b", { text: tx(f, "product") })]);
    if (f.comparator) head.appendChild(el("span", { "class": "vs", text: " " + T.vs + " " + tx(f, "comparator") }));
    var cite = el("p", { "class": "study" }, [f.authors + " (" + f.year + "). " + f.title + ". " + f.venue + ". "]);
    if (f.doi) {
      var href = /^https?:/.test(f.doi) ? f.doi : "https://doi.org/" + f.doi;
      cite.appendChild(el("a", { href: href, rel: "noopener", target: "_blank", text: f.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//, "") }));
    }
    var tags = el("p", { "class": "tags" }, [
      el("span", { "class": "tag st-" + f.status.replace(/\W+/g, "-"), text: tr(T.status, f.status) }),
      el("span", { "class": "tag", text: T.readFrom + ": " + tr(T.read, f.read_from) }),
      f.checked === "yes" ? null : el("span", { "class": "tag unchk", text: T.unchk }),
      el("span", { "class": "tag id", text: f.finding_id })
    ]);
    var kids = [head, el("p", { "class": "find", text: tx(f, "finding") }), dl, cite, tags];
    if (f.notes) kids.push(el("details", null, [el("summary", { text: T.notes }), el("p", { text: tx(f, "notes") })]));
    return el("article", { "class": "fcard" }, kids);
  }

  function regionHead(rid, n, ctx) {
    var r = D.regions[rid];
    var h = el("h3", null, [lab(r) + " "]);
    h.appendChild(el("span", { "class": "n", text: T.nFind(n) }));
    if (r.approximate) h.appendChild(el("span", { "class": "tag approx", text: T.approx }));
    if (ctx) h.appendChild(el("span", { "class": "tag ctx", text: T.ctx }));
    return h;
  }

  /* ---------- panel ---------- */
  var panel, hasId = false;
  function setPanel(kids) {
    panel.textContent = "";
    if (T.enOnly && !hasId) kids.unshift(el("p", { "class": "note", text: T.enOnly }));
    else if (T.trNote && hasId) kids.unshift(el("p", { "class": "note", text: T.trNote }));
    kids.forEach(function (k) { panel.appendChild(k); });
    panel.scrollTop = 0;
  }

  function revealPanel() {        // bring the top of the findings into view only if it is below the screen
    var r = panel.getBoundingClientRect();
    if (r.top > window.innerHeight - 120) panel.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function contextIds(lat) {
    var ids = [];
    if (Math.abs(lat) <= 20 && D.regions.TROP) ids.push("TROP");
    if (D.regions.GLOBAL) ids.push("GLOBAL");
    return ids;
  }

  function showPlace(lon, lat) {
    lastPoint = [lon, lat]; selected = null; syncSelect();
    var hits = Object.keys(D.regions).filter(function (rid) {
      var r = D.regions[rid];
      return r.shape.length && inShape(lon, lat, r.shape);
    }).sort(function (a, b) { return D.regions[a].area - D.regions[b].area; });
    hits = hits.concat(contextIds(lat));
    var shown = {}, kids = [el("p", { "class": "where" }, [el("b", { text: T.place + " " }),
      Math.abs(lat).toFixed(1) + "°" + (lat < 0 ? (LANG === "id" ? "LS" : "S") : (LANG === "id" ? "LU" : "N")) + ", " + lon.toFixed(1) + "°" + (LANG === "id" ? "BT" : "E")]),
      el("p", { "class": "note", text: T.here })];
    var any = false;
    hits.forEach(function (rid) {
      var fs = findingsOf(rid).filter(function (f) { return !shown[f.finding_id]; });
      if (!fs.length) return;
      any = true;
      fs.forEach(function (f) { shown[f.finding_id] = 1; });
      var ctx = rid === "TROP" || rid === "GLOBAL" || D.regions[rid].kind === "band" && !D.regions[rid].shape.length;
      kids.push(el("section", { "class": "rgroup" + (ctx ? " ctxg" : "") }, [regionHead(rid, fs.length, ctx)].concat(fs.map(card))));
    });
    if (!any) kids.push(el("p", { text: T.none }));
    setPanel(kids);
    highlight(hits);
    revealPanel();
    marker.setAttribute("transform", "translate(" + px(lon) + " " + py(lat) + ")");
    marker.style.display = "";
  }

  function showRegion(rid) {
    selected = rid; lastPoint = null; syncSelect();
    var r = D.regions[rid], fs = findingsOf(rid);
    var kids = [regionHead(rid, fs.length, rid === "TROP" || rid === "GLOBAL")];
    if (r.definition) kids.push(el("p", { "class": "note", text: def(r) }));   // regions.csv notes are working notes, not shown
    kids = kids.concat(fs.length ? fs.map(card) : [el("p", { text: T.none })]);
    setPanel(kids);
    highlight([rid]);
    marker.style.display = "none";
  }

  /* ---------- map ---------- */
  function highlight(ids) {
    var set = {};
    ids.forEach(function (i) { set[i] = 1; });
    Array.prototype.forEach.call(gReg.children, function (p) {
      p.classList.toggle("sel", !!set[p.getAttribute("data-rid")]);
    });
  }

  function refilter() {
    Array.prototype.forEach.call(gReg.children, function (p) {
      p.classList.toggle("off", findingsOf(p.getAttribute("data-rid")).length === 0);
    });
    if (selected) showRegion(selected); else if (lastPoint) showPlace(lastPoint[0], lastPoint[1]);
    fillSelect();
  }

  function setView(v) {
    var w = 1000, h = (Y1 - D.bbox[1]) * K, vb = [0, 0, w, h];
    if (VIEWS[v]) {
      var b = VIEWS[v];
      vb = [(b[0] - X0) * K, (Y1 - b[1]) * K, (b[2] - b[0]) * K, (b[1] - b[3]) * K];
    }
    svg.setAttribute("viewBox", vb.map(function (x) { return x.toFixed(1); }).join(" "));
    svg.parentNode.style.aspectRatio = (vb[2] / vb[3]).toFixed(3);
    svg.style.setProperty("--sw", (vb[2] / 1000).toFixed(3));
  }

  function toLonLat(evt) {
    var pt = svg.createSVGPoint();
    pt.x = evt.clientX; pt.y = evt.clientY;
    var p = pt.matrixTransform(svg.getScreenCTM().inverse());
    return [X0 + p.x / K, Y1 - p.y / K];
  }

  function drawMap(box) {
    X0 = D.bbox[0]; Y1 = D.bbox[3]; K = 1000 / (D.bbox[2] - D.bbox[0]);
    svg = sv("svg", { role: "img", "aria-label": T.mapAria, preserveAspectRatio: "xMidYMid meet" });
    svg.appendChild(sv("rect", { x: -5000, y: -5000, width: 20000, height: 20000, "class": "sea" }));
    var land = sv("path", { "class": "land", d: D.land.map(ringPath).join("") });
    svg.appendChild(land);
    // grid every 10 degrees
    var grid = "";
    for (var lo = Math.ceil(X0 / 10) * 10; lo <= D.bbox[2]; lo += 10) grid += "M" + px(lo) + " " + py(D.bbox[3]) + "V" + py(D.bbox[1]);
    for (var la = Math.ceil(D.bbox[1] / 10) * 10; la <= D.bbox[3]; la += 10) grid += "M" + px(X0) + " " + py(la) + "H" + px(D.bbox[2]);
    svg.appendChild(sv("path", { "class": "grid", d: grid }));
    gReg = sv("g", { "class": "regions" });
    Object.keys(D.regions).filter(function (rid) { return D.regions[rid].shape.length; })
      .sort(function (a, b) { return D.regions[b].area - D.regions[a].area; })
      .forEach(function (rid) {
        var r = D.regions[rid];
        var isBox = r.kind === "box" || r.kind === "band";
        var d = r.shape.map(function (poly) { return poly.map(ringPath).join(""); }).join("");
        var p = sv("path", { d: d, "data-rid": rid, "fill-rule": "evenodd",
          "class": "reg " + (isBox ? "box" : "admin") + (r.approximate ? " approx" : "") });
        gReg.appendChild(p);
      });
    svg.appendChild(gReg);
    marker = sv("g", { "class": "marker" });
    marker.appendChild(sv("circle", { r: 5 }));
    marker.style.display = "none";
    svg.appendChild(marker);
    box.textContent = "";
    box.appendChild(svg);

    var hover = document.getElementById("map-hover");
    svg.addEventListener("mousemove", function (e) {
      var ll = toLonLat(e);
      var names = Object.keys(D.regions).filter(function (rid) {
        var r = D.regions[rid];
        return r.shape.length && findingsOf(rid).length && inShape(ll[0], ll[1], r.shape);
      }).sort(function (a, b) { return D.regions[a].area - D.regions[b].area; })
        .map(function (rid) { return lab(D.regions[rid]) + " (" + findingsOf(rid).length + ")"; });
      hover.textContent = names.slice(0, 4).join(" · ") + (names.length > 4 ? " …" : "");
    });
    svg.addEventListener("mouseleave", function () { hover.textContent = ""; });
    svg.addEventListener("click", function (e) { var ll = toLonLat(e); showPlace(ll[0], ll[1]); });

    // view switch
    var vctl = el("div", { "class": "ctl views", role: "group", "aria-label": T.view }, [el("span", { "class": "ctl-lab", text: T.view })]);
    [["id", T.viewId], ["all", T.viewAll]].forEach(function (v, i) {
      var b = el("button", { type: "button", "aria-pressed": i === 0 ? "true" : "false", text: v[1] });
      b.addEventListener("click", function () {
        Array.prototype.forEach.call(vctl.querySelectorAll("button"), function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
        setView(v[0]);
      });
      vctl.appendChild(b);
    });
    box.parentNode.insertBefore(vctl, box);
    setView("id");
  }

  /* ---------- region select ---------- */
  var sel;
  function fillSelect() {
    var keep = sel.value;
    sel.textContent = "";
    sel.appendChild(el("option", { value: "", text: T.chooseReg }));
    Object.keys(D.regions).map(function (rid) { return [rid, findingsOf(rid).length]; })
      .filter(function (x) { return x[1] > 0; })
      .sort(function (a, b) { return lab(D.regions[a[0]]).localeCompare(lab(D.regions[b[0]])); })
      .forEach(function (x) { sel.appendChild(el("option", { value: x[0], text: lab(D.regions[x[0]]) + " (" + x[1] + ")" })); });
    sel.value = keep && findingsOf(keep).length ? keep : "";
  }
  function syncSelect() { if (sel) sel.value = selected || ""; }

  /* ---------- table ---------- */
  function drawTable() {
    var t = el("table");
    t.appendChild(el("thead", null, [el("tr", null, T.cols.map(function (c) { return el("th", { scope: "col", text: c }); }))]));
    var tb = el("tbody");
    D.findings.forEach(function (f) {
      tb.appendChild(el("tr", null, [
        el("td", { text: f.finding_id }),
        el("td", { text: f.regions.map(function (r) { return lab(D.regions[r]); }).join("; ") }),
        el("td", { text: tx(f, "product") }),
        el("td", { text: tr(T.tsName, f.timescale) }),
        el("td", { text: tx(f, "finding") }),
        el("td", { text: f.authors + " (" + f.year + ")" }),
        el("td", { text: tr(T.status, f.status) }),
        el("td", { text: tr(T.read, f.read_from) })
      ]));
    });
    t.appendChild(tb);
    document.getElementById("table").appendChild(t);
  }

  /* ---------- boot ---------- */
  function boot() {
    panel = document.getElementById("panel");
    sel = document.getElementById("region-select");
    var box = document.getElementById("mapbox");
    fetch(BASE + "atlas.json").then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
      D = d;
      hasId = D.findings.every(function (f) { return f.id; });
      Object.keys(D.regions).forEach(function (rid) {
        var r = D.regions[rid];
        r.area = r.shape.reduce(function (s, poly) { return s + ringArea(poly[0]); }, 0) || (rid === "TROP" ? 1e6 : 1e7);
      });
      drawMap(box);
      fillSelect();
      refilter();
      drawTable();
      document.getElementById("counts").textContent = T.counts(D.counts);
      sel.addEventListener("change", function () { if (sel.value) showRegion(sel.value); });
      Array.prototype.forEach.call(document.querySelectorAll("[data-ts]"), function (b) {
        b.addEventListener("click", function () {
          ts = b.getAttribute("data-ts");
          Array.prototype.forEach.call(document.querySelectorAll("[data-ts]"), function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
          refilter();
        });
      });
    }).catch(function () { box.textContent = T.err; });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
