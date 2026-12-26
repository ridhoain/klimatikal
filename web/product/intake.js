/* Services page scoping intake: eleven questions become a brief that the consultation form picks up.
   Nothing is sent from this page. The brief goes to /<lang>/contact-us/ through sessionStorage
   (this tab only, never the URL); contact.js fills the form with it and the visitor sends it there. */
(function () {
  var form = document.getElementById("intake");
  if (!form) return;
  var ID = document.documentElement.lang === "id";
  var KEY = "kl-brief";
  var status = document.getElementById("q-status");
  var briefEl = document.getElementById("brief-text");
  var startBox = document.getElementById("start"), startText = document.getElementById("start-text");

  // Placeholders cannot carry a language pair in the bilingual source, so they live in data attributes.
  form.querySelectorAll("[data-ph-en]").forEach(function (el) {
    el.placeholder = el.getAttribute(ID ? "data-ph-id" : "data-ph-en") || "";
  });

  // Once a sector is chosen, the examples in the free-text fields speak that sector's language:
  // [decision detail, place, threshold].
  var PH = ID ? {
    bank: ["mis. kapan mencairkan pinjaman tanam bagi petani padi", "mis. 40 lokasi pinjaman di Jawa Tengah", "mis. hujan kurang dari 100 mm pada Oktober"],
    agri: ["mis. kapan menanam padi pada musim utama", "mis. kebun kami di Lampung", "mis. dua minggu kering setelah tanam"],
    insurance: ["mis. indeks hujan mana untuk asuransi tanaman", "mis. kabupaten yang diasuransikan di Jawa Timur", "mis. hujan musiman di bawah 70% normal"],
    infra: ["mis. kapan menjadwalkan pemeliharaan jaringan", "mis. gardu induk kami di Jawa Barat", "mis. angin di atas 15 m/s"],
    drr: ["mis. kapan menyiapkan pompa dan logistik evakuasi", "mis. Kabupaten Demak", "mis. hujan lebih dari 100 mm dalam 24 jam"],
    tourism: ["mis. apakah jalur pendakian dibuka akhir pekan ini", "mis. jalur pendakian Gunung Rinjani", "mis. suhu terasa di bawah 0 °C di puncak"],
    gov: ["mis. kapan memulai pembagian air musim tanam", "mis. Provinsi Jawa Tengah", "mis. awal musim hujan lebih lambat dari biasa"],
    ngo: ["mis. kapan menggelar pelatihan kesiapsiagaan warga", "mis. desa pesisir di Demak", "mis. hujan musiman jauh di atas normal"]
  } : {
    bank: ["e.g. when to disburse planting loans to rice farmers", "e.g. 40 loan locations in Central Java", "e.g. less than 100 mm of rain in October"],
    agri: ["e.g. when to plant rice in the main season", "e.g. our estates in Lampung", "e.g. two dry weeks after planting"],
    insurance: ["e.g. which rainfall index to use for crop cover", "e.g. insured districts in East Java", "e.g. seasonal rainfall below 70% of normal"],
    infra: ["e.g. when to schedule line maintenance", "e.g. our substations in West Java", "e.g. wind above 15 m/s"],
    drr: ["e.g. when to pre-position pumps and evacuation supplies", "e.g. Demak regency", "e.g. more than 100 mm of rain in 24 hours"],
    tourism: ["e.g. whether to open a mountain route this weekend", "e.g. Mount Rinjani trails", "e.g. feels-like temperature below 0 °C at the summit"],
    gov: ["e.g. when to start the planting-season water release", "e.g. Central Java province", "e.g. rainy-season onset later than usual"],
    ngo: ["e.g. when to run community preparedness training", "e.g. coastal villages in Demak", "e.g. seasonal rainfall well above normal"]
  };
  function sectorExamples() {
    var el = form.querySelector('input[name="sector"]:checked');
    var ex = el && PH[el.value];
    ["detail", "place", "trigger"].forEach(function (name, i) {
      var f = form.elements[name];
      f.placeholder = ex ? ex[i] : f.getAttribute(ID ? "data-ph-id" : "data-ph-en") || "";
    });
  }

  // Answers survive leaving the page (to the contact form and back) in this tab's sessionStorage.
  var STATE = "kl-intake";
  function saveState() {
    var st = {};
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name) return;
      if (el.type === "radio" || el.type === "checkbox") { if (el.checked) (st[el.name] = st[el.name] || []).push(el.value); }
      else if (el.value) st[el.name] = el.value;
    });
    try { sessionStorage.setItem(STATE, JSON.stringify(st)); } catch {}
  }
  function restoreState() {
    var st = null;
    try { st = JSON.parse(sessionStorage.getItem(STATE) || "null"); } catch { return; }
    if (!st) return;
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name || !(el.name in st)) return;
      if (el.type === "radio" || el.type === "checkbox") el.checked = st[el.name].indexOf(el.value) >= 0;
      else el.value = st[el.name];
    });
  }

  // Brief line labels follow the question numbers on the page.
  var T = ID ? {
    subject: "Konsultasi prakiraan", forWord: " untuk ", inWord: " di ",
    head: "Jawaban dari halaman Layanan:",
    sector: "1. Sektor", decision: "2. Keputusan", place: "3. Lokasi dan skala", horizon: "4. Jangka waktu",
    warning: "5. Waktu persiapan yang dibutuhkan", months: "6. Bulan keputusan", vars: "7. Kondisi yang berpengaruh",
    trigger: "8. Ambang", mistake: "9. Kesalahan yang lebih merugikan", practice: "10. Yang diandalkan saat ini",
    record: "catatan prakiraan atau keputusan sebelumnya", data: "11. Data yang dapat dibagikan",
    start: "Arah awal", none: "(belum diisi)", missing: "Lengkapi dulu: ",
    need: { sector: "sektor", decision: "keputusan yang dipengaruhi cuaca", place: "lokasi", horizon: "jangka waktu",
      warning: "waktu persiapan", vars: "kondisi cuaca atau iklim", mistake: "kesalahan yang lebih merugikan",
      practice: "yang Anda andalkan saat ini" },
    nostore: "Browser Anda tidak mengizinkan penyimpanan sementara. Salin ringkasan di atas ke formulir konsultasi."
  } : {
    subject: "Forecast consultation", forWord: " for ", inWord: " in ",
    head: "Answers from the Services page:",
    sector: "1. Sector", decision: "2. Decisions", place: "3. Place and scale", horizon: "4. Planning horizon",
    warning: "5. Lead time needed", months: "6. Decision months", vars: "7. Conditions that matter",
    trigger: "8. Threshold", mistake: "9. Costlier mistake", practice: "10. Relied on today",
    record: "records of past forecasts or decisions", data: "11. Data to share",
    start: "A first direction", none: "(not answered)", missing: "Please answer first: ",
    need: { sector: "your sector", decision: "the decisions weather affects", place: "the place", horizon: "how far ahead you plan",
      warning: "the lead time you need", vars: "the weather or climate conditions", mistake: "which mistake costs more",
      practice: "what you rely on today" },
    nostore: "Your browser does not allow temporary storage. Copy the brief above into the consultation form."
  };

  // A direction, not a recommendation: the kinds of information worth exploring for these answers,
  // broad enough to compare approaches in the scoping assessment, and what that scoping would look at.
  // Our own skill scores are left to the feasibility study and the skill map, not used to narrow it.
  var DIR = ID ? {
    info: "Informasi yang layak dijajaki", explore: "Yang akan kita telaah bersama",
    obs: "Catatan pengamatan (satelit, stasiun dan reanalisis) dibandingkan dengan iklim jangka panjang, untuk melihat seberapa tidak biasa suatu kejadian atau musim.",
    days: "Prakiraan jangka pendek dan menengah sampai sekitar dua minggu, termasuk prakiraan ansambel yang memberi peluang kejadian, bukan satu angka saja.",
    weeks: "Prakiraan submusiman untuk beberapa minggu ke depan, dibaca sebagai pergeseran peluang dibanding iklim biasa pada minggu-minggu itu.",
    season: "Prakiraan musiman untuk beberapa bulan ke depan, berupa peluang musim yang lebih kering, normal atau lebih basah (atau lebih panas) dari biasanya.",
    years: "Statistik dan tren iklim historis, serta proyeksi iklim bila keputusan menjangkau puluhan tahun ke depan.",
    chain: "Jangka-jangka ini bisa dirangkai: yang lebih panjang untuk merencanakan, yang lebih pendek untuk memastikan saat waktunya mendekat.",
    far: "Lebih dari beberapa bulan ke depan, prakiraan sering hanya sedikit menambah informasi di atas catatan iklim setempat, jadi klimatologi dan tren juga akan kita lihat.",
    sources: "sumber data mana yang cocok untuk lokasi dan kondisi Anda",
    trigger: "bagaimana ambang Anda menjadi indikator atau pemberitahuan",
    indicator: "indikator mana yang paling menangkap hal yang penting bagi Anda",
    compare: "bagaimana tiap pilihan dibandingkan dengan yang Anda gunakan sekarang",
    records: "bagaimana catatan Anda sendiri dapat mempertajamnya", and: " dan "
  } : {
    info: "Information worth exploring", explore: "What we would look at together",
    obs: "Observed records (satellite, station and reanalysis data) set against the long-term climate, to show how unusual an event or season was.",
    days: "Short and medium-range forecasts up to about two weeks, including ensembles that give the chance of an event rather than a single number.",
    weeks: "Sub-seasonal outlooks for the weeks ahead, read as shifts in the odds against the usual climate for those weeks.",
    season: "Seasonal outlooks for the months ahead, given as the chance of a drier, normal or wetter (or hotter) season than usual.",
    years: "Historical climate statistics and trends, and climate projections where the decision reaches decades ahead.",
    chain: "These can work as a chain: the longer range to plan, the shorter range to confirm as the date approaches.",
    far: "Beyond a few months ahead, forecasts often add little to the local climate record, so we would also look at climatology and trends.",
    sources: "which data sources suit your place and conditions",
    trigger: "how your threshold becomes an indicator or alert",
    indicator: "which indicator best captures what matters to you",
    compare: "how each option compares with what you use today",
    records: "how your own records can tune it", and: " and "
  };
  var ORDER = ["days", "weeks", "season", "years"];
  // The notice needed and the planning horizon can point to different ranges; both are kept.
  var BY_WARNING = { lt1w: "days", w1_2: "days", w3_6: "weeks", m1_3: "season", gt3m: "season" };

  function labelOf(input) {
    var l = input.closest("label");
    if (!l) return input.value;
    // The brief carries the option's name only, not the line of context under it.
    var c = l.cloneNode(true);
    c.querySelectorAll(".oh").forEach(function (h) { h.remove(); });
    return c.textContent.replace(/\s+/g, " ").trim();
  }
  function picked(name) {
    var el = form.querySelector('input[name="' + name + '"]:checked');
    return el ? { value: el.value, text: labelOf(el) } : null;
  }
  function pickedAll(name) {
    return Array.prototype.map.call(form.querySelectorAll('input[name="' + name + '"]:checked'), labelOf);
  }
  function keys(name) {
    return Array.prototype.map.call(form.querySelectorAll('input[name="' + name + '"]:checked'), function (el) { return el.value; });
  }
  function val(name) { return (form.elements[name].value || "").trim(); }

  // Chosen months in season order: start after the longest run of unchosen months, so a
  // December to February season reads Dec, Jan, Feb, not Jan, Feb, Dec.
  function seasonOrder() {
    var els = Array.prototype.filter.call(form.querySelectorAll('input[name="months"]:checked'), function (el) { return el.value !== "all"; });
    if (els.length < 2) return els.map(labelOf);
    var nums = els.map(function (el) { return +el.value; }).sort(function (x, y) { return x - y; });
    var start = 0, gap = -1;
    nums.forEach(function (m, i) {
      var next = nums[(i + 1) % nums.length], g = (next - m + 12) % 12;
      if (g >= gap) { gap = g; start = (i + 1) % nums.length; }
    });
    var ordered = nums.slice(start).concat(nums.slice(0, start));
    return ordered.map(function (m) { return labelOf(form.querySelector('input[name="months"][value="' + m + '"]')); });
  }

  function read() {
    var a = {
      sector: pickedAll("sector"), sectorKeys: keys("sector"), sectorText: val("sectorText"),
      decision: pickedAll("decision"), detail: val("detail"),
      place: val("place"), scale: pickedAll("scale"), horizon: pickedAll("horizon"), horizonKeys: keys("horizon"),
      timing: pickedAll("timing"), timingKeys: keys("timing"),
      warning: pickedAll("warning"), warningKeys: keys("warning"), months: pickedAll("months"), vars: pickedAll("vars"), other: val("other"),
      trigger: val("trigger"), mistake: picked("mistake"), practice: pickedAll("practice"), record: picked("record"),
      data: pickedAll("data"),
      practiceKeys: keys("practice"), dataKeys: keys("data")
    };
    if (a.other) a.vars = a.vars.concat(a.other);
    a.months = seasonOrder();
    var all = form.querySelector('input[name="months"][value="all"]');
    if (all && all.checked) a.months = [labelOf(all)];
    return a;
  }

  // Returns [{k: heading, v: text}] or [] while nothing points anywhere yet.
  function startOf(a) {
    var info = [], fams = [];
    // Every horizon and lead time chosen adds its range; "past" adds observed records.
    var past = a.timingKeys.indexOf("after") >= 0;
    var ahead = !a.timingKeys.length || a.timingKeys.indexOf("before") >= 0;
    if (past) info.push(DIR.obs);
    if (ahead) {
      fams = a.horizonKeys.slice();
      a.warningKeys.forEach(function (k) { if (BY_WARNING[k]) fams.push(BY_WARNING[k]); });
      fams = ORDER.filter(function (f) { return fams.indexOf(f) >= 0; });
      fams.forEach(function (f) { info.push(DIR[f]); });
      var fwd = fams.filter(function (f) { return f !== "years"; });
      if (fwd.length > 1) info.push(DIR.chain);
      if (fams.indexOf("years") < 0 && a.warningKeys.indexOf("gt3m") >= 0) info.push(DIR.far);
    }
    if (!info.length) return [];
    var ex = [DIR.sources, a.trigger ? DIR.trigger : DIR.indicator];
    if (a.practiceKeys.some(function (k) { return k !== "none" && k !== "unsure"; })) ex.push(DIR.compare);
    if (a.dataKeys.some(function (k) { return k !== "none"; })) ex.push(DIR.records);
    var last = ex.pop(), text = ex.join(", ") + DIR.and + last + ".";
    return [{ k: DIR.info, v: info.join(" ") }, { k: DIR.explore, v: text.charAt(0).toUpperCase() + text.slice(1) }];
  }

  function join(list, sep) { return list.filter(Boolean).join(sep) || T.none; }

  function brief(a) {
    var lines = [T.head,
      T.sector + ": " + join(a.sector.concat(a.sectorText), ", "),
      T.decision + ": " + join([a.decision.join("; "), a.detail], ". "),
      T.place + ": " + join([a.place].concat(a.scale), ", "),
      T.horizon + ": " + join([a.horizon.join(", "), a.timing.join(", ")], "; "),
      T.warning + ": " + join(a.warning, ", "),
      T.months + ": " + join(a.months, ", "),
      T.vars + ": " + join(a.vars, ", "),
      T.trigger + ": " + join([a.trigger], ""),
      T.mistake + ": " + join([a.mistake && a.mistake.text], ""),
      T.practice + ": " + join(a.practice, ", ") + (a.record ? " (" + T.record + ": " + a.record.text + ")" : ""),
      T.data + ": " + join(a.data, ", ")];
    var s = startOf(a);
    if (s.length) lines.push("", T.start + ":", s.map(function (x) { return "- " + x.k + ": " + x.v; }).join("\n"));
    return lines.join("\n");
  }

  function subject(a) {
    // Named sectors first; "Other" gives way to the visitor's own description.
    // Reads as a sentence, e.g. "Forecast consultation for lending and finance in Central Java".
    var named = a.sector.filter(function (x, i) { return a.sectorKeys[i] !== "other"; })
      .map(function (x) { return x.charAt(0).toLowerCase() + x.slice(1); });
    var sector = named.length ? named.join(", ") : a.sectorText;
    var out = T.subject;
    if (sector) out += T.forWord + sector;
    if (a.place) out += T.inWord + a.place;
    return out.slice(0, 150);
  }

  function refresh() {
    var a = read(), s = startOf(a);
    briefEl.textContent = brief(a);
    startBox.hidden = !s.length;
    startText.textContent = "";
    s.forEach(function (x) {
      var p = document.createElement("p"), b = document.createElement("b");
      b.textContent = x.k;
      p.append(b, " " + x.v);
      startText.append(p);
    });
    if (status.className.indexOf("bad") >= 0) { status.textContent = ""; status.className = "cstatus"; }
  }

  restoreState();
  sectorExamples();
  form.addEventListener("input", function () { refresh(); saveState(); });
  form.addEventListener("change", function () { sectorExamples(); refresh(); saveState(); });
  refresh();

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var a = read(), miss = [];
    if (!a.sector.length && !a.sectorText) miss.push(T.need.sector);
    if (!a.decision.length) miss.push(T.need.decision);
    if (!a.place) miss.push(T.need.place);
    if (!a.horizon.length) miss.push(T.need.horizon);
    if (!a.warning.length) miss.push(T.need.warning);
    if (!a.vars.length) miss.push(T.need.vars);
    if (!a.mistake) miss.push(T.need.mistake);
    if (!a.practice.length) miss.push(T.need.practice);
    if (miss.length) {
      status.textContent = T.missing + miss.join(", ") + ".";
      status.className = "cstatus bad";
      return;
    }
    try {
      sessionStorage.setItem(KEY, JSON.stringify({ subject: subject(a), message: brief(a), t: Date.now() }));
    } catch {
      form.querySelector("details.brief").open = true;
      status.textContent = T.nostore;
      status.className = "cstatus bad";
      return;
    }
    // Funnel event only: no answers are sent. Dropped unless the visitor accepted analytics.
    if (window.klimatikalTrack) window.klimatikalTrack("scoping_intake", { language: ID ? "id" : "en" });
    location.href = "/" + (ID ? "id" : "en") + "/contact-us/";
  });
})();
